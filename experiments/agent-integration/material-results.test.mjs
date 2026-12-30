import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {cp, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {testPhases} from './test-support/phases.mjs';
import test from 'node:test';
import {chromium, webkit} from '../../prototypes/surface-shell-a-b/node_modules/playwright/index.mjs';
import {closeServer, fixtureCleanup, lessonFixture} from './test-support/lesson-fixture.mjs';
import {createConversations} from './lesson-chats.mjs';
import {attachment, openLessonFiles} from './lesson-files.mjs';
import {copyMaterialSource, materialVersion} from './workspace-material.mjs';
import {createMaterialResults, projectMaterialResult} from './material-results.mjs';
import {mediaRuntime} from './host-layout.mjs';
import {workingCopy} from './working-copy.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOQD6sFAAGKAPP3WdHFAAAAAElFTkSuQmCC', 'base64');
const wav = Buffer.from('524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000', 'hex');
const pdf = new URL('../../scripts/fixtures/agent-media/two-pages.pdf', import.meta.url);
const video = new URL('../../scripts/fixtures/agent-media/blue.mp4', import.meta.url);

const page = body => '<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Messung</title>'
  + '<link rel="stylesheet" href="style.css"></head><body><main data-tafelraum-page><h1>Messung</h1>'
  + body + '</main></body></html>';

function versionOf(root, path, packageFolder) {
  return copyMaterialSource({sourceRoot: root, sourcePath: path, destinationRoot: '', packageFolder});
}

async function worksheetPair(workspace, label, pageCounts) {
  return Promise.all(['blatt', 'loesung'].map(async (role, index) => {
    const path = label + '-' + role;
    await mkdir(join(workspace, path));
    const manifest = {format: 'tafelraum-interactive-html', schemaVersion: 1, id: path, title: path,
      entry: 'index.html', defaultViewport: {width: 794, height: 1123},
      print: {entry: 'index.html', page: 'A4', orientation: 'portrait', mode: 'template', layout: 'shared-pages'}};
    const sections = Array.from({length: pageCounts[index]}, (_, number) => `<main data-tafelraum-page>
      <h1>${role} ${number + 1}</h1><img src="asset.png" width="1" height="1" alt="Symbol">
      ${index === 0 && number === 0 ? '<label for="reason">Begründung</label><textarea id="reason" name="reason"></textarea>' : '<p>Antwort zum synthetischen Material.</p>'}
      </main>`).join('');
    await Promise.all([
      writeFile(join(workspace, path, 'manifest.json'), JSON.stringify(manifest)),
      writeFile(join(workspace, path, 'index.html'), '<!doctype html><html lang="de"><head><meta charset="utf-8"><title>'
        + path + '</title><link rel="stylesheet" href="style.css"></head><body>' + sections + '</body></html>'),
      writeFile(join(workspace, path, 'style.css'), '@page{size:A4 portrait;margin:14mm}body{margin:0;color:#111;background:#fff}main{box-sizing:border-box;padding:14mm;min-height:290mm}textarea{display:block;width:90%;height:28mm}@media print{main{padding:0;min-height:0}main+main{break-before:page}}'),
      writeFile(join(workspace, path, 'asset.png'), png),
    ]);
    return {root: workspace, path, version: await versionOf(workspace, path, true), packageFolder: true};
  }));
}

test('chat uploads preserve original file bytes by conversation, excluding plain text', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-uploads-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  await Promise.all([mkdir(archive), mkdir(workspace)]);
  await openLessonFiles(archive, workspace);
  const store = await createMaterialResults({archive, checkArchive: async () => {}});
  const conversation = randomUUID();
  const signal = new AbortController().signal;
  for (const [name, type, bytes, kind] of [
    ['„Vorlage“.png','image/png',png,'image'], ['Bogen.pdf','application/pdf',await readFile(pdf),'file'],
    ['Ton.wav','audio/wav',wav,'audio'], ['Film.mp4','video/mp4',await readFile(video),'video'],
  ]) {
    const item = await store.preserveUpload(conversation, {name, type, data: bytes.toString('base64')}, signal);
    assert.equal(item.kind, kind);
    const path = join(archive, '_private', 'lesson-agent', 'material-results', conversation, item.id, item.files[0].name);
    assert.deepEqual(await readFile(path), bytes);
    await assert.rejects(store.checkWorkingCopy(randomUUID(), item, signal));
    await writeFile(path, 'changed');
    await assert.rejects(store.checkWorkingCopy(conversation, item, signal));
  }
  assert.equal(await store.preserveUpload(conversation, {name:'Notiz.txt', type:'text/plain'}, signal), undefined);
  const text = attachment({name: 'Blatt.html', data: Buffer.from('<p>10:15 Uhr</p>').toString('base64')});
  const source = await store.preserveTextSource(conversation, text, signal);
  assert.deepEqual(await store.readTextSource(conversation, source, signal), text);
  await assert.rejects(store.readTextSource(randomUUID(), source, signal));
  const path = join(archive, '_private', 'lesson-agent', 'material-results', conversation, source.snapshotId, 'source.txt');
  await writeFile(path, '<p>10:40 Uhr</p>');
  await assert.rejects(store.readTextSource(conversation, source, signal), /Ungültige gespeicherte/);
  await store.purge(conversation);
  await assert.rejects(readFile(join(archive, '_private', 'lesson-agent', 'material-results', conversation)), {code:'ENOENT'});
});

test('link drag geometry follows the archive title without disclosing the URL', () => {
  const item = {id: 'link', title: 'Kurz', kind: 'link', url: 'https://www.example.org/page?private=value'};
  const web = projectMaterialResult(item, true);
  assert.equal(web.linkLabelLength, 'example.org · page'.length);
  assert.equal(web.url, undefined);
  assert.equal(projectMaterialResult(item, false).linkLabelLength, undefined);
  const video = projectMaterialResult({...item, url: 'https://youtu.be/abcdefghijk'}, true);
  assert.equal(video.provider, 'youtube');
  assert.equal(video.url, undefined);
});

test('interactive offers detect a nested MP4 soundtrack and preserve silent and older offers', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-result-video-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  const folder = join(workspace, 'intro');
  const assets = join(folder, 'assets');
  await Promise.all([mkdir(archive), mkdir(assets, {recursive: true})]);
  await openLessonFiles(archive, workspace);
  const results = await createMaterialResults({archive, checkArchive: async () => {},
    getKit: () => ({root: resolve('.'), nodeBinary: process.execPath})});
  const conversationId = randomUUID();
  const offer = signal => results.offer(conversationId, {kind: 'interactive', title: 'Intro',
    files: [{root: workspace, path: 'intro', packageFolder: true}]}, signal);
  const signal = new AbortController().signal;
  await writeFile(join(folder, 'manifest.json'), JSON.stringify({format: 'tafelraum-interactive-html',
    schemaVersion: 1, title: 'Intro', id: 'intro', entry: 'index.html', displayDensity:'v1'}));
  await writeFile(join(folder, 'index.html'), '<!doctype html><title>Intro</title><div data-tafelraum-surface><video controls src="assets/a.mp4"></video></div>');
  await cp(video, join(assets, 'a.mp4'));
  const silent = await offer(signal);
  assert.ok(projectMaterialResult(silent, true).defaultViewport.width > 0);
  assert.equal(projectMaterialResult(silent, false).defaultViewport, undefined);
  assert.equal(projectMaterialResult(silent, true).hasAudio, undefined);
  await assert.rejects(offer(AbortSignal.abort()), {name: 'AbortError'});
  if (!mediaRuntime) return;
  const film = await results.offer(conversationId, {kind: 'file', title: 'Film',
    files: [{root: workspace, path: 'intro/assets/a.mp4', packageFolder: false}]}, signal);
  const poster = await results.preview(conversationId, film, signal);
  assert.equal(poster.type, 'image/png');
  const bytes = Buffer.from(poster.data, 'base64');
  assert.equal(bytes.toString('ascii', 1, 4), 'PNG');
  assert.equal(Math.max(bytes.readUInt32BE(16), bytes.readUInt32BE(20)), 608);
  await writeFile(join(workspace, 'track.wav'), wav);
  execFileSync(join(mediaRuntime, 'ffmpeg'), ['-v', 'error', '-i', 'intro/assets/a.mp4', '-i', 'track.wav',
    '-c:v', 'copy', '-c:a', 'aac', 'intro/assets/b.mp4'], {cwd: workspace});
  await writeFile(join(folder, 'index.html'), '<!doctype html><title>Intro</title><div data-tafelraum-surface><video controls src="assets/b.mp4"></video></div>');
  const narrated = await offer(signal);
  assert.equal(projectMaterialResult(narrated, true).hasAudio, true);
  assert.equal(projectMaterialResult(narrated, false).hasAudio, undefined);
  assert.equal(projectMaterialResult(silent, true).hasAudio, undefined);
});

