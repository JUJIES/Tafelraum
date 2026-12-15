import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp, mkdir, readFile, readdir, realpath, rm, symlink, writeFile, lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {setImmediate as flush} from 'node:timers/promises';
import {createCodexSession} from './codex-session.mjs';

const login = {type: 'chatgpt', authUrl: 'https://auth.openai.com/oauth/authorize?state=synthetic', loginId: 'attempt'};
const account = {account: {type: 'chatgpt', email: 'teacher@example.test'}, userId: 'user-synthetic',
  workspaceRouting: {chatgptAccountId: 'workspace-synthetic'}};
const model = {model: 'gpt-test', displayName: 'Test', inputModalities: ['text'],
  supportedReasoningEfforts: [{reasoningEffort: 'high'}, {reasoningEffort: 'medium'}], defaultReasoningEffort: 'high'};

function fixture(overrides = {}, options = {}) {
  const events = new EventEmitter();
  const calls = [];
  const grants = [];
  const rpc = {
    events, stopped: false,
    async request(method, params) {
      calls.push(method);
      if (method === 'account/read' && calls.length === 1 && !options.initial) return {account: null};
      if (overrides[method]) return overrides[method](params);
      switch (method) {
        case 'account/login/start': return login;
        case 'account/read': return account;
        case 'account/login/cancel': return {status: 'canceled'};
        case 'account/logout': return {};
        case 'model/list': return params.cursor
          ? {data: [{...model, model: 'gpt-audio', inputModalities: ['text', 'image', 'audio']}]}
          : {data: [model, {...model, model: 'hidden', hidden: true}, {...model, model: 'other', inputModalities: ['image']}],
            nextCursor: 'page-two'};
        default: throw Error('Unexpected request');
      }
    },
    async close() {
      rpc.stopped = true;
      calls.push('close');
      events.emit('closed');
    },
  };
  const session = createCodexSession({openAccount: async () => rpc, preferredModel: 'gpt-audio',
    connect: grant => grants.push(grant), onExpired: () => calls.push('expired'), ...options});
  async function complete(update = {}) {
    events.emit('rpc:account/login/completed', {loginId: login.loginId, success: true, ...update});
    await flush();
  }
  return {session, calls, rpc, grants, complete};
}

test('managed login binds the current account and pages through native capabilities without a probe turn', async () => {
  const {session, complete, grants, calls, rpc} = fixture();
  assert.equal(await session.begin(), login.authUrl);
  await complete({loginId: 'stale'});
  assert.equal(session.status().phase, 'authorizing');
  assert.equal(grants.length, 0);
  await complete();
  await complete();
  assert.equal(grants.length, 1);
  assert.equal(grants[0].rpc, rpc);
  assert.match(grants[0].recipient, /^[0-9a-f]{64}$/);
  await grants[0].verifyAccount();
  const state = session.status();
  assert.equal(state.phase, 'connected');
  assert.equal(state.email, account.account.email);
  assert.ok(!('accounts' in state) && !('activeAccountId' in state));
  assert.equal(state.model, 'gpt-audio');
  assert.deepEqual(state.models.map(m => m.slug), ['gpt-test', 'gpt-audio']);
  assert.equal(state.models[1].defaultEffort, 'medium');
  assert.equal(state.models[1].imageInput, true);
  assert.equal(state.models[1].audioInput, true);
  assert.doesNotMatch(JSON.stringify(state), /synthetic|recipient|rpc/);
  const cleanup = Promise.withResolvers();
  const done = session.disconnect(() => { calls.push('local'); return cleanup.promise; });
  assert.equal(calls.at(-1), 'local');
  assert.equal(session.status().phase, 'disconnecting');
  await assert.rejects(session.begin());
  await assert.rejects(grants[0].verifyAccount());
  cleanup.resolve();
  await done;
  assert.deepEqual(calls.slice(-2), ['account/logout', 'close']);
  assert.equal(session.status().phase, 'disconnected');
  assert.equal(session.status().email, undefined);
});

test('different workspace with identical email and user cannot reuse a native grant', async () => {
  const other = fixture({'account/read': () => ({...account, workspaceRouting: {chatgptAccountId: 'different'}})});
  const first = fixture();
  for (const f of [first, other]) { await f.session.begin(); await f.complete(); }
  assert.notEqual(first.grants[0].recipient, other.grants[0].recipient);
  await assert.rejects(first.grants[0].verifyAccount(other.rpc));
  await flush();
  assert.equal(first.session.status().phase, 'error');
  assert.equal(first.calls.filter(c => c === 'expired').length, 1);
  await other.session.close();
});

