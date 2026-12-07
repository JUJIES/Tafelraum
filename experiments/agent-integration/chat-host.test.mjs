import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createArchiveMiddleware} from '../../prototypes/surface-shell-a-b/archive-server.mjs';
import {createLessonChatHost, lessonChatPrefix as prefix} from './chat-host.mjs';
import {kitRoot, vendor} from './host-layout.mjs';
import {attachment, openLessonFiles} from './lesson-files.mjs';
import {readJson} from './model-fixture.mjs';

const nativeMac = process.platform === 'darwin' && process.arch === 'arm64';
const runtime = vendor('node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex');
const archiveClass = {id: 'group', label: 'Synthetische Klasse'};
const subject = {id: 'subject', classId: archiveClass.id, label: 'Synthetisches Fach'};
const series = {id: 'series', subjectId: subject.id, label: 'Synthetische Reihe'};
const archivePath = 'faecher/subject/reihen/series/material';
const materialBasis = {archivePath, archiveSeriesId: series.id, scope: 'series'};
const removedPath = 'input.pdf';
const retainedPath = 'retained.pdf';
const exportedMarker = 'SYNTHETIC_EXPORTED_0319';
const retainedMarker = 'SYNTHETIC_RETAINED_0851';
const a = {materialBasis, id: 'lesson-a', title: 'Synthetische Stunde A', classId: archiveClass.id, subjectId: subject.id, seriesId: series.id};
const b = {...a, id: 'lesson-b', title: 'Synthetische Stunde B', seriesId: 'other-series'};
const sourceMarker = 'SYNTHETIC_FOREIGN_CONTENT_3755';
const attachmentMarker = 'SYNTHETIC_REMOVABLE_CONTEXT_1185';
const oldChatMarker = 'SYNTHETIC_OLD_CHAT_1396';

function modelReply(response, item) {
  const id = randomUUID();
  response.writeHead(200, {'Content-Type': 'text/event-stream'});
  for (const event of [
    {type: 'response.created', response: {id}},
    {type: 'response.output_item.done', item},
    {type: 'response.completed', response: {id, usage: {input_tokens: 0, output_tokens: 0, total_tokens: 0}}},
  ]) response.write('data: ' + JSON.stringify(event) + '\n\n');
  response.end();
}

async function until(get) {
  for (let count = 0; count < 150; count++) {
    const value = await get();
    if (value) return value;
    await delay(50);
  }
  assert.fail('Expected host state did not arrive');
}

