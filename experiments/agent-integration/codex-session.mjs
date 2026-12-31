import {retainMemoryProfile} from './native-memory.mjs';
import {createHash, randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat, mkdir, open, realpath, rename, rm, rmdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const loginFailed = 'Die ChatGPT-Anmeldung konnte nicht bestätigt werden.';
const expired = 'Die ChatGPT-Verbindung ist abgelaufen. Verbinde ChatGPT erneut.';

export async function readCodexModels(rpc) {
  const models = new Map();
  const seen = new Set();
  let cursor;
  do {
    if (seen.has(cursor) || seen.size >= 50) throw Error('Ungültige Modellliste.');
    seen.add(cursor);
    const page = await rpc.request('model/list', {cursor, limit: 100, includeHidden: false});
    for (const entry of page.data) {
      if (!entry.hidden && entry.inputModalities.includes('text')) models.set(entry.model, entry);
    }
    cursor = page.nextCursor;
  } while (cursor);
  return models;
}

export function validModelSlug(slug) {
  return typeof slug === 'string' && /^[a-zA-Z0-9._-]{1,100}$/.test(slug);
}

function modelOptions(entries) {
  const models = [];
  for (const [slug, entry] of entries) {
    if (!validModelSlug(slug)) continue;
    const efforts = entry.supportedReasoningEfforts.map(option => option.reasoningEffort)
      .filter(value => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,40}$/.test(value));
    const defaultEffort = efforts.includes('medium') ? 'medium'
      : efforts.includes(entry.defaultReasoningEffort) ? entry.defaultReasoningEffort : efforts[0];
    const label = entry.displayName?.trim();
    models.push({slug, label: label && label.length <= 100 && !/\p{C}/u.test(label) ? label : slug,
      ...(entry.inputModalities.includes('image') && {imageInput: true}),
      ...(entry.inputModalities.includes('audio') && {audioInput: true}),
      ...(efforts.length && {efforts, defaultEffort})});
  }
  return models;
}

// Neither a display name nor the old subscription-sharing subject identifies
// this workspace. Keep both native identifiers out of browser-facing state.
function identity({account, userId, workspaceRouting}) {
  const workspaceId = workspaceRouting?.chatgptAccountId;
  if (account?.type !== 'chatgpt' || ![userId, workspaceId].every(value => typeof value === 'string' && value.trim())) {
    throw Error(expired);
  }
  const recipient = createHash('sha256')
    .update(JSON.stringify(['tafelraum/lesson-chat/codex-recipient/v1', userId, workspaceId])).digest('hex');
  const email = typeof account.email === 'string' && /^[^\s\p{C}]{1,254}$/u.test(account.email) ? account.email : undefined;
  return {recipient, email};
}

const readAccount = rpc => rpc.request('account/read', {refreshToken: false});

// Only expose the general Codex bucket. Other models and workspace credits
// have independent limits. A missing duration or reset is not a zero.
function quotaWindows(snapshot) {
  if (snapshot?.limitId != null && snapshot.limitId !== 'codex') return [];
  return [snapshot?.primary, snapshot?.secondary].flatMap(window => {
    const {usedPercent, windowDurationMins, resetsAt} = window ?? {};
    if (!Number.isFinite(usedPercent) || usedPercent < 0 || usedPercent > 100) return [];
    const minutes = Number.isSafeInteger(windowDurationMins) && windowDurationMins > 0 ? windowDurationMins : null;
    const reset = Number.isSafeInteger(resetsAt) && resetsAt > 0 && resetsAt <= 8640000000000 ? resetsAt * 1000 : null;
    return reset && reset <= Date.now() ? [] : [{remaining: 100 - usedPercent, minutes, reset}];
  });
}