test('no account activation on failed, incomplete or untrusted native login or invalid model catalogue', async () => {
  for (const overrides of [
    {'account/login/start': () => ({...login, authUrl: 'https://auth.openai.com.example.test/'})},
    {'account/read': () => ({...account, workspaceRouting: null})},
    {'account/read': () => ({...account, userId: ''})},
    {'account/read': () => ({...account, account: {type: 'apiKey'}})},
    {'model/list': () => ({data: [model], nextCursor: 'loop'})},
    {'model/list': () => { throw Error('private-error'); }},
  ]) {
    const f = fixture(overrides);
    if (overrides['account/login/start']) await assert.rejects(f.session.begin());
    else { await f.session.begin(); await f.complete(); }
    assert.equal(f.grants.length, 0);
    assert.equal(f.session.status().phase, 'error');
    assert.doesNotMatch(JSON.stringify(f.session.status()), /private-error/);
    assert.equal(f.rpc.stopped, true);
  }
});

test('cancel and shutdown fence pending browser logins and late verification results', async () => {
  const f = fixture();
  await f.session.begin();
  await f.session.close();
  assert.deepEqual(f.calls, ['account/read', 'account/login/start', 'account/login/cancel', 'account/logout', 'close']);
  await f.complete();
  assert.equal(f.grants.length, 0);

  const read = Promise.withResolvers();
  const g = fixture({'account/read': () => read.promise});
  await g.session.begin();
  await g.complete();
  assert.equal(g.session.status().phase, 'verifying');
  await g.session.close();
  read.resolve(account);
  await flush();
  assert.equal(g.grants.length, 0);
  assert.equal(g.session.status().phase, 'disconnected');
});

test('losing Codex or its managed account invalidates access immediately and reports uncertain sign-out', async () => {
  for (const event of ['closed', 'rpc:account/updated']) {
    const f = fixture({'account/logout': () => { throw Error('private-error'); }});
    await f.session.begin();
    await f.complete();
    f.rpc.events.emit(event, {authMode: null});
    assert.equal(f.calls.at(-1), 'expired');
    await assert.rejects(f.grants[0].verifyAccount());
    await flush();
    assert.match(f.session.status().detail, /Lokal getrennt/);
    assert.equal(f.rpc.stopped, true);
  }
});

test('refuse a pre-existing account without signing it out or opening a browser', async () => {
  const f = fixture({}, {initial: true});
  await assert.rejects(f.session.begin(), /nicht bestätigt/);
  assert.deepEqual(f.calls, ['account/read', 'close']);
  assert.equal(f.grants.length, 0);
});

test('closing a pending restart cannot create a new login process during shutdown', async () => {
  const f = fixture();
  await f.session.begin();
  const restart = f.session.begin();
  await f.session.close();
  await assert.rejects(restart, /beendet/);
  assert.equal(f.calls.filter(call => call === 'account/login/start').length, 1);
  assert.equal(f.session.status().phase, 'disconnected');
});

const mac = {skip: process.platform !== 'darwin'};
async function isolated(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'tafelraum-session-'));
  t.after(() => rm(root, {force: true, recursive: true}));
  const directory = join(root, 'account');
  const opened = [];
  let unavailable = false;
  function host(initial = true, overrides = {}) {
    const f = fixture(overrides, {initial, persistentAccountDir: directory, openAccount: async ({profileDir}) => {
      if (unavailable) throw Error('SYNTHETIC_OFFLINE');
      opened.push(profileDir);
      assert.deepEqual(await readdir(profileDir), []);
      await writeFile(join(profileDir, 'mock-rollout.jsonl'), 'SYNTHETIC_HISTORY');
      return f.rpc;
    }});
    t.after(() => f.session.close());
    return f;
  }
  async function phase(f, expected) {
    for (let n = 0; n < 200 && f.session.status().phase !== expected; n++) await delay(5);
    assert.equal(f.session.status().phase, expected);
  }
  async function loginOnce() {
    const f = host(false);
    await f.session.restore();
    assert.equal(f.session.status().phase, 'disconnected');
    assert.equal(await f.session.begin(), login.authUrl);
    await f.complete();
    await phase(f, 'connected');
    return f;
  }
  return {root, directory, opened, host, phase, loginOnce, offline: value => { unavailable = value; }};
}

test('personal close preserves only the verified recipient, restart reuses the same Keychain scope and logout forgets it', mac, async t => {
  const {loginOnce, host, opened, directory} = await isolated(t);
  const a = await loginOnce();
  const concurrent = host();
  await concurrent.session.restore();
  assert.equal(concurrent.session.status().phase, 'error');
  assert.equal(concurrent.calls.length, 0);
  await concurrent.session.close();
  await a.session.close();
  assert.ok(!a.calls.includes('account/logout'));
  assert.deepEqual(await readdir(directory), ['connection.json']);
  const receipt = await readFile(join(directory, 'connection.json'), 'utf8');
  assert.doesNotMatch(receipt, /teacher|synthetic|SYNTHETIC|token/i);
  const b = host();
  await b.session.restore();
  assert.equal(b.session.status().phase, 'connected');
  assert.equal(b.grants[0].recipient, a.grants[0].recipient);
  assert.equal(opened[1], opened[0]);
  assert.ok(!b.calls.includes('account/login/start'));
  await b.session.disconnect();
  assert.ok(b.calls.includes('account/logout'));
  assert.deepEqual(await readdir(directory), []);
  await b.session.close();
  const c = host();
  await c.session.restore();
  assert.equal(c.session.status().phase, 'disconnected');
  assert.equal(c.calls.length, 0);
});

