import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, isAbsolute, join} from 'node:path';
import test from 'node:test';
import {copyMaterialSource} from './workspace-material.mjs';
import {
  bindWorksheetProofs, describeStoredProofs, preserveWorksheetProofs,
  verifyWorksheetProofs, viewWorksheetProof, worksheetPreview, worksheetProofReply,
} from './worksheet-proofs.mjs';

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

test('reuse requires intact proof files even for pages outside the automatic preview', async t => {
  const options = await setup(t, [2, 1]);
  const proofs = await bindWorksheetProofs(options);
  await verifyWorksheetProofs(proofs);
  await writeFile(join(options.assets, 'worksheet-print-2.png'), red);
  await assert.rejects(verifyWorksheetProofs(proofs), /Prüfbild fehlt oder wurde verändert/);
});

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
    assert.deepEqual(attached, [green, blue, red, red].map(inputImage));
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
  assert.deepEqual(attached, [green, red, red].map(inputImage));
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

async function offer(t, options, proofs, previewBytes) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-worksheet-proof-offer-')));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const files = [];
  for (const [index, path] of options.sources.entries()) {
    const name = `offered-${basename(path)}`;
    const version = await copyMaterialSource({
      sourceRoot: options.workspace, sourcePath: basename(path), destinationRoot: directory, packageFolder: true,
    });
    await rename(join(directory, basename(path)), join(directory, name));
    assert.equal(version, options.versions[index]);
    files.push({name, version, packageFolder: true});
  }
  const previewName = basename(worksheetPreview(proofs).path);
  if (previewBytes) await writeFile(join(directory, previewName), previewBytes);
  return {directory, files, previewName, proofs};
}

test('preserves the original numbered views and reuses a byte-matching private preview', async t => {
  const options = await setup(t, [2, 1]);
  const proofs = await bindWorksheetProofs(options);
  const request = await offer(t, options, proofs, blue);
  // The byte-matching offer preview suffices even after its staging file is gone.
  await rm(join(options.workspace, worksheetPreview(proofs).path));
  const stored = JSON.parse(JSON.stringify(await preserveWorksheetProofs(request)));
  assert.equal(stored.id, proofs.id);
  assert.equal(stored.workspace, undefined);
  assert.deepEqual(stored.members.map(({source, version}) => [source, version]),
    request.files.map(({name, version}) => [name, version]));
  const firstPrint = stored.members[0].images.find(image => image.kind === 'print' && image.page === 1);
  assert.equal(firstPrint.path, request.previewName);
  for (const {images} of stored.members) assert.ok(images.every(({path}) => !isAbsolute(path)));
  assert.equal((await readdir(request.directory)).filter(name => name.startsWith('worksheet-proofs-')).length, 1);
  assert.ok(!JSON.stringify(stored).includes(options.workspace));
  assert.ok(!JSON.stringify(stored).includes(request.directory));

  await rm(options.workspace, {recursive: true});
  assert.deepEqual(describeStoredProofs(stored), {
    proofId: proofs.id,
    pages: [
      {page: 'worksheet-screen', number: 1}, {page: 'worksheet-screen', number: 2},
      {page: 'worksheet-print', number: 1}, {page: 'worksheet-print', number: 2},
      {page: 'worksheet-filled', number: 1}, {page: 'worksheet-filled', number: 2},
      {page: 'solution-screen', number: 1}, {page: 'solution-print', number: 1},
    ],
  });
  const reopened = {...stored, workspace: request.directory};
  assert.deepEqual(await viewWorksheetProof(reopened, {page: 'worksheet-print', number: 2, proofId: proofs.id}), [inputImage(blue)]);
  assert.deepEqual(await viewWorksheetProof(reopened, {page: 'worksheet-filled', number: 2}), [inputImage(green)]);
  assert.deepEqual(await viewWorksheetProof(reopened, {page: 'solution-print'}), [inputImage(red)]);
  await writeFile(join(request.directory, firstPrint.path), red);
  await assert.rejects(viewWorksheetProof(reopened, {page: 'worksheet-print'}), /Prüfbild .* verändert/);
});

test('keeps a different private preview independent of the verified proof set', async t => {
  const options = await setup(t);
  const proofs = await bindWorksheetProofs(options);
  const request = await offer(t, options, proofs, red);
  const stored = await preserveWorksheetProofs(request);
  const print = stored.members[0].images.find(image => image.kind === 'print');
  assert.notEqual(print.path, request.previewName);
  assert.deepEqual(await readFile(join(request.directory, request.previewName)), red);
  assert.deepEqual(await viewWorksheetProof({...stored, workspace: request.directory}, {page: 'worksheet-print'}), [inputImage(blue)]);
});

