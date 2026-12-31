import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {helperSources, prepareChatRuntime} from './prepare-chat-runtime.mjs';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'chat-runtime-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  return dir;
}

test('only helper Python sources enter the standard library zip', async t => {
  const dir = await fixture(t);
  for (const name of ['encodings', 'collections', 'json', 're', 'urllib', 'importlib/resources', 'site-packages']) {
    await mkdir(join(dir, name), {recursive: true});
  }
  for (const file of ['abc.py', 'importlib/resources/abc.py', 'site-packages/local.py', 'json/cache.pyc', 'ext.so']) {
    await writeFile(join(dir, file), '');
  }
  await symlink('abc.py', join(dir, 'link.py'));
  assert.deepEqual(await helperSources(dir), ['abc.py', join('importlib', 'resources', 'abc.py')]);
});

test('rejects relative paths, existing directories and corrupt archives', {
  skip: process.platform !== 'darwin' || process.arch !== 'arm64',
}, async t => {
  const dir = await fixture(t);
  await writeFile(join(dir, 'marker'), 'keep');
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('corrupt'));
  await assert.rejects(prepareChatRuntime('relative'), /absolute path/);
  await assert.rejects(prepareChatRuntime(dir), {code: 'EEXIST'});
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(prepareChatRuntime(join(dir, 'runtime')), /Checksum mismatch/);
  assert.deepEqual(await readdir(dir), ['marker']);
  assert.equal(await readFile(join(dir, 'marker'), 'utf8'), 'keep');
});
