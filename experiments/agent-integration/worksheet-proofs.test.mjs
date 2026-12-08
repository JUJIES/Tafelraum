import assert from 'node:assert/strict';
import {mkdir, mkdtemp, realpath, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, join} from 'node:path';
import test from 'node:test';
import {copyMaterialSource} from './workspace-material.mjs';
import {bindWorksheetProofs, viewWorksheetProof, worksheetPreview, worksheetProofReply} from './worksheet-proofs.mjs';

const blue = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQEfkKAAFdAR7yRzTpAAAAAElFTkSuQmCC', 'base64');
const green = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQeSYCAAIgAQ9kvQo5AAAAAElFTkSuQmCC', 'base64');
const red = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4KiICAAMfAR43jhzGAAAAAElFTkSuQmCC', 'base64');

function inputImage(bytes) {
  return {type: 'inputImage', imageUrl: 'data:image/png;base64,' + bytes.toString('base64')};
}

async function setup(t, counts = [1, 1]) {
  const workspace = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-worksheet-proofs-')));
  t.after(() => rm(workspace, {recursive: true, force: true}));
  const assets = join(workspace, 'proof');
  await mkdir(assets);
  const versions = [];
  const sources = [];
  const reports = [];
  for (const [index, role] of ['worksheet', 'solution'].entries()) {
    const source = join(workspace, role);
    await mkdir(source);
    await writeFile(join(source, 'index.html'), `<p>${role}</p>`);
    await writeFile(join(source, 'illustration.png'), blue);
    sources.push(source);
    versions.push(await copyMaterialSource({
      sourceRoot: workspace, sourcePath: role, destinationRoot: '', packageFolder: true,
    }));
    const count = counts[index];
    const images = [];
    for (const kind of (index === 0 ? ['screen', 'print', 'filled'] : ['screen', 'print'])) {
      for (let page = 1; page <= count; page += 1) {
        const file = `${role}-${kind}-${page}.png`;
        const bytes = kind === 'filled' ? green : index === 0 ? blue : red;
        await writeFile(join(assets, file), bytes);
        images.push({kind, page, file});
      }
    }
    reports.push({plannedPages: count, actualPages: count, notes: [], images});
  }
  return {workspace, assets, sources, versions, reports};
}

for (const counts of [[2, 1], [1, 2]]) {
  test(`reopens the numbered ${counts.join('+')} role-specific views after serialization`, async t => {
    const options = await setup(t, counts);
    const proofs = await bindWorksheetProofs(options);
    const reopened = JSON.parse(JSON.stringify(proofs));
    const [summary, ...attached] = await worksheetProofReply(reopened);
    const longerRole = counts[0] === 2 ? 'worksheet' : 'solution';
    assert.match(summary.text, new RegExp(`A4-Druck 1, 2 \\(page: "${longerRole}-print"\\)`));
    assert.match(summary.text, new RegExp(proofs.id));
    assert.ok(!summary.text.includes(options.workspace));
    assert.ok(!summary.text.includes(options.versions[0]));
    assert.deepEqual(attached, [blue, blue, red, red].map(inputImage));
    assert.deepEqual(await viewWorksheetProof(reopened, {page: longerRole + '-print', number: 2, proofId: proofs.id}),
      [inputImage(counts[0] === 2 ? blue : red)]);
    assert.deepEqual(await viewWorksheetProof(reopened, {page: 'worksheet-filled'}), [inputImage(green)]);
    assert.deepEqual(await viewWorksheetProof(reopened, {page: 'solution-screen'}), [inputImage(red)]);
    await assert.rejects(viewWorksheetProof(reopened, {page: 'solution-filled'}), /kein Prüfbild/);
    await assert.rejects(viewWorksheetProof(reopened, {page: 'solution-print', number: 0}), /Seitennummer/);
    const newProofs = await bindWorksheetProofs(options);
    assert.notEqual(newProofs.id, proofs.id);
    await assert.rejects(viewWorksheetProof(newProofs, {page: 'worksheet-print', proofId: proofs.id}), /Prüffassung/);
  });
}

