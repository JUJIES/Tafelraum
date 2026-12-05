// Optional, explicit online authoring step. Never executed by a material or player.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {readScenes} from './create-explanation.mjs';
import {waveHeader} from './lesson-audio.mjs';
import {interactiveMaterialMaxMediaBytes} from '../prototypes/surface-shell-a-b/interactive-material.mjs';

const usage = 'node scripts/lesson-speech.mjs openai|elevenlabs QUELLE.js|TEXT.txt NEUER_SPRACHORDNER STIMME [--send]';
const rate = 24000;
const providers = new Map([
  ['openai', {
    key: 'OPENAI_API_KEY',
    url: () => 'https://api.openai.com/v1/audio/speech',
    headers: key => ({Authorization: 'Bearer ' + key}),
    body: (voice, input) => ({model:'gpt-4o-mini-tts', voice, input, response_format:'pcm'}),
  }],
  ['elevenlabs', {
    key: 'ELEVENLABS_API_KEY',
    url: voice => 'https://api.elevenlabs.io/v1/text-to-speech/' + voice + '?output_format=pcm_24000',
    headers: key => ({'xi-api-key': key}),
    body: (_, text) => ({model_id:'eleven_multilingual_v2', text}),
  }],
]);

async function pcm(response, budget) {
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw Error('HTTP ' + response.status);
  }
  const [type,...params] = (response.headers.get('content-type') ?? '').toLowerCase().split(';').map(s=>s.trim());
  const incompatible = params.some(param => /^(rate|channels)\s*=/.test(param)
    && !/^(?:rate\s*=\s*"?24000"?|channels\s*=\s*"?1"?)$/.test(param));
  if (incompatible || !['audio/pcm','audio/x-pcm','application/octet-stream'].includes(type)) {
    await response.body.cancel();
    throw Error('Unerwartetes Audioformat');
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > Math.min(budget, rate * 2 * 120)) throw Error('Audiobudget überschritten');
    chunks.push(chunk);
  }
  const data = Buffer.concat(chunks);
  // Even a short utterance needs more than a few samples. Only screen provider output.
  if (length < rate * 2 * 0.01 || length % 2 || /^(RIFF|ID3|OggS|fLaC)/.test(data.toString('latin1',0,4)))
    throw Error('Ungültige PCM-Daten');
  // Raw samples may begin with any byte. Require a complete structured response.
  let text;
  try { text = new TextDecoder('utf-8',{fatal:true}).decode(data).trim(); }
  catch { /* Binary PCM is usually not UTF-8. */ }
  if (text?.startsWith('{') || text?.startsWith('[')) {
    let parsed;
    try { parsed = JSON.parse(text); } catch { /* Not a JSON response. */ }
    if (parsed) throw Error('Unerwartete JSON-Antwort');
  }
  if (/^(?:<!doctype html>\s*)?<html\b[^>]*>[\s\S]*<\/html>$/i.test(text) ||
      /^(?:<\?xml[^>]*>\s*)?<error\b[^>]*>[\s\S]*<\/error>$/i.test(text))
    throw Error('Unerwartete Fehlerseite');
  return Buffer.concat([waveHeader(rate,length),data]);
}

export async function synthesize(args, env = process.env, request = fetch) {
  const [name, input, output, voice, send] = args;
  const provider = providers.get(name);
  if (!provider || !input || !output || !/^[A-Za-z0-9_-]{1,128}$/.test(voice ?? '') ||
      !(args.length === 4 || (args.length === 5 && send === '--send'))) throw Error(usage);
  const bytes = await readFile(input);
  let source;
  try { source = new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
  catch { throw Error('UTF-8-Datei erwartet. Kein Versand.'); }
  if (source.includes('\0')) throw Error('Nullzeichen in der Eingabe. Kein Versand.');
  const scenes = path.extname(input).toLowerCase() === '.txt'
    ? source.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(text=>({text}))
    : readScenes(source);
  if (scenes.some(scene=>scene.text.includes('\0'))) throw Error('Nullzeichen im Sprechtext. Kein Versand.');
  if (!scenes.length || scenes.length > 200 || scenes.some(s=>s.text.length>210))
    throw Error('1 bis 200 Sprechzeilen mit jeweils höchstens 210 Zeichen erwartet.');
  const summary = {provider:name, scenes:scenes.length, characters:scenes.reduce((n,s)=>n+s.text.length,0)};
  if (!send) return {...summary, sent:false};
  const key = env[provider.key]?.trim();
  if (!key) throw Error(provider.key + ' fehlt. Kein Versand.');
  await mkdir(output);
  let budget = interactiveMaterialMaxMediaBytes;
  for (const [i, scene] of scenes.entries()) {
    const file = String(i+1).padStart(2,'0') + '.wav';
    let audio;
    try {
      const response = await request(provider.url(voice), {
        method:'POST', redirect:'error', signal:AbortSignal.timeout(60000),
        headers:{'Content-Type':'application/json', ...provider.headers(key)},
        body:JSON.stringify(provider.body(voice,scene.text)),
      });
      audio = await pcm(response,budget-44);
    } catch (error) {
      // Provider bodies, headers and transport exceptions may contain sensitive information.
      const reason = /^HTTP [0-9]{3}$/.test(error?.message) ? error.message : 'Übertragung oder PCM-Format prüfen';
      throw Error(name + ', Szene ' + (i+1) + ': ' + reason + '. Abbruch. Fertige WAVs bleiben erhalten.');
    }
    await writeFile(path.join(output,file),audio,{flag:'wx'});
    budget -= audio.length;
  }
  return {...summary, sent:true};
}

if (import.meta.main ?? (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url)) {
  try {
    if (process.argv[2] === '--help') console.log(usage + '\nOhne --send nur lokale Vorschau. --send überträgt Sprechertexte kostenpflichtig.');
    else console.log(JSON.stringify(await synthesize(process.argv.slice(2))));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
