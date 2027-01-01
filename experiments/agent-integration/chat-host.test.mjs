import {startTurnDiagnostics} from './turn-diagnostics.mjs';
import {createHash, randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {EventEmitter, once} from 'node:events';
import {mkdtemp, mkdir, readdir, readFile, realpath, rename, rm, stat, utimes, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {testPhases} from './test-support/phases.mjs';
import {createPoll} from './test-support/poll.mjs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createArchiveMiddleware} from '../../prototypes/surface-shell-a-b/archive-server.mjs';
import {createLessonChatHost, lessonChatPrefix as prefix} from './chat-host.mjs';
import {connectAppServer, listNativeModels} from './app-server.mjs';
import {createLiveTurn} from './live-turn.mjs';
import {kitRoot, vendor, mediaRuntime} from './host-layout.mjs';
import {attachment, openLessonFiles} from './lesson-files.mjs';
import {readJson} from './read-json.mjs';
import {replyAsFixture} from './model-fixture.mjs';
import {createInterface} from 'node:readline';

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

async function writeLegacyHistory(archive, message) {
  const name = createHash('sha256').update(a.id).digest('hex');
  const folder = join(archive, '_private', 'lesson-agent', name);
  await mkdir(folder, {recursive: true, mode: 0o700});
  const path = join(folder, 'chat.json');
  const original = JSON.stringify({schemaVersion: 1, lessonId: a.id, messages: [message], updatedAt: '2026-01-01T10:00:00Z'});
  await writeFile(path, original);
  return {path, original};
}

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

const until = createPoll({attempts: 150, intervalMs: 50});

test('bundled model/list reports Astra effort and distinct input and service capabilities', {skip: !nativeMac}, async () => {
  const models = await listNativeModels(await realpath(runtime));
  const astra = models.get('gpt-6.3-astra');
  assert.ok(astra.supportedReasoningEfforts.some(entry => entry.reasoningEffort === 'persistent'));
  assert.ok(astra.serviceTiers.some(tier => tier.id === 'priority'));
  assert.ok(astra.inputModalities.includes('audio'));
  assert.ok(!astra.inputModalities.includes('video'));
  assert.ok(models.has('gpt-6.2-sol'));
});

test('the offline starter exercises native tool dispatch for a worksheet and its revision', {skip: !nativeMac, timeout: 30_000}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-starter-')));
  const home = join(root, 'home');
  const workspace = join(root, 'workspace');
  const fixture = createServer((req, res) => replyAsFixture(req, res)).listen(0, '127.0.0.1');
  let agent;
  t.after(async () => {
    await agent?.close();
    fixture.closeAllConnections();
    fixture.close();
    await rm(root, {recursive: true, force: true});
  });
  await once(fixture, 'listening');
  await Promise.all([mkdir(home), mkdir(workspace)]);
  agent = await connectAppServer({binary: await realpath(runtime), home, workspace, kit: {root: fileURLToPath(kitRoot)},
    modelEndpoint: 'http://127.0.0.1:' + fixture.address().port});
  const revisions = [];
  const earlier = {lesson: 'Probe', reference: 'Zuerst eine Beobachtung nennen'};
  for (const text of ['Erstelle ein Arbeitsblatt.', 'Ergänze einen Satzanfang.']) {
    const result = await agent.turn({conversationId: 'starter', context: {earlier}, text,
      async place(revision, signal) {
        signal.throwIfAborted();
        revisions.push(revision);
        return {earlier, persisted: true};
      }});
    assert.equal(result.applied.persisted, true);
    assert.equal(result.authoring, undefined);
  }
  assert.deepEqual(revisions, [false, true]);
});

function userTexts(request) {
  return request.input.filter(item => item.role === 'user')
    .flatMap(item => item.content.filter(part => part.type === 'input_text').map(part => part.text))
    // Codex also sends interruption and workspace records in the user role.
    .filter(text => !/^<(turn_aborted|environment_context)>\n[\s\S]+\n<\/\1>$/.test(text));
}

test('Codex forwards the selected model and injects fallback input without inventing a reply', {skip: !nativeMac, timeout: 30_000}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-chat-model-')));
  const home = join(root, 'home');
  const kit = join(root, 'kit');
  const workspace = join(root, 'workspace');
  const model = 'gpt-6.1-terra';
  const requests = [];
  await Promise.all([home, kit, workspace].map(path => mkdir(path)));
  await writeFile(join(kit, 'agent-kit.json'), JSON.stringify({revision: 'synthetic', files: []}));
  const fixture = createServer(async (req, res) => {
    requests.push({authorization: req.headers.authorization, ...await readJson(req, 2 * 1024 * 1024)});
    modelReply(res, {id: randomUUID(), type: 'message', role: 'assistant', content: [{type: 'output_text', text: 'Synthetische Modellantwort.'}]});
  }).listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  let agent;
  t.after(async () => {
    await agent?.close();
    fixture.closeAllConnections();
    await new Promise(resolve => fixture.close(resolve));
    await rm(root, {recursive: true, force: true});
  });
  agent = await connectAppServer({
    binary: await realpath(runtime), home, workspace, kit: {root: kit, revision: 'synthetic'},
    navigation: true, personal: true, checkAccess: () => true,
    chatgpt: {model}, modelEndpoint: 'http://127.0.0.1:' + fixture.address().port,
  });
  const result = await agent.turn({conversationId: randomUUID(), effort: 'medium', text: 'Welcher Auftrag ist offen?',
    context: {recall: [{question: 'Färbe die Karte blau.'}, {question: 'Weiter.'}]},
    author: {evidence() {}, close() {}}, progress() {}});
  assert.equal(result.text, 'Synthetische Modellantwort.');
  assert.equal(result.model, model);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].authorization, undefined);
  assert.equal(requests[0].model, model);
  assert.equal(requests[0].store, false);
  assert.equal(requests[0].stream, true);
  assert.equal(requests[0].reasoning.effort, 'medium');
  assert.deepEqual(userTexts(requests[0]).slice(-3),
    ['Färbe die Karte blau.', 'Weiter.', 'Welcher Auftrag ist offen?']);
  assert.ok(!requests[0].input.some(item => item.role === 'assistant'));
});

test('native fixture retries retain confirmed results, revocation blocks the next turn', {skip: !nativeMac, timeout: 45_000}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-native-retry-')));
  const home = join(root, 'home');
  const kit = join(root, 'kit');
  const workspace = join(root, 'workspace');
  await Promise.all([home, kit, workspace].map(path => mkdir(path)));
  await writeFile(join(kit, 'agent-kit.json'), JSON.stringify({revision: 'synthetic', files: []}));
  let allowed = true;
  let mode = 'retry';
  let calls = 0;
  let effects = 0;
  let reportAttempt;
  let dropToolStream;
  const tool = id => ({type: 'function_call', call_id: id, namespace: 'materials', name: 'inspect_canvas', arguments: '{"lesson":"synthetic"}'});
  const answer = {id: 'answer', type: 'message', role: 'assistant', content: [{type: 'output_text', text: 'Recovered'}]};
  const fixture = createServer(async (req, res) => {
    const body = await readJson(req, 2 * 1024 * 1024);
    calls++;
    reportAttempt?.();
    if (mode === 'incomplete tool stream') {
      res.writeHead(200, {'Content-Type': 'text/event-stream'});
      res.write('data: ' + JSON.stringify({type: 'response.output_item.done', item: tool('incomplete')}) + '\n\n');
      dropToolStream = () => res.end();
      return;
    }
    if (mode === 'interrupt') {
      res.writeHead(200, {'Content-Type': 'text/event-stream'}).flushHeaders();
      return;
    }
    if (calls === 1) return req.socket.destroy();
    if (calls === 2) return res.writeHead(503).end();
    const recorded = body.input.some(item => item.type === 'function_call_output' && item.call_id === 'confirmed');
    if (calls === 3) return modelReply(res, tool('confirmed'));
    assert.equal(recorded, true);
    if (calls === 4) return res.writeHead(503).end();
    modelReply(res, answer);
  }).listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  let agent;
  t.after(async () => {
    await agent?.close();
    fixture.closeAllConnections();
    await new Promise(resolve => fixture.close(resolve));
    await rm(root, {recursive: true, force: true});
  });
  const conversationId = randomUUID();
  agent = await connectAppServer({
    binary: await realpath(runtime), home, workspace, kit: {root: kit, revision: 'synthetic'},
    navigation: true, personal: true, checkAccess: () => allowed,
    chatgpt: {model: 'gpt-6.1-sol'}, modelEndpoint: 'http://127.0.0.1:' + fixture.address().port,
  });
  const diagnostics = startTurnDiagnostics({});
  function turn(liveTurn) {
    return agent.turn({conversationId, text: mode, context: {}, liveTurn, diagnostics,
      author: {call() {
        effects++;
        dropToolStream?.();
        return [{type: 'inputText', text: JSON.stringify({state: {objects: []}})}];
      }, evidence() {}, close() {}}});
  }
  assert.equal((await turn()).text, 'Recovered');
  const trace = diagnostics.snapshot('completed');
  assert.ok(trace.events.some(row => row.kind === 'native-thread' && row.threadId));
  assert.ok(trace.events.some(row => row.kind === 'native-turn' && row.turnId));
  assert.ok(trace.events.some(row => row.kind === 'tool' && row.name === 'inspect_canvas' && row.sent));
  assert.doesNotMatch(JSON.stringify(trace), /synthetic|Recovered/);
  assert.equal(calls, 5);
  assert.equal(effects, 1);

  mode = 'interrupt';
  const liveTurn = createLiveTurn(conversationId, mode, []);
  const started = new Promise(resolve => { reportAttempt = resolve; });
  const interrupted = turn(liveTurn);
  await started;
  liveTurn.stop();
  assert.equal((await interrupted).interrupted, true);
  assert.equal(calls, 6);
  assert.equal(effects, 1);

  mode = 'incomplete tool stream';
  await assert.rejects(turn(), /Agentenauftrag/);
  assert.equal(calls, 7);
  assert.equal(effects, 2);

  const beforeRevoke = calls;
  allowed = false;
  await assert.rejects(turn(), /Quellenzugriff/);
  assert.equal(calls, beforeRevoke);
  assert.equal(effects, 2);
});

