import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';
import {createPersonalAiKeyStore} from './personal-ai-key.mjs';
import {createPersonalAiSettings} from './personal-ai-settings.mjs';
const colleagues={schemaVersion:1,channel:'colleagues',identifier:'app.jujies.tafelraum',port:49317};
const publicRelease={schemaVersion:1,channel:'public',identifier:'app.jujies.tafelraum.public',port:49318};
const fake='sk-synthetic_secret_for_unit_testing';
test('credential store never puts key in process arguments; failures are sanitized',async()=>{
 const calls=[];const store=createPersonalAiKeyStore({nativeRelease:colleagues,platform:'darwin',run:async(args,input)=>{calls.push({args,input});return {code:0,stdout:args.includes('-w')?fake+'\n':'metadata',stderr:''};}});
 assert.deepEqual(await store.save(fake),{supported:true,configured:true});assert.equal(await store.read(),fake);assert.equal((await store.status()).configured,true);
 assert.ok(calls.every(c=>!JSON.stringify(c.args).includes(fake)));assert.ok(calls[0].input.includes(fake));
 const bad=createPersonalAiKeyStore({nativeRelease:colleagues,platform:'darwin',run:async()=>({code:0,stdout:'',stderr:'add-generic-password: returned -25293'})});await assert.rejects(()=>bad.save(fake),/Schlüsselbund/);
 await assert.rejects(()=>store.save('sk-bad\ncommand'),e=>e.status===400);
 assert.deepEqual(await createPersonalAiKeyStore({platform:'linux'}).status(),{supported:false,configured:false});
});
test('settings permit local explicit updates, presence only; reject opaque/cross-origin and oversized data',async t=>{
 let key='';let teacher=true;const handler=createPersonalAiSettings({status:async()=>({supported:true,configured:!!key,key}),save:async value=>{key=value;return {supported:true,configured:true};},remove:async()=>{key='';return {supported:true,configured:false};}},{isTeacher:()=>teacher});
 const server=http.createServer((req,res)=>void handler(req,res));await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const origin=`http://127.0.0.1:${server.address().port}`,url=origin+'/api/settings/sentence-check';
 const put=(body,source=origin)=>fetch(url,{method:'PUT',headers:{Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await put({key:fake},'null')).status,403);assert.equal((await put({key:fake},'https://evil.example')).status,403);assert.equal(key,'');
 const saved=await put({key:fake});assert.equal(saved.status,200);assert.doesNotMatch(await saved.text(),new RegExp(fake));
 assert.deepEqual(await (await fetch(url)).json(),{supported:true,configured:true});
 assert.equal((await put({key:'x'.repeat(2000)})).status,413);
 assert.equal((await put({key:fake,model:'arbitrary'})).status,400);
 teacher=false;
 assert.equal((await fetch(url)).status,403);
 assert.equal((await put({key:fake+'2'})).status,403);
 assert.equal((await fetch(url,{method:'DELETE',headers:{Origin:origin}})).status,403);
 assert.equal(key,fake);
 teacher=true;
 assert.equal((await fetch(url,{method:'DELETE',headers:{Origin:origin}})).status,200);assert.equal(key,'');
});

test('verified native lanes keep the existing Mac account and isolate Public on every operation', async () => {
  for (const [nativeRelease, service] of [
    [colleagues, 'app.jujies.tafelraum.openai'],
    [publicRelease, 'app.jujies.tafelraum.public.openai'],
  ]) {
    const calls = [];
    const store = createPersonalAiKeyStore({nativeRelease, platform:'darwin', run:async(args, stdin) => {
      calls.push({args, stdin});
      return {code:args.includes('-i') ? 0 : 44, stdout:'', stderr:''};
    }});
    assert.deepEqual(await store.status(), {supported:true, configured:false});
    assert.equal(await store.read(), '');
    await store.save(fake);
    await store.remove();
    const account = ['-s', service, '-a', 'personal-api-key'];
    assert.deepEqual(calls.map(call => call.args), [
      ['find-generic-password', ...account],
      ['find-generic-password', ...account, '-w'],
      ['-i'],
      ['delete-generic-password', ...account],
    ]);
    assert.equal(calls[2].stdin, 'add-generic-password -U ' + account.join(' ') + ' -w ' + fake + '\n');
  }
});

test('no keychain access on Windows or for unknown, mixed, QA or manual identities', async () => {
  let calls = 0;
  for (const [platform, nativeRelease] of [
    ['win32', publicRelease], ['win32', colleagues], ['linux', publicRelease],
    ['darwin', undefined], ['darwin', {channel:'public'}],
    ['darwin', {...publicRelease, schemaVersion:2}],
    ['darwin', {...publicRelease, identifier:colleagues.identifier}],
    ['darwin', {...colleagues, port:publicRelease.port}],
    ['darwin', {...publicRelease, channel:'colleagues'}],
    ['darwin', {...publicRelease, channel:'manual'}],
    ['darwin', {...publicRelease, channel:'qa-macos', identifier:'app.jujies.tafelraum.public.qa.macos', port:49321}],
  ]) {
    const store = createPersonalAiKeyStore({platform, nativeRelease, run:async() => {calls++;}});
    assert.deepEqual(await store.status(), {supported:false, configured:false});
    for (const operation of [store.read, () => store.save(fake), store.remove]) {
      await assert.rejects(operation, {status:503});
    }
  }
  assert.equal(calls, 0);
});

test('without a teacher verifier even a local request cannot inspect the key store', async () => {
  let calls = 0;
  const handler = createPersonalAiSettings({status:async() => {calls++;}});
  const req = {method:'GET', url:'/api/settings/sentence-check', headers:{host:'localhost'}};
  let status;
  assert.equal(await handler(req, {writeHead(code){status = code;}, end(){}}), true);
  assert.equal(status, 403);
  assert.equal(calls, 0);
});
