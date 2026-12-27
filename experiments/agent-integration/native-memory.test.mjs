import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp, mkdir, writeFile, realpath, readdir, rm, symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {openNativeMemory, retainMemoryProfile} from './native-memory.mjs';
import {connectAppServer, openCodexAccount, defaultModel} from './app-server.mjs';
import {vendor} from './host-layout.mjs';

async function temporary(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'memory-check-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  return root;
}

test('opt-in survives scratch cleanup, purge routes only its threads even while paused', async t => {
  const profile = await temporary(t);
  const calls = [];
  const rpc = {profile, request: async (method, params) => calls.push([method, params?.threadId])};
  const first = await openNativeMemory(rpc, 'alice');
  assert.equal(first.enabled, false);
  assert.equal(await retainMemoryProfile(profile), false);
  const [a, b, x, y, z] = Array.from({length: 5}, () => randomUUID());
  await first.setEnabled(true);
  await Promise.all([first.track(a, x), first.track(b, y), first.track(a, z)]);
  await writeFile(join(profile, 'config.toml'), 'untrusted');
  await mkdir(join(profile, 'sessions'));
  await mkdir(join(profile, 'memories_v2'));
  assert.equal(await retainMemoryProfile(profile), true);
  assert.deepEqual((await readdir(profile)).sort(), ['memories_v2', 'sessions', 'tafelraum-memory.json']);
  await assert.rejects(openNativeMemory(rpc, 'bob'));
  const restored = await openNativeMemory(rpc, 'alice');
  assert.equal(restored.enabled, true);
  assert.equal(restored.epoch, first.epoch);
  await restored.setEnabled(false);
  assert.notEqual(restored.epoch, first.epoch);
  await restored.purge([a]);
  await restored.purge([a]);
  assert.deepEqual(calls, [['thread/delete', x], ['thread/delete', z]]);
  await restored.reset();
  assert.deepEqual(calls.slice(2), [['thread/delete', y], ['memory/reset', undefined]]);
  assert.equal(restored.enabled, false);
});

test('overview reads only preference bullets and refuses links', async t => {
  const profile = await temporary(t);
  const memory = await openNativeMemory({profile}, 'alice');
  const dir = join(profile, 'memories_v2');
  await mkdir(dir);
  const file = join(dir, 'memory_summary.md');
  await writeFile(file, 'v1\n## User Profile\nHidden\n## User preferences\n- Short starts\n  with a question\n- Lines\n## General Tips\n- Hidden');
  assert.deepEqual((await memory.overview()).preferences, ['Short starts with a question', 'Lines']);
  await rm(file);
  await symlink('../other', file);
  await writeFile(join(profile, 'other'), 'private');
  await assert.rejects(memory.overview());
});

test('embedded server gates native memory and retains only opted-in rollouts', {
  skip: process.platform !== 'darwin' || process.arch !== 'arm64', timeout: 30000,
}, async t => {
  const root = await temporary(t);
  const binary = await realpath(vendor('node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex'));
  const peer = createServer(async (req, res) => {
    for await (const _ of req) { /* synthetic request */ }
    const id = randomUUID();
    const item = {type: 'message', id, role: 'assistant', content: [{type: 'output_text', text: 'Confirmed'}]};
    res.writeHead(200, {'Content-Type': 'text/event-stream'});
    for (const event of [{type: 'response.created', response: {id}}, {type: 'response.output_item.done', item},
      {type: 'response.completed', response: {id, usage: {input_tokens: 100, output_tokens: 5, total_tokens: 105}}}]) {
      res.write('data: ' + JSON.stringify(event) + '\n\n');
    }
    res.end();
  }).listen(0, '127.0.0.1');
  await once(peer, 'listening');
  t.after(() => { peer.closeAllConnections(); peer.close(); });
  const rpc = await openCodexAccount({binary, workspace: root, modelEndpoint: 'http://127.0.0.1:' + peer.address().port});
  t.after(() => rpc.close());
  const memory = await openNativeMemory(rpc, 'fixture');
  const kit = {root: await mkdtemp(join(root, 'kit-')), revision: 'synthetic'};
  await writeFile(join(kit.root, 'agent-kit.json'), JSON.stringify({revision: kit.revision, files: []}));
  // A read probe, never evidence of model-generated preferences.
  await mkdir(join(rpc.profile, 'memories_v2'));
  const summary = 'v1\n## User preferences\n- SYNTHETIC_PROBE';
  await writeFile(join(rpc.profile, 'memories_v2', 'memory_summary.md'), summary);
  const {DatabaseSync} = await import('node:sqlite');
  const ids = [];
  for (const learn of [false, true, true]) {
    const home = await mkdtemp(join(root, 'generation-'));
    const workspace = await mkdtemp(join(root, 'scratch-'));
    await memory.setEnabled(learn);
    const agent = await connectAppServer({binary, kit, home, workspace, persistent: true, learn, navigation: true, personal: true,
      chatgpt: {rpc, model: defaultModel, async verifyAccount() {}}});
    const threadId = agent.persistentThreadId;
    const conversationId = randomUUID();
    if (learn) await memory.track(conversationId, threadId);
    assert.equal((await rpc.request('thread/memory/read', {threadId})).summary, learn ? summary : null);
    await agent.turn({conversationId, text: 'Synthetic lines', context: {active: {id: 'synthetic'}},
      author: {toolCalls: [], evidence() {}, close() {}}});
    await agent.save();
    const state = new DatabaseSync(join(rpc.profile, 'state_5.sqlite'), {readOnly: true});
    try {
      assert.equal(state.prepare('SELECT memory_mode FROM threads WHERE id = ?').get(threadId).memory_mode,
        learn ? 'enabled' : 'disabled');
    } finally { state.close(); }
    await agent.close();
    ids.push({conversationId, threadId});
  }
  const read = index => rpc.request('thread/read', {threadId: ids[index].threadId});
  await assert.rejects(read(0));
  await read(1);
  const stale = await openNativeMemory(rpc, 'fixture');
  await memory.purge([ids[1].conversationId]);
  await stale.purge([ids[1].conversationId]);
  await assert.rejects(read(1));
  await read(2);
  await memory.reset();
  await assert.rejects(read(2));
  assert.deepEqual((await memory.overview()).preferences, []);
});

