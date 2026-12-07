import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {PassThrough} from 'node:stream';
import test from 'node:test';
import {createDesktopAiServices, createTeacherApprovalPipe, nativeAiSession} from './ai-settings-extension.mjs';
import {createDesktopServer} from './desktop-server.mjs';
import {createVideoLabSentenceGateway} from './interactive-html-sentence-check.mjs';
import {sentenceTasks} from './sentence-check-tasks.mjs';

const nativeRelease = {schemaVersion:1, channel:'public', identifier:'app.jujies.tafelraum.public', port:49318};
const projectId = 'words-in-context-01';
const data = {projectId, sceneId:'transfer', questionId:'verb', value:'We assess the risks.',
  assessment:sentenceTasks[projectId].transfer.verb};
const base = '/api/archive/lessons/lesson-start/materials/interactive/';
const route = id => base + id + '/sentence-check';
const settings = '/api/settings/sentence-check';
const digest = scope => createHash('sha256').update(JSON.stringify(scope)).digest('hex');

test('private challenges expire, abort, cannot cross sessions and never carry plain input', async () => {
  const input = new PassThrough(), output = new PassThrough();
  const pipe = createTeacherApprovalPipe(input, output, 50);
  const action = randomUUID(), hash = digest(data);
  assert.equal(pipe.confirm(action, hash, undefined, 'other'), false);
  assert.equal(output.read(), null);
  const first = pipe.confirm(action, hash, undefined, 'tafelraum-v1');
  const line = output.read().toString();
  assert.equal(line.includes(data.value), false);
  const challenge = line.split(' ')[1];
  assert.equal(pipe.confirm(action, hash, undefined, 'tafelraum-v1'), false);
  input.write('TAFELRAUM_AI_REPLY ' + randomUUID() + ' yes\n');
  assert.equal(await first, false);
  const next = pipe.confirm(randomUUID(), hash, undefined, 'tafelraum-v1');
  input.write('TAFELRAUM_AI_REPLY ' + challenge + ' yes\n');
  pipe.close();
  assert.equal(await next, false);
  assert.equal(pipe.confirm(randomUUID(), hash, undefined, 'tafelraum-v1'), false);
  const secondInput = new PassThrough();
  const other = createTeacherApprovalPipe(secondInput, new PassThrough());
  const controller = new AbortController();
  const pending = other.confirm(action, hash, controller.signal, 'tafelraum-v1');
  secondInput.write('TAFELRAUM_AI_REPLY ' + challenge + ' yes\n');
  controller.abort();
  assert.equal(await pending, false);
  other.close();
});

test('search challenges bind the action digest to a one-use boolean with no Keychain phase', async () => {
  const input = new PassThrough(), output = new PassThrough();
  const pipe = createTeacherApprovalPipe(input, output, 100, 1000);
  const scope = ['search-v1', randomUUID(), {scopeId: randomUUID(), query: 'Where is the synthetic station?'}];
  const hash = digest(scope);
  const start = () => {
    const action = randomUUID();
    const result = pipe.confirm(action, hash, undefined, 'search-v1');
    const line = output.read().toString();
    const challenge = line.split(' ')[1];
    assert.match(challenge, /^[a-f0-9-]{36}$/);
    assert.equal(line, `TAFELRAUM_AI_CHECK ${challenge} ${action} ${hash} search-v1\n`);
    return {action, challenge, result};
  };
  const reply = (challenge, value) => input.write(`TAFELRAUM_AI_REPLY ${challenge} ${value}\n`);
  try {
    assert.equal(pipe.confirm(randomUUID(), 'bad-digest', undefined, 'search-v1'), false);
    assert.equal(output.read(), null);
    const accepted = start();
    reply(accepted.challenge, 'yes');
    assert.equal(await accepted.result, true);
    assert.equal(pipe.confirm(accepted.action, hash, undefined, 'search-v1'), false);

    for (const value of ['no', 'key sk-synthetic_native_search_test_key', 'approved']) {
      const current = start();
      reply(current.challenge, value);
      reply(current.challenge, 'yes');
      assert.equal(await current.result, false);
    }

    const expired = start();
    reply(accepted.challenge, 'yes');
    assert.equal(await expired.result, false);
    reply(expired.challenge, 'yes');
    assert.equal(pipe.confirm(expired.action, hash, undefined, 'search-v1'), false);
  } finally {
    pipe.close();
  }
});

