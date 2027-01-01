import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash, randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {rename, realpath, readFile, writeFile, mkdir, mkdtemp, rm, symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createKitAuthoring} from './kit-authoring.mjs';
import {checkedInputReferences, resolveInputReferences} from './lesson-references.mjs';
import {lessonFixture} from './test-support/lesson-fixture.mjs';
import {createConversations} from './lesson-chats.mjs';
import {openLessonFiles} from './lesson-files.mjs';
import {createLiveTurn} from './live-turn.mjs';
import {bindLesson, toolResult, withStudioTools, withToolOutput} from './studio.mjs';
import {findTeachingLessons, resolveTeachingLesson} from '../../prototypes/surface-shell-a-b/teaching-agent-protocol.mjs';

test('visual Code Mode separates images from reports, errors and legacy replies', () => {
  const image = {type:'inputImage', imageUrl:'data:image/png;base64,AAAA'};
  const report = {type:'inputText', text:'Prüfung'};
  for (const tool of ['stage_worksheet','stage_worksheet_pair','revise_worksheet','view_proof','lesson_context','web_browser']) {
    const params = {tool, supportedResultFormat:'structuredContent'};
    const items = tool === 'view_proof' ? [image] : [report, image];
    assert.deepEqual(toolResult(params, true, items), {success:true, structuredContent:{
      images:[image.imageUrl], report:tool === 'view_proof' ? '' : report.text,
    }});
    assert.deepEqual(toolResult(params, false, [report]), {success:false, errorMessage:report.text});
    assert.deepEqual(toolResult({tool}, true, items), {success:true, contentItems:items});
  }
  assert.deepEqual(toolResult({tool:'stage_worksheet_pair', supportedResultFormat:'structuredContent'}, true, [report]),
    {success:true, structuredContent:{report:report.text, images:[]}});
});

test('Code Mode exposes fields and ordered image URLs without mixing them into text', () => {
  const metadata = {text:'Zeile 1\nZeile 2', page:2, source:{path:'scan.pdf'}};
  const items = [{type:'inputText', text:JSON.stringify(metadata)}];
  const images = ['data:image/jpeg;base64,AAAA','data:image/png;base64,BBBB'];
  for (const tool of ['read_material', 'search_kit', 'image_assets', 'view_canvas', 'inspect_canvas']) {
    const params = {tool, supportedResultFormat:'structuredContent'};
    assert.deepEqual(toolResult(params, true, items).structuredContent, {...metadata, images:[]});
    const mixed = [...items, ...images.map(imageUrl => ({type:'inputImage', imageUrl}))];
    assert.deepEqual(toolResult(params, true, mixed).structuredContent, {...metadata, images});
    assert.deepEqual(toolResult({tool}, true, mixed), {success:true, contentItems:mixed});
    assert.equal(toolResult(params, true, [{type:'inputText', text:'invalid'}]).success, false);
  }
});

test('archive receipts expose both confirmed paths in Code Mode and retain the legacy response', () => {
  const tool = 'archive_worksheet';
  const params = {tool, supportedResultFormat: 'structuredContent'};
  const receipt = {lesson: 'lesson-1', persisted: true, worksheet: 'a', solution: 'b', canvasChanged: false};
  const items = [{type: 'inputText', text: JSON.stringify(receipt)}];
  const {properties} = withToolOutput({name: tool}).outputSchema;
  for (const [field, value] of Object.entries(receipt)) assert.equal(properties[field].type, typeof value);
  assert.deepEqual(toolResult(params, true, items), {success: true, structuredContent: receipt});
  assert.deepEqual(toolResult({tool}, true, items), {success: true, contentItems: items});
  const denied = [{type: 'inputText', text: 'not approved'}];
  assert.deepEqual(toolResult(params, false, denied), {success: false, errorMessage: 'not approved'});
  assert.equal(toolResult(params, true, denied).success, false);
});

async function migrateHistory(t, history) {
  const archive = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-studio-history-')));
  t.after(() => rm(archive, {recursive: true, force: true}));
  const files = await openLessonFiles(archive);
  for (const [lessonId, messages, updatedAt] of history) {
    const folder = join(archive, '_private', 'lesson-agent', createHash('sha256').update(lessonId).digest('hex'));
    await mkdir(folder, {mode: 0o700});
    await writeFile(join(folder, 'chat.json'), JSON.stringify({schemaVersion: 1, lessonId, messages, updatedAt}));
  }
  return createConversations(files);
}

