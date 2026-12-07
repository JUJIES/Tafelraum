import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createArchiveMiddleware} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {canvasAgentPlugin, teachingAgentPlugin} from '../prototypes/surface-shell-a-b/canvas-agent-server.mjs';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';
import {localExcalidrawFonts} from '../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts';

const app = fileURLToPath(new URL('../prototypes/surface-shell-a-b/', import.meta.url));
const require = createRequire(path.join(app, 'package.json'));
const {createServer} = await import(require.resolve('vite'));
const {default: react} = await import(require.resolve('@vitejs/plugin-react'));
const {chromium, webkit} = require('playwright');
const engines = {chromium, webkit};
const engine = process.argv[2] ?? 'chromium';
assert.ok(Object.hasOwn(engines, engine), 'Choose chromium or webkit');

const lessonId = 'lesson-start';
const boardPath = `/api/archive/lessons/${lessonId}/board`;
const fixture = await mkdtemp(path.join(tmpdir(), 'tafelraum-agent-canvas-edit-'));
const archive = path.join(fixture, 'archive');
const shapeColor = '#1f9a5e';
const siblingGroup = 'tafelraum-shape-annotations:sheet-target';
const materialPath = 'material/interaktiv/agent-canvas-sheet';
const button = (scope, name) => scope.getByRole('button', {name, exact: typeof name === 'string'});
const order = ids => [...ids].sort();
const liveIds = elements => order(elements.filter(element => !element.isDeleted).map(element => element.id));
const select = (...elementIds) => ({type: 'select', elementIds});
const remove = (mode, ...elementIds) => ({type: 'remove', mode, elementIds});

function rectangle(id, x, y, overrides = {}) {
  return {
    id, x, y, type: 'rectangle', width: 120, height: 100, angle: 0,
    strokeColor: '#21384a', backgroundColor: shapeColor, fillStyle: 'solid',
    strokeWidth: 1, strokeStyle: 'solid', roughness: 0, opacity: 100,
    groupIds: [], frameId: null, roundness: null, seed: 3, version: 1,
    versionNonce: 7, isDeleted: false, boundElements: [], updated: 1, link: null,
    locked: false, ...overrides,
  };
}

function ink(id, x, y, overrides = {}) {
  return rectangle(id, x, y, {
    type: 'freedraw', width: 40, height: 12, strokeWidth: 2, backgroundColor: 'transparent',
    points: [[0, 0], [15, 5], [40, 12]], pressures: [], simulatePressure: true, lastCommittedPoint: null,
    ...overrides,
  });
}

async function until(description, read, matches) {
  const deadline = Date.now() + 15_000;
  let value;
  do {
    value = await read();
    if (matches(value)) return value;
    await delay(80);
  } while (Date.now() < deadline);
  assert.fail(`${description}: ${JSON.stringify(value)}`);
}

