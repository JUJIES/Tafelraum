import { copyFile, cp, lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const pilot = fileURLToPath(new URL('.', import.meta.url));
const validId = /^[a-zA-Z][\w-]*$/;

// Source tutorials have index.ts. The staged server needs only the sample
// descriptor, never the UI sources. No seed module executes during discovery.
export async function discoverSamples(root = join(pilot, 'tutorials')) {
  const samples = [];
  for (const folder of await readdir(root, { withFileTypes: true })) {
    const id = folder.name;
    if (!folder.isDirectory() || !validId.test(id)) continue;
    const directory = resolve(root, id);
    const files = await readdir(directory, { withFileTypes: true });
    const has = (name) => files.some((file) => file.name === name && file.isFile());
    const hasSeed = has('seed.mjs');
    if (!has('index.ts') && !has('sample.json') && !hasSeed) continue;
    const sample = { id, directory, requires: hasSeed ? [id] : [], hasSeed };
    if (has('sample.json')) {
      try {
        const { requires } = JSON.parse(await readFile(join(directory, 'sample.json'), 'utf8'));
        if (
          !Array.isArray(requires) ||
          requires.some((key) => typeof key !== 'string' || !validId.test(key)) ||
          new Set(requires).size !== requires.length
        )
          throw Error('Invalid sample dependencies');
        sample.requires = requires;
      } catch {
        sample.requires = [];
        sample.error = 'Invalid sample.json for ' + id;
      }
    }
    samples.push(sample);
  }
  return samples.sort((a, b) => a.id.localeCompare(b.id, 'en'));
}

export async function stagePractice(target, {source = pilot, welcomeOnly = false} = {}) {
  const root = join(target, 'tutorials');
  await mkdir(root, { recursive: true });
  for (const file of [
    'practice-server.mjs',
    'practice-material.mjs',
    'practice-archive.mjs',
    'samples.mjs',
  ]) {
    await copyFile(join(source, file), join(target, file));
  }
  const samples = await discoverSamples(join(source, 'tutorials'));
  if (welcomeOnly) {
    const welcome = samples.find(sample => sample.id === 'welcome');
    if (!welcome?.hasSeed || welcome.error || welcome.requires.length !== 1 || welcome.requires[0] !== 'welcome')
      throw Error('Public needs the self-contained welcome sample');
  }
  for (const { id, directory, requires, hasSeed, error } of samples) {
    if (welcomeOnly && id !== 'welcome') continue;
    const dest = join(root, id);
    await mkdir(dest);
    const descriptor = join(dest, 'sample.json');
    if (error) await copyFile(join(directory, 'sample.json'), descriptor);
    else await writeFile(descriptor, JSON.stringify({ requires }) + '\n');
    if (hasSeed) await copyFile(join(directory, 'seed.mjs'), join(dest, 'seed.mjs'));
    const assets = join(directory, 'assets');
    try {
      await lstat(assets);
    } catch (err) {
      if (err.code === 'ENOENT') continue;
      throw err;
    }
    await cp(assets, join(dest, 'assets'), {
      recursive: true,
      filter: async (path) => {
        if ((await lstat(path)).isSymbolicLink()) throw Error('Linked practice asset in ' + id);
        return true;
      },
    });
  }
}
