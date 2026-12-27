import {randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat, open, readdir, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const marker = 'tafelraum-memory.json';
const invalid = 'Das lokale Erinnerungsprofil konnte nicht geprüft werden.';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

async function readPrivate(file, limit, routing = false) {
  try {
    if (await realpath(file) !== file) throw Error(invalid);
    const handle = await open(file, constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.uid !== process.getuid() || info.nlink !== 1 || info.size > limit
        || (info.mode & (routing ? 0o077 : 0o022))) throw Error(invalid);
      return {text: await handle.readFile('utf8'), updated: info.mtime.toISOString()};
    } finally { await handle.close(); }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

// Called under the account lock after validating the profile's journal and inode.
// Keep native data at the same absolute paths. Never inherit configuration or tools.
export async function retainMemoryProfile(profile) {
  if (!await readPrivate(join(profile, marker), 8 * 1024 * 1024, true)) return false;
  if ((await lstat(profile)).mode & 0o077) throw Error(invalid);
  for (const name of await readdir(profile)) {
    const file = join(profile, name);
    if (name === marker) continue;
    const directory = ['sessions', 'archived_sessions', 'memories_v2', 'memories'].includes(name);
    if (directory || /^(state|memories|memories_v2|thread_history|turn_metadata)_\d+\.sqlite(-wal|-shm)?$/.test(name)) {
      const info = await lstat(file);
      if (info.uid !== process.getuid() || (info.mode & 0o022)
        || !(directory ? info.isDirectory() : info.isFile() && info.nlink === 1)) throw Error(invalid);
    } else await rm(file, {force: true, recursive: true});
  }
  return true;
}

export const memoryConfig = {
  version: 'v2', dual_write: false, use_memories: true, generate_memories: true,
  dedicated_tools: true, min_rollout_idle_hours: 1, max_rollouts_per_startup: 3,
};

// Codex alone owns the content. The host tracks only settings and deletion targets.
// Serialize changes across background conversation cleanup and foreground actions.
export async function openNativeMemory(rpc, recipient) {
  const file = join(rpc.profile, marker);
  const saved = await readPrivate(file, 8 * 1024 * 1024, true);
  let state = saved ? JSON.parse(saved.text) : {recipient, enabled: false, threads: {}};
  if (state.recipient !== recipient || typeof state.enabled !== 'boolean' || (saved && !uuid.test(state.epoch))
    || !state.threads || Array.isArray(state.threads) || typeof state.threads !== 'object'
    || Object.entries(state.threads).some(([thread, chat]) => !uuid.test(thread) || !uuid.test(chat))) throw Error(invalid);
  let pending = Promise.resolve();
  function serialize(operation) {
    const result = pending.then(operation);
    pending = result.catch(() => {});
    return result;
  }
  async function save(next) {
    const bytes = JSON.stringify(next);
    if (Buffer.byteLength(bytes) > 8 * 1024 * 1024) throw Error(invalid);
    const temp = file + '.' + randomUUID();
    try {
      await writeFile(temp, bytes, {flag: 'wx', mode: 0o600});
      await rename(temp, file);
      state = next;
    } finally { await rm(temp, {force: true}); }
  }
  async function remove(matches) {
    const threads = {...state.threads};
    for (const [threadId, chat] of Object.entries(state.threads)) {
      if (!matches(chat)) continue;
      try {
        await rpc.request('thread/delete', {threadId});
      } catch (error) {
        // A crash between native deletion and the atomic routing update leaves
        // a tombstone to replay. Codex 0.180 also reports this for empty starts.
        if (!error.rpcRejected || error.message !== 'no rollout found for thread id ' + threadId) throw error;
      }
      delete threads[threadId];
    }
    if (Object.keys(threads).length !== Object.keys(state.threads).length) await save({...state, threads});
  }
  return {
    get enabled() { return state.enabled; },
    get epoch() { return state.epoch; },
    owns: (chat, thread) => state.threads[thread] === chat,
    track: (chat, thread) => serialize(async () => {
      if (!state.enabled || !uuid.test(chat) || !uuid.test(thread)) throw Error(invalid);
      if (state.threads[thread] === chat) return;
      if (state.threads[thread]) throw Error(invalid);
      await save({...state, threads: {...state.threads, [thread]: chat}});
    }),
    purge: ids => serialize(() => remove(chat => ids.includes(chat))),
    setEnabled: enabled => serialize(async () => {
      if (enabled !== state.enabled) await save({...state, enabled, epoch: randomUUID()});
    }),
    reset: () => serialize(async () => {
      await save({...state, enabled: false, epoch: randomUUID()});
      await remove(() => true);
      await rpc.request('memory/reset');
    }),
    overview: () => serialize(async () => {
      const summary = await readPrivate(join(rpc.profile, 'memories_v2', 'memory_summary.md'), 512 * 1024);
      const section = summary?.text.split(/^##\s+User preferences\s*$/im)[1]?.split(/^## /m)[0];
      const preferences = (section ?? '').split(/^\s*[-*] /m).slice(1)
        .map(line => line.trim().replace(/\s+/g, ' ')).filter(Boolean);
      return {enabled: state.enabled, configured: Boolean(state.epoch), preferences,
        updated: preferences.length ? summary.updated : undefined};
    }),
  };
}