test('keeps frozen HTML and preview after rejecting missing, swapped, or mismatched proof content', async t => {
  const options = await setup(t, [2, 1]);
  const proofs = await bindWorksheetProofs(options);
  const request = await offer(t, options, proofs, blue);
  const original = (await readdir(request.directory)).sort();
  const solution = join(options.assets, 'solution-print-1.png');
  await rm(solution);
  assert.equal(await preserveWorksheetProofs(request), undefined);
  assert.deepEqual((await readdir(request.directory)).sort(), original);
  await writeFile(solution, blue);
  assert.equal(await preserveWorksheetProofs(request), undefined);
  assert.deepEqual((await readdir(request.directory)).sort(), original);
  await writeFile(solution, red);

  const incomplete = structuredClone(proofs);
  incomplete.members[0].images = incomplete.members[0].images.filter(image => image.kind !== 'screen' || image.page !== 2);
  assert.equal(await preserveWorksheetProofs({...request, proofs: incomplete}), undefined);
  assert.equal(await preserveWorksheetProofs({...request, files: [...request.files].reverse()}), undefined);
  const frozenAsset = join(request.directory, request.files[1].name, 'illustration.png');
  await writeFile(frozenAsset, green);
  assert.equal(await preserveWorksheetProofs(request), undefined);
  assert.deepEqual(await readFile(join(request.directory, request.previewName)), blue);
  assert.deepEqual((await readdir(request.directory)).sort(), original);
  assert.equal(describeStoredProofs(undefined), undefined);
});

test('bounds the aggregate proof copy to 32 MiB and cleans up the attempted copy', async t => {
  const options = await setup(t);
  // Each PNG is below the per-image limit. Five 7 MiB text chunks exceed the offer budget together.
  const large = Buffer.concat([blue.subarray(0, -12), Buffer.from('0070000874455874436f6d6d656e7400', 'hex'),
    Buffer.alloc(7 * 1024 * 1024, 'a'), Buffer.from('2e185628', 'hex'), blue.subarray(-12)]);
  for (const {images} of options.reports) {
    for (const {file} of images) await writeFile(join(options.assets, file), large);
  }
  const proofs = await bindWorksheetProofs(options);
  const request = await offer(t, options, proofs, large);
  const original = (await readdir(request.directory)).sort();
  assert.equal(await preserveWorksheetProofs(request), undefined);
  assert.deepEqual((await readdir(request.directory)).sort(), original);
  assert.deepEqual(await readFile(join(request.directory, request.previewName)), large);
});

test('propagates cancellation of proof preservation', async t => {
  const options = await setup(t);
  const proofs = await bindWorksheetProofs(options);
  const request = await offer(t, options, proofs);
  await assert.rejects(preserveWorksheetProofs({...request, signal: AbortSignal.abort()}), {name: 'AbortError'});
  assert.equal((await readdir(request.directory)).length, 2);
});

test('combines only verified pages and crops without re-rendering', {skip: process.platform !== 'darwin'}, async t => {
  const options = await setup(t, [2,1]);
  const proofs = await bindWorksheetProofs(options);
  const args = {page:'worksheet-print',additional:[{page:'worksheet-filled',number:2},{page:'solution-screen'}]};
  const [grid] = await viewWorksheetProof(proofs,args);
  assert.equal(grid.type, 'inputImage');
  assert.deepEqual(await viewWorksheetProof(proofs,{...args,number:1}), [grid]);
  await assert.rejects(viewWorksheetProof(proofs,{...args,additional:Array(4).fill(args.additional[0])}), /vier Ansichten/);
  const next = await bindWorksheetProofs(options);
  assert.equal((await viewWorksheetProof(next,args))[0].type,'inputImage');
  const bytes = Buffer.from(grid.imageUrl.split(',')[1],'base64');
  assert.equal(bytes.readUInt32BE(16),1080);
  assert.equal(bytes.readUInt32BE(20),1360);
  const crop = {x:0,y:0,width:1,height:1};
  const [detail] = await viewWorksheetProof(proofs,{page:'worksheet-print',crop});
  assert.equal(Buffer.from(detail.imageUrl.split(',')[1],'base64').readUInt32BE(16),1);
  await assert.rejects(viewWorksheetProof(proofs,{...args,crop}),/Ausschnitt/);
  await writeFile(join(options.assets,'solution-screen-1.png'),green);
  await assert.rejects(viewWorksheetProof(next,args),/verändert/);
});

test('the first filled screen replaces a redundant blank preview without hiding the blank original', async t => {
  const proofs = await bindWorksheetProofs(await setup(t, [1,1]));
  const [summary, screen, print] = await worksheetProofReply(proofs);
  assert.match(summary.text, /Testantworten 1/);
  assert.deepEqual(screen, inputImage(green));
  assert.deepEqual(print, inputImage(blue));
  assert.deepEqual(await viewWorksheetProof(proofs, {page:'worksheet-screen'}), [inputImage(blue)]);
});

test('flagged views use existing slots and leave the archive cover unchanged', async t => {
  const options = await setup(t, [2,1]);
  for (const image of options.reports[0].images) {
    if (image.page === 2 && image.kind !== 'screen') image.attention = true;
  }
  const proofs = await bindWorksheetProofs(options);
  const [summary, ...attached] = await worksheetProofReply(proofs);
  assert.equal(attached.length, 4);
  assert.deepEqual(attached[0], inputImage(green));
  assert.match(summary.text, /Testantworten 2.*A4-Druck 2/);
  assert.equal(worksheetPreview(proofs).path, 'proof/worksheet-print-1.png');
});
