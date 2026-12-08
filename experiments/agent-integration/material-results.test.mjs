import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {cp, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {chromium, webkit} from '../../prototypes/surface-shell-a-b/node_modules/playwright/index.mjs';
import {prepareAgentKit} from '../../scripts/prepare-agent-kit.mjs';
import {createDesktopServer} from '../../prototypes/surface-shell-a-b/desktop-server.mjs';
import {openLabTeacher} from './canvas-browser.mjs';
import {createLessonChatHost, lessonChatPrefix} from './chat-host.mjs';
import {connectLessons} from './lesson.mjs';

import {createConversations} from './lesson-chats.mjs';
import {openLessonFiles} from './lesson-files.mjs';
import {materialVersion} from './workspace-material.mjs';
import {createMaterialResults, projectMaterialResult} from './material-results.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=', 'base64');
const wav = Buffer.from('524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000', 'hex');
const pdf = new URL('../../scripts/fixtures/agent-media/two-pages.pdf', import.meta.url);
const video = new URL('../../scripts/fixtures/agent-media/blue.mp4', import.meta.url);

const page = body => '<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Messung</title>'
  + '<link rel="stylesheet" href="style.css"></head><body><main data-tafelraum-page><h1>Messung</h1>'
  + body + '</main></body></html>';

test('private results survive generation and host replacement and adopt via the regular archive', {timeout: 90_000}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-material-results-test-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  const webRoot = join(root, 'dist');
  await Promise.all([
    mkdir(workspace), symlink(resolve('prototypes/surface-shell-a-b/dist'), webRoot),
    prepareAgentKit(resolve('.'), join(root, 'agent-kit')),
  ]);
  const desktop = await createDesktopServer({archiveRoot: archive, webRoot});
  t.after(() => { desktop.close(); desktop.closeAllConnections(); });
  const origin = 'http://127.0.0.1:' + desktop.address().port;
  const lessons = await connectLessons({origin, archive, workspace, navigation: true});
  const lab = await openLabTeacher(origin);
  t.after(() => lab.close());
  const destination = lessons.seed.targetID;

  let host;
  const api = createServer((req, res) => {
    const url = new URL(req.url, apiOrigin);
    if (url.pathname.startsWith('/__chat_material/')) return void host.serveMaterial(req, res, url);
    void host.handle(req, res, url);
  }).listen(0, '127.0.0.1');
  await once(api, 'listening');
  const apiOrigin = 'http://127.0.0.1:' + api.address().port;
  t.after(async () => { await host.close(); api.closeAllConnections(); api.close(); });
  const options = {previewOrigin: apiOrigin, archive, workspace, lessons, navigation: true, authoring: true, personal: true,
    async openAgent({workspace: scratch}) {
      return {
        workspace: scratch,
        async close() {},
        async turn({text, context, author, liveTurn}) {
          assert.equal(context.active.ready, ['Ergebnis aus Quelle', 'Fertiges Teilergebnis'].includes(text));
          const call = (name, args) => author.call(name, args, liveTurn.signal, () => {}).catch(error => {
            t.diagnostic(error.stack);
            throw error;
          });
          const offer = (kind, title, path) => call('offer_material', {kind, title, path});
          if (text === 'Arbeitsblatt und Karte') {
            const first = 'docs/agent-references/physik-fahrzeit/index.html';
            await call('read_kit', {paths: [first]});
            const staged = await call('stage_worksheet', {
              title: 'Messung', solutionTitle: 'Messung · Lösung', revision: false,
              worksheetHtml: page('<label for="observation">Beobachtung</label><textarea id="observation" name="observation"></textarea><label for="why">Begründung</label><textarea id="why" name="why"></textarea>'),
              solutionHtml: page('<p>29 Grad.</p>'),
              css: '@page{size:A4 portrait;margin:15mm}body{margin:0;color:#111;background:#fff}main{padding:15mm;min-height:297mm;box-sizing:border-box}textarea{display:block;width:90%;height:28mm}@media print{main{padding:0;min-height:0}}',
              references: [{path: first, adaptation: 'Beschriftete Eingabefelder.'}],
            });
            assert.equal(staged.length, 5);
            await offer('worksheet', 'Messung und Lösung');
            const folder = join(scratch, 'messkarte');
            await mkdir(folder);
            await writeFile(join(folder, 'manifest.json'), JSON.stringify({format: 'tafelraum-interactive-html',
              schemaVersion: 1, title: 'Messkarte', id: 'messkarte', entry: 'index.html'}));
            await writeFile(join(folder, 'index.html'), '<!doctype html><html lang="de"><meta charset="utf-8"><title>Messkarte</title><p>29 Grad.</p><button>Start</button><script src="run.js"></script></html>');
            await writeFile(join(folder, 'run.js'), `const button = document.querySelector("button");
              window.tafelraumLive = {getState() {return {label: button.textContent}}, applyState(state) {button.textContent = state.label}};
              button.onclick = () => button.textContent = "Fertig";`);
            await offer('interactive', 'Messkarte', 'messkarte');
          } else if (text === 'Fertiges Teilergebnis') {
            await writeFile(join(scratch, 'Teil.png'), png);
            await offer('file', 'Teil', 'Teil.png');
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
  async function success(response) {
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    return body;
  }
  for (const text of ['Dateien und Link', 'Arbeitsblatt und Karte']) {
    await success(await post('turn', {clientTurnId: randomUUID(), text}));
  }
  const offered = (await state()).messages.flatMap(message => message.artifacts);
  assert.deepEqual(offered.map(item => item.kind), ['image', 'audio', 'file', 'video', 'link', 'worksheet', 'interactive']);
  assert.ok(offered.every(item => item.status === 'ready'));
  assert.ok(offered.every(item => !item.files && !item.url));
  assert.equal((await lessons.archiveCommand('materials', {lesson: destination})).materials.length, 0);

  await host.close();
  host = await createLessonChatHost(options);
  await host.startFixture(apiOrigin + '/different-fixture');
  connectionId = (await state()).connectionId;
  assert.ok((await state()).messages.flatMap(message => message.artifacts).every(item => item.status === 'unavailable'));
  const [image, audio, document, film, link, worksheet, interactive] = offered;
  assert.equal((await post('artifact-preview', {artifactId: image.id})).status, 409);
  await host.startFixture(localModel);
  connectionId = (await state()).connectionId;
  const preview = artifactId => post('artifact-preview', {artifactId}).then(success);
  assert.deepEqual(Buffer.from((await preview(image.id)).data, 'base64'), png);
  assert.deepEqual(Buffer.from((await preview(audio.id)).data, 'base64'), wav);
  assert.equal((await preview(worksheet.id)).type, 'image/png');
  assert.equal((await preview(interactive.id)).type, 'image/png');

  assert.equal((await post('artifact-open', {artifactId: image.id})).status, 409);
  const openPackage = async artifactId => apiOrigin + (await success(await post('artifact-open', {artifactId}))).path;
  const sheetUrl = await openPackage(worksheet.id);
  assert.match(await (await fetch(sheetUrl)).text(), /Messung/);
  const browserUrl = await openPackage(interactive.id);
  const html = await fetch(browserUrl);
  assert.match(html.headers.get('content-security-policy'), /sandbox allow-scripts/);
  assert.match(await html.text(), /29 Grad/);
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const tab = await browser.newPage();
      tab.setDefaultTimeout(5000);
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

  await lessons.archiveCommand('open', {lesson: destination});
  const before = await lessons.inspectCanvas(destination);
  const adopt = (artifactId, lessonId = destination) => post('artifact-adopt', {artifactId, lessonId});
  assert.equal((await adopt(image.id, lessons.seed.previousID)).status, 409);
  const simultaneous = await Promise.all([adopt(image.id), adopt(image.id)]);
  assert.ok(simultaneous.some(response => response.status === 200));
  const savedImage = (await success(await adopt(image.id))).artifact;
  assert.equal(savedImage.status, 'confirmed');
  assert.equal(savedImage.references.length, 1);
  await lessons.archiveCommand('link', {lesson: destination, link: 'https://example.invalid/lehrprobe', title: 'Vorhandener Linktitel'});
  for (const artifact of [audio, document, film, link, worksheet, interactive]) {
    const saved = (await success(await adopt(artifact.id))).artifact;
    assert.equal(saved.status, 'confirmed');
    assert.equal(saved.references.length, artifact.kind === 'worksheet' ? 2 : 1);
  }
  assert.equal((await lessons.inspectCanvas(destination)).state.revision, before.state.revision);
  const inventory = await lessons.archiveCommand('materials', {lesson: destination});
  assert.equal(inventory.materials.length, 8);
  assert.equal(inventory.materials.find(item => item.kind === 'link').displayName, 'Vorhandener Linktitel');
  for (const [name, source] of [['Bild.png', png], ['Ton.wav', wav], ['Messung.pdf', await readFile(pdf)], ['Erklärung.mp4', await readFile(video)]]) {
    assert.deepEqual(await readFile(join(archive, inventory.basis.archivePath, name)), source);
  }

  await success(await post('turn', {clientTurnId: randomUUID(), text: 'Ergebnis aus Quelle', lessonId: destination}));
  const sourced = (await state()).messages.at(-1).artifacts[0];
  const archiveSource = join(archive, inventory.basis.archivePath, 'Messung.pdf');
  await writeFile(archiveSource, await readFile(video));
  assert.equal((await post('artifact-preview', {artifactId: sourced.id})).status, 409);
  assert.equal((await adopt(sourced.id)).status, 409);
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
  const piece = partial.artifacts[0];
  assert.deepEqual(Buffer.from((await preview(piece.id)).data, 'base64'), png);
  assert.equal((await success(await adopt(piece.id))).artifact.status, 'confirmed');
  const lastUrl = await openPackage(interactive.id);
  const detail = await state();
  await success(await post('conversation', {op: 'trash', revision: detail.revision}));
  assert.equal((await post('artifact-preview', {artifactId: interactive.id})).status, 409);
  assert.equal((await fetch(lastUrl)).status, 404);
  // A trash record remains addressable by explicit conversation ID.
  const trash = await fetch(apiOrigin + lessonChatPrefix + 'state?conversationId=' + conversationId,
    {headers: {'X-Tafelraum-Agent': '1'}}).then(res => res.json());
  const privateDirectory = join(archive, '_private', 'lesson-agent', 'material-results', conversationId);
  const displaced = join(root, 'displaced-results');
  await rename(privateDirectory, displaced);
  await symlink(displaced, privateDirectory);
  assert.equal((await post('conversation', {op: 'purge', revision: trash.revision, confirmed: true})).status, 409);
  assert.equal(await readFile(privateImage, 'utf8'), 'Substituted');
  await rm(privateDirectory);
  await rename(displaced, privateDirectory);
  await host.close();
  host = await createLessonChatHost(options);
  await assert.rejects(readFile(privateImage), {code: 'ENOENT'});
  await success(await post('conversation', {op: 'purge', revision: trash.revision, confirmed: true}));
  assert.equal((await lessons.archiveCommand('materials', {lesson: destination})).materials.length, inventory.materials.length + 1);
});

test('revocation during the last source check blocks in-flight and subsequent previews', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-preview-revoke-')));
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
  const server = createServer(async (req, res) => {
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
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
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
  t.after(async () => {
    gate.resolve();
    await host.close();
    server.closeAllConnections();
    server.close();
    await rm(root, {recursive: true, force: true});
  });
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