test('native model requests follow the host connection and current source rights', {skip: !nativeMac, timeout: 90_000}, async () => {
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
    if (!['/model/responses', '/other-model/responses'].includes(url.pathname)) return chat.handle(req, res, url);
    const body = await readJson(req, 2 * 1024 * 1024);
    const user = body.input.findLast(item => item.role === 'user');
    const prompt = user.content[0].text;
    const toolResults = body.input.slice(body.input.lastIndexOf(user) + 1).filter(item =>
      item.type === 'function_call_output' || item.type === 'custom_tool_call_output');
    const toolResult = toolResults.length > 0;
    const call = (name, args) => ({type: 'function_call', namespace: ['exec_command', 'read_material'].includes(name) ? undefined
      : ['browser', 'inspect_canvas', 'view_canvas'].includes(name) ? 'materials' : 'sources', call_id: randomUUID(), name, arguments: JSON.stringify(args)});
    const shell = script => call('exec_command', {cmd: "node -e '" + script + "'", login: false, yield_time_ms: 5000});
    requests.push({prompt, body: JSON.stringify(body)});
    if (prompt.startsWith('stream until ') || (prompt === 'search collection then trash' && toolResult)) {
      heldResponse = res;
      res.writeHead(200, {'Content-Type': 'text/event-stream'});
      res.flushHeaders();
      return;
    }
    const id = randomUUID();
    let item = {type: 'message', id, role: 'assistant', content: [{type: 'output_text', text: 'Synthetische Antwort'}]};
    if (!toolResult && prompt.startsWith('read foreign')) {
      item = {type: 'function_call', call_id: id, name: 'read_material', arguments: JSON.stringify({lesson: b.id, path: 'foreign.pdf'})};
    } else if (!toolResult && prompt === 'confirm link') {
      item = call('archive_request', {action: 'link', options: {lesson: a.id, link: 'https://example.org'}});
    } else if (!toolResult && prompt === 'search collection then trash') {
      item = call('search_lesson_chats', {scope: 'collection', query: 'SYNTHETIC_OTHER_CHAT'});
    } else if (!toolResult && prompt === 'browser structured actions') {
      item = call('browser', {target: 'kit', path: 'docs/agent-references/english-drug-harm-reading',
        actions: [{type: 'read', offset: 1}]});
    } else if (!toolResult && prompt === 'inspect before restart') {
      item = call('inspect_canvas', {lesson: a.id});
    } else if (!toolResult && ['private canvas pixels', 'external canvas pixels'].includes(prompt)) {
      const args = {lesson: a.id, elementId: prompt === 'private canvas pixels' ? 'fixture-material' : 'external'};
      item = {type: 'custom_tool_call', namespace: 'functions', name: 'exec', call_id: id,
        input: `const result = await tools.materials__view_canvas(${JSON.stringify(args)});
          const {revision, images} = result.structuredContent;
          text(revision);
          image(images[0]);`};
    } else if (!toolResult && prompt === 'fresh after restart') {
      item = call('search_lesson_chats', {scope: 'conversation', query: 'SYNTHETIC_RECALL_AFTER_RESTART'});
    } else if (!toolResult && prompt.startsWith('search old chat')) {
      item = {type: 'function_call', call_id: id, namespace: 'sources', name: 'search_lesson_chats',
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
  const get = (lesson, conversationId, approval) => fetch(origin + prefix + 'state?' + new URLSearchParams({
    lesson, ...(conversationId ? {conversationId} : {}), ...(approval ? {approval} : {}),
  }), {headers: {'X-Tafelraum-Agent': '1'}}).then(res => res.json());
  const post = (action, data, connectionId) => fetch(origin + prefix + action, {
    method: 'POST', headers: {Origin: origin, 'Content-Type': 'application/json',
      ...(connectionId ? {'X-Tafelraum-Chat-Connection': connectionId} : {})}, body: JSON.stringify(data),
  });
  let conversationId;
  const turn = (text, data = {}) => post('turn', {conversationId, clientTurnId: randomUUID(), lessonId: active?.id, text, ...data});
  const approval = async () => until('approval request', async () => {
    const {running} = await get(a.id, conversationId);
    return running?.pending && {conversationId: running.conversationId, turnId: running.id, requestId: running.pending.id, value: true};
  });
  try {
    await Promise.all([archive, workspace, home].map(directory => mkdir(directory)));
    await persistCatalog();
    await mkdir(join(archive, archivePath), {recursive: true});
    await writeFile(join(archive, archivePath, removedPath), exportedMarker);
    await writeFile(join(archive, archivePath, retainedPath), retainedMarker);
    await writeFile(join(archive, archivePath, 'foreign.pdf'), sourceMarker);
    const files = await openLessonFiles(archive);
    await writeLegacyHistory(archive, {question: oldChatMarker, answer: 'Alter vertraulicher Verlauf',
      references: [{kind: 'material', lessonId: a.id, path: retainedPath, title: 'Alte Quelle'}]});
    const file = attachment({name: 'Synthetische Anlage.txt', type: 'text/plain', data: Buffer.from(attachmentMarker).toString('base64')});
    await files.saveContext(a.id, file);
    const staged = [];
    const htmlPath = 'interaktiv/arbeitsblatt';
    const htmlRoot = join(archive, archivePath, htmlPath);
    await mkdir(htmlRoot, {recursive: true});
    await writeFile(join(htmlRoot, 'manifest.json'), JSON.stringify({format: 'tafelraum-interactive-html',
      schemaVersion: 1, id: 'arbeitsblatt', title: 'Synthetisches Blatt', entry: 'index.html',
      defaultViewport: {width: 800, height: 600}}));
    await writeFile(join(htmlRoot, 'index.html'), '<p>Erste Fassung</p>');
    const screenshot = 'data:image/png;base64,' + (await readFile(new URL(
      '../../prototypes/surface-shell-a-b/public/icons/tafelraum-32.png', import.meta.url))).toString('base64');
    async function captureCanvas(id, elementId) {
      assert.equal(id, a.id);
      assert.ok(['fixture-material', 'external'].includes(elementId));
      return {image: screenshot, revision: 'snapshot:1', persistent: elementId === 'fixture-material',
        materialPaths: elementId === 'fixture-material' ? [archivePath + '/' + htmlPath] : []};
    }
    const kit = {root: fileURLToPath(kitRoot), appUrl: origin,
      revision: JSON.parse(await readFile(new URL('agent-kit.json', kitRoot), 'utf8')).revision};
    const lessons = {
      kit,
      async readInventory(lesson) {
        const response = await fetch(origin + '/api/archive/lessons/' + lesson.id + '/materials?readOnly=1');
        assert.equal(response.status, 200);
        return response.json();
      },
      async inspectCanvas(id) {
        assert.equal(id, a.id);
        return {state:{revision:'SYNTHETIC_OLD_CANVAS_REVISION', objects:[{id:'pinned-note'}], clips:[]}};
      },
      async context() { if (!active) throw Error('Keine Lehreransicht'); return {...active, ready: true}; },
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
      lessons, navigation: true, authoring: true, personal: true, captureCanvas});
    const offline = await get('');
    assert.equal(offline.status.phase, 'disconnected');
    assert.match(JSON.stringify(offline.messages), new RegExp(oldChatMarker));
    conversationId = (await (await post('conversation', {op: 'create'})).json()).conversationId;
    const foreignId = (await (await post('conversation', {op: 'create'})).json()).conversationId;
    await post('conversation', {op: 'select', conversationId});
    await chat.startFixture(origin + '/model');
    const boardTurn = {clientTurnId: randomUUID()};
    assert.equal((await turn('warm start', {...boardTurn, canvasRevision: randomUUID() + ':3'})).status, 400);
    assert.equal((await turn('warm start', {...boardTurn, canvasRevision: '*'})).status, 400);
    assert.equal((await turn('warm start', boardTurn)).status, 200);
    assert.equal((await turn('warm start', boardTurn)).status, 200);
    assert.equal((await turn('changed request', boardTurn)).status, 409);
    const unused = attachment({name: 'Unseen.txt', type: 'text/plain', data: Buffer.from('unused context').toString('base64')});
    await files.saveContext(a.id, unused);
    const oldStage = staged.at(-1);
    assert.equal((await post('context-remove', {lessonId: a.id, id: unused.id})).status, 200);
    await writeFile(join(oldStage, 'private-proof.txt'), oldChatMarker);
    assert.equal((await turn('legitimate follow-up')).status, 200);
    assert.equal(staged.at(-1), oldStage);
    assert.ok(!requests.some(item => item.body.includes(oldChatMarker)));
    assert.match(requests.find(item => item.prompt === 'legitimate follow-up').body, /warm start/);
    const cacheKey = prompt => JSON.parse(requests.find(item => item.prompt === prompt).body).prompt_cache_key;
    assert.ok(cacheKey('warm start'));
    assert.equal(cacheKey('warm start'), cacheKey('legitimate follow-up'));

    assert.equal((await turn('read foreign without archive')).status, 200);
    assert.ok(requests.some(item => item.prompt === 'read foreign without archive' && item.body.includes('ohne Rückfrage')));
    assert.ok(!requests.some(item => item.body.includes(sourceMarker)));
    const success = turn('confirm link');
    const pending = await approval();
    const redacted = {id: pending.turnId, conversationId, pendingRequestId: pending.requestId, pendingApprovalId: pending.requestId};
    assert.equal((await post('conversation', {op: 'select', conversationId: foreignId})).status, 200);
    assert.deepEqual((await get(b.id, foreignId)).running, redacted);
    assert.deepEqual((await get(b.id, foreignId, pending.requestId)).running, redacted);
    assert.equal((await post('answer', {...pending, conversationId: foreignId})).status, 409);
    assert.equal((await post('interrupt', {conversationId: foreignId, turnId: pending.turnId})).status, 409);
    const originState = await get(a.id, conversationId);
    assert.equal((await post('conversation', {op: 'trash', conversationId, revision: originState.revision})).status, 409);
    assert.equal((await post('answer', {...pending, value: false})).status, 200);
    assert.equal((await success).status, 200);
    const connectionId = (await get(a.id, conversationId)).connectionId;
    const setArchive = async granted => assert.equal((await post('collection', {granted}, connectionId)).status, 200);
    await setArchive(true);
    assert.equal((await turn('read foreign with archive')).status, 200);
    assert.ok(requests.some(item => item.prompt === 'read foreign with archive' && item.body.includes(sourceMarker)));
    await setArchive(false);
    assert.equal((await turn('new generation')).status, 200);
    assert.notEqual(staged.at(-1), oldStage);
    assert.ok(!requests.find(item => item.prompt === 'new generation').body.includes(sourceMarker));
    await until('old staging cleanup', async () => stat(oldStage).then(() => false, error => error.code === 'ENOENT'));

    let releaseTool;
    holdTool = new Promise(resolve => { releaseTool = resolve; });
    const reading = new Promise(resolve => { toolStarted = resolve; });
    await setArchive(true);
    const revoked = turn('read foreign then revoke');
    try {
      await reading;
      trash.push({kind: 'series', id: b.seriesId});
      await persistCatalog();
      assert.equal((await get(b.id, conversationId)).running, undefined);
    } finally { releaseTool(); }
    assert.equal((await revoked).status, 409);
    assert.equal(requests.filter(item => item.prompt === 'read foreign then revoke').length, 1);
    assert.ok(!requests.some(item => item.prompt === 'read foreign then revoke' && item.body.includes(sourceMarker)));

    await setArchive(false);
    const streaming = turn('stream until revoked', {saved: [file.id], contextLessonId: a.id});
    await Promise.race([until('stream before context removal', () => heldResponse), streaming.then(async response => {
      assert.fail('Streaming ended early: ' + response.status + ' ' + await response.clone().text());
    })]);
    assert.equal((await post('context-remove', {lessonId: a.id, id: file.id})).status, 200);
    assert.equal((await streaming).status, 409);
    await until('stream closure after context removal', () => heldResponse.destroyed);
    assert.ok(requests.find(item => item.prompt === 'stream until revoked').body.includes(attachmentMarker));
    assert.equal((await turn('after removal')).status, 200);
    assert.ok(!requests.find(item => item.prompt === 'after removal').body.includes(attachmentMarker));
    assert.notEqual(cacheKey('stream until revoked'), cacheKey('after removal'));

    trash.length = 0;
    await persistCatalog();
    active = b;
    assert.equal((await turn('switch to B')).status, 200);
    active = a;
    assert.equal((await (await turn('switch back to A')).json()).destination, a.id);
    assert.equal(staged.at(-1), staged.at(-2));
    assert.match(requests.find(item => item.prompt === 'switch back to A').body, /switch to B/);
    const fixture = await get(a.id, conversationId);
    assert.equal(fixture.collection, false);
    assert.equal((await post('collection', {granted: true}, 'stale-connection')).status, 409);
    assert.equal((await post('collection', {granted: true}, fixture.connectionId)).status, 200);
    assert.equal((await get(a.id, conversationId)).collection, true);
    assert.equal((await turn('collection starts in A')).status, 200);
    const collectionStage = staged.at(-1);
    active = b;
    assert.equal((await (await turn('collection continues in B')).json()).destination, b.id);
    assert.equal(staged.at(-1), collectionStage);
    assert.match(requests.find(item => item.prompt === 'collection continues in B').body, /collection starts in A/);
    heldResponse = undefined;
    const revokedCollection = turn('stream until collection revoked');
    await until('stream before collection revocation', () => heldResponse);
    assert.equal((await post('collection', {granted: false}, fixture.connectionId)).status, 200);
    assert.equal((await revokedCollection).status, 409);
    await until('stream closure after collection revocation', () => heldResponse.destroyed);
    assert.equal((await get(a.id, conversationId)).collection, false);
    assert.equal((await turn('collection no longer present')).status, 200);
    assert.notEqual(staged.at(-1), collectionStage);
    assert.match(requests.find(item => item.prompt === 'collection no longer present').body, /collection starts in A/);
    active = a;
    heldResponse = undefined;
    const replaced = turn('stream until reconnect');
    await until('stream before reconnect', () => heldResponse);
    await chat.startFixture(origin + '/model');
    assert.equal((await replaced).status, 409);
    await until('stream closure after reconnect', () => heldResponse.destroyed);
    assert.equal((await turn('after reconnect')).status, 200);
    const reconnected = requests.find(item => item.prompt === 'after reconnect').body;
    assert.ok(!reconnected.includes('stream until reconnect'));
    assert.ok(!reconnected.includes(oldChatMarker));
    const reconnectedId = (await get(a.id, conversationId)).connectionId;
    assert.equal((await post('collection', {granted: true}, reconnectedId)).status, 200);
    assert.equal((await turn('search old chat with archive')).status, 200);
    assert.ok(!requests.some(item => item.prompt === 'search old chat with archive' && item.body.includes(oldChatMarker)));
    assert.equal((await turn('SYNTHETIC_OTHER_CHAT', {conversationId: foreignId})).status, 200);
    heldResponse = undefined;
    const searchBeforeTrash = turn('search collection then trash');
    await until('stream before source removal', () => heldResponse);
    assert.ok(requests.some(item => item.prompt === 'search collection then trash' && item.body.includes('SYNTHETIC_OTHER_CHAT')));
    const otherSource = await get('', foreignId);
    assert.equal((await post('conversation', {op: 'trash', conversationId: foreignId, revision: otherSource.revision})).status, 200);
    assert.equal((await searchBeforeTrash).status, 409);
    await until('stream closure after source removal', () => heldResponse.destroyed);
    const trashed = await get('', foreignId);
    assert.equal((await post('conversation', {op: 'restore', conversationId: foreignId, revision: trashed.revision})).status, 200);
    assert.equal((await post('collection', {granted: false}, reconnectedId)).status, 200);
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
    await until('export cleanup', async () => stat(exportScratch).then(() => false, error => error.code === 'ENOENT'));
    assert.equal((await turn('read retained material')).status, 200);
    assert.ok(requests.some(item => item.prompt === 'read retained material' && item.body.includes(retainedMarker)));

    const revisionStage = staged.at(-1);
    await writeFile(join(archive, archivePath, retainedPath), 'SYNTHETIC_CURRENT_VERSION');
    assert.equal((await turn('after ordinary file revision')).status, 200);
    assert.equal(staged.at(-1), revisionStage);
    assert.match(requests.find(item => item.prompt === 'after ordinary file revision').body, new RegExp(retainedMarker));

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

    // A verified replacement cannot vouch for a legacy reference at the same path.
    const legacyId = offline.conversationId;
    assert.equal((await turn('read retained material', {conversationId: legacyId})).status, 200);
    const mixed = await get(a.id, legacyId);
    const beforeMixed = requests.length;
    for (const recall of [[0, 1], [1, 0]]) {
      const response = await turn('mixed recall', {conversationId: legacyId, revision: mixed.revision,
        legacyRecallConfirmed: true, recall});
      assert.equal(response.status, 409, JSON.stringify(recall));
    }
    assert.equal(requests.length, beforeMixed);

    const options = {previewOrigin: origin, archive, home, workspace, binary: await realpath(runtime),
      lessons, navigation: true, authoring: true, personal: true, captureCanvas};
    active = undefined;
    const clientTurnId = randomUUID();
    assert.equal((await turn('SYNTHETIC_RECALL_AFTER_RESTART', {clientTurnId})).status, 200);
    for (let i = 1; i <= 5; i++) {
      assert.equal((await turn('extra stored exchange ' + i)).status, 200);
    }
    const checkpoint = async id => (await (await openLessonFiles(archive, workspace)).readConversations([id]))[0][1].messages.at(-1)?.nativeThread;
    const beforeRestart = await checkpoint(conversationId);
    assert.ok(beforeRestart?.id);
    const [[, savedChat]] = await (await openLessonFiles(archive, workspace)).readConversations([conversationId]);
    const diagnostic = savedChat.messages.at(-1).diagnostics;
    assert.equal(diagnostic.outcome, 'completed');
    assert.equal(diagnostic.continuation, 'warm');
    assert.equal(diagnostic.events.find(row => row.kind === 'native-thread').threadId, beforeRestart.id);
    assert.doesNotMatch(JSON.stringify(diagnostic), /extra stored exchange/);
    const stageBeforeStop = staged.at(-1);
    for (const prompt of ['stream until map change', 'stream until continue']) {
      const turnId = randomUUID();
      heldResponse = undefined;
      const response = turn(prompt, {clientTurnId: turnId});
      await until('user interruption before follow-up', () => heldResponse);
      assert.equal((await post('interrupt', {conversationId, turnId})).status, 200);
      const stopped = await (await response).json();
      assert.equal(stopped.interrupted, true);
      assert.equal(stopped.canSuggest, undefined);
      assert.equal(staged.at(-1), stageBeforeStop);
      assert.deepEqual(await checkpoint(conversationId), beforeRestart);
    }
    assert.deepEqual(userTexts(JSON.parse(requests.at(-1).body)).slice(-2),
      ['stream until map change', 'stream until continue']);
    await chat.close();
    chat = await createLessonChatHost(options);
    const rec = await get('', conversationId);
    assert.equal(rec.status.phase, 'disconnected');
    const index = rec.messages.findIndex(message => message.turnId === clientTurnId);
    assert.ok(index >= 0);
    assert.equal(rec.messages[index].status, 'completed');
    assert.equal(rec.messages[index].recipient, undefined);
    assert.equal(rec.messages.at(-1).nativeThread, undefined);
    assert.ok(rec.messages.every(message => !Object.hasOwn(message, 'diagnostics')));
    await chat.startFixture(origin + '/model');
    const requestCount = requests.length;
    const replacedIndex = rec.messages.findIndex(message => message.question === 'read retained material');
    assert.ok(replacedIndex >= 0);
    assert.equal((await turn('recall replaced material', {recall: [replacedIndex], revision: rec.revision})).status, 409);
    assert.equal(requests.length, requestCount);
    const replay = await turn('SYNTHETIC_RECALL_AFTER_RESTART', {clientTurnId});
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).turnId, clientTurnId);
    assert.equal((await turn('Changed replay', {clientTurnId})).status, 409);
    assert.equal(requests.length, requestCount);
    assert.equal((await turn('fresh after restart')).status, 200);
    const coldRequest = requests.find(item => item.prompt === 'fresh after restart');
    assert.deepEqual(await checkpoint(conversationId), beforeRestart);
    assert.deepEqual(userTexts(JSON.parse(coldRequest.body)).slice(-3),
      ['stream until map change', 'stream until continue', 'fresh after restart']);
    const nativeSkills = [
      'tafelraum-unterricht-organisieren', 'tafelraum-unterrichtsmaterial',
      'tafelraum-interactive-html', 'tafelraum-canvas-vorbereiten',
    ];
    const originalRequest = requests.find(item => item.prompt === 'SYNTHETIC_RECALL_AFTER_RESTART');
    assert.equal(cacheKey(originalRequest.prompt), cacheKey(coldRequest.prompt));
    assert.notEqual(cacheKey(originalRequest.prompt), cacheKey('SYNTHETIC_OTHER_CHAT'));
    for (const packet of [originalRequest, coldRequest]) {
      const modelInput = JSON.parse(packet.body).input;
      const catalog = modelInput.find(item => {
        const value = JSON.stringify(item);
        return nativeSkills.every(skill => value.includes(skill + '/SKILL.md'));
      });
      assert.ok(catalog, 'Codex should supply its native skill catalogue for ' + packet.prompt);
      const inputText = JSON.stringify(modelInput);
      for (const skill of nativeSkills) assert.equal(inputText.split(skill + '/SKILL.md').length, 2);
      assert.doesNotMatch(inputText, /Agent Kit \(nativ lesbar\)|# Unterricht und Materialien entwickeln|# Tafelraum-Canvas vorbereiten|# Local Tafelraum HTML|# Unterricht organisieren/);
      const contextual = modelInput.find(item => item.type === 'function_call_output' && item.output?.includes('"active":'));
      assert.ok(contextual);
      assert.equal(Object.hasOwn(JSON.parse(contextual.output), 'skills'), false);
      assert.equal(modelInput.findLast(item => item.role === 'user').content[0].text, packet.prompt);
    }
    assert.match(coldRequest.body, /SYNTHETIC_RECALL_AFTER_RESTART/);
    const toolReply = JSON.parse(requests.filter(item => item.prompt === 'fresh after restart').at(-1).body);
    assert.match(JSON.stringify(toolReply.input.filter(item => item.type === 'function_call_output').at(-1)),
      /question.*SYNTHETIC_RECALL_AFTER_RESTART/);
    assert.match(coldRequest.body, /extra stored exchange 5/);
    assert.equal((await turn('browser structured actions')).status, 200);
    const browserResponse = JSON.parse(requests.filter(item => item.prompt === 'browser structured actions').at(-1).body);
    assert.match(JSON.stringify(browserResponse.input.filter(item => item.type === 'function_call_output').at(-1)),
      /textCoverage.*offset.*1.*totalCharacters/);
    const secondChat = (await (await post('conversation', {op: 'create'})).json()).conversationId;
    assert.equal((await turn('different conversation', {conversationId: secondChat})).status, 200);
    assert.doesNotMatch(requests.find(item => item.prompt === 'different conversation').body, /SYNTHETIC_RECALL_AFTER_RESTART/);
    assert.equal((await turn('returned conversation')).status, 200);
    assert.match(requests.find(item => item.prompt === 'returned conversation').body, /SYNTHETIC_RECALL_AFTER_RESTART/);
    assert.deepEqual(await checkpoint(conversationId), beforeRestart);
    const other = await get('', secondChat);
    const otherPath = join(archive, '_private', 'lesson-agent', 'native-threads', secondChat);
    await stat(otherPath);
    assert.equal((await post('conversation', {op: 'trash', conversationId: secondChat, revision: other.revision})).status, 200);
    const trashedChat = await get('', secondChat);
    assert.equal((await post('conversation', {op: 'purge', conversationId: secondChat, revision: trashedChat.revision, confirmed: true})).status, 200);
    await assert.rejects(stat(otherPath), {code: 'ENOENT'});
    assert.doesNotMatch(coldRequest.body, /read retained material/);
    const coldStage = staged.at(-1);
    assert.equal((await turn('warm after restart')).status, 200);
    assert.equal(staged.at(-1), coldStage);
    const warmRequest = JSON.parse(requests.find(item => item.prompt === 'warm after restart').body);
    const currentInput = warmRequest.input.findLast(item => item.role === 'user');
    assert.doesNotMatch(JSON.stringify(currentInput), /SYNTHETIC_RECALL_AFTER_RESTART/);
    active = b;
    assert.equal((await turn('new lesson without new source access')).status, 200);
    assert.deepEqual(await checkpoint(conversationId), beforeRestart);
    active = undefined;
    assert.equal((await turn('stale recall', {recall: [index], revision: rec.revision})).status, 409);
    const refreshed = await get('', conversationId);
    assert.equal((await turn('explicit recall after restart', {recall: [index], revision: refreshed.revision})).status, 200);
    assert.ok(requests.find(item => item.prompt === 'explicit recall after restart').body.includes('SYNTHETIC_RECALL_AFTER_RESTART'));
    assert.equal((await turn('checkpoint before account change')).status, 200);
    const beforeAccountChange = await checkpoint(conversationId);
    assert.ok(beforeAccountChange?.id);
    await chat.startFixture(origin + '/other-model');
    assert.equal((await turn('different account fallback')).status, 200);
    assert.notEqual((await checkpoint(conversationId))?.id, beforeAccountChange.id);
    const fallback = JSON.parse(requests.find(item => item.prompt === 'different account fallback').body);
    assert.ok(fallback.input.some(item => item.role === 'user'
      && item.content.some(part => part.text === 'checkpoint before account change')));
    assert.deepEqual(fallback.input.filter(item => item.type === 'function_call_output')
      .map(item => [item.namespace, item.name, item.call_id]), [['agent', 'active', undefined]]);

    assert.equal((await turn('recall expired')).status, 200);
    assert.notEqual(staged.at(-1), coldStage);
    assert.doesNotMatch(requests.find(item => item.prompt === 'recall expired').body, /explicit recall after restart/);
    const changeStatus = async op => {
      const {revision} = await get('', conversationId);
      assert.equal((await post('conversation', {op, revision, conversationId})).status, 200);
    };
    const warmStage = staged.at(-1);
    await changeStatus('archive');
    assert.equal((await turn('follow-up while archived')).status, 200);
    assert.equal(staged.at(-1), warmStage);
    await changeStatus('trash');
    assert.equal((await turn('follow-up while trashed')).status, 409);
    assert.ok(!requests.some(item => item.prompt === 'follow-up while trashed'));
    await changeStatus('restore');
    assert.equal((await turn('follow-up after restore')).status, 200);
    assert.notEqual(staged.at(-1), warmStage);
    assert.match(requests.find(item => item.prompt === 'follow-up after restore').body, /follow-up while archived/);
    const earlierConversation = conversationId;
    conversationId = (await (await post('conversation', {op:'create'})).json()).conversationId;
    active = a;
    let state = await get(a.id, conversationId);
    assert.equal((await post('collection', {granted:true}, state.connectionId)).status, 200);
    const selection = {kind: 'selection', lessonId: a.id, revision: 'SYNTHETIC_OLD_CANVAS_REVISION', elementIds: ['pinned-note']};
    assert.equal((await turn('stale pin', {inputReferences: [{...selection, revision: 'old'}]})).status, 409);
    assert.ok(!requests.some(item => item.prompt === 'stale pin'));
    const {materials} = await lessons.readInventory(a);
    const {size, modifiedAt, name, displayName} = materials.find(item => item.path === htmlPath);
    const material = {kind: 'material', lessonId: a.id, path: htmlPath, title: displayName ?? name};
    const pin = {...material, archivePath: archivePath + '/' + htmlPath, size, modifiedAt, title: 'UNTRUSTED_LABEL'};
    assert.equal((await turn('inspect before restart', {inputReferences: [selection, pin]})).status, 200);
    const prompt = requests.find(item => item.prompt === 'inspect before restart').body;
    assert.ok(prompt.includes(htmlPath));
    assert.ok(!prompt.includes('UNTRUSTED_LABEL'));
    assert.match(prompt, /pinned-note/);
    assert.deepEqual((await get(a.id, conversationId)).messages.at(-1).inputReferences, [selection, material]);
    const canvasThread = await checkpoint(conversationId);
    assert.ok(canvasThread?.id);
    await chat.close();
    chat = await createLessonChatHost(options);
    await chat.startFixture(origin + '/other-model');
    assert.equal((await turn('resume after canvas work')).status, 200);
    assert.equal((await checkpoint(conversationId)).id, canvasThread.id);
    assert.match(requests.find(item => item.prompt === 'resume after canvas work').body, /SYNTHETIC_OLD_CANVAS_REVISION/);
    assert.equal((await turn('private canvas pixels')).status, 200);
    const imageRequest = JSON.parse(requests.filter(item => item.prompt === 'private canvas pixels').at(-1).body);
    const outputs = imageRequest.input.findLast(item => item.type === 'custom_tool_call_output')?.output;
    const advertised = imageRequest.input.filter(item => item.type === 'additional_tools').flatMap(item => item.tools);
    const names = advertised.flatMap(tool => tool.tools?.map(member => tool.name + '.' + member.name) ?? [tool.name]);
    assert.ok(names.includes('functions.exec'), JSON.stringify(names));
    assert.ok(!names.includes('materials.view_canvas'), JSON.stringify(names));
    assert.ok(Array.isArray(outputs) && outputs.some(item => item.type === 'input_image'),
      JSON.stringify(outputs)?.slice(0, 300));
    const captions = outputs.filter(item => item.type === 'input_text').map(item => item.text).join('\n');
    assert.match(captions, /snapshot:1/);
    assert.doesNotMatch(captions, /base64/);
    assert.equal((await checkpoint(conversationId)).id, canvasThread.id);
    await writeFile(join(htmlRoot, 'index.html'), '<p>Zweite Fassung</p>');
    assert.equal((await turn('warm after pixels')).status, 200);
    assert.match(requests.find(item => item.prompt === 'warm after pixels').body, /snapshot:1|private canvas pixels/);
    await chat.close();
    chat = await createLessonChatHost(options);
    await chat.startFixture(origin + '/other-model');
    active = b;
    assert.equal((await turn('resume after pixels')).status, 200);
    active = a;
    assert.match(requests.find(item => item.prompt === 'resume after pixels').body, /snapshot:1/);
    assert.match(requests.find(item => item.prompt === 'resume after pixels').body, /input_image/);
    assert.equal((await checkpoint(conversationId)).id, canvasThread.id);
    state = await get(a.id, conversationId);
    for (const [mode, expectedMode] of [['prepare', state.workMode], ['draft', 'prepare'], ['confirm', 'draft']]) {
      assert.equal((await post('work-mode', {mode, expectedMode}, state.connectionId)).status, 200);
      assert.equal((await turn('continue in ' + mode)).status, 200);
      assert.equal((await checkpoint(conversationId)).id, canvasThread.id);
    }
    assert.equal((await turn('external canvas pixels')).status, 200);
    assert.equal(await checkpoint(conversationId), undefined);
    assert.equal((await turn('resume after external pixels')).status, 200);
    assert.doesNotMatch(requests.find(item => item.prompt === 'resume after external pixels').body, /external canvas pixels/);
    state = await get(a.id, conversationId);
    assert.equal((await post('collection', {granted:false}, state.connectionId)).status, 200);
    conversationId = earlierConversation;
    active = undefined;

    const chatUpload = {name: 'Synthetische Datei.txt', type: 'text/plain',
      data: Buffer.from('SYNTHETIC_CHAT_UPLOAD').toString('base64')};
    assert.equal((await turn('with chat upload', {attachments: [chatUpload]})).status, 200);
    const uploadStage = staged.at(-1);
    assert.match(requests.find(item => item.prompt === 'with chat upload').body, /SYNTHETIC_CHAT_UPLOAD/);
    assert.equal((await turn('after chat upload')).status, 200);
    assert.equal(staged.at(-1), uploadStage);
    assert.match(requests.find(item => item.prompt === 'after chat upload').body,
      /SYNTHETIC_CHAT_UPLOAD|with chat upload/);
    active = a;

    await rename(archive, join(root, 'displaced-archive'));
    await mkdir(archive);
    await persistCatalog();
    assert.equal((await turn('archive root was replaced')).status, 409);
    assert.ok(!requests.some(item => item.prompt === 'archive root was replaced'));

    await chat.close();
    assert.ok(!(await readdir(workspace)).some(name => name.startsWith('connection-')));
  } finally {
    await chat?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, {recursive: true, force: true});
  }
});