test('a substituted or missing worksheet thumbnail preserves both frozen HTML roles', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-result-worksheet-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  await Promise.all([mkdir(archive), mkdir(workspace)]);
  await openLessonFiles(archive, workspace);
  const openResults = () => createMaterialResults({archive, checkArchive: async () => {}});
  const results = await openResults();
  const files = await worksheetPair(workspace, 'privat', [2, 1]);
  const path = 'vorschau.png';
  await writeFile(join(workspace, path), png);
  const request = {kind: 'worksheet', title: 'Synthetisches Blatt und Lösung', files,
    preview: {root: workspace, path, version: await versionOf(workspace, path, false)}};
  const signal = new AbortController().signal;
  const conversationId = randomUUID();
  const offer = () => results.offer(conversationId, request, signal);
  const original = await offer();
  assert.equal(projectMaterialResult(original, true).orientation, 'portrait');
  assert.equal(projectMaterialResult(original, false).orientation, undefined);
  await writeFile(join(workspace, path), Buffer.concat([png, Buffer.of(0)]));
  const swapped = await offer();
  assert.equal(projectMaterialResult(swapped, true).preview, undefined);
  await rm(join(workspace, path));
  assert.equal((await offer()).preview, undefined);
  const legacy = await results.offer(conversationId, {...request, preview: undefined}, signal);
  await writeFile(join(workspace, files[1].path, 'asset.png'), Buffer.concat([png, Buffer.of(0)]));
  await assert.rejects(offer, /geprüfte Materialstand wurde geändert/);
  await rm(workspace, {recursive: true});

  const reopened = await openResults();
  assert.deepEqual(Buffer.from((await reopened.preview(conversationId, original, signal)).data, 'base64'), png);
  await assert.rejects(reopened.preview(conversationId, swapped, signal), /keine Vorschau/);
  const origin = 'http://127.0.0.1:12345';
  for (const artifact of [original, swapped, legacy]) {
    const sheet = await reopened.open(conversationId, artifact, origin);
    const solution = await reopened.open(conversationId, artifact, origin, 'solution');
    assert.match(sheet.asset(sheet.path).bytes.toString(), /blatt 2/);
    assert.match(solution.asset(solution.path).bytes.toString(), /loesung 1/);
    assert.doesNotMatch(solution.asset(solution.path).bytes.toString(), /loesung 2/);
    assert.deepEqual(solution.asset(solution.path.replace('index.html', 'asset.png')).bytes, png);
  }
  await writeFile(join(archive, '_private', 'lesson-agent', 'material-results', conversationId, original.id, path), 'vertauscht');
  await assert.rejects(reopened.preview(conversationId, original, signal), /Ergebnis wurde verändert/);
  assert.ok(await reopened.open(conversationId, original, origin));
});

test('working copies are independent and clean up a partial pair on failure', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-result-copy-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const staging = join(root, 'staging');
  const workspace = join(root, 'scratch');
  await Promise.all([mkdir(staging), mkdir(workspace)]);
  const sources = await worksheetPair(staging, 'ausgang', [2, 1]);
  const files = sources.map(({path: name, packageFolder, version}) => ({name, packageFolder, version}));
  const artifact = {id: randomUUID(), kind: 'worksheet', title: 'Ausgangsfassung', files};
  const copy = signal => workingCopy({staging, artifact, workspace, signal});
  const aborted = AbortSignal.abort(new Error('Synthetischer Abbruch'));
  await assert.rejects(copy(aborted), /Synthetischer Abbruch/);
  assert.deepEqual(await readdir(workspace), []);
  await writeFile(join(staging, files[1].name, 'asset.png'), 'Verändert');
  await assert.rejects(copy(), /Materialstand wurde während der Kopie geändert/);
  assert.deepEqual(await readdir(workspace), []);
  await writeFile(join(staging, files[1].name, 'asset.png'), png);

  const first = await copy();
  const second = await copy();
  assert.notEqual(first.worksheetPath, second.worksheetPath);
  assert.notEqual(first.solutionPath, second.solutionPath);
  assert.deepEqual(await readFile(join(workspace, first.worksheetPath, 'asset.png')), png);
  await writeFile(join(workspace, first.worksheetPath, 'asset.png'), 'Bearbeitet');
  assert.deepEqual(await readFile(join(workspace, second.worksheetPath, 'asset.png')), png);
  assert.deepEqual(await readFile(join(staging, files[0].name, 'asset.png')), png);

  const name = 'Messung.pdf';
  await cp(pdf, join(staging, name));
  const file = {name, packageFolder: false, version: await versionOf(staging, name, false)};
  const document = {id: randomUUID(), kind: 'file', title: 'Messwerte', files: [file]};
  const reopened = await workingCopy({staging, artifact: document, workspace});
  assert.deepEqual(await readFile(join(workspace, reopened.path)), await readFile(pdf));
  assert.deepEqual(Object.keys(reopened).sort(), ['id', 'kind', 'path', 'title']);
});