// On macOS Codex derives its Keychain entry from the canonical CODEX_HOME.
// Persist just a random directory name and the already scoped recipient hash.
// Darwin's O_EXLOCK (not exported by Node) is released even on process death.
async function openBinding(directory) {
  if (process.platform !== 'darwin') throw Error(loginFailed);
  await mkdir(directory, {mode: 0o700}).catch(error => { if (error.code !== 'EEXIST') throw error; });
  if (await realpath(directory) !== directory) throw Error(loginFailed);
  const lock = await open(directory, constants.O_DIRECTORY | constants.O_NOFOLLOW | constants.O_NONBLOCK | 0x20);
  const file = join(directory, 'connection.json');
  const journal = join(directory, 'scratch.json');
  let saved;
  async function readRecord(path) {
    const handle = await open(path, constants.O_NOFOLLOW | constants.O_NONBLOCK)
      .catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (!handle) return;
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.nlink !== 1 || info.size > 256 || info.uid !== process.getuid() || (info.mode & 0o077)) {
        throw Error(loginFailed);
      }
      const record = JSON.parse(await handle.readFile('utf8'));
      if (typeof record?.id !== 'string' || !/^[a-f0-9]{32}$/.test(record.id)) throw Error(loginFailed);
      return record;
    } finally { await handle.close(); }
  }
  // Publish only complete records under the exclusive account lock. A short
  // write must not leave a truncated journal that blocks future restores.
  async function writeRecord(path, record) {
    const temp = path + '.' + randomUUID();
    try {
      await writeFile(temp, JSON.stringify(record), {flag: 'wx', mode: 0o600});
      await rename(temp, path);
    } catch (error) {
      if (error.code !== 'EEXIST') await rm(temp, {force: true});
      throw error;
    }
  }
  // A crash leaves scratch files behind. Remove only the directory we
  // created, never a replacement, a link, or an arbitrary configured path.
  async function cleanup() {
    const record = await readRecord(journal);
    if (!record) return;
    const path = join(directory, 'login-' + record.id);
    const current = await lstat(path, {bigint: true}).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (current) {
      const parent = await lock.stat({bigint: true});
      if (!current.isDirectory() || current.uid !== parent.uid || current.dev !== parent.dev ||
          String(current.ino) !== record.ino || typeof record.dev !== 'string' || !/^\d+$/.test(record.dev)) {
        throw Error(loginFailed);
      }
      if (record.birthtimeNs !== undefined && String(current.birthtimeNs) !== record.birthtimeNs) throw Error(loginFailed);
      if (String(current.dev) !== record.dev && !(current.birthtimeNs > 0n && record.birthtimeNs)) {
        // Legacy journal after device renumbering. Preserve unproven contents
        // privately and free the canonical Keychain path without reusing them.
        if (current.mode & 0o077n) throw Error(loginFailed);
        await rename(path, join(directory, 'recovered-' + randomUUID()));
      } else {
        if (saved?.id === record.id && await retainMemoryProfile(path)) return;
        await rm(path, {recursive: true, force: true});
      }
    }
    await rm(journal);
  }
  try {
    const stat = await lock.stat();
    if (stat.uid !== process.getuid() || (stat.mode & 0o077)) throw Error(loginFailed);
    saved = await readRecord(file);
    if (saved && (typeof saved.recipient !== 'string' || !/^[a-f0-9]{64}$/.test(saved.recipient))) throw Error(loginFailed);
    await cleanup();
  } catch (error) {
    await lock.close();
    throw error;
  }
  return {
    get saved() { return saved; },
    cleanup,
    async profile(id) {
      const profileDir = join(directory, 'login-' + id);
      const entry = await readRecord(journal);
      if (entry) {
        if (saved?.id !== id || entry.id !== id) throw Error(loginFailed);
        await cleanup();
        if (!await readRecord(journal)) throw Error(loginFailed);
        return {profileDir, lockFd: lock.fd};
      }
      await mkdir(profileDir, {mode: 0o700});
      try {
        const {dev, ino, birthtimeNs} = await lstat(profileDir, {bigint: true});
        await writeRecord(journal, {id, dev: String(dev), ino: String(ino), birthtimeNs: String(birthtimeNs)});
      } catch (error) {
        // The account process has not started yet. Only remove an empty directory.
        await rmdir(profileDir);
        throw error;
      }
      return {profileDir, lockFd: lock.fd};
    },
    async remember(id, recipient) {
      await writeRecord(file, {id, recipient});
      saved = {id, recipient};
    },
    async forget() {
      if (!saved) return;
      await rm(file, {force: true});
      saved = undefined;
    },
    close: () => lock.close(),
  };
}