test('native model requests follow the host connection and current source rights', {skip: !nativeMac, timeout: 45_000}, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-chat-host-test-')));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  const home = join(root, 'old-home');
  const trash = [];
  const archiveMiddleware = createArchiveMiddleware(archive, {
    onSourcesRemoved: (ids, path) => chat?.sourcesRemoved(ids, path),
  });
  const persistCatalog = () => writeFile(join(archive, 'archive.json'), JSON.stringify({
    format: 'tafelraum-unterrichtsarchiv', schemaVersion: 1, classes: [archiveClass],
    catalog: {subjects: [subject], series: [series, {...series, id: b.seriesId}], lessons: [a, b], trash},
  }));
  const requests = [];
  let active = a;
  let holdTool;
  let toolStarted;
  let heldResponse;
  let chat;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, origin);
    if (url.pathname.startsWith('/api/archive')) return archiveMiddleware(req, res, () => res.writeHead(404).end());
    if (url.pathname !== '/model/responses') return chat.handle(req, res, url);
    const body = await readJson(req, 2 * 1024 * 1024);
    const user = body.input.findLast(item => item.role === 'user' && JSON.stringify(item).includes('Auftrag:'));
    const prompt = user.content.find(item => item.text?.includes('Auftrag:')).text.split('\nAuftrag: ').at(-1);
    const toolResults = body.input.slice(body.input.lastIndexOf(user) + 1).filter(item => item.type === 'function_call_output');
    const toolResult = toolResults.length > 0;
    const call = (name, args) => ({type: 'function_call', call_id: randomUUID(), name, arguments: JSON.stringify(args)});
    const shell = script => call('exec_command', {cmd: "node -e '" + script + "'", login: false, yield_time_ms: 5000});
    requests.push({prompt, body: JSON.stringify(body)});
    if (prompt.startsWith('stream until ')) {
      heldResponse = res;
      res.writeHead(200, {'Content-Type': 'text/event-stream'});
      res.flushHeaders();
      return;
    }
    const id = randomUUID();
    let item = {type: 'message', id, role: 'assistant', content: [{type: 'output_text', text: 'Synthetische Antwort'}]};
    if (!toolResult && prompt.startsWith('read foreign')) {
      item = {type: 'function_call', call_id: id, name: 'read_material', arguments: JSON.stringify({lesson: b.id, path: 'foreign.pdf'})};
    } else if (!toolResult && prompt.startsWith('search old chat')) {
      item = {type: 'function_call', call_id: id, name: 'search_lesson_chats',
        arguments: JSON.stringify({scope: 'lesson', query: 'Alter vertraulicher Verlauf'})};
    } else if (prompt === 'export and read own material' && toolResults.length < 2) {
      item = !toolResult ? call('export_material', {lesson: a.id, path: removedPath})
        : shell('const fs=require("node:fs"); for (const dir of fs.readdirSync(".")) if (dir.startsWith("material-export-")) process.stdout.write(fs.readFileSync(dir + "/input.pdf"));');
    } else if (!toolResult && prompt === 'probe new scratch after material removal') {
      item = shell('const fs=require("node:fs"); if (fs.readdirSync(".").some(dir=>dir.startsWith("material-export-"))) process.exit(8); console.log("scratch " + "empty");');
    } else if (!toolResult && prompt === 'read retained material') {
      item = call('read_material', {lesson: a.id, path: retainedPath});
    }
    modelReply(res, item);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = (lesson, approval) => fetch(origin + prefix + 'state?' + new URLSearchParams({
    lesson, ...(approval ? {approval} : {}),
  }), {headers: {'X-Tafelraum-Agent': '1'}}).then(res => res.json());
  const post = (action, data) => fetch(origin + prefix + action, {
    method: 'POST', headers: {Origin: origin, 'Content-Type': 'application/json'}, body: JSON.stringify(data),
  });
  const turn = (text, data = {}) => post('turn', {lessonId: active.id, text, ...data});
  const approval = async () => until(async () => {
    const {running} = await get(a.id);
    return running?.pending && {turnId: running.id, requestId: running.pending.id, value: true};
  });
  try {
    await Promise.all([archive, workspace, home].map(directory => mkdir(directory)));
    await persistCatalog();
    await mkdir(join(archive, archivePath), {recursive: true});
    await writeFile(join(archive, archivePath, removedPath), exportedMarker);
    await writeFile(join(archive, archivePath, retainedPath), retainedMarker);
    await writeFile(join(archive, archivePath, 'foreign.pdf'), sourceMarker);
    const files = await openLessonFiles(archive);
    await files.saveHistory(a.id, [{question: oldChatMarker, answer: 'Alter vertraulicher Verlauf'}]);
    const file = attachment({name: 'Synthetische Anlage.txt', type: 'text/plain', data: Buffer.from(attachmentMarker).toString('base64')});
    await files.saveContext(a.id, file);
    const staged = [];
    const kit = {root: fileURLToPath(kitRoot), appUrl: origin,
      revision: JSON.parse(await readFile(new URL('agent-kit.json', kitRoot), 'utf8')).revision};
    const lessons = {
      kit,
      async context() { return {...active, ready: true}; },
      async archiveCommand(action, options) {
        assert.equal(action, 'resolve');
        const lesson = [a, b].find(item => item.id === options.lesson && !trash.some(entry => entry.id === item.seriesId));
        if (!lesson) throw Error('Stunde fehlt.');
        return {lesson};
      },
      async locateMaterial(lesson, path) {
        return {source: {lessonId: lesson, path, title: 'Synthetischer Export'}, material: {kind: 'file'},
          sourceRoot: archive, sourcePath: archivePath + '/' + path};
      },
      async readMaterial(lesson, path) {
        if (lesson === a.id) return {source: {lessonId: lesson, path, title: 'Verbleibende Quelle'},
          text: await readFile(join(archive, archivePath, path), 'utf8')};
        assert.equal(lesson, b.id);
        toolStarted?.();
        await holdTool;
        return {source: {lessonId: lesson, path, title: 'Synthetische Quelle'}, text: sourceMarker};
      },
      withWorkspace(staging) {
        staged.push(staging);
        return lessons;
      },
    };
    chat = await createLessonChatHost({previewOrigin: origin, archive, home, workspace, binary: await realpath(runtime),
      lessons, navigation: true, authoring: true, personal: true});
    await chat.startFixture(origin + '/model');
    assert.equal((await turn('warm start')).status, 200);
    const oldStage = staged.at(-1);
    await writeFile(join(oldStage, 'private-proof.txt'), oldChatMarker);
    assert.equal((await turn('legitimate follow-up')).status, 200);
    assert.equal(staged.at(-1), oldStage);
    assert.ok(!requests.some(item => item.body.includes(oldChatMarker)));
    assert.match(requests.find(item => item.prompt === 'legitimate follow-up').body, /warm start/);

    const success = turn('read foreign with approval');
    const pending = await approval();
    const redacted = {id: pending.turnId, lessonId: a.id, pendingApprovalId: pending.requestId};
    assert.deepEqual((await get(b.id)).running, redacted);
    assert.deepEqual((await get(b.id, 'wrong-id')).running, redacted);
    const requested = (await get(b.id, pending.requestId)).running;
    assert.deepEqual(requested, {...redacted, pending: (await get(a.id)).running.pending});
    assert.equal((await post('answer', pending)).status, 200);
    assert.equal((await success).status, 200);
    assert.ok(requests.some(item => item.prompt === 'read foreign with approval' && item.body.includes(sourceMarker)));
    assert.equal((await turn('new generation')).status, 200);
    assert.notEqual(staged.at(-1), oldStage);
    assert.ok(!requests.find(item => item.prompt === 'new generation').body.includes(sourceMarker));
    await until(async () => stat(oldStage).then(() => false, error => error.code === 'ENOENT'));

    let releaseTool;
    holdTool = new Promise(resolve => { releaseTool = resolve; });
    const reading = new Promise(resolve => { toolStarted = resolve; });
    const revoked = turn('read foreign then revoke');
    try {
      assert.equal((await post('answer', await approval())).status, 200);
      await reading;
      trash.push({kind: 'series', id: b.seriesId});
      await persistCatalog();
      assert.equal((await get(b.id)).messages, undefined);
    } finally { releaseTool(); }
    assert.equal((await revoked).status, 409);
    assert.equal(requests.filter(item => item.prompt === 'read foreign then revoke').length, 1);
    assert.ok(!requests.some(item => item.prompt === 'read foreign then revoke' && item.body.includes(sourceMarker)));

    const streaming = turn('stream until revoked', {saved: [file.id]});
    await until(() => heldResponse);
    assert.equal((await post('context-remove', {lessonId: a.id, id: file.id})).status, 200);
    assert.equal((await streaming).status, 409);
    await until(() => heldResponse.destroyed);
    assert.ok(requests.find(item => item.prompt === 'stream until revoked').body.includes(attachmentMarker));
    assert.equal((await turn('after removal')).status, 200);
    assert.ok(!requests.find(item => item.prompt === 'after removal').body.includes(attachmentMarker));

    trash.length = 0;
    await persistCatalog();
    active = b;
    assert.equal((await turn('switch to B')).status, 200);
    active = a;
    assert.equal((await (await turn('switch back to A')).json()).destination, a.id);
    assert.notEqual(staged.at(-1), staged.at(-2));
    assert.ok(!requests.find(item => item.prompt === 'switch back to A').body.includes('switch to B'));
    heldResponse = undefined;
    const replaced = turn('stream until reconnect');
    await until(() => heldResponse);
    await chat.startFixture(origin + '/model');
    assert.equal((await replaced).status, 409);
    await until(() => heldResponse.destroyed);
    assert.equal((await turn('after reconnect')).status, 200);
    const reconnected = requests.find(item => item.prompt === 'after reconnect').body;
    assert.ok(!reconnected.includes('stream until reconnect'));
    assert.ok(!reconnected.includes(oldChatMarker));
    const deniedSearch = turn('search old chat without permission');
    assert.equal((await post('answer', {...await approval(), value: false})).status, 200);
    assert.equal((await deniedSearch).status, 200);
    assert.ok(!requests.some(item => item.prompt === 'search old chat without permission' && item.body.includes(oldChatMarker)));
    const allowedSearch = turn('search old chat with permission');
    assert.equal((await post('answer', await approval())).status, 200);
    assert.equal((await allowedSearch).status, 200);
    assert.ok(requests.some(item => item.prompt === 'search old chat with permission' && item.body.includes(oldChatMarker)));
    const afterSearch = turn('search old chat after expiration');
    assert.equal((await post('answer', {...await approval(), value: false})).status, 200);
    assert.equal((await afterSearch).status, 200);
    assert.ok(!requests.some(item => item.prompt === 'search old chat after expiration' && item.body.includes(oldChatMarker)));
    assert.equal((await turn('export and read own material')).status, 200);
    const exportedRequests = requests.filter(item => item.prompt === 'export and read own material');
    assert.equal(exportedRequests.length, 3);
    assert.ok(exportedRequests[2].body.includes(exportedMarker));
    const exportStage = staged.at(-1);
    const exportScratch = join(exportStage, '..', 'scratch');
    assert.ok((await readdir(exportScratch)).some(dir => dir.startsWith('material-export-')));
    assert.equal((await turn('warm exported follow-up')).status, 200);
    assert.equal(staged.at(-1), exportStage);
    assert.ok(requests.find(item => item.prompt === 'warm exported follow-up').body.includes(exportedMarker));
    const remove = await fetch(origin + '/api/archive/lessons/' + b.id + '/materials', {
      method: 'DELETE', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({path: removedPath}),
    });
    assert.equal(remove.status, 200, await remove.text());
    assert.equal((await turn('probe new scratch after material removal')).status, 200);
    const afterRemoval = requests.filter(item => item.prompt === 'probe new scratch after material removal');
    assert.equal(afterRemoval.length, 2);
    assert.ok(afterRemoval[1].body.includes('scratch empty'));
    assert.ok(!afterRemoval.some(item => item.body.includes(exportedMarker)));
    assert.notEqual(staged.at(-1), exportStage);
    await until(async () => stat(exportScratch).then(() => false, error => error.code === 'ENOENT'));
    assert.equal((await turn('read retained material')).status, 200);
    assert.ok(requests.some(item => item.prompt === 'read retained material' && item.body.includes(retainedMarker)));

    // Even an immediate reimport at the same path must not restore the old
    // model history. The lesson stays visible and the new file is valid.
    const previousStage = staged.at(-1);
    const removedAgain = await fetch(origin + '/api/archive/lessons/' + b.id + '/materials', {
      method: 'DELETE', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({path: retainedPath}),
    });
    assert.equal(removedAgain.status, 200, await removedAgain.text());
    await writeFile(join(archive, archivePath, retainedPath), 'Synthetischer Ersatz');
    assert.equal((await turn('after immediate reimport')).status, 200);
    assert.ok(!requests.find(item => item.prompt === 'after immediate reimport').body.includes(retainedMarker));
    assert.notEqual(staged.at(-1), previousStage);

    await rename(archive, join(root, 'displaced-archive'));
    await mkdir(archive);
    await persistCatalog();
    assert.equal((await turn('archive root was replaced')).status, 409);
    assert.ok(!requests.some(item => item.prompt === 'archive root was replaced'));

    await chat.close();
    assert.deepEqual(await readdir(workspace), []);
  } finally {
    await chat?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, {recursive: true, force: true});
  }
});