async function openTeacherKit(t, currentSession, archive) {
  const server = createServer((request, response) => {
    const data = archive && request.url === '/api/archive' ? archive : {sessions: [currentSession()]};
    response.end(JSON.stringify(data));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return {appUrl: 'http://127.0.0.1:' + server.address().port};
}

function openStudio(t) {
  return lessonFixture(t, {prefix: 'tafelraum-studio-', archiveName: 'synthetic-archive', webName: 'web',
    webSource: process.env.TAFELRAUM_STUDIO_TEST_WEB_ROOT});
}

test('adding a link twice preserves its existing archive title and path', async t => {
  const {lessons} = await openStudio(t);
  const {id: lesson} = await lessons.context({open: true});
  const signal = () => AbortSignal.timeout(30000);
  const link = 'https://example.invalid/repeat';
  const original = await lessons.archiveCommand('link', {lesson, link}, signal());
  const repeated = await lessons.archiveCommand('link', {lesson, link, title: 'Quelltitel'}, signal());
  assert.equal(repeated.result.created, false);
  assert.deepEqual(repeated.result.material, original.result.material);
});

test('archive deletion always goes through the teacher dialog, including draft and prepare', async t => {
  const {workspace, lessons, page} = await openStudio(t);
  const {id: lesson} = await lessons.context({open: true});
  const signal = () => AbortSignal.timeout(30000);
  const listing = async () => (await lessons.archiveCommand('materials', {lesson}, signal())).materials;
  const {result} = await lessons.archiveCommand('link', {lesson, link: 'https://example.org/station', title: 'Station'}, signal());
  const path = result.material.path;
  const inspect = async () => (await lessons.inspectCanvas(lesson)).state;
  await lessons.editCanvas(lesson, {type: 'apply', expectedRevision: (await inspect()).revision,
    operations: [0, 1].map(i => ({type: 'material', key: 'station' + i, path, x: 40 + i * 400, y: 120}))}, signal());
  const dialog = page.getByRole('dialog', {name: 'Material aus dieser Stunde löschen?'});
  const button = name => dialog.getByRole('button', {name, exact: true});
  const request = (workMode, args = {lesson, path}) => withStudioTools({}, bindLesson(lessons, lesson),
    undefined, workspace, undefined, {personal: true, workMode, async checkWorkMode() {}}).call(
    'request_material_deletion', args, signal());
  await assert.rejects(request('prepare', {lesson, path, confirmed: true}));
  await assert.rejects(request('prepare', {lesson, path: '../archive.json'}));
  await assert.rejects(request('prepare', {lesson: 'elsewhere', path}));
  for (const mode of ['draft', 'confirm', 'prepare']) {
    const [answer] = await request(mode);
    assert.deepEqual(JSON.parse(answer.text), {confirmationRequested: true, persisted: false});
    await dialog.waitFor({state: 'visible', timeout: 5000});
    assert.match(await dialog.innerText(), /Die 2 Platzierungen auf der Tafel werden ebenfalls entfernt/);
    assert.match(await dialog.innerText(), /„Station“ wird aus dem Materialarchiv dieser Stunde entfernt/);
    assert.ok((await listing()).some(item => item.path === path));
    await button('Abbrechen').click();
    await dialog.waitFor({state: 'hidden'});
    assert.equal((await inspect()).objects.filter(item => item.materialPath?.endsWith(path)).length, 2);
  }
  await request('prepare');
  await dialog.waitFor({state: 'visible'});
  await lessons.archiveCommand('rename', {lesson, path, name: 'Neue Station', 'previous-name': 'Station'}, signal());
  await button('Löschen').click();
  await dialog.getByRole('alert').waitFor({timeout: 5000});
  assert.ok((await listing()).some(item => item.path === path));
  await button('Abbrechen').click();
  await request('prepare');
  await button('Löschen').click();
  await dialog.waitFor({state: 'hidden', timeout: 5000});
  assert.ok(!(await listing()).some(item => item.path === path));
  assert.equal((await inspect()).objects.length, 0);
});

test('archive_file binds approval to frozen bytes and records lesson files without canvas writes', async t => {
  const {folder, workspace, lessons} = await openStudio(t);
  const {id: lesson} = await lessons.context({open: true});
  const scratch = join(folder, 'scratch');
  await mkdir(join(scratch, 'mix'), {recursive: true});
  const effects = [];
  const target = bindLesson(lessons.withWorkspace(workspace, {async recordEffect(effect) { effects.push(effect); }}), lesson);
  const before = (await lessons.inspectCanvas(lesson)).state;
  const pdf = await readFile('scripts/fixtures/agent-media/two-pages.pdf');
  const path = 'mix/Karte.pdf';
  await writeFile(join(scratch, path), pdf);
  let approved = false;
  const studio = workMode => withStudioTools({}, target, undefined, scratch, undefined, {
    personal: true, workMode, attachmentStaging: workspace, async checkWorkMode() {},
    liveTurn: {async ask({text}) {
      assert.equal(workMode, 'confirm');
      assert.match(text, /Hörstation – Station 1[.]pdf/);
      if (approved) await writeFile(join(scratch, path), 'replaced');
      return approved;
    }},
  });
  const save = (agent, args) => agent.call('archive_file', {lesson, ...args}, AbortSignal.timeout(30000))
    .then(([item]) => item.text);
  const confirm = studio('confirm');
  const prepare = studio('prepare');
  const request = {path, name: 'Hörstation – Station 1'};
  await assert.rejects(save(studio('draft'), request), /Nur entwerfen/);
  await assert.rejects(save(prepare, {...request, lesson: 'wrong'}));
  await assert.rejects(save(prepare, {...request, name: '../outside'}));
  await symlink(join(scratch, path), join(scratch, 'alias.pdf'));
  await writeFile(join(scratch, 'fake.mp3'), pdf);
  for (const path of ['alias.pdf', 'fake.mp3', '../Karte.pdf', '/outside.pdf', 'file.html']) {
    await assert.rejects(save(prepare, {path}));
  }
  // Cancelling just the file transfer must leave the ongoing turn available for questions.
  const liveTurn = createLiveTurn('test', 'archive', []);
  const transfer = new AbortController();
  const ask = liveTurn.ask;
  liveTurn.ask = (...args) => {
    const answer = ask(...args);
    const {pending} = liveTurn.snapshot('test');
    transfer.abort();
    assert.equal(liveTurn.answer(pending.id, true), false);
    return answer;
  };
  const cancelled = withStudioTools({}, target, undefined, scratch, undefined, {
    personal: true, workMode: 'confirm', attachmentStaging: workspace, liveTurn,
  });
  await assert.rejects(cancelled.call('archive_file', {lesson, ...request}, transfer.signal), {name: 'AbortError'});
  assert.equal(liveTurn.snapshot('test').pending, undefined);
  assert.equal(effects.length, 0);
  assert.match(await save(confirm, request), /nicht zugestimmt/);
  assert.equal(effects.length, 0);
  approved = true;
  const saved = JSON.parse(await save(confirm, request));
  assert.ok(saved.persisted && saved.verified);
  assert.equal(saved.material.path.normalize('NFC'), 'Hörstation – Station 1.pdf');
  const stored = await lessons.locateMaterial(lesson, saved.material.path);
  assert.deepEqual(await readFile(stored.location), pdf);
  assert.deepEqual(confirm.references, [saved.material]);
  await writeFile(join(scratch, path), pdf);
  await assert.rejects(save(prepare, request), /bereits ausgelöst/);
  const [{text}] = await prepare.call('generate_qr_code', {text: 'Station 1'}, AbortSignal.timeout(10000));
  const image = JSON.parse(await save(prepare, {path: JSON.parse(text).path}));
  assert.match(image.material.path, /[.]png$/);
  assert.deepEqual(effects.map(e => [e.kind, e.status]), [
    ['import', 'pending'], ['import', 'confirmed'], ['import', 'pending'], ['import', 'confirmed'],
  ]);
  assert.equal((await lessons.inspectCanvas(lesson)).state.revision, before.revision);
});

test('archive checked pairs independently of a populated board and place one later', async t => {
  const {cleanup, workspace, origin, lessons, page} = await openStudio(t);
  const {id: lesson} = await lessons.context({open: true});
  const inspect = async () => (await lessons.inspectCanvas(lesson)).state;
  await lessons.editCanvas(lesson, {type: 'apply', expectedRevision: (await inspect()).revision,
    operations: [{type: 'text', key: 'title', text: 'Bestehende Tafel', x: 50, y: 40}]}, AbortSignal.timeout(30000));
  const before = await (await fetch(origin + '/api/archive/lessons/' + lesson + '/board')).json();
  const revision = (await inspect()).revision;
  const effects = [];
  const target = bindLesson(lessons.withWorkspace(workspace, {recordEffect: async effect => effects.push(effect)}), lesson);
  const worksheetHistory = new Map();
  const provider = await createKitAuthoring({kit: lessons.kit, workspace, lessons: target,
    navigation: true, allowPrivateDraft: true, worksheetHistory});
  let approved = false;
  const studio = mode => withStudioTools(provider, target, undefined, workspace, page, {
    personal: true, workMode: mode, worksheetHistory, async checkWorkMode() {},
    liveTurn: {async ask({text}) {
      assert.equal(mode, 'confirm');
      assert.match(text, /archivieren und den Canvas unverändert lassen|Gestaltung von .*style\.css/);
      return approved;
    }},
  });
  const confirm = studio('confirm');
  const html = body => '<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Messung</title>'
    + '<link rel="stylesheet" href="style.css"></head><body><main data-tafelraum-page><h1>Messung</h1>'
    + body + '</main></body></html>';
  const pair = {title: 'Messung', solutionTitle: 'Lösung zur Messung',
    worksheetHtml: html('<label for="wert">Messwert</label><textarea id="wert" name="wert"></textarea>'),
    solutionHtml: html('<p>29 Grad</p>'),
    css: '@page{size:A4 portrait;margin:15mm}body{margin:0;color:#111;background:#fff}'
      + 'main{padding:15mm;min-height:297mm;box-sizing:border-box}textarea{display:block;width:90%;height:28mm}@media print{main{padding:0;min-height:0}}'};
  const run = (agent, name, args = {}) => agent.call(name, args, AbortSignal.timeout(30000));
  const save = agent => run(agent, 'archive_worksheet').then(([item]) => JSON.parse(item.text));
  await run(confirm, 'stage_worksheet', pair);
  await assert.rejects(save(studio('draft')), /Nur entwerfen/);
  assert.match((await run(confirm, 'archive_worksheet'))[0].text, /nicht zugestimmt/);
  assert.equal(effects.length, 0);
  approved = true;
  const first = await save(confirm);
  assert.deepEqual(first, {persisted: true, lesson, worksheet: first.worksheet, solution: first.solution, canvasChanged: false});
  assert.equal(provider.hasWorksheetDraft(), false);
  assert.deepEqual(worksheetHistory.get(lesson).installed.map(item => item.path), [first.worksheet, first.solution]);
  const prepare = studio('prepare');
  await run(prepare, 'stage_worksheet', {...pair, title: 'Zweite Messung'});
  const second = await save(prepare);
  const paths = [first.worksheet, first.solution, second.worksheet, second.solution];
  assert.equal(new Set(paths).size, 4);
  const {materials} = await lessons.archiveCommand('materials', {lesson}, AbortSignal.timeout(30000));
  assert.ok(paths.every(path => materials.some(item => item.path === path)));
  assert.deepEqual(effects.filter(e => e.status === 'confirmed').map(e => e.kind), ['worksheet', 'solution', 'worksheet', 'solution']);
  assert.deepEqual(await (await fetch(origin + '/api/archive/lessons/' + lesson + '/board')).json(), before);
  assert.equal((await inspect()).revision, revision);
  const style = async (agent, action, options = {}) => (await run(agent, 'archive_request',
    {action, options: {lesson, path: first.worksheet, ...options}}))[0].text;
  const initial = JSON.parse(await style(studio('draft'), 'style-status'));
  const correction = {revision: initial.revision, css: pair.css + 'h1{font-size:22pt}'};
  await assert.rejects(style(studio('draft'), 'update-style', correction), /Nur entwerfen/);
  approved = false;
  assert.match(await style(confirm, 'update-style', correction), /nicht zugestimmt/);
  approved = true;
  const changed = JSON.parse(await style(confirm, 'update-style', correction));
  assert.ok(changed.changed && changed.verified);
  await assert.rejects(style(prepare, 'update-style', correction), /Geänderter Stand/);
  const restored = JSON.parse(await style(prepare, 'restore-style',
    {revision: changed.revision, restore: changed.previousRevision}));
  assert.equal(restored.revision, initial.revision);
  assert.deepEqual(await (await fetch(origin + '/api/archive/lessons/' + lesson + '/board')).json(), before);
  const command = {type: 'apply', expectedRevision: revision,
    operations: [{type: 'material', key: 'sheet', path: first.worksheet, x: 40, y: 160}]};
  await run(prepare, 'edit_canvas', {lesson, command});
  assert.equal((await inspect()).objects.filter(item => item.materialPath?.endsWith(first.worksheet)).length, 1);

  await t.test('a single worksheet requires explicit intent and stays single through revision and placement', async () => {
    const {title, worksheetHtml, css} = pair;
    await assert.rejects(run(prepare, 'stage_worksheet', {title, worksheetHtml, css}), /solutionTitle/);
    await assert.rejects(run(prepare, 'stage_worksheet', {...pair, withoutSolution: true}), /Lösungsfelder/);
    const beforeSingle = (await inspect()).revision;
    await run(prepare, 'stage_worksheet', {title, worksheetHtml, css, withoutSolution: true});
    const single = await save(confirm);
    assert.deepEqual(single, {persisted: true, lesson, worksheet: single.worksheet, canvasChanged: false});
    assert.equal((await inspect()).revision, beforeSingle);
    assert.deepEqual(worksheetHistory.get(lesson).installed.map(item => item.path), [single.worksheet]);
    const [read] = await run(prepare, 'read_worksheet_source');
    const {sourceId, solution} = JSON.parse(read.text);
    assert.equal(sourceId, single.worksheet);
    assert.equal(solution, undefined);
    const revise = target => run(prepare, 'revise_worksheet', {sourceId,
      edits: [{target, find: 'Messwert', replace: 'Messwert in Grad'}]});
    await assert.rejects(revise('solution'), /keine separate Lösung/);
    await revise('worksheet');
    await run(prepare, 'place_worksheet');
    const revised = worksheetHistory.get(lesson).installed;
    assert.equal(revised.length, 1);
    assert.notEqual(revised[0].path, single.worksheet);
    assert.ok((await inspect()).objects.some(item => item.materialPath?.endsWith(revised[0].path)));
    const [updated] = await run(prepare, 'read_worksheet_source');
    assert.match(JSON.parse(updated.text).worksheet.html, /Messwert in Grad/);
  });
});

test('studio finds material, opens another lesson, saves a canvas and rejects stale writes', async t => {
  const {cleanup, folder, workspace, origin, lessons, page} = await openStudio(t);
  const bound = bindLesson(lessons, undefined);
  const scratch = join(folder, 'scratch');
  await mkdir(scratch);
  const receipts = [];
  const author = await createKitAuthoring({kit: lessons.kit, workspace, lessons: bound, navigation: true});
  const adapter = withStudioTools(author, bound, undefined, scratch, page, {
    async recordEffect(effect) { receipts.push(effect); },
  });
  const call = async (name, args) => {
    const [item] = await adapter.call(name, args, AbortSignal.timeout(30000), () => {});
    return JSON.parse(item.text);
  };
  const archiveCall = (action, options) => call('archive_request', {action, options});
  assert.equal((await lessons.context({open: true})).id, 'lesson-start');
  const {lessons: matches} = await archiveCall('find', {query: 'Datenwerkstatt'});
  assert.equal(matches.length, 2);
  const source = matches.find(item => item.title.includes('Messnotizen')).id;
  const lesson = matches.find(item => item.id !== source).id;
  const [first] = (await archiveCall('materials', {lesson: source})).materials;
  const reading = await call('read_material', {lesson: source, path: first.path});
  assert.match(reading.text, /29 °C/);
  await assert.rejects(call('read_material', {lesson, path: '../archive.json'}));
  await assert.rejects(archiveCall('find', {url: 'http://127.0.0.1:1'}));
  await assert.rejects(call('inspect_canvas', {lesson}));
  await archiveCall('open', {lesson});
  await assert.rejects(call('inspect_canvas', {lesson: source}));
  await archiveCall('open', {lesson: source});
  await archiveCall('open', {lesson});
  const openings = receipts.filter(effect => effect.kind === 'open' && effect.status === 'confirmed');
  assert.deepEqual(openings.map(effect => effect.lessonId), [lesson, source, lesson]);
  assert.equal(new Set(openings.map(effect => effect.id)).size, 3);
  assert.equal(bound.originId, undefined);
  await assert.rejects(lessons.beginWork(undefined, 'canvas', 'lesson-start'), /Zielstunde/);
  const work = await bound.beginWork();
  assert.equal(work.lesson, lesson);
  await work.close(true);
  const [card] = (await archiveCall('materials', {lesson})).materials;
  for (const [tool, args] of [
    ['copy_material', {from: source, path: first.path}],
    ['import_package', {directory: 'testkarte'}],
    ['edit_canvas', {command: {}}],
    ['inspect_canvas', {}], ['view_canvas', {}], ['undo_canvas', {}],
  ]) {
    await assert.rejects(call(tool, args), /ausdrückliche Stunde/, tool);
  }
  assert.equal((await archiveCall('materials', {lesson})).materials.length, 1);
  const copy = await call('copy_material', {from: source, path: first.path, target: lesson});
  assert.equal(copy.persisted, true);
  assert.equal((await archiveCall('materials', {lesson})).materials.length, 2);
  const inspect = async () => (await call('inspect_canvas', {lesson})).state;
  const edit = command => call('edit_canvas', {lesson, command});
  const command = {type: 'apply', expectedRevision: (await inspect()).revision, operations: [
    {type: 'material', key: 'card', path: card.path, x: 50, y: 120},
    {type: 'text', key: 'title', text: 'Messwert 29 °C', x: 50, y: 40},
  ]};
  const saved = await edit(command);
  assert.equal(saved.persisted, true);
  assert.ok(saved.commitRevision);
  assert.equal(saved.state.revision, saved.commitRevision);
  assert.equal(saved.state.objects.length, 2);
  const clipped = await edit({type: 'clip', number: 1, elementId: saved.created.card[0],
    expectedRevision: saved.state.revision});
  assert.equal(clipped.persisted, true);
  assert.ok(clipped.commitRevision);
  assert.equal(clipped.state.revision, clipped.commitRevision);
  assert.equal(clipped.state.clips[0].number, 1);
  await assert.rejects(edit(command));
  assert.equal((await inspect()).revision, clipped.state.revision);
  const board = await (await fetch(origin + '/api/archive/lessons/' + lesson + '/board')).json();
  assert.deepEqual(adapter.references.find(reference => reference.kind === 'clip'),
    {kind: 'clip', lessonId: lesson, clipId: board.clips[0].id, title: 'Clip 1'});
  assert.equal((await call('reference_lesson_object', {kind: 'lesson', lesson, locator: ''})).lessonId, lesson);
  assert.equal(board.clips.length, 1);
  assert.equal(board.elements.filter(item => !item.isDeleted).length, 2);
  const selectable = saved.created.title[0];
  const selectionRevision = (await inspect()).revision;
  for (const elementIds of [[selectable], []]) {
    const selection = await edit({type: 'apply', expectedRevision: selectionRevision,
      operations: [{type: 'select', elementIds}]});
    assert.equal(selection.selectionOnly, true);
    assert.equal(selection.persisted, false);
    assert.deepEqual(selection.state.selectedIds, elementIds);
    assert.equal(selection.state.revision, selectionRevision);
  }
  assert.deepEqual(await (await fetch(origin + '/api/archive/lessons/' + lesson + '/board')).json(), board);

  await assert.rejects(call('archive_request', {action: 'find', options: '[}privat'}), /^Error: options muss ein Objekt sein\.$/);
  await assert.rejects(call('edit_canvas', {lesson, command: []}), /Ungültiger Agent-Befehl/);
  const readFrame = path => call('browser', {target: 'canvas', path, actions: [{type: 'read'}]});
  assert.match((await readFrame(card.path)).results[0].text, /Auffälligkeit/);
  await assert.rejects(readFrame('../archive.json'));
  await assert.rejects(readFrame(first.path), /genau einmal/);
  const exported = await call('export_material', {lesson, path: card.path});
  const digital = join(scratch, 'testkarte');
  await rename(join(scratch, exported.directory), digital);
  const manifest = JSON.parse(await readFile(join(digital, 'manifest.json')));
  await writeFile(join(digital, 'manifest.json'), JSON.stringify({...manifest, id: 'testkarte', title: 'Zweite Karte'}));
  await writeFile(join(digital, 'index.html'), '<!doctype html><html lang="de"><meta charset="utf-8"><title>Test</title><button>Weiter</button><output>2</output><script src="app.js"></script></html>');
  await writeFile(join(digital, 'app.js'), "document.querySelector('button').onclick = () => document.querySelector('output').textContent = 'Wolke 47';");
  await assert.rejects(call('import_package', {lesson, directory: 'testkarte'}), /tafelraumLive/);
  await writeFile(join(digital, 'app.js'), `
    const output = document.querySelector('output');
    document.querySelector('button').onclick = () => { output.textContent = 'Wolke 47'; };
    window.tafelraumLive = {
      getState() { return {text: output.textContent}; },
      applyState(s) { if (typeof s?.text === 'string') output.textContent = s.text; }
    };`);
  await assert.rejects(call('import_package', {lesson: source, directory: 'testkarte'}));
  const installed = await call('import_package', {lesson, directory: 'testkarte'});
  assert.ok(installed.persisted && installed.verified);
  assert.ok(installed.materials.some(m => m.id === 'testkarte'));
  assert.ok(installed.materials.some(m => m.id === card.id));
  const path = installed.materials.find(m => m.id === 'testkarte').path;
  await edit({type: 'apply', expectedRevision: (await inspect()).revision, operations: [
    {type: 'material', key: 'interactive', path, x: 32, y: 24},
  ]});
  const actions = [{type: 'click', target: {role: 'button', name: 'Weiter'}}, {type: 'read'}, {type: 'screenshot'}];
  const clicked = await call('browser', {target: 'canvas', path, actions});
  assert.match(clicked.results[1].text, /Wolke 47/);
  assert.ok((await readFile(join(scratch, clicked.results[2].path))).length > 100);

  const pendingEdit = {type: 'apply', expectedRevision: (await inspect()).revision,
    operations: [{type: 'text', key: 'denied', text: 'NICHT_BESTÄTIGTE_REVISION', x: 70, y: 30}]};
  const personal = withStudioTools({}, bindLesson(lessons, lesson), undefined, scratch, page, {
    personal: true,
    liveTurn: {async ask(request) {
      assert.match(request.text, /NICHT_BESTÄTIGTE_REVISION.*Aus Messwerten lernen/);
      await edit({...pendingEdit, operations: [{...pendingEdit.operations[0], text: 'Parallele Änderung'}]});
      return true;
    }},
  });
  await assert.rejects(personal.call('edit_canvas', {lesson, command: pendingEdit}, AbortSignal.timeout(30000)),
    /Stand wurde geändert/);
  assert.ok((await inspect()).objects.every(item => item.text !== 'NICHT_BESTÄTIGTE_REVISION'));

  // A fresh chat can discover the series without a preselected destination.
  const fresh = withStudioTools({}, bindLesson(lessons, (await lessons.context()).id));
  async function request(action, options) {
    const [response] = await fresh.call('archive_request', {action, options},
      AbortSignal.timeout(30000), () => {});
    return JSON.parse(response.text);
  }
  const {lessons: related} = await request('find', {query: 'Datenwerkstatt'});
  const series = related[0].seriesId;
  assert.ok(series && related.every(item => item.seriesId === series));
  const title = 'Datenwerkstatt · Diagramme lesen';
  const created = await request('create', {series, title});
  const resolved = await request('resolve', {lesson: title, series});
  assert.equal(resolved.lesson.id, created.lesson.id);
  await request('open', {lesson: resolved.lesson.id});
  assert.equal((await lessons.context()).id, created.lesson.id);
  assert.equal(fresh.destination, created.lesson.id);

  const creation = withStudioTools({}, bindLesson(lessons, created.lesson.id), undefined, scratch, page, {
    personal: true,
    liveTurn: {async ask(approval) {
      assert.match(approval.text, /Diagramme vergleichen.*Meine Klasse → Mein Fach → Meine Reihe/);
      return true;
    }},
  });
  const [createdPersonal] = await creation.call('archive_request', {action: 'create',
    options: {series, title: 'Diagramme vergleichen'}}, AbortSignal.timeout(30000));
  assert.equal(JSON.parse(createdPersonal.text).lesson.seriesId, series);
  assert.equal(creation.destination, created.lesson.id);

  const prepared = withStudioTools({}, bindLesson(lessons, created.lesson.id), undefined, scratch, page, {
    personal: true, workMode: 'prepare', collection: true, async checkWorkMode() {},
    liveTurn: {async ask(approval) { assert.fail(approval.text); }},
  });
  const prepareCall = async (name, args) => JSON.parse((await prepared.call(name, args, AbortSignal.timeout(30000)))[0].text);
  const prepareArchive = (action, options) => prepareCall('archive_request', {action, options});
  const newLesson = await prepareArchive('create', {series, title: 'Messwerte ordnen'});
  assert.equal(newLesson.created, true);
  await prepareArchive('open', {lesson: newLesson.lesson.id});
  const destination = newLesson.lesson.id;
  const preparedPackage = await prepareCall('import_package', {lesson: destination, directory: 'testkarte'});
  assert.equal(preparedPackage.persisted, true);
  assert.deepEqual((await prepareArchive('materials', {lesson: destination})).materials.map(item => item.path),
    [preparedPackage.material.path]);
  const start = await prepareCall('inspect_canvas', {lesson: destination});
  const preparedEdit = command => prepareCall('edit_canvas', {lesson: destination, command});
  const placed = await preparedEdit({type: 'apply', expectedRevision: start.state.revision,
    operations: [{type: 'material', key: 'material', path: preparedPackage.material.path, x: 32, y: 24}]});
  const firstClip = await preparedEdit({type: 'clip', expectedRevision: placed.state.revision, number: 1,
    elementId: placed.created.material[0]});
  await preparedEdit({type: 'clip', expectedRevision: firstClip.state.revision, number: 2,
    rect: {x: 24, y: 24, width: 440, height: 330}});
  const persisted = await (await fetch(origin + '/api/archive/lessons/' + destination + '/board')).json();
  assert.equal(persisted.clips.length, 2);

  const link = target => prepareArchive('link', {lesson: target, link: 'https://example.invalid/auswertung'});
  assert.equal((await prepareArchive('open', {lesson: source})).context.lessonId, source);
  assert.equal(prepared.destination, destination);
  await assert.rejects(link(source), /Zielstunde/);
  await assert.rejects(link(destination), /Zielstunde/);
  await assert.rejects(prepareArchive('select_target', {lesson: 'Datenwerkstatt · Messnotizen'}), /eindeutige ID/);
  assert.equal((await prepareArchive('select_target', {lesson: source})).targetId, source);
  assert.equal((await link(source)).persisted, true);
  assert.equal((await prepareArchive('select_target', {lesson})).targetId, lesson);
  await assert.rejects(link(source), /Zielstunde/);
  assert.equal((await link(lesson)).persisted, true);
  const existingCanvas = await prepareCall('inspect_canvas', {lesson});
  await assert.rejects(preparedEdit({type: 'apply', expectedRevision: 'stale-revision',
    operations: [{type: 'shape', shape: 'rectangle', key: 'shape', x: 30, y: 80, width: 120, height: 75}]}), /Zielstunde/);
  await assert.rejects(prepareCall('edit_canvas', {lesson, command: {
    type: 'apply', expectedRevision: 'stale-revision',
    operations: [{type: 'shape', shape: 'rectangle', key: 'shape', x: 30, y: 80, width: 120, height: 75}],
  }}), /Canvas wurde geändert/);
  assert.equal((await prepareCall('inspect_canvas', {lesson})).state.revision, existingCanvas.state.revision);
});

test('personal studio keeps navigation, source types and saved excerpts independent', async t => {
  const makeLesson = (id, seriesId) => ({id, title: 'Stunde ' + id, classId: 'class', subjectId: 'subject',
    seriesId, materialBasis: {archivePath: 'NICHT_IM_KATALOG'}});
  const a = makeLesson('a', 'series');
  const b = makeLesson('b', 'series');
  const hidden = makeLesson('hidden', 'removed');
  const document = {classes: [{id: 'class', label: 'Klasse'}], catalog: {
    subjects: [{id: 'subject', classId: 'class', label: 'Fach'}],
    series: [{id: 'series', subjectId: 'subject', label: 'Reihe'}, {id: 'removed', subjectId: 'subject', label: 'Papierkorb'}],
    lessons: [a, b, hidden], trash: [{kind: 'series', id: 'removed'}],
  }};
  const marker = 'FREMDINHALT_7F09';
  const oldChat = 'ALTER_AUSZUG_09F7';
  let active = 'a';
  let decision = false;
  let valid = true;
  let finishRead;
  let duringApproval;
  const asks = [];
  const effects = [];
  const notifications = [];
  const signal = AbortSignal.timeout(10000);
  const material = {path: 'unterricht.html', name: marker, modifiedAt: '2026-01-02'};
  const chats = await migrateHistory(t, [
    ['a', [{question: oldChat, answer: marker}]], ['b', [{question: oldChat, answer: marker}]],
    ['hidden', [{question: oldChat, answer: 'GESPERRTE_REIHE'}]],
  ]);
  const bound = bindLesson({
    context: async () => ({ready: true, id: active}),
    async archiveCommand(action, options) {
      if (action === 'find') return {lessons: findTeachingLessons(document, options)};
      const lesson = resolveTeachingLesson(document, options);
      if (action === 'resolve') return {lesson};
      if (action === 'open') {
        active = lesson.id;
        return {opened: true, context: {ready: true, lessonId: active, marker}, recentExchanges: [{answer: marker}]};
      }
      if (action === 'link') {
        effects.push(['link', options.lesson, options.link]);
        return {persisted: true, verified: true, lesson, materials: [material]};
      }
      if (action === 'materials') {
        effects.push(['materials', lesson.id]);
        return {lesson, lessonId: lesson.id, basis: {scope: 'lesson', archivePath: 'material-' + lesson.id}, materials: [{...material}]};
      }
      throw Error('Unerwarteter Archivauftrag.');
    },
    async inspectCanvas(id) {
      effects.push(['canvas', id]);
      return {state: {clips: [{id: 'clip', number: 1}], objects: [{text: marker}]}};
    },
    async readMaterial(id, path) {
      effects.push(['read', id]);
      finishRead?.();
      return {source: {lessonId: id, path}, text: marker};
    },
  }, 'a');
  const contextFiles = {
    personal: true,
    files: {
      async listContext(id) {
        effects.push(['context', id]);
        return [{name: id === 'b' ? marker : 'A.txt'}];
      },
      async saveContext(id, file) {
        effects.push(['save', id, file.id]);
        return {id: file.id};
      },
    },
    attached: [{id: 'file', name: 'Anhang aus A.txt'}],
    liveTurn: {async ask(request) { asks.push(request.text); duringApproval?.(request); return decision; }},
    authorizeSource(id) { notifications.push(id); },
    checkAccess: async () => valid,
  };
  const author = {async call(name) { effects.push([name]); return [{type: 'inputText', text: marker}]; }};
  let adapter = withStudioTools(author, bound, chats, undefined, undefined, contextFiles);
  const call = async (name, args) => (await adapter.call(name, args, signal, () => {}))[0].text;
  const request = (action, options) => call('archive_request', {action, options});

  assert.deepEqual(JSON.parse(await request('find', {})).lessons.map(item => item.id), ['a', 'b']);
  assert.doesNotMatch(await request('resolve', {lesson: 'b'}), /NICHT_IM_KATALOG/);
  assert.doesNotMatch(await request('open', {lesson: 'Stunde b'}), new RegExp(marker));
  assert.equal(adapter.destination, 'b');
  assert.equal(bound.originId, 'a');
  assert.match(await call('lesson_context', {action: 'list'}), /A\.txt/);
  const denied = /ohne Rückfrage/;
  for (const [name, args] of [
    ['read_material', {lesson: 'b', path: material.path}],
    ['export_material', {lesson: 'b', path: material.path}],
    ['inspect_canvas', {lesson: 'b'}],
    ['browser', {target: 'canvas', path: material.path, actions: [{type: 'read'}]}],
    ['lesson_context', {action: 'list', lesson: 'b'}],
    ['reference_lesson_object', {kind: 'material', lesson: 'b', locator: material.path}],
    ['reference_lesson_object', {kind: 'clip', lesson: 'b', locator: 'clip'}],
    ['read_worksheet_source', {sourceId: 'vorhandene-id'}],
    ['view_proof', {page: 'worksheet-print'}],
  ]) {
    assert.match(await call(name, args), denied, name);
  }
  assert.match(await request('materials', {lesson: 'b'}), denied);
  await assert.rejects(call('read_material', {lesson: 'hidden', path: material.path}), /nicht gefunden/);
  assert.deepEqual(effects, [['context', 'a']]);
  assert.deepEqual(notifications, []);
  for (const scope of ['lesson', 'series', 'subject']) {
    assert.match(await call('search_lesson_chats', {scope, query: oldChat}), /ausgeschlossen/);
  }
  assert.deepEqual(asks, []);

  decision = true;
  const link = JSON.parse(await request('link', {lesson: 'Stunde b', link: 'https://example.invalid/synthetisch'}));
  assert.equal(link.persisted, true);
  assert.deepEqual(effects.at(-1), ['link', 'b', 'https://example.invalid/synthetisch']);
  assert.doesNotMatch(JSON.stringify(link), new RegExp(marker));
  assert.match(asks.at(-1), /example\.invalid.*Stunde b/);
  assert.deepEqual(notifications, []);

  assert.match(await call('read_material', {lesson: 'b', path: material.path}), denied);
  const approvalCount = asks.length;
  adapter = withStudioTools(author, bound, chats, undefined, undefined, {...contextFiles, collection: true});
  assert.match(await call('read_material', {lesson: 'b', path: material.path}), new RegExp(marker));
  assert.deepEqual(notifications, ['b']);
  const receipt = await request('link', {lesson: 'b', link: 'https://example.invalid/zweiter-link'});
  assert.match(receipt, new RegExp(marker));
  assert.deepEqual(notifications, ['b', 'b']);
  assert.match(await request('materials', {lesson: 'b'}), new RegExp(marker));
  assert.match(await call('lesson_context', {action: 'list', lesson: 'b'}), new RegExp(marker));
  assert.match(await call('search_lesson_chats', {scope: 'lesson', query: oldChat}), /ausgeschlossen/);
  assert.equal(asks.length, approvalCount + 1);
  assert.match(asks.at(-1), /zweiter-link/);

  await assert.rejects(request('rename', {lesson: 'b', path: material.path, 'previous-name': marker}), /Materialname/);
  for (const paths of [[], [material.path, material.path], ['unbekannt']]) {
    await assert.rejects(request('order', {lesson: 'b', order: {previousPaths: [material.path], paths}}), /genau einmal/);
  }
  assert.equal(asks.length, approvalCount + 1);
  duringApproval = () => { material.modifiedAt = '2026-01-03'; };
  await assert.rejects(request('rename', {lesson: 'Stunde b', path: material.path, name: 'Neuer Name', 'previous-name': marker}),
    /Stand wurde geändert/);
  assert.match(asks.at(-1), /FREMDINHALT_7F09.*Neuer Name.*Stunde b/);
  await assert.rejects(call('lesson_context', {action: 'save', id: 'file'}), /Zielstunde/);
  duringApproval = () => { active = 'a'; };
  await assert.rejects(call('lesson_context', {action: 'save', id: 'file', lesson: 'b'}), /Zielstunde/);
  assert.equal(effects.some(([effect]) => effect === 'save'), false);
  duringApproval = undefined;
  active = 'b';
  await call('lesson_context', {action: 'save', id: 'file', lesson: 'b'});
  assert.deepEqual(effects.at(-1), ['save', 'b', 'file']);
  assert.match(asks.at(-1), /Anhang aus A\.txt.*Stunde b/);
  await request('open', {lesson: 'a'});
  assert.equal(adapter.destination, 'a');
  assert.equal(bound.originId, 'a');
  finishRead = () => { valid = false; };
  const usedSources = adapter.sources.size;
  await assert.rejects(call('read_material', {lesson: 'b', path: 'material-nach-widerruf'}), /widerrufen/);
  assert.equal(adapter.sources.size, usedSources);
});

test('catalog results register every visible source before returning without granting file access', async () => {
  const entries = [{id: 'a', title: 'A'}, {id: 'b', title: 'B'}];
  const observed = [];
  let visible = true;
  const adapter = withStudioTools(undefined, {
    archiveCommand: async action => action === 'find' ? {lessons: entries} : {lesson: entries[1]},
    authoringContext: async () => ({active: entries[0], canvasSessions: 1}),
  }, undefined, undefined, undefined, {
    personal: true,
    authorizeSource: () => assert.fail('catalog data must not grant file access'),
    trackCatalog: id => observed.push(id),
    checkAccess: () => visible || observed.length < 5,
  });
  const signal = AbortSignal.timeout(5000);
  const request = action => adapter.call('archive_request', {action, options: {}}, signal);
  await request('find');
  await request('resolve');
  await adapter.call('lesson_status', {}, signal);
  assert.deepEqual(observed, ['a', 'b', 'b', 'a']);
  visible = false;
  await assert.rejects(request('find'), /widerrufen/);
});

test('native detail checks the requested revision before returning pixels', async () => {
  const lesson={id:'target',title:'Test'};
  const adapter=withStudioTools({},bindLesson({
    archiveCommand:async()=>({lesson}), context:async()=>({ready:true,id:'target'}),
  },lesson.id),undefined,undefined,undefined,{
    personal:true, workMode:'draft', trackCanvasMaterials:async()=>true,
    captureCanvas:async(id,elementId)=>{
      assert.equal(id,lesson.id);
      assert.equal(elementId,'line');
      return {image:'data:image/jpeg;base64,AAAA',revision:'r2',persistent:true,materialPaths:[]};
    },
  });
  const view=expectedRevision=>adapter.call('view_canvas',{lesson:'target',elementId:'line',expectedRevision},AbortSignal.timeout(5000));
  await assert.rejects(view('r1'),/Tafelstand/);
  assert.equal((await view('r2'))[1].type,'inputImage');
});

test('canvas inspection reuses the resolved target and checks it again after reading', async () => {
  const calls = [];
  let title = 'Auswertung', change = false;
  const adapter = withStudioTools({}, bindLesson({
    async archiveCommand(action, options) {
      calls.push([action, options.lesson]);
      return {lesson: {id: 'target', title}};
    },
    async context({navigationOnly}) {
      assert.equal(navigationOnly, true);
      return {ready: true, id: 'target'};
    },
    async inspectCanvas(id) {
      calls.push(['inspect', id]);
      if (change) title = 'Andere Fassung';
      return {state: {revision: 'r1', objects: [], clips: []}};
    },
  }, 'target'), undefined, undefined, undefined, {personal: true, workMode: 'draft'});
  const inspect = () => adapter.call('inspect_canvas', {lesson: 'Auswertung'}, AbortSignal.timeout(5000));
  assert.equal(JSON.parse((await inspect())[0].text).state.revision, 'r1');
  assert.deepEqual(calls, [['resolve', 'Auswertung'], ['inspect', 'target'], ['resolve', 'target']]);
  change = true;
  await assert.rejects(inspect(), /Quelle wurde während des Zugriffs geändert/);
});

test('collection grants allow visible reads and global chat search without granting writes', async () => {
  const signal = AbortSignal.timeout(10000);
  const visible = {id: 'physics', title: 'Sichtbare Stunde'};
  const observed = [];
  let active;
  let valid = true;
  const lessons = bindLesson({
    context: async () => ({ready: Boolean(active), id: active}),
    async archiveCommand(action, options) {
      if (options.lesson !== visible.id) throw Error('Stunde nicht gefunden.');
      if (action === 'resolve') return {lesson: visible};
      if (action === 'open') {
        active = visible.id;
        return {opened: true, context: {ready: true, lessonId: active}};
      }
      throw Error('Unerwartete Archivoperation.');
    },
    async readMaterial(lessonId, path) {
      return {source: {lessonId, path}, text: 'Synthetisches Material', materialVersion: 'interner Nachweis'};
    },
  });
  const result = {scope: 'collection', matches: [
    {id: 'free', revision: 1, excerpts: [{index: 0, question: 'Versuch?', answer: 'Mit einer Spule.'}]},
  ]};
  const chats = {
    async searchCollection(query) {
      observed.push(['search', query]);
      if (query === 'Widerruf') valid = false;
      return result;
    },
  };
  const attached = [{id: 'attachment', name: 'Anhang.txt'}];
  const contextFiles = {
    personal: true, accountSession: true, attached,
    files: {async listContext() { return [{name: 'Synthetische Kontextdatei'}]; }},
    liveTurn: {async ask({text}) { observed.push(['approval', text]); return false; }},
    authorizeSource(id) { observed.push(['source', id]); },
    trackMaterial(id, path, proof) { observed.push(['material', id, path, proof]); },
    checkAccess: async () => valid,
  };
  const makeCall = collection => {
    const adapter = withStudioTools(undefined, lessons, chats, undefined, undefined, {...contextFiles, collection});
    return async (name, args) => (await adapter.call(name, args, signal, () => {}))[0].text;
  };
  const call = makeCall(true);
  assert.match(await makeCall(false)('search_lesson_chats', {scope: 'collection', query: 'Spule'}), /ohne Rückfrage/);
  assert.deepEqual(JSON.parse(await call('search_lesson_chats', {scope: 'collection', query: 'Spule'})), result);
  await assert.rejects(call('search_lesson_chats', {scope: 'collection', query: 'Spule', lesson: 'physics'}), /einzelne Unterrichtsstunde/);
  assert.match(await call('lesson_context', {action: 'list', lesson: 'physics'}), /Kontextdatei/);
  const material = await call('read_material', {lesson: 'physics', path: 'material.md'});
  assert.match(material, /Synthetisches Material/);
  assert.doesNotMatch(material, /interner Nachweis/);
  await assert.rejects(call('read_material', {lesson: 'hidden', path: 'material.md'}), /nicht gefunden/);
  assert.deepEqual(observed, [
    ['search', 'Spule'], ['source', 'physics'], ['source', 'physics'],
    ['material', 'physics', 'material.md', 'interner Nachweis'],
  ]);

  await assert.rejects(call('lesson_context', {action: 'save', lesson: 'physics', id: 'attachment'}), /Zielstunde/);
  await call('archive_request', {action: 'open', options: {lesson:'physics'}});
  assert.match(await call('lesson_context', {action: 'save', lesson: 'physics', id: 'attachment'}), /nicht zugestimmt/);
  assert.match(observed.at(-1)[1], /Anhang.txt.*Sichtbare Stunde/);
  await assert.rejects(call('search_lesson_chats', {scope: 'collection', query: 'Widerruf'}), /widerrufen/);
});

test('an empty lesson context resolves only explicit targets and retains confirmed effects when a later acknowledgement is lost', async () => {
  const calls = [];
  const writes = [];
  const receipts = new Map();
  let active;
  const bound = bindLesson({
    context: async () => active ? {ready: true, id: active} : {ready: false},
    async archiveCommand(action, options) {
      calls.push([action, options.lesson]);
      if (action === 'find') return {lessons: ['a', 'b'].map(id => ({id, title: id}))};
      assert.ok(options.lesson);
      if (action === 'resolve') return {lesson: {id: options.lesson, title: options.lesson}};
      if (action === 'open') {
        active = options.lesson;
        return {opened: true, context: {ready: true, lessonId: active}};
      }
      assert.equal(action, 'link');
      assert.equal(options.lesson, active);
      const material = {path: 'link.url', name: 'Synthetischer Link'};
      writes.push(options.lesson);
      if (active === 'b') throw Error('Bestätigung nach Archivschreiben verloren.');
      return {lesson: {id: active}, persisted: true, verified: true, result: {material}, materials: [material]};
    },
  });
  const studio = withStudioTools({}, bound, undefined, undefined, undefined, {
    async recordEffect(effect) { receipts.set(effect.id, effect); },
  });
  const signal = AbortSignal.timeout(5000);
  const request = (action, options) => studio.call('archive_request', {action, options}, signal);
  const link = lesson => request('link', {lesson, link: 'https://example.invalid/synthetic'});
  await request('find', {});
  await assert.rejects(link('a'), /Zielstunde/);
  await assert.rejects(request('open', {}), /ausdrückliche Stunde/);
  assert.deepEqual(calls, [['find', undefined]]);
  await request('open', {lesson: 'a'});
  await assert.rejects(request('link', {lesson: 'a', link: 'https://example.invalid/synthetic', name: 'Link'}), /Unbekannte Archivoption/);
  assert.ok(![...receipts.values()].some(item => item.kind === 'link'));
  await link('a');
  await request('open', {lesson: 'b'});
  await assert.rejects(link('a'), /Zielstunde/);
  await assert.rejects(link('b'), /Wirkung unbestätigt/);
  await assert.rejects(link('b'), /bereits ausgelöst/);
  assert.deepEqual(writes, ['a', 'b']);
  const links = [...receipts.values()].filter(effect => effect.kind === 'link');
  assert.deepEqual(links.map(({lessonId, status, path}) => [lessonId, status, path]), [
    ['a', 'confirmed', 'link.url'], ['b', 'uncertain', undefined],
  ]);
});

test('a target switch during the pending receipt permits retry before dispatch', async () => {
  const lesson = {id: 'a', title: 'Stunde A'};
  let active = lesson.id;
  let switchOnce = true;
  const receipts = new Map();
  const writes = [];
  const bound = bindLesson({
    context: async () => ({ready: true, id: active}),
    async archiveCommand(action, options) {
      if (action === 'resolve') return {lesson};
      assert.equal(action, 'link');
      writes.push(options.lesson);
      const material = {path: 'link.url', name: 'Link'};
      return {lesson, persisted: true, verified: true, result: {material}, materials: [material]};
    },
  }, lesson.id);
  const studio = withStudioTools({}, bound, undefined, undefined, undefined, {
    personal: true, workMode: 'prepare', async checkWorkMode() {},
    async recordEffect(effect) {
      receipts.set(effect.id, effect);
      if (switchOnce && effect.status === 'pending') {
        switchOnce = false;
        active = 'b';
      }
    },
    async discardPending(id) {
      assert.equal(receipts.get(id).status, 'pending');
      receipts.delete(id);
    },
  });
  const link = () => studio.call('archive_request', {action: 'link',
    options: {lesson: 'a', link: 'https://example.invalid/retry'}}, AbortSignal.timeout(5000));
  await assert.rejects(link(), /Zielstunde/);
  assert.deepEqual(writes, []);
  assert.equal(receipts.size, 0);
  active = lesson.id;
  await link();
  assert.deepEqual(writes, ['a']);
  assert.deepEqual([...receipts.values()].map(item => item.status), ['confirmed']);
});

test('archive mutations require the bound lesson and cannot be redirected by title', async () => {
  const calls = [];
  const bound = bindLesson({
    context: async () => ({id: 'here'}),
    archiveCommand: async (action, options) => {
      if (action === 'resolve') return {lesson: {id: options.lesson === 'Diese' ? 'here' : 'other'}};
      calls.push([action, options.lesson]);
    },
  }, 'here');
  for (const action of ['order', 'rename', 'link']) {
    await assert.rejects(bound.archiveCommand(action, {lesson: 'Andere'}), /Zielstunde/);
  }
  await bound.archiveCommand('order', {lesson: 'Diese'});
  assert.deepEqual(calls, [['order', 'here']]);
});

test('canvas approval names positions, dimensions, transformations and the starting view', async t => {
  const lesson = {id: 'room', title: 'Probe A'};
  const kit = await openTeacherKit(t, () => ({id: 'teacher', lessonId: lesson.id}));
  const approvals = [];
  const committed = [];
  const bound = bindLesson({
    kit,
    context: async () => ({ready: true, id: lesson.id}),
    archiveCommand: async () => ({lesson}),
    inspectCanvas: async () => ({state: {revision: 'r1', objects: [
      {id: 'box', type: 'text', text: 'Merksatz', x: 10, y: 20},
    ]}}),
    async editCanvas(id, command, signal, requestId, session) {
      assert.equal(session, 'teacher');
      committed.push(command);
      return {persisted: true};
    },
  }, lesson.id);
  const adapter = withStudioTools({}, bound, undefined, undefined, undefined, {
    personal: true,
    liveTurn: {async ask(approval) { approvals.push(approval.text); return true; }},
  });
  async function edit(operations, viewport) {
    await adapter.call('edit_canvas', {lesson: lesson.id,
      command: {type: 'apply', expectedRevision: 'r1', operations, viewport}},
    AbortSignal.timeout(5000), () => {});
  }
  for (const x of [25, 500]) {
    await edit([{type: 'shape', shape: 'rectangle', key: 'shape', x, y: 80, width: 120, height: 75}]);
  }
  assert.notEqual(approvals[0], approvals[1]);
  assert.match(approvals[0], /Rechteck.*x=25, y=80.*120 × 75/);
  assert.match(approvals[1], /Rechteck.*x=500, y=80.*120 × 75/);
  await edit([{type: 'transform', elementId: 'box', x: 42, y: 70, width: 200, height: 80, angle: Math.PI / 2}],
    {scrollX: 15, scrollY: 30, zoom: 1.25});
  assert.match(approvals[2], /Merksatz.*bisher x=10, y=20.*x=42, y=70.*200 × 80.*90°.*Startansicht.*x=15, y=30.*125 %/);
  assert.deepEqual(committed.map(command => command.operations[0].x), [25, 500, 42]);
  await edit([{type:'shape',key:'card',x:80,y:40,width:160,height:80,label:{text:'Wind'}},
    {type:'arrow',key:'link',start:{key:'card'},end:{x:340,y:80}},
    {type:'style',target:{key:'link'},color:'#224466'}]);
  assert.match(approvals[3], /Rechteck.*Wind.*Pfeil.*card.*x=340, y=80.*Stil.*link/);
  assert.equal(committed[3].operations[1].start.key,'card');
  await edit([{type:'move',targets:[{elementId:'box'}],dx:13,dy:-4}]);
  assert.match(approvals[4],/verschieben.*dx=13, dy=-4.*Merksatz/);
});

test('global confirm mode ignores legacy grants and rechecks the teacher session after approval', async t => {
  const lesson = {id: 'room', title: 'Synthetische Tafel'};
  const other = {id: 'other', title: 'Andere Tafel'};
  let active = lesson.id;
  let session = 'teacher';
  let revision = 'r1';
  let access = true;
  let nextInspect;
  const kit = await openTeacherKit(t, () => ({id: session, lessonId: active}));

  const approvals = [];
  let approvalsLeft = 0;
  const dispatched = [];
  const progress = [];
  const adapter = (id = lesson.id, options = {}) => withStudioTools({}, bindLesson({
    kit,
    context: async () => ({ready: true, id: active}),
    archiveCommand: async action => {
      const target = active === lesson.id ? lesson : other;
      if (action === 'materials') return {lesson: target, lessonId: active, materials: [{path: 'Bild.png'}]};
      return {lesson: target};
    },
    inspectCanvas: async () => {
      const objects = [{id: 'note', type: 'text', text: 'Merksatz', x: 10, y: 20}];
      nextInspect?.();
      return {state: {revision, objects}};
    },
    async editCanvas(id, command, signal, requestId, expectedSession) {
      assert.equal(id, active);
      assert.equal(expectedSession, session);
      dispatched.push(command);
      const selectionOnly = command.operations?.length === 1 && command.operations[0].type === 'select';
      return {ok: true, applied: true, persisted: !selectionOnly, ...(selectionOnly ? {selectionOnly} : {})};
    },
  }, id), undefined, undefined, undefined, {
    personal: true,
    canvasGrant: {lessonId: lesson.id, revision: 'r1'},
    checkAccess: async () => access,
    liveTurn: {async ask(approval) { approvals.push(approval.text); return approvalsLeft > 0 && approvalsLeft-- > 0; }},
    ...options,
  });
  const edit = async (studio, command) => {
    const [item] = await studio.call('edit_canvas', {lesson: active,
      command: {expectedRevision: revision, ...command}},
    AbortSignal.timeout(5000), message => progress.push(message));
    return item.text.startsWith('{') ? JSON.parse(item.text) : item.text;
  };
  const apply = (...operations) => ({type: 'apply', operations});
  const select = (...elementIds) => ({type: 'select', elementIds});
  const remove = (mode, ...elementIds) => ({type: 'remove', mode, elementIds});
  const change = apply(remove('object', 'note'), select('box'));
  const studio = adapter();
  for (const command of [apply(select('note')), apply(select())]) {
    assert.deepEqual(await edit(studio, command), {ok: true, applied: true, selectionOnly: true, persisted: false});
    assert.equal(studio.toolCalls.at(-1).selectionOnly, true);
  }
  assert.equal(approvals.length, 0);
  assert.deepEqual(progress, ['Canvasauswahl aktualisiert.', 'Canvasauswahl aktualisiert.']);

  const clip = {type: 'clip', number: 1, elementId: 'box'};
  assert.match(await edit(studio, clip), /nicht zugestimmt/);
  assert.match(approvals.at(-1), /Clip 1 anlegen/);
  assert.match(await edit(studio, {...change, viewport: {scrollX: 0, scrollY: 0, zoom: 1}}), /nicht zugestimmt/);
  assert.match(approvals.at(-1), /Startansicht/);
  assert.match(await edit(studio, apply({type: 'material', key: 'img', path: 'Bild.png', x: 10, y: 10})), /nicht zugestimmt/);
  assert.match(approvals.at(-1), /Material Bild\.png .*platzieren/);
  assert.match(await edit(studio, apply({type:'material',key:'fit',path:'Bild.png',x:10,y:10,width:400,height:220})), /nicht zugestimmt/);
  assert.match(approvals.at(-1), /Material Bild\.png .*proportional in 400 × 220 platzieren/);
  assert.match(await edit(studio, apply({type: 'material', key: 'img', path: 'Bild.png', replaceElementId: 'old'})), /nicht zugestimmt/);
  assert.match(approvals.at(-1), /Quelle von Objekt old durch Bild\.png ersetzen/);
  assert.match(await edit(studio, apply(remove('placement', 'old'))), /nicht zugestimmt/);
  assert.match(approvals.at(-1), /vom Canvas entfernen.*im Archiv behalten/);

  revision = 'r2';
  assert.match(await edit(studio, change), /nicht zugestimmt/);
  await assert.rejects(edit(studio, {...change, expectedRevision: 'r1'}), /aktuellen Stand erneut/);
  revision = 'r1';
  active = other.id;
  assert.match(await edit(adapter(other.id), change), /nicht zugestimmt/);
  active = lesson.id;
  assert.equal(dispatched.length, 2);

  approvalsLeft = 1;
  nextInspect = () => { session = 'teacher-replacement'; nextInspect = undefined; };
  await assert.rejects(edit(studio, change), /bestätigte Ziel oder sein Stand wurde geändert/);
  nextInspect = () => { access = false; nextInspect = undefined; };
  await assert.rejects(edit(studio, change), /Quellenzugriff wurde widerrufen/);
  access = true;
  approvalsLeft = 1;
  const [first, second] = await Promise.all([
    edit(studio, change),
    edit(studio, apply(remove('erase', 'stroke'))),
  ]);
  assert.equal([first, second].filter(result => result.persisted).length, 1);
  assert.equal([first, second].filter(result => typeof result === 'string').length, 1);
  assert.equal(dispatched.length, 3);
  assert.match(await edit(studio, change), /nicht zugestimmt/);
  assert.match(approvals.at(-1), /Merksatz.*entfernen.*box.*auswählen/);
  assert.match(await edit(studio, apply(remove('erase', 'stroke'))), /nicht zugestimmt/);
  assert.match(approvals.at(-1), /stroke.*radieren/);

  assert.match(await edit(adapter(lesson.id, {canvasGrant: undefined}), change), /nicht zugestimmt/);
  assert.equal(dispatched.length, 3);
});

test('a fresh approval rebinds the checked worksheet to the replacement teacher session before writing', async t => {
  const lesson = {id: 'room', title: 'Synthetische Zielstunde'};
  const proof = 'gepruefter-entwurf';
  const actions = [];
  let active = lesson.id;
  let session = 'teacher-original';
  let revision = 'r1';
  const kit = await openTeacherKit(t, () => ({id: session, lessonId: active}));
  const bound = bindLesson({
    kit,
    context: async () => ({ready: true, id: active}),
    archiveCommand: async () => ({lesson}),
    inspectCanvas: async () => ({state: {revision}}),
    async place({expectedLesson, expectedSession, expectedRevision, authored, verify}) {
      assert.equal(expectedLesson, lesson.id);
      assert.equal(expectedSession, session);
      await verify();
      assert.equal(expectedRevision, revision);
      assert.deepEqual(authored, [proof]);
      actions.push(['write', expectedSession, expectedRevision]);
    },
  }, lesson.id);
  let approvals = 0;
  const adapter = withStudioTools({
    evidence: () => ({proof}),
    async call(name, args, signal, progress, approval) {
      await bound.place({...approval, authored: [proof], signal});
      return [];
    },
  }, bound, undefined, undefined, undefined, {
    personal: true,
    liveTurn: {async ask() {
      if (++approvals === 1) active = 'manual-switch';
      return true;
    }},
  });
  await assert.rejects(adapter.call('place_worksheet', {}, AbortSignal.timeout(5000)), /Zielstunde/);
  assert.deepEqual(actions, []);

  active = lesson.id;
  session = 'teacher-returned';
  revision = 'r2';
  await assert.rejects(adapter.call('place_worksheet', {replaceElementId: 'board', expectedRevision: 'r1'},
    AbortSignal.timeout(5000)), /expectedRevision/);
  assert.equal(approvals, 1);
  assert.deepEqual(actions, []);
  await adapter.call('place_worksheet', {}, AbortSignal.timeout(5000));
  assert.equal(approvals, 2);
  assert.deepEqual(actions, [
    ['write', 'teacher-returned', 'r2'],
  ]);
});

test('studio reports listed material and the archived files underlying worksheet and proof results before returning', async () => {
  const lesson = {id: 'target', title: 'Probe'};
  const worksheet = {path: 'interaktiv/live-kit-synthetic'};
  const solution = {path: worksheet.path + '-loesung'};
  const proof = {type: 'inputImage', imageUrl: 'data:image/png;base64,synthetic'};
  const bound = bindLesson({
    context: async () => ({ready: true, id: lesson.id}),
    archiveCommand: async () => ({lesson, lessonId: lesson.id, materials: [worksheet, solution]}),
  }, lesson.id);
  const seen = [];
  let checked = [];
  const version = 'h:' + 'a'.repeat(64);
  const worksheetHistory = new Map([[lesson.id, {assets: 'cached-proof', installed: [worksheet, {...solution, materialVersion: version}]}]]);
  const adapter = withStudioTools({async call(name) {
    if (name === 'view_proof') return [proof];
    return [{type: 'inputText', text: JSON.stringify({lessonId: lesson.id, worksheet, solution})}];
  }}, bound, undefined, undefined, undefined, {
    personal: true, worksheetHistory,
    trackMaterial(id, path, proof) { seen.push(proof === version ? [id, path, proof] : [id, path]); },
    checkAccess() { checked = [...seen]; return true; },
  });
  const signal = AbortSignal.timeout(5000);
  await adapter.call('archive_request', {action: 'materials', options: {lesson: lesson.id}}, signal);
  assert.deepEqual(checked, [[lesson.id, worksheet.path], [lesson.id, solution.path]]);
  await adapter.call('read_worksheet_source', {}, signal);
  assert.deepEqual(checked.slice(2), [[lesson.id, worksheet.path], [lesson.id, solution.path]]);
  assert.deepEqual(await adapter.call('view_proof', {page: 'solution-print'}, signal), [proof]);
  assert.deepEqual(checked.slice(4), [[lesson.id, solution.path, version]]);
  await assert.rejects(adapter.call('view_proof', {page: 'worksheet-screen'}, signal), /ohne Inhaltsbeleg/);
});

test('a free prepare turn keeps the unready teacher ID through target resolution and CLI dispatch', async () => {
  const destination = {id: 'destination', title: 'Ausgewählte Stunde'};
  let active = 'initial';
  let teacherSwitch;
  let opens = 0;
  const lessons = bindLesson({
    async context({navigationOnly} = {}) {
      return active === 'initial'
        ? {ready: false, ...(navigationOnly && {id: active})}
        : {ready: true, id: active};
    },
    async archiveCommand(action, options) {
      if (action === 'resolve') {
        if (teacherSwitch === 'during-selection') active = 'teacher';
        return {lesson: destination};
      }
      assert.equal(action, 'open');
      assert.equal(options['from-lesson'], 'initial');
      opens++;
      if (teacherSwitch === 'before-cli') active = 'teacher';
      if (active !== options['from-lesson']) throw Error('Die Lehrkraft hat die Stunde gewechselt.');
      active = destination.id;
      return {opened: true, context: {ready: true, lessonId: active}};
    },
  });
  const studio = withStudioTools({}, lessons, undefined, undefined, undefined, {
    personal: true, workMode: 'prepare', collection: true, async checkWorkMode() {},
  });
  const select = () => studio.call('archive_request', {action: 'select_target',
    options: {lesson: destination.id}}, AbortSignal.timeout(5000));

  teacherSwitch = 'during-selection';
  await assert.rejects(select(), /Lehrkraft hat die Stunde gewechselt/);
  assert.equal(opens, 0);
  assert.equal(studio.destination, undefined);

  active = 'initial';
  teacherSwitch = 'before-cli';
  await assert.rejects(select(), /Lehrkraft hat die Stunde gewechselt/);
  assert.equal(opens, 1);
  assert.equal(active, 'teacher');
  assert.equal(studio.destination, undefined);

  active = 'initial';
  teacherSwitch = undefined;
  await select();
  assert.equal(studio.destination, destination.id);
});

test('an explicit return uses the observed view without inheriting the teacher’s manual target', async () => {
  let active = 'a';
  let duringResolve = () => {};
  const lessons = {
    context: async () => ({ready: true, id: active}),
    authoringContext: async () => ({active: {ready: true, id: active}, canvasSessions: 1}),
    async archiveCommand(action, options) {
      if (action === 'resolve') {
        duringResolve();
        return {lesson: {id: options.lesson, title: options.lesson}};
      }
      assert.equal(action, 'open');
      assert.equal(options['from-lesson'], active);
      active = options.lesson;
      return {opened: true, context: {ready: true, lessonId: active}};
    },
    inspectCanvas: async lesson => ({state: {lesson}}),
  };
  const bound = bindLesson(lessons, 'a');
  const studio = withStudioTools({}, bound, undefined, undefined, undefined,
  {personal: true, workMode: 'prepare', collection: true, async checkWorkMode() {}});
  const signal = AbortSignal.timeout(5000);
  const open = lesson => studio.call('archive_request', {action: 'open', options: {lesson}}, signal);
  active = 'c';
  const status = await studio.call('lesson_status', {}, signal);
  assert.match(status[0].text, /"id":"c"/);
  assert.equal(studio.destination, 'a');
  await assert.rejects(studio.call('edit_canvas', {lesson: 'c', command: {}}, signal), /Zielstunde/);
  duringResolve = () => { active = 'd'; };
  await assert.rejects(open('a'), /Stunde gewechselt/);
  duringResolve = () => {};
  await open('a');
  assert.equal(active, 'a');
  assert.equal(studio.destination, 'a');
});

test('prepare checks archive consent and the selected lesson before granting a write destination', async () => {
  const start = {id: 'start', title: 'Ausgangsstunde'};
  const destination = {id: 'destination', title: 'Zielstunde'};
  let entry = destination;
  let active = start.id;
  let navigate = () => {};
  const actions = [];
  const lessons = {
    context: async () => ({ready: true, id: active}),
    async archiveCommand(action, options) {
      if (action === 'resolve') return {lesson: options.lesson === start.id ? start : entry};
      actions.push(action);
      assert.equal(action, 'open');
      assert.equal(options.lesson, destination.id);
      if (options['from-lesson'] !== active) throw Error('Die Lehrkraft hat die Stunde gewechselt.');
      active = destination.id;
      navigate();
      return {opened: true, context: {ready: true, lessonId: destination.id}};
    },
  };
  const makeStudio = (collection, workMode = 'prepare') =>
    withStudioTools({}, bindLesson(lessons, start.id), undefined, undefined, undefined, {
      personal: true, workMode, collection, async checkWorkMode() {},
      liveTurn: {async ask(approval) { assert.fail(approval.text); }},
    });
  const call = (studio, action, options = {lesson: destination.id}) =>
    studio.call('archive_request', {action, options}, AbortSignal.timeout(5000));

  await assert.rejects(call(makeStudio(false), 'select_target'), /freigegebenem Archiv/);
  await assert.rejects(call(makeStudio(true, 'confirm'), 'select_target'), /Selbstständig vorbereiten/);
  await assert.rejects(call(makeStudio(true, 'draft'), 'select_target'), /Nur entwerfen/);
  assert.deepEqual(actions, []);

  const studio = makeStudio(true);
  navigate = () => { entry = {...destination, materialBasis: {archivePath: 'changed'}}; };
  await assert.rejects(call(studio, 'select_target'), /Zielstunde wurde geändert/);
  assert.equal(studio.destination, start.id);
  await assert.rejects(call(studio, 'link', {lesson: destination.id, link: 'https://example.invalid'}), /Zielstunde/);
  navigate = () => {};
  await call(studio, 'select_target');
  assert.equal(studio.destination, destination.id);
  entry = {...entry, title: 'Inzwischen umbenannt'};
  await assert.rejects(call(studio, 'link', {lesson: destination.id, link: 'https://example.invalid'}), /Zielstunde wurde geändert/);
  assert.deepEqual(actions, ['open', 'open']);
});

test('prepare binds a newly created lesson from an empty view without expanding source rights', async t => {
  const basis = {archiveSeriesId: 'series', archivePath: 'synthetic/own/material', scope: 'lesson'};
  const archive = {
    classes: [{id: 'class', label: 'Klasse'}],
    catalog: {subjects: [{id: 'subject', classId: 'class', label: 'Fach'}],
      series: [{id: 'series', subjectId: 'subject', label: 'Reihe'}], lessons: []},
  };
  const existing = {id: 'existing', title: 'Andere Stunde', seriesId: 'series'};
  const created = {id: 'created', title: 'Neue Stunde', seriesId: 'series', materialBasis: basis};
  const link = {id: 'own-link', path: 'links/own-link', name: 'Eigenes Material', kind: 'link'};
  const foreign = {id: 'foreign-link', path: 'links/foreign-link', name: 'Fremder Bestand', kind: 'link'};
  let active;
  let revision = 'r1';
  let objects = [];
  let materialReads = [];
  let contentReads = 0;
  let creationIsNew = false;
  const effects = [];
  const approvals = [];
  const kit = await openTeacherKit(t, () => ({id: 'teacher', lessonId: active?.id}), archive);
  const lessons = {
    kit,
    context: async () => active ? {id: active.id, ready: true} : {ready: false},
    async archiveCommand(action, options) {
      switch (action) {
        case 'resolve':
          return {lesson: options.lesson === created.id ? created : existing};
        case 'create':
          assert.deepEqual(options, {class: 'class', subject: 'subject', series: 'series', title: 'Neue Stunde'});
          return {created: creationIsNew, persisted: true, lesson: created};
        case 'open':
          assert.equal(options.lesson, created.id);
          active = created;
          return {opened: true, context: {ready: true, lessonId: active.id}};
        case 'link':
          assert.equal(options.lesson, created.id);
          materialReads = [link, foreign];
          return {lesson: created, persisted: true, verified: true, result: {material: link}, materials: materialReads};
        case 'materials':
          return {lesson: created, lessonId: created.id, basis: {...basis, label: 'Eigene Stunde'}, materials: materialReads};
        default:
          assert.fail(action);
      }
    },
    inspectCanvas: async () => ({state: {revision, objects, clips: []}, materials: [{kind: 'image', path: 'a.png'}]}),
    async readMaterial() {
      contentReads++;
      return {source: {lessonId: created.id, path: link.path}, text: 'Quelle'};
    },
    async editCanvas(id, command, signal, requestId, session) {
      assert.equal(id, created.id);
      assert.equal(session, 'teacher');
      assert.equal(command.expectedRevision, revision);
      if (command.operations[0].type === 'select') {
        revision = 'room-r4';
        objects = [{id: 'foreign-object', text: 'SYNTHETISCHER FREMDINHALT'}];
        return {ok: true, persisted: false, selectionOnly: true, state: {revision, objects, clips: []}};
      }
      revision = revision === 'r1' ? 'r2' : 'r3';
      objects = [{id: 'owned-shape', x: 30, y: 80}];
      return {persisted: true, commitRevision: revision, state: {revision, objects, clips: []}};
    },
  };
  const makeStudio = () => withStudioTools({}, bindLesson(lessons, undefined), undefined, undefined, undefined, {
    personal: true, workMode: 'prepare', async checkWorkMode() {},
    liveTurn: {async ask(approval) {
      approvals.push(approval.text);
      assert.fail(approval.text);
    }},
    async recordEffect(effect) { effects.push(effect); },
  });
  let studio = makeStudio();
  const call = async (name, args) => JSON.parse((await studio.call(name, args, AbortSignal.timeout(5000)))[0].text);
  const request = (action, options) => call('archive_request', {action, options});
  const create = () => request('create', {series: 'series', title: 'Neue Stunde'});
  for (const date of [null, '2026-02-30', '12.03.2026']) {
    await assert.rejects(request('create', {series: 'series', title: 'Neue Stunde', date}), /Archivoption|Unterrichtsdatum/);
  }
  assert.deepEqual(effects, []);
  assert.equal((await create()).created, false);
  await assert.rejects(request('open', {lesson: created.id}), /neuen Auftrag/);

  creationIsNew = true;
  studio = makeStudio();
  await assert.rejects(request('open', {lesson: existing.id}), /neuen Auftrag/);
  assert.equal((await create()).created, true);
  await assert.rejects(request('link', {lesson: created.id, link: 'https://example.org'}), /Zielstunde/);
  active = existing;
  await assert.rejects(request('open', {lesson: created.id}), /Lehrkraft hat die Stunde gewechselt/);
  active = undefined;
  assert.equal((await request('open', {lesson: created.id})).opened, true);
  assert.equal(studio.destination, created.id);
  await assert.rejects(create(), /eine neue Zielstunde/);
  await assert.rejects(request('open', {lesson: existing.id}), /neuen Auftrag/);
  assert.equal((await request('link', {lesson: created.id, link: 'https://example.org'})).material.path, link.path);
  const denied = async (name, args) => (await studio.call(name, args, AbortSignal.timeout(5000)))[0].text;
  assert.match(await denied('read_material', {lesson: created.id, path: link.path}), /ohne Rückfrage/);
  assert.match(await denied('archive_request', {action: 'materials', options: {lesson: created.id}}), /ohne Rückfrage/);

  const inspect = () => call('inspect_canvas', {lesson: created.id});
  const edit = expectedRevision => call('edit_canvas', {lesson: created.id, command: {
    type: 'apply', expectedRevision, operations: [{type: 'shape', shape: 'rectangle', key: 'shape', x: 30, y: 80, width: 120, height: 75}],
  }});
  const starting = await inspect();
  // Access to our new canvas does not grant access to its material bytes.
  for (const option of [{imagePath: 'a.png'}, {soleImage: true}]) {
    assert.match(await denied('inspect_canvas', {lesson: created.id, ...option}), /ohne Rückfrage/);
  }
  assert.equal(contentReads, 0);
  const [first, stale] = await Promise.allSettled([edit(starting.state.revision), edit(starting.state.revision)]);
  assert.equal(first.status, 'fulfilled');
  assert.equal(stale.status, 'rejected');
  assert.match(stale.reason.message, /Canvas wurde geändert/);
  const second = await edit(first.value.state.revision);
  assert.equal(second.state.revision, 'r3');
  assert.equal((await inspect()).state.revision, 'r3');
  assert.equal(approvals.length, 0);
  assert.ok(effects.some(effect => effect.kind === 'link' && effect.status === 'confirmed'));

  const selection = await call('edit_canvas', {lesson: created.id, command: {
    type: 'apply', expectedRevision: 'r3', operations: [{type: 'select', elementIds: ['owned-shape']}],
  }});
  assert.equal(selection.selectionOnly, true);
  assert.equal(selection.state, undefined);
  assert.match(await denied('inspect_canvas', {lesson: created.id}), /ohne Rückfrage/);
});

test('studio draft blocks navigation and product writes, and checks revocation after a confirmation', async () => {
  const lesson = {id: 'target', title: 'Probe'};
  const writes = [];
  const lessons = bindLesson({
    context: async () => ({ready: true, id: lesson.id}),
    async archiveCommand(action) {
      if (action === 'resolve') return {lesson};
      writes.push(action);
    },
  }, lesson.id);
  const callArchive = (studio, action, options) => studio.call('archive_request',
    {action, options}, AbortSignal.timeout(5000));
  const draft = withStudioTools({}, lessons, undefined, undefined, undefined, {
    personal: true, workMode: 'draft', async checkWorkMode() {},
    async offerMaterial({kind, title}) { return {id: 'draft', kind, title}; },
  });
  for (const action of ['open', 'link', 'create']) {
    await assert.rejects(callArchive(draft, action, {lesson: lesson.id, title: 'Neu'}), /Nur entwerfen/);
  }
  await assert.rejects(draft.call('edit_canvas', {lesson: lesson.id}, AbortSignal.timeout(5000)), /Nur entwerfen/);
  await assert.rejects(draft.call('place_worksheet', {}, AbortSignal.timeout(5000)), /Nur entwerfen/);
  await assert.rejects(draft.call('undo_canvas', {lesson: lesson.id}, AbortSignal.timeout(5000)), /Nur entwerfen/);
  const offered = await draft.call('offer_material', {kind: 'link', title: 'Entwurf', url: 'https://example.org'}, AbortSignal.timeout(5000));
  assert.equal(JSON.parse(offered[0].text).private, true);

  let revoked = false;
  const confirm = withStudioTools({}, lessons, undefined, undefined, undefined, {
    personal: true, workMode: 'confirm',
    async checkWorkMode() { if (revoked) throw Error('Modus widerrufen'); },
    liveTurn: {async ask() { revoked = true; return true; }},
  });
  await assert.rejects(callArchive(confirm, 'link', {lesson: lesson.id, link: 'https://example.org'}), /Modus widerrufen/);
  assert.deepEqual(writes, []);
});

test('studio undo uses the exact host-owned canvas proof and conceals its ID', async t => {
  const lesson = {id: 'target', title: 'Umkehrtest'};
  const undoId = 'synthetic-host-undo';
  const proof = {id: undoId, revision: 'r2', session: 'teacher', lessonId: lesson.id};
  let revision = 'r2';
  let previous = {...proof, session: 'other-teacher'};
  let revoked = false;
  const committed = [];
  const kit = await openTeacherKit(t, () => ({id: 'teacher', lessonId: lesson.id}));
  const lessons = bindLesson({
    kit,
    context: async () => ({id: lesson.id, ready: true}),
    archiveCommand: async () => ({lesson}),
    inspectCanvas: async () => ({state: {revision}}),
    async editCanvas(id, command, signal, requestId, session) {
      committed.push([id, command, session]);
      revision = 'r3';
      return {persisted: true, commitRevision: revision, state: {revision}};
    },
  }, lesson.id);
  const studio = withStudioTools({}, lessons, undefined, undefined, undefined, {
    personal: true, workMode: 'prepare', async checkWorkMode() { if (revoked) throw Error('Modus widerrufen'); },
    lastCanvasUndo: () => previous,
    liveTurn: {async ask() { assert.fail('Routinebestätigung für die Rücknahme'); }},
  });
  const undo = () => studio.call('undo_canvas', {lesson: lesson.id}, AbortSignal.timeout(5000));
  await assert.rejects(undo(), /keine eigene Änderung/);
  previous = {...proof, lessonId: 'other-lesson'};
  await assert.rejects(undo(), /keine eigene Änderung/);
  previous = proof;
  revoked = true;
  await assert.rejects(undo(), /Modus widerrufen/);
  revoked = false;
  await assert.rejects(studio.call('edit_canvas', {lesson: lesson.id,
    command: {type: 'undo', undoId, expectedRevision: revision}}, AbortSignal.timeout(5000)), /Verwende undo_canvas/);
  assert.deepEqual(committed, []);
  const [response] = await undo();
  assert.deepEqual(JSON.parse(response.text), {persisted: true});
  assert.deepEqual(committed, [[lesson.id, {type: 'undo', undoId, expectedRevision: 'r2'}, 'teacher']]);
  await assert.rejects(undo(), /keine eigene Änderung/);
});

for (const workMode of ['draft', 'prepare', 'confirm']) test(workMode + ' applies to fresh, earlier and stored context', async () => {
  const lesson = {id: 'target', title: 'Probe'};
  const upload = {id: 'upload', name: 'Frischer Anhang.pdf'};
  const older = {id: 'older', name: 'Älterer Anhang.pdf'};
  const stored = {id: 'stored', name: 'Gespeicherte Datei.pdf'};
  const imported = [];
  const saved = [];
  const approvals = [];
  const lessons = bindLesson({
    context: async () => ({ready: true, id: lesson.id}),
    archiveCommand: async () => ({lesson}),
    async importContextFile(id, file) {
      imported.push([id, file.id]);
      const material = {path: 'unterricht.pdf', name: file.name};
      return {lesson, persisted: true, verified: true, result: {material}};
    },
  }, lesson.id);
  const studio = withStudioTools({}, lessons, undefined, undefined, undefined, {
    personal: true, accountSession: true, collection: true, workMode, async checkWorkMode() {},
    attached: [upload, older],
    files: {
      async readContext(id, fileId) {
        assert.equal(id, lesson.id);
        assert.equal(fileId, stored.id);
        return stored;
      },
      async saveContext(id, file) {
        saved.push([id, file.id]);
        return file;
      },
    },
    liveTurn: {async ask(approval) { approvals.push(approval.text); return true; }},
  });
  const call = (action, id) => studio.call('lesson_context', {action, id, lesson: lesson.id}, AbortSignal.timeout(5000));
  if (workMode === 'draft') {
    await assert.rejects(call('import', stored.id), /Nur entwerfen/);
    await assert.rejects(call('save', upload.id), /Nur entwerfen/);
    assert.deepEqual([approvals, imported, saved], [[], [], []]);
    return;
  }
  await call('import', upload.id);
  if (workMode === 'confirm') assert.match(approvals.shift(), /Frischer Anhang.*Unterrichtsmaterial/);
  assert.deepEqual(approvals, []);
  await call('import', older.id);
  if (workMode === 'confirm') assert.match(approvals.shift(), /Älterer Anhang.*Unterrichtsmaterial/);
  await call('import', stored.id);
  await call('save', upload.id);
  assert.deepEqual(imported, [[lesson.id, upload.id], [lesson.id, older.id], [lesson.id, stored.id]]);
  assert.deepEqual(saved, [[lesson.id, upload.id]]);
  if (workMode === 'prepare') return assert.deepEqual(approvals, []);
  assert.equal(approvals.length, 2);
  assert.match(approvals[0], /Gespeicherte Datei.*Kontextdateien.*Unterrichtsmaterial/);
  assert.match(approvals[1], /Frischer Anhang.*als Kontext speichern/);
});

test('private folder pair, proof and offer share the draft queue without opening a lesson', async () => {
  const signal = new AbortController().signal;
  const order = [];
  let resume;
  const waiting = new Promise(resolve => { resume = resolve; });
  let ready = false;
  const studio = withStudioTools({
    async call(name) {
      order.push(name);
      if (name === 'stage_worksheet_pair') {
        await waiting;
        ready = true;
      }
      return [];
    },
    hasWorksheetDraft: () => ready,
    worksheetOffer: () => ready ? {files: ['sheet', 'key']} : undefined,
  }, {}, {}, undefined, undefined, {
    personal: true, workMode: 'draft',
    async offerMaterial({files}) {
      assert.deepEqual(files, ['sheet', 'key']);
      order.push('offer');
      return {id: 'pair', kind: 'worksheet', title: 'Wind'};
    },
  });
  const calls = [
    studio.call('stage_worksheet_pair', {worksheetPath: 'local-student', solutionPath: 'local-key'}, signal),
    studio.call('view_proof', {page: 'solution-print', number: 2}, signal),
    studio.call('offer_material', {kind: 'worksheet', title: 'Wind'}, signal),
  ];
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(order, ['stage_worksheet_pair']);
  resume();
  await Promise.all(calls);
  assert.deepEqual(order, ['stage_worksheet_pair', 'view_proof', 'offer']);
  assert.doesNotMatch(JSON.stringify(studio.toolCalls), /local-student|local-key/);
});

test('studio lists and reopens private results and passes the revision origin to the host', async () => {
  const id = randomUUID();
  const signal = AbortSignal.timeout(5000);
  const original = {id, kind: 'worksheet', title: 'Ausgangsfassung'};
  const copy = {...original, worksheetPath: 'revision/blatt', solutionPath: 'revision/loesung'};
  const draft = {files: [{packageFolder: true}, {packageFolder: true}]};
  const searches = [];
  const studio = withStudioTools({worksheetOffer: async () => draft}, {}, undefined, undefined, undefined, {
    async listResults(receivedSignal, options) {
      assert.equal(receivedSignal, signal);
      searches.push(options);
      return [original];
    },
    async reopenResult(receivedId, receivedSignal) {
      assert.equal(receivedId, id);
      assert.equal(receivedSignal, signal);
      return copy;
    },
    async offerMaterial(request, receivedSignal) {
      assert.equal(receivedSignal, signal);
      assert.deepEqual(request, {...draft, kind: 'worksheet', title: 'Neu', revisionOf: id});
      return {id: 'neu', kind: 'worksheet', title: 'Neu'};
    },
  });
  const call = async (name, args) => JSON.parse((await studio.call(name, args, signal))[0].text);
  assert.deepEqual(await call('reopen_material_result', {}), [original]);
  assert.deepEqual(await call('reopen_material_result', {query: 'Fassung', after: id}), [original]);
  assert.deepEqual(searches, [{query: undefined, after: undefined}, {query: 'Fassung', after: id}]);
  await assert.rejects(call('reopen_material_result', {query: 'x'.repeat(101)}), /100 Zeichen/);
  await assert.rejects(call('reopen_material_result', {after: ''}), /letzte Ergebnis-ID/);
  await assert.rejects(call('reopen_material_result', {id, query: 'Neu'}), /genügt die Ergebnis-ID/);
  await assert.rejects(call('reopen_material_result', {id: ''}), /ID eines gelisteten Materialergebnisses/);
  assert.deepEqual(await call('reopen_material_result', {id}), copy);
  assert.deepEqual(await call('offer_material', {kind: 'worksheet', title: 'Neu', revisionOf: id}),
    {id: 'neu', kind: 'worksheet', title: 'Neu', private: true});
});

test('compact material search respects source scope, provenance, paging and revocation', async () => {
  const lesson = {id: 'older', breadcrumb: 'A → Science → Energy → Motion', scheduledFor: '2026-03-01'};
  const materials = Array.from({length: 21}, (_, i) =>
    ({path: 'docs/map-' + i + '.pdf', displayName: 'Map ' + i, kind: 'pdf', privateField: 'hidden'}));
  let reads = 0, allowed = true;
  const seen = [];
  const bound = bindLesson({
    async archiveCommand(action) {
      if (action === 'resolve') return {lesson};
      assert.equal(action, 'materials');
      reads++;
      return {lesson, lessonId: lesson.id, materials, basis: 'private', archiveRoot: '/private'};
    },
  }, 'current');
  function search(collection, options = {}) {
    const adapter = withStudioTools({}, bound, undefined, undefined, undefined, {
      personal: true, collection, workMode: 'draft', checkAccess: () => allowed,
      trackMaterial(id, path) { seen.push([id, path]); },
    });
    return adapter.call('archive_request', {action: 'materials',
      options: {lesson: lesson.id, compact: true, ...options}}, AbortSignal.timeout(5000));
  }
  assert.match((await search(false))[0].text, /ohne Rückfrage/);
  await assert.rejects(search(true, {extra: 'invalid'}), /Archivoption/);
  await assert.rejects(search(true, {offset: -1}), /Materialsuche/);
  assert.equal(reads, 0);
  const first = JSON.parse((await search(true, {query: 'PDF map'}))[0].text);
  assert.equal(first.total, 21);
  assert.equal(first.materials.length, 20);
  assert.equal(first.nextOffset, 20);
  assert.equal(first.source, lesson.breadcrumb);
  assert.equal(first.scheduledFor, lesson.scheduledFor);
  assert.doesNotMatch(JSON.stringify(first), /hidden|private/);
  assert.deepEqual(seen, materials.map(({path}) => [lesson.id, path]));
  const last = JSON.parse((await search(true, {offset: first.nextOffset}))[0].text);
  assert.deepEqual(last.materials, [{path: materials[20].path, title: 'Map 20', kind: 'pdf'}]);
  assert.equal(last.nextOffset, undefined);
  assert.equal(JSON.parse((await search(true, {query: 'map audio'}))[0].text).total, 0);
  allowed = false;
  await assert.rejects(search(true), /widerrufen/);
  assert.equal(reads, 3);
});

test('search_kit compares a worksheet, an interaction and a film still in a single draft call', async t => {
  const {workspace, lessons} = await openStudio(t);
  const {id} = await lessons.context({open:true});
  const tools = withStudioTools({}, bindLesson(lessons, id), undefined, workspace, undefined,
    {personal:true, workMode:'draft', async checkWorkMode() {}});
  const search = args => tools.call('search_kit', args, AbortSignal.timeout(10000));
  const [overview] = await search({overview:true});
  const paths = JSON.parse(overview.text).references.flatMap(r => r.previewPaths ?? []);
  const previewPaths = ['docs/agent-references/physik-fahrzeit', 'docs/agent-video/examples/diagramm.js',
    'docs/agent-references/digital-coach', 'docs/agent-video/animationstechniken/lauf.js'];
  for (const name of previewPaths) assert.ok(paths.includes(name),name);
  const [metadata, ...images] = await search({previewPaths});
  assert.deepEqual(JSON.parse(metadata.text).firstPages, previewPaths);
  assert.equal(images.length, 4);
  for (const image of images) assert.match(image.imageUrl, /^data:image\/png;base64,iVBOR/);
  await assert.rejects(search({overview:true, previewPaths}), /separat/);
});
test('optional canvas image is explicit, version tracked and scoped to the current lesson', async () => {
  const catalog = [{kind:'image',path:'x.png'},{kind:'interactive',path:'html'}];
  let active = 'a', reads = 0, allowed = true, change = () => {};
  const tracked = [];
  const lessons = {
    context: async () => ({ready:true, id:active}),
    archiveCommand: async (_, {lesson}) => ({lesson:{id:lesson}}),
    inspectCanvas: async () => ({state:{revision:'r1'}, materials:catalog}),
    async readMaterial(lessonId, path) {
      reads++;
      change();
      return {source:{lessonId,path}, materialVersion:'v'+reads, imageUrl:'data:image/png;base64,AAAA'};
    },
  };
  const studio = withStudioTools({}, bindLesson(lessons,'a'), undefined, undefined, undefined, {
    personal:true, checkAccess:async()=>allowed, trackMaterial:(...args)=>tracked.push(args),
  });
  const inspect = imagePath => studio.call('inspect_canvas',{lesson:'a',imagePath},AbortSignal.timeout(3000));
  assert.equal((await inspect()).length,1);
  for(const path of ['html','../x.png',''])await assert.rejects(inspect(path), /imagePath/);
  assert.equal(reads,0);
  const items = await inspect('x.png');
  assert.equal(JSON.parse(items[0].text).imageSource.path,'x.png');
  assert.equal(items[1].type,'inputImage');
  assert.deepEqual(tracked,[['a','x.png','v1']]);
  const sole = imagePath => studio.call('inspect_canvas',{lesson:'a',soleImage:true,imagePath},AbortSignal.timeout(3000));
  await assert.rejects(sole('x.png'), /soleImage/);
  assert.equal((await sole())[1].type,'inputImage');
  catalog.push({kind:'image',path:'y.png'});
  assert.equal((await sole()).length,1);
  assert.equal(reads,2);
  change=()=>{allowed=false;};
  await assert.rejects(inspect('x.png'), /widerrufen/);
  allowed=true;
  change=()=>{active='b';};
  await assert.rejects(inspect('x.png'), /Zielstunde/);
});

test('pinned inputs and saved boards keep the active lesson and recheck sources', async t => {
  const {archive, workspace, lessons, page} = await openStudio(t);
  const {previousID: source, targetID: target} = lessons.seed;
  const signal = AbortSignal.timeout(30000);
  await lessons.context({open: true});
  await lessons.archiveCommand('open', {lesson: source}, signal);
  const {state} = await lessons.inspectCanvas(source);
  const path = 'interaktiv/satzmuster';
  const placed = await lessons.editCanvas(source, {type: 'apply', expectedRevision: state.revision, operations: [
    {type: 'text', key: 'note', text: 'Station Kranich', x: 10, y: 30},
    {type: 'material', key: 'card', path, x: 60, y: 120},
  ]}, signal);
  await lessons.editCanvas(source, {type: 'clip', number: 3, elementId: placed.created.card[0],
    expectedRevision: placed.state.revision}, signal);
  const selection = {kind: 'selection', lessonId: source, revision: placed.state.revision, elementIds: placed.created.note};
  await assert.rejects(resolveInputReferences(lessons, [selection], source), /geändert/);
  selection.revision = (await lessons.inspectCanvas(source)).state.revision;
  assert.deepEqual(await resolveInputReferences(lessons, checkedInputReferences([selection]), source), [selection]);
  await lessons.archiveCommand('open', {lesson: target}, signal);
  const live = (await lessons.inspectCanvas(target)).state;
  const bound = bindLesson(lessons, target);
  const seen = [];
  const sources = {authorizeSource(id) { assert.equal(id, source); }, trackMaterial(id, path) { seen.push([id, path]); }};
  const inspect = collection => withStudioTools({}, bound, undefined, workspace, page,
    {personal: true, collection, workMode: 'draft', ...sources}).call('inspect_canvas', {lesson: source}, signal);
  assert.match((await inspect(false))[0].text, /Archivzugriff/);
  assert.deepEqual(seen, []);
  const {lesson} = await lessons.archiveCommand('resolve', {lesson: source}, signal);
  const scene = join(archive, 'faecher', lesson.subjectId, 'reihen', lesson.seriesId, 'stunden', source, 'board/scene.json');
  const bytes = await readFile(scene);
  const [result] = await inspect(true);
  const board = JSON.parse(result.text);
  assert.equal(board.saved, true);
  assert.ok(board.state.objects.some(o => o.text === 'Station Kranich'));
  assert.ok(board.state.objects.some(o => o.materialPath === path));
  assert.equal(board.state.clips[0].number, 3);
  assert.deepEqual(seen, [[source, path]]);
  assert.equal(bound.targetId, target);
  assert.equal((await lessons.inspectCanvas(target)).state.revision, live.revision);
  assert.deepEqual(await readFile(scene), bytes);
  const {materials, basis} = await lessons.archiveCommand('materials', {lesson: source}, signal);
  const {modifiedAt, size} = materials.find(item => item.path === path);
  const [ref] = checkedInputReferences([{kind: 'material', lessonId: source, title: 'Untrusted', path,
    archivePath: basis.archivePath + '/' + path, modifiedAt, size}]);
  const [resolved] = await resolveInputReferences(lessons, [ref], target, sources);
  assert.notEqual(resolved.title, ref.title);
  assert.equal(resolved.path, path);
  await assert.rejects(resolveInputReferences(lessons, [{...ref, size: size + 1}], target, sources), /geändert/);
  await assert.rejects(resolveInputReferences(lessons, [selection], target, sources), /Öffne/);
  const snapshot = JSON.parse(bytes);
  snapshot.elements.push({id: 'deleted', isDeleted: true, text: 'SYNTHETIC_HIDDEN'});
  snapshot.htmlState = 'SYNTHETIC_HIDDEN';
  await writeFile(scene, JSON.stringify(snapshot));
  assert.doesNotMatch((await inspect(true))[0].text, /SYNTHETIC_HIDDEN/);
  await writeFile(scene, '{SYNTHETIC_HIDDEN');
  await assert.rejects(inspect(true), /Gespeicherte Tafel nicht lesbar/);
  await mkdir(join(archive, '_unassigned/stunden', source), {recursive: true});
  await writeFile(scene, bytes);
  await assert.rejects(inspect(true), /Gespeicherte Tafel nicht lesbar/);
  assert.deepEqual(await readFile(scene), bytes);
});