test('retains the original worksheet preview version when solution bytes replace its image', async t => {
  const options = await setup(t);
  const proofs = await bindWorksheetProofs(options);
  const preview = worksheetPreview(proofs);
  assert.deepEqual(preview, {
    root: options.workspace,
    path: join(basename(options.assets), 'worksheet-print-1.png'),
    version: await copyMaterialSource({
      sourceRoot: options.workspace, sourcePath: join(basename(options.assets), 'worksheet-print-1.png'), destinationRoot: '',
    }),
  });
  await writeFile(join(preview.root, preview.path), red);
  const changedVersion = await copyMaterialSource({sourceRoot: preview.root, sourcePath: preview.path, destinationRoot: ''});
  assert.notEqual(changedVersion, preview.version);
  assert.deepEqual(worksheetPreview(proofs), preview);
  await assert.rejects(viewWorksheetProof(proofs, {page: 'worksheet-print'}), /Prüfbild .* verändert/);
  await assert.rejects(worksheetProofReply(proofs), /Prüfbild .* verändert/);
  assert.deepEqual(await viewWorksheetProof(proofs, {page: 'solution-print'}), [inputImage(red)]);
});

test('rejects an asset edit during rendering and again after successful proof binding', async t => {
  const options = await setup(t);
  const illustration = join(options.sources[0], 'illustration.png');
  await writeFile(illustration, green);
  await assert.rejects(bindWorksheetProofs(options), /geprüfte Fassung .* geändert/);
  await writeFile(illustration, blue);
  const proofs = await bindWorksheetProofs(options);
  await writeFile(illustration, red);
  await assert.rejects(viewWorksheetProof(proofs, {page: 'worksheet-screen'}), /geprüfte Fassung .* geändert/);
  await assert.rejects(worksheetProofReply(proofs), /geprüfte Fassung .* geändert/);
});

test('indexes a large PNG and only includes it in an explicit single-page reply', async t => {
  const options = await setup(t);
  // A valid 300 KiB PNG text chunk makes the byte-budget test independent of a browser.
  const large = Buffer.concat([blue.subarray(0, -12), Buffer.from('0004b00874455874436f6d6d656e7400', 'hex'),
    Buffer.alloc(300 * 1024, 'a'), Buffer.from('bb54e05b', 'hex'), blue.subarray(-12)]);
  await writeFile(join(options.assets, 'worksheet-print-1.png'), large);
  const proofs = await bindWorksheetProofs(options);
  const [summary, ...attached] = await worksheetProofReply(proofs);
  assert.match(summary.text, /A4-Druck 1 \(page: "worksheet-print"\)/);
  assert.doesNotMatch(summary.text.split('\n').at(-2), /Arbeitsblatt A4-Druck 1/);
  assert.deepEqual(attached, [blue, red, red].map(inputImage));
  assert.deepEqual(await viewWorksheetProof(proofs, {page: 'worksheet-print'}), [inputImage(large)]);
});

test('rejects incomplete or ambiguous checker output and symlinked images', async t => {
  const options = await setup(t, [2, 1]);
  const report = options.reports[0];
  const images = report.images;
  report.images = images.filter(image => !(image.kind === 'print' && image.page === 2));
  await assert.rejects(bindWorksheetProofs(options), /keine vollständigen Druckbelege/);
  report.images = [...images, {...images[0], file: options.reports[1].images[0].file}];
  await assert.rejects(bindWorksheetProofs(options), /ungültige Bildzuordnung/);
  report.images = images;
  const print = join(options.assets, 'worksheet-print-1.png');
  await rm(print);
  await symlink('solution-print-1.png', print);
  await assert.rejects(bindWorksheetProofs(options), /Symbolische Links/);
  await rm(print);
  await writeFile(print, Buffer.from('not an image'));
  await assert.rejects(bindWorksheetProofs(options), /ungültiges PNG/);
});

test('aborts instead of returning images', async t => {
  const options = await setup(t);
  const proofs = await bindWorksheetProofs(options);
  const signal = AbortSignal.abort();
  await assert.rejects(viewWorksheetProof(proofs, {page: 'worksheet-print'}, signal), {name: 'AbortError'});
  await assert.rejects(worksheetProofReply(proofs, signal), {name: 'AbortError'});
  await assert.rejects(bindWorksheetProofs({...options, signal}), {name: 'AbortError'});
});
