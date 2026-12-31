import {openNativeMemory} from './native-memory.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp, mkdir, readFile, readdir, realpath, rm, symlink, writeFile, lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setImmediate as flush} from 'node:timers/promises';
import {createPoll} from './test-support/poll.mjs';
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

test('a duplicate login cannot replace a pending attempt during shutdown', async () => {
  const f = fixture();
  await f.session.begin();
  await assert.rejects(f.session.begin(), /bereits aktiv/);
  await f.session.close();
  await assert.rejects(f.session.begin(), /beendet/);
  assert.equal(f.calls.filter(call => call === 'account/login/start').length, 1);
  assert.equal(f.session.status().phase, 'disconnected');
});

const deviceLogin = {type: 'chatgptDeviceCode', loginId: login.loginId,
  verificationUrl: 'https://auth.openai.com/codex/device', userCode: 'TEST-1234'};

test('a catalogue timeout retries once after rechecking the recipient without restarting OAuth', async () => {
  for (const outcome of ['success', 'timeout', 'changed']) {
    let calls = 0;
    const f = fixture({
      'account/read': () => calls && outcome === 'changed' ? {...account, userId: 'other'} : account,
      'model/list': () => {
        if (++calls === 1 || outcome === 'timeout') throw Object.assign(Error(), {rpcTimeout: true});
        return {data: [model]};
      },
    });
    await f.session.begin();
    await f.complete();
    assert.equal(calls, outcome === 'changed' ? 1 : 2);
    assert.equal(f.calls.filter(method => method === 'account/login/start').length, 1);
    assert.equal(f.session.status().phase, outcome === 'success' ? 'connected' : 'error');
    await f.session.close();
  }
});

test('device approval uses the same identity checks and clears the code before activation', async () => {
  const f = fixture({'account/login/start': params => {
    assert.deepEqual(params, {type: deviceLogin.type});
    return deviceLogin;
  }});
  assert.equal(await f.session.begin(deviceLogin.type), undefined);
  const {attemptId, device} = f.session.status();
  assert.equal(device.userCode, deviceLogin.userCode);
  await assert.rejects(f.session.cancel('stale'));
  await f.complete({loginId: 'stale'});
  assert.equal(f.grants.length, 0);
  await f.complete();
  assert.equal(f.session.status().phase, 'connected');
  assert.equal(f.session.status().device, undefined);
  await assert.rejects(f.session.cancel(attemptId));
  assert.equal(f.grants.length, 1);
  await f.session.close();
});

test('device cancellation, rejection and timeout clear the attempt and fence late approvals', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  for (const reason of ['cancel', 'reject', 'timeout']) {
    const f = fixture({'account/login/start': () => deviceLogin});
    await f.session.begin(deviceLogin.type);
    if (reason === 'cancel') await f.session.cancel(f.session.status().attemptId);
    if (reason === 'reject') await f.complete({success: false});
    if (reason === 'reject') assert.match(f.session.status().detail, /Gerätecode/);
    if (reason === 'timeout') t.mock.timers.tick(15 * 60_000);
    await f.complete();
    assert.equal(f.session.status().phase, reason === 'cancel' ? 'disconnected' : 'error');
    assert.equal(f.session.status().device, undefined);
    assert.equal(f.calls.includes('account/login/cancel'), reason !== 'reject');
    assert.equal(f.grants.length, 0);
  }
});

test('device login refuses unexpected methods, URLs and malformed codes', async () => {
  for (const result of [login, {...deviceLogin, verificationUrl: 'https://auth.openai.com.example.test/codex/device'},
    {...deviceLogin, userCode: 'invalid code'}]) {
    const f = fixture({'account/login/start': () => result});
    await assert.rejects(f.session.begin(deviceLogin.type));
    assert.equal(f.session.status().device, undefined);
  }
});