test('lesson context revalidates the catalog across reads, edits and logins', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-chat-catalog-')));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  await Promise.all([mkdir(archive), mkdir(workspace)]);
  const path = join(archive, 'archive.json');
  const catalog = hidden => JSON.stringify({
    format: 'tafelraum-unterrichtsarchiv', schemaVersion: 1, classes: [archiveClass],
    catalog: {subjects: [subject], series: [series], lessons: [a], hiddenLessonIds: [hidden]},
  });
  await writeFile(path, catalog(b.id));
  const middleware = createArchiveMiddleware(archive);
  const responses = [];
  let host, hideOnSecondRead = false, mismatched = false;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, origin);
    if (!url.pathname.startsWith('/api/archive')) return host.handle(req, res, url);
    if (url.pathname === '/api/archive') {
      res.once('finish', () => responses.push(res.statusCode));
      if (mismatched) return res.writeHead(304, {ETag: '"different"'}).end();
      // Same file size, changed visibility after reading the private file list.
      if (hideOnSecondRead && responses.length === 1) await writeFile(path, catalog(a.id));
    }
    return middleware(req, res, () => res.writeHead(404).end());
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    await host?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, {recursive: true, force: true});
  });
  const files = await openLessonFiles(archive, workspace);
  const file = attachment({name: 'Quelle.txt', type: 'text/plain', data: Buffer.from(attachmentMarker).toString('base64')});
  await files.saveContext(a.id, file);
  host = await createLessonChatHost({previewOrigin: origin, archive, workspace, lessons: {kit: {appUrl: origin}}});
  await host.startFixture('synthetic');
  const poll = async expected => {
    responses.length = 0;
    const result = await fetch(origin + prefix + 'state?lesson=' + a.id + '&version=-1',
      {headers: {'X-Tafelraum-Agent': '1'}});
    assert.equal(result.status, 200);
    const state = await result.json();
    assert.deepEqual(responses, expected);
    return state.context?.map(item => item.id);
  };
  assert.deepEqual(await poll([200, 304]), [file.id]);
  assert.deepEqual(await poll([304, 304]), [file.id]);
  hideOnSecondRead = true;
  assert.equal(await poll([304, 200]), undefined);
  hideOnSecondRead = false;
  assert.equal(await poll([304]), undefined);
  await writeFile(path, catalog(b.id));
  assert.deepEqual(await poll([200, 304]), [file.id]);
  mismatched = true;
  assert.equal(await poll([304]), undefined);
  mismatched = false;
  await host.startFixture('another-login');
  assert.deepEqual(await poll([200, 304]), [file.id]);
  await writeFile(path, 'incomplete');
  assert.equal(await poll([500]), undefined);
});

test('removing lesson context invalidates pending file reads and state snapshots', {timeout: 15000}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-context-poll-')));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  await Promise.all([mkdir(archive), mkdir(workspace)]);
  const listed = Promise.withResolvers();
  const read = Promise.withResolvers();
  const resume = Promise.withResolvers();
  let host, catalogs = 0, resolutions = 0, invalidate = false;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, origin);
    if (url.pathname === '/api/archive/status') return res.end(JSON.stringify({available: true, archiveRoot: archive}));
    if (url.pathname === '/api/archive') {
      if (invalidate) host.sourcesRemoved([a.id]);
      if (++catalogs === 2) {
        listed.resolve();
        await resume.promise;
      }
      return res.end(JSON.stringify({classes: [archiveClass], catalog: {subjects: [subject], series: [series], lessons: [a], trash: []}}));
    }
    return host.handle(req, res, url);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    resume.resolve();
    await host?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, {recursive: true, force: true});
  });
  const files = await openLessonFiles(archive, workspace);
  const file = attachment({name: 'Quelle.txt', type: 'text/plain', data: Buffer.from(attachmentMarker).toString('base64')});
  await files.saveContext(a.id, file);
  host = await createLessonChatHost({previewOrigin: origin, archive, workspace, lessons: {
    kit: {appUrl: origin},
    async archiveCommand(action) {
      assert.equal(action, 'resolve');
      if (++resolutions === 2) {
        read.resolve();
        await resume.promise;
      }
      return {lesson: a};
    },
  }});
  await host.startFixture('synthetic');
  const poll = (version = -1) => fetch(origin + prefix + 'state?lesson=' + a.id + '&version=' + version,
    {headers: {'X-Tafelraum-Agent': '1'}}).then(response => response.json());
  const post = action => fetch(origin + prefix + action, {
    method: 'POST', headers: {Origin: origin, 'Content-Type': 'application/json'},
    body: JSON.stringify({lessonId: a.id, id: file.id}),
  });
  // Hold both final visibility checks after reading the file and its metadata.
  const snapshot = poll();
  const download = post('context-read');
  await Promise.all([listed.promise, read.promise]);
  assert.equal((await post('context-remove')).status, 200);
  resume.resolve();
  const state = await snapshot;
  const response = await download;
  assert.deepEqual({download: response.status, context: state.context.map(item => item.id)}, {download: 409, context: []});
  assert.equal((await response.text()).includes(file.data), false);
  const before = catalogs;
  assert.equal((await poll(state.chatVersion)).context, undefined);
  assert.equal(catalogs, before, 'an unchanged idle poll needs no further lesson catalogue reads');

  // Revocations need not advance chatVersion. An unstable retry must not
  // tell the client to keep a partial projection for the current version.
  invalidate = true;
  const unstable = await fetch(origin + prefix + 'state?lesson=' + a.id, {headers: {'X-Tafelraum-Agent': '1'}});
  assert.equal(unstable.status, 409);
  invalidate = false;
  assert.deepEqual((await poll()).context, []);
});

test('Native account replacement drains the old connection and isolates archive access without read prompts', async t => {
  const phase = testPhases(t);
  const replaceAccount = await phase('verify access, revocation and logout for account A', 30_000,
    () => exerciseFirstAccount(t));
  await phase('reject stale access, restart and verify accounts B and C', 30_000, replaceAccount);
});