async function serveChat(cleanup, getHost, handler) {
  const server = createServer(handler ?? ((req, res) =>
    getHost().handle(req, res, new URL(req.url, origin)))).listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanup(() => closeServer(server));
  cleanup(() => getHost()?.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  return origin;
}

// Drop the acknowledgement after the actual session-bound write, preserving
// every target check. The next request receives its own command object.
function loseAcknowledgements(lessons, method, onWrite) {
  const bind = lessons.forTeacher;
  lessons.forTeacher = async id => {
    const commands = await bind(id);
    const write = commands[method];
    commands[method] = async (...args) => {
      onWrite();
      await write(...args);
      throw Error('Bestätigung verloren');
    };
    return commands;
  };
  return () => { lessons.forTeacher = bind; };
}

async function success(response) {
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  return body;
}

// Keep one real conversation and archive across all phases.
test('private results survive generation and host replacement and adopt via the regular archive', async t => {
  const phase = testPhases(t);
  const session = await phase('generate eight private offers without archive writes', 45_000,
    () => generatePrivateOffers(t));
  await phase('check board dependencies before replacement', 45_000, session.checkBoardOffers);
  const revision = await phase('replace host, verify recipient and revise the worksheet', 60_000,
    () => restartAndRevise(session));
  await phase('verify isolated previews, media ranges and expired URLs', 30_000,
    () => checkPrivatePreviews(session, revision));
  const receipts = await phase('adopt once and recover lost acknowledgements', 60_000,
    () => adoptPrivateOffers(session));
  await phase('check source changes, interrupted reuse and purge after restart', 45_000,
    () => checkResultRecovery(session, receipts));
});

async function generatePrivateOffers(t) {
  const {createLessonChatHost, lessonChatPrefix} = await import('./chat-host.mjs');
  const {cleanup, archive, workspace, lessons, destination} = await lessonFixture(t);
  let host;
  const apiOrigin = await serveChat(cleanup, () => host, (req, res) => {
    const url = new URL(req.url, apiOrigin);
    if (url.pathname.startsWith('/__chat_material/')) return void host.serveMaterial(req, res, url);
    void host.handle(req, res, url);
  });
  let revisionSource, savedProof, canvasScratch, beforeImageOffer, afterImageOffer, protectedOffer;
  const options = {previewOrigin: apiOrigin, archive, workspace, lessons, navigation: true, authoring: true, personal: true,
    captureCanvas: async (lesson, elementId) => {
      assert.equal(lesson, destination);
      return {image: 'data:image/png;base64,' + png.toString('base64'), revision: 'r1', persistent: elementId !== 'external', materialPaths: []};
    },
    async openAgent({workspace: scratch}) {
      return {
        workspace: scratch,
        async close() {},
        async turn({text, context, author, liveTurn}) {
          const hasLesson = ['Ergebnis aus Quelle', 'Fertiges Teilergebnis', 'Vor der Aufnahme', 'Nur betrachten',
            'Nach der Aufnahme', 'Bildabhängiges Ergebnis', 'Angebote wieder öffnen', 'Unterbrechung fortsetzen'].includes(text);
          assert.equal(context.active.ready, hasLesson);
          if (hasLesson) {
            assert.equal(context.active.id, destination);
            assert.ok(context.active.classId && context.active.className && context.active.subjectId && context.active.subjectName);
            assert.ok(context.active.seriesId && context.active.seriesName);
            assert.equal(context.writeTargetId, destination);
          }
          const call = (name, args) => author.call(name, args, liveTurn.signal, () => {}).catch(error => {
            t.diagnostic(error.stack);
            throw error;
          });
          const offer = (kind, title, path) => call('offer_material', {kind, title, path});
          if (['Vor der Aufnahme', 'Nach der Aufnahme', 'Bildabhängiges Ergebnis'].includes(text)) {
            if (text === 'Nach der Aufnahme') assert.equal(scratch, canvasScratch);
            if (text !== 'Vor der Aufnahme') await call('view_canvas', {lesson: destination,
              ...(text === 'Bildabhängiges Ergebnis' ? {elementId: 'external'} : {})});
            await writeFile(join(scratch, 'Neu.png'), png);
            await offer('file', text, 'Neu.png');
          } else if (text === 'Nur betrachten') {
            canvasScratch = scratch;
            assert.equal((await call('view_canvas', {lesson: destination}))[1].type, 'inputImage');
          } else if (text === 'Angebote wieder öffnen') {
            const listed = JSON.parse((await call('reopen_material_result', {}))[0].text);
            assert.ok(listed.some(item => item.id === beforeImageOffer));
            assert.ok(listed.some(item => item.id === afterImageOffer));
            assert.ok(!listed.some(item => item.id === protectedOffer));
            const inspect = args => author.call('inspect_chat_result', args, liveTurn.signal);
            assert.deepEqual(JSON.parse((await inspect({}))[0].text), listed);
            await assert.rejects(inspect({id:protectedOffer}), /nicht zur Weiterbearbeitung/);
            assert.equal((await inspect({id:beforeImageOffer}))[1].type, 'inputImage');
            await assert.rejects(call('reopen_material_result', {id: protectedOffer}), /nicht zur Weiterbearbeitung/);
            for (const id of [beforeImageOffer, afterImageOffer]) {
              const copy = JSON.parse((await call('reopen_material_result', {id}))[0].text);
              assert.deepEqual(await readFile(join(scratch, copy.path)), png);
            }
          } else if (text === 'Unterbrechung fortsetzen') {
            const result = JSON.parse((await call('search_lesson_chats', {
              scope: 'conversation', query: 'Fertiges Teilergebnis', receipts: true,
            }))[0].text);
            const [entry] = result.matches[0].excerpts;
            assert.equal(entry.status, 'interrupted');
            assert.deepEqual(entry.effects.map(effect => [effect.kind, effect.status]), [['link', 'confirmed']]);
          } else if (text === 'Arbeitsblatt und Karte') {
            const first = 'docs/agent-references/physik-fahrzeit/index.html';
            await call('read_kit', {paths: [first]});
            const staged = await call('stage_worksheet', {
              title: 'Messung', solutionTitle: 'Messung · Lösung',
              worksheetHtml: page('<label for="observation">Beobachtung</label><textarea id="observation" name="observation"></textarea><label for="why">Begründung</label><textarea id="why" name="why"></textarea>'),
              solutionHtml: page('<p>29 Grad.</p>').replace('</body>', '<main data-tafelraum-page><h2>Weitere Hinweise</h2><p>Begründung zur Messung.</p></main></body>'),
              css: '@page{size:A4 portrait;margin:15mm}body{margin:0;color:#111;background:#fff}main{padding:15mm;min-height:297mm;box-sizing:border-box}textarea{display:block;width:90%;height:28mm}@media print{main{padding:0;min-height:0}main+main{break-before:page}}',
              references: [{path: first, adaptation: 'Beschriftete Eingabefelder.'}],
            });
            assert.ok(staged.some(block => block.type === 'inputImage'));
            await offer('worksheet', 'Messung und Lösung');
            const folder = join(scratch, 'messkarte');
            await mkdir(folder);
            await writeFile(join(folder, 'manifest.json'), JSON.stringify({format: 'tafelraum-interactive-html',
              schemaVersion: 1, title: 'Messkarte', id: 'messkarte', entry: 'index.html', displayDensity:'v1'}));
            await writeFile(join(folder, 'index.html'), '<!doctype html><html lang="de"><meta charset="utf-8"><title>Messkarte</title><div data-tafelraum-surface><p>29 Grad.</p><button>Start</button></div><script src="run.js"></script></html>');
            await writeFile(join(folder, 'run.js'), `const button = document.querySelector("button");
              window.tafelraumLive = {getState() {return {label: button.textContent}}, applyState(state) {button.textContent = state.label}};
              button.onclick = () => button.textContent = "Fertig";`);
            await writeFile(join(folder, 'narration.wav'), wav);
            await offer('interactive', 'Messkarte', 'messkarte');
          } else if (text === 'Freies Arbeitsblatt') {
            const [sheet, solution] = await worksheetPair(scratch, 'frei', [2, 1]);
            await call('stage_worksheet_pair', {worksheetPath: sheet.path, solutionPath: solution.path});
            savedProof = (await call('view_proof', {page: 'worksheet-print', number: 2}))[0].imageUrl;
            await offer('worksheet', 'Freies Arbeitsblatt und Lösung');
          } else if (text === 'Arbeitsblatt nach Neustart überarbeiten') {
            const listed = JSON.parse((await call('reopen_material_result', {}))[0].text);
            assert.ok(listed.some(result => result.id === revisionSource && result.kind === 'worksheet'));
            assert.ok(listed.every(result => result.kind !== 'link' && !result.path && !result.files));
            const inspect = args => author.call('inspect_chat_result', args, liveTurn.signal);
            const before = await readdir(scratch);
            const inspectedPair = await inspect({id:revisionSource});
            assert.equal(inspectedPair.filter(item => item.type === 'inputImage').length, 2);
            assert.equal((await inspect({id:revisionSource, page:2, role:'worksheet'}))[1].imageUrl, savedProof);
            const interactive = listed.find(result => result.kind === 'interactive');
            const report = await inspect({id:interactive.id, actions:[{type:'click',target:{text:'Start'}},{type:'read'}]});
            assert.match(report[0].text, /Fertig/);
            assert.deepEqual(await readdir(scratch), before);
            const revisedOffer = {kind: 'worksheet', title: 'Überarbeitete Fassung', revisionOf: revisionSource};
            await writeFile(join(scratch, 'Verfrueht.png'), png);
            await assert.rejects(author.call('offer_material', {kind: 'file', title: 'Ohne Arbeitskopie',
              path: 'Verfrueht.png', revisionOf: revisionSource}, liveTurn.signal), /Ausgangsfassung zuerst/);
            const copy = JSON.parse((await call('reopen_material_result', {id: revisionSource}))[0].text);
            assert.equal(copy.id, revisionSource);
            assert.equal(copy.staged, false);
            const pair = {worksheetPath: copy.worksheetPath, solutionPath: copy.solutionPath};
            const restored = await call('stage_worksheet_pair', pair);
            assert.equal(restored.length, 1);
            assert.ok(restored[0].text.includes(copy.proofId));
            assert.equal((await call('view_proof', {page: 'worksheet-print', number: 2}))[0].imageUrl === savedProof, true);
            assert.ok(copy.proofId && copy.pages.some(item => item.page === 'worksheet-print' && item.number === 2));
            const pageTwo = {proofId: copy.proofId, page: 'worksheet-print', number: 2};
            assert.ok(savedProof?.startsWith('data:image/png'));
            assert.equal((await call('view_proof', pageTwo))[0].imageUrl === savedProof, true);
            for (const path of [copy.worksheetPath, copy.solutionPath]) {
              assert.match(path, /^material-revision-[^/]+\/[^/]+$/);
              assert.deepEqual(await readFile(join(scratch, path, 'asset.png')), png);
            }
            const worksheetEntry = join(scratch, copy.worksheetPath, 'index.html');
            const worksheetHtml = await readFile(worksheetEntry, 'utf8');
            assert.match(worksheetHtml, /blatt 2/);
            await writeFile(worksheetEntry, worksheetHtml.replace('blatt 1', 'Neue Beobachtung').replace('blatt 2', 'Zweite Seite überarbeitet'));
            const solutionEntry = join(scratch, copy.solutionPath, 'index.html');
            const solutionHtml = await readFile(solutionEntry, 'utf8');
            assert.match(solutionHtml, /loesung 1/);
            await writeFile(solutionEntry, solutionHtml.replace('loesung 1', 'Überarbeitete Lösung'));
            const changed = await call('stage_worksheet_pair', pair);
            assert.ok(changed.some(block => block.type === 'inputImage'));
            assert.ok(!changed[0].text.includes(copy.proofId));
            const repeated = await call('stage_worksheet_pair', pair);
            assert.equal(repeated.length, 1);
            assert.match(repeated[0].text, /Unverändert geprüft/);
            assert.equal((await call('view_proof', pageTwo))[0].imageUrl === savedProof, true);
            await call('offer_material', revisedOffer);
          } else if (text === 'Fertiges Teilergebnis') {
            await writeFile(join(scratch, 'Teil.png'), png);
            await offer('file', 'Teil', 'Teil.png');
            const receiptOptions = {lesson: destination, title: 'Synthetische Wirkung'};
            liveTurn.ask = async () => true;
            await call('archive_request', {action: 'link',
              options: {...receiptOptions, link: 'https://example.invalid/tafelraum-recovery'}});
            return {text: 'Zeitgrenze', interrupted: true};
          } else if (text === 'Ergebnis aus Quelle') {
            await call('read_material', {lesson: destination, path: 'Messung.pdf'});
            await writeFile(join(scratch, 'Quellenbild.png'), png);
            await offer('file', 'Quellenbild', 'Quellenbild.png');
          } else {
            await writeFile(join(scratch, 'Bild.png'), png);
            await writeFile(join(scratch, 'Ton.wav'), wav);
            await cp(pdf, join(scratch, 'Messung.pdf'));
            await cp(video, join(scratch, 'Erklärung.mp4'));
            await offer('file', 'Bild', 'Bild.png');
            await offer('file', 'Ton', 'Ton.wav');
            await offer('file', 'PDF', 'Messung.pdf');
            await offer('file', 'Film', 'Erklärung.mp4');
            await call('offer_material', {kind: 'link', title: 'Link', url: 'https://example.invalid/lehrprobe'});
          }
          return {text};
        },
      };
    },
  };
  host = await createLessonChatHost(options);
  const localModel = apiOrigin + '/fixture';
  await host.startFixture(localModel);
  const state = () => fetch(apiOrigin + lessonChatPrefix + 'state', {headers: {'X-Tafelraum-Agent': '1'}}).then(res => res.json());
  let {conversationId, connectionId} = await state();
  const post = (action, data) => fetch(apiOrigin + lessonChatPrefix + action, {
    method: 'POST', headers: {Origin: apiOrigin, 'Content-Type': 'application/json', 'X-Tafelraum-Chat-Connection': connectionId},
    body: JSON.stringify({conversationId, ...data}),
  });
  for (const text of ['Dateien und Link', 'Arbeitsblatt und Karte', 'Freies Arbeitsblatt']) {
    const attachments = text === 'Dateien und Link' ? [
      {name: 'Quelle.txt', data: Buffer.from('Beispiel').toString('base64')},
      {name: 'Eigenes Bild.png', data: png.toString('base64')},
    ] : [];
    await success(await post('turn', {clientTurnId: randomUUID(), text, attachments}));
  }
  const offered = (await state()).messages.flatMap(message => message.artifacts ?? []);
  assert.deepEqual(offered.map(item => item.kind), ['image', 'audio', 'file', 'video', 'link', 'worksheet', 'interactive', 'worksheet']);
  assert.ok(offered.every(item => item.status === 'ready'));
  assert.ok(offered.every(item => !item.files && !item.url));
  assert.equal((await lessons.archiveCommand('materials', {lesson: destination})).materials.length, 0);

  const runOnBoard = async text => success(await post('turn', {clientTurnId: randomUUID(), text, lessonId: destination}));
  async function checkBoardOffers() {
    await lessons.archiveCommand('open', {lesson: destination});
    async function makeBoardOffer(text) {
      await runOnBoard(text);
      return (await state()).messages.at(-1).artifacts[0].id;
    }
    beforeImageOffer = await makeBoardOffer('Vor der Aufnahme');
    await runOnBoard('Nur betrachten');
    afterImageOffer = await makeBoardOffer('Nach der Aufnahme');
    protectedOffer = await makeBoardOffer('Bildabhängiges Ergebnis');
    await runOnBoard('Angebote wieder öffnen');
  }
  async function replaceHost() {
    await host.close();
    host = await createLessonChatHost(options);
  }
  async function connect(model) {
    await host.startFixture(model);
    connectionId = (await state()).connectionId;
  }
  const preview = artifactId => post('artifact-preview', {artifactId}).then(success);
  const openPackage = async (artifactId, role) => apiOrigin + (await success(await post('artifact-open', {artifactId, role}))).path;
  const adopt = (artifactId, lessonId = destination) => post('artifact-adopt', {artifactId, lessonId});
  const [image, audio, document, film, link, worksheet, interactive, freeWorksheet] = offered;
  revisionSource = freeWorksheet.id;
  return {archive, lessons, destination, conversationId, apiOrigin, lessonChatPrefix, localModel,
    state, post, runOnBoard, checkBoardOffers, replaceHost, connect, preview, openPackage, adopt,
    offers: {image, audio, document, film, link, worksheet, interactive, freeWorksheet}};
}

async function restartAndRevise({lessons, destination, apiOrigin, localModel, state, post, runOnBoard,
  replaceHost, connect, preview, offers}) {
  const {image, audio, worksheet, interactive, freeWorksheet} = offers;
  await replaceHost();
  await connect(apiOrigin + '/different-fixture');
  assert.ok((await state()).messages.flatMap(message => message.artifacts ?? []).every(item => item.status === 'unavailable'));
  assert.equal(interactive.hasAudio, true);
  assert.equal(Object.values(offers).filter(item => item.hasAudio).length, 1);
  assert.ok((await state()).messages.flatMap(message => message.artifacts ?? []).every(item => !item.hasAudio));
  assert.equal((await post('artifact-preview', {artifactId: image.id})).status, 409);
  await connect(localModel);
  await runOnBoard('Angebote wieder öffnen');
  assert.deepEqual(Buffer.from((await preview(image.id)).data, 'base64'), png);
  assert.deepEqual(Buffer.from((await preview(audio.id)).data, 'base64'), wav);
  assert.equal((await preview(worksheet.id)).type, 'image/png');
  assert.equal((await preview(interactive.id)).type, 'image/png');
  const originalThumbnail = await preview(freeWorksheet.id);
  assert.equal(originalThumbnail.type, 'image/png');
  const revisionSource = freeWorksheet.id;
  const beforeRevision = (await state()).messages.map(message => message.turnId);
  await success(await post('turn', {clientTurnId: randomUUID(), text: 'Arbeitsblatt nach Neustart überarbeiten'}));
  const {messages: afterRevision} = await state();
  assert.deepEqual(afterRevision.slice(0, -1).map(message => message.turnId), beforeRevision);
  const [revision] = afterRevision.at(-1).artifacts;
  assert.ok(revision);
  assert.notEqual(revision.id, revisionSource);
  assert.equal(revision.revisionOf, revisionSource);
  const revisedThumbnail = await preview(revision.id);
  assert.equal(revisedThumbnail.type, 'image/png');
  assert.notEqual(revisedThumbnail.data, originalThumbnail.data);
  assert.deepEqual(await preview(revisionSource), originalThumbnail);
  assert.equal((await lessons.archiveCommand('materials', {lesson: destination})).materials.length, 0);
  return revision;
}

async function checkPrivatePreviews({apiOrigin, post, openPackage, offers}, revision) {
  const {image, film, interactive, worksheet, freeWorksheet} = offers;
  assert.equal((await post('artifact-open', {artifactId: image.id})).status, 409);
  const openEmbedded = async artifactId => apiOrigin + (await success(await post('artifact-open', {artifactId, embedded: true}))).path;
  const filmUrl = await openEmbedded(film.id);
  const frame = await fetch(filmUrl, {headers: {range: 'bytes=4-7'}});
  assert.equal(frame.status, 206);
  assert.equal(frame.headers.get('content-type'), 'video/mp4');
  assert.equal(await frame.text(), 'ftyp');
  const embeddedUrl = await openEmbedded(interactive.id);
  assert.equal((await fetch(filmUrl)).status, 404);
  const policy = (await fetch(embeddedUrl)).headers.get('content-security-policy');
  assert.match(policy, /frame-ancestors 'self'/);
  assert.match(policy, /sandbox allow-scripts;/);
  const revisedSheetUrl = await openPackage(revision.id);
  assert.match(await (await fetch(revisedSheetUrl)).text(), /Zweite Seite überarbeitet/);
  assert.deepEqual(Buffer.from(await (await fetch(new URL('asset.png', revisedSheetUrl))).arrayBuffer()), png);
  const revisedKeyUrl = await openPackage(revision.id, 'solution');
  assert.match(await (await fetch(revisedKeyUrl)).text(), /Überarbeitete Lösung/);
  const answerKeyUrl = await openPackage(worksheet.id, 'solution');
  assert.match(await (await fetch(answerKeyUrl)).text(), /Weitere Hinweise/);
  const freeSheetUrl = await openPackage(freeWorksheet.id);
  assert.match(await (await fetch(freeSheetUrl)).text(), /blatt 2/);
  const freeKeyUrl = await openPackage(freeWorksheet.id, 'solution');
  assert.match(await (await fetch(freeKeyUrl)).text(), /loesung 1/);
  assert.deepEqual(Buffer.from(await (await fetch(new URL('asset.png', freeKeyUrl))).arrayBuffer()), png);
  assert.deepEqual(Buffer.from(await (await fetch(new URL('asset.png', freeSheetUrl))).arrayBuffer()), png);
  const sheetUrl = await openPackage(worksheet.id);
  for (const old of [freeSheetUrl, freeKeyUrl]) assert.equal((await fetch(old)).status, 404);
  assert.match(await (await fetch(sheetUrl)).text(), /Messung/);
  const panelUrl = await openEmbedded(interactive.id);
  const browserUrl = await openPackage(interactive.id);
  const clipUrl = new URL('narration.wav', browserUrl);
  const portion = await fetch(clipUrl, {headers: {range: 'bytes=8-11'}});
  assert.equal(portion.status, 206);
  assert.equal(portion.headers.get('content-range'), 'bytes 8-11/' + wav.length);
  assert.equal(await portion.text(), 'WAVE');
  assert.equal((await fetch(clipUrl, {headers: {range: 'bytes=9999-'}})).status, 416);
  const html = await fetch(browserUrl);
  assert.match(html.headers.get('content-security-policy'), /sandbox allow-scripts/);
  assert.match(html.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(await html.text(), /29 Grad/);
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const tab = await browser.newPage();
      tab.setDefaultTimeout(5000);
      await tab.route(apiOrigin + '/teacher', route => route.fulfill({contentType: 'text/html',
        body: '<!doctype html><iframe sandbox="allow-scripts" src="' + panelUrl + '"></iframe>'}));
      await tab.goto(apiOrigin + '/teacher');
      const panel = tab.frameLocator('iframe');
      await panel.getByRole('button', {name: 'Start'}).click();
      await panel.getByRole('button', {name: 'Fertig'}).waitFor();
      assert.equal(await tab.frames()[1].evaluate(() => self.origin), 'null');
      await tab.goto(browserUrl);
      await tab.getByRole('button', {name: 'Start'}).click();
      await tab.getByRole('button', {name: 'Fertig'}).waitFor();
      assert.equal(await tab.evaluate(() => self.origin), 'null');
    } finally { await browser.close(); }
  }
  assert.equal((await fetch(sheetUrl)).status, 404);
  assert.equal((await fetch(browserUrl + '.unknown')).status, 404);
  assert.equal((await fetch(browserUrl, {method: 'POST'})).status, 404);
  assert.equal((await fetch(browserUrl.replace(/__[a-z_]+\/[^/]+/, '__chat_material/' + randomUUID()))).status, 404);
}

