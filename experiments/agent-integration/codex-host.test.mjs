import {createHash, randomUUID} from 'node:crypto';
import {EventEmitter, once} from 'node:events';
import {mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPoll} from './test-support/poll.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createLessonChatHost, lessonChatPrefix} from './chat-host.mjs';
import {connectAppServer, openCodexAccount, defaultModel} from './app-server.mjs';
import {vendor} from './host-layout.mjs';
import {readJson} from './read-json.mjs';

const nativeMac = process.platform === 'darwin' && process.arch === 'arm64';
const runtime = vendor('node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex');

const until = createPoll({attempts: 100, intervalMs: 50});

// Keep the real process, sandbox, turn routing and rollout persistence.
// Only account RPCs and the loopback model are synthetic.
const macHost = {skip: !nativeMac, timeout: 45_000};
test('managed teacher session resumes the right thread, fences workspaces and stops in-flight use',
  macHost, t => managedTeacher(t, false));
test('personal Keychain profile restores the verified account and thread with a fresh process, then forgets it on logout',
  macHost, t => managedTeacher(t, true));

test('Astra separates source data, chains structured reads and emits verified worksheet images',
  macHost, t => managedTeacher(t, false, true));

async function managedTeacher(t, persistent, exerciseTools = false) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-codex-host-')));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  const kit = join(root, 'kit');
  const binary = await realpath(runtime);
  const lesson = {id: 'lesson', classId: 'group', seriesId: 'series', subjectId: 'english', title: 'Synthetische Stunde'};
  const basis = {archivePath: 'faecher/english/reihen/series/material', archiveSeriesId: 'series', scope: 'series'};
  const materials = [{path: 'probe.html', displayName: 'Dreisatz', kind: 'html'}];
  if (exerciseTools) lesson.materialBasis = basis;
  let host, rpc, held, workspaceId = 'SYNTHETIC_A';
  const calls = [];
  const prompts = [];
  let onSample;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, origin);
    if (url.pathname === '/api/archive/status') return res.end(JSON.stringify({available: true, archiveRoot: archive}));
    if (url.pathname === '/api/archive') return res.end(JSON.stringify({
      classes: [{id: lesson.classId, label: 'Klasse'}], catalog: {
        subjects: [{id: lesson.subjectId, classId: lesson.classId, label: 'Englisch'}],
        series: [{id: lesson.seriesId, subjectId: lesson.subjectId, label: 'Reihe'}], lessons: [lesson], trash: []},
    }));
    if (exerciseTools && url.pathname === '/api/archive/lessons/lesson/materials') {
      return res.end(JSON.stringify({lessonId:lesson.id, basis, materials}));
    }
    if (url.pathname !== '/responses') return host.handle(req, res, url);
    const body = await readJson(req, 2 * 1024 * 1024);
    prompts.push(JSON.stringify(body.input));
    res.writeHead(200, {'Content-Type': 'text/event-stream'});
    if (JSON.stringify(body.input.at(-1)).includes('HOLD_REQUEST')) {
      held = res;
      res.flushHeaders();
      return;
    }
    const id = randomUUID();
    const item = exerciseTools && prompts.length === 1 ? {
      type: 'custom_tool_call', namespace: 'functions', name: 'exec', call_id: randomUUID(),
      input: `
        const examples = await tools.kit__search_kit({overview:true});
        const ref = examples.structuredContent.references[0];
        const sample = await tools.kit__search_kit({previewPaths:ref.previewPaths});
        image(sample.structuredContent.images[0]);
        const catalog = await tools.sources__archive_request({action:'find', options:{series:'series'}});
        const lesson = catalog.structuredContent.lessons[0].id;
        const status = await tools.sources__lesson_status({});
        const canvas = await tools.materials__inspect_canvas({lesson:status.structuredContent.active.id});
        const clip = canvas.structuredContent.state.clips[0].number;
        const result = await tools.sources__archive_request({action:'materials', options:{lesson, compact:true}});
        const title = result.structuredContent.materials[0].title;
        const qr = ALL_TOOLS.find(t => t.name === 'media__generate_qr_code');
        const qrResult = await tools[qr.name]({text:title});
        const page = body => '<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Probe</title><link rel="stylesheet" href="style.css"></head><body><main data-tafelraum-page><h1>Probe</h1><p>Berechne 1 + 1.</p>' + body + '</main></body></html>';
        const resultPair = await tools.worksheets__stage_worksheet({
          title:'Probe', solutionTitle:'Lösung',
          worksheetHtml:page('<label for="sum">Summe</label><textarea id="sum"></textarea>'),
          solutionHtml:page('<p>Die Summe ist 2.</p>'),
          css:'@page{size:A4 portrait;margin:13mm}body{margin:0;color:#111;background:white}textarea{display:block;height:28mm}'
        });
        if (resultPair.isError) throw Error(resultPair.errorMessage);
        const {report, images} = resultPair.structuredContent;
        text(report);
        for (const url of images) image(url);
        text({lesson, title, clip, examples:ref.summary.includes('SYNTHETIC_KIT_ROW'), browser:ALL_TOOLS.some(t => t.name === 'websites__web_browser'), created:qrResult.includes('.png')});
      `,
    } : {id: randomUUID(), role: 'assistant', type: 'message', content: [{type: 'output_text', text: 'SYNTHETIC_REPLY'}]};
    for (const event of [
      {type: 'response.created', response: {id}},
      {type: 'response.output_item.done', item},
      {type: 'response.completed', response: {id, usage: {input_tokens: 10, output_tokens: 2, total_tokens: 12}}},
    ]) res.write('data: ' + JSON.stringify(event) + '\n\n');
    res.end();
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    held?.destroy();
    await host?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, {recursive: true, force: true});
  });
  await Promise.all([mkdir(archive), mkdir(workspace), mkdir(kit)]);
  const files = [];
  if (exerciseTools) {
    await mkdir(join(kit, 'docs/agent-references'), {recursive:true});
    const path = 'docs/agent-references/README.md';
    const row = '| [SYNTHETIC_KIT_ROW](sample/manifest.json) | Compare |';
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOQD6sFAAGKAPP3WdHFAAAAAElFTkSuQmCC', 'base64');
    for (const [file, bytes] of [['sample/manifest.json', Buffer.from('{}')], ['previews/sample.png', png]]) {
      const path = 'docs/agent-references/' + file;
      await mkdir(join(kit, path, '..'), {recursive:true});
      await writeFile(join(kit, path), bytes);
      files.push({path, bytes:bytes.length, sha256:createHash('sha256').update(bytes).digest('hex')});
    }
    await writeFile(join(kit, path), row);
    files.push({path, bytes:Buffer.byteLength(row), sha256:createHash('sha256').update(row).digest('hex')});
    await mkdir(join(kit, 'scripts'));
    await symlink(new URL('../../scripts/check-interactive-material.mjs', import.meta.url), join(kit, 'scripts/check-interactive-material.mjs'));
  }
  await writeFile(join(kit, 'agent-kit.json'), JSON.stringify({revision: 'synthetic', files}));
  const accounts = new Set();
  const persistentAccountDir = persistent ? join(root, 'account') : undefined;
  const start = () => createLessonChatHost({persistentAccountDir,
    previewOrigin: origin, archive, workspace, binary, live: true, personal: true, navigation: true, authoring: true,
    lessons: {
      kit: {appUrl: origin, root: kit, revision: 'synthetic', nodeBinary: process.execPath},
      context: async () => ({...lesson, ready: true}),
      authoringContext: async () => ({active: {id: lesson.id, ready: true}, canvasSessions: 1}),
      inspectCanvas: async id => {
        assert.equal(id, lesson.id);
        return {state: {revision: 'r1', objects: [], clips: [{id: 'clip-3', number: 3}]}};
      },
      withWorkspace() { return this; },
      archiveCommand: async action => action === 'find' ? {lessons:[lesson]}
        : action === 'materials' ? {lesson, lessonId:lesson.id, materials} : {lesson},
    },
    async openAccount(options) {
      const account = rpc = await openCodexAccount({binary, workspace, modelEndpoint: origin, ...options});
      const request = account.request;
      const key = account.profile;
      const {config} = await request('config/read', {});
      assert.equal(config.cli_auth_credentials_store, persistent ? 'keyring' : 'ephemeral');
      assert.equal((await request('account/read', {refreshToken: false})).account, null);
      account.request = async (method, params, signal) => {
        calls.push(method);
        if (method === 'account/read') return accounts.has(key)
          ? {account: {type: 'chatgpt', email: 'teacher@example.test'}, userId: 'SYNTHETIC_USER',
            workspaceRouting: {chatgptAccountId: workspaceId}}
          : {account: null};
        if (method === 'account/login/start') {
          accounts.add(key);
          return {type: 'chatgpt', authUrl: 'https://auth.openai.com/synthetic', loginId: 'login'};
        }
        if (method === 'account/logout') { accounts.delete(key); return {}; }
        const result = await request(method, params, signal);
        if (method === 'thread/sample') onSample?.(signal);
        return result;
      };
      return account;
    },
  });
  host = await start();
  const state = () => fetch(origin + lessonChatPrefix + 'state?lesson=' + lesson.id, {
    headers: {'X-Tafelraum-Agent': '1'},
  }).then(response => response.json());
  const post = (action, data = {}, connectionId) => fetch(origin + lessonChatPrefix + action, {
    method: 'POST', headers: {Origin: origin, 'Content-Type': 'application/json',
      ...(connectionId && {'X-Tafelraum-Chat-Connection': connectionId})}, body: JSON.stringify(data),
  });
  async function login() {
    const response = await post('login');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {authorizationUrl: 'https://auth.openai.com/synthetic'});
    rpc.events.emit('rpc:account/login/completed', {loginId: 'login', success: true});
    return until('verified login', async () => {
      const view = await state();
      return view.status.phase === 'connected' && view;
    });
  }
  const {conversationId} = await state();
  const turn = (connectionId, text, clientTurnId = randomUUID()) => post('turn', {
    conversationId, clientTurnId, lessonId: lesson.id, text,
  }, connectionId);

  const first = await login();
  assert.equal(first.status.model, defaultModel);
  assert.equal(first.collection, false);
  assert.equal((await post('collection', {granted: true}, first.connectionId)).status, 200);
  assert.equal((await post('work-mode', {mode: 'prepare', expectedMode: 'confirm'}, first.connectionId)).status, 200);
  const answer = await turn(first.connectionId, 'SYNTHETIC_QUESTION');
  assert.equal(answer.status, 200);
  const receipt = await answer.json();
  assert.equal(receipt.text, 'SYNTHETIC_REPLY');
  if (exerciseTools) {
    const firstInput = JSON.parse(prompts[0]);
    assert.deepEqual(firstInput.at(-1).content.map(part => part.text), ['SYNTHETIC_QUESTION']);
    const titles = input => input.filter(item => item.namespace === 'agent' && item.name === 'active')
      .map(item => JSON.parse(item.output).active.title);
    assert.deepEqual(titles(firstInput), [lesson.title]);
    assert.doesNotMatch(JSON.stringify(firstInput.filter(item => item.role === 'developer')), /Synthetische Stunde/);
    const tools = JSON.stringify(firstInput.find(item => item.type === 'additional_tools'));
    const initial = JSON.stringify(firstInput);
    assert.doesNotMatch(initial, /SYNTHETIC_KIT_ROW/);
    assert.match(initial, /- sources: Find/);
    assert.match(initial, /- kit: Search/);
    assert.match(tools, /search_materials/);
    assert.match(tools, /read_material/);
    assert.doesNotMatch(tools, /lesson_status|archive_request|inspect_canvas|search_kit|generate_qr_code|web_browser/);
    const output = JSON.parse(prompts[1]).at(-1);
    assert.equal(output.type, 'custom_tool_call_output');
    const report = output.output.map(part => part.text).join(' ');
    assert.match(report, /Beleg-ID/);
    assert.doesNotMatch(report, /base64/);
    const previews = output.output.filter(part => part.type === 'input_image');
    assert.equal(previews.length, 5);
    for (const part of previews) assert.match(part.image_url, /^data:image\/png;base64,/);
    assert.deepEqual(JSON.parse(output.output.at(-1).text), {lesson:lesson.id, title:'Dreisatz', clip:3, examples:true, browser:true, created:true});
    const old = lesson.title;
    assert.equal((await turn(first.connectionId, 'SAME')).status, 200);
    assert.deepEqual(titles(JSON.parse(prompts.at(-1))), [old]);
    lesson.title = 'Geänderte Stunde';
    assert.equal((await turn(first.connectionId, 'CHANGED')).status, 200);
    assert.deepEqual(titles(JSON.parse(prompts.at(-1))), [old, lesson.title]);
    assert.equal(calls.filter(method => method === 'thread/start').length, 1);
    return;
  }
  if (persistent) {
    assert.equal(receipt.canSuggest, true);
    const suggest = (turnId, account = first.connectionId) => post('suggest', {conversationId, turnId}, account);
    assert.equal((await suggest(receipt.turnId, 'stale')).status, 409);
    assert.deepEqual(await (await suggest(randomUUID())).json(), {});
    assert.deepEqual(await (await suggest(receipt.turnId)).json(), {text: 'SYNTHETIC_REPLY'});
    assert.deepEqual(await (await suggest(receipt.turnId)).json(), {});
    assert.equal(prompts.length, 2);
    assert.match(prompts.at(-1), /wahrscheinlichste nächste Nachricht/);
    const sampled = await state();
    assert.equal(sampled.messages.length, 1);
    assert.equal(sampled.suggestionTurnId, receipt.turnId);
    // An archive change can invalidate the sample without changing chatVersion.
    host.sourcesRemoved(['other-lesson']);
    const poll = await fetch(origin + lessonChatPrefix + 'state?lesson=' + lesson.id + '&version=' + sampled.chatVersion,
      {headers: {'X-Tafelraum-Agent': '1'}}).then(response => response.json());
    assert.equal(poll.status.phase, 'connected');
    assert.equal(poll.messages, undefined);
    assert.equal(poll.suggestionTurnId, undefined);
    const profile = rpc.profile;
    await host.close();
    assert.ok(rpc.stopped);
    assert.deepEqual(await readdir(persistentAccountDir), ['connection.json']);
    host = await start();
    const restored = await state();
    assert.equal(restored.status.phase, 'connected');
    assert.equal(rpc.profile, profile);
    assert.equal(restored.conversationId, conversationId);
    assert.notEqual(restored.connectionId, first.connectionId);
    assert.equal((await turn(first.connectionId, 'STALE')).status, 409);
    const further = await turn(restored.connectionId, 'FURTHER_QUESTION');
    assert.equal(further.status, 200);
    assert.doesNotMatch(prompts.at(-1), /wahrscheinlichste nächste Nachricht/);
    assert.equal(calls.filter(method => method === 'account/login/start').length, 1);
    assert.ok(calls.includes('thread/resume'));
    assert.ok(!calls.includes('thread/inject_items'));
    // Revoke the actual source while a successful native sample is returning.
    let revoked = false;
    onSample = signal => {
      host.sourcesRemoved(['other-lesson']);
      assert.ok(signal.aborted);
      host.sourcesRemoved([lesson.id]);
      revoked = true;
    };
    const next = await further.json();
    assert.equal(next.canSuggest, true);
    assert.deepEqual(await (await suggest(next.turnId, restored.connectionId)).json(), {});
    assert.ok(revoked);
    assert.equal((await state()).suggestionTurnId, undefined);
    assert.equal((await post('logout', {}, restored.connectionId)).status, 200);
    assert.equal(accounts.size, 0);
    assert.deepEqual(await readdir(persistentAccountDir), []);
    await host.close();
    host = await start();
    assert.equal((await state()).status.phase, 'disconnected');
    return;
  }
  // The renderer closes while the last chunk of the suggestion request is read.
  assert.equal(receipt.canSuggest, true);
  const closed = new EventEmitter();
  await host.handle({
    method: 'POST',
    headers: {origin, 'content-type': 'application/json', 'x-tafelraum-chat-connection': first.connectionId},
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify({conversationId, turnId: receipt.turnId}));
      closed.destroyed = true;
      closed.emit('close');
    },
  }, closed, new URL(lessonChatPrefix + 'suggest', origin));
  assert.equal(calls.includes('thread/sample'), false);
  assert.equal(closed.listenerCount('close'), 0);
  assert.equal((await state()).suggestionTurnId, undefined);
  assert.equal((await post('logout', {}, first.connectionId)).status, 200);
  assert.ok(calls.includes('account/logout'));
  assert.ok(rpc.stopped);
  const local = await readdir(workspace, {recursive: true});
  assert.ok(local.some(name => /^collection-[a-f0-9]{64}\.json$/.test(name)));
  assert.ok(!local.some(name => name.startsWith('connection-') || name.endsWith('auth.json')));
  assert.ok(!(await readdir(archive, {recursive: true})).some(path => path.endsWith('auth.json')));

  const second = await login();
  assert.notEqual(first.connectionId, second.connectionId);
  assert.equal(second.workMode, 'prepare');
  assert.equal(second.collection, true);
  assert.equal((await turn(first.connectionId, 'STALE')).status, 409);
  assert.equal((await turn(second.connectionId, 'FURTHER_QUESTION')).status, 200);
  assert.ok(calls.includes('thread/resume'));
  assert.ok(!calls.includes('thread/inject_items'));
  assert.match(prompts.at(-1), /SYNTHETIC_QUESTION/);
  assert.equal(prompts.length, 2);

  workspaceId = 'SYNTHETIC_B';
  rpc.events.emit('rpc:account/updated', {authMode: 'chatgpt'});
  await until('workspace mismatch', async () => (await state()).status.phase === 'error');
  assert.equal((await turn(second.connectionId, 'OLD_WORKSPACE')).status, 409);
  const third = await login();
  assert.equal(third.workMode, 'confirm');
  assert.equal(third.collection, false);
  assert.equal((await post('collection', {granted: true}, third.connectionId)).status, 200);
  const interruptedId = randomUUID();
  const interrupted = turn(third.connectionId, 'HOLD_REQUEST', interruptedId);
  await until('stream before interrupt', () => held);
  assert.equal((await post('interrupt', {conversationId, turnId: interruptedId}, third.connectionId)).status, 200);
  assert.equal((await (await interrupted).json()).interrupted, true);
  await until('stream closure after interrupt', () => held.destroyed);
  assert.equal((await state()).connectionId, third.connectionId);
  held = undefined;
  const running = turn(third.connectionId, 'HOLD_REQUEST');
  await until('stream before revocation', () => held);
  const revocation = await post('collection', {granted: false}, third.connectionId);
  await until('stream closure after revocation', () => held.destroyed);
  assert.equal((await running).status, 409);
  assert.equal(prompts.length, 4);
  await until('revoked connection', async () => (await state()).status.phase === 'error');
  const fourth = await login();
  assert.equal(fourth.collection, false);
  assert.equal(revocation.status, 200);

  held = undefined;
  const preparing = turn(fourth.connectionId, 'HOLD_REQUEST');
  await until('stream before mode change', () => held);
  const reduced = await post('work-mode', {mode: 'draft', expectedMode: 'confirm'}, fourth.connectionId);
  assert.equal(reduced.status, 200);
  assert.equal((await preparing).status, 409);
  await until('stream closure after mode change', () => held.destroyed);
  await until('connection reset after mode change', async () => (await state()).status.phase === 'error');
  assert.equal((await login()).workMode, 'draft');
}

