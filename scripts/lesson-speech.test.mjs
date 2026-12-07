import assert from 'node:assert/strict';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {synthesize} from './lesson-speech.mjs';
import {createExplanation} from './create-explanation.mjs';

async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(),'speech-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const input = path.join(dir,'input.js');
  const scenes = ['Erster Satz.', 'Zweiter Satz.'].map(text=>({text,title:'Szenentitel',seconds:5}));
  await writeFile(input,'window.lesson = {scenes: /* scenes */'+JSON.stringify(scenes)+'/* /scenes */,render(){}}');
  return {input, dir, voice:path.join(dir,'voice')};
}
const env = {OPENAI_API_KEY:'test-openai', ELEVENLABS_API_KEY:'test-eleven'};
const audio = (n=48000) => new Response(Buffer.alloc(n),{headers:{'content-type':'audio/pcm'}});

test('speech preview, invalid options, missing credentials and existing targets never send',async t=>{
  const {input,dir,voice} = await fixture(t);
  let calls = 0;
  const send = async()=>{ calls++; return audio(); };
  t.mock.method(globalThis, 'WebSocket', send);
  const args = ['openai',input,voice,'marin'];
  assert.equal((await synthesize(args,env,send)).sent,false);
  assert.deepEqual(await readdir(dir),['input.js']);
  for (const invalid of [[...args,'--yes'],['other',...args.slice(1)],['elevenlabs',input,voice,'../bad','--send'],['openai',input,dir,'marin','--send'],['openai',input,voice,'alloy','--send']])
    await assert.rejects(synthesize(invalid,env,send));
  await assert.rejects(synthesize([...args,'--send'],{},send),/OPENAI_API_KEY/);
  assert.equal(calls,0);
});

test('ElevenLabs passes only scene text and creates synchronized offline audio',async t=>{
  const {input,dir,voice} = await fixture(t);
  const texts = [];
  await synthesize(['elevenlabs',input,voice,'exampleID','--send'],env,async(url,options)=>{
    assert.equal(options.redirect,'error');
    assert.equal(url,'https://api.elevenlabs.io/v1/text-to-speech/exampleID?output_format=pcm_24000');
    assert.equal(options.headers['xi-api-key'],'test-eleven');
    const body=JSON.parse(options.body);
    assert.doesNotMatch(options.body,/Szenentitel|test-openai|test-eleven|window/);
    texts.push(body.text);
    return audio(texts.length*48000);
  });
  assert.deepEqual(texts,['Erster Satz.','Zweiter Satz.']);
  const target = path.join(dir,'lesson');
  await createExplanation(input,target,'Demo',voice);
  assert.match(await readFile(path.join(target,'timing.js'),'utf8'),/"durations":\[1,2\]/);
  assert.equal((await readFile(path.join(target,'narration.wav'))).length,144044);
  assert.deepEqual((await readdir(voice)).sort(),['01.wav','02.wav']);
});

test('bad responses stop without exposing credentials, retrying or replacing finished speech',async t=>{
  const {input,voice} = await fixture(t);
  const failures = [()=>new Response('private',{status:429}),()=>Response.json({message:'private'}),...['audio/l16','audio/pcm; rate=44100','audio/pcm; channels=2'].map(type=>()=>new Response(Buffer.alloc(480),{headers:{'content-type':type}})),()=>audio(481),()=>audio(0),()=>{throw Error('test-eleven')}];
  for (const [index,fail] of failures.entries()) {
    let calls=0;
    const target=voice+index;
    await assert.rejects(synthesize(['elevenlabs',input,target,'exampleID','--send'],env,async()=>++calls===1?audio():fail()),
      e=>/Szene 2/.test(e.message)&&!/private|test-eleven/.test(e.message));
    assert.equal(calls,2);
    assert.deepEqual(await readdir(target),['01.wav']);
  }
});

test('standalone listening tasks use only nonempty lines and bound input before sending',async t=>{
  const {dir,voice}=await fixture(t);
  const input=path.join(dir,'listening.txt');
  const args=['elevenlabs',input,voice,'exampleID','--send'];
  let calls=0;
  const request=async()=>{ calls++; return audio(); };
  for(const invalid of ['  ', 'a'.repeat(211), 'a\n'.repeat(201)]) {
    await writeFile(input,invalid);
    await assert.rejects(synthesize(args,env,request),/Sprechzeilen/);
  }
  assert.equal(calls,0);
  await writeFile(input,'Hello!\r\n\r\nGoodbye!');
  await synthesize(args,env,request);
  assert.equal(calls,2);
});

test('preview and send reject invalid UTF-8 and NUL before creating output, including escaped scene text',async t=>{
  const {dir,input,voice}=await fixture(t);
  const source=await readFile(input,'utf8');
  const txt=path.join(dir,'input.txt');
  let calls=0;
  const request=async()=>{calls++;return audio();};
  for (const [file,bytes] of [
    [txt,Buffer.from('Hallo','utf16le')],[txt,Buffer.from([0xc3,0x28])],
    [txt,'Gut\nSchlecht\0'],[input,Buffer.concat([Buffer.from(source),Buffer.from([0xff])])],
    [input,source.replace('Zweiter','Zwei\\u0000ter')],
  ]) {
    await writeFile(file,bytes);
    for (const flags of [[],['--send']])
      await assert.rejects(synthesize(['elevenlabs',file,voice,'exampleID',...flags],env,request),/UTF-8|Nullzeichen/);
    await assert.rejects(readdir(voice),{code:'ENOENT'});
  }
  assert.equal(calls,0);
  await writeFile(txt,'\uFEFFGrüße!');
  await synthesize(['elevenlabs',txt,voice,'exampleID','--send'],env,async(_,options)=>{
    assert.equal(JSON.parse(options.body).text,'Grüße!');
    return audio();
  });
});

