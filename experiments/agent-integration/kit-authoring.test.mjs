import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createKitAuthoring} from './kit-authoring.mjs';
import {materialVersion} from './workspace-material.mjs';

test('reads only indexed Kit documents and checks their bytes before giving them to the agent', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tafelraum-kit-read-'));
  try {
    const bytes = 'Canonical synthetic kit instructions.';
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    await writeFile(join(root, 'README.md'), bytes);
    await writeFile(join(root, 'agent-kit.json'), JSON.stringify({
      revision: 'synthetic', files: [{path: 'README.md', bytes: bytes.length, sha256}],
    }));
    const provider = await createKitAuthoring({kit: {root, revision: 'synthetic'}});
    await assert.rejects(() => provider.call('read_kit', {paths: ['../other.md']}), /freigegebenen Auswahl/);
    await assert.rejects(() => provider.call('read_kit', {paths: ['README.md', 'missing.md']}));
    assert.deepEqual(provider.evidence().filesRead, []);
    const [{text}] = await provider.call('read_kit', {paths: ['README.md']});
    assert.match(text, /Canonical synthetic kit instructions/);
    assert.deepEqual(provider.evidence().filesRead, ['README.md']);
    await writeFile(join(root, 'README.md'), 'Changed on disk');
    await assert.rejects(() => provider.call('read_kit', {paths: ['README.md']}), /verändert/);
    await assert.rejects(() => provider.call('place_worksheet', {}), /kein geprüfter Entwurf/);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test('revises only unique text of the latest confirmed pair in the active lesson and rechecks both pages', {timeout: 60_000}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-kit-revision-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const reference = 'docs/agent-references/synthetic/layout.html';
  const bytes = '<p>Beispiel für beschriftete Schreibflächen.</p>';
  const revision = 'synthetic';
  await Promise.all([
    mkdir(join(root, dirname(reference)), {recursive: true}),
    mkdir(join(root, 'scripts')),
  ]);
  const checker = fileURLToPath(new URL('../../scripts/check-interactive-material.mjs', import.meta.url));
  await Promise.all([
    symlink(checker, join(root, 'scripts/check-interactive-material.mjs')),
    writeFile(join(root, reference), bytes),
    writeFile(join(root, 'agent-kit.json'), JSON.stringify({
      revision, files: [{path: reference, bytes: Buffer.byteLength(bytes), sha256: createHash('sha256').update(bytes).digest('hex')}],
    })),
  ]);

  const worksheetHistory = new Map();
  const active = {ready: true, id: 'synthetic-lesson'};
  const materials = [];
  const archiveRoot = join(root, 'archive');
  const basis = {archivePath: 'lesson/material', scope: 'lesson'};
  await mkdir(join(archiveRoot, basis.archivePath, 'interaktiv'), {recursive: true});
  const placements = [];
  let interruptedPlacement;
  let interruptNextPlacement = false;
  const lessons = {
    context: async () => ({...active}),
    archiveCommand: async (action, options) => {
      assert.equal(options.lesson, active.id);
      if (action === 'resolve') return {archiveRoot, lesson: {id: active.id}};
      assert.equal(action, 'materials');
      return {lessonId: active.id, basis, materials: active.id === 'synthetic-lesson' ? materials : []};
    },
    beginWork: async () => ({lesson: active.id, close: async () => {}}),
    async place({authored, phase, revision}) {
      assert.equal(phase.lesson, active.id);
      const installed = authored.map(source => ({path: 'interaktiv/' + basename(source)}));
      for (const [index, {path}] of installed.entries()) {
        if (materials.some(item => item.path === path)) continue;
        const {id, title: name} = JSON.parse(await readFile(join(authored[index], 'manifest.json'), 'utf8'));
        await cp(authored[index], join(archiveRoot, basis.archivePath, path), {recursive: true});
        materials.push({kind: 'interactive', path, id, name});
      }
      if (interruptNextPlacement) {
        interruptNextPlacement = false;
        interruptedPlacement = authored;
        throw Error('Synthetischer Canvas-Speicherfehler nach der Installation.');
      }
      placements.push({authored, revision, installed});
      return {installed, persisted: true};
    },
  };
  const options = {kit: {root, revision, nodeBinary: process.execPath}, workspace: root, lessons, navigation: true, worksheetHistory};
  const first = await createKitAuthoring(options);
  const title = 'Messungen vergleichen';
  const page = body => '<!doctype html><html lang="de"><head><meta charset="utf-8"><title>' + title
    + '</title><link rel="stylesheet" href="style.css"></head><body><main data-tafelraum-page><h1>' + title
    + '</h1><p>Vergleiche die Messwerte.</p><p>Wiederholung</p><p>Wiederholung</p><p>Ort &amp; Zeit</p>'
    + body + '</main></body></html>';
  const worksheetHtml = page('<label for="observation">Beobachtung</label><textarea id="observation" name="observation"></textarea>'
    + '<label for="reason">Begründung</label><textarea id="reason" name="reason"></textarea>');
  const solutionHtml = page('<p>Der Asphalt war am wärmsten.</p>');
  const css = '@page{size:A4 portrait;margin:15mm}body{margin:0;color:#111;background:#fff}'
    + 'main{padding:15mm;min-height:297mm;box-sizing:border-box}'
    + 'textarea{display:block;width:90%;height:28mm}@media print{main{padding:0;min-height:0}}';
  await assert.rejects(() => first.call('read_worksheet_source', {}), /kein vollständiges/);
  await first.call('read_kit', {paths: [reference]});
  await first.call('begin_worksheet', {});
  const initialDraft = {
    title, solutionTitle: 'Lösung · ' + title, worksheetHtml, solutionHtml, css, revision: false,
    references: [{path: reference, adaptation: 'Beschriftete Eingabefelder.'}],
  };
  const initialProof = await first.call('stage_worksheet', initialDraft);
  await assert.rejects(first.releaseEmptyWorksheet(active.id), /Arbeitsblattentwurf/);
  assert.deepEqual(await first.call('view_proof', {page: 'solution-print'}), [initialProof[4]]);
  const repeated = await first.call('stage_worksheet', initialDraft);
  assert.match(repeated[0].text, /bereits geprüft/);
  assert.equal(repeated.length, 1);
  assert.equal(initialProof.filter(item => item.type === 'inputImage').length, 4);
  assert.equal(worksheetHistory.size, 0);
  await first.call('place_worksheet', {});

  const next = await createKitAuthoring(options);
  const [sheet, solution] = worksheetHistory.get(active.id).installed;
  assert.match(sheet.materialVersion, /^h:[a-f0-9]{64}$/);
  assert.notEqual(sheet.materialVersion, solution.materialVersion);
  for (const [index, proof] of [sheet, solution].entries()) {
    assert.equal(proof.materialVersion, await materialVersion(archiveRoot, basis.archivePath, materials[index], true));
  }
  assert.deepEqual(await next.call('view_proof', {page: 'worksheet-screen'}), [initialProof[1]]);
  await assert.rejects(next.call('view_proof', {page: '../other'}));
  const readSource = async () => JSON.parse((await next.call('read_worksheet_source', {}))[0].text);
  const source = await readSource();
  assert.equal(source.sourceId, placements[0].installed[0].path);
  assert.equal(source.worksheet.html, worksheetHtml);
  assert.equal(source.solution.html, solutionHtml);
  const fresh = await createKitAuthoring({...options, worksheetHistory: undefined});
  const recoveredSource = async (args = {}) => JSON.parse((await fresh.call('read_worksheet_source', args))[0].text);
  assert.deepEqual(await recoveredSource(), source);
  const edit = (find, replace, target = 'worksheet') => ({target, find, replace});
  const recoveredProof = await fresh.call('revise_worksheet', {
    sourceId: source.sourceId, edits: [edit('Vergleiche die Messwerte.', 'Vergleiche die Messorte.')],
  });
  assert.equal(recoveredProof.filter(item => item.type === 'inputImage').length, 4);
  assert.deepEqual(fresh.evidence().references, []);
  const originalIndex = join(archiveRoot, basis.archivePath, source.sourceId, 'index.html');
  await writeFile(originalIndex, worksheetHtml.replace('Ort &amp; Zeit', 'Ort und Zeit'));
  await assert.rejects(() => fresh.call('place_worksheet', {}), /Quelle.*geändert/);
  await writeFile(originalIndex, worksheetHtml);
  await fresh.close();
  const revise = (...edits) => next.call('revise_worksheet', {sourceId: source.sourceId, edits});
  await assert.rejects(() => revise(edit('Wiederholung', 'Neu')), /genau einmal/);
  await assert.rejects(() => revise(edit('Unbekannt', 'Neu')), /genau einmal/);
  await assert.rejects(() => revise(edit('Vergleiche die Messwerte.', 'Neu'), edit('die Messwerte', 'Werte')), /überschneiden/);
  await assert.rejects(() => revise(edit('name="reason"', 'Neu')), /Textknotens/);
  await assert.rejects(() => revise(edit('amp;', 'Neu')), /Textknotens/);
  await assert.rejects(() => next.call('place_worksheet', {}), /kein geprüfter Entwurf/);
  const proof = await revise(
    edit('Vergleiche die Messwerte.', 'Prüfe, ob 18 < 29 & begründe.'),
    edit('Der Asphalt war am wärmsten.', 'Der Asphalt hatte den höchsten Messwert.', 'solution'),
  );
  assert.equal(proof.filter(item => item.type === 'inputImage').length, 4);
  assert.deepEqual(next.evidence().filesRead, [reference]);
  assert.equal((await readSource()).sourceId, source.sourceId);
  active.id = 'other-lesson';
  await assert.rejects(readSource, /kein vollständiges/);
  await assert.rejects(() => next.call('place_worksheet', {}), /zuletzt bestätigte/);
  assert.equal(placements.length, 1);
  active.id = 'synthetic-lesson';
  interruptNextPlacement = true;
  await assert.rejects(() => next.call('place_worksheet', {}), /Canvas-Speicherfehler/);
  assert.equal((await readSource()).sourceId, source.sourceId);
  await next.call('place_worksheet', {});

  assert.equal(placements.length, 2);
  const [original, revised] = placements;
  assert.equal(original.revision, false);
  assert.equal(revised.revision, true);
  assert.deepEqual(revised.authored, interruptedPlacement);
  assert.equal(materials.length, 4);
  await assert.rejects(() => next.call('place_worksheet', {}), /kein geprüfter Entwurf/);
  assert.ok(revised.installed.every(({path}) => !original.installed.some(item => item.path === path)));
  assert.equal(await readFile(join(original.authored[0], 'index.html'), 'utf8'), worksheetHtml);
  assert.equal(await readFile(join(original.authored[1], 'index.html'), 'utf8'), solutionHtml);
  assert.equal(await readFile(join(revised.authored[0], 'index.html'), 'utf8'),
    worksheetHtml.replace('Vergleiche die Messwerte.', 'Prüfe, ob 18 &lt; 29 &amp; begründe.'));
  assert.equal(await readFile(join(revised.authored[1], 'index.html'), 'utf8'),
    solutionHtml.replace('Der Asphalt war am wärmsten.', 'Der Asphalt hatte den höchsten Messwert.'));
  for (const path of revised.authored) assert.equal(await readFile(join(path, 'style.css'), 'utf8'), css);
  assert.equal((await readSource()).sourceId, revised.installed[0].path);
  await assert.rejects(() => revise(edit('Beobachtung', 'Text')), /zuletzt bestätigte/);
  const choices = await recoveredSource();
  assert.deepEqual(new Set(choices.candidates.map(item => item.sourceId)), new Set([source.sourceId, revised.installed[0].path]));
  assert.deepEqual(await recoveredSource({sourceId: source.sourceId}), source);
  await fresh.call('revise_worksheet', {
    sourceId: source.sourceId, edits: [edit('Vergleiche die Messwerte.', 'Vergleiche die Messorte.')],
  });
  await fresh.call('place_worksheet', {});
  assert.equal(placements.length, 3);
  assert.equal(await readFile(join(placements[2].authored[0], 'index.html'), 'utf8'),
    worksheetHtml.replace('Vergleiche die Messwerte.', 'Vergleiche die Messorte.'));
  assert.equal(await readFile(join(placements[2].authored[1], 'index.html'), 'utf8'), solutionHtml);
  assert.equal(await readFile(originalIndex, 'utf8'), worksheetHtml);
  await assert.rejects(() => recoveredSource({sourceId: source.solution.path}), /Arbeitsblattpaar/);
  const originalCss = join(archiveRoot, basis.archivePath, source.sourceId, 'style.css');
  await rm(originalCss);
  await symlink(join(original.authored[0], 'style.css'), originalCss);
  await assert.rejects(() => recoveredSource({sourceId: source.sourceId}), /Links/);
  materials.splice(materials.findIndex(item => item.path === revised.installed[1].path), 1);
  await assert.rejects(readSource, /nicht mehr vollständig/);
  await first.close();
  await next.close();
});
