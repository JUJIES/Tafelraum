import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {chmod, link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {connectAppServer, openCodexAccount} from './app-server.mjs';
import {createLiveTurn} from './live-turn.mjs';
import {vendor} from './host-layout.mjs';
import {readJson} from './read-json.mjs';
import {restoreRollout, saveRollout} from './native-history.mjs';

const rollout = (id, cwd = '/old/scratch') =>
  JSON.stringify({type: 'session_meta', payload: {id, cwd}}) + '\n' + JSON.stringify({type: 'event_msg'}) + '\n';

async function fixture(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'native-history-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const home = join(root, 'generation');
  const profile = join(root, 'profile');
  const id = randomUUID();
  const name = 'rollout-2026-12-13T21-18-51-' + id + '.jsonl';
  const path = join(profile, 'sessions', '2026', '12', '13', name);
  await mkdir(home, {mode: 0o700});
  await mkdir(profile, {mode: 0o700});
  await mkdir(dirname(path), {recursive: true});
  await writeFile(path, rollout(id));
  return {root, home, profile, thread: {id, path}, name};
}

test('copy one confirmed rollout across isolated profiles without credentials or other threads', async t => {
  const {root, home, profile, thread, name} = await fixture(t);
  await writeFile(join(profile, 'auth.json'), 'synthetic secret');
  const other = randomUUID();
  await writeFile(thread.path.replace(thread.id, other), rollout(other));
  await saveRollout(home, profile, thread);
  assert.deepEqual(await readdir(home), [name]);
  assert.equal((await lstat(join(home, name))).mode & 0o777, 0o600);
  const reopened = join(root, 'another-profile');
  await mkdir(reopened, {mode: 0o700});
  const restored = await restoreRollout(home, reopened, thread.id);
  assert.equal(restored, thread.path.replace(profile, reopened));
  assert.equal(await readFile(restored, 'utf8'), rollout(thread.id));
  const next = rollout(thread.id, '/new/scratch');
  await writeFile(restored, next);
  await saveRollout(home, reopened, {id: thread.id, path: restored});
  assert.equal(await restoreRollout(home, profile, thread.id), thread.path);
  assert.equal(await readFile(thread.path, 'utf8'), next);
  assert.equal(await readFile(join(profile, 'auth.json'), 'utf8'), 'synthetic secret');
  assert.equal(await readFile(thread.path.replace(thread.id, other), 'utf8'), rollout(other));
});

test('reject wrong thread, noncanonical path and incomplete output without losing the previous snapshot', async t => {
  const {home, profile, thread, name} = await fixture(t);
  await saveRollout(home, profile, thread);
  await assert.rejects(restoreRollout(home, profile, randomUUID()));
  for (const path of [null, join(profile, 'auth.json'), join(profile, name),
    thread.path.replace('sessions', 'other/../sessions'), thread.path.replace('/12/', '/10/')]) {
    await assert.rejects(saveRollout(home, profile, {...thread, path}));
  }
  await writeFile(thread.path, 'invalid synthetic-private-content\n');
  await assert.rejects(saveRollout(home, profile, thread), {message: 'Ungültiger nativer Gesprächsverlauf.'});
  for (const text of [rollout(randomUUID()), rollout(thread.id).trim(), '', '{"secret":"protected"}\n']) {
    await writeFile(thread.path, text);
    await assert.rejects(saveRollout(home, profile, thread));
    assert.deepEqual(await readdir(home), [name]);
    assert.equal(await readFile(join(home, name), 'utf8'), rollout(thread.id));
  }
});

test('refuse unsafe files at either end of the transfer and reject redirected session directories', async t => {
  const {root, home, profile, thread, name} = await fixture(t);
  await saveRollout(home, profile, thread);
  const foreign = join(root, 'foreign.jsonl');
  await writeFile(foreign, rollout(thread.id));
  for (const path of [thread.path, join(home, name)]) {
    for (const make of [symlink, link]) {
      await rm(path);
      await make(foreign, path);
      await assert.rejects(saveRollout(home, profile, thread));
      await assert.rejects(restoreRollout(home, profile, thread.id));
      await rm(path);
      await writeFile(path, rollout(thread.id));
    }
    await chmod(path, 0o622);
    await assert.rejects(saveRollout(home, profile, thread));
    await assert.rejects(restoreRollout(home, profile, thread.id));
    await chmod(path, 0o600);
  }
  await rm(dirname(thread.path), {recursive: true});
  await symlink(root, dirname(thread.path));
  await assert.rejects(restoreRollout(home, profile, thread.id));
  await assert.rejects(saveRollout(home, profile, thread));
  assert.equal(await readFile(foreign, 'utf8'), rollout(thread.id));
  assert.ok(!(await readdir(root)).includes(basename(thread.path)));
});

test('the bundled server isolates conversations and resumes the last saved turn after a profile restart', {
  skip: process.platform !== 'darwin' || process.arch !== 'arm64', timeout: 45_000,
}, async t => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'native-switch-'));
  const binary = await realpath(vendor('node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex'));
  const inputs = [];
  let pending;
  const peer = createServer(async (req, res) => {
    inputs.push(JSON.stringify((await readJson(req, 2 * 1024 * 1024)).input));
    if (pending) {
      res.writeHead(200, {'Content-Type': 'text/event-stream'}).flushHeaders();
      pending.stopByUser();
      pending = undefined;
      return;
    }
    const id = randomUUID();
    const item = {type: 'message', role: 'assistant', id, content: [{type: 'output_text', text: 'Confirmed'}]};
    const usage = {input_tokens: 1000, input_tokens_details: {cached_tokens: 400}, output_tokens: 100, total_tokens: 1100};
    res.writeHead(200, {'Content-Type': 'text/event-stream'});
    for (const event of [{type: 'response.created', response: {id}}, {type: 'response.output_item.done', item},
      {type: 'response.completed', response: {id, usage}}]) {
      res.write('data: ' + JSON.stringify(event) + '\n\n');
    }
    res.end();
  }).listen(0, '127.0.0.1');
  let rpc;
  t.after(async () => {
    await rpc?.close();
    peer.closeAllConnections();
    peer.close();
    await rm(root, {recursive: true, force: true});
  });
  await once(peer, 'listening');
  const login = () => openCodexAccount({binary, workspace: root, modelEndpoint: 'http://127.0.0.1:' + peer.address().port});
  const kit = {root: await mkdtemp(join(root, 'kit-'))};
  const home = await mkdtemp(join(root, 'generation-'));
  const other = await mkdtemp(join(root, 'another-'));
  const counts = [];
  async function run(home, text, resumeThread, save = true) {
    const workspace = await mkdtemp(join(root, 'scratch-'));
    const agent = await connectAppServer({binary, kit, home, workspace, persistent: true, resumeThread,
      chatgpt: {rpc, model: 'gpt-6.3-astra', async verifyAccount() {}}});
    const {thread} = await rpc.request('thread/read', {threadId: agent.persistentThreadId});
    assert.equal(thread.cwd, workspace);
    const result = await agent.turn({conversationId: basename(home), text, context: {},
      author: {evidence() {}, close() {}}, log: {usage(value) { counts.push(value?.inputTokens); }}});
    assert.equal(result.text, 'Confirmed');
    if (save) await agent.save();
    await agent.close();
    assert.equal(rpc.stopped, false);
    assert.deepEqual((await rpc.request('thread/loaded/list', {})).data, []);
    return agent.persistentThreadId;
  }
  rpc = await login();
  const id = await run(home, 'SYNTHETIC_FIRST');
  await run(other, 'SYNTHETIC_OTHER');
  assert.doesNotMatch(inputs.at(-1), /SYNTHETIC_FIRST/);
  assert.equal(await run(home, 'SYNTHETIC_UNSAVED', id, false), id);
  assert.match(inputs.at(-1), /SYNTHETIC_FIRST/);
  assert.doesNotMatch(inputs.at(-1), /SYNTHETIC_OTHER/);
  assert.equal(await run(home, 'SYNTHETIC_NEXT', id), id);
  assert.doesNotMatch(inputs.at(-1), /SYNTHETIC_UNSAVED|SYNTHETIC_OTHER/);
  const old = rpc.profile;
  await rpc.close();
  await assert.rejects(lstat(old), {code: 'ENOENT'});
  rpc = await login();
  assert.equal(await run(home, 'SYNTHETIC_RESTART', id), id);
  assert.match(inputs.at(-1), /SYNTHETIC_FIRST/);
  assert.match(inputs.at(-1), /SYNTHETIC_NEXT/);
  assert.doesNotMatch(inputs.at(-1), /SYNTHETIC_UNSAVED|SYNTHETIC_OTHER/);
  assert.deepEqual(counts, [1000, 1000, 1000, 1000, 1000]);

  // A user stop must survive both an immediate follow-up and a new process.
  const agentBeforeStop = await connectAppServer({binary, kit, home, workspace: await mkdtemp(join(root, 'stop-')),
    persistent: true, resumeThread: id, chatgpt: {rpc, model: 'gpt-6.3-astra', async verifyAccount() {}}});
  for (const text of ['SYNTHETIC_CHANGE_MAP', 'SYNTHETIC_CONTINUE']) {
    pending = createLiveTurn(basename(home), text, []);
    const result = await agentBeforeStop.turn({conversationId: basename(home), text, context: {}, liveTurn: pending,
      author: {evidence() {}, close() {}}});
    assert.equal(result.interrupted, true);
    assert.equal(result.nativeInterrupted, true);
    await agentBeforeStop.save();
    assert.equal(inputs.at(-1).split('SYNTHETIC_CHANGE_MAP').length, 2);
  }
  await agentBeforeStop.close();
  await rpc.close();
  rpc = await login();
  assert.equal(await run(home, 'SYNTHETIC_QUESTION', id), id);
  assert.match(inputs.at(-1), /SYNTHETIC_CHANGE_MAP.*SYNTHETIC_CONTINUE.*SYNTHETIC_QUESTION/);

  // A 0.1.148 thread used the fixture name even for the lesson sandbox.
  // Produce a genuine old rollout and resume it with today's permissions.
  const cwd = await mkdtemp(join(root, 'old-workspace-'));
  const legacy = await mkdtemp(join(root, 'legacy-'));
  const model = 'gpt-6.3-astra';
  const opened = await rpc.request('thread/start', {
    cwd, model, modelProvider: rpc.provider, approvalPolicy: 'never', permissions: 'tafelraum_fixture',
    config: {permissions: {tafelraum_fixture: {
      filesystem: {':minimal': 'read', ':slash_tmp': 'none', [cwd]: 'write'}, network: {enabled: false},
    }}},
  });
  assert.equal(opened.activePermissionProfile.id, 'tafelraum_fixture');
  const threadId = opened.thread.id;
  const completed = once(rpc.events, 'rpc:turn/completed');
  await rpc.request('turn/start', {threadId, input: [{type: 'text', text: 'SYNTHETIC_LEGACY'}]});
  assert.equal((await completed)[0].turn.status, 'completed');
  await saveRollout(legacy, rpc.profile, opened.thread);
  await rpc.close();
  rpc = await login();
  const agent = await connectAppServer({binary, kit, home: legacy, persistent: true, resumeThread: threadId,
    workspace: await mkdtemp(join(root, 'new-workspace-')), checkAccess: () => true,
    chatgpt: {rpc, model, async verifyAccount() {}}});
  const usage = [];
  const send = text => agent.turn({conversationId: 'legacy', text, context: {},
    author: {evidence() {}, close() {}}, log: {usage(value) { usage.push([value?.inputTokens, value?.cachedInputTokens]); }}});
  const first = await send('SYNTHETIC_BEFORE_SAMPLE');
  assert.match(inputs.at(-1), /SYNTHETIC_LEGACY/);
  assert.equal(await agent.suggest(first.turnId, AbortSignal.timeout(5000)), 'Confirmed');
  await send('SYNTHETIC_AFTER_SAMPLE');
  assert.doesNotMatch(inputs.at(-1), /wahrscheinlichste nächste Nachricht/);
  assert.deepEqual(usage, [[1000, 400], [1000, 400]]);
  await agent.close();
});