test('temporary disconnection can retry without a new login and explicit disconnect fails closed online or offline', mac, async t => {
  const {loginOnce, host, opened, directory, offline, phase} = await isolated(t);
  const a = await loginOnce();
  await a.rpc.close();
  await phase(a, 'error');
  assert.equal(a.session.status().canDisconnect, true);
  await a.session.close();
  const b = host();
  offline(true);
  await b.session.restore();
  assert.equal(b.session.status().canDisconnect, true);
  assert.doesNotMatch(JSON.stringify(b.session.status()), /SYNTHETIC/);
  offline(false);
  assert.equal(await b.session.begin(), undefined);
  assert.equal(b.session.status().phase, 'connected');
  assert.equal(opened[0], opened.at(-1));
  assert.ok(!b.calls.includes('account/login/start'));
  await b.session.close();
  const c = host();
  offline(true);
  await c.session.restore();
  const status = await c.session.disconnect();
  assert.match(status.detail, /Lokal getrennt/);
  assert.deepEqual(await readdir(directory), []);
});

test('wrong workspace on restore never connects, signs out the foreign account or starts a login', mac, async t => {
  const {loginOnce, host, directory} = await isolated(t);
  await (await loginOnce()).session.close();
  const b = host(true, {'account/read': () => ({...account, workspaceRouting: {chatgptAccountId: 'other'}})});
  await b.session.restore();
  assert.equal(b.grants.length, 0);
  assert.deepEqual(b.calls, ['account/read', 'close']);
  assert.deepEqual(await readdir(directory), []);
});

test('after a crash remove only the owned scratch directory, reject replaced folders and symlinked bindings', mac, async t => {
  const {loginOnce, host, opened, root, directory} = await isolated(t);
  await (await loginOnce()).session.close();
  const dir = opened[0];
  const {id} = JSON.parse(await readFile(join(directory, 'connection.json')));
  await mkdir(dir);
  const {dev, ino} = await lstat(dir, {bigint: true});
  await writeFile(join(dir, 'stale.jsonl'), 'SYNTHETIC_ROLLOUT');
  const writeJournal = () => writeFile(join(directory, 'scratch.json'),
    JSON.stringify({id, dev: String(dev), ino: String(ino)}), {mode: 0o600});
  await writeJournal();
  const b = host();
  await b.session.restore();
  assert.equal(b.session.status().phase, 'connected');
  await b.session.close();
  const foreign = join(root, 'other');
  await mkdir(foreign);
  await writeFile(join(foreign, 'keep'), 'safe');
  await symlink(foreign, dir);
  await writeJournal();
  const c = host();
  await c.session.restore();
  assert.equal(c.calls.length, 0);
  assert.equal(c.session.status().phase, 'error');
  assert.equal(await readFile(join(foreign, 'keep'), 'utf8'), 'safe');
  await rm(dir);
  await rm(join(directory, 'connection.json'));
  await symlink(join(foreign, 'keep'), join(directory, 'connection.json'));
  const d = host();
  await d.session.restore();
  assert.equal(d.session.status().phase, 'error');
  assert.equal(d.calls.length, 0);
});

test('logout after failed restore verifies the saved account and closes even if native logout fails', mac, async t => {
  const {loginOnce, host, offline, directory} = await isolated(t);
  await (await loginOnce()).session.close();
  offline(true);
  const b = host(true, {'account/logout': () => { throw Error('SYNTHETIC_FAILED'); }});
  await b.session.restore();
  offline(false);
  assert.equal(b.session.status().canDisconnect, true);
  const result = await b.session.disconnect();
  assert.match(result.detail, /Lokal getrennt/);
  assert.deepEqual(b.calls, ['account/read', 'account/logout', 'close']);
  assert.deepEqual(await readdir(directory), []);
  await b.session.close();
  const c = host();
  await c.session.restore();
  assert.equal(c.calls.length, 0);
});

test('missing Keychain entry never triggers a silent login, disabling the chat revokes its managed account', mac, async t => {
  const {loginOnce, host, directory, opened} = await isolated(t);
  await (await loginOnce()).session.close();
  const b = host(false);
  await b.session.restore();
  assert.equal(b.session.status().phase, 'error');
  assert.equal(b.session.status().canDisconnect, undefined);
  assert.deepEqual(b.calls, ['account/read', 'close']);
  assert.deepEqual(await readdir(directory), []);
  await b.session.close();
  const c = await loginOnce();
  assert.notEqual(opened[0], opened.at(-1));
  await c.session.close({logout: true});
  assert.equal(c.calls.filter(method => method === 'account/logout').length, 1);
  assert.deepEqual(await readdir(directory), []);
});
