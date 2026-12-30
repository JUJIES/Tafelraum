import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash, randomUUID} from 'node:crypto';
import {cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {authoringTools, createKitAuthoring} from './kit-authoring.mjs';
import {createMaterialResults} from './material-results.mjs';
import {copyMaterialSource, materialVersion} from './workspace-material.mjs';

function packageVersion(path) {
  return copyMaterialSource({sourceRoot: dirname(path), sourcePath: basename(path), destinationRoot: '', packageFolder: true});
}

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
  let handoffs = 0;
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
    async place({authored, versions, expectedLesson, revision, replaceElementId, expectedRevision, sourceMaterialPath}) {
      assert.equal(expectedLesson, active.id);
      handoffs++;
      assert.deepEqual(versions, await Promise.all(authored.map(path => packageVersion(path))));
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
      placements.push({authored, revision, installed, replaceElementId, expectedRevision, sourceMaterialPath});
      return {installed, persisted: true, replaced: {worksheet: replaceElementId}, commitRevision: 'next'};
    },
  };
  const options = {kit: {root, revision, nodeBinary: process.execPath}, workspace: root, lessons, navigation: true, worksheetHistory};
  const first = await createKitAuthoring(options);
  const title = 'Messungen vergleichen';
  const page = body => '<!doctype html><html lang="de"><head><meta charset="utf-8"><title>' + title
    + '</title><link rel="stylesheet" href="style.css"></head><body><main data-tafelraum-page><h1>' + title
    + '</h1><p>Vergleiche die Messwerte.</p><p>Wiederholung</p><p>Wiederholung</p><p>Ort &amp; Zeit</p>'
    + body + '</main></body></html>';
  const worksheetHtml = page('<b>' + title + '</b><label for="reason">Begründung</label><textarea id="reason" name="reason"></textarea>');
  const solutionHtml = page('<p>Der Asphalt war am wärmsten.</p>');
  const css = '@page{size:A4 portrait;margin:15mm}body{margin:0;color:#111;background:#fff}'
    + 'main{padding:15mm;min-height:297mm;box-sizing:border-box}'
    + 'textarea{display:block;width:90%;height:28mm}@media print{main{padding:0;min-height:0}}';
  await assert.rejects(() => first.call('read_worksheet_source', {}), /kein vollständiges/);
  const initialDraft = {
    title, solutionTitle: 'Lösung · ' + title, worksheetHtml, solutionHtml, css,
  };
  const references = [{path: reference, adaptation: 'Beschriftete Eingabefelder.'}];
  await assert.rejects(first.call('stage_worksheet', {...initialDraft,
    references: [{...references[0], path: 'docs/agent-references/unknown/layout.html'}],
  }), /freigegebenen Kit-Sammlung/);
  assert.equal(await first.worksheetOffer(), undefined);
  const inlineTool = authoringTools.find(item => item.name === 'stage_worksheet');
  assert.ok(!inlineTool.inputSchema.required.includes('references'));
  for (const name of ['stage_worksheet','stage_worksheet_pair']) {
    const {inputSchema} = authoringTools.find(item => item.name === name);
    assert.ok(!inputSchema.required.includes('testAnswers'));
    assert.ok(!('revision' in inputSchema.properties));
  }
  const draft = {...initialDraft, references,
    testAnswers: [{id:'reason', value:'Der zweite Messwert ist größer.'}]};
  const initialProof = await first.call('stage_worksheet', draft);
  assert.match(initialProof[0].text, /Arbeitsblatt[^]*erfolgreich bediente Felder: 1/);
  assert.doesNotMatch(initialProof[0].text, /kein Feld für Testantworten bedienbar/);
  const proofRoot = first.evidence().proof;
  const repeated = await first.call('stage_worksheet', draft);
  assert.equal(first.evidence().proof, proofRoot);
  assert.equal(repeated.length, 1);
  assert.match(repeated[0].text, /Unverändert geprüft/);
  assert.deepEqual(first.evidence().references, references);
  assert.match(initialProof[0].text, /native Druckabnahme.*steht aus/);
  assert.deepEqual(first.evidence().filesRead, []);
  assert.equal(handoffs, 0);
  active.id = 'other-lesson';
  await assert.rejects(first.call('place_worksheet', {}), /Zielstunde wurde gewechselt/);
  assert.equal(handoffs, 0);
  active.id = 'synthetic-lesson';
  assert.deepEqual(await first.call('view_proof', {page: 'solution-print'}), [initialProof[4]]);
  const blank = await first.call('view_proof', {page: 'worksheet-screen'});
  const grid = {page:'worksheet-print', additional:[{page:'solution-print'}]};
  assert.equal((await first.call('view_proof', grid))[0].type, 'inputImage');
  assert.equal((await first.call('view_proof', grid))[0].type, 'inputImage');
  assert.equal(initialProof.filter(item => item.type === 'inputImage').length, 4);
  const changed = await first.call('stage_worksheet', {...draft, testAnswers:[{id:'reason', value:'Andere Antwort.'}]});
  assert.notEqual(first.evidence().proof, proofRoot);
  assert.equal(changed.filter(item => item.type === 'inputImage').length, 1);
  assert.deepEqual(await first.call('view_proof', {page:'worksheet-filled'}), [changed[1]]);
  assert.deepEqual(await first.call('view_proof', {page:'solution-print'}), [initialProof[4]]);
  assert.equal(worksheetHistory.size, 0);
  await first.call('place_worksheet', {});

  const next = await createKitAuthoring(options);
  const [sheet, solution] = worksheetHistory.get(active.id).installed;
  assert.match(sheet.materialVersion, /^h:[a-f0-9]{64}$/);
  assert.notEqual(sheet.materialVersion, solution.materialVersion);
  for (const [index, proof] of [sheet, solution].entries()) {
    assert.equal(proof.materialVersion, await materialVersion(archiveRoot, basis.archivePath, materials[index], true));
  }
  assert.deepEqual(await next.call('view_proof', {page: 'worksheet-screen'}), blank);
  assert.deepEqual(await next.call('view_proof', {page: 'worksheet-filled'}), [changed[1]]);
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
  const handoffsBeforeRevision = handoffs;
  await assert.rejects(fresh.call('revise_worksheet', {
    sourceId: source.sourceId, edits: [edit(title, 'Messorte vergleichen')],
  }), /2 Treffer.*h1, b/);
  const recoveredProof = await fresh.call('revise_worksheet', {
    sourceId: source.sourceId, edits: [{...edit(title, 'Messorte vergleichen'), element: 'h1'}],
  });
  assert.equal(recoveredProof.filter(item => item.type === 'inputImage').length, 4);
  assert.equal(handoffs, handoffsBeforeRevision);
  assert.ok((await fresh.call('view_proof', {page: 'worksheet-print'}))[0].imageUrl);
  assert.deepEqual(fresh.evidence().references, []);
  const {files} = await fresh.worksheetOffer();
  const staged = (index, name) => readFile(join(files[index].root, files[index].path, name), 'utf8');
  assert.equal(await staged(0, 'index.html'), worksheetHtml.replace('<h1>' + title, '<h1>Messorte vergleichen'));
  assert.equal(await staged(1, 'index.html'), solutionHtml);
  for (const index of [0, 1]) assert.equal(await staged(index, 'style.css'), css);
  assert.deepEqual((await fresh.worksheetOffer()).files, files);
  const originalIndex = join(archiveRoot, basis.archivePath, source.sourceId, 'index.html');
  await writeFile(originalIndex, worksheetHtml.replace('Ort &amp; Zeit', 'Ort und Zeit'));
  await assert.rejects(() => fresh.call('place_worksheet', {}), /Quelle.*geändert/);
  await writeFile(originalIndex, worksheetHtml);
  const revise = (...edits) => next.call('revise_worksheet', {sourceId: source.sourceId, edits});
  await assert.rejects(() => revise(edit('Wiederholung', 'Neu')), /genau einmal/);
  await assert.rejects(() => revise(edit('Unbekannt', 'Neu')), /genau einmal/);
  await assert.rejects(() => revise(edit('Vergleiche die Messwerte.', 'Neu'), edit('die Messwerte', 'Werte')), /überschneiden/);
  await assert.rejects(() => revise(edit('name="reason"', 'Neu')), /Textknotens/);
  await assert.rejects(() => revise(edit('amp;', 'Neu')), /Textknotens/);
  await assert.rejects(() => next.call('place_worksheet', {}), /kein geprüfter Entwurf/);
  await next.call('read_kit', {paths: [reference]});
  const proof = await revise(
    edit('Vergleiche die Messwerte.', 'Prüfe, ob 18 < 29 & begründe.'),
    edit('Der Asphalt war am wärmsten.', 'Der Asphalt hatte den höchsten Messwert.', 'solution'),
  );
  assert.equal(proof.filter(item => item.type === 'inputImage').length, 4);
  assert.deepEqual(next.evidence().filesRead, [reference]);
  assert.equal((await readSource()).sourceId, source.sourceId);
  const beforePlacement = handoffs;
  active.id = 'other-lesson';
  await assert.rejects(readSource, /kein vollständiges/);
  await assert.rejects(() => next.call('place_worksheet', {}), /Zielstunde wurde gewechselt/);
  assert.equal(handoffs, beforePlacement);
  assert.equal(placements.length, 1);
  active.id = 'synthetic-lesson';
  interruptNextPlacement = true;
  await assert.rejects(() => next.call('place_worksheet', {}), /Canvas-Speicherfehler/);
  assert.equal((await readSource()).sourceId, source.sourceId);
  await assert.rejects(next.call('place_worksheet', {replaceElementId: 'original'}), /expectedRevision/);
  const [receipt] = await next.call('place_worksheet', {replaceElementId: 'original', expectedRevision: 'current'});
  assert.equal(handoffs, beforePlacement + 2);

  assert.equal(placements.length, 2);
  const [original, revised] = placements;
  assert.equal(original.revision, false);
  assert.equal(revised.revision, true);
  assert.equal(revised.replaceElementId, 'original');
  assert.equal(revised.expectedRevision, 'current');
  assert.equal(revised.sourceMaterialPath, basis.archivePath + '/' + source.sourceId);
  assert.deepEqual(JSON.parse(receipt.text), {persisted: true, worksheet: revised.installed[0].path,
    replaced: true, elementId: 'original', revision: 'next'});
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
  await assert.rejects(() => revise(edit('Begründung', 'Text')), /zuletzt bestätigte/);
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
  const remaining = await readSource();
  assert.equal(remaining.missingSourceId, revised.installed[0].path);
  assert.equal(remaining.worksheet, undefined);
  assert.equal(remaining.candidates.length, 2);
  assert.ok(remaining.candidates.some(item => item.sourceId === source.sourceId));
  await assert.rejects(next.call('read_worksheet_source', {sourceId: remaining.missingSourceId}), /nicht mehr vollständig/);
  const other = placements[2].installed[0].path;
  materials.splice(materials.findIndex(item => item.path === source.solution.path), 1);
  const single = await readSource();
  assert.equal(single.missingSourceId, remaining.missingSourceId);
  assert.deepEqual(single.candidates.map(item => item.sourceId), [other]);
  const [chosen] = await next.call('read_worksheet_source', {sourceId: other});
  assert.equal(JSON.parse(chosen.text).sourceId, other);
});

