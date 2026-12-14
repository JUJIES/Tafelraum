import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {kitIndex} from './kit-index.mjs';

test('native skill discovery only opens manifest-listed and unchanged files', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kit-skill-root-'));
  t.after(() => rm(root, {force: true, recursive: true}));
  const path = '.agents/skills/synthetic/SKILL.md';
  const file = join(root, path);
  const source = '---\nname: synthetic\ndescription: A synthetic test skill.\n---\n';
  await mkdir(dirname(file), {recursive: true});
  await writeFile(file, source);
  await writeFile(join(root, 'agent-kit.json'), JSON.stringify({revision: 'demo', files: [
    {path, sha256: createHash('sha256').update(source).digest('hex')},
  ]}));
  const index = await kitIndex({root, revision: 'demo'});
  assert.match(await index.verifiedSkillRoot(), /\/.agents\/skills$/);
  const extra = join(dirname(file), 'unexpected.md');
  await writeFile(extra, 'Not selected');
  await assert.rejects(index.verifiedSkillRoot(), /Unerwartete Skill-Datei/);
  await rm(extra);
  await writeFile(file, 'changed');
  await assert.rejects(index.verifiedSkillRoot(), /verändert/);
});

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
  assert.equal((await index.lookup({})).reading[path].tool, 'search_kit');
  const {excerpts} = await index.lookup({path, query: 'clip', line: 2});
  assert.equal(excerpts.length, 32);
  assert.equal(excerpts[0][0], 2);
  await assert.rejects(index.read('../other.mjs'), /Auswahl/);
  await writeFile(join(root, path), 'changed');
  await assert.rejects(index.read(path), /verändert/);
});

test('Kit lookup finds teaching purposes and links only to selected Kit files', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kit-index-references-'));
  t.after(() => rm(root, {force: true, recursive: true}));
  const indexPath = 'docs/agent-references/README.md';
  const worksheet = 'docs/agent-references/demo/worksheet.html';
  const solution = 'docs/agent-references/demo/solution.html';
  const audioGuide = 'docs/agent-examples/sample-audio.md';
  const sources = {
    [indexPath]: [
      '# Examples',
      '| Reference | Use |',
      '| --- | --- |',
      '| [Task](demo/worksheet.html) and [key](demo/solution.html) | Prepare a Kurzvortrag. |',
      '| [Audio notes](../agent-examples/sample-audio.md#part-two) | Compare sounds. |',
      '| [Unlisted](hidden.html) and [External](https://example.test/) | Restricted example. |',
    ].join('\n'),
    [worksheet]: '<p>Worksheet</p>',
    [solution]: '<p>Solution</p>',
    [audioGuide]: '# Audio notes',
  };
  const manifest = {revision: 'demo', files: []};
  for (const [path, content] of Object.entries(sources)) {
    const target = join(root, path);
    await mkdir(dirname(target), {recursive: true});
    await writeFile(target, content);
    manifest.files.push({path, bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex')});
  }
  await writeFile(join(root, 'agent-kit.json'), JSON.stringify(manifest));

  const index = await kitIndex({root, revision: 'demo'});
  const search = (query, line = 1) => index.lookup({path: '', query, line});
  assert.equal((await search('')).referenceIndex, indexPath);
  const design = await search('KURZVORTRAG');
  assert.equal(design.total, 0);
  assert.deepEqual(design.paths, []);
  assert.equal(design.referenceTotal, 1);
  assert.deepEqual(design.reading[worksheet], {tool: 'read_kit', bytes: Buffer.byteLength(sources[worksheet])});
  assert.deepEqual(design.references, [{
    line: 4, paths: [worksheet, solution], summary: 'Task and key · Prepare a Kurzvortrag.',
  }]);
  assert.deepEqual((await search('kurzvortrag', 2)).references, []);
  assert.deepEqual((await search('compare sounds')).references[0].paths, [audioGuide]);
  assert.deepEqual((await search('restricted')).references, []);
  assert.equal(await index.read(worksheet), sources[worksheet]);
  await assert.rejects(index.read('docs/agent-references/hidden.html'), /Auswahl/);
  await writeFile(join(root, indexPath), '| [Changed](demo/worksheet.html) | Kurzvortrag |');
  await assert.rejects(search('kurzvortrag'), /verändert/);
});