async function adoptPrivateOffers({archive, lessons, destination, conversationId, state, post, adopt, offers}) {
  const {image, audio, document, film, link, worksheet, freeWorksheet, interactive} = offers;
  await lessons.archiveCommand('open', {lesson: destination});
  const before = await lessons.inspectCanvas(destination);
  assert.equal((await adopt(image.id, lessons.seed.previousID)).status, 409);
  const simultaneous = await Promise.all([adopt(image.id), adopt(image.id)]);
  assert.ok(simultaneous.some(response => response.status === 200));
  const savedImage = (await success(await adopt(image.id))).artifact;
  assert.equal(savedImage.status, 'confirmed');
  assert.equal(savedImage.references.length, 1);
  const [upload] = (await state()).messages[0].uploads;
  assert.equal(upload.index, 1);
  assert.equal(upload.kind, 'image');
  assert.equal(upload.files, undefined);
  assert.equal(upload.dependencies, undefined);
  assert.equal((await success(await adopt(upload.id))).artifact.references[0].path, savedImage.references[0].path);
  assert.equal((await state()).messages[0].uploads[0].status, 'confirmed');
  await lessons.archiveCommand('link', {lesson: destination, link: 'https://example.invalid/lehrprobe', title: 'Vorhandener Linktitel'});
  for (const artifact of [audio, document, film, link, worksheet, freeWorksheet, interactive]) {
    if (artifact === document || artifact === film || artifact === interactive) {
      const method = artifact === interactive ? 'installDigitalPackage' : 'importMaterialFile';
      let writes = 0;
      const restore = loseAcknowledgements(lessons, method, () => writes++);
      try {
        assert.equal((await adopt(artifact.id)).status, 409);
        const pending = (await success(await adopt(artifact.id))).artifact;
        assert.equal(pending.recoverable, true);
        const recovered = await success(await post('artifact-adopt',
          {artifactId: artifact.id, lessonId: destination, recoverMaterial: true}));
        assert.equal(recovered.artifact.status, 'confirmed');
        assert.equal(writes, 1);
      } finally {
        restore();
      }
    }
    const saved = (await success(await adopt(artifact.id))).artifact;
    assert.equal(saved.status, 'confirmed');
    assert.equal(saved.references.length, artifact.kind === 'worksheet' ? 2 : 1);
  }
  assert.equal((await lessons.inspectCanvas(destination)).state.revision, before.state.revision);
  const inventory = await lessons.archiveCommand('materials', {lesson: destination});
  assert.equal(inventory.materials.length, 10);
  const references = (await success(await adopt(freeWorksheet.id))).artifact.references;
  const names = references.map(reference => reference.path.split('/').at(-1));
  const resultDirectory = join(archive, '_private', 'lesson-agent', 'material-results', conversationId, freeWorksheet.id);
  for (const [index, reference] of references.entries()) {
    assert.equal(await versionOf(archive, inventory.basis.archivePath + '/' + reference.path, true),
      await versionOf(resultDirectory, names[index], true));
  }
  assert.equal(inventory.materials.find(item => item.kind === 'link').displayName, 'Vorhandener Linktitel');
  for (const [name, source] of [['Bild.png', png], ['Ton.wav', wav], ['Messung.pdf', await readFile(pdf)], ['Erklärung.mp4', await readFile(video)]]) {
    assert.deepEqual(await readFile(join(archive, inventory.basis.archivePath, name)), source);
  }
  return {before, inventory, savedImage};
}

