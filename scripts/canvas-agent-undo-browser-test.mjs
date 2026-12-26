import assert from 'node:assert/strict';
import {mkdtemp, realpath, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {createArchiveMiddleware} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';
import {localExcalidrawFonts} from '../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts';

const app = fileURLToPath(new URL('../prototypes/surface-shell-a-b/', import.meta.url));
const require = createRequire(join(app, 'package.json'));
const {createServer} = await import(require.resolve('vite'));
const {default: react} = await import(require.resolve('@vitejs/plugin-react'));
const browsers = require('playwright');

for (const engine of ['chromium', 'webkit']) {
  test(engine + ' reverses only the last confirmed agent content change', {timeout: 60_000}, async t => {
    const temporary = await mkdtemp(join(tmpdir(), 'canvas-agent-undo-'));
    const archive = join(temporary, 'archive');
    await initializeEmptyArchive(archive);
    const server = await createServer({
      configFile: false, root: app, cacheDir: join(temporary, 'vite'),
      define: {__TAFELRAUM_VERSION__: JSON.stringify('undo-test')},
      server: {host: '127.0.0.1', port: 0, hmr: false, fs: {allow: [app, await realpath(join(app, 'node_modules'))]}},
      plugins: [react(), localExcalidrawFonts(), {name: 'undo-archive', configureServer(vite) {
        vite.middlewares.use(createArchiveMiddleware(archive));
      }}],
    });
    let browser;
    t.after(async () => {
      await browser?.close();
      await server.close();
      await rm(temporary, {recursive: true, force: true});
    });
    await server.listen();
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    browser = await browsers[engine].launch();
    const page = await browser.newPage({viewport: {width: 1440, height: 900}});
    await page.context().route('**/*', route =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(origin + '/src/live/clip.browser.html?lesson=lesson-start&inlineRoom');
    const ready = () => page.waitForFunction(() => window.clipFixture?.port?.initialScene.ready);
    await ready();
    const run = (command, blockPaint = false) => page.evaluate(async ({command, blockPaint}) => {
      const {port} = window.clipFixture;
      const requestFrame = window.requestAnimationFrame;
      let timeout;
      let paintBlocked = false;
      const result = port.executeAgentCommand({expectedRevision: port.inspectAgentCanvas().revision, ...command},
        undefined, undefined, blockPaint ? () => {
          paintBlocked = true;
          window.requestAnimationFrame = () => -1;
        } : undefined);
      if (!blockPaint) return result;
      try {
        const confirmed = await Promise.race([result, new Promise((_, reject) => {
          timeout = window.setTimeout(() => reject(new Error('Speicherbestätigung wartet auf einen Frame.')), 5000);
        })]);
        return {...confirmed, paintBlocked};
      } finally {
        window.clearTimeout(timeout);
        window.requestAnimationFrame = requestFrame;
      }
    }, {command, blockPaint});
    const apply = (...operations) => run({type: 'apply', operations});
    const undo = ({undo}, blockPaint = false) => run({type: 'undo', expectedRevision: undo.revision, undoId: undo.id}, blockPaint);
    const boardPath = origin + '/api/archive/lessons/lesson-start/board';

    const note = {type: 'text', key: 'note', text: 'Synthetische Notiz', x: 200, y: 180};
    const viewport = {scrollX: 8, scrollY: 4, zoom: 1};
    const added = await run({type: 'apply', operations: [note], viewport}, true);
    assert.ok(added.paintBlocked);
    assert.ok(added.persisted, added.error);
    assert.equal(added.state.persistence.state, 'saved');
    assert.equal(added.state.persistence.pending, false);
    assert.ok(added.undo, added.error);
    const [elementId] = added.created.note;
    const {full, detail} = await page.evaluate(id => {
      const {port} = window.clipFixture;
      return {full: port.agentCanvasCrop(), detail: port.agentCanvasCrop(id)};
    }, elementId);
    const [left, top, cropWidth, cropHeight] = detail.rect;
    assert.ok(cropWidth > 0 && cropWidth < full.rect[2] && cropHeight > 0 && cropHeight < full.rect[3]);
    assert.ok(left >= full.rect[0] && top >= full.rect[1]);
    assert.ok(left + cropWidth <= full.rect[0] + full.rect[2] && top + cropHeight <= full.rect[1] + full.rect[3]);
    assert.deepEqual(detail.materialPaths, []);
    assert.equal((await run({type:'inspect'})).state.revision, added.state.revision);
    const savedWithoutPaint = await page.request.get(boardPath);
    assert.ok(savedWithoutPaint.ok());
    const savedSnapshot = await savedWithoutPaint.json();
    assert.equal(savedSnapshot.elements.find(element => element.id === elementId)?.text, note.text);
    assert.deepEqual(savedSnapshot.viewport, {...viewport, zoom: {value: viewport.zoom}});
    const edited = await apply({type: 'setText', elementId, text: 'Überarbeitete Notiz'});
    assert.ok(edited.undo, edited.error);
    const selection = await apply({type: 'select', elementIds: [elementId]});
    assert.equal(selection.undo, undefined);
    const revertedEdit = await undo(edited, true);
    assert.ok(revertedEdit.paintBlocked);
    assert.ok(revertedEdit.persisted, revertedEdit.error);
    assert.equal(revertedEdit.state.objects.find(element => element.id === elementId)?.text, 'Synthetische Notiz');
    assert.equal(revertedEdit.undo, undefined);
    assert.equal((await undo(edited)).applied, false);
    assert.equal((await undo(added)).applied, false);

    const removed = await apply({type: 'remove', mode: 'object', elementIds: [elementId]});
    assert.ok(removed.undo, removed.error);
    assert.ok(removed.state.objects.every(element => element.id !== elementId));
    const revertedRemoval = await undo(removed);
    assert.ok(revertedRemoval.persisted, revertedRemoval.error);
    assert.ok(revertedRemoval.state.objects.some(element => element.id === elementId));

    const clip = await run({type: 'clip', number: 2, rect: {x: 100, y: 200, width: 120, height: 100}});
    assert.ok(clip.undo, clip.error);
    const replacement = await run({type: 'clip', number: 2, replace: true, rect: {x: 40, y: 40, width: 500, height: 300}});
    assert.ok(replacement.undo, replacement.error);
    const revertedClip = await undo(replacement);
    assert.ok(revertedClip.persisted, revertedClip.error);
    assert.deepEqual(revertedClip.state.clips, clip.state.clips);

    // Reproduce a live teacher edit after the Agent commit and before the archive acknowledges it.
    const competing = await page.evaluate(elementId => {
      const {api, port} = window.clipFixture;
      return port.executeAgentCommand({
        type: 'apply', expectedRevision: port.inspectAgentCanvas().revision,
        operations: [{type: 'text', key: 'racing', text: 'Agenten-Notiz', x: 250, y: 280}],
      }, undefined, undefined, () => {
        api.updateScene({elements: api.getSceneElementsIncludingDeleted().map(element =>
          element.id === elementId ? {...element, x: 340, version: element.version + 1,
            versionNonce: element.versionNonce + 1} : element)});
      });
    }, elementId);
    assert.ok(competing.persisted, competing.error);
    assert.ok(competing.commitRevision);
    assert.notEqual(competing.state.revision, competing.commitRevision);
    assert.equal(competing.undo, undefined);
    assert.equal(competing.state.objects.find(element => element.id === elementId)?.x, 340);
    assert.equal((await undo(replacement)).applied, false);

    const roomCandidate = await apply({type: 'text', key: 'room', text: 'Vor dem Raumstrich', x: 200, y: 380});
    assert.ok(roomCandidate.undo, roomCandidate.error);
    await page.evaluate(() => {
      const {room} = window.clipFixture;
      room.setCanvas();
      return room.start();
    });
    const room = page.frameLocator('#clip-fixture-room');
    await room.locator('.live-view-canvas.is-ready').waitFor();
    const toolbar = room.getByRole('button', {name: 'Werkzeugleiste einblenden'});
    if (await toolbar.isVisible()) await toolbar.click();
    await room.getByRole('button', {name: 'Stift', exact: true}).click();
    const surface = room.locator('.room-ink-input canvas');
    await surface.waitFor({state: 'visible'});
    const {x, y, width, height} = await surface.boundingBox();
    await page.mouse.move(x + width * .26, y + height * .42);
    await page.mouse.down();
    await page.mouse.move(x + width * .60, y + height * .53, {steps: 10});
    await page.mouse.up();
    await page.waitForFunction(() => window.clipFixture.api.getSceneElements().some(element => element.type === 'freedraw'));
    const conflict = await undo(roomCandidate);
    assert.equal(conflict.applied, false);
    assert.match(conflict.error, /inzwischen verändert/);
    assert.ok(conflict.state.objects.some(element => element.type === 'freedraw'));
    await page.evaluate(() => window.clipFixture.port.flushPersistence());

    await page.reload();
    await ready();
    const loaded = await run({type: 'inspect'});
    const restored = loaded.state.objects.find(element => element.id === elementId);
    assert.equal(restored?.text, note.text);
    assert.equal(restored?.x, 340);
    assert.ok(loaded.state.objects.some(element => element.text === 'Agenten-Notiz'));
    assert.deepEqual(loaded.state.clips, clip.state.clips);
    assert.ok(loaded.state.objects.some(element => element.type === 'freedraw'));

    const externalCandidate = await apply({type: 'setText', elementId, text: 'Vor dem externen Schreiben'});
    assert.ok(externalCandidate.undo, externalCandidate.error);
    const saved = await page.request.get(boardPath);
    assert.ok(saved.ok());
    const snapshot = await saved.json();
    const stored = snapshot.elements.find(element => element.id === elementId);
    stored.y += 45;
    stored.version += 1;
    stored.versionNonce += 1;
    const external = await page.request.put(boardPath, {
      headers: {'If-Match': saved.headers().etag}, data: snapshot,
    });
    assert.ok(external.ok());
    const stale = await undo(externalCandidate);
    assert.equal(stale.applied, false);
    assert.equal(stale.persisted, false);
    const archiveAfterConflict = await (await page.request.get(boardPath)).json();
    assert.equal(archiveAfterConflict.elements.find(element => element.id === elementId)?.y, stored.y);
  });
}
