import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {kitIndex} from './kit-index.mjs';

test('Kit lookup provides bounded protocol excerpts and rejects unrelated or modified files', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kit-index-'));
  t.after(() => rm(root, {force: true, recursive: true}));
  const path = 'canvas.mjs';
  const source = 'const clip = 1;\n'.repeat(50);
  await writeFile(join(root, path), source);
  await writeFile(join(root, 'agent-kit.json'), JSON.stringify({revision: 'demo', files: [
    {path, sha256: createHash('sha256').update(source).digest('hex')},
  ]}));
  const index = await kitIndex({root, revision: 'demo'});
  assert.deepEqual((await index.lookup({path: '', query: 'canvas', line: 1})).paths, [path]);
  const {excerpts} = await index.lookup({path, query: 'clip', line: 2});
  assert.equal(excerpts.length, 32);
  assert.equal(excerpts[0][0], 2);
  await assert.rejects(index.read('../other.mjs'), /Auswahl/);
  await writeFile(join(root, path), 'changed');
  await assert.rejects(index.read(path), /verändert/);
});