let server, browser, releaseWrite;
try {
  await initializeEmptyArchive(archive);
  const catalogFile = path.join(archive, 'archive.json');
  const catalog = JSON.parse(await readFile(catalogFile, 'utf8'));
  catalog.catalog.lessons[0].materialBasis = {scope: 'lesson', archivePath: 'material', archiveSeriesId: 'series-start'};
  await writeFile(catalogFile, JSON.stringify(catalog));
  const material = path.join(archive, materialPath);
  await mkdir(material, {recursive: true});
  await writeFile(path.join(material, 'manifest.json'), JSON.stringify({
    format: 'tafelraum-interactive-html', schemaVersion: 1, id: 'agent-canvas-sheet',
    title: 'Synthetisches Blatt', entry: 'index.html', defaultViewport: {width: 320, height: 230},
  }));
  await writeFile(path.join(material, 'index.html'), '<!doctype html><meta charset="utf-8"><p>Testblatt</p>');
  let writes = 0;
  let holdNextWrite;
  server = await createServer({
    root: app, configFile: false, cacheDir: path.join(fixture, 'vite'),
    define: {__TAFELRAUM_VERSION__: JSON.stringify('agent-canvas-edit-browser-test')},
    server: {host: '127.0.0.1', port: 0, watch: null, hmr: false},
    plugins: [react(), localExcalidrawFonts(), canvasAgentPlugin(), teachingAgentPlugin(), {
      name: 'synthetic-archive', configureServer(vite) {
        const middleware = createArchiveMiddleware(archive);
        vite.middlewares.use((request, response, next) => {
          if (request.url === boardPath && request.method === 'PUT') {
            writes++;
            if (holdNextWrite) {
              const hold = holdNextWrite;
              holdNextWrite = undefined;
              const end = response.end.bind(response);
              response.end = (...args) => {
                hold.arrived.resolve(response.statusCode);
                void hold.release.promise.then(() => end(...args));
                return response;
              };
            }
          }
          return middleware(request, response, next);
        });
      },
    }],
  });
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const boardUrl = origin + boardPath;
  const seed = [
    rectangle('free-one', 380, 135),
    rectangle('free-two', 560, 135),
    rectangle('sheet-target', 380, 315, {width: 180, groupIds: [siblingGroup], backgroundColor: '#f0d484'}),
    ink('bound-ink', 405, 345, {groupIds: [siblingGroup]}),
    ink('bound-sibling', 465, 355, {groupIds: [siblingGroup]}),
    ink('overlapping-ink', 430, 375),
    ink('locked-ink', 560, 370, {locked: true}),
    rectangle('material-placement', 900, 155, {width: 320, height: 230, backgroundColor: 'transparent', customData: {
      materialKind: 'interactive-html', archiveMaterialPath: materialPath, interactiveHtmlId: 'agent-canvas-sheet',
      sourceEntry: 'index.html', sourceTitle: 'Synthetisches Blatt', sourceLessonId: lessonId,
      interactiveHtmlFrameLayout: 'content', interactiveHtmlContentZoom: 1,
    }}),
  ];
  const initialWrite = await fetch(boardUrl, {method: 'PUT',
    headers: {'Content-Type': 'application/json', 'If-None-Match': '*'},
    body: JSON.stringify({schemaVersion: 1, elements: seed, viewport: {scrollX: 0, scrollY: 0, zoom: {value: 1}}}),
  });
  assert.equal(initialWrite.status, 200);
  await initialWrite.arrayBuffer();
  const board = async () => {
    const response = await fetch(boardUrl);
    assert.equal(response.status, 200);
    return {revision: response.headers.get('etag'), snapshot: await response.json()};
  };

  const pageErrors = [];
  browser = await engines[engine].launch();
  async function createContext() {
    const context = await browser.newContext({viewport: {width: 1440, height: 950}});
    context.setDefaultTimeout(15_000);
    await context.route(url => url.origin !== origin, route => route.abort());
    context.on('page', page => page.on('pageerror', error => pageErrors.push(error.message)));
    return context;
  }
  const context = await createContext();
  async function hostRequest(route, body) {
    const response = await fetch(`${origin}/api/canvas-agent${route}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {'X-Tafelraum-Agent': '1', 'Content-Type': 'application/json'},
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const payload = await response.json();
    assert.ok(response.ok, `${route} ${response.status}: ${JSON.stringify(payload)}`);
    return payload;
  }
  function waitForSession(previousId) {
    return until('Canvas agent session', async () => {
      const {sessions} = await hostRequest('/sessions');
      return sessions.find(session => session.lessonId === lessonId && session.id !== previousId);
    }, Boolean);
  }
  let session, jobNumber = 0;
  async function job(command) {
    const requestId = `canvas-edit-${++jobNumber}`;
    const jobs = `/sessions/${session.id}/jobs`;
    await hostRequest(jobs, {lessonId, requestId, command});
    const result = await until(`Agent job ${requestId}`, () => hostRequest(`${jobs}/${requestId}`),
      job => ['completed', 'expired', 'unconfirmed'].includes(job.status));
    assert.equal(result.status, 'completed', JSON.stringify(result));
    return result.result;
  }
  async function inspect() {
    const result = await job({type: 'inspect'});
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.state;
  }
  async function apply(operations, expectedRevision) {
    return job({type: 'apply', expectedRevision: expectedRevision ?? (await inspect()).revision, operations});
  }
  function assertSaved(result) {
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.applied, true);
    assert.equal(result.persisted, true);
    assert.equal(result.state.persistence.pending, false);
  }
  function expectObject(state, id, fields) {
    const object = state.objects.find(item => item.id === id);
    assert.ok(object, `${id} must be present in inspect`);
    for (const [field, expected] of Object.entries(fields)) assert.deepEqual(object[field], expected, `${id}.${field}`);
  }
  function expectOnlySelect(result, selectedIds, before) {
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.applied, true);
    assert.equal(result.persisted, false);
    assert.equal(result.selectionOnly, true);
    assert.deepEqual(order(result.state.selectedIds), order(selectedIds));
    assert.equal(result.state.revision, before.revision);
    assert.equal(result.state.persistence.archiveRevision, before.persistence.archiveRevision);
  }
  function expectArchivedIds(ids) {
    return until(`Confirmed archive IDs ${order(ids).join(', ')}`, board,
      ({snapshot}) => JSON.stringify(liveIds(snapshot.elements)) === JSON.stringify(order(ids)));
  }

  const page = await context.newPage();
  await page.goto(origin);
  session = await waitForSession();
  const ready = await until('Loaded the synthetic legacy board', inspect,
    state => !state.busy && state.objects.some(object => object.id === 'bound-ink'));
  assert.deepEqual(order(ready.objects.map(object => object.id)), liveIds(seed));
  console.log(`${engine}: synthetic legacy board in the real teacher engine`);
  expectObject(ready, 'free-one', {removable: true, erasable: false, annotationTargetIds: []});
  expectObject(ready, 'bound-ink', {removable: false, erasable: true, annotationTargetIds: ['sheet-target']});
  expectObject(ready, 'overlapping-ink', {erasable: true, annotationTargetIds: []});
  expectObject(ready, 'locked-ink', {removable: false, erasable: false});
  expectObject(ready, 'material-placement', {removable: false, erasable: false});

  await page.frameLocator('.interactive-html-canvas-frame iframe').getByText('Testblatt').waitFor();
  const clip = await job({type: 'clip', expectedRevision: (await inspect()).revision, number: 1, elementId: 'material-placement'});
  assertSaved(clip);
  assert.equal(clip.state.clips.length, 1);
  const popup = page.waitForEvent('popup');
  await button(page, 'Raumansicht starten').click();
  const room = await popup;
  // Observe the real channel before switching from the waiting screen to the board.
  await room.evaluate(() => {
    const id = new URLSearchParams(location.search).get('channel');
    const observer = new BroadcastChannel(`tafelraum-room-${id}`);
    window.canvasEditRoomObserver = observer;
    observer.addEventListener('message', ({data}) => {
      if (data.type === 'frame') window.canvasEditRoomScene = data.scene;
    });
  });
  await button(page, /^Room Canvas,/).click();
  await button(page, 'Tafelfläche live zeigen').click();
  await room.locator('.live-view-canvas.is-ready').waitFor();
  await room.waitForFunction(() => window.canvasEditRoomScene?.presentation?.mode === 'free');
  await button(room, 'Werkzeugleiste einblenden').click();
  const roomUndo = button(room, 'Rückgängig');
  const roomRedo = button(room, 'Wiederholen');
  const teacherHistory = page.getByRole('group', {name: 'Canvasaktionen'});
  const teacherUndo = button(teacherHistory, 'Rückgängig');
  const teacherRedo = button(teacherHistory, 'Wiederholen');
  assert.equal(await roomUndo.isDisabled(), true);
  async function expectRoomShapes(count) {
    await room.waitForFunction(({color, count}) =>
      window.canvasEditRoomScene?.elements.filter(element => element.backgroundColor === color && !element.isDeleted).length === count,
    {color: shapeColor, count});
    // Check that Room's actual renderer painted or cleared the fixture fill as well.
    await room.waitForFunction(expected => {
      const canvases = [...document.querySelectorAll('.live-view-canvas.is-ready .excalidraw canvas')]
        .filter(canvas => canvas.width && canvas.height);
      if (!canvases.length) return false;
      const painted = canvases.some(canvas => {
        const {data} = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] === 31 && data[i + 1] === 154 && data[i + 2] === 94) return true;
        }
        return false;
      });
      return painted === expected;
    }, count > 0);
  }
  await expectRoomShapes(2);
  const roomInkCount = () => room.evaluate(() =>
    window.canvasEditRoomScene.elements.filter(element => element.type === 'freedraw' && !element.isDeleted).length);
  const initialRoomInk = await roomInkCount();
  const expectRoomInk = extra => until('Projected Room ink count', roomInkCount,
    count => count === initialRoomInk + extra);

  const added = await apply([{type: 'text', key: 'previous', x: 380, y: 680, fontSize: 24, text: 'Vorige Aktion'}]);
  assertSaved(added);
  const [previousId] = added.created.previous;
  await until('Previous edit is fully saved', inspect, state => !state.persistence.pending);
  const before = await board();
  const beforeSelectWrites = writes;
  const roomTool = button(room, 'Hand');
  assert.equal(await roomTool.getAttribute('aria-pressed'), 'true');
  async function expectNoSelectionWrite(action) {
    // CanvasSurface debounces saves for 160 ms. Give WebKit time to publish
    // its scene update and attempt any resulting save before checking the counter.
    await delay(600);
    assert.equal(writes, beforeSelectWrites, `${action} sent a delayed board PUT`);
    assert.deepEqual(await board(), before, `${action} changed the board or ETag`);
  }
  await button(page, 'Radierer').click();
  await expectNoSelectionWrite('Activating the eraser alone');
  for (let cycle = 1; cycle <= 3; cycle++) {
    const eraser = await inspect();
    expectObject(eraser, 'free-one', {locked: false, removable: true});
    expectObject(eraser, 'bound-ink', {erasable: true, annotationTargetIds: ['sheet-target']});
    const selection = await apply([select('free-one', 'bound-ink')], eraser.revision);
    expectOnlySelect(selection, ['free-one', 'bound-ink'], eraser);
    assert.equal(await button(page, 'Auswahl').getAttribute('aria-pressed'), 'true');
    await expectNoSelectionWrite(`Selection ${cycle}`);
    expectOnlySelect(await apply([select()], eraser.revision), [], eraser);
    await expectNoSelectionWrite(`Clearing selection ${cycle}`);
    const cleared = await inspect();
    assert.equal(cleared.revision, eraser.revision);
    assert.deepEqual(cleared.selectedIds, []);
    assert.equal(cleared.persistence.pending, false);
    if (cycle < 3) await button(page, 'Radierer').click();
  }
  console.log(`${engine}: three confirmed selection cycles left the archive unchanged beyond the save debounce`);
  assert.equal(await roomTool.getAttribute('aria-pressed'), 'true');
  assert.equal(await roomUndo.isDisabled(), true);
  assert.equal(await roomRedo.isDisabled(), true);
  await teacherUndo.click();
  await expectArchivedIds(liveIds(seed));
  assert.ok(!(await inspect()).objects.some(object => object.id === previousId), 'Undo reached the previous content action');
  console.log(`${engine}: select/clear are local, leave Room untouched and add no save or Undo step`);

  await button(room, 'Stift').click();
  const roomInk = room.locator('.room-ink-input');
  await roomInk.waitFor();
  const {x, y, width, height} = await roomInk.boundingBox();
  // Hold a real, accepted archive response so a selection would stall if it flushed first.
  const writeHeld = Promise.withResolvers();
  const writeRelease = Promise.withResolvers();
  releaseWrite = writeRelease.resolve;
  holdNextWrite = {arrived: writeHeld, release: writeRelease};
  await room.mouse.move(x + width * 0.41, y + height * 0.65);
  await room.mouse.down();
  await room.mouse.move(x + width * 0.58, y + height * 0.67, {steps: 10});
  await room.mouse.up();
  const inkState = await until('Real Room stroke in the teacher engine', inspect,
    state => state.objects.some(object => !seed.some(element => element.id === object.id) && object.type === 'freedraw'));
  const roomStroke = inkState.objects.find(object => !seed.some(element => element.id === object.id) && object.type === 'freedraw').id;
  await room.waitForFunction(() => !document.querySelector('[aria-label="Rückgängig"]').disabled);
  assert.equal(await Promise.race([writeHeld.promise, delay(10_000, 'missing acknowledgement', {ref: false})]), 200);
  try {
    const pending = await inspect();
    assert.equal(pending.persistence.pending, true);
    await Promise.race([
      apply([select()], pending.revision).then(result => expectOnlySelect(result, [], pending)),
      delay(5_000, undefined, {ref: false}).then(() => assert.fail('Selection waited for the pending archive write')),
    ]);
  } finally {
    writeRelease.resolve();
    releaseWrite = undefined;
  }
  const withRoomStroke = [...liveIds(seed), roomStroke];
  await expectArchivedIds(withRoomStroke);
  await expectRoomInk(1);
  await until('Room stroke save acknowledged to teacher', inspect, state => !state.persistence.pending);
  console.log(`${engine}: select finishes while the previous Room-origin save is awaiting acknowledgement`);

  const beforeRejected = await board();
  const beforeRejectedState = await inspect();
  for (const operation of [remove('object', 'material-placement'), remove('object', 'sheet-target'), remove('erase', 'locked-ink')]) {
    const rejected = await apply([remove('object', 'free-one'), operation], beforeRejectedState.revision);
    assert.equal(rejected.ok, false, JSON.stringify(rejected));
    assert.equal(rejected.applied, false);
    assert.equal(rejected.state.revision, beforeRejectedState.revision);
    assert.deepEqual(order(rejected.state.objects.map(object => object.id)), order(withRoomStroke));
  }
  // The preflight flush may write the canonical empty HTML-state map omitted by autosave.
  assert.deepEqual({interactiveHtmlStates: {}, ...(await board()).snapshot},
    {interactiveHtmlStates: {}, ...beforeRejected.snapshot});

  const removed = await apply([remove('object', 'free-one', 'free-two'), remove('erase', 'bound-ink'), select('bound-sibling')]);
  assertSaved(removed);
  assert.deepEqual(removed.state.selectedIds, ['bound-sibling']);
  assert.notEqual(removed.state.revision, beforeRejectedState.revision);
  for (const id of ['sheet-target', 'bound-sibling', 'overlapping-ink', 'locked-ink', 'material-placement', roomStroke]) {
    expectObject(removed.state, id, {});
  }
  const removedIds = ['free-one', 'free-two', 'bound-ink'];
  const finalIds = withRoomStroke.filter(id => !removedIds.includes(id));
  const removedBoard = await expectArchivedIds(finalIds);
  assert.notEqual(removedBoard.revision, beforeRejected.revision);
  const stale = await apply([remove('erase', 'bound-sibling')], beforeRejectedState.revision);
  assert.equal(stale.ok, false);
  assert.equal(stale.applied, false);
  assert.equal(stale.state.revision, removed.state.revision);
  assert.deepEqual(await board(), removedBoard);
  await expectRoomShapes(0);
  await expectRoomInk(0);
  assert.equal(await roomUndo.isEnabled(), true);

  await teacherUndo.click();
  await expectArchivedIds(withRoomStroke);
  await expectRoomShapes(2);
  await expectRoomInk(1);
  await teacherRedo.click();
  await expectArchivedIds(finalIds);
  await expectRoomShapes(0);
  await roomUndo.click();
  await expectArchivedIds(finalIds.filter(id => id !== roomStroke));
  await until('Room undo exhausted after its own stroke', () => roomUndo.isDisabled(), Boolean);
  await expectRoomInk(-1);
  await roomRedo.click();
  await expectArchivedIds(finalIds);
  await expectRoomInk(0);
  console.log(`${engine}: rejected batch is atomic; mixed batch persists and stays in the teacher history as one step`);

  await button(page, 'Radierer').click();
  const roomErased = await apply([remove('erase', roomStroke)]);
  assertSaved(roomErased);
  assert.equal(await button(page, 'Radierer').getAttribute('aria-pressed'), 'true');
  await room.waitForFunction(() => ['Rückgängig', 'Wiederholen'].every(name =>
    document.querySelector(`button[aria-label="${name}"]`).disabled));
  const lastIds = finalIds.filter(id => id !== roomStroke);
  await expectArchivedIds(lastIds);
  await expectRoomInk(-1);
  await teacherUndo.click();
  await expectArchivedIds(finalIds);
  await expectRoomInk(0);
  assert.equal(await roomUndo.isDisabled(), true, 'Teacher Undo does not resurrect an invalidated Room action');
  await teacherRedo.click();
  await expectArchivedIds(lastIds);
  const oldSession = session;
  const oldRevision = (await inspect()).revision;
  await context.close();
  const cleanContext = await createContext();
  const freshPage = await cleanContext.newPage();
  await freshPage.goto(origin);
  session = await waitForSession(oldSession.id);
  const reloaded = await until('Fresh teacher loads confirmed archive', inspect,
    state => !state.busy && JSON.stringify(order(state.objects.map(object => object.id))) === JSON.stringify(order(lastIds)));
  assert.deepEqual(reloaded.selectedIds, []);
  assert.deepEqual(reloaded.clips, clip.state.clips);
  await freshPage.frameLocator('.interactive-html-canvas-frame iframe').getByText('Testblatt').waitFor();
  assert.notEqual(reloaded.revision, oldRevision);
  expectObject(reloaded, 'bound-sibling', {annotationTargetIds: ['sheet-target']});
  expectObject(reloaded, 'material-placement', {removable: false});
  assert.deepEqual(pageErrors, []);
  console.log(`${engine}: stale Room history is pruned, teacher Undo/Redo stays available, and a fresh profile reopens the saved board`);
} finally {
  releaseWrite?.();
  await browser?.close();
  await server?.close();
  await rm(fixture, {recursive: true, force: true});
}