// Keep the first account's server, archive and outstanding request IDs alive
// across the account switch. Cleanup belongs to the parent test.
async function exerciseFirstAccount(t) {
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
  const setWorkMode = (connectionId, mode, expectedMode) =>
    post('work-mode', {mode, expectedMode}, connectionId);
  let peer;
  async function signIn(user, success = true) {
    const response = await post('login');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).authorizationUrl, 'https://auth.openai.com/synthetic');
    peer.user = user;
    peer.events.emit('rpc:account/login/completed', {loginId: 'attempt', success});
  }
  const waitForPhase = phase => until('requested account phase', async () => {
    const value = await state();
    return value.status.phase === phase ? value : undefined;
  });
  let conversationId;
  const turn = (connectionId, text, data) => post('turn', {conversationId, clientTurnId: randomUUID(), lessonId: a.id, text, ...data}, connectionId);
  const nextQuestion = async () => until('native question', async () => {
    const {running} = await state();
    if (!running?.pending) return;
    assert.equal(running.pending.kind, 'questions');
    return {conversationId: running.conversationId, turnId: running.id, requestId: running.pending.id, value: {topic: 'Licht'}};
  });
  await Promise.all([mkdir(archive), mkdir(workspace)]);
  const files = await openLessonFiles(archive);
  const legacy = await writeLegacyHistory(archive, {question: oldChatMarker, answer: 'Gespeicherter Altverlauf'});
  const saved = attachment({name: 'Synthetische Altdatei.txt', type: 'text/plain', data: Buffer.from(attachmentMarker).toString('base64')});
  await files.saveContext(a.id, saved);
  const revoked = [];
  const agents = [];
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=';
  const results = new Map();
  let releaseSearch;
  let closingGate;
  let recordEffect;
  let acceptedTurns = 0;
  const kit = join(root, 'kit');
  await mkdir(kit);
  await writeFile(join(kit, 'agent-kit.json'), JSON.stringify({revision: 'synthetic', files: []}));
  const lessons = {
    kit: {appUrl: origin, root: kit, revision: 'synthetic'},
    context: async () => ({...a, ready: true}),
    withWorkspace(_path, options) { recordEffect = options.recordEffect; return this; },
    archiveCommand: async (action, options) => {
      assert.equal(action, 'resolve');
      assert.equal(options.lesson, a.id);
      return {lesson: a};
    },
  };
  const hostOptions = {
    previewOrigin: origin, archive, workspace, lessons, live: true, navigation: true, personal: true, authoring: true,
    media: {},
    searchApproval: {async confirm(_action, _digest, _signal, protocol) {
      if (protocol === 'media-v1') return 'sk-synthetic-media-allowance';
      if (protocol === 'search-v1') return new Promise(resolve => { releaseSearch = resolve; });
      return false;
    }},
    async openAccount() {
      const rpc = peer = {
        events: new EventEmitter(),
        async request(method, params) {
          if (method === 'account/login/start' && params.type === 'chatgptDeviceCode') return {
            type: params.type, verificationUrl: 'https://auth.openai.com/codex/device', userCode: 'TEST-1234', loginId: 'attempt'};
          if (method === 'account/rateLimits/read' && !rpc.offline) return {
            rateLimits: {primary: {usedPercent: 30, windowDurationMins: 300}, credits: {balance: 'private'}}};
          if (method === 'account/read') return rpc.user ? {account: {type: 'chatgpt', email: rpc.user === 'Account A' ? 'a@example.test' : 'b@example.test'},
            userId: rpc.user, workspaceRouting: {chatgptAccountId: 'fixture'}} : {account: null};
          if (method === 'account/login/start') return {type: 'chatgpt', authUrl: 'https://auth.openai.com/synthetic', loginId: 'attempt'};
          if (method === 'account/logout') { revoked.push(rpc.user); return {}; }
          if (method === 'model/list') {
            const names = [['gpt-6.2-sol', 'GPT 6.2 Sol'], ...(rpc.user === 'Account A' ?
              [['gpt-6.3-astra', 'GPT 6.3 Astra'], ['gpt-6.1-terra', 'GPT 6.1 Terra']] : [])];
            return {data: names.map(([model, displayName]) => ({model, displayName,
              inputModalities: model === 'gpt-6.3-astra' ? ['text', 'audio'] : ['text'],
              supportedReasoningEfforts: [{reasoningEffort: 'medium'}, {reasoningEffort: 'high'}]}))};
          }
          throw Error(method);
        },
        async close() { rpc.stopped = true; },
      };
      return rpc;
    },
    async openAgent({workspace: scratch, home, checkAccess, chatgpt, searchEnabled, nativeSearch, browserEnabled, audioInput}) {
      assert.equal(browserEnabled, true);
      assert.equal(audioInput, chatgpt.model === 'gpt-6.3-astra');
      const agent = {
        scratch, home, checkAccess, stopped: false, workspace: scratch, model: chatgpt.model, searchEnabled, nativeSearch,
        async close() {
          agent.stopped = true;
          await closingGate;
        },
        async turn({text, teamwork, context, attachments, liveTurn, author}) {
          if (text === 'SYNTHETIC_TURN_OF_A') assert.equal(teamwork, true);
          const {recall, ...rest} = context;
          if (text === 'context awaiting revocation' || text === 'context awaiting mode change') {
            assert.equal(context.workMode, 'prepare');
          }
          if (text === 'search B' || text === 'search after restart') assert.equal(context.workMode, 'draft');
          if (text === 'legacy with consent') {
            assert.deepEqual(context.connectedApps, [{name: 'Words', directUrl: 'https://school.invalid/teacher'}]);
            assert.deepEqual(recall, [{question: oldChatMarker, answer: 'Gespeicherter Altverlauf'}]);
          } else {
            const recalled = JSON.stringify(recall ?? []);
            assert.doesNotMatch(recalled, new RegExp(oldChatMarker + '|' + attachmentMarker));
            if (['search A', 'search B', 'search after restart', 'recall from A'].includes(text)) {
              assert.match(recalled, /SYNTHETIC_TURN_OF_A/);
            }
          }
          assert.doesNotMatch(JSON.stringify({rest, attachments}), new RegExp(oldChatMarker + '|SYNTHETIC_TURN_OF_A|' + attachmentMarker));
          acceptedTurns++;
          if (text === 'context awaiting revocation' || text === 'context awaiting mode change') {
            const effect = {id: randomUUID(), kind: 'install', lessonId: a.id};
            await recordEffect({...effect, status: 'pending'});
            await writeFile(join(archive, 'synthetic-effect-' + effect.id + '.txt'), 'confirmed synthetic result', {flag: 'wx'});
            await recordEffect({...effect, status: 'confirmed', path: 'synthetic-effect-' + effect.id + '.txt'});
            await recordEffect({id: randomUUID(), kind: 'place', lessonId: a.id, status: 'pending'});
          }
          // Keep the synthetic turn open for account and work-mode changes, independently of read access.
          if (text.startsWith('context awaiting') || text === 'search B' || text === 'search before shutdown') {
            await liveTurn.ask({kind: 'questions', questions: [{id: 'topic', question: 'Welches Thema?'}]});
          }
          const query = text === 'search after restart' ? 'SYNTHETIC_TURN_OF_A' : '';
          const config = text.startsWith('collection lookup') ? ['search_lesson_chats', {scope: 'collection', query: ''}]
            : text.startsWith('search') ? ['search_lesson_chats', {scope: 'lesson', query}]
            : text.startsWith('context') ? ['lesson_context', {action: 'read', id: saved.id}] : undefined;
          try {
            if (text === 'context awaiting search revocation') {
              assert.equal(liveTurn.signal.aborted, true);
              return {text:'', interrupted:true};
            }
            if (text === 'SYNTHETIC_TURN_OF_A') {
              const effect = {id: randomUUID(), kind: 'canvas', lessonId: a.id};
              await recordEffect({...effect, status: 'pending'});
              await recordEffect({...effect, status: 'confirmed', revision: 'fixture-2',
                undo: {id: randomUUID(), session: 'fixture', revision: 'fixture-2'}});
              await writeFile(join(scratch, 'Angebot.png'), png, 'base64');
              await author.call('offer_material', {kind: 'file', title: 'Synthetisches Angebot', path: 'Angebot.png'},
                liveTurn.signal, () => {});
            }
            if (config) results.set(text, await author.call(...config, liveTurn.signal, () => {}));
            return {text: 'Synthetische Antwort für ' + chatgpt.rpc.user};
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

  conversationId = (await state()).conversationId;
  assert.equal((await post('login', {type: 'apiKey'})).status, 400);
  assert.equal((await post('login', {type: 'chatgptDeviceCode', accountId: 'foreign'})).status, 400);
  assert.deepEqual(await (await post('login', {type: 'chatgptDeviceCode'})).json(), {});
  const deviceStatus = (await state()).status;
  assert.equal(deviceStatus.device.userCode, 'TEST-1234');
  assert.doesNotMatch(await (await fetch(origin + prefix + 'session')).text(), /TEST-1234/);
  assert.equal((await post('login-cancel', {attemptId: 'stale'})).status, 409);
  peer.user = 'Account A';
  peer.events.emit('rpc:account/login/completed', {loginId: 'attempt', success: true});
  const first = await waitForPhase('connected');
  assert.equal(first.status.model, 'gpt-6.3-astra');
  assert.equal(first.status.searchAvailable, true);
  assert.equal((await post('quota', {}, 'stale')).status, 409);
  assert.deepEqual(await (await post('quota', {}, first.connectionId)).json(), {
    windows: [{remaining: 70, minutes: 300, reset: null}]});
  assert.equal((await post('website-access', {}, 'stale')).status, 409);
  assert.deepEqual(await (await post('website-access', {}, first.connectionId)).json(), {origins: []});
  assert.equal((await post('website-access', {forget:'https://unknown.invalid'}, first.connectionId)).status, 404);
  assert.equal(first.status.effort, 'medium');
  assert.equal((await post('model', {model: first.status.model, effort: 'high'}, first.connectionId)).status, 200);
  assert.equal((await state()).status.effort, 'high');
  assert.equal((await turn(first.connectionId, 'stale effort', {model: first.status.model, effort: 'medium'})).status, 409);
  assert.equal((await post('model', {model: first.status.model, effort: 'medium'}, first.connectionId)).status, 200);
  assert.equal((await post('model', {model: first.status.model, effort: 'invalid'}, first.connectionId)).status, 400);
  assert.deepEqual(first.status.models.map(({slug, label}) => ({slug, label})), [
    {slug: 'gpt-6.2-sol', label: 'GPT 6.2 Sol'}, {slug: 'gpt-6.3-astra', label: 'GPT 6.3 Astra'}, {slug: 'gpt-6.1-terra', label: 'GPT 6.1 Terra'},
  ]);
  assert.equal((await post('model', {model: 'gpt-hidden'}, first.connectionId)).status, 400);
  assert.equal(first.workMode, 'confirm');
  assert.equal((await setWorkMode(first.connectionId, 'prepare', 'draft')).status, 409);
  const grantedMode = await setWorkMode(first.connectionId, 'prepare', 'confirm');
  assert.equal(grantedMode.status, 200);
  assert.deepEqual(await grantedMode.json(), {workMode: 'prepare'});
  const selectedMode = await state();
  assert.equal(selectedMode.workMode, 'prepare');
  assert.equal(selectedMode.collection, false);
  // A malformed grant must not hide a valid mode or grant collection access.
  const [consent] = (await readdir(workspace)).filter(name => name.startsWith('collection-'));
  const consentFile = join(workspace, consent);
  const originalConsent = await readFile(consentFile);
  await writeFile(consentFile, '{');
  const denied = await state();
  assert.equal(denied.collection, false);
  assert.equal(denied.workMode, 'prepare');
  assert.equal(denied.workModeError, undefined);
  await writeFile(consentFile, originalConsent);
  assert.equal(first.status.email, 'a@example.test');
  const sent = {clientTurnId: randomUUID(), model: 'gpt-6.3-astra', teamwork:true};
  const sameTurn = await Promise.all([turn(first.connectionId, 'SYNTHETIC_TURN_OF_A', sent),
    turn(first.connectionId, 'SYNTHETIC_TURN_OF_A', sent)]);
  for (const response of sameTurn) {
    assert.equal(response.status, 200);
    assert.equal((await response.json()).turnId, sent.clientTurnId);
  }
  assert.equal(acceptedTurns, 1);
  const oldAgent = agents[0];
  await writeFile(join(oldAgent.scratch, 'old-access.txt'), oldChatMarker);
  const oldState = await state();
  assert.ok(oldState.undoEffectId);
  const [offer] = oldState.messages.find(message => message.turnId === sent.clientTurnId).artifacts;
  assert.equal(offer.status, 'ready');
  assert.equal(oldAgent.model, 'gpt-6.3-astra');
  assert.equal(oldAgent.searchEnabled, true);
  assert.equal(oldAgent.nativeSearch, false);
  const mediaApproval = await post('automation', {kind: 'media', enabled: true, action: randomUUID()}, first.connectionId);
  assert.equal(mediaApproval.status, 200);
  const pendingSearchApproval = post('automation', {kind: 'search', enabled: true, action: randomUUID()}, first.connectionId);
  const finishSearchApproval = await until('search approval', () => releaseSearch);
  try {
    assert.equal((await post('model', {model: 'gpt-6.1-terra'}, first.connectionId)).status, 409);
  } finally { finishSearchApproval(true); }
  assert.equal((await pendingSearchApproval).status, 200);
  const switched = await post('model', {model: 'gpt-6.1-terra'}, first.connectionId);
  assert.equal(switched.status, 200);
  assert.equal((await switched.json()).model, 'gpt-6.1-terra');
  const newState = await state();
  assert.equal(newState.status.model, 'gpt-6.1-terra');
  assert.equal(newState.status.searchAvailable, true);
  assert.equal(newState.connectionId, first.connectionId);
  assert.equal(newState.undoEffectId, oldState.undoEffectId);
  assert.deepEqual(newState.messages, oldState.messages);
  assert.equal(newState.automation.media.enabled, true);
  assert.equal(newState.automation.search.enabled, true);
  const researching = turn(first.connectionId, 'context awaiting search revocation');
  const researchQuestion = await nextQuestion();
  assert.equal(agents.at(-1).nativeSearch, true);
  assert.equal((await post('automation', {kind: 'search', enabled: false}, first.connectionId)).status, 200);
  assert.equal((await researching).status, 200);
  const disabled = await state();
  assert.equal(disabled.automation.search.enabled, false);
  assert.equal(disabled.messages.find(message => message.turnId === researchQuestion.turnId).interrupted, true);
  const preview = await post('artifact-preview', {conversationId, artifactId: offer.id}, first.connectionId);
  const previewBody = await preview.json();
  assert.equal(preview.status, 200, previewBody.error);
  assert.equal(previewBody.data, png);
  assert.equal(await oldAgent.checkAccess(), false);
  assert.equal(agents.length, 2);
  assert.equal((await turn(first.connectionId, 'SYNTHETIC_TURN_OF_A', {...sent, teamwork:false})).status, 409);
  assert.equal((await turn(first.connectionId, 'SYNTHETIC_TURN_OF_A', {...sent, teamwork:'yes'})).status, 400);
  assert.equal((await turn(first.connectionId, 'SYNTHETIC_TURN_OF_A', sent)).status, 200);
  assert.equal((await turn(first.connectionId, 'SYNTHETIC_TURN_OF_A', {...sent, model: 'gpt-6.1-terra'})).status, 409);
  assert.equal((await turn(first.connectionId, 'stale model', {model: 'gpt-6.3-astra'})).status, 409);

  const active = turn(first.connectionId, 'context awaiting revocation');
  const staleQuestion = await nextQuestion();
  assert.equal(agents.at(-1).model, 'gpt-6.1-terra');
  assert.equal(agents.at(-1).searchEnabled, true);
  assert.equal(agents.at(-1).nativeSearch, false);
  assert.equal((await post('model', {model: 'gpt-6.3-astra'}, first.connectionId)).status, 409);
  peer.offline = true;
  const failedQuota = await post('quota', {}, first.connectionId);
  assert.equal(failedQuota.status, 503);
  assert.deepEqual(await failedQuota.json(), {});
  peer.offline = false;
  const whilePending = await state();
  const pending = whilePending.messages.find(message => message.turnId === staleQuestion.turnId);
  assert.deepEqual(pending.effects.map(effect => effect.status), ['confirmed', 'pending']);
  assert.equal((await post('turn', null, first.connectionId)).status, 400);
  const conflict = await turn(first.connectionId, 'changed question', {clientTurnId: staleQuestion.turnId});
  assert.equal(conflict.status, 409);
  assert.match((await conflict.json()).error, /anderen Inhalt/);
  const duplicate = await turn(first.connectionId, 'context awaiting revocation', {clientTurnId: staleQuestion.turnId});
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).status, 'running');
  assert.equal(acceptedTurns, 3);
  assert.equal((await post('login')).status, 409);
  closingGate = new Promise(resolve => { releaseClose = resolve; });
  const logout = post('logout', {}, first.connectionId);
  const draining = await waitForPhase('disconnecting');
  assert.equal(draining.connectionId, undefined);
  assert.equal(draining.status.models, undefined);
  assert.equal(draining.running, undefined);
  assert.equal(await oldAgent.checkAccess(), false);
  assert.equal((await post('answer', staleQuestion, first.connectionId)).status, 409);
  assert.equal((await post('login')).status, 409);
  assert.equal((await active).status, 409);
  assert.doesNotMatch(JSON.stringify(results.get('context awaiting revocation') ?? []), new RegExp(attachmentMarker));
  await until('old account revocation', () => revoked.includes('Account A'));
  assert.equal((await state()).status.phase, 'disconnecting');
  assert.equal((await post('login')).status, 409);
  releaseClose();
  assert.equal((await logout).status, 200);
  await assert.rejects(stat(oldAgent.scratch), {code: 'ENOENT'});
  assert.equal(oldAgent.home, undefined);
  assert.deepEqual(revoked, ['Account A']);

  assert.equal((await post('login', {accountId: 'legacy-selection'})).status, 400);
  await signIn('Account A');
  const repeated = await waitForPhase('connected');
  assert.equal(repeated.status.email, first.status.email);
  assert.equal(repeated.status.model, 'gpt-6.3-astra');
  assert.notEqual(repeated.connectionId, first.connectionId);
  assert.equal(repeated.workMode, 'prepare');
  const changing = turn(repeated.connectionId, 'context awaiting mode change');
  const withdrawn = await nextQuestion();
  assert.equal((await setWorkMode(repeated.connectionId, 'confirm', 'prepare')).status, 200);
  assert.equal((await post('answer', withdrawn, repeated.connectionId)).status, 409);
  assert.equal((await changing).status, 409);
  assert.equal((await state()).workMode, 'confirm');
  const interrupted = (await state()).messages.find(message => message.turnId === withdrawn.turnId);
  assert.equal(interrupted.status, 'interrupted');
  assert.deepEqual(interrupted.effects.map(effect => effect.status), ['confirmed', 'uncertain']);

  const searchA = turn(repeated.connectionId, 'search A');
  assert.equal((await searchA).status, 200);
  assert.doesNotMatch(JSON.stringify(results.get('search A')), /SYNTHETIC_TURN_OF_A/);
  assert.match(JSON.stringify(results.get('search A')), /ausgeschlossen/);
  assert.equal((await post('collection', {granted: true}, repeated.connectionId)).status, 200);
  assert.equal((await state()).collection, true);
  assert.equal((await turn(repeated.connectionId, 'collection lookup A')).status, 200);
  assert.match(JSON.stringify(results.get('collection lookup A')), /SYNTHETIC_TURN_OF_A/);
  assert.doesNotMatch(JSON.stringify(results.get('collection lookup A')), new RegExp(oldChatMarker));
  assert.equal((await post('logout', {}, repeated.connectionId)).status, 200);

  return async function replaceAccount() {
    await signIn('Account B', false);
    const recoveringB = await waitForPhase('error');
    assert.equal(recoveringB.connectionId, undefined);
    assert.equal(recoveringB.status.email, undefined);
    await signIn('Account B');
    const second = await waitForPhase('connected');
    assert.equal(second.status.email, 'b@example.test');
    assert.notEqual(second.connectionId, repeated.connectionId);
    assert.equal(second.status.model, 'gpt-6.2-sol');
    assert.equal(second.status.searchAvailable, true);
    assert.deepEqual(second.status.models.map(({slug, label}) => ({slug, label})), [{slug: 'gpt-6.2-sol', label: 'GPT 6.2 Sol'}]);
    assert.equal((await post('model', {model: 'gpt-6.1-terra'}, first.connectionId)).status, 409);
    assert.equal((await post('model', {model: 'gpt-6.1-terra'}, second.connectionId)).status, 400);
    assert.equal(second.collection, false);
    assert.equal(second.workMode, 'confirm');
    assert.equal((await setWorkMode(first.connectionId, 'prepare', 'confirm')).status, 409);
    assert.equal((await setWorkMode(second.connectionId, 'draft', 'confirm')).status, 200);
    assert.match(JSON.stringify(second.messages), new RegExp(oldChatMarker));
    assert.match(JSON.stringify(second.messages), /SYNTHETIC_TURN_OF_A/);
    for (const action of [
      'turn', 'answer', 'interrupt', 'steer', 'logout', 'context-read', 'context-remove', 'reference',
      'collection', 'work-mode', 'automation', 'media-preview', 'model', 'suggest', 'website-access',
      'artifact-open', 'artifact-preview', 'artifact-adopt',
    ]) {
      const rejected = await post(action, staleQuestion, first.connectionId);
      assert.equal(rejected.status, 409, action);
      assert.equal((await rejected.json()).error, 'Die ChatGPT-Verbindung wurde geändert.', action);
    }
    for (const action of ['unknown', 'constructor', 'toString', '__proto__']) {
      assert.equal((await post(action, {}, second.connectionId)).status, 404, action);
    }
    assert.equal((await turn(second.connectionId, 'SYNTHETIC_TURN_OF_A', sent)).status, 409);
    const searchB = turn(second.connectionId, 'search B');
    const pendingSearch = await nextQuestion();
    assert.equal((await setWorkMode(second.connectionId, 'prepare', 'draft')).status, 409);
    assert.equal((await state()).workMode, 'draft');
    assert.equal((await post('answer', pendingSearch, second.connectionId)).status, 200);
    assert.equal((await searchB).status, 200);
    assert.doesNotMatch(JSON.stringify(results.get('search B')), new RegExp(oldChatMarker + '|SYNTHETIC_TURN_OF_A'));
    assert.notEqual(agents.at(-1).scratch, oldAgent.scratch);

    assert.match(JSON.stringify(results.get('search B')), /ausgeschlossen/);
    const local = await state();
    const index = local.messages.findIndex(message => message.question === 'SYNTHETIC_TURN_OF_A');
    assert.equal((await turn(second.connectionId, 'recall from A', {recall: [index], revision: local.revision})).status, 200);

    const legacySelection = {recall: [0], revision: (await state()).revision};
    assert.equal((await turn(second.connectionId, 'legacy without consent', legacySelection)).status, 409);
    const informed = {...legacySelection, legacyRecallConfirmed: true};
    assert.equal((await turn(first.connectionId, 'legacy stale recipient', informed)).status, 409);
    assert.equal((await turn(second.connectionId, 'legacy with consent', {...informed,
      browserApps: [{name: 'Words', directUrl: 'https://school.invalid/teacher', secret: 'ignored'}]})).status, 200);

    const contextB = turn(second.connectionId, 'context without consent');
    assert.equal((await contextB).status, 200);
    assert.match(JSON.stringify(results.get('context without consent')), /ohne Rückfrage/);
    assert.doesNotMatch(JSON.stringify(results.get('context without consent')), new RegExp(attachmentMarker));
    assert.equal((await post('collection', {granted: true}, second.connectionId)).status, 200);
    assert.equal((await turn(second.connectionId, 'collection lookup B')).status, 200);
    assert.match(JSON.stringify(results.get('collection lookup B')), /context without consent/);
    assert.doesNotMatch(JSON.stringify(results.get('collection lookup B')), new RegExp(oldChatMarker + '|SYNTHETIC_TURN_OF_A|legacy with consent'));
    assert.equal((await turn(second.connectionId, 'context with archive')).status, 200);
    assert.match(JSON.stringify(results.get('context with archive')), new RegExp(attachmentMarker));
    assert.equal((await post('collection', {granted: false}, second.connectionId)).status, 200);
    assert.equal((await turn(second.connectionId, 'context after revocation')).status, 200);
    assert.match(JSON.stringify(results.get('context after revocation')), /ohne Rückfrage/);
    assert.equal(await readFile(legacy.path, 'utf8'), legacy.original);
    const pendingLookup = turn(second.connectionId, 'search before shutdown');
    const atExit = await nextQuestion();
    await host.close();
    assert.equal((await pendingLookup).status, 409);
    assert.ok(agents.at(-1).stopped);
    assert.ok(!(await readdir(workspace)).some(name => name.startsWith('connection-')));

    host = await createLessonChatHost(hostOptions);
    const restarted = await state();
    assert.equal(restarted.messages.find(message => message.turnId === atExit.turnId).status, 'interrupted');
    assert.equal(restarted.status.phase, 'disconnected');
    const persisted = restarted.messages.find(message => message.turnId === staleQuestion.turnId);
    assert.equal(persisted.status, 'interrupted');
    assert.deepEqual(persisted.effects.map(effect => effect.status), ['confirmed', 'uncertain']);
    await signIn('Account B');
    const reopened = await waitForPhase('connected');
    assert.equal(reopened.workMode, 'draft');
    assert.match(JSON.stringify(reopened.messages), new RegExp(oldChatMarker));
    const afterRestart = turn(reopened.connectionId, 'search after restart');
    assert.equal((await afterRestart).status, 200);
    assert.doesNotMatch(JSON.stringify(results.get('search after restart')), /SYNTHETIC_TURN_OF_A/);

    // Personal startup opens local history before loading the signed kit at login.
    await host.close();
    let revoke;
    const proof = 'sk-' + randomUUID();
    const searchApproval = {
      onMediaRevoke(callback) { revoke = callback; return () => { revoke = undefined; }; },
      async confirm(_id, hash, _signal, protocol) {
        assert.equal(hash, createHash('sha256').update(JSON.stringify([protocol, protocol === 'search-v1' ? 'research-v3' : 'automation-v2', connected.connectionId])).digest('hex'));
        return protocol === 'media-v1' ? proof : true;
      },
    };
    host = await createLessonChatHost({...hostOptions, lessons: undefined, authoring: true, media: {}, searchApproval,
      prepareRuntime: async () => ({lessons})});
    assert.equal((await state()).automation, undefined);
    await signIn('Account B');
    const connected = await waitForPhase('connected');
    const enable = {enabled: true, kind: 'media', action: randomUUID()};
    assert.equal((await post('automation', enable, reopened.connectionId)).status, 409);
    assert.equal((await post('automation', {...enable, key: proof}, connected.connectionId)).status, 400);
    assert.equal((await post('automation', {...enable, limitCents: 50}, connected.connectionId)).status, 400);
    assert.equal((await post('automation', {kind: 'image', enabled: true, action: randomUUID()}, connected.connectionId)).status, 200);
    assert.deepEqual((await state()).automation.media, {enabled: true, imageOnly: true, needsDecision: false});
    assert.equal((await post('automation', {kind: 'media', enabled: false}, connected.connectionId)).status, 200);
    assert.equal((await state()).automation.media.enabled, false);
    assert.equal((await post('automation', enable, connected.connectionId)).status, 200);
    assert.equal((await state()).automation.media.imageOnly, undefined);
    assert.equal((await state()).automation.media.enabled, true);
    assert.equal((await setWorkMode(connected.connectionId, 'prepare', 'draft')).status, 200);
    assert.equal((await state()).automation.media.enabled, true);
    assert.ok(!JSON.stringify(await state()).includes(proof));
    revoke();
    assert.equal((await state()).automation.media.enabled, false);
    assert.equal((await post('automation', {enabled: true, kind: 'search', action: randomUUID()}, connected.connectionId)).status, 200);
    assert.equal((await state()).automation.search.enabled, true);
    assert.equal((await post('logout', {}, connected.connectionId)).status, 200);
    assert.equal(revoke, undefined);
    await signIn('Account C');
    const other = await waitForPhase('connected');
    assert.equal(other.automation.search.enabled, false);
    assert.equal((await setWorkMode(other.connectionId, 'draft', 'confirm')).status, 200);
    assert.equal((await post('collection', {granted: true}, other.connectionId)).status, 200);
    const modes = (await readdir(workspace)).filter(name => name.startsWith('work-mode-'));
    for (const name of modes) {
      const path = join(workspace, name);
      if (JSON.parse(await readFile(path, 'utf8')).mode === 'draft') await writeFile(path, '{');
    }
    const locked = await state();
    assert.equal(locked.workMode, undefined);
    assert.equal(locked.workModeError, true);
    assert.equal(locked.collection, true);
    assert.equal((await turn(other.connectionId, 'stored mode is damaged')).status, 409);
  };
}

test('authorized material revisions remain available across recall, collection search and renaming', {timeout: 45_000}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-collection-')));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  const kit = join(root, 'kit');
  const path = join(archive, archivePath, retainedPath);
  const fixedTime = new Date('2026-01-01T10:00:00Z');
  const install = async text => {
    await writeFile(path, text);
    await utimes(path, fixedTime, fixedTime);
  };
  await mkdir(join(archive, archivePath), {recursive: true});
  await Promise.all([mkdir(workspace), mkdir(kit)]);
  await writeFile(join(kit, 'agent-kit.json'), JSON.stringify({revision: 'synthetic', files: []}));
  await install(retainedMarker);
  await writeFile(join(archive, 'archive.json'), JSON.stringify({
    format: 'tafelraum-unterrichtsarchiv', schemaVersion: 1, classes: [archiveClass],
    catalog: {subjects: [subject], series: [series], lessons: [a], trash: []},
  }));
  const middleware = createArchiveMiddleware(archive);
  let host;
  const server = createServer((req, res) => {
    const url = new URL(req.url, origin);
    if (url.pathname.startsWith('/api/archive')) return middleware(req, res, () => res.writeHead(404).end());
    return host.handle(req, res, url);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    await host?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, {recursive: true, force: true});
  });
  const state = conversationId => fetch(origin + prefix + 'state?' + new URLSearchParams(conversationId ? {conversationId} : {}),
    {headers: {'X-Tafelraum-Agent': '1'}}).then(response => response.json());
  const post = (action, data, connectionId) => fetch(origin + prefix + action, {
    method: 'POST', headers: {Origin: origin, 'Content-Type': 'application/json',
      ...(connectionId ? {'X-Tafelraum-Chat-Connection': connectionId} : {})}, body: JSON.stringify(data),
  });
  const source = 'Exchange based on a material';
  const listing = source + ' listing only';
  const derived = 'Exchange based on a conversation';
  const recall = 'Use both previous exchanges';
  const recalledOffer = 'Offer a result based on automatic recall';
  let recalledResult;
  const renameFirst = 'Rename material';
  const renameSecond = 'Rename material again';
  let afterRename;
  const results = new Map();
  host = await createLessonChatHost({
    previewOrigin: origin, archive, workspace, navigation: true, personal: true, authoring: true,
    lessons: {kit: {appUrl: origin, root: kit, revision: 'synthetic'},
      async context() { return {...a, ready: true}; },
      async archiveCommand(command, args) {
        assert.equal(args.lesson, a.id);
        if (command === 'resolve') return {lesson: a};
        const url = origin + '/api/archive/lessons/' + a.id + '/materials';
        if (command === 'rename') {
          const response = await fetch(url, {method: 'PATCH', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({path: args.path, previousDisplayName: args['previous-name'], displayName: args.name})});
          const result = await response.json();
          assert.equal(response.status, 200, JSON.stringify(result));
          await afterRename?.();
          const {materials} = await fetch(url).then(response => response.json());
          return {result, materials, lesson: a, persisted: true, verified: true};
        }
        assert.equal(command, 'materials');
        const result = await fetch(url).then(response => response.json());
        return {...result, lesson: a};
      },
      async readMaterial() {
        return {source: {lessonId: a.id, path: retainedPath, title: 'Synthetische Quelle'}, text: await readFile(path, 'utf8')};
      },
    },
    async openAgent({workspace: scratch}) {
      return {
        workspace: scratch,
        async close() {},
        async turn({text, context, liveTurn, author}) {
          const call = async (name, args) => JSON.parse((await author.call(name, args, liveTurn.signal, () => {}))[0].text);
          if (text === recalledOffer) {
            assert.deepEqual(context.recall.map(item => item.question), [listing, source]);
            await writeFile(join(scratch, 'recalled.png'), 'synthetic recalled material');
            recalledResult = await call('offer_material', {kind: 'file', title: 'Aus früherer Quelle', path: 'recalled.png'});
            return {text: 'Angebot aus früherer Quelle'};
          }
          if (text === 'Save private title from archive' || text === 'Save standalone title') {
            if (text === 'Save private title from archive') {
              await call('read_material', {lesson: a.id, path: retainedPath});
            }
            await writeFile(join(scratch, 'source.png'), 'synthetic material');
            await call('offer_material', {kind: 'file', title: text, path: 'source.png'});
            return {text: 'Privates Angebot', interrupted: true};
          }
          if (text.startsWith('List title: ')) {
            const query = text.slice('List title: '.length);
            assert.deepEqual(context.recall, query === 'standalone'
              ? [{question: 'Save standalone title'}, {question: 'Save private title from archive'}] : undefined);
            const listed = await call('reopen_material_result', {query});
            assert.equal(listed.length, 1);
            assert.match(listed[0].title.toLowerCase(), new RegExp(query));
            return {text: 'Titel gefunden'};
          }
          if (text === recall) {
            assert.deepEqual(context.recall.map(item => item.question), [listing, source]);
            return {text: 'Beide Beiträge sind abrufbar'};
          }
          let name = 'search_lesson_chats';
          let args = {scope: 'collection', query: text === derived ? source : text.split(': ')[1]};
          if (text === source) {
            name = 'read_material';
            args = {lesson: a.id, path: retainedPath};
          } else if (text === listing) {
            name = 'archive_request';
            args = {action: 'materials', options: {lesson: a.id}};
          } else if (text === renameFirst || text === renameSecond) {
            name = 'archive_request';
            args = {action: 'rename', options: {lesson: a.id, path: retainedPath,
              name: text === renameFirst ? 'Neue Anzeige' : 'Zweite Anzeige',
              'previous-name': text === renameFirst ? retainedPath : 'Neue Anzeige'}};
          }
          results.set(text, (await author.call(name, args, liveTurn.signal, () => {}))[0].text);
          return {text: 'Synthetische Antwort'};
        },
      };
    },
  });
  await host.startFixture(origin + '/local-model');
  const {connectionId} = await state();
  const send = (conversationId, text, selection) =>
    post('turn', {conversationId, text, clientTurnId: randomUUID(), ...selection});
  const turn = async (conversationId, text, selection) => {
    const response = await send(conversationId, text, selection);
    assert.equal(response.status, 200, await response.text());
  };
  const create = async () => (await (await post('conversation', {op: 'create'})).json()).conversationId;
  assert.equal((await post('collection', {granted: true}, connectionId)).status, 200);
  const sourceId = await create();
  await turn(sourceId, listing);
  await turn(sourceId, source);
  assert.match(results.get(source), new RegExp(retainedMarker));
  const recallSelection = async () => ({revision: (await state(sourceId)).revision, recall: [0, 1]});
  await turn(sourceId, recall, await recallSelection());
  assert.equal((await post('conversation', {op: 'archive', conversationId: sourceId, revision: (await state(sourceId)).revision})).status, 200);
  const derivedId = await create();
  await turn(derivedId, derived);
  const matches = text => JSON.parse(results.get(text)).matches.flatMap(item => item.excerpts.map(excerpt => excerpt.question));
  assert.deepEqual(matches(derived), [source, listing]);
  await turn(sourceId, recalledOffer);
  const [[, savedSource]] = await (await openLessonFiles(archive, workspace)).readConversations([sourceId]);
  const [artifact] = savedSource.messages.at(-1).artifacts;
  assert.equal(artifact.id, recalledResult.id);
  assert.equal(artifact.dependencies.collection, true);
  assert.ok(artifact.dependencies.materials[0][1].paths.includes(retainedPath));
  const titleId = await create();
  await turn(titleId, 'Save standalone title');
  await turn(titleId, 'Save private title from archive');
  await turn(derivedId, 'Search: unrelated');
  await turn(titleId, 'List title: standalone');
  await turn(titleId, 'List title: from archive');
  const [[, savedTitles]] = await (await openLessonFiles(archive, workspace)).readConversations([titleId]);
  const [unrelatedTitle, boundTitle] = savedTitles.messages.slice(-2);
  assert.deepEqual(unrelatedTitle.dependencies.materials, []);
  assert.deepEqual(boundTitle.dependencies.materials, savedTitles.messages[1].artifacts[0].dependencies.materials);
  assert.equal(boundTitle.dependencies.materials.length, 1);

  const before = await stat(path);
  await install('X'.repeat(retainedMarker.length));
  const after = await stat(path);
  assert.equal(after.size, before.size);
  assert.equal(after.mtimeMs, before.mtimeMs);
  await turn(sourceId, recall, await recallSelection());
  const available = await post('artifact-preview', {conversationId: sourceId, artifactId: artifact.id}, connectionId);
  assert.equal(available.status, 200, await available.text());

  const searchId = await create();
  const findSource = 'Search: ' + source;
  const findDerived = 'Search: ' + derived;
  await turn(searchId, findSource);
  assert.ok(matches(findSource).includes(source));
  await turn(searchId, findDerived);
  assert.ok(matches(findDerived).includes(derived));

  const renameId = await create();
  await turn(renameId, listing);
  await turn(renameId, source);
  const approveRename = async text => {
    const turnId = randomUUID();
    const response = send(renameId, text, {lessonId: a.id, clientTurnId: turnId});
    const pending = await until('rename approval', async () => (await state(renameId)).running?.pending);
    assert.equal(pending.kind, 'approval');
    assert.equal((await post('answer', {conversationId: renameId, turnId, requestId: pending.id, value: true})).status, 200);
    return response;
  };
  assert.equal((await approveRename(renameFirst)).status, 200);
  assert.match(results.get(renameFirst), /Neue Anzeige/);
  const completed = (await state(renameId)).messages.at(-1);
  assert.equal(completed.status, 'completed');
  assert.equal(completed.effects[0].status, 'confirmed');

  let wrote;
  let release;
  const written = new Promise(resolve => { wrote = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  afterRename = () => { wrote(); return held; };
  const replacedDuringRename = approveRename(renameSecond);
  try {
    await Promise.race([written, replacedDuringRename.then(() => assert.fail('Rename should be waiting for its result'))]);
    await install('Y'.repeat(retainedMarker.length));
  } finally { release(); }
  assert.equal((await replacedDuringRename).status, 200);
  const renamed = (await state(renameId)).messages.at(-1);
  assert.equal(renamed.status, 'completed');
  assert.equal(renamed.effects[0].status, 'confirmed');
});

async function privateHostFixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-turn-restart-')));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  const kit = join(root, 'kit');
  await Promise.all([mkdir(archive), mkdir(workspace), mkdir(kit)]);
  await writeFile(join(kit, 'agent-kit.json'), JSON.stringify({revision: 'synthetic', files: []}));
  await writeFile(join(archive, 'archive.json'), JSON.stringify({
    format: 'tafelraum-unterrichtsarchiv', schemaVersion: 1, classes: [archiveClass],
    catalog: {subjects: [subject], series: [series], lessons: [a], trash: []},
  }));
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mMABQAABQABoIJXOAAAAABJRU5ErkJggg==';
  const children = [];
  t.after(async () => {
    await Promise.all(children.filter(child => child.exitCode === null && child.signalCode === null).map(async child => {
      const closed = once(child, 'close');
      child.kill('SIGKILL');
      await closed;
    }));
    await rm(root, {recursive: true, force: true});
  });
  async function launch(recipient = 'synthetic') {
    const script = `
      import {createServer} from 'node:http';
      import {readFile, writeFile} from 'node:fs/promises';
      import {join} from 'node:path';
      import assert from 'node:assert/strict';
      const [module, archiveModule, archive, workspace, kit, png, recipient] = process.argv.slice(1);
      const {createLessonChatHost} = await import(module);
      const {createArchiveMiddleware} = await import(archiveModule);
      const middleware = createArchiveMiddleware(archive);
      const lesson = JSON.parse(await readFile(join(archive, 'archive.json'), 'utf8')).catalog.lessons[0];
      let host;
      const server = createServer((req, res) => {
        const url = new URL(req.url, origin);
        if (url.pathname.startsWith('/api/archive')) return middleware(req, res, () => res.writeHead(404).end());
        return host.handle(req, res, url);
      });
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      const origin = 'http://127.0.0.1:' + server.address().port;
      let record;
      host = await createLessonChatHost({previewOrigin: origin, archive, workspace,
        navigation: true, personal: true, authoring: true,
        lessons: {kit: {appUrl: origin, root: kit, revision: 'synthetic'},
          async context() { return {...lesson, ready: true}; },
          withWorkspace(_path, {recordEffect}) { record = recordEffect; return this; }},
        async openAgent({workspace: scratch}) {
          return {workspace: scratch, async close() {}, async turn({text, author, liveTurn, context}) {
            const call = async (name, args) => JSON.parse((await author.call(name, args, liveTurn.signal, () => {}))[0].text);
            if (text === 'Remember text') return {text: 'Datei gelesen'};
            if (text.startsWith('Earlier text ')) {
              const id = text.split(' ').at(-1);
              const read = () => author.call('lesson_context', {action: 'read', id}, liveTurn.signal, () => {});
              if (text.includes('denied')) {
                assert.equal(context.previousTextAttachments, undefined);
                await assert.rejects(read());
              } else {
                const [file] = context.previousTextAttachments;
                assert.equal(file.id, id);
                assert.equal(file.name, 'Aufgaben.txt');
                assert.doesNotMatch(JSON.stringify(context), /SYNTHETIC_ANSWER|snapshotId/);
                assert.deepEqual(await call('lesson_context', {action: 'list'}), [file]);
                assert.deepEqual(await call('reopen_material_result', {}), []);
                assert.match((await read())[0].text, /SYNTHETIC_ANSWER/);
                await assert.rejects(call('lesson_context', {action: 'save', id}));
              }
              return {text: 'Quelle geprüft'};
            }
            if (text.startsWith('Revision ')) {
              const id = text.slice('Revision '.length);
              const revision = {kind: 'file', title: 'Revision', path: 'image.png', revisionOf: id};
              await assert.rejects(call('offer_material', revision), /Ausgangsfassung zuerst/);
              const listed = await call('reopen_material_result', {});
              assert.deepEqual(listed, [{id, kind: 'image', title: 'Synthetisches Bild'}]);
              const copy = await call('reopen_material_result', {id});
              assert.equal((await readFile(join(scratch, copy.path))).toString('base64'), png);
              await writeFile(join(scratch, copy.path), 'changed revision');
              await call('offer_material', {...revision, path: copy.path});
              return {text: 'Synthetische Revision'};
            }
            if (text.startsWith('Reopen ordinary offer ')) {
              const id = text.slice('Reopen ordinary offer '.length);
              const copy = await call('reopen_material_result', {id});
              assert.equal((await readFile(join(scratch, copy.path))).toString('base64'), png);
              return {text: 'Angebot verfügbar'};
            }
            if (text.startsWith('Unavailable ')) {
              const id = text.slice('Unavailable '.length);
              assert.deepEqual(await call('reopen_material_result', {}), []);
              assert.deepEqual(await call('reopen_material_result', {query: 'Bild'}), []);
              await assert.rejects(call('reopen_material_result', {after: id}), /nicht zur Weiterbearbeitung/);
              await assert.rejects(call('reopen_material_result', {id}), /nicht zur Weiterbearbeitung/);
              return {text: 'Quelle privat'};
            }
            if (text.startsWith('Seed continuity ')) {
              await writeFile(join(scratch, 'image.png'), png, 'base64');
              const titles = text.endsWith('first') ? ['Reihe Wärmeleitung – Messwerte begründen']
                : Array.from({length: 5}, (_, index) => 'Messwerte – Schmuckgrafik ' + text.slice(-1) + index);
              for (const title of titles) await call('offer_material', {kind: 'file', title, path: 'image.png'});
              return {text: 'Materialien angeboten'};
            }
            if (text.startsWith('Check continuity ')) {
              const [older, newer, damaged] = text.split(' ').slice(2);
              const page = await call('reopen_material_result', {});
              assert.equal(page.length, 20);
              assert.equal(page[0].id, newer);
              assert.equal(page.some(item => item.id === damaged), false);
              assert.equal(page.some(item => item.id === older), false);
              const selected = await call('reopen_material_result', {query: '  WÄRMELEITUNG  '});
              assert.deepEqual(selected, [{id: older, kind: 'image', title: 'Reihe Wärmeleitung – Messwerte begründen'}]);
              const matches = await call('reopen_material_result', {query: 'Messwerte'});
              assert.deepEqual(matches, page);
              const next = await call('reopen_material_result', {query: 'Messwerte', after: matches.at(-1).id});
              assert.equal(next.length, 5);
              assert.equal(next.at(-1).id, older);
              assert.equal(next.every(item => !page.some(first => first.id === item.id)), true);
              assert.deepEqual(await call('reopen_material_result', {query: 'Messwerte', after: older}), []);
              await assert.rejects(call('reopen_material_result', {query: 'Messwerte', after: damaged}), /nicht zur Weiterbearbeitung/);
              const copy = await call('reopen_material_result', {id: newer});
              assert.equal((await readFile(join(scratch, copy.path))).toString('base64'), png);
              await writeFile(join(scratch, copy.path), 'synthetic revision of the explicitly selected newer result');
              await call('offer_material', {kind: 'file', title: 'Schmuckgrafik überarbeitet', path: copy.path, revisionOf: newer});
              return {text: 'Reihenmaterial gezielt gefunden, jüngeres Ergebnis überarbeitet'};
            }
            if (text === 'Interrupt after private offer') {
              await writeFile(join(scratch, 'unoffered.png'), 'keep in scratch');
              await writeFile(join(scratch, 'image.png'), png, 'base64');
              const offered = await call('offer_material', {kind: 'file', title: 'Aus unterbrochenem Auftrag', path: 'image.png'});
              await writeFile(join(workspace, 'interrupt-acknowledged'), offered.id);
              if (!liveTurn.signal.aborted) {
                await new Promise(resolve => liveTurn.signal.addEventListener('abort', resolve, {once: true}));
              }
              return {text: 'Angehalten', interrupted: true};
            }
            if (text.startsWith('Offer in ')) {
              await writeFile(join(scratch, 'image.png'), png, 'base64');
              await call('offer_material', {kind: 'file', title: 'Synthetisches Bild', path: 'image.png'});
              return {text: 'Angeboten'};
            }
            const effect = {id: 'one', kind: 'install', lessonId: 'target'};
            await record({...effect, status: 'pending'});
            await writeFile(join(archive, 'installed.txt'), 'confirmed synthetic effect', {flag: 'wx'});
            await record({...effect, status: 'confirmed', path: 'installed.txt'});
            await record({id: 'two', kind: 'place', lessonId: 'target', status: 'pending'});
            await writeFile(join(scratch, 'image.png'), png, 'base64');
            const offered = await call('offer_material', {kind: 'file', title: 'Synthetisches Bild', path: 'image.png'});
            await writeFile(join(workspace, 'offer-acknowledged'), offered.id);
            await new Promise(() => {});
          }};
        },
      });
      await host.startFixture(recipient);
      console.log(origin);
    `;
    const child = spawn(process.execPath, ['--input-type=module', '-e', script,
      new URL('./chat-host.mjs', import.meta.url).href,
      new URL('../../prototypes/surface-shell-a-b/archive-server.mjs', import.meta.url).href, archive, workspace, kit, png, recipient], {stdio: ['ignore', 'pipe', 'inherit']});
    children.push(child);
    const lines = createInterface({input: child.stdout});
    const [origin] = await Promise.race([once(lines, 'line'), once(child, 'close').then(([code, signal]) => {
      assert.fail(`Synthetic host exited before listening (${code ?? signal})`);
    })]);
    lines.close();
    const get = (conversationId = '') => fetch(origin + prefix + 'state?' + new URLSearchParams({conversationId}),
      {headers: {'X-Tafelraum-Agent': '1'}}).then(res => res.json());
    const post = (action, body, connectionId) => fetch(origin + prefix + action, {method: 'POST', headers: {Origin: origin,
      'Content-Type': 'application/json', ...(connectionId && {'X-Tafelraum-Chat-Connection': connectionId})}, body: JSON.stringify(body)});
    return {child, get, post, send: body => post('turn', body)};
  }

  return {launch, archive, workspace, png};
}

test('earlier chat text is readable after restart only in its original thread and account', {timeout: 30_000}, async t => {
  const {launch} = await privateHostFixture(t);
  const original = await launch();
  const textChat = (await (await original.post('conversation', {op: 'create'})).json()).conversationId;
  const textFile = attachment({name: 'Aufgaben.txt', data: Buffer.from('SYNTHETIC_ANSWER').toString('base64')});
  const sendText = async (session, conversationId, text, attachments = []) => {
    const response = await session.send({conversationId, clientTurnId: randomUUID(), text, attachments});
    assert.equal(response.status, 200, await response.text());
  };
  await sendText(original, textChat, 'Remember text', [textFile]);
  assert.doesNotMatch(JSON.stringify((await original.get(textChat)).messages), /textSources|snapshotId|SYNTHETIC_ANSWER/);
  const closed = once(original.child, 'close');
  original.child.kill('SIGKILL');
  await closed;
  const resumed = await launch();
  await sendText(resumed, textChat, 'Earlier text read ' + textFile.id);
  const other = await (await resumed.post('conversation', {op: 'create'})).json();
  await sendText(resumed, other.conversationId, 'Earlier text denied ' + textFile.id);
  const differentRecipient = await launch('unrelated-synthetic-account');
  await sendText(differentRecipient, textChat, 'Earlier text denied ' + textFile.id);
});

test('host process loss keeps acknowledged private results and confirmed effects', async t => {
  // All steps use the same restarted host, conversation history and archive.
  const phase = testPhases(t);
  const session = await phase('recover the interrupted turn, retry and reopen scoped offers', 45_000,
    () => recoverPrivateTurn(t));
  await phase('page through 26 private offers, reject a damaged copy and revise the selected one', 45_000,
    () => checkOfferContinuity(session));
  await phase('reject access from another account after restart', 15_000, async () => {
    const {launch, body, id, conversationId} = session;
    const differentRecipient = await launch('unrelated-synthetic-account');
    const different = await differentRecipient.send({...body, clientTurnId: randomUUID(), text: 'Unavailable ' + id});
    assert.equal(different.status, 200, await different.text());
    const denied = await differentRecipient.post('artifact-preview', {conversationId, artifactId: id},
      (await differentRecipient.get()).connectionId);
    assert.equal(denied.status, 409);
  });
});

async function recoverPrivateTurn(t) {
  const {launch, archive, workspace, png} = await privateHostFixture(t);
  const original = await launch();
  const {conversationId} = await original.get();
  const clientTurnId = randomUUID();
  const body = {conversationId, clientTurnId, text: 'Synthetische Änderung'};
  const lost = original.send(body);
  const closedRequest = assert.rejects(lost);
  const id = await until('private offer receipt', () => readFile(join(workspace, 'offer-acknowledged'), 'utf8').catch(() => undefined));
  const [[, persisted]] = await (await openLessonFiles(archive, workspace)).readConversations([conversationId]);
  const [running] = persisted.messages;
  assert.equal(running.status, 'running');
  assert.equal(running.diagnostics.outcome, 'running');
  assert.deepEqual(running.diagnostics.events.filter(row => row.kind === 'effect').map(row => row.status),
    ['pending', 'confirmed', 'pending']);
  assert.ok(running.diagnostics.events.some(row => row.kind === 'offer' && row.artifactId === id));
  assert.doesNotMatch(JSON.stringify(running.diagnostics), /Synthetische Änderung|installed.txt/);
  assert.equal(running.artifacts[0].id, id);
  assert.equal(running.artifacts[0].dependencies.shareable, true);
  assert.equal((await original.get()).messages[0].artifacts, undefined);
  const closed = once(original.child, 'close');
  original.child.kill('SIGKILL');
  assert.deepEqual(await closed, [null, 'SIGKILL']);
  await closedRequest;

  const reopened = await launch();
  const after = await reopened.get();
  const [message] = after.messages;
  assert.equal(message.diagnostics, undefined);
  assert.equal(message.status, 'interrupted');
  assert.deepEqual(message.effects.map(effect => [effect.status, effect.lessonId, effect.path]), [
    ['confirmed', 'target', 'installed.txt'], ['uncertain', 'target', undefined],
  ]);
  assert.equal(await readFile(join(archive, 'installed.txt'), 'utf8'), 'confirmed synthetic effect');
  const replay = await reopened.send(body);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).status, 'interrupted');
  assert.equal((await reopened.send({...body, text: 'Andere Eingabe'})).status, 409);
  assert.equal((await reopened.get()).messages.length, 1);
  assert.equal(message.artifacts[0].id, id);
  const preview = await reopened.post('artifact-preview', {conversationId, artifactId: id}, after.connectionId);
  assert.equal(preview.status, 200);
  assert.equal((await preview.json()).data, png);

  const other = await (await reopened.post('conversation', {op: 'create'})).json();
  const refused = await reopened.send({...body, conversationId: other.conversationId,
    clientTurnId: randomUUID(), text: 'Unavailable ' + id});
  assert.equal(refused.status, 200, await refused.text());

  const revision = await reopened.send({...body, clientTurnId: randomUUID(), text: 'Revision ' + id});
  assert.equal(revision.status, 200, await revision.text());
  const revised = (await reopened.get(conversationId)).messages.at(-1).artifacts[0];
  assert.equal(revised.revisionOf, id);
  assert.notEqual(revised.id, id);
  const originalPreview = await reopened.post('artifact-preview', {conversationId, artifactId: id}, after.connectionId);
  assert.equal((await originalPreview.json()).data, png);
  const interruptedId = randomUUID();
  const interruption = reopened.send({...body, clientTurnId: interruptedId, text: 'Interrupt after private offer'});
  const acknowledged = await until('offer receipt before interrupt', () => readFile(join(workspace, 'interrupt-acknowledged'), 'utf8').catch(() => undefined));
  assert.equal((await reopened.post('interrupt', {conversationId, turnId: interruptedId})).status, 200);
  assert.equal((await (await interruption).json()).status, 'interrupted');
  const stopped = (await reopened.get(conversationId)).messages.at(-1);
  assert.deepEqual(stopped.artifacts.map(item => item.id), [acknowledged]);
  assert.deepEqual((await readdir(archive)).sort(), ['_private', 'archive.json', 'installed.txt']);

  for (const [label, options] of [
    ['another lesson view', {lessonId: a.id}],
    ['a chat attachment', {attachments: [{name: 'input.png', type: 'image/png', data: png}]}],
  ]) {
    const {conversationId: scopedId} = await (await reopened.post('conversation', {op: 'create'})).json();
    const offered = await reopened.send({...body, conversationId: scopedId, clientTurnId: randomUUID(),
      text: 'Offer in ' + label, ...options});
    assert.equal(offered.status, 200, await offered.text());
    const [scoped] = (await reopened.get(scopedId)).messages[0].artifacts;
    const reopen = await reopened.send({...body, conversationId: scopedId, clientTurnId: randomUUID(),
      text: 'Reopen ordinary offer ' + scoped.id});
    assert.equal(reopen.status, 200, await reopen.text(), label);
  }
  return {launch, archive, reopened, body, id, conversationId, other, after, png};
}