async function checkResultRecovery({archive, lessons, destination, conversationId, apiOrigin, lessonChatPrefix,
  state, post, runOnBoard, preview, adopt, openPackage, replaceHost, offers}, {before, inventory, savedImage}) {
  const {interactive, image} = offers;
  await success(await post('turn', {clientTurnId: randomUUID(), text: 'Ergebnis aus Quelle', lessonId: destination}));
  const sourced = (await state()).messages.at(-1).artifacts[0];
  const archiveSource = join(archive, inventory.basis.archivePath, 'Messung.pdf');
  await writeFile(archiveSource, await readFile(video));
  assert.deepEqual(Buffer.from((await preview(sourced.id)).data, 'base64'), png);
  await cp(pdf, archiveSource);

  const card = (await success(await adopt(interactive.id))).artifact.references[0];
  const placed = await lessons.editCanvas(destination, {type: 'apply', expectedRevision: before.state.revision,
    operations: [{type: 'material', key: 'preview', path: card.path, x: 50, y: 120}]});
  const clipCommand = {type: 'clip', expectedRevision: placed.state.revision, number: 1, elementId: placed.created.preview[0]};
  const clipRequest = randomUUID();
  const clip = await lessons.editCanvas(destination, clipCommand, undefined, clipRequest);
  const retriedClip = await lessons.editCanvas(destination, clipCommand, undefined, clipRequest);
  assert.equal(clip.state.clips.length, 1);
  assert.deepEqual(retriedClip.state.clips, clip.state.clips);

  const privateImage = join(archive, '_private', 'lesson-agent', 'material-results', conversationId, image.id, 'Bild.png');
  await writeFile(privateImage, 'Substituted');
  assert.equal((await post('artifact-preview', {artifactId: image.id})).status, 409);
  assert.equal((await success(await adopt(image.id))).artifact.status, 'confirmed');
  assert.deepEqual(await readFile(join(archive, inventory.basis.archivePath, 'Bild.png')), png);

  await success(await post('turn', {clientTurnId: randomUUID(), text: 'Fertiges Teilergebnis', lessonId: destination}));
  const partial = (await state()).messages.at(-1);
  assert.equal(partial.status, 'interrupted');
  assert.equal(partial.artifacts.length, 1);
  await runOnBoard('Unterbrechung fortsetzen');
  const piece = partial.artifacts[0];
  assert.deepEqual(Buffer.from((await preview(piece.id)).data, 'base64'), png);
  const reused = await success(await adopt(piece.id));
  assert.equal(reused.artifact.status, 'confirmed');
  assert.equal(reused.alreadyArchived, true);
  assert.equal(reused.artifact.references[0].path, savedImage.references[0].path);
  const lastUrl = await openPackage(interactive.id);
  const detail = await state();
  await success(await post('conversation', {op: 'trash', revision: detail.revision}));
  assert.equal((await post('artifact-preview', {artifactId: interactive.id})).status, 409);
  assert.equal((await fetch(lastUrl)).status, 404);
  // A trash record remains addressable by explicit conversation ID.
  const trash = await fetch(apiOrigin + lessonChatPrefix + 'state?conversationId=' + conversationId,
    {headers: {'X-Tafelraum-Agent': '1'}}).then(res => res.json());
  const privateDirectory = join(archive, '_private', 'lesson-agent', 'material-results', conversationId);
  const displaced = join(archive, 'displaced-results');
  await rename(privateDirectory, displaced);
  await symlink(displaced, privateDirectory);
  assert.equal((await post('conversation', {op: 'purge', revision: trash.revision, confirmed: true})).status, 409);
  assert.equal(await readFile(privateImage, 'utf8'), 'Substituted');
  await rm(privateDirectory);
  await rename(displaced, privateDirectory);
  await replaceHost();
  await assert.rejects(readFile(privateImage), {code: 'ENOENT'});
  await success(await post('conversation', {op: 'purge', revision: trash.revision, confirmed: true}));
  // The interrupted turn added a link. Its image reused the earlier identical PNG.
  assert.equal((await lessons.archiveCommand('materials', {lesson: destination})).materials.length, inventory.materials.length + 1);
}