test('a process falling back to default credential storage is rejected before login', {
  skip: process.platform === 'win32',
}, async t => {
  const workspace = await mkdtemp(join(tmpdir(), 'tafelraum-config-failure-'));
  t.after(() => rm(workspace, {recursive: true, force: true}));
  const binary = join(workspace, 'synthetic.mjs');
  const log = join(workspace, 'methods');
  const environments = join(workspace, 'environments');
  await writeFile(binary, `#!${process.execPath}
import {createInterface} from 'node:readline';
import {appendFileSync} from 'node:fs';
import {dirname} from 'node:path';
const {HOME, CODEX_HOME, TMPDIR} = process.env;
appendFileSync(${JSON.stringify(environments)}, JSON.stringify({
  home: HOME === undefined ? 'unset' : HOME === CODEX_HOME ? 'isolated' : 'other',
  profile: CODEX_HOME === dirname(process.cwd()) && TMPDIR === CODEX_HOME,
}) + '\\n');
for await (const line of createInterface({input: process.stdin})) {
  const {id, method} = JSON.parse(line);
  appendFileSync(${JSON.stringify(log)}, method + '\\n');
  if (id === undefined) continue;
  const config = {cli_auth_credentials_store: 'file', web_search: 'disabled', default_permissions: 'tafelraum_search',
    agents: {enabled: false}, features: {image_generation: false}};
  console.log(JSON.stringify({id, result: method === 'config/read' ? {config} : {}}));
}
`, {mode: 0o700});
  await assert.rejects(openCodexAccount({binary, workspace}), /geschützte Codex-Profil/);
  assert.deepEqual((await readFile(log, 'utf8')).trim().split('\n'), ['initialize', 'initialized', 'config/read']);
  assert.ok(!(await readdir(workspace)).some(file => file.startsWith('connection-')));
  if (nativeMac) {
    const {createCodexSession} = await import('./codex-session.mjs');
    const persistentAccountDir = join(await realpath(workspace), 'account');
    const session = createCodexSession({persistentAccountDir,
      openAccount: options => openCodexAccount({binary, workspace, ...options})});
    try {
      await assert.rejects(session.begin(), /nicht bestätigt/);
      assert.deepEqual((await readFile(log, 'utf8')).trim().split('\n'),
        ['initialize', 'initialized', 'config/read', 'initialize', 'initialized', 'config/read']);
      // An isolated HOME on the Keychain process hides the macOS default
      // Keychain. Both processes must still use only their own CODEX_HOME.
      assert.deepEqual((await readFile(environments, 'utf8')).trim().split('\n').map(line => JSON.parse(line)),
        [{home: 'isolated', profile: true}, {home: 'unset', profile: true}]);
      assert.deepEqual(await readdir(persistentAccountDir), []);
    } finally { await session.close(); }
  }
});