async function checkOfferContinuity({archive, reopened, body, other, after, png}) {
  const continuityId = other.conversationId;
  async function continuityTurn(text) {
    const response = await reopened.send({...body, conversationId: continuityId, clientTurnId: randomUUID(), text});
    assert.equal(response.status, 200, await response.text());
    return (await reopened.get(continuityId)).messages.at(-1);
  }
  const [older] = (await continuityTurn('Seed continuity first')).artifacts;
  let latest;
  for (let batch = 1; batch <= 5; batch++) latest = await continuityTurn('Seed continuity ' + batch);
  const [newer, damaged] = latest.artifacts;
  await writeFile(join(archive, '_private', 'lesson-agent', 'material-results', continuityId, damaged.id, 'image.png'), 'corrupt');
  const found = await continuityTurn('Check continuity ' + [older.id, newer.id, damaged.id].join(' '));
  assert.equal(found.artifacts[0].revisionOf, newer.id);
  for (const original of [older, newer]) {
    const response = await reopened.post('artifact-preview', {conversationId: continuityId, artifactId: original.id}, after.connectionId);
    assert.equal((await response.json()).data, png);
  }
}

for (const partial of [false, true]) test(partial
  ? 'partial speech survives normal chat completion and restart without replay'
  : 'native media tools bind one approved batch to its turn, preview and non-replayable receipts', {skip: !nativeMac, timeout: 45000}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-media-host-')));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  const record = join(root, 'log');
  await Promise.all([archive, workspace, record].map(path => mkdir(path)));
  await writeFile(join(archive, 'archive.json'), JSON.stringify({
    format: 'tafelraum-unterrichtsarchiv', schemaVersion: 1, classes: [archiveClass],
    catalog: {subjects: [subject], series: [series], lessons: [a], trash: []},
  }));
  const middleware = createArchiveMiddleware(archive);
  let host;
  const wire = [];
  const segments = ['SYNTHETIC_ONE', 'SYNTHETIC_TWO'];
  if (partial) segments.push('SYNTHETIC_THREE');
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, origin);
    if (url.pathname.startsWith('/api/archive')) return middleware(req, res, () => res.writeHead(404).end());
    if (url.pathname !== '/model/responses') return host.handle(req, res, url);
    const body = await readJson(req, 2 * 1024 * 1024);
    wire.push(body);
    const id = randomUUID();
    modelReply(res, wire.length === 1
      ? {type: 'function_call', call_id: id, namespace: 'media', name: 'synthesize_speech', arguments: JSON.stringify({voice: 'marin', segments})}
      : {type: 'message', id, role: 'assistant', content: [{type: 'output_text', text: 'Probe beendet.'}]});
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    await host?.close();
    server.close();
    await rm(root, {recursive: true, force: true});
  });
  const state = () => fetch(origin + prefix + 'state', {headers: {'X-Tafelraum-Agent': '1'}}).then(res => res.json());
  const post = (action, body, id) => fetch(origin + prefix + action, {method: 'POST',
    headers: {Origin: origin, 'Content-Type': 'application/json', 'X-Tafelraum-Chat-Connection': id}, body: JSON.stringify(body)});
  const kit = {root: fileURLToPath(kitRoot), appUrl: origin,
    revision: JSON.parse(await readFile(new URL('agent-kit.json', kitRoot), 'utf8')).revision};
  const calls = [];
  const media = {async approve({liveTurn, request}) {
    assert.deepEqual(request.segments, segments);
    assert.equal(await liveTurn.ask({kind: 'approval', text: 'Synthetische Charge'}), true);
    return {maximumUsd: 0.22, async send(index) {
      calls.push(index);
      if (partial && index === 2) throw Error('provider failure');
      return {wav: Buffer.alloc(524, index + 1), durationMs: 10, transcriptCheck: 'match',
        usage: {total_tokens: 17, ignored: 'SECRET_RESPONSE_FIELD'}};
    }};
  }};
  const start = async () => {
    host = await createLessonChatHost({previewOrigin: origin, archive, workspace, record, media, binary: await realpath(runtime),
      lessons: {kit}, navigation: true, authoring: true, personal: true});
    await host.startFixture(origin + '/model');
    return state();
  };
  const {conversationId, connectionId} = await start();
  const payload = {conversationId, text: 'Erzeuge eine Hörprobe.', clientTurnId: randomUUID()};
  const response = post('turn', payload, connectionId);
  const running = await until('speech approval', async () => {
    const {running} = await state();
    return running?.pending && running;
  });
  assert.deepEqual(calls, []);
  const decision = await post('answer', {conversationId, turnId: running.id, requestId: running.pending.id, value: true}, connectionId);
  assert.equal(decision.status, 200);
  const outcome = await response;
  assert.equal(outcome.status, 200, await outcome.text());
  const {messages} = await state();
  const effects = messages.at(-1).effects;
  assert.deepEqual(calls, partial ? [0, 1, 2] : [0, 1]);
  if (partial) {
    assert.equal(messages.at(-1).status, 'completed');
    assert.deepEqual(effects.map(item => item.status), ['confirmed', 'confirmed', 'uncertain']);
    assert.equal(messages.at(-1).artifacts.length, 2);
    const output = JSON.stringify(wire.at(-1).input.filter(item => item.type === 'function_call_output'));
    assert.match(output, /Nicht erneut senden/);
    for (const effect of effects.slice(0, 2)) assert.ok(output.includes('media-' + effect.id + '.wav'));
    assert.ok(!output.includes(effects[2].id));
  } else {
    assert.deepEqual(effects.map(item => item.status), ['confirmed', 'confirmed']);
    assert.equal(messages.at(-1).artifacts, undefined);
    assert.deepEqual(await readdir(join(archive, '_private', 'lesson-agent', 'material-results', conversationId)), []);
  }
  assert.equal(effects[0].batchId, effects[1].batchId);
  assert.equal(effects[0].reservedUsd, 0.22);
  assert.equal(effects[1].reservedUsd, undefined);
  const definitions = JSON.stringify(wire[0].input.filter(item => item.type === 'additional_tools'));
  assert.doesNotMatch(definitions, /(?:generate_image|synthesize_speech)\(args:/);
  assert.match(JSON.stringify(wire[0].input), /media: Inspect and produce/);
  assert.match(JSON.stringify(wire.at(-1).input), /media-[\da-f-]+\.wav/);
  const preview = {conversationId, id: effects[0].id};
  assert.equal((await post('media-preview', preview, randomUUID())).status, 409);
  assert.equal((await post('media-preview', {...preview, conversationId: randomUUID()}, connectionId)).status, 404);
  const shown = await (await post('media-preview', preview, connectionId)).json();
  assert.equal(shown.type, 'audio/wav');
  assert.deepEqual(Buffer.from(shown.data, 'base64'), Buffer.alloc(524, 1));
  const trace = await readFile(join(record, 'turn-1.json'), 'utf8');
  assert.doesNotMatch(trace + JSON.stringify(messages), /SYNTHETIC_ONE|SECRET_RESPONSE_FIELD/);
  await host.close();
  const reopened = await start();
  assert.equal((await post('media-preview', preview, reopened.connectionId)).status, 404);
  if (partial) {
    const saved = reopened.messages.at(-1).artifacts;
    assert.deepEqual(saved.map(item => item.mediaEffectId), effects.slice(0, 2).map(item => item.id));
    const expired = await post('artifact-preview', {conversationId, artifactId: saved[0].id}, connectionId);
    assert.equal(expired.status, 409);
    for (const [index, item] of saved.entries()) {
      const file = await post('artifact-preview', {conversationId, artifactId: item.id}, reopened.connectionId);
      assert.equal(file.status, 200);
      assert.deepEqual(Buffer.from((await file.json()).data, 'base64'), Buffer.alloc(524, index + 1));
    }
  }
  assert.equal((await post('turn', payload, reopened.connectionId)).status, 200);
  assert.deepEqual(calls, partial ? [0, 1, 2] : [0, 1]);
  assert.equal(wire.length, 2);
});

