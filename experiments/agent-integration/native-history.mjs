import {lstat, mkdir, open, readdir, rename, rm} from 'node:fs/promises';
import {basename, join} from 'node:path';
import {constants} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {bindMaterialDirectory, copyMaterialSource, withMaterialStaging} from './workspace-material.mjs';

const id = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

async function privateDirectory(path, create, mask = 0o077) {
  if (create) await mkdir(path, {mode: 0o700}).catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });
  const check = await bindMaterialDirectory(path);
  const stat = await lstat(path);
  if (stat.uid !== process.getuid() || stat.mode & mask) throw Error('Ungeschützter nativer Gesprächsordner.');
  await check();
  return check;
}

export async function openNativeHistory(archive, checkArchive) {
  const parent = join(archive, '_private', 'lesson-agent');
  const checkParent = await bindMaterialDirectory(parent);
  const root = join(parent, 'native-threads');

  async function folder(conversationId, create) {
    if (!id.test(conversationId)) throw Error('Ungültiges Gespräch.');
    await checkArchive();
    await checkParent();
    const checkRoot = await privateDirectory(root, create);
    const path = join(root, conversationId);
    const check = await privateDirectory(path, create);
    await checkRoot();
    return {path, check};
  }

  async function checkFiles(path) {
    for (const entry of await readdir(path, {withFileTypes: true})) {
      const file = join(path, entry.name);
      const stat = await lstat(file);
      if (stat.uid !== process.getuid() || stat.mode & 0o022
        || !(stat.isDirectory() || (stat.isFile() && stat.nlink === 1))) {
        throw Error('Ungültige Datei im nativen Gesprächsverlauf.');
      }
      if (stat.isDirectory()) await checkFiles(file);
    }
  }

  return {
    async open(conversationId, generation = randomUUID(), create = false) {
      if (!id.test(generation)) throw Error('Ungültiger nativer Gesprächsverlauf.');
      const {path, check} = await folder(conversationId, create);
      const home = join(path, generation);
      const checkHome = await privateDirectory(home, create);
      if (!create) await checkFiles(home);
      await check();
      await checkHome();
      return {home, generation};
    },
    async prune(conversationId, keep) {
      const selected = await folder(conversationId, false).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (!selected) return;
      const {path, check} = selected;
      await check();
      if (!keep) return rm(path, {recursive: true, force: true});
      for (const entry of await readdir(path)) {
        if (entry === keep || !id.test(entry)) continue;
        await check();
        await rm(join(path, entry), {recursive: true, force: true});
      }
    },
    async discard(conversationId, generation) {
      if (!id.test(generation)) throw Error('Ungültiger nativer Gesprächsverlauf.');
      const {path, check} = await folder(conversationId, false);
      await check();
      await rm(join(path, generation), {recursive: true, force: true});
    },
  };
}

// A process profile also holds authentication, caches and other conversations.
// Persist only the requested Codex rollout. Its basename encodes the original
// date hierarchy, so restoring a thread does not depend on today's date or cwd.
function rolloutLocation(name, threadId) {
  const match = /^rollout-(\d{4})-(\d\d)-(\d\d)T\d\d-\d\d-\d\d-([a-f0-9-]+)\.jsonl$/.exec(name);
  if (!match || !id.test(threadId) || match[4] !== threadId) throw Error('Ungültiger nativer Gesprächspfad.');
  return ['sessions', ...match.slice(1, 4)];
}

async function ownedFile(path, optional = false) {
  const info = await lstat(path).catch(error => {
    if (!optional || error.code !== 'ENOENT') throw error;
  });
  if (info && (!info.isFile() || info.uid !== process.getuid() || info.nlink !== 1 || info.mode & 0o022)) {
    throw Error('Ungeschützte native Gesprächsdatei.');
  }
  return info;
}

async function verifyRollout(path, threadId) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    const tail = Buffer.alloc(1);
    // Inspect only the bounded session header and the last record boundary.
    const header = Buffer.alloc(Math.min(stat.size, 4 * 1024 * 1024));
    await file.read(header, 0, header.length, 0);
    if (stat.size) await file.read(tail, 0, 1, stat.size - 1);
    const end = header.indexOf(10);
    let meta;
    // Do not surface raw rollout fragments from JSON parser diagnostics.
    try { if (end > 0) meta = JSON.parse(header.toString('utf8', 0, end)); }
    catch { throw Error('Ungültiger nativer Gesprächsverlauf.'); }
    if (tail[0] !== 10 || meta?.type !== 'session_meta' || meta.payload?.id !== threadId
        || (meta.payload.session_id !== undefined && meta.payload.session_id !== threadId)) {
      throw Error('Unvollständiger oder fremder nativer Gesprächsverlauf.');
    }
    await file.sync();
  } finally { await file.close(); }
}

async function transferRollout(home, profile, threadId, sourcePath) {
  const restoring = sourcePath === undefined;
  const checks = [await privateDirectory(home), await privateDirectory(profile)];
  const names = (await readdir(home)).filter(name => name.endsWith('.jsonl'));
  const name = restoring ? names[0] : basename(sourcePath);
  if (!name || names.some(entry => entry !== name)) throw Error('Kein eindeutiger nativer Gesprächsverlauf.');
  const parts = rolloutLocation(name, threadId);
  const target = join(profile, ...parts, name);
  if (!restoring && sourcePath !== target) throw Error('Unerwarteter nativer Gesprächspfad.');
  let folder = profile;
  for (const part of parts) {
    folder = join(folder, part);
    // Codex creates date directories with 0755 inside the private profile.
    checks.push(await privateDirectory(folder, restoring, 0o022));
  }
  const [sourceRoot, destinationRoot] = restoring ? [home, folder] : [folder, home];
  const destination = join(destinationRoot, name);
  await ownedFile(join(sourceRoot, name));
  const before = await ownedFile(destination, true);
  await withMaterialStaging('.rollout-', async staging => {
    await copyMaterialSource({sourceRoot, sourcePath: name, destinationRoot: staging, packageFolder: false});
    const staged = join(staging, name);
    await verifyRollout(staged, threadId);
    for (const check of checks) await check();
    const current = await ownedFile(destination, true);
    if (before?.ino !== current?.ino || before?.dev !== current?.dev || before?.ctimeMs !== current?.ctimeMs) {
      throw Error('Der native Gesprächsverlauf wurde zwischenzeitlich geändert.');
    }
    await rename(staged, destination);
  }, destinationRoot);
  return destination;
}

export async function saveRollout(home, profile, thread) {
  if (!thread?.path) throw Error('Pfad des nativen Gesprächs fehlt.');
  await transferRollout(home, profile, thread.id, thread.path);
}

export async function restoreRollout(home, profile, threadId) {
  return transferRollout(home, profile, threadId);
}
