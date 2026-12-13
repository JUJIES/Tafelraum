import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {appDependency} from './host-layout.mjs';
import {createKitAuthoring} from './kit-authoring.mjs';
import {withStudioTools} from './studio.mjs';

const {PNG} = await import(appDependency('pngjs/lib/png.js'));

async function setup(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-qr-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const workspace = join(root, 'scratch');
  const staging = join(root, 'staging');
  await Promise.all([mkdir(workspace), mkdir(staging)]);
  const studio = withStudioTools({}, {}, {}, workspace, undefined, {attachmentStaging: staging});
  const signal = AbortSignal.timeout(45_000);
  async function run(tool, args, adapter = studio) {
    const [result] = await adapter.call(tool, args, signal);
    return JSON.parse(result.text);
  }
  return {root, workspace, staging, studio, signal, run};
}

test('QR tools round-trip exact UTF-8 locally and find multiple codes without exposing contents in diagnostics', async t => {
  const {workspace, staging, studio, run} = await setup(t);
  const text = ' Grüße aus Hawaiʻi 🌺\nhttps://example.invalid/a?b=1&c=2 ';
  const first = await run('generate_qr_code', {text});
  const second = await run('generate_qr_code', {text: 'Zweite Station'});
  assert.notEqual(first.path, second.path);
  const codes = await run('read_qr_code', {path: first.path});
  assert.equal(codes.codes[0].text, text);
  assert.equal(codes.width, first.width);
  assert.equal(codes.height, first.height);
  assert.doesNotMatch(JSON.stringify(studio.toolCalls), /Hawaiʻi|example.invalid|media-/);
  const page = new PNG({width: 1280, height: 900});
  page.data.fill(255);
  for (const [file, x] of [[first, 30], [second, 840]]) {
    const image = PNG.sync.read(await readFile(join(workspace, file.path)));
    PNG.bitblt(image, page, 0, 0, image.width, image.height, x, 40);
  }
  await writeFile(join(workspace, 'stations.png'), PNG.sync.write(page));
  const result = await run('read_qr_code', {path: 'stations.png'});
  assert.deepEqual(result.codes.sort((a, b) => a.left - b.left).map(item => item.text), [text, 'Zweite Station']);
  assert.deepEqual(await readdir(staging), []);
});

test('QR inputs cannot select a destination, leave scratch, mix sources or inflate oversized images', async t => {
  const {workspace, staging, studio, run} = await setup(t);
  for (const args of [{text: ''}, {text: 'x'.repeat(2332)}, {text: 'data', path: 'overwrite.png'}]) {
    await assert.rejects(run('generate_qr_code', args));
  }
  await assert.rejects(studio.call('generate_qr_code', {text: 'x'}, AbortSignal.abort()), {name: 'AbortError'});
  assert.deepEqual(await readdir(workspace), []);
  const png = PNG.sync.write(new PNG({width: 90, height: 120, fill: true}));
  await writeFile(join(workspace, 'blank.png'), png);
  assert.deepEqual((await run('read_qr_code', {path: 'blank.png'})).codes, []);
  await symlink(join(workspace, 'blank.png'), join(workspace, 'link.png'));
  for (const args of [{path: '../other'}, {path: 'link.png'}, {path: 'blank.png', page: 'worksheet-print'}, {}]) {
    await assert.rejects(run('read_qr_code', args));
  }
  png.writeUInt32BE(0xffffffff, 16);
  await writeFile(join(workspace, 'huge.png'), png);
  await assert.rejects(run('read_qr_code', {path: 'huge.png'}), /PNG/);
  assert.deepEqual(await readdir(staging), []);
});

test('a real checked worksheet decodes in screen and print proofs through the protected view_proof route', {timeout: 60_000}, async t => {
  const {root, workspace, staging, signal, run} = await setup(t);
  const text = 'https://example.invalid/station/7';
  const qr = await run('generate_qr_code', {text});
  await mkdir(join(root, 'scripts'));
  await writeFile(join(root, 'agent-kit.json'), JSON.stringify({revision: 'synthetic', files: []}));
  await symlink(fileURLToPath(new URL('../../scripts/check-interactive-material.mjs', import.meta.url)),
    join(root, 'scripts/check-interactive-material.mjs'));
  for (const id of ['sheet', 'key']) {
    const dir = join(workspace, id);
    await mkdir(dir);
    await cp(join(workspace, qr.path), join(dir, 'code.png'));
    await writeFile(join(dir, 'manifest.json'), JSON.stringify({
      format: 'tafelraum-interactive-html', schemaVersion: 1, title: id, id, entry: 'index.html',
      print: {entry: 'index.html', page: 'A4', orientation: 'portrait', mode: 'template', layout: 'shared-pages'},
    }));
    const answer = id === 'sheet' ? '<label for="reason">Antwort</label><textarea id="reason" name="reason"></textarea>' : '<p>Beispielantwort.</p>';
    await writeFile(join(dir, 'index.html'), '<!doctype html><html lang="de"><head><meta charset="utf-8"><title>' + id
      + '</title><link rel="stylesheet" href="style.css"></head><body><main data-tafelraum-page><h1>Station 7</h1>'
      + '<p><img width="160" height="160" alt="Station 7" src="code.png"></p>' + answer + '</main></body></html>');
    await writeFile(join(dir, 'style.css'), '@page{size:A4 portrait;margin:15mm}body{margin:0;color:#111;background:#fff}'
      + 'main{padding:15mm;min-height:297mm;box-sizing:border-box}textarea{display:block;width:90%;height:28mm}@media print{main{padding:0;min-height:0}}');
  }
  const lessons = {context: async () => ({ready: false})};
  const author = await createKitAuthoring({kit: {root, revision: 'synthetic', nodeBinary: process.execPath}, workspace: staging,
    sourceWorkspace: workspace, lessons, allowPrivateDraft: true, navigation: true});
  t.after(() => author.close());
  const studio = withStudioTools(author, lessons, {}, workspace, undefined, {personal: true, workMode: 'draft', offerMaterial() {}});
  const stage = studio.call('stage_worksheet_pair', {worksheetPath: 'sheet', solutionPath: 'key', revision: false}, signal);
  const [_, print] = await Promise.all([stage, run('read_qr_code', {page: 'worksheet-print'}, studio)]);
  assert.deepEqual(print.codes.map(item => item.text), [text]);
  const {proofs} = await author.worksheetOffer();
  const args = {page: 'solution-screen', proofId: proofs.id};
  assert.equal((await run('read_qr_code', args, studio)).codes[0].text, text);
  await assert.rejects(run('read_qr_code', {...args, proofId: 'stale'}, studio), /Prüffassung/);
  const image = proofs.members[1].images.find(item => item.kind === 'screen');
  await writeFile(join(staging, image.path), 'changed');
  await assert.rejects(run('read_qr_code', args, studio), /verändert/);
});
