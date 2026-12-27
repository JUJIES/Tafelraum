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

test('browse verified cases, rank phrases and continue excerpts across long lines', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kit-cases-'));
  t.after(() => rm(root, {force: true, recursive: true}));
  const directory = 'docs/agent-references/demo';
  const page = directory + '/map-reading.html';
  const key = directory + '/answer.html';
  const source = '<HEAD></HEAD><BODY>' + 'x'.repeat(2600) + 'End';
  await mkdir(join(root, directory), {recursive: true});
  const files = [];
  for (const [path, content] of Object.entries({
    'docs/agent-references/README.md': [
      '| [Reading](demo/map-reading.html) | Map | Compare routes |',
      '| [Map reading](demo/answer.html) | Solution |',
      '| [Hidden](hidden/page.html) | Map reading |',
    ].join('\n'),
    [page]: source, [key]: '<body>key', [directory + '/manifest.json']: '{}',
  })) {
    await writeFile(join(root, path), content);
    files.push({path, bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex')});
  }
  await writeFile(join(root, 'agent-kit.json'), JSON.stringify({revision: 'demo', files}));
  const {lookup} = await kitIndex({root, revision: 'demo'});
  const overview = await lookup({overview: true});
  assert.equal(overview.referenceTotal, 2);
  assert.deepEqual(overview.references[0].previewPaths, [directory]);
  assert.equal(overview.reading, undefined);
  assert.ok(!JSON.stringify(overview).includes('xxxx'));
  const search = await lookup({query: 'MAP reading'});
  assert.deepEqual(search.paths, [page]);
  assert.deepEqual(search.references.map(entry => entry.line), [2, 1]);
  assert.deepEqual((await lookup({overview: true, query: 'reading routes'})).references, [overview.references[0]]);
  assert.deepEqual((await lookup({overview: true, line: 2})).references, [overview.references[1]]);
  assert.equal((await lookup({overview: true, query: 'reading missing'})).referenceTotal, 0);
  const {sections: [start, answer]} = await lookup({paths: [page, key], query: '<body'});
  assert.equal(answer.text, '<body>key');
  assert.equal(start.text.length, 2400);
  const rest = await lookup({paths: [page], offset: start.nextOffset});
  assert.equal(start.text + rest.sections[0].text, source.slice(source.indexOf('<BODY>')));
  assert.equal((await lookup({paths: [key], query: 'missing'})).sections[0].found, false);
  await assert.rejects(lookup({paths: [page, '../secret']}), /Auswahl/);
  await assert.rejects(lookup({paths: Array(7).fill(key)}), /sechs/);
  await assert.rejects(lookup({paths: [page], offset: -1}), /Ungültig/);
  await writeFile(join(root, page), 'changed');
  await assert.rejects(lookup({paths: [key, page]}), /verändert/);
});

test('overview and related search use curated rows only, first pages stay verified and ordered', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kit-previews-'));
  t.after(() => rm(root, {force:true, recursive:true}));
  const files = [];
  const base = 'docs/agent-references/';
  const rows = ['| [Physik](fahrzeit/index.html) | Rechnen · Skizze und gestufte Hilfen |',
    '| [Biologie](wort/index.html) | Kreuzworträtsel · Pfeilnavigation |'];
  for (const [name, data] of Object.entries({
    'README.md': rows.join('\n'), 'fahrzeit/index.html':'example', 'wort/index.html':'example',
    'fahrzeit/manifest.json':'{}', 'wort/manifest.json':'{}',
    'previews/fahrzeit.png':'one', 'previews/wort.png':'two', 'previews/other.png':'hidden',
  })) {
    const path = base + name;
    await mkdir(dirname(join(root, path)), {recursive:true});
    await writeFile(join(root, path), data);
    files.push({path, bytes:data.length, sha256:createHash('sha256').update(data).digest('hex')});
  }
  await writeFile(join(root, 'agent-kit.json'), JSON.stringify({revision:'demo',files}));
  const index = await kitIndex({root, revision:'demo'});
  assert.deepEqual((await index.lookup({overview:true})).references.map(row => row.summary),
    ['Physik · Rechnen · Skizze und gestufte Hilfen', 'Biologie · Kreuzworträtsel · Pfeilnavigation']);
  for (const query of ['Zeit berechnen','Physik Arbeitsblatt','Rechenweg mit visueller Unterstützung']) {
    const result = await index.lookup({query, overview:true});
    assert.equal(result.referenceTotal, 1);
    assert.ok(result.references[0].relatedBy.length);
    assert.equal(result.references[0].line, 1);
  }
  assert.equal((await index.lookup({query:'Tastatur Rätsel',overview:true})).references[0].line, 2);
  const transfer = await index.lookup({query:'Physik Kreuzworträtsel',overview:true});
  assert.equal(transfer.referenceTotal, 1);
  assert.equal(transfer.references[0].line, 2);
  assert.match(transfer.references[0].relatedBy.at(-1), /Fachübergreifende Anregung/);
  assert.equal((await index.lookup({query:'Physik unbekannt',overview:true})).referenceTotal, 0);
  assert.equal((await index.lookup({query:'Zeitachse',overview:true})).referenceTotal, 0);
  const a = base+'fahrzeit', b = base+'wort';
  assert.deepEqual(await index.previews([b,a]), ['data:image/png;base64,dHdv','data:image/png;base64,b25l']);
  for (const paths of [[],[a,a],[base+'other'],['../secret'],[a,b,'x','y','z']]) await assert.rejects(index.previews(paths));
  await writeFile(join(root,base+'previews/wort.png'),'changed');
  await assert.rejects(index.previews([b]), /verändert/);
});

test('film stills use only curated scripts and verified images, in caller order', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kit-frames-'));
  t.after(() => rm(root, {force:true, recursive:true}));
  const film = 'docs/agent-video/examples/demo.js';
  const page = 'docs/agent-references/quiz';
  const png = 'docs/agent-video/previews/demo.png';
  const files = [];
  for (const [path, content] of Object.entries({
    'docs/agent-references/README.md': '| [Film](../agent-video/examples/demo.js) | Motion |\n| [Quiz](quiz/index.html) | Practice |',
    [film]: 'scene', [png]: 'frame', 'docs/agent-video/examples/unlisted.js': 'other',
    [page+'/manifest.json']: '{}', [page+'/index.html']: 'task', 'docs/agent-references/previews/quiz.png': 'page',
  })) {
    await mkdir(dirname(join(root, path)), {recursive:true});
    await writeFile(join(root, path), content);
    files.push({path, bytes:Buffer.byteLength(content), sha256:createHash('sha256').update(content).digest('hex')});
  }
  await writeFile(join(root, 'agent-kit.json'), JSON.stringify({revision:'demo', files}));
  const index = await kitIndex({root, revision:'demo'});
  const result = await index.lookup({overview:true, query:'Motion'});
  assert.deepEqual(result.references[0].previewPaths, [film]);
  assert.deepEqual(await index.previews([film, page]), ['frame','page'].map(x => 'data:image/png;base64,'+Buffer.from(x).toString('base64')));
  await assert.rejects(index.previews(['docs/agent-video/examples/unlisted.js']), /Unbekannte/);
  await writeFile(join(root, png), 'changed');
  await assert.rejects(index.previews([film]), /verändert/);
});