test('private uploads and generated files retain independent lesson receipts across removal and restart', {timeout: 45_000}, async t => {
  const {createLessonChatHost, lessonChatPrefix} = await import('./chat-host.mjs');
  const {cleanup, archive, workspace, lessons, destination, origin} = await lessonFixture(t);
  const conversations = await createConversations(await openLessonFiles(archive, workspace));
  const conversationId = conversations.selectedId;
  const results = await createMaterialResults({archive, checkArchive: async () => {}});
  const signal = new AbortController().signal;
  await writeFile(join(workspace, 'Bild.png'), png);
  const image = await results.offer(conversationId, {kind: 'file', title: 'Bild',
    files: [{root: workspace, path: 'Bild.png', packageFolder: false}]}, signal);
  const upload = await results.preserveUpload(conversationId,
    {name: 'Eigenes Bild.png', type: 'image/png', data: png.toString('base64')}, signal);
  let host, connectionId;
  const apiOrigin = await serveChat(cleanup, () => host);
  const recipient = createHash('sha256').update(JSON.stringify(['fixture', apiOrigin])).digest('hex');
  await conversations.putTurn(conversationId, {turnId: randomUUID(), requestHash: 'synthetic', status: 'completed',
    question: 'Bild?', answer: 'Fertig.', recipient, artifacts: [image], uploads: [{...upload, index: 0}],
    dependencies: {contexts: [], materials: [], conversations: [], collection: false, shareable: true}});
  const state = (lesson = '') => fetch(apiOrigin + lessonChatPrefix + 'state?lesson=' + encodeURIComponent(lesson),
    {headers: {'X-Tafelraum-Agent': '1'}}).then(success);
  async function start() {
    host = await createLessonChatHost({archive, workspace, lessons, navigation: true, authoring: true, previewOrigin: apiOrigin});
    await host.startFixture(apiOrigin);
    connectionId = (await state()).connectionId;
  }
  const adopt = (artifactId, lessonId = destination) => fetch(apiOrigin + lessonChatPrefix + 'artifact-adopt', {method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: apiOrigin, 'X-Tafelraum-Chat-Connection': connectionId},
    body: JSON.stringify({conversationId, artifactId, lessonId})});
  await start();
  await lessons.archiveCommand('open', {lesson: destination});
  const savedImage = (await success(await adopt(image.id))).artifact;
  assert.equal((await success(await adopt(upload.id))).alreadyArchived, true);
  const other = lessons.seed.previousID;
  await lessons.archiveCommand('open', {lesson: other});
  const {chatVersion} = await state(destination);
  for (const [previousLesson, lesson] of [[destination, other], [other, destination]]) {
    const query = new URLSearchParams({previousLesson, lesson, version: chatVersion, conversationId});
    const delta = await fetch(apiOrigin + lessonChatPrefix + 'state?' + query,
      {headers: {'X-Tafelraum-Agent': '1'}}).then(success);
    const {artifacts, uploads} = (await state(lesson)).messages[0];
    assert.deepEqual(delta.materialUpdates, [{index: 0, artifacts, uploads}]);
    assert.deepEqual(delta.context, []);
    for (const field of ['messages', 'conversations', 'draft']) assert.equal(Object.hasOwn(delta, field), false);
  }
  const firstMessage = async lesson => (await state(lesson)).messages[0];
  assert.equal((await firstMessage(other)).uploads[0].status, 'ready');
  assert.equal((await firstMessage(other)).artifacts[0].status, 'ready');
  const secondImage = await success(await adopt(upload.id, other));
  assert.equal(secondImage.alreadyArchived, false);
  assert.equal((await success(await adopt(image.id, other))).alreadyArchived, true);
  const secondInventory = await lessons.archiveCommand('materials', {lesson: other});
  const secondFile = join(archive, secondInventory.basis.archivePath, secondImage.artifact.references[0].path);
  assert.deepEqual(await readFile(secondFile), png);
  await success(await fetch(origin + '/api/archive/lessons/' + other + '/materials', {
    method: 'DELETE', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({path: secondImage.artifact.references[0].path}),
  }));
  // A different file can reuse the deleted path. Neither receipt should select it.
  const replacement = Buffer.concat([png, Buffer.from('second')]);
  await writeFile(secondFile, replacement);
  const restored = await success(await adopt(image.id, other));
  assert.equal(restored.alreadyArchived, false);
  const restoredPath = restored.artifact.references[0].path;
  assert.deepEqual(await readFile(join(archive, secondInventory.basis.archivePath, restoredPath)), png);
  const repeated = await success(await adopt(upload.id, other));
  assert.equal(repeated.alreadyArchived, true);
  assert.equal(repeated.artifact.references[0].path, restoredPath);
  assert.deepEqual(await readFile(secondFile), replacement);
  await host.close();
  await start();
  await lessons.archiveCommand('open', {lesson: destination});
  assert.equal((await firstMessage(destination)).uploads[0].lessonId, destination);
  assert.equal((await firstMessage(destination)).artifacts[0].lessonId, destination);
  assert.deepEqual((await success(await adopt(image.id))).artifact.references, savedImage.references);
});