test('OAuth replacement drains the old connection and requires fresh approval for archived context', {timeout: 30_000}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-chat-accounts-')));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  let host;
  const server = createServer((req, res) => {
    const url = new URL(req.url, origin);
    if (url.pathname === '/api/archive/status') return res.end(JSON.stringify({available: true, archiveRoot: archive}));
    if (url.pathname === '/api/archive') return res.end(JSON.stringify({
      classes: [archiveClass], catalog: {subjects: [subject], series: [series], lessons: [a], trash: []},
    }));
    return host.handle(req, res, url);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  let releaseClose;
  t.after(async () => {
    releaseClose?.();
    await host?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, {recursive: true, force: true});
  });
  const state = () => fetch(origin + prefix + 'state?lesson=' + a.id, {
    headers: {'X-Tafelraum-Agent': '1'},
  }).then(response => response.json());
  const post = (action, data = {}, connectionId) => fetch(origin + prefix + action, {
    method: 'POST', headers: {Origin: origin, 'Content-Type': 'application/json',
      ...(connectionId ? {'X-Tafelraum-Chat-Connection': connectionId} : {})}, body: JSON.stringify(data),
  });
  const begin = async accountId => {
    const response = await post('login', {accountId});
    assert.equal(response.status, 200);
    return new URL((await response.json()).authorizationUrl);
  };
  const keys = new Map();
  function callback(url, clientId, sub, {exchangeError, omitClient = false} = {}) {
    const code = randomUUID();
    keys.set(code, {clientId, sub, nonce: url.searchParams.get('nonce'), exchangeError});
    const params = new URLSearchParams({code, state: url.searchParams.get('state')});
    if (!omitClient) params.set('client_id', clientId);
    assert.equal(host.acceptLogin(params), true);
  }
  const waitForPhase = phase => until(async () => {
    const value = await state();
    return value.status.phase === phase ? value : undefined;
  });
  const turn = (connectionId, text, data) => post('turn', {lessonId: a.id, text, ...data}, connectionId);
  const nextApproval = async () => until(async () => {
    const {running} = await state();
    if (running?.pending) return {turnId: running.id, requestId: running.pending.id, value: true};
  });
  await Promise.all([mkdir(archive), mkdir(workspace)]);
  const files = await openLessonFiles(archive);
  await files.saveHistory(a.id, [{question: oldChatMarker, answer: 'Gespeicherter Altverlauf'}]);
  const saved = attachment({name: 'Synthetische Altdatei.txt', type: 'text/plain', data: Buffer.from(attachmentMarker).toString('base64')});
  await files.saveContext(a.id, saved);
  const revoked = [];
  const agents = [];
  const results = new Map();
  let closingGate;
  const lessons = {
    kit: {appUrl: origin},
    context: async () => ({...a, ready: true}),
    archiveCommand: async (action, options) => {
      assert.equal(action, 'resolve');
      assert.equal(options.lesson, a.id);
      return {lesson: a};
    },
  };
  const hostOptions = {
    previewOrigin: origin, archive, workspace, lessons, live: true, navigation: true, personal: true,
    oauth: {
      async verifyIdToken(code, audience) {
        const {clientId, sub, nonce} = keys.get(code);
        assert.equal(audience, clientId);
        return {sub, nonce};
      },
      async fetchRequest(url, options) {
        if (url.endsWith('/oauth/token')) {
          const code = options.body.get('code');
          const {clientId, sub, exchangeError} = keys.get(code);
          assert.equal(options.body.get('client_id'), clientId);
          if (exchangeError) return Response.json({error: exchangeError}, {status: 400});
          return Response.json({access_token: sub, refresh_token: code, id_token: code,
            token_type: 'Bearer', scope: 'resource.invoke chatgpt.tokens.use.direct'});
        }
        if (url.endsWith('/oauth/revoke')) {
          assert.equal(options.body.get('client_id'), keys.get(options.body.get('token')).clientId);
          revoked.push(options.body.get('client_id'));
          return new Response('');
        }
        if (url.endsWith('/models')) return Response.json({models: [{slug: 'gpt-6.2-sol', visibility: 'list'}]});
        assert.ok(url.endsWith('/responses'));
        const marker = JSON.parse(options.body).input[0].content.match(/TAFELRAUM-\S+/)[0];
        return new Response('data: ' + JSON.stringify({type: 'response.output_text.delta', delta: marker})
          + '\n\ndata: {"type":"response.completed"}\n\n');
      },
    },
    async openAgent({workspace: scratch, home, checkAccess, chatgpt}) {
      const agent = {
        scratch, home, checkAccess, stopped: false, workspace: scratch,
        async close() {
          agent.stopped = true;
          await closingGate;
        },
        async turn({text, context, attachments, liveTurn, author}) {
          assert.doesNotMatch(JSON.stringify({context, attachments}), new RegExp(oldChatMarker + '|SYNTHETIC_TURN_OF_A|' + attachmentMarker));
          const query = text === 'search after restart' ? 'SYNTHETIC_TURN_OF_A' : '';
          const config = text.startsWith('search') ? ['search_lesson_chats', {scope: 'lesson', query}]
            : text.startsWith('context') ? ['lesson_context', {action: 'read', id: saved.id}] : undefined;
          try {
            if (config) results.set(text, await author.call(...config, liveTurn.signal, () => {}));
            return {text: 'Synthetische Antwort für ' + chatgpt.accessToken};
          } finally {
            await author.close?.();
          }
        },
      };
      agents.push(agent);
      return agent;
    },
  };
  host = await createLessonChatHost(hostOptions);

  const firstUrl = await begin();
  assert.equal(firstUrl.searchParams.get('client_id'), 'dynamic_agent_client');
  callback(firstUrl, 'fixture-a', 'Account A');
  const first = await waitForPhase('connected');
  const accountA = first.status.activeAccountId;
  assert.ok(accountA);
  assert.equal((await turn(first.connectionId, 'SYNTHETIC_TURN_OF_A')).status, 200);
  const oldAgent = agents[0];
  await writeFile(join(oldAgent.scratch, 'old-access.txt'), oldChatMarker);

  const active = turn(first.connectionId, 'context awaiting revocation');
  const staleApproval = await nextApproval();
  assert.equal((await post('login')).status, 409);
  closingGate = new Promise(resolve => { releaseClose = resolve; });
  const logout = post('logout', {}, first.connectionId);
  const draining = await waitForPhase('disconnecting');
  assert.equal(draining.connectionId, undefined);
  assert.equal(draining.running, undefined);
  assert.equal(await oldAgent.checkAccess(), false);
  assert.equal((await post('answer', staleApproval, first.connectionId)).status, 409);
  assert.equal((await post('login')).status, 409);
  assert.equal((await active).status, 409);
  assert.doesNotMatch(JSON.stringify(results.get('context awaiting revocation') ?? []), new RegExp(attachmentMarker));
  await until(() => revoked.includes('fixture-a'));
  assert.equal((await state()).status.phase, 'disconnecting');
  assert.equal((await post('login')).status, 409);
  releaseClose();
  assert.equal((await logout).status, 200);
  await assert.rejects(stat(oldAgent.scratch), {code: 'ENOENT'});
  await assert.rejects(stat(oldAgent.home), {code: 'ENOENT'});
  assert.deepEqual(revoked, ['fixture-a']);

  const wrongUrl = await begin(accountA);
  assert.equal(wrongUrl.searchParams.get('client_id'), 'fixture-a');
  callback(wrongUrl, 'fixture-a', 'Unexpected account');
  const failed = await waitForPhase('error');
  assert.equal(failed.connectionId, undefined);
  assert.equal(failed.status.activeAccountId, undefined);
  assert.deepEqual(failed.status.accounts.map(({id}) => id), [accountA]);

  callback(await begin(accountA), 'fixture-a', 'Account A');
  const repeated = await waitForPhase('connected');
  assert.equal(repeated.status.activeAccountId, accountA);
  assert.notEqual(repeated.connectionId, first.connectionId);
  const searchA = turn(repeated.connectionId, 'search A');
  assert.equal((await post('answer', await nextApproval(), repeated.connectionId)).status, 200);
  assert.equal((await searchA).status, 200);
  assert.match(JSON.stringify(results.get('search A')), /SYNTHETIC_TURN_OF_A/);
  assert.match(JSON.stringify(results.get('search A')), new RegExp(oldChatMarker));
  assert.equal((await post('logout', {}, repeated.connectionId)).status, 200);

  const otherUrl = await begin();
  assert.equal(otherUrl.searchParams.get('client_id'), 'dynamic_agent_client');
  assert.equal(otherUrl.searchParams.get('ext_agent_host_id'), firstUrl.searchParams.get('ext_agent_host_id'));
  callback(otherUrl, 'fixture-b', 'Account B', {exchangeError: 'invalid_grant'});
  const recoveringB = await waitForPhase('error');
  assert.equal(recoveringB.connectionId, undefined);
  assert.equal(recoveringB.status.activeAccountId, undefined);
  assert.deepEqual(recoveringB.status.accounts.map(({id}) => id), [accountA]);
  const {retryId} = recoveringB.status;
  assert.ok(retryId);
  assert.equal((await post('login', {retryId, accountId: accountA})).status, 400);
  const retryResponse = await post('login', {retryId});
  assert.equal(retryResponse.status, 200);
  const retryUrl = new URL((await retryResponse.json()).authorizationUrl);
  assert.equal(retryUrl.searchParams.get('client_id'), 'fixture-b');
  assert.notEqual(retryUrl.searchParams.get('state'), otherUrl.searchParams.get('state'));
  assert.equal((await post('login', {retryId})).status, 409);
  callback(retryUrl, 'fixture-b', 'Account B', {omitClient: true});
  const second = await waitForPhase('connected');
  assert.notEqual(second.status.activeAccountId, accountA);
  assert.match(JSON.stringify(second.messages), new RegExp(oldChatMarker));
  assert.match(JSON.stringify(second.messages), /SYNTHETIC_TURN_OF_A/);
  for (const action of ['turn', 'answer', 'interrupt', 'logout', 'context-read', 'context-remove', 'reference']) {
    assert.equal((await post(action, staleApproval, first.connectionId)).status, 409, action);
  }
  const searchB = turn(second.connectionId, 'search B');
  assert.equal((await post('answer', {...await nextApproval(), value: false}, second.connectionId)).status, 200);
  assert.equal((await searchB).status, 200);
  assert.doesNotMatch(JSON.stringify(results.get('search B')), new RegExp(oldChatMarker + '|SYNTHETIC_TURN_OF_A'));
  assert.notEqual(agents.at(-1).scratch, oldAgent.scratch);

  const approvedSearchB = turn(second.connectionId, 'search B with permission');
  assert.equal((await post('answer', await nextApproval(), second.connectionId)).status, 200);
  assert.equal((await approvedSearchB).status, 200);
  assert.match(JSON.stringify(results.get('search B with permission')), /SYNTHETIC_TURN_OF_A/);

  const contextB = turn(second.connectionId, 'context without consent');
  assert.equal((await post('answer', {...await nextApproval(), value: false}, second.connectionId)).status, 200);
  assert.equal((await contextB).status, 200);
  assert.doesNotMatch(JSON.stringify(results.get('context without consent')), new RegExp(attachmentMarker));
  assert.deepEqual((await files.histories())[0].messages[0], {question: oldChatMarker, answer: 'Gespeicherter Altverlauf'});
  await host.close();
  assert.deepEqual(await readdir(workspace), []);

  host = await createLessonChatHost(hostOptions);
  const restarted = await state();
  assert.deepEqual(restarted.status.accounts, []);
  callback(await begin(), 'fixture-after-restart', 'Account B');
  const reopened = await waitForPhase('connected');
  assert.match(JSON.stringify(reopened.messages), new RegExp(oldChatMarker));
  const afterRestart = turn(reopened.connectionId, 'search after restart');
  assert.equal((await post('answer', await nextApproval(), reopened.connectionId)).status, 200);
  assert.equal((await afterRestart).status, 200);
  assert.match(JSON.stringify(results.get('search after restart')), /SYNTHETIC_TURN_OF_A/);
});
