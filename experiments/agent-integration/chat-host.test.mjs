import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp, mkdir, readdir, readFile, realpath, rm, stat, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createLessonChatHost, lessonChatPrefix as prefix} from './chat-host.mjs';
import {kitRoot, vendor} from './host-layout.mjs';
import {attachment, openLessonFiles} from './lesson-files.mjs';
import {readJson} from './model-fixture.mjs';

const nativeMac = process.platform === 'darwin' && process.arch === 'arm64';
const runtime = vendor('node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex');
const archiveClass = {id: 'group', label: 'Synthetische Klasse'};
const subject = {id: 'subject', classId: archiveClass.id, label: 'Synthetisches Fach'};
const series = {id: 'series', subjectId: subject.id, label: 'Synthetische Reihe'};
const a = {id: 'lesson-a', title: 'Synthetische Stunde A', classId: archiveClass.id, subjectId: subject.id, seriesId: series.id};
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
  const requests = [];
  let active = a;
  let holdTool;
  let toolStarted;
  let heldResponse;
  let chat;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, origin);
    const json = data => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(data)); };
    if (url.pathname === '/api/archive/status') return json({available: true, archiveRoot: archive});
    if (url.pathname === '/api/archive') return json({
      classes: [archiveClass],
      catalog: {subjects: [subject], series: [series, {...series, id: b.seriesId}], lessons: [a, b], trash},
    });
    if (url.pathname !== '/model/responses') return chat.handle(req, res, url);
    const body = await readJson(req, 2 * 1024 * 1024);
    const user = body.input.findLast(item => item.role === 'user' && JSON.stringify(item).includes('Auftrag:'));
    const prompt = user.content.find(item => item.text?.includes('Auftrag:')).text.split('\nAuftrag: ').at(-1);
    const toolResult = body.input.slice(body.input.lastIndexOf(user) + 1).some(item => item.type === 'function_call_output');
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
      item = {type: 'function_call', call_id: id, name: 'read_material', arguments: JSON.stringify({lesson: b.id, path: 'example.html'})};
    } else if (!toolResult && prompt.startsWith('search old chat')) {
      item = {type: 'function_call', call_id: id, name: 'search_lesson_chats',
        arguments: JSON.stringify({scope: 'lesson', query: 'Alter vertraulicher Verlauf'})};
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
      async readMaterial(lesson, path) {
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
    await chat.close();
    assert.deepEqual(await readdir(workspace), []);
  } finally {
    await chat?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, {recursive: true, force: true});
  }
});