const mac = {skip: process.platform !== 'darwin'};
async function isolated(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'tafelraum-session-'));
  t.after(() => rm(root, {force: true, recursive: true}));
  const directory = join(root, 'account');
  const opened = [];
  let unavailable = false;
  function host(initial = true, overrides = {}, retained = []) {
    const f = fixture(overrides, {initial, persistentAccountDir: directory, openAccount: async ({profileDir}) => {
      if (unavailable) throw Error('SYNTHETIC_OFFLINE');
      opened.push(profileDir);
      assert.deepEqual((await readdir(profileDir)).sort(), retained);
      await writeFile(join(profileDir, 'mock-rollout.jsonl'), 'SYNTHETIC_HISTORY');
      return f.rpc;
    }});
    t.after(() => f.session.close());
    return f;
  }
  const until = createPoll({attempts: 201, intervalMs: 5});
  async function phase(f, expected) {
    await until('session phase ' + expected, () => f.session.status().phase === expected);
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

test('renumbered Mac volume restores the Keychain path, preserving unverified legacy scratch', mac, async t => {
  const {loginOnce, host, opened, directory} = await isolated(t);
  const a = await loginOnce();
  const journal = join(directory, 'scratch.json');
  const template = JSON.parse(await readFile(journal));
  assert.equal(template.birthtimeNs, String((await lstat(opened[0], {bigint: true})).birthtimeNs));
  await a.session.close();
  for (const variant of ['current', 'legacy', 'replacement']) {
    await mkdir(opened[0], {mode: 0o700});
    const {dev, ino, birthtimeNs} = await lstat(opened[0], {bigint: true});
    const record = {...template, dev: String(dev + 2n), ino: String(ino), birthtimeNs: String(birthtimeNs)};
    if (variant === 'legacy') delete record.birthtimeNs;
    if (variant === 'replacement') record.birthtimeNs = String(birthtimeNs + 1n);
    await writeFile(join(opened[0], 'keep'), variant);
    await writeFile(journal, JSON.stringify(record), {mode: 0o600});
    const b = host();
    await b.session.restore();
    if (variant === 'replacement') {
      assert.equal(b.session.status().phase, 'error');
      assert.equal(b.calls.length, 0);
      assert.equal(await readFile(join(opened[0], 'keep'), 'utf8'), variant);
    } else {
      assert.equal(b.session.status().phase, 'connected');
      assert.equal(opened.at(-1), opened[0]);
      await b.session.close();
      const recovered = (await readdir(directory)).filter(name => name.startsWith('recovered-'));
      assert.equal(recovered.length, variant === 'legacy' ? 1 : 0);
      if (recovered.length) assert.equal(await readFile(join(directory, recovered[0], 'keep'), 'utf8'), variant);
    }
  }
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

test('a failed scratch journal write does not block the next personal restore', mac, async t => {
  const {loginOnce, host, directory} = await isolated(t);
  await (await loginOnce()).session.close();
  // Limit only the synthetic child. Creation succeeds, writing the record fails.
  const {execFileSync} = await import('node:child_process');
  const child = `
    import {createCodexSession} from '${new URL('./codex-session.mjs', import.meta.url).href}';
    const session = createCodexSession({persistentAccountDir: process.argv[1],
      openAccount: async () => { process.exitCode = 1; }});
    await session.restore();
    if (session.status().phase !== 'error') process.exitCode = 1;
    await session.close();
  `;
  execFileSync('/bin/sh', ['-c', 'ulimit -f 0; trap "" XFSZ; exec "$@"', 'test',
    process.execPath, '--input-type=module', '-e', child, directory]);
  assert.deepEqual(await readdir(directory), ['connection.json']);
  const retry = host();
  await retry.session.restore();
  assert.equal(retry.session.status().phase, 'connected');
});

test('personal memory survives restart under the same verified login and ends on disconnect', mac, async t => {
  const {loginOnce, host, opened, directory} = await isolated(t);
  const a = await loginOnce();
  const memory = await openNativeMemory({profile: opened[0]}, a.grants[0].recipient);
  await memory.setEnabled(true);
  await mkdir(join(opened[0], 'sessions'));
  await a.session.close();
  const b = host(true, {}, ['sessions', 'tafelraum-memory.json']);
  await b.session.restore();
  assert.equal(b.session.status().phase, 'connected');
  assert.equal(opened[1], opened[0]);
  assert.equal((await openNativeMemory({profile: opened[1]}, b.grants[0].recipient)).enabled, true);
  await b.session.disconnect();
  assert.deepEqual(await readdir(directory), []);
});

test('quota uses only the Codex bucket and refreshes on changed limits without exposing account details', async () => {
  const primary = {usedPercent: 28, windowDurationMins: 300, resetsAt: 2100000000};
  const secondary = {usedPercent: 100, windowDurationMins: 10080, resetsAt: null};
  const codex = {limitId: 'codex', planType: 'plus', primary, secondary, credits: {balance: 'private'}};
  let reply = {rateLimits: {limitId: 'other', primary}, rateLimitsByLimitId: {codex}};
  const f = fixture({'account/rateLimits/read': () => reply});
  await f.session.begin();
  await f.complete();
  const {readQuota} = f.grants[0];
  assert.ok(!f.calls.includes('account/rateLimits/read'));
  assert.deepEqual(await readQuota(), [{remaining: 72, minutes: 300, reset: 2100000000000},
    {remaining: 0, minutes: 10080, reset: null}]);
  const event = 'rpc:account/rateLimits/updated';
  f.rpc.events.emit(event, {rateLimits: reply.rateLimits});
  f.rpc.events.emit(event, {rateLimits: codex});
  assert.equal(f.session.status().quotaRevision, undefined);
  reply = {rateLimits: {secondary, planType: 'prolite'}};
  f.rpc.events.emit(event, reply);
  assert.equal(f.session.status().quotaRevision, 1);
  assert.doesNotMatch(JSON.stringify(f.session.status()), /remaining|credits|prolite|usedPercent/);
  assert.deepEqual(await readQuota(), [{remaining: 0, minutes: 10080, reset: null}]);
  reply = {rateLimits: {primary: {...primary, resetsAt: 1}, secondary: {usedPercent: -1}}};
  assert.deepEqual(await readQuota(), []);
  reply = {rateLimits: {limitId: 'other', primary}};
  assert.deepEqual(await readQuota(), []);
  reply = {rateLimits: {primary: {usedPercent: 0}}};
  assert.deepEqual(await readQuota(), [{remaining: 100, minutes: null, reset: null}]);
  await f.session.close();
  assert.equal(f.rpc.events.listenerCount(event), 0);
});

test('quota ignores delayed responses after disconnect and leaves login intact on read failures', async () => {
  const pending = Promise.withResolvers();
  let delayed = false;
  const f = fixture({'account/rateLimits/read': () => {
    if (delayed) return pending.promise;
    throw Error('unavailable');
  }});
  await f.session.begin();
  await f.complete();
  const {readQuota} = f.grants[0];
  await assert.rejects(readQuota());
  assert.equal(f.session.status().phase, 'connected');
  delayed = true;
  const reading = readQuota();
  await flush();
  await f.session.close();
  pending.resolve({rateLimits: {primary: {usedPercent: 10}}});
  await assert.rejects(reading);
});

test('quota discards a response when the workspace changes during the read', async () => {
  let current = account;
  const f = fixture({
    'account/read': () => current,
    'account/rateLimits/read': () => {
      current = {...account, workspaceRouting: {chatgptAccountId: 'other-workspace'}};
      return {rateLimits: {primary: {usedPercent: 10}}};
    },
  });
  await f.session.begin();
  await f.complete();
  await assert.rejects(f.grants[0].readQuota());
  current = account;
  await f.session.close();
});