export function createCodexSession({openAccount, persistentAccountDir, preferredModel, requestedModel, connect, onExpired}) {
  let active;
  let binding;
  let disconnecting;
  let closing;
  let state = {phase: 'disconnected'};
  const status = () => state;

  async function release(current, logout) {
    await current?.start.catch(() => {});
    let rpc = current?.rpc;
    if (rpc) {
      rpc.events.off('closed', current.lost);
      rpc.events.off('rpc:account/updated', current.updated);
      rpc.events.off('rpc:account/rateLimits/updated', current.limitsUpdated);
      rpc.events.off('rpc:account/login/completed', current.completed);
    }
    try {
      // A late browser callback cannot reinstate a local login after logout.
      await current?.saving?.catch(() => {});
      const saved = binding?.saved;
      if (!logout && (saved || !current?.startedLogin)) return true;
      if (saved) {
        // Remove local authorization even if the server is unreachable.
        await binding.forget();
        if (!rpc || rpc.stopped) {
          await rpc?.close();
          await binding.cleanup();
          rpc = await openAccount(await binding.profile(saved.id));
        }
        const check = await readAccount(rpc);
        if (!check.account) return true;
        if (identity(check).recipient !== saved.recipient) return false;
      } else if (!current?.startedLogin) return true;
      if (current?.loginId) await rpc.request('account/login/cancel', {loginId: current.loginId}).catch(() => {});
      await rpc.request('account/logout', {});
      return true;
    } catch { return false; }
    finally {
      await rpc?.close();
      await binding?.cleanup();
    }
  }

  function disconnect(stopLocal, failure, logout = true) {
    if (disconnecting) return logout ? disconnecting.then(() => binding?.saved ? disconnect(stopLocal) : status()) : disconnecting;
    const current = active;
    active = undefined;
    state = {phase: 'disconnecting'};
    clearTimeout(current?.timer);
    const local = (async () => stopLocal?.())();
    disconnecting = Promise.allSettled([local, release(current, logout)]).then(([cleanup, result]) => {
      const retry = Boolean(binding?.saved && (failure || logout));
      state = {phase: failure || retry ? 'error' : 'disconnected',
        detail: retry ? 'Verbindung unterbrochen. Versuche es erneut oder trenne ChatGPT.'
          : !result.value ? 'Lokal getrennt. Der Widerruf bei OpenAI konnte nicht bestätigt werden.' : failure ?? '',
        ...(retry && {canDisconnect: true})};
      disconnecting = undefined;
      if (cleanup.status === 'rejected') throw cleanup.reason;
      if (result.status === 'rejected') throw result.reason;
      return status();
    });
    return disconnecting;
  }

  async function start(restoreOnly, method = 'chatgpt') {
    if (method !== 'chatgpt' && method !== 'chatgptDeviceCode') throw Error(loginFailed);
    if (closing) throw Error('Die Vorschau wird beendet.');
    if (active || disconnecting) throw Error('Eine ChatGPT-Sitzung ist bereits aktiv.');
    const device = method === 'chatgptDeviceCode';
    const authorizationFailed = device
      ? 'Geräteanmeldung fehlgeschlagen. Prüfe, ob die Anmeldung per Gerätecode in ChatGPT erlaubt ist.'
      : loginFailed;
    const current = {};
    active = current;
    state = {phase: restoreOnly ? 'verifying' : 'authorizing'};
    function fail(message) {
      if (current === active) void disconnect(onExpired, message, false).catch(() => {});
    }
    async function checkIdentity(rpc = current.rpc) {
      if (current !== active || !current.recipient || rpc.stopped) throw Error(expired);
      if (identity(await readAccount(rpc)).recipient !== current.recipient || current !== active) throw Error(expired);
    }
    async function verifyAccount(rpc = current.rpc) {
      try {
        await checkIdentity(rpc);
      } catch {
        fail(expired);
        throw Error(expired);
      }
    }
    // A notification can contain a partial snapshot. Invalidate the open
    // settings view only, so no quota values enter regular chat state.
    let lastUpdate;
    current.limitsUpdated = event => {
      const bucket = event?.rateLimits;
      if (current !== active || state.phase !== 'connected' || !bucket ||
          (bucket.limitId != null && bucket.limitId !== 'codex')) return;
      const signature = JSON.stringify(quotaWindows(bucket));
      if (signature === lastUpdate) return;
      lastUpdate = signature;
      state = {...state, quotaRevision: (state.quotaRevision ?? 0) + 1};
    };
    async function readQuota() {
      // Fail closed on a changed identity without expiring a healthy session
      // on a transient error in this optional read.
      await checkIdentity();
      const result = await current.rpc.request('account/rateLimits/read');
      await checkIdentity();
      const windows = quotaWindows(result.rateLimitsByLimitId?.codex ?? result.rateLimits);
      lastUpdate = JSON.stringify(windows);
      return windows;
    }
    current.lost = () => fail(expired);
    current.updated = event => {
      if (current !== active || !current.recipient) return;
      if (event.authMode !== 'chatgpt') fail(expired);
      else void verifyAccount().catch(() => {});
    };
    async function activate(account) {
      const {recipient, email} = identity(account);
      if (current !== active) throw Error(expired);
      if (binding?.saved && binding.saved.recipient !== recipient) {
        await binding.forget();
        throw Error(expired);
      }
      current.recipient = recipient;
      // Retry only the read-only catalogue request, never OAuth or a turn.
      const catalogue = await readCodexModels(current.rpc).catch(async error => {
        if (!error.rpcTimeout) throw error;
        await verifyAccount();
        return readCodexModels(current.rpc);
      });
      const models = modelOptions(catalogue);
      const model = models.find(item => item.slug === (requestedModel || preferredModel))?.slug
        ?? (!requestedModel && models[0]?.slug);
      if (!model) throw Error(loginFailed);
      await verifyAccount();
      if (current !== active) throw Error(expired);
      if (binding && !binding.saved) {
        current.saving = binding.remember(current.id, recipient);
        await current.saving;
        if (current !== active) throw Error(expired);
      }
      await connect({recipient, model, rpc: current.rpc, verifyAccount, readQuota});
      if (current !== active) return;
      state = {phase: 'connected', model, models, email};
    }
    current.completed = async event => {
      if (current !== active || !current.loginId || event.loginId !== current.loginId) return;
      current.loginId = undefined;
      clearTimeout(current.timer);
      state = {phase: 'verifying'};
      if (event.success !== true) return fail(authorizationFailed);
      try { await activate(await readAccount(current.rpc)); }
      catch { fail(loginFailed); }
    };

    current.start = (async () => {
      if (persistentAccountDir) binding ??= await openBinding(persistentAccountDir);
      if (current !== active) throw Error(expired);
      if (restoreOnly && !binding?.saved) {
        active = undefined;
        state = {phase: 'disconnected'};
        return;
      }
      current.id = binding?.saved?.id ?? randomUUID().replaceAll('-', '');
      const rpc = current.rpc = await openAccount(binding ? await binding.profile(current.id) : {});
      if (current !== active || rpc.stopped) throw Error(expired);
      rpc.events.on('closed', current.lost);
      rpc.events.on('rpc:account/updated', current.updated);
      rpc.events.on('rpc:account/rateLimits/updated', current.limitsUpdated);
      rpc.events.on('rpc:account/login/completed', current.completed);
      const initial = await readAccount(rpc);
      if (current !== active) throw Error(expired);
      if (binding?.saved) {
        if (initial.account !== null) return activate(initial);
        await binding.forget();
        if (restoreOnly) throw Error(expired);
      }
      if (initial.account !== null) throw Error(loginFailed);
      current.startedLogin = true;
      const result = await rpc.request('account/login/start', {type: method});
      const {loginId, type, userCode, verificationUrl} = result;
      current.loginId = loginId;
      if (current !== active || type !== method || typeof loginId !== 'string' || !loginId) throw Error(loginFailed);
      const url = new URL(device ? verificationUrl : result.authUrl);
      if (url.origin !== 'https://auth.openai.com' || url.username || url.password) throw Error(loginFailed);
      if (device && (url.href !== 'https://auth.openai.com/codex/device'
          || typeof userCode !== 'string' || !/^[a-zA-Z0-9-]{1,32}$/.test(userCode))) throw Error(loginFailed);
      // A stale cancel must never affect a later attempt or a connected account.
      state = {phase: 'authorizing', attemptId: randomUUID(),
        ...(device && {device: {verificationUrl: url.href, userCode}})};
      current.timer = setTimeout(() => fail('Die Anmeldung ist abgelaufen. Starte sie erneut.'), (device ? 15 : 10) * 60_000);
      current.timer.unref();
      return device ? undefined : url.href;
    })();
    try { return await current.start; }
    catch {
      const failure = current.startedLogin ? authorizationFailed : loginFailed;
      if (current === active) await disconnect(current.recipient ? onExpired : undefined, failure, false);
      if (!restoreOnly) throw Error(failure);
    }
  }

  return {status,
    disconnect: stopLocal => closing ?? disconnect(stopLocal),
    begin: method => start(false, method),
    async cancel(attemptId) {
      if (!attemptId || state.phase !== 'authorizing' || state.attemptId !== attemptId) throw Error(expired);
      await disconnect();
    },
    restore: () => start(true),
    close({logout = false} = {}) {
      return closing ??= disconnect(undefined, undefined, logout || !persistentAccountDir)
        .finally(() => binding?.close());
    },
  };
}