test('stages complete local packages as a versioned pair and checks their full content again before placement', {timeout: 60_000}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-kit-pair-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const sourceWorkspace = join(root, 'agent');
  const workspace = join(root, 'protected');
  const worksheetPath = 'worksheet/package';
  const solutionPath = 'solution/package';
  await Promise.all([
    mkdir(join(root, 'scripts')),
    mkdir(workspace),
    writeFile(join(root, 'agent-kit.json'), JSON.stringify({revision: 'synthetic', files: []})),
  ]);
  const checker = fileURLToPath(new URL('../../scripts/check-interactive-material.mjs', import.meta.url));
  await symlink(checker, join(root, 'scripts/check-interactive-material.mjs'));

  const css = '@page{size:A4 portrait;margin:15mm}body{margin:0;color:#111;background:#fff}'
    + 'main{padding:15mm;min-height:297mm;box-sizing:border-box}'
    + 'textarea{display:block;width:90%;height:28mm}@media print{main{padding:0;min-height:0}main+main{break-before:page}}';
  const main = (title, body) => '<main data-tafelraum-page><h1>' + title + '</h1>' + body + '</main>';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><rect width="50" height="50" fill="#222"/></svg>';
  const script = 'window.tafelraumLive = {getState(){return {}},applyState(){}};';
  const answer = '<label for="reason">Begründung</label><textarea id="reason" name="reason"></textarea>';
  const graphic = '<p><img src="../assets/square.svg" alt="Quadrat"></p>';
  async function writePackage(path, title, content) {
    const directory = join(sourceWorkspace, path);
    await mkdir(join(directory, 'content'), {recursive: true});
    await mkdir(join(directory, 'assets'));
    await Promise.all([
      writeFile(join(directory, 'manifest.json'), JSON.stringify({
        format: 'tafelraum-interactive-html', schemaVersion: 1, title, id: 'package', entry: 'content/page.html',
        live: {state: 'v1'}, print: {entry: 'content/page.html', page: 'A4', orientation: 'portrait', mode: 'template', layout: 'shared-pages'},
      })),
      writeFile(join(directory, 'content/page.html'), '<!doctype html><html lang="de"><head><meta charset="utf-8"><title>' + title
        + '</title><link rel="stylesheet" href="../styles.css"></head><body>' + content + '<script src="../run.js"></script></body></html>'),
      writeFile(join(directory, 'styles.css'), css),
      writeFile(join(directory, 'run.js'), script),
      writeFile(join(directory, 'assets/square.svg'), svg),
    ]);
  }
  await writePackage(worksheetPath, 'Quadrate vergleichen', main('Erste Seite', graphic + answer) + main('Zweite Seite', '<p>Beispiel und Kontrolle.</p>'));
  await writePackage(solutionPath, 'Lösung', main('Lösung', '<p>Das Quadrat hat vier gleich lange Seiten.</p>'));

  const active = {ready: true, id: 'synthetic-lesson'};
  const archiveRoot = join(root, 'archive');
  const basis = {archivePath: 'lesson/material', scope: 'lesson'};
  await mkdir(join(archiveRoot, basis.archivePath, 'interaktiv'), {recursive: true});
  const materials = [];
  const placements = [];
  const lessons = {
    get targetId() { return active.id; },
    context: async () => ({...active}),
    archiveCommand: async action => action === 'resolve'
      ? {archiveRoot, lesson: {id: active.id}} : {lessonId: active.id, basis, materials},
    async place({authored, versions, revision}) {
      const installed = [];
      assert.deepEqual(versions, await Promise.all(authored.map(packageVersion)));
      for (const source of authored) {
        const path = 'interaktiv/' + basename(source);
        await cp(source, join(archiveRoot, basis.archivePath, path), {recursive: true});
        materials.push({kind: 'interactive', path});
        installed.push({path});
      }
      placements.push({authored, revision, installed});
      return {installed, persisted: true};
    },
  };
  const author = await createKitAuthoring({kit: {root, revision: 'synthetic', nodeBinary: process.execPath}, workspace,
    sourceWorkspace, lessons, allowPrivateDraft: true, navigation: true});
  const args = {worksheetPath, solutionPath};
  await assert.rejects(author.call('stage_worksheet_pair', {...args, worksheetPath: '../protected'}), /relative Paketunterordner/);
  await symlink(join(sourceWorkspace, worksheetPath), join(sourceWorkspace, 'linked'));
  await assert.rejects(author.call('stage_worksheet_pair', {...args, worksheetPath: 'linked'}), /Links/);
  const source = join(sourceWorkspace, worksheetPath);
  const originalVersion = await packageVersion(source);
  const manifestPath = join(source, 'manifest.json');
  const originalManifest = await readFile(manifestPath, 'utf8');
  active.id = 'other-synthetic-lesson';
  const reply = await author.call('stage_worksheet_pair', args);
  const originalProof = author.evidence().proof;
  assert.equal((await author.call('stage_worksheet_pair', args)).length, 1);
  assert.equal(author.evidence().proof, originalProof);
  assert.equal(placements.length, 0);
  assert.match(reply[0].text, /Arbeitsblatt.*geplante A4-Seiten 2, gerenderte A4-Seiten 2/);
  assert.match(reply[0].text, /Lösung.*geplante A4-Seiten 1, gerenderte A4-Seiten 1/);
  const [pageTwo] = await author.call('view_proof', {page: 'worksheet-print', number: 2});
  assert.equal(pageTwo.type, 'inputImage');
  await assert.rejects(author.call('view_proof', {page: 'solution-print', number: 2}), /kein Prüfbild/);
  assert.equal(author.evidence().title, 'Quadrate vergleichen');
  const offer = await author.worksheetOffer();
  const [sheet, solution] = offer.files;
  const staged = join(sheet.root, sheet.path);
  assert.equal(solution.path, sheet.path + '-loesung');
  assert.equal(sheet.version, await packageVersion(staged));
  assert.equal(offer.preview.root, workspace);
  assert.match(offer.preview.version, /^h:[0-9a-f]{64}$/);
  assert.equal((await readdir(dirname(join(offer.preview.root, offer.preview.path)))).some(name => name.endsWith('.pdf')), false);
  assert.equal(await readFile(join(staged, 'run.js'), 'utf8'), script);
  assert.equal(await readFile(join(staged, 'assets/square.svg'), 'utf8'), svg);
  assert.equal(await packageVersion(source), originalVersion);
  // A new attempt that fails structural validation no longer offers the previous pair.
  await writeFile(manifestPath, JSON.stringify({...JSON.parse(originalManifest), id: 'wrong'}));
  await assert.rejects(author.call('stage_worksheet_pair', args), /Material-ID/);
  assert.equal(author.hasWorksheetDraft(), false);
  assert.equal(await author.worksheetOffer(), undefined);
  assert.equal(await packageVersion(staged), sheet.version);

  await writeFile(manifestPath, originalManifest);
  await author.call('stage_worksheet_pair', args);
  const changed = (await author.worksheetOffer()).files[0];
  await writeFile(join(changed.root, changed.path, 'assets/square.svg'), svg.replace('#222', '#999'));
  await assert.rejects(author.call('place_worksheet', {}), /Arbeitsblattstand wurde geändert/);
  assert.equal(await author.worksheetOffer(), undefined);
  assert.equal(placements.length, 0);

  await author.call('stage_worksheet_pair', args);
  await author.call('place_worksheet', {});
  const {sourceId, worksheet} = JSON.parse((await author.call('read_worksheet_source', {}))[0].text);
  assert.match(worksheet.html, /Zweite Seite/);
  await author.call('revise_worksheet', {sourceId, edits: [{target: 'worksheet', find: 'Zweite Seite', replace: 'Kontrollseite'}]});
  await author.call('place_worksheet', {});
  assert.equal(placements.at(-1).revision, true);
  const revised = placements.at(-1).authored[0];
  assert.match(await readFile(join(revised, 'content/page.html'), 'utf8'), /Kontrollseite/);
  assert.equal(await readFile(join(revised, 'assets/square.svg'), 'utf8'), svg);
  assert.equal(await readFile(join(revised, 'run.js'), 'utf8'), script);
  assert.equal(await readFile(join(archiveRoot, basis.archivePath, sourceId, 'content/page.html'), 'utf8'), worksheet.html);
  // Restore an unchanged private original into fresh protected storage,
  // even when its initial staging directory still exists.
  await mkdir(join(archiveRoot, '_private', 'lesson-agent'), {recursive: true});
  const results = await createMaterialResults({archive: archiveRoot, checkArchive: async () => {}});
  const conversation = randomUUID();
  const signal = new AbortController().signal;
  const artifact = await results.offer(conversation, {...offer, title: 'Quadrate', kind: 'worksheet'}, signal);
  const copy = await results.workingCopy(conversation, artifact, sourceWorkspace, signal);
  author.rememberWorksheetCopy(copy, artifact, (directory, signal) =>
    results.restoreWorksheetProofs(conversation, artifact, directory, signal));
  const pair = {worksheetPath: copy.worksheetPath, solutionPath: copy.solutionPath};
  const restored = await author.call('stage_worksheet_pair', pair, signal);
  assert.equal(restored.length, 1);
  assert.ok(restored[0].text.includes(offer.proofs.id));
  const original = await author.worksheetOffer();
  assert.notEqual(original.files[0].root, workspace);
  assert.deepEqual(original.files.map(file => file.version), offer.files.map(file => file.version));
  await author.call('place_worksheet', {}, signal);
  assert.deepEqual(placements.at(-1).installed.map(item => item.path), offer.files.map(file => 'interaktiv/' + file.path));

  // One damaged solution image invalidates reuse of the entire proof set.
  const key = artifact.proofs.members[1].images[0];
  await writeFile(join(archiveRoot, '_private', 'lesson-agent', 'material-results', conversation, artifact.id, key.path), 'defekt');
  const checked = await author.call('stage_worksheet_pair', pair, signal);
  assert.ok(checked.some(item => item.type === 'inputImage'));
  assert.notEqual((await author.worksheetOffer()).proofs.id, offer.proofs.id);

  await t.test('single local package with assets survives a private offer and reuses only its own proofs', async () => {
    await assert.rejects(author.call('stage_worksheet_pair', {...pair, withoutSolution: true}, signal), /Lösungsordner/);
    await author.call('stage_worksheet_pair', {worksheetPath: pair.worksheetPath, withoutSolution: true}, signal);
    const single = await author.worksheetOffer();
    assert.equal(single.files.length, 1);
    assert.deepEqual(single.proofs.members.map(member => member.role), ['worksheet']);
    const saved = await results.offer(conversation, {...single, title: 'Quadrate', kind: 'worksheet'}, signal);
    const reopened = await results.workingCopy(conversation, saved, sourceWorkspace, signal);
    assert.equal(reopened.withoutSolution, true);
    assert.equal(reopened.solutionPath, undefined);
    author.rememberWorksheetCopy(reopened, saved, (directory, signal) =>
      results.restoreWorksheetProofs(conversation, saved, directory, signal));
    const reply = await author.call('stage_worksheet_pair', {worksheetPath: reopened.worksheetPath, withoutSolution: true}, signal);
    assert.ok(reply[0].text.includes(single.proofs.id));
    await author.call('place_worksheet', {}, signal);
    assert.deepEqual(placements.at(-1).installed.map(item => item.path), ['interaktiv/' + single.files[0].path]);
  });
});

test('kit search distinguishes excerpt paths and explains how to split a large group', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kit-reading-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const files = [];
  for (const path of ['contract.md', 'html.md', 'create-explanation.mjs']) {
    const source = 'x'.repeat(42000);
    await writeFile(join(root, path), source);
    files.push({path, bytes: source.length, sha256: createHash('sha256').update(source).digest('hex')});
  }
  await writeFile(join(root, 'agent-kit.json'), JSON.stringify({revision: 'demo', files}));
  const provider = await createKitAuthoring({kit: {root, revision: 'demo'}});
  const paths = ['contract.md', 'html.md'];
  await assert.rejects(provider.call('read_kit', {paths}), /84000.*70000.*contract.md.*html.md/);
  assert.deepEqual(provider.evidence().filesRead, []);
  for (const path of paths) await provider.call('read_kit', {paths: [path]});
  await assert.rejects(provider.call('read_kit', {paths: ['create-explanation.mjs']}), /search_kit/);
});