test('personal chat exposes settings only to the current connection and requires a separate reset', {
  skip: process.platform !== 'darwin', timeout: 15000,
}, async t => {
  const {createLessonChatHost, lessonChatPrefix} = await import('./chat-host.mjs');
  const {EventEmitter} = await import('node:events');
  const {createPoll} = await import('./test-support/poll.mjs');
  const root = await temporary(t);
  const archive = await mkdtemp(join(root, 'archive-'));
  const workspace = await mkdtemp(join(root, 'work-'));
  const events = new EventEmitter();
  let connected = false;
  let resets = 0;
  const server = createServer((req, res) => host.handle(req, res, new URL(req.url, origin))).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const host = await createLessonChatHost({previewOrigin: origin, archive, workspace, lessons: {kit: {}},
    live: true, personal: true, navigation: true, authoring: true, persistentAccountDir: join(root, 'account'),
    openAccount: async ({profileDir}) => ({profile: profileDir, events, async close() {},
      async request(method) {
        if (method === 'account/read') return connected ? {account: {type: 'chatgpt'}, userId: 'fixture',
          workspaceRouting: {chatgptAccountId: 'fixture'}} : {account: null};
        if (method === 'account/login/start') return {type: 'chatgpt', authUrl: 'https://auth.openai.com/synthetic', loginId: 'test'};
        if (method === 'model/list') return {data: [{model: defaultModel, inputModalities: ['text'], supportedReasoningEfforts: []}]};
        if (method === 'memory/reset') { resets++; return {}; }
        throw Error(method);
      }}),
  });
  t.after(() => host.close());
  const post = (action, data, id) => fetch(origin + lessonChatPrefix + action, {method: 'POST',
    headers: {Origin: origin, 'Content-Type': 'application/json', 'X-Tafelraum-Chat-Connection': id ?? ''},
    body: JSON.stringify(data)});
  assert.equal((await post('login', {})).status, 200);
  connected = true;
  events.emit('rpc:account/login/completed', {loginId: 'test', success: true});
  const state = () => fetch(origin + lessonChatPrefix + 'state', {headers: {'X-Tafelraum-Agent': '1'}}).then(r => r.json());
  await createPoll({attempts: 50, intervalMs: 20})('connected', async () => (await state()).connectionId);
  const {connectionId, status} = await state();
  assert.equal(status.memoryEnabled, false);
  assert.equal((await post('memory', {op: 'enable'}, 'stale')).status, 409);
  assert.equal((await post('memory', {op: 'enable'}, connectionId)).status, 200);
  assert.equal((await state()).status.memoryEnabled, true);
  assert.equal((await post('memory', {op: 'reset'}, connectionId)).status, 400);
  assert.equal(resets, 0);
  assert.equal((await post('memory', {op: 'reset', confirmed: true}, connectionId)).status, 200);
  assert.equal(resets, 1);
  assert.equal((await state()).status.memoryEnabled, false);
});
