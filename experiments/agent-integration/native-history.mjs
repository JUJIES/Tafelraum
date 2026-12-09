import {lstat, mkdir, readdir, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {bindMaterialDirectory} from './workspace-material.mjs';

const id = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export async function openNativeHistory(archive, checkArchive) {
  const parent = join(archive, '_private', 'lesson-agent');
  const checkParent = await bindMaterialDirectory(parent);
  const root = join(parent, 'native-threads');

  async function privateDirectory(path, create) {
    if (create) await mkdir(path, {mode: 0o700}).catch(error => {
      if (error.code !== 'EEXIST') throw error;
    });
    const check = await bindMaterialDirectory(path);
    const stat = await lstat(path);
    if (stat.uid !== process.getuid() || stat.mode & 0o077) throw Error('Ungeschützter nativer Gesprächsordner.');
    await check();
    return check;
  }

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
