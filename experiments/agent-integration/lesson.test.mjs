import assert from 'node:assert/strict';
import {cp, link, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, watch, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join, relative, resolve} from 'node:path';
import {test} from 'node:test';
import {prepareAgentKit} from '../../scripts/prepare-agent-kit.mjs';
import {teachingAgentPrefix, teachingAgentProtocol} from '../../prototypes/surface-shell-a-b/teaching-agent-protocol.mjs';
import {createDesktopServer} from '../../prototypes/surface-shell-a-b/desktop-server.mjs';
import {inspectEmbedded, openLabTeacher} from './canvas-browser.mjs';
import {lessonFixture} from './test-support/lesson-fixture.mjs';
import {connectLessons} from './lesson.mjs';
import {attachment, attachmentInput} from './lesson-files.mjs';
import {bindLesson, withStudioTools} from './studio.mjs';
import {copyMaterialSource, exportMaterial, importPackage} from './workspace-material.mjs';

function pdf(...pageTexts) {
  const pageIds = pageTexts.map((_, index) => 4 + 2 * index);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.map(id => id + ' 0 R').join(' ')}] /Count ${pageTexts.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  for (const [index, text] of pageTexts.entries()) {
    const stream = 'BT /F1 14 Tf 40 100 Td (' + text + ') Tj ET\n';
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 160] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[index] + 1} 0 R >>`,
      '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream');
  }
  let output = '%PDF-1.4\n';
  const offsets = [];
  for (const [index, body] of objects.entries()) {
    offsets.push(output.length);
    output += (index + 1) + ' 0 obj\n' + body + '\nendobj\n';
  }
  const xref = output.length;
  const size = offsets.length + 1;
  output += `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (const offset of offsets) output += String(offset).padStart(10, '0') + ' 00000 n \n';
  output += `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output);
}

test('attachments report partial text and later PDF pages can be read and rendered', async () => {
  const bytes = pdf('Anfang der Quelle', ...Array(7).fill('Mitte der Quelle'), 'Neunte Seite als Beleg');
  const file = attachment({name: 'Quelle.pdf', data: bytes.toString('base64')});
  const first = (await attachmentInput(file))[0].text;
  assert.match(first, /"page":1,"pages":9/);
  assert.match(first, /Anfang der Quelle/);
  assert.doesNotMatch(first, /Neunte Seite/);
  const [later, image] = await attachmentInput(file, {page: 9, visual: true});
  assert.match(later.text, /"page":9,"pages":9/);
  assert.match(later.text, /Neunte Seite als Beleg/);
  assert.match(image.imageUrl, /^data:image\/png;base64,iVBORw0KGgo/);
  await assert.rejects(attachmentInput(file, {page: 10}), /von 1 bis 9/);
  const long = attachment({name: 'Quelle.txt', data: Buffer.from('a'.repeat(11_999) + '🌱Fortsetzung').toString('base64')});
  assert.match((await attachmentInput(long))[0].text, /"nextOffset":11999/);
  assert.match((await attachmentInput(long, {offset: 11_999}))[0].text, /🌱Fortsetzung$/);
});

test('archive search returns the matching PDF page and reads HTML from the authorised lesson', async t => {
  const {lessons, workspace, archive, page} = await lessonFixture(t);
  const {previousID: source, targetID: target} = lessons.seed;
  const {basis} = await lessons.archiveCommand('materials', {lesson: source});
  const path = 'Probe.pdf';
  await writeFile(join(archive, basis.archivePath, path), pdf('Anfang', ...Array(7).fill('Mitte'), 'Messwerte auf Seite neun'));
  const signal = AbortSignal.timeout(20000);
  const search = withStudioTools({}, bindLesson(lessons, target), undefined, workspace, page,
    {personal: true, collection: true, workMode: 'draft'});
  const [found] = await search.call('search_materials', {query: 'Seite neun', lesson: source}, signal);
  const hits = JSON.parse(found.text).matches;
  assert.equal(hits.length, 1);
  assert.equal(hits[0].page, 9);
  assert.equal(hits[0].lesson, source);
  assert.equal(hits[0].path, path);
  assert.deepEqual(search.toolCalls[0].args, {});
  const [html] = await search.call('search_materials', {query: 'Beobachtung begründen', lesson: source}, signal);
  const [worksheet] = JSON.parse(html.text).matches;
  assert.equal(worksheet.path, 'interaktiv/satzmuster');
  assert.match(worksheet.excerpt, /eine Beobachtung nennen/);
  const [preview] = await search.call('read_material', {lesson: worksheet.lesson, path: worksheet.path}, signal);
  assert.match(JSON.parse(preview.text).text, /eine Beobachtung nennen/);
});

test('reads, copies, exports and inspects synthetic archive material through protected staging', {timeout: 45_000}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-lesson-material-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  const staging = join(root, 'staging');
  await Promise.all([mkdir(workspace), mkdir(staging)]);
  const webRoot = join(root, 'dist');
  await Promise.all([
    symlink(resolve(process.env.TAFELRAUM_UNDO_TEST_WEB_ROOT ?? 'prototypes/surface-shell-a-b/dist'), webRoot),
    prepareAgentKit(resolve('.'), join(root, 'agent-kit')),
  ]);
  const server = await createDesktopServer({archiveRoot: archive, webRoot});
  t.after(() => { server.close(); server.closeAllConnections(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const connected = await connectLessons({origin, archive, workspace, navigation: true, synthetic: true});
  const receipts = [];
  const lessons = connected.withWorkspace(staging, {async recordEffect(effect) { receipts.push(effect); }});
  const lab = await openLabTeacher(origin, lessons);
  t.after(() => lab.close());
  const {previousID: source, targetID: target} = connected.seed;
  const initial = await lessons.archiveCommand('materials', {lesson: source});
  const marker = 'Synthetische Messwerte 37';
  const bytes = pdf(marker, ...Array(7).fill('Zwischenseite'), 'Messwerte auf Seite neun');
  const injected = pdf('Fremde Testdatei');
  const path = 'Probe.pdf';
  const onDisk = join(archive, initial.basis.archivePath, path);
  const outside = join(root, 'outside.pdf');
  await Promise.all([writeFile(onDisk, bytes), writeFile(outside, injected)]);
  const signal = AbortSignal.timeout(35_000);
  const visible = await lessons.readMaterial(source, path, signal, 1);
  assert.match(visible.text, new RegExp(marker));
  assert.equal(visible.page, 1);
  assert.equal(visible.pages, 9);
  const ninth = await lessons.readMaterial(source, path, signal, 9, {visual: false});
  assert.match(ninth.text, /Messwerte auf Seite neun/);
  assert.doesNotMatch(ninth.text, new RegExp(marker));
  assert.equal(ninth.imageUrl, undefined);
  assert.equal(ninth.materialVersion, visible.materialVersion);
  assert.match(visible.imageUrl, /^data:image\/png;base64,iVBORw0KGgo/);
  const exported = await exportMaterial({lessons, lesson: source, path, workspace, signal});
  assert.deepEqual(await readFile(join(workspace, exported.file)), bytes);
  await rm(onDisk);
  await link(outside, onDisk);
  if (process.platform === 'darwin') {
    const listing = await lessons.archiveCommand('materials', {lesson: source});
    assert.ok(listing.materials.every(entry => entry.path !== path));
    await assert.rejects(lessons.readMaterial(source, path, signal), /Materialpfad/);
  } else {
    await assert.rejects(lessons.readMaterial(source, path, signal), /Hardlinks/);
  }
  await rm(onDisk);
  await symlink(outside, onDisk);
  await assert.rejects(lessons.readMaterial(source, path, signal));
  await rm(onDisk);
  await writeFile(onDisk, bytes);

  await lessons.archiveCommand('open', {lesson: target});
  const observations = [];
  const approvals = [];
  const adapter = withStudioTools({}, bindLesson(lessons, target), undefined, workspace, lab.page, {
    personal: true, collection: true,
    trackMaterial(id, path) { observations.push([id, path]); },
    liveTurn: {async ask(request) {
      approvals.push(request.text);
      if (approvals.length === 1) await writeFile(onDisk, injected);
      return true;
    }},
  });
  const requestCopy = async selectedPath => JSON.parse((await adapter.call('copy_material', {
    from: source, target, path: selectedPath,
  }, signal))[0].text);
  assert.ok((await requestCopy(path)).verified);
  assert.equal(approvals.length, 1);
  assert.match(approvals[0], /Probe\.pdf.*vorliegenden Stand/);
  assert.deepEqual(observations.slice(0, 2), [[source, path], [target, path]]);
  assert.match((await lessons.readMaterial(source, path, signal)).text, /Fremde Testdatei/);
  assert.match((await lessons.readMaterial(target, path, signal)).text, new RegExp(marker));
  const removable = 'Entfernbare Probe.pdf';
  const removableFile = join(archive, initial.basis.archivePath, removable);
  await writeFile(removableFile, bytes);
  const deleting = withStudioTools({}, bindLesson(lessons, target), undefined, workspace, lab.page, {
    personal: true, collection: true,
    liveTurn: {async ask(request) {
      if (request.text.includes('vorliegenden Stand')) await rm(removableFile);
      return true;
    }},
  });
  await assert.rejects(deleting.call('copy_material', {from: source, target, path: removable}, signal), /Materialpfad/);
  assert.ok((await lessons.archiveCommand('materials', {lesson: target})).materials.every(item => item.path !== removable));
  const card = initial.materials.find(material => material.kind === 'interactive');
  const exportedCard = await exportMaterial({lessons, lesson: source, path: card.path, workspace, signal});
  const copied = await importPackage({lessons, lesson: target, directory: exportedCard.directory, workspace, signal});
  assert.equal(receipts.at(-2).status, 'pending');
  assert.equal(receipts.at(-2).path, 'interaktiv/' + card.id);
  assert.equal(receipts.at(-1).path, receipts.at(-2).path);
  const material = copied.materials.find(item => item.id === card.id);
  const placed = await lessons.inspectCanvas(target);
  const phase = await lessons.beginWork(signal, 'canvas', target);
  await assert.rejects(lessons.place({authored: [], phase, expectedRevision: placed.state.revision - 1, signal}),
    /bestätigte Canvasstand/);
  await assert.rejects(lessons.editCanvas(target, {type: 'apply', expectedRevision: placed.state.revision, operations: []},
    signal, undefined, 'stale-session'), /Lehreransicht/);
  await lessons.editCanvas(target, {type: 'apply', expectedRevision: placed.state.revision, operations: [
    {type: 'material', key: 'card', path: material.path, x: 50, y: 120},
  ]}, signal);
  const request = {lessons: {...lessons, targetId: target}, page: lab.page, path: material.path, workspace, signal,
    actions: [{type: 'read'}, {type: 'screenshot'}]};
  const rendered = await inspectEmbedded(request);
  assert.match(rendered.results[0].text, /Beobachtung/);
  assert.ok((await readFile(join(workspace, rendered.results[1].path))).length > 100);

  const current = await lessons.inspectCanvas(target);
  const external = [];
  for (const id of ['extern-wege', 'extern-wege-loesung']) {
    const directory = join(workspace, id);
    await cp(new URL('./fixtures/' + id, import.meta.url), directory, {recursive: true});
    external.push(directory);
  }
  receipts.length = 0;
  await assert.rejects(lessons.beginWork(signal, 'canvas', target, 'stale-session'), /Lehreransicht/);
  await assert.rejects(lessons.place({external, expectedLesson: target, expectedSession: 'stale-session', signal}), /Lehreransicht/);
  assert.deepEqual(receipts, []);
  const approved = await lessons.beginWork(signal, 'canvas', target);
  const worksheet = await lessons.place({external, phase: approved, expectedRevision: current.state.revision, signal});
  assert.equal(worksheet.installed.length, 2);
  assert.equal(worksheet.created.worksheet.length, 1);
  assert.deepEqual(receipts.map(({kind, status}) => [kind, status]), [
    ['worksheet', 'pending'], ['worksheet', 'confirmed'],
    ['solution', 'pending'], ['solution', 'confirmed'],
    ['placement', 'pending'], ['placement', 'confirmed'],
  ]);
  assert.equal(new Set(receipts.map(({id}) => id)).size, 3);
  assert.ok(receipts.every(effect => effect.lessonId === target));
  assert.equal(receipts[1].path, worksheet.installed[0].path);
  assert.equal(receipts[3].path, worksheet.installed[1].path);
  assert.equal(receipts[5].revision, worksheet.revision);
  const placementUndo = receipts[5].undo;
  assert.equal(placementUndo?.revision, worksheet.revision);
  assert.equal(worksheet.commitRevision, worksheet.revision);
  assert.ok(placementUndo?.id && placementUndo.session);

  // The host can keep the verified first package even if the turn is
  // interrupted before the solution and Canvas commands are dispatched.
  const interrupted = new AbortController();
  const partialReceipts = [];
  const partial = connected.withWorkspace(staging, {async recordEffect(effect) {
    partialReceipts.push(effect);
    if (effect.kind === 'worksheet' && effect.status === 'confirmed') interrupted.abort();
  }});
  const newPair = [];
  for (const [index, original] of external.entries()) {
    const id = index === 0 ? 'extern-teilwirkung' : 'extern-teilwirkung-loesung';
    const directory = join(workspace, id);
    await cp(original, directory, {recursive: true});
    const manifestPath = join(directory, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestPath));
    await writeFile(manifestPath, JSON.stringify({...manifest, id}));
    newPair.push(directory);
  }
  const interruptedPhase = await partial.beginWork(interrupted.signal, 'canvas', target);
  await assert.rejects(partial.place({external: newPair, phase: interruptedPhase, signal: interrupted.signal}), /Bereits archiviert/);
  assert.deepEqual(partialReceipts.map(({kind, status}) => [kind, status]), [
    ['worksheet', 'pending'], ['worksheet', 'confirmed'],
  ]);
  const {materials: partialMaterials} = await lessons.archiveCommand('materials', {lesson: target});
  assert.ok(partialMaterials.some(item => item.path === 'interaktiv/extern-teilwirkung'));
  assert.ok(!partialMaterials.some(item => item.path === 'interaktiv/extern-teilwirkung-loesung'));
  assert.equal((await lessons.inspectCanvas(target)).state.revision, worksheet.revision);

  const undoCommand = {type: 'undo', undoId: placementUndo.id, expectedRevision: placementUndo.revision};
  await assert.rejects(lessons.editCanvas(target, undoCommand, signal), /Lehreransicht/);
  const undone = await lessons.editCanvas(target, undoCommand, signal, undefined, placementUndo.session);
  assert.equal(undone.persisted, true);
  assert.ok(undone.state.objects.every(object => object.id !== worksheet.created.worksheet[0]));
  assert.ok(undone.state.objects.some(object => object.materialPath?.endsWith('/' + material.path)));
  assert.equal(receipts.at(-1).kind, 'canvasUndo');
  assert.equal(receipts.at(-1).status, 'confirmed');
  assert.equal(receipts.at(-1).undo, undefined);
  assert.equal(undone.undo, undefined);
  await assert.rejects(lessons.editCanvas(target, undoCommand, signal, undefined, placementUndo.session), /bereits ausgelöst/);
  const afterUndo = await lessons.archiveCommand('materials', {lesson: target});
  assert.ok(worksheet.installed.every(installed => afterUndo.materials.some(material => material.path === installed.path)));

  const followup = connected.withWorkspace(staging);
  const retryPhase = await followup.beginWork(signal, 'canvas', target);
  const finishUnconfirmed = {...retryPhase, async work(action) {
    const result = await retryPhase.work(action);
    return action === 'finish' ? {...result, persisted: false} : result;
  }};
  const replaced = await followup.place({external, phase: finishUnconfirmed, expectedRevision: undone.state.revision, signal});
  assert.equal(replaced.persisted, true);
  assert.match(replaced.statusNote, /Abschlussanzeige nicht bestätigt/);
  assert.equal(replaced.commitRevision, (await followup.inspectCanvas(target)).state.revision);
  assert.notEqual(replaced.created.worksheet[0], worksheet.created.worksheet[0]);

  // Resume the interrupted pair as a checked update to the existing worksheet.
  const replaceElementId = replaced.created.worksheet[0];
  const before = (await followup.inspectCanvas(target)).state;
  const original = before.objects.find(item => item.id === replaceElementId);
  const versions = await Promise.all(newPair.map(path => copyMaterialSource({sourceRoot: workspace,
    sourcePath: relative(workspace, path), destinationRoot: '', packageFolder: true, signal})));
  const update = {authored: newPair, versions, replaceElementId, expectedRevision: before.revision, signal};
  receipts.length = 0;
  await assert.rejects(lessons.place({...update, sourceMaterialPath: 'wrong-source'}), /anderen Arbeitsblattquelle/);
  assert.deepEqual(receipts, []);
  const updated = await lessons.place({...update, sourceMaterialPath: original.materialPath});
  assert.equal(updated.replaced.worksheet, original.id);
  assert.equal(receipts.at(-1).undo.revision, updated.commitRevision);
  const after = (await lessons.inspectCanvas(target)).state;
  assert.equal(after.objects.length, before.objects.length);
  const same = after.objects.find(item => item.id === original.id);
  assert.ok(same.materialPath.endsWith('/' + updated.installed[0].path));
  for (const key of ['x', 'y', 'width', 'height', 'angle']) assert.equal(same[key], original[key]);
  const history = await lessons.archiveCommand('materials', {lesson: target});
  assert.ok([...worksheet.installed, ...updated.installed].every(file => history.materials.some(item => item.path === file.path)));

  const stored = await lessons.locateMaterial(target, material.path, signal);
  const originalFolder = join(archive, stored.sourcePath);
  const movedFolder = join(root, 'moved-package');
  await rename(originalFolder, movedFolder);
  await symlink(movedFolder, originalFolder);
  // Keep the accepted catalogue coordinates to exercise the descriptor
  // boundary even when a listing taken before the replacement is still held.
  const stale = {...request.lessons, locateMaterial: async () => stored};
  await assert.rejects(inspectEmbedded({...request, lessons: stale}), /Symbolische Links/);
});

test('aborting a running order tool reaches the scoped CLI and removes its staging', {timeout: 10_000}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-order-abort-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  const staging = join(root, 'staging');
  const scripts = join(root, 'scripts');
  await Promise.all([mkdir(archive), mkdir(workspace), mkdir(staging), mkdir(scripts)]);
  await writeFile(join(scripts, 'tafelraum-unterricht.mjs'), `
    import {readFileSync, writeFileSync} from 'node:fs';
    const action = process.argv[2];
    const marker = ${JSON.stringify(join(root, 'phase'))};
    if (action === 'status') console.log(JSON.stringify({archiveRoot: ${JSON.stringify(archive)}}));
    else if (action === 'order') {
      const file = process.argv[process.argv.indexOf('--file') + 1];
      process.on('SIGTERM', () => { writeFileSync(marker, 'aborted'); process.exit(0); });
      writeFileSync(marker, readFileSync(file, 'utf8'));
      setTimeout(() => { writeFileSync(marker, 'committed'); }, 5000);
    }
  `);
  // Read commands run inside the host against the lesson HTTP endpoints.
  // Keep the delayed write in the separate CLI so abort still exercises SIGTERM.
  const lesson = {id: 'target', title: 'Test', classId: 'class', subjectId: 'subject', seriesId: 'series'};
  const sessions = teachingAgentPrefix + '/sessions';
  const jobs = sessions + '/teacher/jobs';
  const server = createServer((request, response) => {
    const reply = data => response.end(JSON.stringify(data));
    if (request.url === '/api/agent-kit') return reply({root, nodeBinary: process.execPath});
    if (request.url === '/api/archive/status') return reply({available: true, archiveRoot: archive});
    if (request.url === '/api/archive') return reply({classes: [{id: 'class', label: 'Klasse'}],
      catalog: {subjects: [{id: 'subject', classId: 'class', label: 'Fach'}],
        series: [{id: 'series', subjectId: 'subject', label: 'Reihe'}], lessons: [lesson]}});
    if (request.url === '/api/archive/lessons/target/materials') return reply({
      lessonId: 'target', basis: {scope: 'lesson'}, materials: [{path: 'A.pdf'}]});
    if (request.url === sessions) return reply({sessions: [{id: 'teacher', protocol: teachingAgentProtocol}]});
    if (request.url === jobs && request.method === 'POST') return reply({});
    if (request.url.startsWith(jobs + '/')) return reply({status: 'completed',
      result: {ok: true, context: {lessonId: 'target', ready: true}}});
    response.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {server.close(); server.closeAllConnections();});
  const origin = 'http://127.0.0.1:' + server.address().port;
  const connected = await connectLessons({origin, archive, workspace});
  assert.equal(connected.seed, undefined);
  assert.equal(connected.previousMaterial, undefined);
  const bound = bindLesson(connected.withWorkspace(staging), 'target');
  const adapter = withStudioTools({}, bound);
  const controller = new AbortController();
  const marker = join(root, 'phase');
  const changes = watch(root, {signal: AbortSignal.timeout(8000)});
  const order = {previousPaths: ['A.pdf'], paths: ['A.pdf']};
  const pending = adapter.call('archive_request', {action: 'order',
    options: {lesson: 'target', order}}, controller.signal);
  const rejected = assert.rejects(pending, {name: 'AbortError'});
  for await (const event of changes) {
    if (event.filename !== 'phase') continue;
    const value = await readFile(marker, 'utf8');
    if (value === JSON.stringify(order)) controller.abort();
    if (value === 'aborted') break;
  }
  await rejected;
  assert.equal(await readFile(marker, 'utf8'), 'aborted');
  assert.deepEqual(await readdir(staging), []);
});

test('chat requests pin one teacher and its canvas across workspace tools and reconnects', async t => {
  const archive = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-bound-teacher-')));
  t.after(() => rm(archive, {recursive: true, force: true}));
  const views = ['first', 'second'].map(id => ({
    id, protocol: 'tafelraum-teaching-agent-v1', canvasSessionId: id + '-board',
  }));
  let connected = [];
  const lesson = {id: 'target', title: 'Test', classId: 'group', subjectId: 'subject', seriesId: 'series'};
  const server = createServer((req, res) => {
    const reply = value => res.end(JSON.stringify(value));
    if (req.url === '/api/agent-kit') return reply({nodeBinary: process.execPath, root: resolve('.')});
    if (req.url === '/api/archive/status') return reply({available: true, archiveRoot: archive});
    if (req.url === '/api/archive') return reply({classes: [{id: 'group'}], catalog: {
      subjects: [{id: 'subject', classId: 'group'}], series: [{id: 'series', subjectId: 'subject'}], lessons: [lesson],
    }});
    if (req.url === '/api/teaching-agent/sessions') return reply({sessions: connected});
    if (req.url === '/api/canvas-agent/sessions') return reply({sessions: views.map(view =>
      ({id: view.id + '-board', lessonId: 'target'}))});
    const route = req.url.match(/^\/api\/(teaching|canvas)-agent\/sessions\/([^/]+)\/jobs/);
    if (!route) { res.statusCode = 404; return reply({}); }
    if (req.method === 'POST') return reply({});
    const view = connected.find(item => item.id === route[2]);
    return reply({status: 'completed', result: {ok: true, session: route[2],
      context: {ready: true, lessonId: lesson.id, canvasSessionId: view?.canvasSessionId}}});
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const commands = await connectLessons({origin: 'http://127.0.0.1:' + server.address().port, archive});
  await assert.rejects(commands.forTeacher(), /Keine Lehreransicht/);
  connected = [views[0]];
  const first = await commands.forTeacher();
  connected = views;
  await assert.rejects(commands.forTeacher(), /Mehrere Lehreransichten/);
  const second = (await commands.forTeacher('second')).withWorkspace(archive);
  assert.equal((await second.context()).canvasSessionId, undefined);
  const results = await Promise.all([first.inspectCanvas('target'), second.inspectCanvas('target')]);
  assert.deepEqual(results.map(result => result.session), ['first-board', 'second-board']);
  views[1].canvasSessionId = undefined;
  await assert.rejects(second.inspectCanvas('target'), /Verbindung zur Tafel/);
  connected = [views[0]];
  await assert.rejects(commands.forTeacher('second'), /nicht mehr verbunden/);
  await assert.rejects(second.context());
  await assert.rejects(second.archiveCommand('link', {lesson: 'target', link: 'https://example.test/'}), /nicht mehr verbunden/);
});