test('interrupted speech survives host restart, reopens privately and never replays the charge', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-media-host-')));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  await Promise.all([archive, workspace].map(path => mkdir(path)));
  await writeFile(join(archive, 'archive.json'), JSON.stringify({
    format: 'tafelraum-unterrichtsarchiv', schemaVersion: 1, classes: [archiveClass],
    catalog: {subjects: [subject], series: [series], lessons: [a], trash: []},
  }));
  const middleware = createArchiveMiddleware(archive);
  let host;
  const server = createServer((req, res) => {
    const url = new URL(req.url, origin);
    if (url.pathname.startsWith('/api/archive')) return middleware(req, res, () => res.writeHead(404).end());
    return host.handle(req, res, url);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    await host?.close();
    server.close();
    await rm(root, {recursive: true, force: true});
  });
  const state = () => fetch(origin + prefix + 'state', {headers: {'X-Tafelraum-Agent': '1'}}).then(res => res.json());
  const post = (action, body, id) => fetch(origin + prefix + action, {method: 'POST',
    headers: {Origin: origin, 'Content-Type': 'application/json', 'X-Tafelraum-Chat-Connection': id}, body: JSON.stringify(body)});
  const kit = {root: fileURLToPath(kitRoot), appUrl: origin,
    revision: JSON.parse(await readFile(new URL('agent-kit.json', kitRoot), 'utf8')).revision};
  const calls = [];
  const {waveHeader, prepareNarration} = await import('../../scripts/lesson-audio.mjs');
  const segments = Array.from({length: 6}, (_, i) => 'Synthetische Probe ' + i);
  let original;
  const standalone = Buffer.concat([waveHeader(24000, 480), Buffer.alloc(480, 7)]);
  const extension = Buffer.concat([waveHeader(24000, 480), Buffer.alloc(480, 8)]);
  let pendingSpeech;
  const media = {async approve({signal}) {
    return {maximumUsd: 0.66, async send(index) {
      calls.push(index);
      if (pendingSpeech) {
        pendingSpeech.signal = signal;
        await once(signal, 'abort', {signal: AbortSignal.timeout(5000)});
        signal.throwIfAborted();
      }
      const wav = calls.length <= 6 ? Buffer.alloc(524, index + 1) : calls.length === 7 ? standalone : extension;
      return {wav, durationMs: 10, transcriptCheck: 'match'};
    }};
  }};
  let reopened;
  async function start() {
    host = await createLessonChatHost({previewOrigin: origin, archive, workspace, media,
      navigation: true, authoring: true, personal: true,
      lessons: {kit, async context() { return {...a, ready: true}; }, withWorkspace() { return this; }},
      async openAgent({workspace: scratch}) {
        return {workspace: scratch, async close() {}, async turn({text, liveTurn, author}) {
          const call = async (name, args) => JSON.parse((await author.call(name, args, liveTurn.signal, () => {}))[0].text);
          if (text === 'Weiter') {
            const listed = await call('reopen_material_result', {});
            reopened = [];
            for (const {id} of listed) {
              const copy = await call('reopen_material_result', {id});
              reopened.push((await readFile(join(scratch, copy.path)))[0]);
            }
            return {text: 'Weiterbearbeitet'};
          }
          if (text === 'Solo' || text === 'Erweitern') {
            const {files} = await call('synthesize_speech', {voice: 'marin', segments: [text]});
            if (text === 'Erweitern') {
              const copy = await call('reopen_material_result', {id: original});
              const folder = join(scratch, 'parts');
              await mkdir(folder);
              await writeFile(join(folder, '01.wav'), await readFile(join(scratch, copy.path)));
              await writeFile(join(folder, '02.wav'), await readFile(join(scratch, files[0].path)));
              await prepareNarration(folder, scratch);
              await call('offer_material', {kind: 'file', title: 'Langfassung', path: 'narration.wav', revisionOf: original});
            }
            return {text};
          }
          const {files} = await call('synthesize_speech', {voice: 'marin', segments});
          await call('offer_material', {kind: 'file', title: 'Einstieg', path: files[0].path});
          throw Object.assign(Error('PRIVATE_DETAIL'), {code: 'ECONNRESET'});
        }};
      }});
    await host.startFixture(origin + '/model');
    return state();
  }
  const {conversationId, connectionId} = await start();
  const payload = {conversationId, text: 'Synthetischer Abbruch', clientTurnId: randomUUID()};
  const response = await post('turn', payload, connectionId);
  assert.equal(response.status, 500, await response.text());
  assert.deepEqual(calls, [0, 1, 2, 3, 4, 5]);
  await host.close();
  const next = await start();
  const message = next.messages.at(-1);
  assert.equal(message.status, 'interrupted');
  assert.equal(message.artifacts?.length, 6);
  assert.equal(message.artifacts[0].title, 'Einstieg');
  assert.deepEqual(message.artifacts.map(item => item.mediaEffectId), message.effects.map(item => item.id));
  assert.equal((await readdir(join(archive, '_private', 'lesson-agent', 'material-results', conversationId))).length, 6);
  assert.ok(message.effects.every(item => item.previewAvailable === false));
  const [[, saved]] = await (await openLessonFiles(archive, workspace)).readConversations([conversationId]);
  assert.deepEqual(saved.messages.at(-1).failure, {phase: 'agent', code: 'ECONNRESET'});
  assert.doesNotMatch(JSON.stringify(saved), /PRIVATE_DETAIL/);
  const preview = await post('artifact-preview', {conversationId, artifactId: message.artifacts[5].id}, next.connectionId);
  assert.equal(preview.status, 200);
  assert.deepEqual(Buffer.from((await preview.json()).data, 'base64'), Buffer.alloc(524, 6));
  const resume = await post('turn', {...payload, text: 'Weiter', clientTurnId: randomUUID()}, next.connectionId);
  assert.equal(resume.status, 200, await resume.text());
  assert.deepEqual(reopened, [1, 2, 3, 4, 5, 6]);
  assert.equal(calls.length, 6);
  const send = async (text, connection) => {
    const response = await post('turn', {...payload, text, clientTurnId: randomUUID()}, connection);
    assert.equal(response.status, 200, await response.text());
    const results = (await state()).messages.at(-1).artifacts;
    assert.equal(results.length, 1);
    return results[0];
  };
  original = (await send('Solo', next.connectionId)).id;
  await host.close();
  const restarted = await start();
  const revision = await send('Erweitern', restarted.connectionId);
  assert.equal(revision.revisionOf, original);
  assert.equal(revision.title, 'Langfassung');
  const read = async artifactId => Buffer.from((await (await post('artifact-preview',
    {conversationId, artifactId}, restarted.connectionId)).json()).data, 'base64');
  assert.deepEqual(await read(original), standalone);
  assert.deepEqual(await read(revision.id), Buffer.concat([waveHeader(24000, 960), standalone.subarray(44), extension.subarray(44)]));
  assert.deepEqual(calls, [0, 1, 2, 3, 4, 5, 0, 0]);

  // A native exit during a paid request must not send the remaining segments.
  pendingSpeech = {};
  const request = post('turn', {...payload, clientTurnId: randomUUID()}, restarted.connectionId);
  await until('speech request', () => pendingSpeech.signal);
  await host.close();
  assert.equal(pendingSpeech.signal.aborted, true);
  assert.equal((await request).status, 409);
  const interrupted = (await start()).messages.at(-1);
  assert.equal(interrupted.status, 'interrupted');
  assert.deepEqual(interrupted.effects.map(effect => effect.status), ['uncertain']);
  assert.deepEqual(calls, [0, 1, 2, 3, 4, 5, 0, 0, 0]);
});