test('unverified native identity and ordinary CLI processes have no AI services', async () => {
  assert.equal(await nativeAiSession({parentPid:process.ppid, port:49318, channel:'public'}), undefined);
  for (const release of [undefined, {...nativeRelease,channel:'manual'}, {...nativeRelease,port:49317}]) {
    const nativeSession = {nativeRelease:release, approval:{confirm:()=>true}};
    assert.deepEqual(createDesktopAiServices({nativeSession}), {});
  }
});

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'teacher-approval-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const archiveRoot = path.join(root, 'archive'), webRoot = path.join(root, 'web');
  await mkdir(webRoot);
  await writeFile(path.join(webRoot, 'index.html'), '<!doctype html>');
  const configPath = path.join(root, 'sentence-check.json');
  const config = {version:1, origin:'http://127.0.0.1:4174', projects:[projectId]};
  await writeFile(configPath, JSON.stringify(config));
  const input = new PassThrough(), output = new PassThrough();
  const approval = createTeacherApprovalPipe(input, output);
  const grants = new Map(), calls = [], credentials = [], messages = [];
  // Simulate the main document's single-use confirmation. No browser, Keychain
  // subprocess, external network or real companion is involved.
  output.on('data', bytes => {
    const line = bytes.toString().trim();
    messages.push(line);
    const [,challenge,action,hash,protocol] = line.split(' ');
    const accepted = grants.get(action) === hash;
    grants.delete(action);
    const direct = accepted && protocol === 'tafelraum-v1';
    if (direct) credentials.push('read');
    const reply = direct ? 'key sk-only_for_this_synthetic_check' : accepted ? 'yes' : 'no';
    input.write('TAFELRAUM_AI_REPLY ' + challenge + ' ' + reply + '\n');
  });
  function grant(url, payload = data, protocol = 'tafelraum-v1', method = 'POST') {
    const action = randomUUID();
    grants.set(action, digest([method,url,protocol,protocol ? payload.projectId : '',payload === null ? '' : JSON.stringify(payload)]));
    return action;
  }
  const sentenceRequest = async (url, options) => {
    calls.push({url, options});
    if (url === config.origin + '/api/assessment') return Response.json({correct:true,feedback:'Legacy'});
    const result = {grammar:true,meaning:true,wordForm:true,taskUse:true,feedback:'Direct'};
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}]});
  };
  const server = await createDesktopServer({archiveRoot,webRoot,sentenceRequest,nativeSession:{nativeRelease,approval}});
  t.after(async()=>{approval.close();await new Promise(resolve=>server.close(resolve));});
  const lesson = JSON.parse(await readFile(path.join(archiveRoot,'archive.json'),'utf8')).catalog.lessons[0];
  for (const [id,protocol] of [['first','tafelraum-v1'],['copy','tafelraum-v1'],['old','video-lab-v1'],['plain',null]]) {
    const dir = path.join(archiveRoot,lesson.materialBasis.archivePath,'interaktiv',id);
    await mkdir(dir,{recursive:true});
    await writeFile(path.join(dir,'manifest.json'), JSON.stringify({format:'tafelraum-interactive-html',
      schemaVersion:1,id,title:id,entry:'index.html',...(protocol ? {sentenceCheck:{protocol,projectId}} : {})}));
    await writeFile(path.join(dir,'index.html'), '<!DOCTYPE html><html><head></head><body>Test</body></html>');
  }
  const origin = 'http://127.0.0.1:' + server.address().port;
  function send(url, action, payload=data, method='POST', source=origin) {
    return fetch(origin+url,{method,headers:{Origin:source,'Content-Type':'application/json',
      ...(action ? {'X-Tafelraum-Teacher-Action':action} : {})},body:payload===null ? undefined : JSON.stringify(payload)});
  }
  return {send,grant,calls,credentials,messages,origin,config,configPath};
}