test('a broken native stream after dispatch cannot repeat a product operation', {
  skip: !nativeMac, timeout: 20_000,
}, async t => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'tafelraum-reconnect-'));
  let attempts = 0, effects = 0, drop;
  const peer = createServer(async (req, res) => {
    await readJson(req, 2 * 1024 * 1024);
    attempts++;
    res.writeHead(200, {'Content-Type': 'text/event-stream'});
    const item = {type: 'function_call', namespace: 'materials', name: 'inspect_canvas', call_id: randomUUID(), arguments: '{}'};
    res.write('data: ' + JSON.stringify({type: 'response.output_item.done', item}) + '\n\n');
    drop = () => res.end();
    if (attempts > 1) res.end();
  }).listen(0, '127.0.0.1');
  let rpc;
  t.after(async () => {
    await rpc?.close();
    peer.closeAllConnections();
    peer.close();
    await rm(root, {recursive: true, force: true});
  });
  await once(peer, 'listening');
  rpc = await openCodexAccount({binary: await realpath(runtime), workspace: root,
    modelEndpoint: 'http://127.0.0.1:' + peer.address().port});
  const kit = {root: await mkdtemp(join(root, 'kit-')), revision: 'synthetic'};
  await writeFile(join(kit.root, 'agent-kit.json'), JSON.stringify({...kit, files: []}));
  const agent = await connectAppServer({kit, workspace: await mkdtemp(join(root, 'work-')),
    navigation: true, personal: true, chatgpt: {model: 'gpt-6.1-sol', rpc, async verifyAccount() {}}});
  await assert.rejects(agent.turn({conversationId: randomUUID(), text: 'synthetic', context: {},
    author: {call() {
      effects++;
      drop();
      return [{type: 'inputText', text: JSON.stringify({state:{objects:[]}})}];
    }, evidence() {}, close() {}}}), /Agentenauftrag/);
  assert.equal(effects, 1);
  assert.equal(attempts, 1);
  await agent.close();
});

test('a crashed account process releases its profile even when a helper inherited stdout', {
  skip: process.platform === 'win32',
}, async t => {
  const workspace = await mkdtemp(join(tmpdir(), 'tafelraum-crash-'));
  t.after(() => rm(workspace, {recursive: true, force: true}));
  const binary = join(workspace, 'synthetic.mjs');
  await writeFile(binary, `#!${process.execPath}
import {spawn} from 'node:child_process';
process.stdin.once('data', () => {
  spawn('/bin/sleep', ['6'], {stdio: ['ignore', 'inherit', 'ignore']});
  process.exit(1);
});
`, {mode: 0o700});
  const started = Date.now();
  await assert.rejects(openCodexAccount({binary, workspace}), /Codex App Server wurde beendet/);
  assert.ok(Date.now() - started < 4500, 'shutdown waited for the inherited pipe');
  assert.deepEqual(await readdir(workspace), ['synthetic.mjs']);
});