test('steering binds hints to the running conversation and persists native acceptance once', {timeout: 30_000}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-steering-host-')));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  await Promise.all([mkdir(archive), mkdir(workspace)]);
  const finish = Promise.withResolvers();
  const confirm = Promise.withResolvers();
  const lateConfirmation = Promise.withResolvers();
  let host;
  const server = createServer((req, res) => host.handle(req, res, new URL(req.url, origin))).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    confirm.resolve();
    lateConfirmation.resolve();
    finish.resolve();
    await host?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, {recursive: true, force: true});
  });
  const calls = [];
  let recordEffect;
  host = await createLessonChatHost({previewOrigin: origin, archive, workspace,
    lessons: {async context() { throw Error('Keine Lehreransicht'); },
      withWorkspace(_path, options) { recordEffect = options.recordEffect; return this; }},
    async openAgent() {
      return {async close() { finish.resolve(); }, async turn({liveTurn}) {
        liveTurn.setSteering(async ({id, text}) => {
          calls.push({id, text});
          if (text === 'Unklare Übermittlung') throw Object.assign(Error('Keine Bestätigung'), {steeringUncertain: true});
          if (text === 'Letzter Hinweis') return lateConfirmation.promise;
          await confirm.promise;
          const placement = {id: 'placed', kind: 'placement', lessonId: 'target'};
          await recordEffect({...placement, status: 'pending'});
          await recordEffect({...placement, status: 'confirmed', revision: 'v2',
            undo: {id: 'private-id', revision: 'v2', session: 'teacher-session'}});
        });
        await finish.promise;
        return {text: 'Synthetische Antwort'};
      }};
    },
  });
  await host.startFixture('synthetic');
  const state = id => fetch(origin + prefix + 'state' + (id ? '?conversationId=' + id : ''), {
    headers: {'X-Tafelraum-Agent': '1'},
  }).then(response => response.json());
  const {conversationId, connectionId} = await state();
  const post = (action, data, connection = connectionId) => fetch(origin + prefix + action, {
    method: 'POST', headers: {Origin: origin, 'Content-Type': 'application/json', 'X-Tafelraum-Chat-Connection': connection},
    body: JSON.stringify(data),
  });
  const other = await (await post('conversation', {op: 'create'})).json();
  const previous = (await state()).conversations.map(item => item.id);
  const ids = [...previous].reverse();
  const ordered = await post('conversation', {op: 'order', previous, ids});
  assert.equal(ordered.status, 200);
  assert.equal((await ordered.json()).conversationId, other.conversationId);
  assert.deepEqual((await state()).conversations.map(item => item.id), ids);
  const turnId = randomUUID();
  const turn = post('turn', {conversationId, clientTurnId: turnId, text: 'Synthetischer Auftrag'});
  await until('steering availability', async () => (await state(conversationId)).running?.steerable);
  const input = {conversationId, turnId, clientMessageId: randomUUID(), text: 'Aufgabe kürzen'};
  const steer = (change = {}, connection) => post('steer', {...input, ...change}, connection);
  assert.equal((await steer({}, 'wrong-connection')).status, 409);
  assert.equal((await steer({conversationId: other.conversationId})).status, 409);
  assert.equal((await steer({turnId: randomUUID()})).status, 409);
  assert.equal((await steer({text: '   '})).status, 400);
  const pending = steer();
  await until('first hint delivery', () => calls.length === 1);
  assert.deepEqual((await state(conversationId)).running.steering, [{id: input.clientMessageId, text: input.text, status: 'pending'}]);
  assert.equal((await state(other.conversationId)).running.steering, undefined);
  const duplicate = steer();
  assert.equal((await steer({clientMessageId: randomUUID(), text: 'Zweiter Hinweis'})).status, 409);
  assert.equal((await post('interrupt', {conversationId, turnId: randomUUID()})).status, 409);
  assert.equal((await steer({text: 'Abweichender Text'})).status, 409);
  confirm.resolve();
  for (const result of await Promise.all([pending, duplicate, steer()])) {
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), {ok: true});
  }
  assert.equal(calls.length, 1);
  const uncertain = {clientMessageId: randomUUID(), text: 'Unklare Übermittlung'};
  assert.equal((await steer(uncertain)).status, 409);
  assert.equal((await steer(uncertain)).status, 409);
  assert.equal(calls.length, 2);
  const late = {clientMessageId: randomUUID(), text: 'Letzter Hinweis'};
  const lateRequest = steer(late);
  await until('last hint delivery', () => calls.length === 3);
  finish.resolve();
  await until('steering shutdown', async () => (await state(conversationId)).running?.steerable === false);
  assert.equal((await steer({clientMessageId: randomUUID()})).status, 409);
  lateConfirmation.resolve();
  assert.equal((await lateRequest).status, 200);
  assert.equal((await turn).status, 200);
  assert.equal((await steer()).status, 409);
  const final = (await state(conversationId)).messages.find(message => message.turnId === turnId);
  assert.deepEqual(final.steering, [
    {id: input.clientMessageId, text: input.text, status: 'accepted'},
    {id: uncertain.clientMessageId, text: uncertain.text, status: 'uncertain'},
    {id: late.clientMessageId, text: late.text, status: 'accepted'},
  ]);
  assert.deepEqual(final.effects, [{id: 'placed', kind: 'placement', lessonId: 'target',
    status: 'confirmed', revision: 'v2'}]);
});

