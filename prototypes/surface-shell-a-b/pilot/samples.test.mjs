import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { discoverSamples, stagePractice } from './samples.mjs';

test('desktop stages the same sample dependencies, server modules and assets as the preview', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'practice-staging-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const source = join(temp, 'source');
  const target = join(temp, 'server', 'pilot');
  await cp(fileURLToPath(new URL('.', import.meta.url)), source, { recursive: true });
  const root = join(source, 'tutorials');
  async function add(id, sample) {
    const directory = join(root, id);
    await mkdir(directory);
    await writeFile(join(directory, 'index.ts'), 'export default {}');
    if (sample) await writeFile(join(directory, 'sample.json'), sample);
    return directory;
  }
  const third = await add('third', '{"requires":["materials","third"]}');
  await writeFile(join(third, 'seed.mjs'), 'export const seed = () => 3');
  await writeFile(join(third, 'dev.mjs'), 'throw Error()');
  await writeFile(join(third, 'notes.md'), 'scratch');
  await mkdir(join(third, 'assets', 'media'), { recursive: true });
  const clip = join('assets', 'media', 'demo.mp4');
  const bytes = Buffer.from([255, 0, 7]);
  await writeFile(join(third, clip), bytes);
  await add('ui');
  await add('broken', '{"requires":"invalid"}');
  await add('missing', '{"requires":["unknown"]}');

  await stagePractice(target, {source});
  const staged = await import(pathToFileURL(join(target, 'samples.mjs')));
  const samples = await staged.discoverSamples();
  const summary = (entries) => entries.map(({ directory, ...info }) => info);
  assert.deepEqual(summary(samples), summary(await discoverSamples(root)));
  const byId = Object.fromEntries(samples.map((sample) => [sample.id, sample]));
  assert.deepEqual(byId.ui.requires, []);
  assert.equal(byId.ui.hasSeed, false);
  assert.ok(byId.broken.error);
  assert.deepEqual(byId.missing.requires, ['unknown']);
  assert.deepEqual(byId.third.requires, ['materials', 'third']);
  assert.equal(byId.third.hasSeed, true);
  assert.equal((await import(pathToFileURL(join(byId.third.directory, 'seed.mjs')))).seed(), 3);
  assert.deepEqual(await readFile(join(byId.third.directory, clip)), bytes);
  assert.deepEqual((await readdir(byId.third.directory)).sort(), ['assets', 'sample.json', 'seed.mjs']);
  assert.deepEqual((await readdir(target)).sort(), [
    'practice-archive.mjs',
    'practice-material.mjs',
    'practice-server.mjs',
    'samples.mjs',
    'tutorials',
  ]);
});