test('archive validates package, session and exact input before any paid request', async t => {
  const {send,grant,calls,credentials,messages,origin} = await fixture(t);
  const url = route('first');
  const html = await fetch(origin+base+'first/index.html');
  assert.match(html.headers.get('content-security-policy'), /connect-src 'none'/);
  await html.text();
  assert.equal((await send(url)).status,403);
  assert.equal((await send(url,randomUUID(),data,'POST','null')).status,403);
  assert.equal((await send(route('plain'),randomUUID())).status,403);
  assert.equal((await send(url,randomUUID(),{...data,prompt:'override'})).status,400);
  assert.equal((await send(url,randomUUID(),{...data,value:'x'.repeat(5000)})).status,413);
  assert.equal(messages.length,0);
  assert.equal((await send(url,randomUUID())).status,403);
  assert.equal((await send(route('copy'),grant(url))).status,403);
  assert.equal((await send(url,grant(url),{...data,value:'We assess the cost.'})).status,403);
  assert.equal((await send(url,grant(url,data,'video-lab-v1'))).status,403);
  assert.deepEqual([calls.length,credentials.length],[0,0]);
  const action = grant(url);
  const responses = await Promise.all([send(url,action),send(url,action)]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,403]);
  assert.deepEqual(await responses.find(r=>r.ok).json(),{correct:true,feedback:'Direct'});
  assert.equal((await send(url,action)).status,403);
  assert.deepEqual(credentials,['read']);
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,'https://api.openai.com/v1/responses');
  assert.equal(calls[0].options.headers.Authorization,'Bearer sk-only_for_this_synthetic_check');
  assert.ok(messages.every(line=>!line.includes('sk-')));
});

test('explicit legacy companion requires the same teacher action and never falls back', async t => {
  const {send,grant,calls,credentials,config,configPath} = await fixture(t);
  const url = route('old'), approve = () => grant(url,data,'video-lab-v1');
  assert.equal((await send(url)).status,403);
  assert.equal((await send(url,grant(url))).status,403);
  assert.equal((await send(url,approve(),{...data,value:'I assess the risks.'})).status,403);
  const action = approve();
  assert.deepEqual(await (await send(url,action)).json(),{correct:true,feedback:'Legacy'});
  assert.equal((await send(url,action)).status,403);
  for (const change of [{projects:[]},{origin:'https://foreign.invalid'},{origin:'http://127.0.0.1:65536'}]) {
    await writeFile(configPath, JSON.stringify({...config,...change}));
    assert.equal((await send(url,approve())).status,503);
  }
  await rm(configPath);
  assert.equal((await send(url,approve())).status,503);
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,config.origin+'/api/assessment');
  assert.equal(calls[0].options.redirect,'error');
  assert.equal(calls[0].options.headers.Authorization,undefined);
  assert.deepEqual(credentials,[]);
});

test('even a verified native session exposes no HTTP settings operations',async t=>{
  const {send,grant,credentials,calls,messages} = await fixture(t);
  for (const method of ['GET','PUT','DELETE']) {
    const body=method==='PUT'?{key:'synthetic'}:null;
    const res=await send(settings,grant(settings,body,'',method),body,method);
    assert.equal(res.status,404);
  }
  assert.deepEqual([credentials.length,calls.length,messages.length],[0,0,0]);
});

test('legacy rejects invalid protocol, oversized or unsafe feedback and provider errors', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'legacy-sentence-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const configPath = path.join(root, 'sentence-check.json');
  await writeFile(configPath, JSON.stringify({version:1,origin:'http://127.0.0.1:4174',projects:[projectId]}));
  const cap = {protocol:'video-lab-v1', projectId};
  let approvals = 0;
  for (const request of [
    async()=>Response.json({correct:true,feedback:'sk-synthetic_never_return_this'}),
    async()=>Response.json({correct:true,feedback:'OK',extra:'discard'}),
    async()=>new Response('x'.repeat(8193)),
    async()=>new Response('',{status:429}),
    async()=>{throw Error('offline');},
  ]) {
    const check = createVideoLabSentenceGateway({configPath,request,consumeApproval:()=>{approvals++;return true;}});
    await assert.rejects(check({...cap,protocol:'tafelraum-v1'},data), {status:400});
    await assert.rejects(check(cap,data), e=>[429,502,503].includes(e.status) && !e.message.includes('synthetic'));
  }
  assert.equal(approvals,5);
});