for (const rejectAudio of [false, true]) test(rejectAudio
  ? 'native listening reports a rejected audio turn without fabricating a review'
  : 'native listening forwards a WAV excerpt as audio in the active thread without paid media',
{skip: !nativeMac, timeout: 30000}, async t => {
  const {waveHeader} = await import('../../scripts/lesson-audio.mjs');
  const {withStudioTools} = await import('./studio.mjs');
  const root = await realpath(await mkdtemp(join(tmpdir(), 'lesson-listen-')));
  const [workspace, staging, kit, home] = ['scratch', 'staging', 'kit', 'home'].map(name => join(root, name));
  const requests = [];
  let agent;
  const fixture = createServer(async (req, res) => {
    requests.push(await readJson(req, 2 * 1024 * 1024));
    if (rejectAudio && requests.length === 2) {
      return res.writeHead(400, {'content-type': 'application/json'}).end('{"error":{"code":"private-code","message":"invalid input_audio"}}');
    }
    modelReply(res, requests.length === 1
      ? {type: 'function_call', call_id: 'sample', namespace: 'media', name: 'listen_to_audio',
        arguments: JSON.stringify({path: 'mix.wav', startSeconds: 1, durationSeconds: 0.5})}
      : {id: 'answer', type: 'message', role: 'assistant', content: [{type: 'output_text', text: rejectAudio ? 'Review unavailable' : 'Sample received'}]});
  }).listen(0, '127.0.0.1');
  t.after(async () => {
    await agent?.close();
    fixture.closeAllConnections();
    fixture.close();
    await rm(root, {recursive: true, force: true});
  });
  await once(fixture, 'listening');
  await Promise.all([workspace, staging, kit, home].map(dir => mkdir(dir)));
  await writeFile(join(kit, 'agent-kit.json'), JSON.stringify({revision: 'synthetic', files: []}));
  const pcm = Buffer.alloc(96000);
  pcm.fill(33, 48000, 72000);
  await writeFile(join(workspace, 'mix.wav'), Buffer.concat([waveHeader(24000, pcm.length), pcm]));
  const options = {
    binary: await realpath(runtime), home, workspace, kit: {root: kit, revision: 'synthetic'},
    persistent: true, navigation: true, personal: true, audioInput: true, checkAccess: () => true,
    chatgpt: {model: 'gpt-6.3-astra'}, modelEndpoint: 'http://127.0.0.1:' + fixture.address().port,
  };
  agent = await connectAppServer(options);
  const conversationId = randomUUID();
  const author = withStudioTools({evidence() {}, close() {}}, {}, {}, workspace, null, {audioStaging: staging});
  const response = agent.turn({conversationId, text: 'Hörprobe', context: {}, author, progress() {}});
  if (rejectAudio) {
    await assert.rejects(response, /Agentenauftrag/);
    assert.equal(author.toolCalls.filter(item => item.name === 'listen_to_audio').length, 1);
  } else assert.equal((await response).text, 'Sample received');
  assert.equal(requests.length, 2);
  // The attachment guide can mention the tool. Its callable schema is deferred.
  assert.doesNotMatch(JSON.stringify(requests[0].input.filter(item => item.type === 'additional_tools')), /listen_to_audio\(args:/);
  const output = requests[1].input.find(item => item.type === 'function_call_output' && item.call_id === 'sample');
  assert.equal(output.output[0].type, 'input_audio');
  const encoded = JSON.stringify(output).match(/data:audio\/wav;base64,([A-Za-z0-9+/=]+)/)?.[1];
  assert.ok(encoded);
  const clip = Buffer.from(encoded, 'base64');
  assert.equal(clip.length, 24044);
  assert.ok(clip.subarray(44).equals(pcm.subarray(48000, 72000)));
  assert.deepEqual(await readdir(staging), []);
  assert.doesNotMatch(JSON.stringify(author.toolCalls), /base64|mix.wav/);
  if (rejectAudio) return;
  const resumeThread = agent.persistentThreadId;
  await agent.close();
  agent = await connectAppServer({...options, resumeThread});
  await agent.turn({conversationId, text: 'Nur Text', context: {}, author, progress() {}});
  assert.match(JSON.stringify(requests.at(-1).input), /audio\/wav;base64/);
});

test('native thread receives linked cues and sampled MP4 images with sound', {
  skip: !nativeMac || !mediaRuntime, timeout:30000,
}, async t => {
  const {execFileSync} = await import('node:child_process');
  const {withStudioTools} = await import('./studio.mjs');
  const root = await realpath(await mkdtemp(join(tmpdir(), 'lesson-listen-')));
  const [workspace, staging, kit, home] = ['scratch', 'staging', 'kit', 'home'].map(name => join(root, name));
  const requests = [];
  let agent;
  const fixture = createServer(async (req, res) => {
    requests.push(await readJson(req, 2 * 1024 * 1024));
    const calls = [
      ['read_transcript', {url:'https://youtu.be/AbC123_xYz0'}],
      ['view_video', {path:'clip.mp4', durationSeconds:1, fps:2, modalities:['image','audio']}],
    ];
    const next = calls[requests.length - 1];
    modelReply(res, next
      ? {type:'function_call', call_id:next[0], namespace:'media', name:next[0], arguments:JSON.stringify(next[1])}
      : {id:'answer', type:'message', role:'assistant', content:[{type:'output_text',text:'Received'}]});
  }).listen(0, '127.0.0.1');
  t.after(async () => {
    await agent?.close();
    fixture.closeAllConnections();
    fixture.close();
    await rm(root, {recursive: true, force: true});
  });
  await once(fixture, 'listening');
  await Promise.all([workspace, staging, kit, home].map(dir => mkdir(dir)));
  await writeFile(join(kit, 'agent-kit.json'), JSON.stringify({revision: 'synthetic', files: []}));
  const blue = fileURLToPath(new URL('../../scripts/fixtures/agent-media/blue.mp4', import.meta.url));
  execFileSync(join(mediaRuntime, 'ffmpeg'), ['-v','error','-i',blue,'-f','s16le','-ar','24000','-ac','1','-i','pipe:0',
    '-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-t','2',join(workspace,'clip.mp4')], {input:Buffer.alloc(96000,16)});
  const options = {
    binary: await realpath(runtime), home, workspace, kit: {root: kit, revision: 'synthetic'},
    persistent: true, navigation: true, personal: true, imageInput: true, audioInput: true, checkAccess: () => true,
    chatgpt: {model: 'gpt-6.3-astra'}, modelEndpoint: 'http://127.0.0.1:' + fixture.address().port,
  };
  agent = await connectAppServer(options);
  const conversationId = randomUUID();
  const attached = [attachment({name:'YouTube-AbC123_xYz0.txt',
    data:Buffer.from('YouTube: https://www.youtube.com/watch?v=AbC123_xYz0\n0:00\nSynthetische Szene').toString('base64')})];
  const author = withStudioTools({evidence() {}, close() {}}, {}, {}, workspace, null,
    {attached, videoStaging:staging, audioStaging:staging});
  await agent.turn({conversationId, text:'Video', context:{}, author, progress() {}});
  const result = (index, id) => requests[index].input.find(item => item.type === 'function_call_output' && item.call_id === id).output;
  assert.match(JSON.stringify(result(1,'read_transcript')), /Synthetische Szene/);
  const items = result(2,'view_video');
  assert.deepEqual(items.map(item => item.type), ['input_text','input_image','input_image','input_audio']);
  assert.deepEqual(JSON.parse(items[0].text).frameSeekSeconds,[0,0.5]);
  assert.deepEqual(await readdir(staging), []);
  assert.doesNotMatch(JSON.stringify(author.toolCalls), /base64|clip.mp4|AbC123/);
});