test('audio recovery checks the target before importing and reconciles lost acknowledgements', {timeout: 45_000}, async t => {
  const {createLessonChatHost, lessonChatPrefix} = await import('./chat-host.mjs');
  const {cleanup, archive, workspace, lessons, destination} = await lessonFixture(t);
  const conversations = await createConversations(await openLessonFiles(archive, workspace));
  const conversationId = conversations.selectedId;
  const results = await createMaterialResults({archive, checkArchive: async () => {}});
  await writeFile(join(workspace, 'Ton.wav'), wav);
  const audio = await results.offer(conversationId, {kind: 'file', title: 'Ton',
    files: [{root: workspace, path: 'Ton.wav', packageFolder: false}]}, new AbortController().signal);
  let host;
  const origin = await serveChat(cleanup, () => host);
  const recipient = createHash('sha256').update(JSON.stringify(['fixture', origin])).digest('hex');
  // Older chats can have an uncertain receipt without the original archive path.
  await conversations.putTurn(conversationId, {turnId: randomUUID(), requestHash: 'synthetic', status: 'completed',
    question: 'Ton?', answer: 'Fertig.', recipient,
    artifacts: [{...audio, adoption: {status: 'uncertain', lessonId: destination}}],
    dependencies: {contexts: [], materials: [], conversations: [], collection: false, shareable: true}});
  await lessons.archiveCommand('open', {lesson: destination});
  const other = Buffer.from(wav);
  other[other.length - 1] ^= 1;
  await writeFile(join(workspace, 'Ton.wav'), other);
  await lessons.importMaterialFile(destination, join(workspace, 'Ton.wav'), {});
  let imports = 0;
  loseAcknowledgements(lessons, 'importMaterialFile', () => imports++);
  host = await createLessonChatHost({archive, workspace, lessons, navigation: true, authoring: true, previewOrigin: origin});
  await host.startFixture(origin);
  const {connectionId} = await fetch(origin + lessonChatPrefix + 'state?conversationId=' + conversationId,
    {headers: {'X-Tafelraum-Agent': '1'}}).then(response => response.json());
  const post = (action, data = {}) => fetch(origin + lessonChatPrefix + action, {method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: origin, 'X-Tafelraum-Chat-Connection': connectionId},
    body: JSON.stringify({conversationId, artifactId: audio.id, lessonId: destination, ...data})});
  const retry = () => post('artifact-adopt', {recoverAudio: true});
  assert.equal((await (await post('artifact-adopt')).json()).artifact.status, 'uncertain');
  assert.equal((await post('artifact-adopt', {recoverAudio: true, lessonId: lessons.seed.previousID})).status, 409);
  assert.equal(imports, 0);
  assert.equal((await retry()).status, 409);
  assert.equal(imports, 1);
  assert.equal((await (await post('artifact-preview')).json()).data, wav.toString('base64'));
  const recovered = await retry();
  const body = await recovered.json();
  assert.equal(recovered.status, 200, JSON.stringify(body));
  assert.equal(body.artifact.status, 'confirmed');
  const {basis, materials} = await lessons.archiveCommand('materials', {lesson: destination});
  assert.equal(materials.length, 2);
  assert.deepEqual(await readFile(join(archive, basis.archivePath, body.artifact.references[0].path)), wav);
  assert.equal((await retry()).status, 200);
  assert.equal(imports, 1);
});

test('direct placement rejects changed roles and retries a partial archive with verified bytes', {timeout: 75000}, async t => {
  const {archive, workspace, lessons: base, destination} = await lessonFixture(t);
  const receipts = [];
  let loseSolutionAck = true;
  const lessons = base.withWorkspace(await mkdtemp(join(workspace, '..', 'staging-')), {
    recordEffect: async receipt => {
      if (receipt.kind === 'solution' && receipt.status === 'confirmed' && loseSolutionAck) {
        loseSolutionAck = false;
        throw Error('Synthetisch verlorene Quittung nach Lösungsimport.');
      }
      receipts.push(receipt);
    },
  });
  await lessons.archiveCommand('open', {lesson: destination});
  const files = await worksheetPair(workspace, 'direkt', [1, 2]);
  const authored = files.map(file => join(workspace, file.path));
  const versions = files.map(file => file.version);
  const request = {authored, versions, expectedLesson: destination};
  const directBefore = await lessons.inspectCanvas(destination);
  const listing = () => lessons.archiveCommand('materials', {lesson: destination});
  const directPaths = async () => (await listing()).materials.filter(item => item.id?.startsWith('direkt-')).map(item => item.path);
  const sheetPath = 'interaktiv/direkt-blatt';
  const solutionPath = 'interaktiv/direkt-loesung';
  await assert.rejects(lessons.place({...request, authored: authored.toReversed()}), /geprüfte Materialstand wurde geändert/);
  assert.deepEqual(await directPaths(), []);
  assert.equal((await lessons.inspectCanvas(destination)).state.revision, directBefore.state.revision);

  const solutionAsset = join(authored[1], 'asset.png');
  await assert.rejects(lessons.place({...request, beforeWrite: async () => {
    if ((await directPaths()).includes(sheetPath)) throw Error('Synthetische Unterbrechung vor Lösungsimport.');
    await writeFile(solutionAsset, Buffer.concat([png, Buffer.of(0)]));
  }}), /Bereits archiviert .*direkt-blatt.*Synthetische Unterbrechung/);
  assert.deepEqual(await directPaths(), [sheetPath]);
  assert.equal((await lessons.inspectCanvas(destination)).state.revision, directBefore.state.revision);
  await assert.rejects(lessons.place(request), /geprüfte Materialstand wurde geändert/);
  await writeFile(solutionAsset, png);

  // Mutate the caller's source after the protected install snapshot. The
  // archive must still receive the version that was checked and approved.
  await assert.rejects(lessons.place({...request,
    beforeWrite: () => writeFile(solutionAsset, Buffer.concat([png, Buffer.of(0)])),
  }), /Bereits archiviert .*direkt-blatt.*verlorene Quittung/);
  assert.deepEqual((await directPaths()).sort(), [sheetPath, solutionPath]);
  assert.equal((await lessons.inspectCanvas(destination)).state.revision, directBefore.state.revision);
  await writeFile(solutionAsset, png);
  const unclear = receipts.find(item => item.kind === 'solution' && item.status === 'uncertain');
  assert.ok(unclear);
  const savedSolutionAsset = join(archive, (await listing()).basis.archivePath, solutionPath, 'asset.png');
  await writeFile(savedSolutionAsset, Buffer.concat([png, Buffer.of(0)]));
  await assert.rejects(lessons.place(request), /bereits gespeicherte Material wurde geändert/);
  assert.equal((await lessons.inspectCanvas(destination)).state.revision, directBefore.state.revision);
  await writeFile(savedSolutionAsset, png);
  const direct = await lessons.place(request);
  assert.equal(receipts.filter(item => item.kind === 'solution' && item.status === 'pending').length, 1);
  assert.equal(receipts.find(item => item.kind === 'solution' && item.status === 'confirmed').id, unclear.id);
  assert.deepEqual(receipts.filter(item => item.status === 'confirmed').map(item => item.kind),
    ['worksheet', 'solution', 'placement']);
  assert.deepEqual(direct.installed.map(item => item.path), [sheetPath, solutionPath]);
  const {basis} = await listing();
  for (const [index, path] of [sheetPath, solutionPath].entries()) {
    assert.equal(await versionOf(archive, basis.archivePath + '/' + path, true), versions[index]);
  }
  const after = await lessons.inspectCanvas(destination);
  assert.equal(after.state.objects.filter(item => item.materialPath === basis.archivePath + '/' + sheetPath).length, 1);
  assert.equal(after.state.objects.filter(item => item.materialPath === basis.archivePath + '/' + solutionPath).length, 0);
  assert.equal(after.state.clips.length, directBefore.state.clips.length);
});