test('ElevenLabs stops at disguised errors and preserves earlier PCM byte for byte',async t=>{
  const {dir,voice}=await fixture(t);
  const input=path.join(dir,'three.txt');
  await writeFile(input,'Eins\nZwei\nDrei');
  const failures=[Buffer.alloc(478),Buffer.from('{"error":"busy"}'),
    ...['  {"error":"private"}','[{"detail":"private"}]','<html>private</html>','<Error>private</Error>']
      .map(text=>Buffer.from(text.padEnd(600)))];
  for(const [i,failure] of failures.entries()){
    const target=voice+i;
    const good=Buffer.alloc(480);
    good[0]=[0x7b,0x5b,0x3c][i%3];
    let calls=0;
    await assert.rejects(synthesize(['elevenlabs',input,target,'exampleID','--send'],env,async()=>{
      const body=++calls===1?good:failure;
      return new Response(body,{headers:{'content-type':i%2?'application/octet-stream':'audio/pcm'}});
    }),e=>/Szene 2/.test(e.message)&&!/private|busy/.test(e.message));
    assert.equal(calls,2);
    assert.deepEqual(await readdir(target),['01.wav']);
    assert.deepEqual((await readFile(path.join(target,'01.wav'))).subarray(44),good);
  }
});

function realtimeSpeech(t, {failAt = Infinity} = {}) {
  const spoken = [];
  t.mock.method(globalThis, 'WebSocket', function() {
    const socket = new EventTarget();
    const emit = event => socket.dispatchEvent(new MessageEvent('message', {data: JSON.stringify(event)}));
    socket.close = () => {};
    socket.send = payload => {
      const {response} = JSON.parse(payload);
      assert.doesNotMatch(payload, /Szenentitel|test-openai|window/);
      const text = response.input[0].content[0].text;
      spoken.push(text);
      queueMicrotask(() => {
        if (spoken.length === failAt) {
          emit({type: 'error', error: {message: 'test-openai private'}});
          return;
        }
        const pcm = Buffer.alloc(48000 * spoken.length, spoken.length);
        const binding = {item_id: 'test_item', response_id: 'test_response', content_index: 0, output_index: 0};
        emit({type: 'response.created', response: {id: binding.response_id}});
        emit({type: 'response.output_audio.delta', ...binding, delta: pcm.toString('base64')});
        emit({type: 'response.output_audio.done', ...binding});
        emit({type: 'response.done', response: {
          id: binding.response_id, status: 'completed', audio: response.audio,
          output: [{
            id: binding.item_id, type: 'message', role: 'assistant', status: 'completed',
            content: [{type: 'output_audio', transcript: spoken.length === 2 ? 'Geänderte Wörter.' : text}],
          }],
        }});
      });
    };
    queueMicrotask(() => emit({type: 'session.created'}));
    return socket;
  });
  return spoken;
}

test('migrated OpenAI CLI creates an offline explanation, flags changed words and writes no transcript file', async t => {
  const {input,dir,voice} = await fixture(t);
  const spoken = realtimeSpeech(t);
  const summary = await synthesize(['openai',input,voice,'cedar','--send'],env);
  assert.deepEqual(spoken,['Erster Satz.','Zweiter Satz.']);
  assert.deepEqual(summary.transcriptReview,[2]);
  const target = path.join(dir,'lesson');
  await createExplanation(input,target,'Demo',voice);
  assert.match(await readFile(path.join(target,'timing.js'),'utf8'),/"durations":\[1,2\]/);
  const wav = await readFile(path.join(target,'narration.wav'));
  assert.equal(wav.readUInt32LE(24),24000);
  assert.equal(wav.length,144044);
  assert.deepEqual(wav.subarray(44,48044),Buffer.alloc(48000,1));
  assert.deepEqual(wav.subarray(48044),Buffer.alloc(96000,2));
  assert.deepEqual((await readdir(voice)).sort(),['01.wav','02.wav']);
});

test('migrated OpenAI CLI retains complete WAVs after a Realtime failure with zero retries', async t => {
  const {dir,voice} = await fixture(t);
  const input = path.join(dir,'listening.txt');
  await writeFile(input,'Eins\nZwei\nDrei');
  const spoken = realtimeSpeech(t,{failAt:2});
  await assert.rejects(synthesize(['openai',input,voice,'marin','--send'],env),
    error => /Szene 2/.test(error.message) && !/private|test-openai/.test(error.message));
  assert.deepEqual(spoken,['Eins','Zwei']);
  assert.deepEqual(await readdir(voice),['01.wav']);
  assert.deepEqual((await readFile(path.join(voice,'01.wav'))).subarray(44),Buffer.alloc(48000,1));
});