test('revocation during the last source check blocks in-flight and subsequent previews', async t => {
  const {createLessonChatHost, lessonChatPrefix} = await import('./chat-host.mjs');
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-preview-revoke-')));
  const cleanup = fixtureCleanup(t, root);
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  await Promise.all([mkdir(archive), mkdir(workspace)]);
  const files = await openLessonFiles(archive, workspace);
  const conversations = await createConversations(files);
  const conversationId = conversations.selectedId;
  const results = await createMaterialResults({archive, checkArchive: async () => {}});
  const fixture = png;
  const filename = 'Synthetisch.png';
  await writeFile(join(workspace, filename), fixture);
  const artifact = await results.offer(conversationId, {kind: 'file', title: 'Synthetisches Bild',
    files: [{root: workspace, path: filename, packageFolder: false}]}, new AbortController().signal);
  let host;
  const basis = {archivePath: 'faecher/s/reihen/r/material', archiveSeriesId: 'r', scope: 'series'};
  const lesson = {id: 'target', title: 'Synthetische Stunde', classId: 'c', subjectId: 's', seriesId: 'r', materialBasis: basis};
  const source = {path: 'Quelle.pdf', kind: 'pdf', name: 'Quelle.pdf', size: 12};
  const catalog = {classes: [{id: 'c', label: 'Klasse'}], catalog: {
    subjects: [{id: 's', classId: 'c', label: 'Fach'}],
    series: [{id: 'r', subjectId: 's', label: 'Reihe'}], lessons: [lesson],
  }};
  let listings = 0;
  const incoming = Promise.withResolvers();
  const gate = Promise.withResolvers();
  const origin = await serveChat(cleanup, () => host, async (req, res) => {
    const url = new URL(req.url, origin);
    const json = body => res.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify(body));
    if (url.pathname === '/api/archive/status') return json({available: true, archiveRoot: archive});
    if (url.pathname === '/api/archive') return json(catalog);
    if (url.pathname === '/api/archive/lessons/target/materials') {
      if (++listings === 2) {
        incoming.resolve();
        await gate.promise;
      }
      return json({basis, lessonId: 'target', materials: [source]});
    }
    await host.handle(req, res, url);
  });
  cleanup(() => gate.resolve());
  const recipient = createHash('sha256').update(JSON.stringify(['fixture', origin])).digest('hex');
  await conversations.putTurn(conversationId, {turnId: randomUUID(), requestHash: 'synthetic', status: 'completed',
    question: 'Prüfdatei?', answer: 'Liegt vor.', recipient, artifacts: [
      {...artifact, adoption: {status: 'confirmed', lessonId: lesson.id, references: []}},
    ],
    dependencies: {contexts: [], materials: [['target', {archivePath: basis.archivePath,
      paths: [source.path], versions: [[source.path, await materialVersion(archive, basis.archivePath, source)]]}]],
      conversations: [], collection: true, shareable: true}});
  const options = {archive, workspace, navigation: true, authoring: true, previewOrigin: origin, lessons: {kit: {appUrl: origin}}};
  host = await createLessonChatHost(options);
  await host.startFixture(origin);
  const get = () => fetch(origin + lessonChatPrefix + 'state?conversationId=' + conversationId,
    {headers: {'X-Tafelraum-Agent': '1'}});
  const {connectionId} = await (await get()).json();
  const post = (action, data) => fetch(origin + lessonChatPrefix + action, {method: 'POST',
    signal: AbortSignal.timeout(8000), headers: {'Content-Type': 'application/json', Origin: origin,
      'X-Tafelraum-Chat-Connection': connectionId}, body: JSON.stringify(data)});
  assert.equal((await post('collection', {granted: true})).status, 200);
  const first = post('artifact-preview', {conversationId, artifactId: artifact.id});
  try {
    await Promise.race([incoming.promise, first.then(async response => {
      assert.fail('Erwartete zweite Materialprüfung, erhielt ' + response.status + ': ' + await response.clone().text());
    })]);
    assert.equal((await post('collection', {granted: false})).status, 200);
  } finally { gate.resolve(); }
  const response = await first;
  assert.equal(response.status, 409);
  assert.equal((await response.json()).data, undefined);
  assert.equal((await post('artifact-preview', {conversationId, artifactId: artifact.id})).status, 409);
  const replay = await post('artifact-adopt', {conversationId, artifactId: artifact.id, lessonId: lesson.id});
  assert.equal(replay.status, 409);
  assert.ok(!(await replay.text()).includes(artifact.title));
});

test('only an unchanged offer can replace the matching generated preview', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-result-media-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  await Promise.all([mkdir(archive), mkdir(workspace)]);
  await openLessonFiles(archive, workspace);
  const results = await createMaterialResults({archive, checkArchive: async () => {}});
  const id = randomUUID();
  const path = 'media-' + id + '.png';
  const effects = new Map([[id, {id, kind: 'media-image', status: 'confirmed', sha256: createHash('sha256').update(png).digest('hex')}]]);
  const offer = () => results.offer(randomUUID(), {kind: 'file', title: 'Bild',
    files: [{root: workspace, path, packageFolder: false}]}, new AbortController().signal, effects);
  await writeFile(join(workspace, path), png);
  const original = await offer();
  assert.equal(projectMaterialResult(original, true).mediaEffectId, id);
  assert.equal(projectMaterialResult(original, false).mediaEffectId, undefined);
  await writeFile(join(workspace, path), Buffer.concat([png, Buffer.of(0)]));
  assert.equal(projectMaterialResult(await offer(), true).mediaEffectId, undefined);
});

test('two teacher windows adopt a chat PDF from the initiating view only', {timeout: 60000}, async t => {
  const {createLessonChatHost, lessonChatPrefix} = await import('./chat-host.mjs');
  const {cleanup, archive, workspace, lessons, origin, page} = await lessonFixture(t);
  const local = await createConversations(await openLessonFiles(archive, workspace));
  const conversationId = local.selectedId;
  const results = await createMaterialResults({archive, checkArchive: async () => {}});
  const filename = 'Rechenweg.pdf';
  await cp(pdf, join(workspace, filename));
  const artifact = await results.offer(conversationId, {kind: 'file', title: filename,
    files: [{root: workspace, path: filename, packageFolder: false}]}, new AbortController().signal);
  const recipient = createHash('sha256').update(JSON.stringify(['fixture', origin])).digest('hex');
  await local.putTurn(conversationId, {turnId: randomUUID(), requestHash: 'synthetic', status: 'completed',
    question: 'Erstelle ein Arbeitsblatt.', answer: 'Hier ist das Blatt.', recipient, artifacts: [artifact],
    dependencies: {contexts: [], materials: [], conversations: [], collection: false, shareable: true}});
  const host = await createLessonChatHost({archive, workspace, lessons, navigation: true, authoring: true, previewOrigin: origin});
  const api = await serveChat(cleanup, () => host);
  await host.startFixture(origin);

  // The fixture already owns a teacher window. Open a second one with the
  // same offline chat marker and routes as the studio preview.
  const second = await page.context().browser().newPage();
  cleanup(async () => {
    // Adoption can trigger another state poll before the window closes.
    // Finish the intercepted request while the host and archive still exist.
    await second.unrouteAll({behavior: 'wait'});
    await second.close();
  });
  second.setDefaultTimeout(12000);
  await second.route(origin + '/', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('</head>', '<meta name="tafelraum-lesson-chat" content="fixture"></head>');
    await route.fulfill({response, body});
  });
  await second.route(origin + lessonChatPrefix + '**', async route => {
    const url = new URL(route.request().url());
    await route.fulfill({response: await route.fetch({url: api + url.pathname + url.search})});
  });
  const register = second.waitForResponse(r => r.url().endsWith('/teaching-agent/hosts'));
  await second.goto(origin);
  const {id} = await (await register).json();
  await second.getByRole('button', {name: 'Assistent öffnen', exact: true}).click();
  const source = second.locator('.chat-result-preview[draggable=true]');
  await source.waitFor();
  const sessions = await (await fetch(origin + '/api/teaching-agent/sessions', {headers: {'X-Tafelraum-Agent':'1'}})).json();
  assert.equal(sessions.sessions.length, 2);
  assert.ok(sessions.sessions.some(s => s.id === id));
  await second.locator('.chat-result').hover();
  const [adoption] = await Promise.all([
    second.waitForResponse(r => r.url().endsWith('/artifact-adopt')),
    source.dragTo(second.locator('button[data-chat-archive]:enabled')),
  ]);
  assert.equal(adoption.request().headers()['x-tafelraum-teaching-session'], id);
  const data = await adoption.json();
  assert.equal(adoption.status(), 200, JSON.stringify(data));
  const [ref] = data.artifact.references;
  assert.equal(ref.lessonId, 'lesson-start');
  const inventory = await (await fetch(origin + '/api/archive/lessons/lesson-start/materials')).json();
  assert.equal(inventory.materials.filter(m => m.path === ref.path).length, 1);
  assert.deepEqual(await readFile(join(archive, inventory.basis.archivePath, ref.path)), await readFile(pdf));
});

test('the offer accepts unmarked native SVG and requires density for a raster chart', {skip:process.platform !== 'darwin'}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-result-chart-')));
  t.after(() => rm(root, {recursive:true, force:true}));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  const folder = join(workspace, 'chart');
  await Promise.all([mkdir(archive), mkdir(folder, {recursive:true})]);
  await openLessonFiles(archive, workspace);
  const results = await createMaterialResults({archive, checkArchive: async () => {},
    getKit: () => ({root: resolve('.'), nodeBinary: process.execPath})});
  await writeFile(join(folder, 'manifest.json'), JSON.stringify({format:'tafelraum-interactive-html',
    schemaVersion:1, title:'Messung', id:'chart', entry:'index.html'}));
  const offer = () => results.offer(randomUUID(), {kind:'interactive', title:'Messung',
    files:[{root:workspace, path:'chart', packageFolder:true}]}, new AbortController().signal);
  const sheet = plot => writeFile(join(folder, 'index.html'), '<!doctype html><title>Messung</title><main data-tafelraum-page>' +
    plot + '<textarea></textarea></main>');
  await sheet('<svg width="200" height="100"><text y="20">Zeit</text></svg>');
  assert.equal((await offer()).kind, 'interactive');
  await sheet('<canvas></canvas>');
  await assert.rejects(offer(), /Zoomprüfung.*v1/);
});
