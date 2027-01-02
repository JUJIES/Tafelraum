// Exercise the teacher's formatting palettes with the real CanvasSurface and a temporary lesson.
import assert from 'node:assert/strict';
import { checkCanvasControlTargets, dragCanvas } from './canvas-formatting-controls.mjs';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createArchiveMiddleware} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';

const app = fileURLToPath(new URL('../prototypes/surface-shell-a-b/', import.meta.url));
const require = createRequire(path.join(app, 'package.json'));
const {createServer} = await import(require.resolve('vite'));
const {default: react} = await import(require.resolve('@vitejs/plugin-react'));
const playwright = require('playwright');
const {expect} = require('playwright/test');
const temporary = await mkdtemp(path.join(tmpdir(), 'canvas-formatting-'));
const archive = path.join(temporary, 'archive');
await initializeEmptyArchive(archive);
const catalogPath = path.join(archive, 'archive.json');
const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
const historyLessons = ['lesson-cursor', 'lesson-arrangement', 'lesson-rapid-covers', 'lesson-player-history', 'lesson-actions-hover', 'lesson-menu-targets', 'lesson-text-format', 'lesson-toolbar-resize', 'lesson-rotation', 'lesson-text-move', 'lesson-text-touch', 'lesson-move-history', 'lesson-grip-history', 'lesson-ink-persistence',
  'lesson-ink-navigation', 'lesson-ink-target', 'lesson-ink-recovery'];
for (const id of historyLessons) {
  catalog.catalog.lessons.push({ ...catalog.catalog.lessons[0], id, title: id });
  catalog.catalog.lessonOrderBySeriesId['series-start'].push(id);
}
catalog.catalog.lessons[0].materialBasis = {scope: 'lesson', archivePath: 'material', archiveSeriesId: 'series-start'};
await writeFile(catalogPath, JSON.stringify(catalog));
const sheetDir = path.join(archive, 'material/interaktiv/scroll-test');
await mkdir(sheetDir, {recursive: true});
await writeFile(path.join(sheetDir, 'manifest.json'), JSON.stringify({
  format: 'tafelraum-interactive-html', schemaVersion: 1, id: 'scroll-test', title: 'Scrolltest',
  entry: 'index.html', defaultViewport: {width: 600, height: 448},
}));
await writeFile(path.join(sheetDir, 'index.html'), `<!doctype html><meta charset="utf-8">
  <style>body{height:1600px;margin:0}#line{position:absolute;left:30px;top:250px}</style>
  <div id="line">Bezugszeile</div><input value="Anfang" aria-label="Antwort">`);
const server = await createServer({
  configFile: false, root: app, cacheDir: path.join(temporary, 'vite'),
  define: {__TAFELRAUM_VERSION__: JSON.stringify('formatting-test')},
  server: {host: '127.0.0.1', port: 0, hmr: false},
  plugins: [react(), {name: 'formatting-archive', configureServer(vite) {
    vite.middlewares.use(createArchiveMiddleware(archive));
  }}],
});
async function checkSpacePanCursor(page) {
  // A browser can check the hand shape and the native request separately.
  // Leave the mouse still between Space down, repeat and release.
  await page.getByRole('button', {name:'Auswahl',exact:true}).click();
  await page.locator('.canvas-engine .excalidraw').focus();
  const canvas = page.locator('.canvas-engine canvas.interactive').first();
  await canvas.hover();
  await page.evaluate(() => {
    window.panRequests = 0;
    window.__TAURI_INTERNALS__ = {invoke: async command => {
      if (command === 'restore_pan_cursor') window.panRequests++;
    }};
  });
  const mac = await page.evaluate(() => navigator.userAgent.includes('Mac'));
  const painted = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  for (const count of [1,2]) {
    await page.keyboard.down('Space');
    await painted();
    await expect(canvas).toHaveCSS('cursor','grab');
    assert.equal(await page.evaluate(() => window.panRequests),mac ? count : 0);
  }
  await page.mouse.down();
  await expect(canvas).toHaveCSS('cursor','grabbing');
  for (const type of ['pointerup', 'pointercancel']) {
    await page.evaluate(type => window.dispatchEvent(new PointerEvent(type, {pointerId: 9002, pointerType: 'touch'})), type);
    await painted();
    await expect(canvas).toHaveCSS('cursor','grabbing');
    await expect(page.locator('.pan-cursor-guard')).toHaveCount(1);
  }
  await page.mouse.up();
  await expect(page.locator('.pan-cursor-guard')).toHaveCount(0);
  await expect(canvas).toHaveCSS('cursor','grab');
  await page.keyboard.up('Space');
  await expect(canvas).not.toHaveCSS('cursor','grab');
  await page.evaluate(() => document.body.appendChild(document.createElement('input')).focus());
  await page.keyboard.press('Space');
  await painted();
  assert.equal(await page.evaluate(() => document.activeElement.value),' ');
  assert.equal(await page.evaluate(() => window.panRequests),mac ? 2 : 0);
  await page.evaluate(() => {
    document.activeElement.remove();
    delete window.__TAURI_INTERNALS__;
  });
}

async function applyHistory(page, command) {
  await page.evaluate(async command => {
    window.clipFixture.port[command]();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, command);
}

async function checkInkPersistence(page) {
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const fixture = origin + '/src/live/clip.browser.html?lesson=lesson-ink-persistence';
  const boardUrl = origin + '/api/archive/lessons/lesson-ink-persistence/board';
  const load = async target => {
    await target.goto(fixture);
    await target.waitForFunction(() => window.clipFixture?.port?.initialScene.ready);
  };
  await load(page);
  const readBoard = async () => {
    const response = await page.request.get(boardUrl);
    assert.ok(response.ok(), 'The real archive server returned the saved board');
    return await response.json();
  };
  const setScroll = scrollX => page.evaluate(scrollX => {
    window.clipFixture.api.updateScene({appState: {scrollX}});
  }, scrollX);
  const flush = () => page.evaluate(() => window.clipFixture.port.flushPersistence());
  await flush();
  const baseline = (await readBoard()).elements.map(element => element.id);
  const committed = [];
  const previewWrites = [];
  let scrollX = 0;
  for (const [tool, type, y] of [['Stift', 'freedraw', 450], ['Marker', 'line', 550]]) {
    await page.getByRole('button', {name: tool, exact: true}).click();
    for (const outcome of ['cancel', 'release', 'chord']) {
      const cancelled = outcome === 'cancel';
      const chord = outcome === 'chord';
      await page.mouse.move(650, y);
      await page.mouse.down();
      await page.mouse.move(750, y, {steps: 8});
      const preview = await (await page.waitForFunction(({type, committed}) =>
        window.clipFixture.api.getSceneElements().find(element =>
          element.type === type && element.width >= 90 && !committed.includes(element.id)),
      {type, committed: [...baseline, ...committed]})).jsonValue();
      // Change an independently saved value so the real autosave has to write
      // while the pointer is still held, even when the preview is excluded.
      await setScroll(++scrollX);
      await expect.poll(async () => (await readBoard()).viewport.scrollX).toBe(scrollX);
      const autosaved = await readBoard();
      await setScroll(++scrollX);
      // updateScene schedules the viewport change. Flush reads getAppState immediately.
      await page.waitForFunction(x => window.clipFixture.api.getAppState().scrollX === x, scrollX);
      await flush();
      const flushed = await readBoard();
      assert.equal(flushed.viewport.scrollX, scrollX);
      for (const [savePath, saved] of [['autosave', autosaved], ['flush', flushed]]) {
        if (saved.elements.some(element => element.id === preview.id)) {
          previewWrites.push({tool, cancelled, savePath, id: preview.id});
        }
      }
      if (cancelled) await page.keyboard.press('Escape');
      if (chord) await page.mouse.down({button: 'middle'});
      await page.mouse.up();
      let releasedWidth;
      if (chord) {
        const released = await page.evaluate(id => ({
          active: window.clipFixture.port.getInkInputState().active,
          width: window.clipFixture.api.getSceneElements().find(element => element.id === id).width,
        }), preview.id);
        assert.equal(released.active, false, 'Releasing the primary button ends the stroke even with the wheel held');
        releasedWidth = released.width;
        await page.mouse.move(1150, y);
        await page.mouse.up({button: 'middle'});
      }
      if (!cancelled) committed.push(preview.id);
      await expect.poll(async () => (await readBoard()).elements
        .filter(element => !element.isDeleted).map(element => element.id)).toEqual([...baseline, ...committed]);
      if (cancelled) {
        await page.waitForFunction(id => !window.clipFixture.api.getSceneElementsIncludingDeleted()
          .some(element => element.id === id), preview.id);
        assert.ok(!(await readBoard()).elements.some(element => element.id === preview.id));
      } else {
        const saved = (await readBoard()).elements.find(element => element.id === preview.id);
        assert.equal(saved.type, type);
        assert.ok(saved.width >= 90);
        if (chord) assert.equal(saved.width, releasedWidth, 'Wheel motion must not extend the saved stroke');
        for (const [command, deleted] of [['undo', true], ['redo', false]]) {
          await applyHistory(page, command);
          await expect.poll(async () => (await readBoard()).elements
            .filter(element => !element.isDeleted).map(element => element.id))
            .toEqual([...baseline, ...(deleted ? committed.slice(0, -1) : committed)]);
        }
      }
    }
  }
  assert.deepEqual(previewWrites, [], 'No running ink preview may reach the lesson archive');
  const reopened = await page.context().browser().newPage({viewport: page.viewportSize()});
  try {
    await load(reopened);
    assert.deepEqual(await reopened.evaluate(() => window.clipFixture.api.getSceneElements()
      .map(element => element.id)), [...baseline, ...committed]);
  } finally {
    await reopened.close();
  }
  console.log('Ink persistence: autosave and flush while held, Escape, release, Undo/Redo and fresh-context reload passed.');
}

async function checkInkLessonSwitch(page) {
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const source = 'lesson-ink-navigation';
  const target = 'lesson-ink-target';
  const boardUrl = origin + '/api/archive/lessons/' + source + '/board';
  const lesson = title => page.locator('.lesson-link').filter({hasText: title});
  const heading = title => page.getByRole('heading', {name: title, exact: true});
  const strokes = async () => {
    const response = await page.request.get(boardUrl);
    if (response.status() === 404) return [];
    assert.ok(response.ok());
    return (await response.json()).elements
      .filter(element => element.type === 'freedraw' && !element.isDeleted)
      .map(element => element.width);
  };
  const enterTarget = async () => {
    await lesson(target).focus();
    await page.keyboard.press('Enter');
  };
  const startStroke = async (width, y) => {
    await page.mouse.move(650, y);
    await page.mouse.down();
    await page.mouse.move(650 + width, y, {steps: 8});
  };
  const choosePen = () => page.getByRole('button', {name: 'Stift', exact: true}).click();
  const runningAction = 'Eine Canvasaktion läuft noch. Bitte danach erneut versuchen.';
  await page.goto(origin + '/?dev=1');
  // The panel can already be open while its lesson catalog is still loading.
  const archiveToggle = page.locator('button[aria-controls="archive-navigation"]:not([inert])');
  if (await archiveToggle.getAttribute('aria-expanded') === 'false') await archiveToggle.click();
  await lesson(source).click();
  await heading(source).waitFor();
  await choosePen();
  await startStroke(85, 460);
  await enterTarget();
  await page.getByText(runningAction, {exact: true}).waitFor();
  assert.ok(await heading(source).isVisible());
  await page.mouse.up();
  await expect.poll(strokes).toEqual([85]);
  await lesson(target).click();
  await heading(target).waitFor();

  const storedWidths = [85];
  for (const [outcome, width] of [['held', 105], ['released', 125], ['cancelled', 145]]) {
    await lesson(source).click();
    await heading(source).waitFor();
    await choosePen();
    const release = Promise.withResolvers();
    let held = false;
    const holdFirstWrite = async route => {
      if (held || route.request().method() !== 'PUT') return route.continue();
      held = true;
      const response = await route.fetch();
      await release.promise;
      await route.fulfill({response});
    };
    await page.route(boardUrl, holdFirstWrite);
    try {
      const saveStarted = page.waitForRequest(request => request.url() === boardUrl && request.method() === 'PUT');
      await enterTarget();
      await saveStarted;
      await startStroke(width, 535 + width / 2);
      if (outcome === 'cancelled') await page.keyboard.press('Escape');
      if (outcome !== 'held') await page.mouse.up();
      release.resolve();
      if (outcome !== 'cancelled') {
        const warning = outcome === 'held' ? runningAction : 'Der Canvas wurde inzwischen verändert. Bitte erneut versuchen.';
        await page.getByText(warning, {exact: true}).waitFor();
        assert.ok(await heading(source).isVisible());
        if (outcome === 'held') await page.mouse.up();
        storedWidths.push(width);
        await expect.poll(strokes).toEqual(storedWidths);
        await lesson(target).click();
      }
      await heading(target).waitFor();
      assert.deepEqual(await strokes(), storedWidths);
    } finally {
      release.resolve();
      await page.unroute(boardUrl, holdFirstWrite);
    }
  }

  const reopened = await page.context().browser().newPage({viewport: page.viewportSize()});
  try {
    await reopened.goto(origin + '/src/live/clip.browser.html?lesson=' + source);
    await reopened.waitForFunction(() => window.clipFixture?.port?.initialScene.ready);
    assert.deepEqual(await reopened.evaluate(() => window.clipFixture.api.getSceneElements()
      .filter(element => element.type === 'freedraw').map(element => element.width)), storedWidths);
  } finally {
    await reopened.close();
  }
  console.log('Ink during lesson switch: held and released strokes survive the delayed archive acknowledgement, and Escape allows the switch.');
}

async function checkInkRecovery(page) {
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(origin + '/src/live/clip.browser.html?lesson=lesson-ink-recovery');
  await page.waitForFunction(() => window.clipFixture?.port?.initialScene.ready);
  await page.getByRole('button', {name: 'Stift', exact: true}).click();
  await page.evaluate(() => window.clipFixture.port.flushPersistence());

  for (const cancelled of [false, true]) {
    await page.evaluate(() => {
      window.finishDraft = undefined;
      const add = IDBTransaction.prototype.addEventListener;
      IDBTransaction.prototype.addEventListener = function (type, listener, options) {
        if (type !== 'complete' || this.mode !== 'readwrite' || !this.objectStoreNames.contains('canvas-snapshots')) {
          return add.call(this, type, listener, options);
        }
        IDBTransaction.prototype.addEventListener = add;
        return add.call(this, type, event => {
          window.finishDraft = () => listener(event);
        }, options);
      };
      window.draftResult = window.clipFixture.port.cacheRecoveryDraft().then(() => null, error => error.message);
    });
    await page.waitForFunction(() => typeof window.finishDraft === 'function');
    await page.mouse.move(650, 450);
    await page.mouse.down();
    await page.mouse.move(750, 450, {steps: 8});
    await page.waitForFunction(() => window.clipFixture.api.getSceneElements()
      .some(element => element.type === 'freedraw' && element.width >= 90));
    if (cancelled) {
      await page.keyboard.press('Escape');
      await page.mouse.up();
    }
    const result = await page.evaluate(() => {
      window.finishDraft();
      return window.draftResult;
    });
    assert.equal(result, cancelled ? null : 'Der Canvas wurde inzwischen verändert. Bitte erneut versuchen.');
    if (!cancelled) {
      await page.keyboard.press('Escape');
      await page.mouse.up();
    }
  }
  console.log('Ink during recovery draft acknowledgement: held gesture blocks reload, cancelled gesture allows it.');
}

async function checkDrawingCursors(page) {
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(origin + '/?dev=1');
  const tool = id => page.locator(`.toolbar [data-tool="${id}"]`);
  const surface = page.locator('canvas.excalidraw__canvas.interactive').first();
  if (await page.evaluate(() => matchMedia("(resolution < 2dppx)").matches)) {
    await expect(page.locator("canvas.excalidraw__canvas.static").first()).toHaveCSS("image-rendering", "auto");
  }
  const settleContact = direction => surface.evaluate(async (canvas, direction) => {
    const animation = canvas.getAnimations().find(a => a.id === 'tool-contact');
    if (!animation) throw new Error('Missing tool contact motion');
    await animation.ready;
    if (animation.playbackRate !== direction) throw new Error('Incorrect tool contact direction');
    await animation.finished;
  }, direction);
  const cursor = (ready = false) => surface.evaluate(async (canvas, ready) => {
    const css = getComputedStyle(canvas).cursor;
    const url = css.match(/url\("([^"]+)"\)/)?.[1];
    if (!url) return css;
    const image = new Image();
    image.src = url;
    await image.decode();
    const svg = decodeURIComponent(url);
    if (ready) {
      const dot = new DOMParser().parseFromString(svg.slice(svg.indexOf('<svg')), 'image/svg+xml')
        .querySelector('svg > circle');
      if (!dot || dot.getAttribute('cx') !== '5' || dot.getAttribute('cy') !== '26'
        || !css.includes(') 5 26,')) throw new Error('Tool dot must coincide with the shared lower-left hotspot');
    }
    return svg;
  }, ready);
  const drag = async (id, y) => {
    await page.mouse.move(680, y);
    const ready = await cursor(true);
    assert.match(ready, /<svg/, id);
    const ink = id === 'pen' || id === 'marker';
    if (ink) await page.evaluate(() => {
      window.inkCapture = null;
      window.addEventListener('gotpointercapture', event => { window.inkCapture = event.target; },
        { capture: true, once: true });
    });
    await page.mouse.down();
    await page.mouse.move(800, id === 'shape' ? y + 80 : y, {steps: 4});
    if (ink) assert.ok(await surface.evaluate(canvas => canvas === window.inkCapture),
      id + ' keeps pointer capture on the canvas carrying the cursor');
    if (id !== 'shape') await settleContact(1);
    const drawing = await cursor(id === 'marker');
    assert.notEqual(drawing, ready, id + ' changes at contact');
    if (id !== 'shape') assert.match(drawing, /rotate\(/, id + ' stays visible');
    await page.mouse.up();
    if (id !== 'shape') {
      await settleContact(-1);
      assert.equal(await cursor(), ready, id + ' lifts without mouse movement');
    }
    return { ready, drawing };
  };
  await tool('pen').click();
  await page.getByRole('option', {name:'Stift: Tafelblau'}).click();
  const pen = await drag('pen', 440);
  assert.match(pen.ready, /#2f6f92|#8fc7df/);
  assert.match(pen.ready, /rotate\(/);
  await page.mouse.click(830, 440);
  await expect.poll(() => cursor()).toBe(pen.ready);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.mouse.down();
  assert.equal(await cursor(), pen.drawing, 'reduced motion goes straight to the drawing tip');
  await page.mouse.up();
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert.match(pen.drawing, /#2f6f92|#8fc7df/);
  await tool('marker').click();
  const marker = await drag('marker', 520);
  assert.doesNotMatch(marker.drawing, /<polygon|<rect/);
  const zoom = page.locator('.canvas-zoom-value');
  const current = await zoom.innerText();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -180);
  await page.keyboard.up('Control');
  await expect(zoom).not.toHaveText(current);
  assert.equal((await drag('marker', 580)).drawing, marker.drawing, 'marker dot stays fixed across zoom levels');
  await expect(tool('shape')).toHaveAttribute('aria-keyshortcuts', 'F');
  await page.keyboard.press('Shift+f');
  await expect(tool('marker')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('f');
  await expect(tool('shape')).toHaveAttribute('aria-pressed', 'true');
  const rectangle = await cursor(true);
  const outlines = scope => scope.locator('.fluent-shape-icon-outline')
    .evaluateAll(nodes => nodes.map(node => getComputedStyle(node).maskImage));
  const distinct = new Set();
  for (const name of ['Rechteck', 'Ellipse', 'Raute']) {
    await page.locator(`.shape-option[aria-label="${name}"]`).click();
    const [outline] = await outlines(tool('shape'));
    assert.ok(outline && outline !== 'none');
    distinct.add(outline);
    const fill = page.locator('.shape-options .shape-fill-trigger');
    assert.deepEqual(await outlines(fill), [outline]);
    await fill.click();
    await expect(page.locator('.shape-fill-palette:popover-open')).toBeVisible();
    assert.deepEqual(await outlines(page.locator('.shape-fill-palette:popover-open')), [outline, outline, outline]);
    await page.keyboard.press('Escape');
    await expect(page.locator('.shape-fill-palette:popover-open')).toHaveCount(0);
    await expect(fill).toBeVisible();
  }
  assert.equal(distinct.size, 3, 'Each fill preview follows the chosen geometry');
  const expectedFillIcons = await outlines(page.locator('.shape-options .shape-fill-palette'));
  await page.locator('.shape-options .shape-stroke-trigger').click();
  await page.getByRole('button', {name:'Breit', exact:true}).click();
  const diamond = await drag('shape', 640);
  const selectedShape = page.getByRole('toolbar', { name: 'Form formatieren' });
  await expect(selectedShape).toBeVisible();
  await expect(selectedShape.getByRole('button', {name:'Rahmenstärke: Breit'})).toBeVisible();
  await selectedShape.locator('.shape-fill-trigger').click();
  assert.deepEqual(await outlines(selectedShape.locator('.shape-fill-palette:popover-open')), expectedFillIcons,
    'Selection shows the same three diamond previews');
  assert.notEqual(diamond.ready, rectangle);
  assert.doesNotMatch(diamond.ready, /rotate\(/);

  // The entire stroke belongs inside the shadow cutout, also after zoom.
  await selectedShape.getByRole('button', {name:'Form deckend gefüllt'}).click();
  const mask = page.locator('canvas.shape-shadow-frame');
  await expect(mask).toHaveCount(1);
  // Pointer moves can coalesce. Compare the mask to the saved geometry
  // and exact camera zoom, independent of the requested drag distance.
  const readScene = async () => {
    const response = await page.request.get(origin + '/api/archive/lessons/lesson-start/board');
    if (response.status() === 404) return {elements: []};
    assert.ok(response.ok());
    return response.json();
  };
  const findDiamond = scene => scene.elements.find(e => e.type === 'diamond' && !e.isDeleted);
  await expect.poll(async () => findDiamond(await readScene())?.strokeWidth).toBe(4);
  const scene = await readScene();
  const scale = scene.viewport.zoom.value;
  assert.ok(scale > 1);
  const shadowWidth = await mask.evaluate(canvas => {
    const {width, height} = canvas;
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    const center = Math.floor(height / 2) * width + Math.floor(width / 2);
    if (pixels[center * 4 + 3] !== 0 || !pixels.some((v, i) => i % 4 === 3 && v > 10)) {
      throw new Error('Diamond shadow needs a transparent center and a visible outer blur');
    }
    return width;
  });
  assert.equal(shadowWidth, Math.ceil((findDiamond(scene).width + 4) * scale + 96),
    'The cutout includes the zoomed wide stroke and blur margins');
  await tool('shape').click();
  await page.locator('.shape-option[aria-label="Rechteck"]').click();
  await drag('shape', 260);
  const box = page.locator('.material-shadow-frame');
  await expect(box).toHaveCount(1);
  const bounds = () => box.evaluate(node => [node.style.width, node.style.height, node.style.borderRadius].map(parseFloat));
  const before = await bounds();
  await selectedShape.locator('.shape-stroke-trigger').click();
  await selectedShape.getByRole('button', {name:'Sehr breit', exact:true}).click();
  await expect.poll(async () => {
    const after = await bounds();
    return [3, 3, 1.5].every((delta, i) => Math.abs(after[i] - before[i] - delta * scale) < 0.01);
  }).toBe(true);
  await tool('text').click();
  await page.mouse.move(930, 390);
  const textCursor = await cursor();
  assert.match(textCursor, /<line x1="5" y1="18" x2="5" y2="34"/);
  assert.match(textCursor, /<path/);
  assert.doesNotMatch(textCursor, /<circle|rotate\(/);
  await expect(surface).toHaveCSS('cursor', /\) 5 26, text$/);
  await page.mouse.click(930, 390);
  const editor = page.locator('textarea.excalidraw-wysiwyg');
  await expect(editor).toBeFocused();
  // WebKit returns auto for a native textarea, Chromium returns text.
  await expect(editor).toHaveCSS('cursor', /^(auto|text)$/);
  await page.keyboard.press('f');
  await expect(editor).toHaveValue('f');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('Aa');
  await expect(editor).toHaveValue('Aa');
  await expect(editor).toHaveCSS('border-bottom-width', '0px');
  await page.keyboard.press('Escape');

  // The first toggle converts native text to a bitmap. Measure the painted
  // letters, since the text box itself can stay still while the glyphs jump.
  const inkBounds = () => page.locator('.text-box-selection__frame').evaluate(frame => {
    const canvas = document.querySelector('canvas.excalidraw__canvas.static');
    const box = frame.getBoundingClientRect(), bounds = canvas.getBoundingClientRect();
    const scale = canvas.width / bounds.width;
    const left = Math.round((box.left - bounds.left) * scale);
    const top = Math.round((box.top - bounds.top) * scale);
    const { data, width } = canvas.getContext('2d').getImageData(left, top,
      Math.round(box.width * scale), Math.round(box.height * scale));
    const rows = [];
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i] - data[0]) + Math.abs(data[i + 3] - data[3]) > 120) {
        rows.push((top + Math.floor(i / 4 / width)) / scale);
      }
    }
    return rows.length ? [rows[0], rows.at(-1), rows.length] : null;
  });
  const italic = page.getByRole('button', { name: 'Kursiv', exact: true });
  await expect(italic).toBeVisible();
  await expect.poll(inkBounds).not.toBeNull();
  const native = await inkBounds();
  let previous = native;
  for (const pressed of [true, false]) {
    await italic.click();
    await expect(italic).toHaveAttribute('aria-pressed', String(pressed));
    await expect.poll(async () => {
      const current = await inkBounds();
      return current && current[2] !== previous[2]
        && Math.abs(current[0] - native[0]) <= 2 && Math.abs(current[1] - native[1]) <= 2;
    }).toBe(true);
    previous = await inkBounds();
  }

  await page.goto(origin + '/src/live/clip.browser.html?lesson=lesson-cursor');
  await page.waitForFunction(() => window.clipFixture?.port?.initialScene.ready);
  const choose = name => page.getByRole('button', {name, exact:true}).click();
  const ribbons = () => page.evaluate(() => window.clipFixture.api.getSceneElements()
    .filter(e => e.customData?.role === 'marker-ribbon').length);
  await choose('Marker');
  await drag('marker', 460);
  assert.equal(await ribbons(), 1);
  await choose('Radierer');
  await page.mouse.move(730, 360);
  const eraser = await cursor(true);
  await page.mouse.down();
  await page.mouse.move(730, 560, {steps: 12});
  await expect(page.locator('.canvas-engine .SVGLayer')).toBeHidden();
  await settleContact(1);
  const ring = await cursor();
  assert.match(ring, /<circle/);
  assert.match(ring, /<path/, 'the eraser stays on its ring');
  await page.mouse.up();
  await settleContact(-1);
  assert.equal(await cursor(), eraser);
  await expect.poll(ribbons).toBe(0);
  await applyHistory(page, 'undo');
  await expect.poll(ribbons).toBe(1);
}

async function checkToolCursor(page) {
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?dev=1`);
  await page.getByRole('button', {name:'Stift', exact:true}).click();
  await page.mouse.move(700,500);
  await page.locator(".canvas-engine .excalidraw").first().focus();
  // DOM cursor styles alone cannot detect AppKit's hide-until-movement state.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'userAgent', {value:'Macintosh'});
    window.isTauri = true;
    window.cursorRestores = 0;
    window.__TAURI_INTERNALS__ = {invoke: async command => {
      if (command === 'restore_pan_cursor') window.cursorRestores++;
    }};
  });
  const restores = () => page.evaluate(() => new Promise(resolve =>
    setTimeout(() => resolve(window.cursorRestores), 0)));
  for (const key of ['m','r','s','a','t','Space','y','c']) {
    const before = await restores();
    await page.keyboard.down(key);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
    await page.keyboard.down(key);
    await page.keyboard.up(key);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
    assert.equal(await restores(), before + 2, key + ' restores the stationary pointer on press and repeat');
  }
  await page.keyboard.press("a");
  await expect(page.locator(".cover-tool")).toBeEnabled();
  const beforeCover = await restores();
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', {code:'Backquote', key:'Dead', cancelable:true}));
    window.dispatchEvent(new KeyboardEvent('keyup', {code:'Backquote', key:'Dead'}));
  });
  assert.equal(await restores(), beforeCover + 1, 'cover shortcut also restores the cursor');
  await page.evaluate(() => document.body.appendChild(document.createElement('textarea')).focus());
  const before = await restores();
  await page.keyboard.type('mrsat yc');
  assert.equal(await restores(), before, 'typing keeps normal macOS cursor hiding');
}

async function checkInkToolHistory(page) {
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?dev=1`);
  const button = name => page.getByRole('button', {name, exact:true});
  await button('Stift').click();
  const scene = page.locator('canvas.excalidraw__canvas.static').first();
  // Compare rendered regions at the pen, marker, held-pointer tail and gap.
  const read = () => scene.evaluate(async canvas => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const box = canvas.getBoundingClientRect();
    const sx = canvas.width / box.width, sy = canvas.height / box.height;
    const ctx = canvas.getContext('2d');
    return [[685,470], [800,545], [780,483], [742,511]].map(([x,y]) =>
      Array.from(ctx.getImageData(Math.round((x-box.left)*sx), Math.round((y-box.top)*sy),
        Math.ceil(12*sx), Math.ceil(16*sy)).data));
  });
  const blank = await read();
  for (const releaseFirst of [true, false]) {
    await button('Stift').click();
    await page.mouse.move(650,470);
    await page.mouse.down();
    await page.mouse.move(730,480,{steps:10});
    if (releaseFirst) await page.mouse.up();
    await page.keyboard.press('m');
    assert.equal(await button('Marker').getAttribute('aria-pressed'),'true');
    await page.mouse.move(830,495,{steps:10});
    if (!releaseFirst) await page.mouse.up();
    const pen = await read();
    assert.notDeepEqual(pen[0],blank[0],'The pen stroke is visible');
    assert.deepEqual(pen.slice(1),blank.slice(1),'The held pointer leaves no tail');
    await page.mouse.move(760,550);
    await page.mouse.down();
    await page.mouse.move(850,550,{steps:8});
    await page.mouse.up();
    const both = await read();
    assert.notDeepEqual(both[1],blank[1],'The separate marker is visible');
    assert.deepEqual([both[0],...both.slice(2)],[pen[0],...blank.slice(2)],'No ink connects the two strokes');
    for (const [action, expected] of [['Rückgängig',pen],['Rückgängig',blank],
      ['Wiederholen',pen],['Wiederholen',both]]) {
      await button(action).click();
      const actual = await read();
      assert.deepEqual(actual.map((pixels,i) => pixels.every((v,j) => v === expected[i][j])),
        [true,true,true,true], `${action}, pointer released before M: ${releaseFirst}, expected ${expected === blank ? 'empty canvas' : expected === pen ? 'pen' : 'both strokes'}`);
    }
    await button('Rückgängig').click();
    await button('Rückgängig').click();
  }
  // Re-selecting the active pen must leave its gesture alive until release.
  await button('Stift').click();
  await page.mouse.move(650,470);
  await page.mouse.down();
  await page.mouse.move(670,472,{steps:4});
  await page.keyboard.press('s');
  await page.mouse.move(730,480,{steps:8});
  await page.mouse.up();
  assert.notDeepEqual((await read())[0],blank[0],'The pen continues past the point of re-selection');
  await button('Rückgängig').click();
}

async function checkTwoFingerPlayerDrag(page, original, copy, positions) {
  const session = await page.context().newCDPSession(page);
  const contact = async (id, playerId) => {
    const target = page.locator(`[data-canvas-element-id="${playerId}"] .youtube-canvas-player__activation`);
    return target.evaluate((button, id) => {
      const box = button.getBoundingClientRect();
      const x = Math.round(box.left + 100), y = Math.round(box.top + 80);
      if (document.elementFromPoint(x, y) !== button) throw new Error('Touch contact misses the player');
      return {id, x, y};
    }, id);
  };
  const send = async (type, touchPoints) => {
    await session.send('Input.dispatchTouchEvent', {type, touchPoints});
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const shift = (point, dx, dy) => ({...point, x:point.x + dx, y:point.y + dy});
  const initial = await positions();
  const expected = (dx, dy) => initial.map((point, index) => index < 2 ? point : shift(point, dx, dy));
  try {
    await session.send('Emulation.setTouchEmulationEnabled', {enabled:true, maxTouchPoints:2});
    const first = await contact(1, copy.videoId);
    const mid = shift(first, 20, 10), end = shift(first, 60, 30);
    await send('touchStart', [first]);
    await send('touchMove', [mid]);
    assert.deepEqual(await positions(), expected(20, 10), 'First finger moves the copy and its note');
    const second = await contact(2, original.videoId);
    await send('touchStart', [mid, second]);
    const secondMoved = shift(second, -24, 12);
    await send('touchMove', [mid, secondMoved]);
    const afterSecond = await positions();
    await send('touchMove', [end, secondMoved]);
    const continued = await positions();
    await send('touchEnd', []);
    const released = await positions();
    await applyHistory(page, 'undo');
    assert.deepEqual({afterSecond, continued, released, undone: await positions()}, {
      afterSecond:expected(20, 10), continued:expected(60, 30), released:expected(60, 30), undone:initial,
    }, 'The first touch owns the entire player drag and its undo step');
  } finally {
    await session.send('Emulation.setTouchEmulationEnabled', {enabled:false});
    await session.detach();
  }
}

async function checkContextMenuTargets(page) {
  const button = name => page.getByRole('button', {name, exact:true});
  await page.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await button('Testinhalt').click();
  await button('Auswahl').click();
  await page.locator('.canvas-engine .excalidraw').focus();
  const rects = await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {value:async s => { window.menuCopy = s; }});
    const {api} = window.clipFixture;
    const state = api.getAppState();
    return api.getSceneElements().filter(e => e.type === 'rectangle').map(e => ({
      id:e.id, x:(e.x + 15 + state.scrollX) * state.zoom.value + state.offsetLeft,
      y:(e.y + 15 + state.scrollY) * state.zoom.value + state.offsetTop,
    }));
  });
  const sceneIds = () => page.evaluate(() => window.clipFixture.api.getSceneElements().map(e => e.id).sort());
  const selectedIds = () => page.evaluate(() => Object.keys(window.clipFixture.api.getAppState().selectedElementIds).sort());
  const select = ids => page.evaluate(ids => window.clipFixture.api.updateScene({appState:{
    selectedElementIds:Object.fromEntries(ids.map(id => [id, true])), selectedGroupIds:{}, editingGroupId:null,
  }}), ids);
  const menu = page.locator('.canvas-element-context-menu');
  const open = async rect => {
    await page.mouse.click(rect.x, rect.y, {button:'right'});
    await menu.waitFor();
  };
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const initial = await sceneIds();
  await open(rects[0]);
  await page.keyboard.press('ControlOrMeta+a');
  await settle();
  assert.deepEqual(await selectedIds(), initial);
  const closedAfterAll = !await menu.isVisible();
  await page.keyboard.press('Escape');
  await select([]);
  await open(rects[0]);
  await page.keyboard.press('Delete');
  await settle();
  const remaining = initial.filter(id => id !== rects[0].id);
  assert.deepEqual(await sceneIds(), remaining);
  const closedAfterDelete = !await menu.isVisible();
  await page.keyboard.press('Escape');

  // A different selection of the same size must invalidate the old menu too.
  await open(rects[1]);
  await select([rects[2].id]);
  await settle();
  const closedAfterReplacement = !await menu.isVisible();
  await page.keyboard.press('Escape');

  const pair = rects.slice(1, 3).map(e => e.id).sort();
  await select(pair);
  await open(rects[1]);
  assert.deepEqual(await selectedIds(), pair);
  await menu.getByRole('menuitem', {name:/Kopieren/}).click();
  await page.waitForFunction(() => window.menuCopy);
  assert.deepEqual(await page.evaluate(() => JSON.parse(window.menuCopy).elements.map(e => e.id).sort()), pair);
  assert.deepEqual(await sceneIds(), remaining);
  await open(rects[2]);
  assert.deepEqual(await selectedIds(), pair);
  await menu.getByRole('menuitem', {name:/Löschen/}).click();
  await settle();
  assert.deepEqual(await sceneIds(), remaining.filter(id => !pair.includes(id)));
  await applyHistory(page, 'undo');
  assert.deepEqual(await sceneIds(), remaining);
  assert.deepEqual({closedAfterAll, closedAfterDelete, closedAfterReplacement},
    {closedAfterAll:true, closedAfterDelete:true, closedAfterReplacement:true});
}

async function checkRotatedLineTarget(page) {
  await page.getByRole('button', {name:'Testinhalt', exact:true}).click();
  const textPoint = await page.evaluate(() => {
    const {api} = window.clipFixture;
    const note = api.getSceneElements().find(e => e.type === 'text');
    const state = api.getAppState();
    return {x:state.offsetLeft + (note.x + 12 + state.scrollX)*state.zoom.value,
      y:state.offsetTop + (note.y + 2.5*note.lineHeight*note.fontSize + state.scrollY)*state.zoom.value};
  });
  await page.mouse.dblclick(textPoint.x, textPoint.y);
  const editor = page.locator('textarea.excalidraw-wysiwyg');
  await page.waitForFunction(() => {
    const field = document.querySelector('textarea.excalidraw-wysiwyg');
    return field && document.activeElement === field
      && field.value.slice(field.selectionStart, field.selectionEnd).trim() === 'Describe the picture.';
  });
  await editor.press('Escape');
  const setup = await page.evaluate(() => {
    const {api} = window.clipFixture;
    const sheet = api.getSceneElements().find(e => e.type === 'rectangle');
    // A horizontal stroke drawn from right to left, then rotated around its centre.
    const line = {...sheet, type:'line', id:'backwards-line', x:300, y:250,
      width:120, height:0, angle:Math.PI / 2, points:[[0,0],[-120,0]],
      backgroundColor:'transparent', startArrowhead:null, endArrowhead:null, boundElements:null};
    api.updateScene({elements:[sheet,line], appState:{selectedElementIds:{}}});
    const state = api.getAppState();
    return {sheet:sheet.id, line:line.id, x:state.offsetLeft + (240 + state.scrollX)*state.zoom.value,
      y:state.offsetTop + (270 + state.scrollY)*state.zoom.value};
  });
  const selected = () => page.evaluate(() => Object.keys(window.clipFixture.api.getAppState().selectedElementIds));
  await page.mouse.click(setup.x, setup.y, {button:'right'});
  assert.deepEqual(await selected(), [setup.line], 'Right-click hits the rotated stroke above the sheet');
  await page.keyboard.press('Escape');
  await page.mouse.click(setup.x+20, setup.y, {button:'right'});
  assert.deepEqual(await selected(), [setup.sheet], 'A nearby click reaches the sheet');
}

async function checkRecoveryViewport(page) {
  // Pan after the draft has been handed to IndexedDB, before its transaction completes.
  const result = await page.evaluate(async () => {
    const {api, port} = window.clipFixture;
    const put = IDBObjectStore.prototype.put;
    let moved = false;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === 'canvas-snapshots' && !moved) {
        moved = true;
        api.updateScene({appState:{scrollX:api.getAppState().scrollX+90}});
      }
      return request;
    };
    try {
      await port.cacheRecoveryDraft();
      return {moved, error:null};
    } catch (error) {
      return {moved, error:error.message};
    } finally { IDBObjectStore.prototype.put = put; }
  });
  assert.equal(result.moved, true);
  assert.match(result.error ?? '', /inzwischen verändert/, 'A camera change during draft storage must prevent reload');
}

async function checkYouTubeNudgeHistory(page) {
  await page.route('https://www.youtube-nocookie.com/**', route => route.fulfill({
    contentType:'text/html', body:`<button onclick="this.textContent='OK'">Control</button>
      <script>window.commands=[];onmessage=event=>{const m=JSON.parse(event.data);
        if(m.event==='command')commands.push(m.func)};</script>`,
  }));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-player-history`);
  await page.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await page.getByRole('button', {name:'Testinhalt', exact:true}).click();
  await page.evaluate(() => window.clipFixture.port.placeYouTube({
    archiveMaterialPath:'material/links/fixture', title:'Testvideo',
    url:'https://www.youtube.com/watch?v=M7lc1UVf-VE', videoId:'M7lc1UVf-VE',
  }, {clientX:800, clientY:550}));
  const surface = page.locator('.youtube-canvas-player__activation');
  await surface.waitFor();
  const ids = await page.evaluate(async () => {
    const {api, port} = window.clipFixture;
    const elements = api.getSceneElements();
    const player = elements.find(e => e.customData?.materialKind === 'youtube');
    const text = elements.find(e => e.type === 'text');
    const note = {...text, x:player.x + 10, y:player.y + 10, groupIds:player.groupIds, version:text.version + 1};
    api.updateScene({elements:[player, note], appState:{selectedElementIds:{}, selectedGroupIds:{}, editingGroupId:null}});
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await port.flushPersistence();
    return [player.id, note.id];
  });
  await page.reload();
  await surface.waitFor();
  const positions = () => page.evaluate(ids => ids.map(id => {
    const {x, y} = window.clipFixture.api.getSceneElements().find(e => e.id === id);
    return [x, y];
  }), ids);
  const start = await positions();
  const offset = (dx, dy) => start.map(([x, y]) => [x + dx, y + dy]);
  const box = await surface.boundingBox();
  const beginDrag = async () => {
    await surface.evaluate(button => button.addEventListener('pointerdown', event => {
      button.dataset.pointerId = String(event.pointerId);
    }, {once:true}));
    await page.mouse.move(box.x + 390, box.y + 190);
    await page.mouse.down();
    await page.mouse.move(box.x + 410, box.y + 200, {steps:3});
    assert.deepEqual(await positions(), offset(20, 10));
  };
  // WebKit can deliver a zero-button capture loss both before a normal
  // release and while the primary button is still down.
  const loseCapture = () => surface.evaluate(button => button.dispatchEvent(new PointerEvent('lostpointercapture', {
    pointerId: Number(button.dataset.pointerId), pointerType: 'mouse', buttons: 0, bubbles: true,
  })));
  for (const reason of ['lostpointercapture', 'pressedMove', 'missingRelease', 'pointercancel', 'blur']) {
    await beginDrag();
    if (reason === 'blur') await page.evaluate(() => window.dispatchEvent(new FocusEvent('blur')));
    else if (reason === 'lostpointercapture') await surface.evaluate(button => button.releasePointerCapture(Number(button.dataset.pointerId)));
    else if (reason === 'pointercancel') await surface.evaluate(button => button.dispatchEvent(
      new PointerEvent('pointercancel', {pointerId: Number(button.dataset.pointerId), bubbles: true})));
    else await loseCapture();
    if (reason === 'missingRelease') await expect.poll(positions).toEqual(start);
    await page.mouse.move(box.x + 411, box.y + 200);
    assert.deepEqual(await positions(), start, reason + ' must restore both elements before mouseup');
    await page.mouse.up();
    assert.deepEqual(await positions(), start, reason + ' must restore the player and its note');
  }
  await beginDrag();
  await page.mouse.move(box.x + 430, box.y + 210, {steps:5});
  await loseCapture();
  await surface.evaluate(button => button.dispatchEvent(new PointerEvent('pointermove', {
    pointerId: Number(button.dataset.pointerId) + 1, buttons: 1, bubbles: true,
  })));
  await page.mouse.up();
  const dragged = offset(40, 20), nudged = offset(41, 20);
  assert.deepEqual(await positions(), dragged);
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await positions(), nudged);
  for (const [command, expected] of [['undo', dragged], ['undo', start], ['redo', dragged], ['redo', nudged]]) {
    await applyHistory(page, command);
    assert.deepEqual(await positions(), expected, command + ' must move both elements by exactly one step');
  }
  const provider = page.frameLocator('.youtube-canvas-player iframe');
  const commands = () => provider.locator('body').evaluate(() =>
    window.commands.filter(command => ['playVideo', 'pauseVideo'].includes(command)));
  assert.deepEqual(await commands(), [], 'Dragging must not play the video');
  await surface.click({position:{x:390, y:190}});
  await page.getByRole('button', {name:'Video pausieren oder verschieben'}).waitFor();
  await provider.getByRole('button', {name:'Control'}).click();
  await provider.getByRole('button', {name:'OK'}).waitFor();
  await surface.click({position:{x:390, y:80}});
  await page.getByRole('button', {name:'Video abspielen oder verschieben'}).waitFor();
  await expect.poll(commands, {timeout: 3000, message: 'Playback commands received by the provider'}).toEqual(['playVideo', 'pauseVideo']);
  assert.deepEqual(await positions(), nudged);
  await page.evaluate(() => window.clipFixture.port.flushPersistence());
  await page.reload();
  await surface.waitFor();
  assert.deepEqual(await positions(), nudged, 'Reload must preserve the player and its note together');
}

async function checkLockedTextFormatting(page) {
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const button = name => page.getByRole('button', {name, exact:true});
  const initialColor = '#246c59';
  const red = '#a84f4b';
  await page.goto(origin + '/src/live/clip.browser.html?lesson=lesson-start');
  await page.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await button('Testinhalt').click();
  const texts = await page.evaluate(async color => {
    const {api, port} = window.clipFixture;
    const elements = api.getSceneElements().filter(e => e.type === 'text').slice(0, 2)
      .map((e, i) => ({...e, locked:i === 0, strokeColor:color, version:e.version + 1}));
    api.updateScene({elements, appState:{selectedElementIds:{}}});
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await port.flushPersistence();
    return elements.map(({id, x, y}) => ({id, x, y}));
  }, initialColor);
  const loaded = page.waitForResponse(response => response.url().endsWith('/api/archive/lessons/lesson-start/board') && response.ok());
  await page.goto(origin + '/?dev=1');
  await loaded;
  const canvas = page.locator('.excalidraw').first();
  const format = page.getByRole('toolbar', { name: 'Textgestaltung' });
  const selectWithHand = async text => {
    await button('Hand').click();
    const box = await canvas.boundingBox();
    await page.mouse.click(box.x + text.x + 10, box.y + text.y + 10);
    await page.waitForFunction(() => document.querySelector('button[aria-label="Auswahl"]')?.getAttribute('aria-pressed') === 'true');
  };
  const makeRed = async () => {
    await expect(format).toBeVisible();
    await button('Textfarbe').click();
    await button('Textfarbe Rot').click();
  };
  const [locked, editable] = texts;
  await selectWithHand(locked);
  const offeredForLocked = await format.isVisible();
  if (offeredForLocked) await makeRed();
  await selectWithHand(editable);
  const boardUrl = origin + '/api/archive/lessons/lesson-start/board';
  const savedEditable = predicate => page.waitForResponse(response => {
    if (response.url() !== boardUrl || response.request().method() !== 'PUT' || !response.ok()) return false;
    const text = response.request().postDataJSON().elements.find(e => e.id === editable.id);
    return text && predicate(text);
  });
  await Promise.all([savedEditable(text => text.strokeColor === red), makeRed()]);
  const board = await (await page.request.get(boardUrl)).json();
  assert.deepEqual(texts.map(({id}) => {
    const text = board.elements.find(e => e.id === id && !e.isDeleted);
    return {locked:text.locked, color:text.strokeColor};
  }), [{locked:true, color:initialColor}, {locked:false, color:red}]);
  assert.equal(offeredForLocked, false, 'A selected locked text has no formatting action');

  // The engine lock shortcut can arrive between pressing and releasing a swatch.
  await button('Textfarbe').click();
  const swatch = await button('Textfarbe Gelb').boundingBox();
  await page.mouse.move(swatch.x + swatch.width / 2, swatch.y + swatch.height / 2);
  await page.mouse.down();
  await Promise.all([savedEditable(text => text.locked), page.keyboard.press('ControlOrMeta+Shift+l')]);
  await page.mouse.up();
  await page.getByRole('toolbar', {name:'Textgestaltung'}).waitFor({state:'detached'});
  // Switching lessons flushes any pending action from releasing the pointer.
  const nextLesson = page.locator('.lesson-link').filter({hasText:'lesson-actions-hover'});
  if (!await nextLesson.isVisible()) await button('Unterricht öffnen').click();
  await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/api/archive/lessons/lesson-actions-hover/board')),
    nextLesson.click(),
  ]);
  const afterLock = await (await page.request.get(boardUrl)).json();
  const finalText = afterLock.elements.find(e => e.id === editable.id);
  assert.deepEqual({locked:finalText.locked, color:finalText.strokeColor}, {locked:true, color:red});
}

async function checkLaserTextDoubleClick(page) {
  const button = name => page.getByRole('button', {name, exact: true});
  const failures = [];
  for (const kind of ['free', 'note']) {
    for (const activation of ['pinned', 'held']) {
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-start`);
      await page.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
      await button('Testinhalt').click();
      await button('Auswahl').click();
      if (kind === 'note') {
        await page.evaluate(() => window.clipFixture.port.placeInteractiveHtml({
          archiveMaterialPath: 'material/interaktiv/scroll-test', id: 'scroll-test', lessonId: 'lesson-start',
          entry: 'index.html', title: 'Scrolltest', defaultViewport: {width: 600, height: 448},
        }, {clientX: 700, clientY: 430}));
      }
      const {ids, point} = await page.evaluate(kind => {
        const {api} = window.clipFixture;
        const elements = api.getSceneElements();
        const text = elements.find(e => e.type === 'text');
        const sheet = elements.find(e => e.customData?.materialKind === 'interactive-html');
        const groupIds = sheet ? [`tafelraum-image-annotations:${sheet.id}`] : [];
        const note = sheet ? {...text, x: sheet.x + 30, y: sheet.y + 70, groupIds, version: text.version + 1} : text;
        api.updateScene({elements: sheet ? [{...sheet, groupIds, version: sheet.version + 1}, note] : [text],
          appState: {selectedElementIds: {}, selectedGroupIds: {}, editingGroupId: null}});
        const state = api.getAppState();
        return {ids: (kind === 'note' ? [sheet.id, text.id] : [text.id]).sort(),
          point: {x: state.offsetLeft + (note.x + state.scrollX + 10) * state.zoom.value,
            y: state.offsetTop + (note.y + state.scrollY + 10) * state.zoom.value}};
      }, kind);
      if (kind === 'note') await page.locator('[data-canvas-text-note]').waitFor();
      if (activation === 'held') await page.keyboard.down('y');
      else await button('Zeiger').click();
      await page.locator('.laser-surface').waitFor();
      await page.mouse.dblclick(1550, 800);
      assert.equal(await button('Zeiger').getAttribute('aria-pressed'), 'true', 'Empty space keeps the laser active');
      await page.mouse.dblclick(point.x, point.y);
      const actual = await page.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const state = window.clipFixture.api.getAppState();
        return {ids: Object.keys(state.selectedElementIds).sort(), laser: !!document.querySelector('.laser-surface'),
          editor: !!(state.editingTextElement || document.querySelector('dialog[open] textarea, textarea.excalidraw-wysiwyg')),
          tool: state.activeTool.type};
      });
      if (activation === 'held') await page.keyboard.up('y');
      try {
        assert.deepEqual(actual, {ids, laser: false, editor: false, tool: 'selection'});
      } catch (error) {
        failures.push(`${kind}/${activation}: ${error.message}`);
        continue;
      }
      await button(activation === 'held' ? 'Hand' : 'Auswahl').click();
      await page.mouse.dblclick(point.x, point.y);
      const editor = page.locator(kind === 'free' ? 'textarea.excalidraw-wysiwyg' : 'dialog[open] textarea');
      await editor.waitFor({timeout: 5000});
      assert.match(await editor.inputValue(), /Arbeitsblatt 1/);
      await editor.press('Escape');
      await editor.waitFor({state:'detached'});
      await button(activation === 'held' ? 'Hand' : 'Auswahl').click();
      await page.evaluate(() => {
        const {api} = window.clipFixture;
        api.updateScene({
          elements: api.getSceneElements().map(e => e.type === 'text' ? {...e, locked:true, version:e.version + 1} : e),
          appState: {selectedElementIds:{}, selectedGroupIds:{}},
        });
      });
      await page.mouse.dblclick(point.x, point.y);
      // The canvas dispatches Enter on the next frame when opening an annotation editor.
      const editingLocked = await page.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return !!(window.clipFixture.api.getAppState().editingTextElement
          || document.querySelector('dialog[open] textarea, textarea.excalidraw-wysiwyg'));
      });
      assert.equal(editingLocked, false, `Locked ${kind} must not open an editor after ${activation} laser use`);
      await page.evaluate(() => window.clipFixture.port.flushPersistence());
    }
  }
  assert.deepEqual(failures, [], 'Laser double-click must select without editing');
}

async function checkImageActionsAfterLeaving(page) {
  const button = name => page.getByRole('button',{name,exact:true});
  await button('Auswahl').click();
  for (const count of [1,2]) {
    await button('Testbild').click();
    await page.waitForFunction(count => window.clipFixture.api.getSceneElements().filter(e=>e.type==='image').length === count,count);
  }
  const [first,second] = await page.evaluate(() => {
    const {api} = window.clipFixture;
    const images = api.getSceneElements().filter(e=>e.type==='image').map((e,i)=>({
      ...e,x:150+i*550,y:180,width:320,height:220,version:e.version+1,
    }));
    api.updateScene({elements:images,appState:{selectedElementIds:{[images[0].id]:true},selectedGroupIds:{}}});
    const s=api.getAppState();
    return images.map(e=>({id:e.id,x:(e.x+100+s.scrollX)*s.zoom.value+s.offsetLeft,
      y:(e.y+100+s.scrollY)*s.zoom.value+s.offsetTop}));
  });
  const action = page.locator('.cover-tool');
  await page.mouse.move(first.x,first.y);
  await page.mouse.move(second.x,second.y);
  await button('Testbild').hover();
  await action.click();
  await page.waitForFunction(()=>window.clipFixture.api.getSceneElements().some(e=>e.customData?.role==='image-cover'));
  const coverTargets = () => page.evaluate(()=>window.clipFixture.api.getSceneElements()
    .filter(e=>!e.isDeleted && e.customData?.role==='image-cover').map(e=>e.customData.imageId));
  assert.deepEqual((await coverTargets()).map(id=>id===first.id?'A':id===second.id?'B':id), ['A'],
    'After leaving the canvas the visible action must cover only the selected image A');

  await page.mouse.click(second.x,second.y);
  await action.click();
  await page.waitForFunction(()=>window.clipFixture.api.getSceneElements().filter(e=>e.customData?.role==='image-cover').length===2);
  assert.deepEqual((await coverTargets()).sort(), [first.id,second.id].sort(), 'Selecting B covers only B');
  await page.evaluate(({first,second})=>{
    const {api}=window.clipFixture;
    api.updateScene({elements:api.getSceneElements().filter(e=>e.id!==second.id && e.customData?.imageId!==second.id),
      appState:{selectedElementIds:{[first.id]:true},selectedGroupIds:{}}});
  },{first,second});
  const frame = page.locator('.cover-hit');
  await frame.waitFor();
  const bounds = await frame.boundingBox();
  assert.ok(bounds.x < first.x && first.x < bounds.x+bounds.width, 'The surviving frame encloses A');
  await button('Bild zuschneiden').click();
  await page.getByRole('menuitem',{name:'Ränder trimmen',exact:true}).click();
  const crop = page.locator('.image-crop-selection-frame');
  await crop.waitFor();
  await expect(frame).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(crop).toHaveCount(0);
  await page.mouse.move(first.x,first.y);
  await expect(frame).toBeVisible();
  assert.deepEqual(await coverTargets(), [first.id], 'Cancelling trim preserves the cover');

  await button('Stift').click();
  assert.equal(await frame.count(),0,'Pen mode hides cover handles');
  await button('Auswahl').click();
  await page.mouse.click(first.x,first.y);
  await page.waitForFunction(()=>!window.clipFixture.api.getSceneElements().some(e=>e.customData?.role==='image-cover'));
  assert.deepEqual(await coverTargets(), [], 'Returning to selection reveals the surviving image');
}

async function checkResetTarget(page) {
  const asset={archiveMaterialPath:'material/interaktiv/scroll-test',id:'scroll-test',lessonId:'lesson-start',
    entry:'index.html',title:'Scrolltest',print:null,defaultViewport:{width:500,height:400}};
  const ids=[];
  for (const x of [430,1100]) {
    ids.push(await page.evaluate(async ({asset,x})=>{
      const {port,api}=window.clipFixture;
      await port.placeInteractiveHtml(asset,{clientX:x,clientY:440});
      return api.getSceneElements().filter(e=>e.customData?.interactiveHtmlId==='scroll-test').at(-1).id;
    },{asset,x}));
  }
  const input=id=>page.locator(`[data-canvas-element-id="${id}"]`).frameLocator('iframe').locator('input');
  const select=id=>page.evaluate(id=>window.clipFixture.api.updateScene({appState:{selectedElementIds:{[id]:true},selectedGroupIds:{}}}),id);
  await input(ids[0]).fill('Erste Antwort');
  await input(ids[1]).fill('Zweite Antwort');
  await select(ids[0]);
  const open=page.getByRole('button',{name:'Inhalte zurücksetzen',exact:true});
  await open.click();
  await page.keyboard.press('Escape');
  assert.equal(await input(ids[0]).inputValue(),'Erste Antwort');
  await open.click();
  await select(ids[1]);
  await page.getByRole('dialog').getByRole('button',{name:'Zurücksetzen',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('.interactive-reset-dialog'));
  await input(ids[0]).evaluate(el=>new Promise((resolve,reject)=>{
    const start=performance.now();
    function check(){if(el.value==='Anfang')resolve();else if(performance.now()-start>3000)reject(Error(el.value));else requestAnimationFrame(check);}
    check();
  }));
  assert.equal(await input(ids[1]).inputValue(),'Zweite Antwort');
}

async function checkVideoCoverHandle(page) {
  await page.getByRole('button',{name:'Testvideo',exact:true}).click();
  await page.evaluate(() => {
    const {api} = window.clipFixture;
    const video = api.getSceneElements().find(e => e.customData?.materialKind === 'video');
    api.updateScene({appState:{selectedElementIds:{[video.id]:true},selectedGroupIds:{}}});
  });
  await page.locator('.cover-tool').click();
  const grip = page.getByRole('button',{name:'Rechte Kante der Abdeckung ziehen',exact:true});
  await grip.waitFor();
  await page.locator('.cover-face').last().hover();
  await grip.hover();
  assert.ok(await grip.isVisible(), 'The cover grip must remain reachable as the pointer arrives');
}

async function checkArchiveFocusAfterGroup(page) {
  await page.getByRole('button', {name:'Testvideo', exact:true}).click();
  await page.getByRole('button', {name:'Testbild', exact:true}).click();
  await page.waitForFunction(() => window.clipFixture.api.getSceneElements().some(e => e.type === 'image'));
  await page.evaluate(() => {
    const {api} = window.clipFixture;
    const elements = api.getSceneElements();
    const video = elements.find(e => e.customData?.materialKind === 'video');
    const note = elements.find(e => e.type === 'text');
    const group = 'tafelraum-image-annotations:'+video.id;
    api.updateScene({elements:elements.map(e => e === video || e === note ? {...e, groupIds:[group], version:e.version+1} : e),
      appState:{selectedElementIds:{[video.id]:true,[note.id]:true}, selectedGroupIds:{[group]:true}}});
  });
  await page.locator('.video-material-quick-actions').waitFor();
  assert.ok(await page.evaluate(() => window.clipFixture.port.focusArchiveMaterial('image.png','Testbild.png')));
  await page.locator('.element-focus-layer').first().waitFor();
  assert.equal(await page.locator('.video-material-quick-actions').count(), 0, 'Focusing the image must remove the old video group actions');
  await page.keyboard.press('Escape');
}

async function checkTextToolbarResize(page) {
  const button = name => page.getByRole('button', {name, exact:true});
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const position = () => page.evaluate(() => {
    const {id, x, y} = window.clipFixture.api.getSceneElements().find(e => e.id === 'resize-text');
    return {id, x, y};
  });
  const reachable = locator => locator.evaluate(el => {
    const box = el.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return hit !== null && el.contains(hit);
  });
  const viewport = page.viewportSize();
  await page.setViewportSize({width:1600, height:950});
  await page.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await button('Lange Textbox').click();
  const original = await position();
  await expect(page.getByRole('toolbar', { name: 'Textgestaltung' })).toBeVisible();
  const grip = button('Formatleiste verschieben');
  // Initial layout can move the grip between a
  // bounding-box read and pointerdown. Wait for a stable, hittable target.
  await grip.evaluate(async element => {
    await document.fonts.ready;
    await Promise.all(element.closest('[role="toolbar"]').getAnimations().map(animation => animation.finished));
  });
  const palette = page.getByRole('toolbar', {name:'Textgestaltung'});
  // Resizing can move the canvas in the viewport. Its palette remains positioned within it.
  const placement = () => palette.evaluate(toolbar => {
    const box = toolbar.getBoundingClientRect();
    const canvas = toolbar.offsetParent.getBoundingClientRect();
    return {x: box.x - canvas.x, y: box.y - canvas.y, width: box.width, height: box.height};
  });
  const interrupt = async reason => {
    const before = await placement();
    await grip.evaluate(el => el.addEventListener('pointerdown', e => { el.dataset.pointer = String(e.pointerId); }, {once:true}));
    await grip.hover();
    await page.mouse.down();
    await page.mouse.move(750, 570, {steps:5});
    assert.notDeepEqual(await placement(), before);
    if (reason === 'blur') await page.evaluate(() => window.dispatchEvent(new FocusEvent('blur')));
    else if (reason === 'lostpointercapture') await grip.evaluate(el => el.releasePointerCapture(Number(el.dataset.pointer)));
    else await grip.dispatchEvent('pointercancel', {pointerId:Number(await grip.getAttribute('data-pointer'))});
    await page.mouse.move(740, 560);
    await page.mouse.up();
    await settle();
    assert.deepEqual(await placement(), before, reason);
  };
  await interrupt('pointercancel');
  assert.equal(await palette.and(page.locator('.is-detached')).count(), 0);
  await grip.hover();
  await page.mouse.down();
  await page.mouse.move(1550, 400, {steps:10});
  await page.mouse.up();
  await palette.and(page.locator('.is-detached')).waitFor();
  const detached = await placement();
  assert.equal(detached.height, 64, 'Single row of 48px controls with padding');
  assert.ok(detached.x > 850);
  await interrupt('blur');
  await interrupt('lostpointercapture');
  await page.setViewportSize({width:1700, height:950});
  await settle();
  assert.deepEqual(await placement(), detached, 'Keep a manually placed palette when it still fits');
  await page.setViewportSize({width:850, height:800});
  await settle();
  const color = button('Textfarbe');
  assert.deepEqual([await reachable(grip), await reachable(color)], [true, true], 'Grip and color trigger must remain reachable after shrinking');
  await color.click();
  const red = button('Textfarbe Rot');
  assert.ok(await reachable(red), 'Red swatch must be reachable without scrolling');
  await red.click();
  await page.waitForFunction(() => {
    const runs = window.clipFixture.api.getSceneElements().find(e => e.id === 'resize-text').customData.richText.runs;
    return runs.length && runs.every(run => run.style.color === '#a84f4b');
  });
  assert.deepEqual(await position(), original);
  await page.setViewportSize(viewport);
}

async function checkImageRotation(page) {
  const button = name => page.getByRole('button', { name, exact: true });
  await page.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await button('Testbild').click();
  await page.waitForFunction(() => window.clipFixture.api.getSceneElements().some(e => e.type === 'image'));
  await button('Drehbeispiel vorbereiten').click();
  const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await paint();
  const snapshot = () => page.evaluate(() => window.clipFixture.api.getSceneElements()
    .filter(e => e.type === 'image' || e.id === 'rotation-note')
    .map(({id, x, y, angle, width, height}) => ({id, x, y, angle, width, height})));
  const [image, note] = await snapshot();
  const controls = await page.evaluate(async () => {
    const { getImageControls } = await import('/src/canvas/image-selection-geometry.ts');
    const api = window.clipFixture.api;
    const elements = api.getSceneElements();
    const root = document.querySelector('.canvas-engine');
    const bounds = root.getBoundingClientRect();
    const image = elements.find(e => e.type === 'image');
    const selected = elements.filter(e => api.getAppState().selectedElementIds[e.id]);
    const { rotate } = getImageControls(image, selected, api.getAppState(), root);
    return { x: Math.round(bounds.left + rotate.x), y: Math.round(bounds.top + rotate.y) };
  });
  const preview = page.locator('.image-transform-preview');
  const angleDegrees = () => preview.evaluate(el => {
    const matrix = new DOMMatrix(getComputedStyle(el).transform);
    return Math.round(Math.atan2(matrix.b, matrix.a) * 180 / Math.PI * 100) / 100;
  });
  if (page.context().browser().browserType().name() === 'chromium') {
    const session = await page.context().newCDPSession(page);
    const send = async (type, touchPoints) => {
      await session.send('Input.dispatchTouchEvent', {type, touchPoints});
      await paint();
    };
    try {
      await session.send('Emulation.setTouchEmulationEnabled', {enabled:true, maxTouchPoints:2});
      const first = {...controls, id:1};
      const mid = {...first, x:first.x + 80};
      const second = {...controls, id:2};
      await send('touchStart', [first]);
      await send('touchMove', [mid]);
      const angle = await angleDegrees();
      assert.notEqual(angle, 13);
      await send('touchStart', [mid, second]);
      await send('touchMove', [mid, {...second, x:second.x - 60}]);
      assert.equal(await preview.count(), 1, 'A second touch must preserve the rotation preview');
      assert.equal(await angleDegrees(), angle, 'Another finger must not take over a rotation');
      await send('touchMove', [{...mid, x:mid.x + 50}, {...second, x:second.x - 60}]);
      assert.notEqual(await angleDegrees(), angle);
      await send('touchCancel', []);
      assert.equal(await preview.count(), 0);
      assert.deepEqual(await snapshot(), [image, note]);
    } finally {
      await session.send('Emulation.setTouchEmulationEnabled', {enabled:false});
      await session.detach();
    }
  }
  const start = async () => {
    await page.mouse.move(controls.x, controls.y);
    await page.evaluate(() => window.addEventListener('pointerdown', e => {
      window.rotationPointerId = e.pointerId;
    }, {capture: true, once: true}));
    await page.mouse.down();
    await preview.waitFor();
    assert.equal(await angleDegrees(), 13);
  };
  await page.keyboard.down('Shift');
  await start();
  await page.mouse.move(controls.x + 1, controls.y);
  await paint();
  const tiny = await angleDegrees();
  await page.mouse.up();
  await preview.waitFor({state:'hidden'});
  assert.deepEqual(await snapshot(), [image, note]);

  const turn = async () => {
    await start();
    const box = await preview.boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await page.mouse.move(cx - (controls.y - cy), cy + (controls.x - cx), {steps: 6});
    await paint();
    assert.equal(await angleDegrees(), 105);
  };
  for (const reason of ['pointercancel', 'lostpointercapture', 'blur']) {
    await turn();
    await page.evaluate(reason => {
      const pointerId = window.rotationPointerId;
      if (reason === 'lostpointercapture') document.querySelector('.canvas-engine').releasePointerCapture(pointerId);
      else if (reason === 'blur') window.dispatchEvent(new FocusEvent('blur'));
      else window.dispatchEvent(new PointerEvent('pointercancel', {pointerId}));
    }, reason);
    // Browsers deliver lostpointercapture before the next pointer event.
    await page.mouse.move(controls.x + 30, controls.y + 20);
    await paint();
    assert.equal(await preview.count(), 0, reason);
    await page.mouse.up();
    assert.deepEqual(await snapshot(), [image, note], reason);
  }

  await turn();
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('lostpointercapture', {pointerId: window.rotationPointerId + 1})));
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await preview.waitFor({state:'hidden'});
  const rotated = await snapshot();
  const delta = 92 * Math.PI / 180;
  const cx = image.x + image.width / 2, cy = image.y + image.height / 2;
  const dx = note.x + note.width / 2 - cx, dy = note.y + note.height / 2 - cy;
  const expected = [{...image, angle: image.angle + delta}, {...note, angle: note.angle + delta,
    x: cx + dx * Math.cos(delta) - dy * Math.sin(delta) - note.width / 2,
    y: cy + dx * Math.sin(delta) + dy * Math.cos(delta) - note.height / 2}];
  function checkGeometry(actual, target) {
    assert.equal(actual.length, target.length);
    for (const [i, element] of actual.entries()) {
      assert.equal(element.id, target[i].id);
      for (const key of ['angle', 'x', 'y', 'width', 'height']) {
        assert.ok(Math.abs(element[key] - target[i][key]) < 1e-6, element.id + ' ' + key);
      }
    }
  }
  checkGeometry(rotated, expected);
  await applyHistory(page, 'undo');
  checkGeometry(await snapshot(), [image, note]);
  await applyHistory(page, 'redo');
  checkGeometry(await snapshot(), expected);
  assert.equal(tiny, 13, 'Shift and one pixel must preserve the initial preview angle');
}

async function checkTwoFingerTextMove(page) {
  const button = name => page.getByRole('button', {name, exact:true});
  await page.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await button('Lange Textbox').click();
  await expect(page.getByRole('toolbar', { name: 'Textgestaltung' })).toBeVisible();
  await expect(button('Text verschieben')).toHaveCount(0);
  const surface = page.locator('canvas.excalidraw__canvas.interactive').first();
  const frame = page.locator('.text-box-selection__frame');
  const contact = id => frame.evaluate((el, id) => {
    const box = el.getBoundingClientRect();
    const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
    if (!document.elementFromPoint(x, y)?.matches('canvas.interactive')) throw new Error('Text is obscured');
    return {id, x, y};
  }, id);
  const position = () => page.evaluate(() => {
    const text = window.clipFixture.api.getSceneElements().find(e => e.id === 'resize-text' && !e.isDeleted);
    return text ? [text.x, text.y] : null;
  });
  const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const initial = await position();
  assert.ok(initial, 'The newly created text exists before the drag');
  const first = await contact(1);
  const mid = {...first, x:first.x + 50, y:first.y + 30};
  const end = {...first, x:first.x + 86, y:first.y + 50};
  const chromium = page.context().browser().browserType().name() === 'chromium';
  const session = chromium ? await page.context().newCDPSession(page) : null;
  // CDP drives real browser touch hit testing and releases all remaining points at touchEnd.
  // WebKit gets individual pointer events, including the second finger lifting before the first.
  const send = async (type, point, contacts) => {
    if (session) {
      await session.send('Input.dispatchTouchEvent', {type, touchPoints:contacts});
    } else if (point.id === first.id) {
      // WebKit requires a real active pointer for canvas capture.
      if (type !== 'touchEnd') await page.mouse.move(point.x, point.y);
      if (type === 'touchStart') await page.mouse.down();
      if (type === 'touchEnd') await page.mouse.up();
    } else {
      const event = {touchStart:'pointerdown', touchMove:'pointermove', touchEnd:'pointerup'}[type];
      await surface.dispatchEvent(event, {pointerType:'touch', pointerId:point.id, isPrimary:point.id === first.id,
        clientX:point.x, clientY:point.y, button:type === 'touchMove' ? -1 : 0, buttons:type === 'touchEnd' ? 0 : 1});
    }
    await paint();
  };
  try {
    if (session) await session.send('Emulation.setTouchEmulationEnabled', {enabled:true, maxTouchPoints:2});
    await send('touchStart', first, [first]);
    await send('touchMove', mid, [mid]);
    const preview = await position();
    const second = await contact(2);
    const stray = {...second, x:second.x - 26, y:second.y + 14};
    await send('touchStart', second, [mid, second]);
    await send('touchMove', stray, [mid, stray]);
    if (!session) await send('touchEnd', stray, []);
    const afterSecond = await position();
    await send('touchMove', end, [end, stray]);
    const continued = await position();
    await send('touchEnd', end, []);
    const released = await position();
    await applyHistory(page, 'undo');
    const undone = await position();
    await applyHistory(page, 'redo');
    const redone = await position();
    const middle = [initial[0] + 50, initial[1] + 30], target = [initial[0] + 86, initial[1] + 50];
    assert.deepEqual({preview, afterSecond, continued, released, undone, redone},
      {preview:middle, afterSecond:middle, continued:target, released:target, undone:initial, redone:target},
      'The first finger owns the entire text move and its single undo step');
  } finally {
    if (session) {
      await session.send('Emulation.setTouchEmulationEnabled', {enabled:false});
      await session.detach();
    }
  }
}

async function checkTextMoveHistory(page) {
  const button = name => page.getByRole('button', { name, exact: true });
  await page.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await button('Lange Textbox').click();
  await expect(page.getByRole('toolbar', { name: 'Textgestaltung' })).toBeVisible();
  await expect(button('Text verschieben')).toHaveCount(0);
  const surface = page.locator('canvas.excalidraw__canvas.interactive').first();
  const frame = page.locator('.text-box-selection__frame');
  const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const snapshot = () => page.evaluate(() => {
    const text = window.clipFixture.api.getSceneElements().find(e => e.id === 'resize-text' && !e.isDeleted);
    return text ? { id: text.id, x: text.x, y: text.y, width: text.width,
      text: text.originalText, richText: text.customData.richText } : null;
  });
  const drag = async (dx, dy, cancel) => {
    const box = await frame.boundingBox();
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height / 2);
    await surface.evaluate(el => window.addEventListener('pointerdown', e => {
      el.dataset.testPointerId = String(e.pointerId);
    }, { once: true, capture: true }));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy);
    await paint();
    const preview = await snapshot();
    if (cancel === 'blur') await page.evaluate(() => window.dispatchEvent(new FocusEvent('blur')));
    else if (cancel) await surface.dispatchEvent('pointercancel', { pointerId: Number(await surface.getAttribute('data-test-pointer-id')) });
    await page.mouse.up();
    await paint();
    return preview;
  };
  const initial = await snapshot();
  const tinyPreview = await drag(1, 0);
  const afterTap = await snapshot();
  for (const reason of ['pointercancel', 'blur']) {
    const preview = await drag(24, 12, reason);
    assert.deepEqual(preview, { ...afterTap, x: afterTap.x + 24, y: afterTap.y + 12 });
    assert.deepEqual(await snapshot(), afterTap, reason + ' must restore the text at the start of this drag');
  }
  const afterCancel = await snapshot();
  await drag(40, 24);
  const moved = await snapshot();
  await applyHistory(page, 'undo');
  const undone = await snapshot();
  await applyHistory(page, 'redo');
  const redone = await snapshot();
  const target = { ...afterCancel, x: afterCancel.x + 40, y: afterCancel.y + 24 };
  assert.deepEqual({ tinyPreview, afterTap, moved, undone, redone },
    { tinyPreview: initial, afterTap: initial, moved: target, undone: afterCancel, redone: target },
    'A subthreshold gesture must leave the note still and one real move must have one history step');

  // The textarea and the reconciled source describe the same new glyphs.
  // Resetting canvas.width clears the preview even when its size is unchanged.
  const box = await frame.boundingBox();
  await page.mouse.dblclick(box.x + 30, box.y + 16);
  const editor = page.locator('textarea.excalidraw-wysiwyg');
  await expect(editor).toBeFocused();
  await editor.evaluate(field => field.setSelectionRange(field.value.length, field.value.length));
  await paint();
  const preview = page.locator('canvas.rich-text-live-preview');
  await expect(preview).toBeVisible();
  const resets = await preview.evaluateHandle(canvas => {
    let count = 0;
    const observer = new MutationObserver(records => count += records.length);
    observer.observe(canvas, { attributes: true, attributeFilter: ['width'] });
    return () => { observer.disconnect(); return count; };
  });
  await page.keyboard.press('x');
  await expect.poll(async () => (await snapshot()).richText.text).toBe(target.text + 'x');
  await paint();
  assert.equal(await resets.evaluate(stop => stop()), 1,
    'One new character paints the live preview once, including after scene reconciliation');
  await editor.press('Escape');
}

async function createCoveredTestImage(page) {
  const button = name => page.getByRole('button', { name, exact: true });
  await page.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await button('Testbild').click();
  await page.waitForFunction(() => window.clipFixture.api.getSceneElements().some(e => e.customData?.sourceFileName === 'Testbild.png'));
  await button('Auswahl').click();
  await page.mouse.click(330, 310);
  await button('Abdecken').click();
  await button('Objekt aufdecken').waitFor();
  return page.evaluate(() => {
    const elements = window.clipFixture.api.getSceneElements();
    const image = elements.find(e => e.customData?.sourceFileName === 'Testbild.png');
    const cover = elements.find(e => e.customData?.role === 'image-cover' && e.customData.imageId === image.id);
    return [image.id, cover.id];
  });
}

async function checkCoverGripHistory(page) {
  const button = name => page.getByRole('button', { name, exact: true });
  const drag = async (control, dx, beforeRelease) => {
    const box = await control.boundingBox();
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height / 2);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 5 });
    await beforeRelease?.();
    await page.mouse.up();
  };
  const ids = await createCoveredTestImage(page);
  const snapshot = () => page.evaluate(([imageId, coverId]) => {
    const elements = window.clipFixture.api.getSceneElements();
    const image = elements.find(e => e.id === imageId);
    const cover = elements.find(e => e.id === coverId && !e.isDeleted);
    return {
      image: { id: image.id, x: image.x, y: image.y, width: image.width, height: image.height },
      cover: cover ? { id: cover.id, rect: cover.customData.coverRect, x: cover.x, y: cover.y,
        width: cover.width, height: cover.height } : null,
    };
  }, ids);
  const full = await snapshot();
  assert.equal(full.cover.rect.width, 1);
  await page.locator('.cover-face').hover();
  await drag(button('Rechte Kante der Abdeckung ziehen'), -32, async () => {
    assert.ok((await snapshot()).cover.rect.width < 1);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  });
  assert.deepEqual(await snapshot(), full, 'Window blur must discard a cover resize even after a late pointerup');
  await page.locator('.cover-face').hover();
  await drag(button('Rechte Kante der Abdeckung ziehen'), -64);
  const partial = await snapshot();
  assert.ok(Math.abs(partial.cover.rect.width - 0.9) < 1e-8);
  assert.deepEqual(partial.image, full.image);
  await applyHistory(page, 'undo');
  const resizedUndo = await snapshot();
  await applyHistory(page, 'redo');
  const resizedRedo = await snapshot();

  // Undo can also restore selection. Explicitly select the same image for the next gesture.
  await page.evaluate(id => window.clipFixture.api.updateScene({
    appState: { selectedElementIds: { [id]: true }, selectedGroupIds: {} },
  }), ids[0]);
  const surface = button('Objekt aufdecken');
  await surface.waitFor();
  await surface.evaluate(el => el.addEventListener('pointerdown', event => {
    el.dataset.testPointerId = String(event.pointerId);
  }, { once: true }));
  await drag(surface, 32, async () => {
    assert.ok((await snapshot()).cover.rect.x > partial.cover.rect.x);
    await surface.dispatchEvent('pointercancel', { pointerId: Number(await surface.getAttribute('data-test-pointer-id')) });
  });
  assert.deepEqual(await snapshot(), partial, 'Cancelling a partial cover move must restore its geometry');
  await drag(surface, 32);
  const moved = await snapshot();
  assert.deepEqual(moved.image, full.image);
  assert.ok(Math.abs(moved.cover.rect.x - partial.cover.rect.x - 0.05) < 1e-8);
  assert.deepEqual({ ...moved.cover.rect, x: partial.cover.rect.x }, partial.cover.rect);
  await applyHistory(page, 'undo');
  const movedUndo = await snapshot();
  await applyHistory(page, 'redo');
  const movedRedo = await snapshot();
  assert.deepEqual({ resizedUndo, resizedRedo, movedUndo, movedRedo },
    { resizedUndo: full, resizedRedo: partial, movedUndo: partial, movedRedo: moved },
    'Each cover gesture must have one history step, preserving the cover ID and the image geometry');
}

async function checkCoveredPlayerCopy(page, copiedIds, positions) {
  await page.evaluate(id => window.clipFixture.api.updateScene({
    appState: {selectedElementIds: {[id]: true}, selectedGroupIds: {}},
  }), copiedIds.videoId);
  await page.locator('.cover-tool[aria-label="Abdecken"]').click();
  const surface = page.getByRole('button', {name:'Objekt aufdecken', exact:true});
  await surface.waitFor({timeout:5000});
  const before = await positions();
  const box = await surface.boundingBox();
  await page.mouse.move(box.x + 100, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + 110, {steps: 5});
  await page.mouse.up();
  const moved = await positions();
  assert.deepEqual(moved.slice(0, 2), before.slice(0, 2));
  assert.notDeepEqual(moved[2], before[2]);
  assert.deepEqual(moved.slice(2), before.slice(2).map(p => ({x:p.x + 60, y:p.y + 30})),
    'The pasted note must move with the covered copy');
  await applyHistory(page, 'undo');
  assert.deepEqual(await positions(), before);
  await applyHistory(page, 'redo');
  assert.deepEqual(await positions(), moved);
}

async function checkCoveredImageMoveHistory(page) {
  const ids = await createCoveredTestImage(page);
  const snapshot = () => page.evaluate(ids => ids.map(id => {
    const element = window.clipFixture.api.getSceneElements().find(e => e.id === id && !e.isDeleted);
    return element ? { id, x: element.x, y: element.y } : null;
  }), ids);
  const before = await snapshot();
  const surface = page.getByRole('button', { name: 'Objekt aufdecken', exact: true });
  const box = await surface.boundingBox();
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  for (const reason of ['pointercancel', 'blur']) {
    await surface.evaluate(el => el.addEventListener('pointerdown', event => {
      el.dataset.testPointerId = String(event.pointerId);
    }, { once: true }));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 24, y + 12, { steps: 3 });
    assert.notDeepEqual(await snapshot(), before, 'The interrupted drag must have produced a preview');
    if (reason === 'blur') await page.evaluate(() => window.dispatchEvent(new FocusEvent('blur')));
    else await surface.dispatchEvent('pointercancel', { pointerId: Number(await surface.getAttribute('data-test-pointer-id')) });
    await page.mouse.up();
    assert.deepEqual(await snapshot(), before, reason + ' must restore both original positions');
  }
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 30, { steps: 5 });
  await page.mouse.up();
  const moved = await snapshot();
  const zoom = await page.evaluate(() => window.clipFixture.api.getAppState().zoom.value);
  for (const index of [0, 1]) {
    assert.equal(moved[index].id, before[index].id);
    assert.ok(Math.abs((moved[index].x - before[index].x) * zoom - 60) < 0.01);
    assert.ok(Math.abs((moved[index].y - before[index].y) * zoom - 30) < 0.01);
  }
  await applyHistory(page, 'undo');
  assert.deepEqual(await snapshot(), before, 'One Undo must restore the image and its original cover together');
  await applyHistory(page, 'redo');
  assert.deepEqual(await snapshot(), moved, 'One Redo must move the same image and cover together');

  // Drive the two pointer lifetimes independently, including the second finger's early release.
  const touchBox = await surface.boundingBox();
  const touchX = Math.round(touchBox.x + touchBox.width / 2);
  const touchY = Math.round(touchBox.y + touchBox.height / 2);
  const touch = (type, pointerId, dx) => surface.dispatchEvent(type, {
    pointerType: 'touch', pointerId, isPrimary: pointerId === 11,
    clientX: touchX + dx, clientY: touchY, button: type === 'pointermove' ? -1 : 0,
    buttons: type === 'pointerup' ? 0 : 1,
  });
  const shifted = dx => moved.map(point => ({ ...point, x: point.x + dx / zoom }));
  await touch('pointerdown', 11, 0);
  await touch('pointermove', 11, 20);
  assert.deepEqual(await snapshot(), shifted(20), 'First contact starts moving image and cover');
  await touch('pointerdown', 12, 45);
  await touch('pointermove', 11, 35);
  assert.deepEqual(await snapshot(), shifted(35), 'First contact keeps moving while the second touches');
  await touch('pointerup', 12, 45);
  assert.deepEqual(await snapshot(), shifted(35), 'Releasing the second contact preserves the preview');
  await touch('pointermove', 11, 60);
  await touch('pointerup', 11, 60);
  assert.deepEqual(await snapshot(), shifted(60), 'First contact finishes the entire drag');
  await applyHistory(page, 'undo');
  assert.deepEqual(await snapshot(), moved, 'One Undo restores both elements to their pre-touch positions');
}

async function checkRapidImageCovers(page) {
  // Install before loading the fixture so the app and animation frames share one clock.
  await page.clock.install();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-rapid-covers`);
  await page.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  const button = name => page.getByRole('button', { name, exact: true });
  const imageIds = () => page.evaluate(() => window.clipFixture.api.getSceneElements()
    .filter(e => e.type === 'image' && !e.isDeleted).map(e => e.id));
  const initialIds = await imageIds();
  await button('Testbild').click();
  await page.waitForFunction(count => window.clipFixture.api.getSceneElements()
    .filter(e => e.type === 'image' && !e.isDeleted).length === count, initialIds.length + 1);
  await button('Testbild').click();
  await page.waitForFunction(count => window.clipFixture.api.getSceneElements()
    .filter(e => e.type === 'image' && !e.isDeleted).length === count, initialIds.length + 2);
  const ids = (await imageIds()).filter(id => !initialIds.includes(id));
  await button('Auswahl').click();

  const selectImage = id => page.evaluate(async id => {
    window.clipFixture.api.updateScene({ appState: { selectedElementIds: { [id]: true }, selectedGroupIds: {} } });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, id);
  const covers = () => page.evaluate(ids => ids.map(id => window.clipFixture.api.getSceneElements()
    .filter(e => !e.isDeleted && e.customData?.role === 'image-cover' && e.customData.imageId === id)
    .map(e => e.id)), ids);

  for (const reducedMotion of ['no-preference', 'reduce']) {
    await page.emulateMedia({ reducedMotion });
    await selectImage(ids[0]);
    const add = page.locator('.cover-tool[aria-label="Abdecken"]');
    if (reducedMotion === 'no-preference') {
      // Hold the sweep open across browser round trips, even on a busy runner.
      await add.hover();
      const now = await page.evaluate(() => Date.now());
      await page.clock.pauseAt(new Date(now + 1000));
      await add.dispatchEvent('click');
      await page.evaluate(id => window.clipFixture.api.updateScene({
        appState: { selectedElementIds: { [id]: true }, selectedGroupIds: {} },
      }), ids[1]);
      await page.clock.runFor(64);
      assert.equal((await covers())[0].length, 0);
      await add.dispatchEvent('click');
      await expect(page.locator('.image-cover-feedback-frame.is-added')).toHaveCount(2);
      await page.clock.resume();
    } else {
      await add.click();
      await selectImage(ids[1]);
      await add.dispatchEvent('click');
    }
    await page.locator('.image-cover-feedback-frame').first().waitFor({ state: 'hidden' });
    const covered = await covers();
    assert.deepEqual(covered.map(list => list.length), [1, 1], 'Both cover commands must commit once');
    await expect(page.locator(".jade-layer .jade-mask:not(.leaving)")).toHaveCount(2);
    await selectImage(ids[0]);
    await button('Aufdecken').click();
    assert.deepEqual(await covers(), [[], covered[1]], 'Revealing the first image must preserve the second cover');
    await selectImage(ids[1]);
    await button('Aufdecken').click();
    await page.locator('.image-cover-feedback-frame').first().waitFor({ state: 'hidden' });
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });
}

async function checkArrangementMove(page) {
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-arrangement`);
  await page.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await page.getByRole('button', {name:'Testinhalt', exact:true}).click();
  const ids = await createCoveredTestImage(page);
  await page.getByRole('button', {name:'Testbild', exact:true}).click();
  await page.waitForFunction(() => window.clipFixture.api.getSceneElements().filter(e => e.type === 'image').length === 2);
  await page.getByRole('button', {name:'Auswahl', exact:true}).click();
  await page.evaluate(async ids => {
    const {api, port} = window.clipFixture;
    const elements = api.getSceneElements();
    const images = elements.filter(e => ids.includes(e.id) || e.type === 'image');
    const texts = elements.filter(e => e.type === 'text').slice(0, 2);
    api.updateScene({
      elements: [...images.map(e => ({...e, x:ids.includes(e.id) ? 160 : 900, y:100, version:e.version+1})),
        ...texts.map((e,i) => ({...e, x:200+i*700, y:610, version:e.version+1}))],
      appState:{selectedElementIds:{},selectedGroupIds:{},scrollX:0,scrollY:0,zoom:{value:1}},
    });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await port.flushPersistence();
  }, ids);
  await page.reload();
  await page.waitForFunction(() => window.clipFixture?.port?.initialScene.ready);
  await page.getByRole('button', {name:'Auswahl', exact:true}).click();
  const positions = () => page.evaluate(() => window.clipFixture.api.getSceneElements().map(e => [e.id,e.x,e.y]));
  const initial = await positions();
  const selectedIds = () => page.evaluate(() => Object.keys(window.clipFixture.api.getAppState().selectedElementIds));
  const handles = page.locator('.text-box-selection');
  const interactive = page.locator('.canvas-engine canvas.interactive').first();
  // Stop over exactly one text before continuing across the gap to the second.
  await page.mouse.move(110, 650);
  await page.mouse.down();
  await page.mouse.move(600, 900);
  await expect.poll(selectedIds).toHaveLength(1);
  await expect(interactive).toHaveCSS('opacity', '1');
  await expect(handles).toHaveCount(0);
  await page.mouse.move(1620, 900);
  await expect.poll(selectedIds).toHaveLength(2);
  await page.mouse.up();
  await expect(handles).toHaveCount(0);
  // Empty space inside the former shared box must start another marquee.
  await dragCanvas(page, 650, 680, 900, 200);
  await expect.poll(selectedIds).toHaveLength(1);
  await expect(handles).toHaveCount(1);
  assert.deepEqual(await positions(), initial);
  for (const [label, textsOnly, x, y] of [
    ['texts', true, 240, 705],
    ['image', false, 1100, 300],
    ['covered image', false, 350, 300],
  ]) {
    const top = textsOnly ? 650 : 120;
    await page.mouse.click(1700,900);
    await dragCanvas(page, 110,top,1510,900-top);
    const selected = await page.evaluate(() => Object.keys(window.clipFixture.api.getAppState().selectedElementIds));
    assert.equal(selected.length, textsOnly ? 2 : 5, label);
    await dragCanvas(page, x,y,40,20);
    const expected = initial.map(([id,x,y]) => textsOnly && y<610 ? [id,x,y] : [id,x+40,y+20]);
    assert.deepEqual(await positions(),expected,label);
    await applyHistory(page,'undo');
    assert.deepEqual(await positions(),initial);
  }
  await applyHistory(page, 'redo');
  const moved = initial.map(([id,x,y]) => [id,x+40,y+20]);
  assert.deepEqual(await positions(), moved);
  await page.evaluate(() => window.clipFixture.port.flushPersistence());
  await page.reload();
  await page.waitForFunction(() => window.clipFixture?.port?.initialScene.ready);
  assert.deepEqual(await positions(), moved, 'The entire arrangement survives reload');
}

let browser;
try {
  await server.listen();
  browser = await playwright[process.argv[2] ?? 'chromium'].launch();
  const arrangementPage = await browser.newPage({viewport:{width:1920,height:1050}});
  await checkArrangementMove(arrangementPage);
  await arrangementPage.close();
  const inkPage = await browser.newPage({viewport:{width:1800, height:1000}});
  await checkDrawingCursors(inkPage);
  await checkToolCursor(inkPage);
  await checkInkPersistence(inkPage);
  await checkInkLessonSwitch(inkPage);
  await checkInkRecovery(inkPage);
  await checkInkToolHistory(inkPage);
  await inkPage.close();
  const playerPage = await browser.newPage({viewport:{width:1800, height:1000}});
  await checkYouTubeNudgeHistory(playerPage);
  await playerPage.close();
  // An idle second page can intercept WebKit clicks in the player fixture.
  const targetPage = await browser.newPage({viewport:{width:1920,height:1050}});
  await checkLockedTextFormatting(targetPage);
  await checkLaserTextDoubleClick(targetPage);
  await targetPage.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-actions-hover`);
  await targetPage.waitForFunction(()=>window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await checkImageActionsAfterLeaving(targetPage);
  await targetPage.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-start`);
  await targetPage.waitForFunction(()=>window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await checkResetTarget(targetPage);
  await targetPage.evaluate(()=>window.clipFixture.api.updateScene({elements:[]}));
  await targetPage.evaluate(()=>window.clipFixture.port.flushPersistence());
  await checkSpacePanCursor(targetPage);
  await targetPage.close();
  const historyPage = await browser.newPage({ viewport: { width: 1920, height: 1050 } });
  await historyPage.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-toolbar-resize`);
  await checkTextToolbarResize(historyPage);
  await historyPage.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-text-format&mixedText&paragraphText`);
  await checkCanvasControlTargets(historyPage, { expect, applyHistory });
  await historyPage.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-rotation`);
  await checkImageRotation(historyPage);
  await historyPage.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-text-move&mixedText`);
  await checkTextMoveHistory(historyPage);
  await historyPage.evaluate(() => window.clipFixture.port.flushPersistence());
  await historyPage.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-text-touch&mixedText`);
  await checkTwoFingerTextMove(historyPage);
  await historyPage.evaluate(() => window.clipFixture.port.flushPersistence());
  await historyPage.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-move-history`);
  await checkCoveredImageMoveHistory(historyPage);
  await historyPage.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-grip-history`);
  await checkCoverGripHistory(historyPage);
  await historyPage.close();
  const menuPage = await browser.newPage({ viewport: { width: 1920, height: 1050 } });
  await menuPage.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-menu-targets`);
  await checkContextMenuTargets(menuPage);
  await checkRotatedLineTarget(menuPage);
  await menuPage.getByRole('button',{name:'Testinhalt',exact:true}).click();
  await checkVideoCoverHandle(menuPage);
  await menuPage.getByRole('button',{name:'Testinhalt',exact:true}).click();
  await checkArchiveFocusAfterGroup(menuPage);
  const engine = menuPage.locator('.canvas-engine');
  await menuPage.locator('.canvas-engine .excalidraw').focus();
  await menuPage.keyboard.down('Space');
  assert.match(await engine.getAttribute('class'), /is-pan-cursor-ready/);
  await menuPage.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.doesNotMatch(await engine.getAttribute('class'), /is-pan-cursor-ready/);
  await menuPage.keyboard.up('Space');
  await checkRecoveryViewport(menuPage);
  await menuPage.close();
  const page = await browser.newPage({viewport: {width: 1920, height: 1050}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const button = name => page.getByRole('button', {name, exact: true});
  // Hold the dialog boundary so both browsers can inspect the pending action.
  await page.route('**/src/canvas/image-print.ts', route => route.fulfill({
    contentType: 'application/javascript',
    body: `
      export * from '/src/canvas/image-print.ts?real';
      export function openImagePrintDialog() {
        return new Promise(resolve => { window.finishPrint = resolve; });
      }`,
  }));
  await page.route('**/src/canvas/image-dimensions.ts', route => route.fulfill({
    contentType: 'application/javascript',
    body: `
      import { loadImageDimensions as measure } from '/src/canvas/image-dimensions.ts?real';
      export async function loadImageDimensions(url) {
        const size = await measure(url);
        if (window.delayCropMeasurement) {
          window.delayCropMeasurement = false;
          await new Promise(resolve => { window.finishCropMeasurement = resolve; });
        }
        return size;
      }`,
  }));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-start`);
  await page.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await button('Testbild').click();
  await page.waitForFunction(() => window.clipFixture.api.getSceneElements().some(e => e.type === 'image' && e.customData?.sourceFileName === 'Testbild.png'));
  await button('Auswahl').click();
  await page.mouse.click(330,310);
  // The untrimmed photo permits perspective corrections before the fixed crop tests below.
  await page.route('**/api/document-image/status', route => route.fulfill({ json: { configured: true } }), { times: 1 });
  const photo = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 427;
    return canvas.toDataURL();
  });
  await page.route('**/api/document-image/process', route => route.fulfill({ json: {
    dataURL: photo, width: 640, height: 427, rect: {x:.1,y:.1,width:.8,height:.8}, uncertain:false,
  } }), { times: 1 });
  await button('Bild verbessern').click();
  const corner = page.locator('.document-image-handle').first();
  const position = () => corner.evaluate(el => [el.style.left, el.style.top]);
  await expect.poll(position).toEqual(['10%', '10%']);
  for (const reason of ['blur', 'pointercancel', 'lostpointercapture', 'release']) {
    const box = await corner.boundingBox();
    const before = await position();
    await corner.evaluate(el => el.addEventListener('pointerdown', e => { el.dataset.pointer = e.pointerId; }, {once:true}));
    await page.mouse.move(box.x + box.width/2, box.y + box.height/2);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + 60, {steps:4});
    const moved = await position();
    assert.notDeepEqual(moved, before);
    if (reason === 'blur') await page.evaluate(() => window.dispatchEvent(new FocusEvent('blur')));
    if (reason === 'pointercancel') await corner.dispatchEvent('pointercancel', {pointerId:Number(await corner.getAttribute('data-pointer'))});
    if (reason === 'lostpointercapture') {
      await corner.evaluate(el => el.releasePointerCapture(Number(el.dataset.pointer)));
      await page.mouse.move(box.x + 61, box.y + 61);
    }
    await page.mouse.up();
    await expect.poll(position, {message:reason}).toEqual(reason === 'release' ? moved : before);
  }
  await button('Abbrechen').click();
  await corner.waitFor({state:'hidden'});
  const cropFrame = page.locator('.image-crop-selection-frame');
  const startCrop = async mode => {
    await button('Bild zuschneiden').click();
    await page.getByRole('menuitem', {name:mode, exact:true}).click();
  };
  await button('Bild zuschneiden').waitFor();
  await button('Material drucken').click();
  const preparing = button('Druck wird vorbereitet');
  await preparing.waitFor();
  assert.equal(await preparing.isDisabled(), true);
  assert.equal(await preparing.getAttribute('aria-busy'), 'true');
  await page.waitForFunction(() => typeof window.finishPrint === 'function');
  await page.evaluate(() => window.finishPrint());
  await button('Material drucken').waitFor();
  assert.equal(await button('Material drucken').isEnabled(), true);
  await page.evaluate(() => { window.delayCropMeasurement = true; });
  await startCrop('Ausschnitt wählen');
  await page.waitForFunction(() => typeof window.finishCropMeasurement === 'function');
  await page.keyboard.press('Escape');
  // Escape can deselect the sheet. Choose the same sheet again while the old
  // measurement is still pending, as when returning to move the worksheet.
  await page.mouse.click(330,310);
  await button('Bild zuschneiden').waitFor();
  await page.evaluate(async () => {
    await window.finishCropMeasurement();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  assert.equal(await cropFrame.count(), 0, 'Reselecting the sheet after Escape must not reopen the crop editor');
  await startCrop('Ränder trimmen');
  await cropFrame.waitFor();
  const readImage = () => page.evaluate(() => {
    const image = window.clipFixture.api.getSceneElements().find(e => e.customData?.sourceFileName === 'Testbild.png');
    return { x: image.x, width: image.width, crop: image.crop };
  });
  const beforeTrim = await readImage();
  const west = await cropFrame.locator('.is-west').boundingBox();
  await page.mouse.click(west.x + west.width / 2 + 5, west.y + west.height / 2);
  const afterClick = await readImage();
  const previewLeft = await cropFrame.locator('.image-crop-selection-window').evaluate(el => el.style.left);
  const east = await cropFrame.locator('.is-east').boundingBox();
  const rightX = east.x + east.width / 2;
  const rightY = east.y + east.height / 2;
  await page.mouse.move(rightX, rightY);
  await page.mouse.down({button:'right'});
  await page.mouse.move(rightX - 25, rightY);
  await page.mouse.up({button:'right'});
  assert.deepEqual(await readImage(), beforeTrim, 'A secondary-button drag must not trim the image');
  await page.mouse.move(rightX, rightY);
  await page.mouse.down();
  await page.mouse.move(rightX - 25, rightY, { steps: 5 });
  await page.mouse.up();
  const trimmed = await readImage();
  assert.deepEqual(afterClick, beforeTrim, 'A click must leave the image untouched');
  assert.equal(trimmed.x, beforeTrim.x, 'Dragging the right handle must preserve the left canvas edge');
  assert.equal(trimmed.crop.x, beforeTrim.crop?.x ?? 0, 'The same source pixels must remain at the left edge');
  assert.equal(trimmed.width, beforeTrim.width - 25, 'A 25 px drag at 100% zoom trims exactly 25 canvas pixels');
  assert.equal(trimmed.crop.width, trimmed.crop.naturalWidth * trimmed.width / beforeTrim.width);
  assert.equal(parseFloat(previewLeft), 0, 'A click must leave the left preview edge in place');
  await page.keyboard.press('Escape');
  await cropFrame.waitFor({state:'hidden'});
  await page.mouse.click(330,310);
  await startCrop('Ausschnitt wählen');
  const cropSurface = cropFrame.getByRole('button', { name: 'Ausschnitt aufziehen' });
  const box = await cropSurface.boundingBox();
  const startX = box.x + box.width / 4;
  const startY = box.y + box.height / 4;
  const drawRect = async () => {
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + box.width / 2, startY + box.height / 2, { steps: 4 });
  };
  for (const reason of ['pointercancel', 'blur', 'lostpointercapture']) {
    await cropSurface.evaluate(el => el.addEventListener('pointerdown', e => {
      window.cropTestPointerId = e.pointerId;
    }, { once: true }));
    await drawRect();
    if (reason === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    else if (reason === 'lostpointercapture') {
      await cropSurface.evaluate(el => el.releasePointerCapture(window.cropTestPointerId));
      await page.mouse.move(startX + box.width / 2 + 1, startY + box.height / 2);
    } else await cropSurface.dispatchEvent('pointercancel', { pointerId: await page.evaluate(() => window.cropTestPointerId) });
    await page.mouse.up();
    assert.deepEqual(await readImage(), trimmed, reason + ' must preserve the previous crop');
    assert.equal(await cropFrame.locator('.image-crop-selection-window').count(), 0);
  }
  await drawRect();
  await page.mouse.up();
  await cropFrame.waitFor({state:'hidden'});
  const selectedCrop = await readImage();
  assert.ok(selectedCrop.crop.x > trimmed.crop.x && selectedCrop.width < trimmed.width);
  assert.ok(selectedCrop.crop.y > trimmed.crop.y && selectedCrop.crop.height < trimmed.crop.height);
  // The service supplies deterministic pixels. Selection, preview, asset storage
  // and switching back to the original use the normal teacher canvas.
  const enhancementState = () => page.evaluate(() => {
    const api = window.clipFixture.api;
    const image = api.getSceneElements().find(e => e.customData?.sourceFileName === 'Testbild.png');
    return { fileId: image.fileId, kind: image.customData.scanEnhancement?.kind ?? null,
      x: image.x, y: image.y, width: image.width, height: image.height, crop: image.crop };
  });
  const originalImage = await enhancementState();
  const enhancedPixels = await page.evaluate(({ naturalWidth, naturalHeight }) => {
    const canvas = document.createElement('canvas');
    canvas.width = naturalWidth;
    canvas.height = naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL();
  }, originalImage.crop);
  await page.route('**/api/document-image/status', route => route.fulfill({ json: { configured: true } }));
  await page.route('**/api/document-image/process', route => route.fulfill({ json: {
    dataURL: enhancedPixels, width: originalImage.crop.naturalWidth, height: originalImage.crop.naturalHeight,
    rect: { x: 0, y: 0, width: 1, height: 1 }, uncertain: false,
  } }));
  await button('Bild verbessern').click();
  await button('Vorschau ansehen').click();
  await button('Anwenden').click();
  await button('Originaldarstellung verwenden').waitFor();
  const enhancedState = await enhancementState();
  assert.notEqual(enhancedState.fileId, originalImage.fileId);
  assert.equal(enhancedState.kind, 'docres-appearance-v1');
  assert.deepEqual({ ...enhancedState, fileId: originalImage.fileId, kind: originalImage.kind }, originalImage);
  assert.equal(await page.evaluate(id => window.clipFixture.api.getFiles()[id].dataURL, enhancedState.fileId), enhancedPixels);
  await button('Originaldarstellung verwenden').click();
  assert.deepEqual(await enhancementState(), originalImage);

  // Hold a status result that already arrived. Even if its continuation runs
  // after the teacher moves the image, the obsolete job must stay cancelled.
  await page.evaluate(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const response = await fetch(...args);
      if (args[0] === '/api/document-image/status') {
        window.fetch = fetch;
        const status = await response.json();
        response.json = async () => {
          await new Promise(resolve => { window.releaseImageStatus = resolve; });
          return status;
        };
      }
      return response;
    };
  });
  await button('Bild verbessern').click();
  await page.waitForFunction(() => typeof window.releaseImageStatus === 'function');
  await page.mouse.move(330,310);
  await page.mouse.down();
  await page.mouse.move(370,334);
  await page.waitForFunction(({ x, y }) => {
    const image = window.clipFixture.api.getSceneElements().find(e => e.customData?.sourceFileName === 'Testbild.png');
    return image.x === x + 40 && image.y === y + 24;
  }, originalImage);
  await page.mouse.up();
  const beforeLateReply = await enhancementState();
  await page.evaluate(async () => {
    window.releaseImageStatus();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  assert.deepEqual(beforeLateReply, { ...originalImage, x: originalImage.x + 40, y: originalImage.y + 24 });
  assert.deepEqual(await enhancementState(), beforeLateReply);
  assert.equal(await page.getByRole('dialog', { name: 'Bild verbessern' }).count(), 0);
  await page.getByText('Das Bild wurde während der Verarbeitung verändert. Bitte erneut öffnen.', {exact:true}).waitFor();

  // With no local model configured the existing contrast enhancer runs in the browser.
  await page.route('**/api/document-image/status', route => route.fulfill({ json: { configured: false } }), { times: 1 });
  const movedImage = await enhancementState();
  await button('Bild verbessern').click();
  await button('Originaldarstellung verwenden').waitFor();
  const contrastImage = await enhancementState();
  assert.notEqual(contrastImage.fileId, movedImage.fileId);
  assert.deepEqual({ ...contrastImage, fileId: movedImage.fileId, kind: movedImage.kind }, movedImage);
  await button('Originaldarstellung verwenden').click();
  assert.deepEqual(await enhancementState(), movedImage);
  await button('Lange Textbox').click();
  await expect(page.getByRole('toolbar', { name: 'Textgestaltung' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Textgröße |^Text bearbeiten$|^Textgestaltung öffnen$/ })).toHaveCount(0);
  // The initial single-line box wraps after the first font load. At 100% zoom
  // the selection must enclose the rendered text before we measure its corner.
  await page.waitForFunction(() => {
    const elements = window.clipFixture.api.getSceneElements();
    const rendition = elements.find(element => element.customData?.richTextSourceId === 'resize-text');
    const frame = document.querySelector('.text-box-selection__frame');
    return rendition && frame && frame.getBoundingClientRect().height >= rendition.height;
  });
  // Scale the 420px fixture to 150% using its corner, then change only its color.
  const textCorner = await page.locator('[data-text-box-handle="se"]').boundingBox();
  const cornerX = textCorner.x + textCorner.width / 2, cornerY = textCorner.y + textCorner.height / 2;
  await page.mouse.move(cornerX, cornerY);
  await page.mouse.down();
  await page.mouse.move(cornerX + 210, cornerY, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => {
    const text = window.clipFixture.api.getSceneElements().find(element => element.id === 'resize-text');
    return [...new Set(text.customData.richText.runs.map(run => run.style.fontSize))];
  }), { message: 'Corner resize must scale every text run before recoloring' }).toEqual([36]);
  await button('Textfarbe').click();
  await button('Textfarbe Rot').click();
  await page.waitForFunction(() => {
    const text = window.clipFixture.api.getSceneElements().find(element => element.id === 'resize-text');
    const runs = text.customData.richText.runs;
    return runs.length && runs.every(run => run.style.fontSize === 36 && run.style.color === '#a84f4b');
  });

  // Read only the static scene canvas, so the palette's red swatch cannot satisfy this check.
  // The text fixture uses an unrotated box, 100% zoom and zero scroll.
  await page.waitForFunction(() => {
    const canvas = document.querySelector('canvas.excalidraw__canvas.static');
    const text = window.clipFixture.api.getSceneElements().find(element => element.id === 'resize-text');
    const bounds = canvas.getBoundingClientRect();
    const scaleX = canvas.width / bounds.width;
    const scaleY = canvas.height / bounds.height;
    const pixels = canvas.getContext('2d').getImageData(
      Math.floor(text.x * scaleX), Math.floor(text.y * scaleY),
      Math.ceil(text.width * scaleX), Math.ceil(text.height * scaleY),
    ).data;
    let red = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      // Allow anti-aliasing around the selected ink color #a84f4b.
      if (Math.abs(pixels[i] - 168) <= 8 && Math.abs(pixels[i + 1] - 79) <= 8
        && Math.abs(pixels[i + 2] - 75) <= 8 && pixels[i + 3] >= 240) red++;
    }
    return red > 100;
  });

  await button('Testinhalt').click();
  await button('Auswahl').click();
  const surface = await page.locator('.canvas-engine').boundingBox();
  // "Testinhalt" places a synthetic worksheet rectangle at (100, 100), at 100% zoom.
  await page.mouse.click(surface.x + 105, surface.y + 110);
  const palette = page.getByRole('toolbar', {name: 'Form formatieren'});
  await palette.locator('.shape-fill-trigger').click();
  await palette.getByRole('button', {name: 'Form ohne Füllung'}).click();
  const shapeHandle = palette.getByRole('button', {name: 'Formleiste verschieben'});
  const interruptShapeDrag = async reason => {
    await palette.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
    const before = await palette.boundingBox();
    await shapeHandle.evaluate(el => el.addEventListener('pointerdown', e => { el.dataset.owner = e.pointerId; }, {once:true}));
    await shapeHandle.hover();
    await page.mouse.down();
    await page.mouse.move(surface.x + surface.width - 10, surface.y + surface.height / 2, {steps: 6});
    await expect(palette).toHaveClass(/is-dragging/);
    await expect(page.locator('.shape-toolbar-dock-preview')).toHaveCount(1);
    await shapeHandle.dispatchEvent('pointercancel', {pointerId:9002, pointerType:'touch'});
    await expect(palette).toHaveClass(/is-dragging/);
    if (reason === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    else await shapeHandle.dispatchEvent(reason, {pointerId:Number(await shapeHandle.getAttribute('data-owner'))});
    await expect(palette).not.toHaveClass(/is-dragging/);
    await expect(page.locator('.shape-toolbar-dock-preview')).toHaveCount(0);
    await page.mouse.up();
    await expect.poll(() => palette.boundingBox()).toEqual(before);
  };
  for (const reason of ['blur', 'pointercancel', 'lostpointercapture']) await interruptShapeDrag(reason);
  const grip = await palette.getByRole('button', {name: 'Formleiste verschieben'}).boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(surface.x + 10, surface.y + surface.height / 2, {steps: 12});
  await page.mouse.up();
  await page.waitForFunction(left => {
    const rect = document.querySelector('.context-formatting-toolbar.is-shape')?.getBoundingClientRect();
    return rect && rect.x < left + 30 && rect.height > rect.width;
  }, surface.x);
  // The left-centred palette must still follow its viewport after detaching.
  await palette.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  const originalViewport = page.viewportSize();
  const docked = await palette.boundingBox();
  await page.setViewportSize({...originalViewport, height: originalViewport.height - 120});
  await expect.poll(async () => Math.round((await palette.boundingBox()).y - docked.y)).toBe(-60);
  await page.setViewportSize(originalViewport);
  await expect.poll(() => palette.boundingBox()).toEqual(docked);
  await interruptShapeDrag('blur');
  await palette.getByRole('radio', {name: 'Formfarbe: Grün'}).click();
  await palette.locator('.shape-fill-trigger').click();
  await palette.getByRole('button', {name: 'Form deckend gefüllt'}).click();
  await page.waitForFunction(() => {
    const shape = window.clipFixture.api.getSceneElements().find(element => element.type === 'rectangle' && element.x === 100);
    return shape.strokeColor === '#5b9878' && shape.backgroundColor === shape.strokeColor;
  });
  const border = palette.locator('.shape-stroke-trigger');
  await border.click();
  await palette.getByRole('button', {name:'Sehr breit', exact:true}).click();
  const appearance = () => page.evaluate(() => {
    const rect = window.clipFixture.api.getSceneElements().find(e => e.type === 'rectangle' && e.x === 100);
    return [rect.strokeWidth, rect.strokeColor, rect.backgroundColor];
  });
  await expect.poll(appearance).toEqual([7, '#385e4a', '#5b9878']);
  const outline = name => palette.getByRole('button', {name, exact:true});
  await border.click();
  const colors = palette.locator('.shape-border-colors');
  const widths = palette.locator('.shape-border-widths');
  await expect(colors).toBeVisible();
  assert.ok((await colors.boundingBox()).y < (await widths.boundingBox()).y);
  await outline('Rahmenfarbe: Violett').click();
  await expect.poll(appearance).toEqual([7, '#674882', '#5b9878']);
  await border.click();
  await expect(outline('Rahmenfarbe: Violett')).toHaveAttribute('aria-pressed','true');
  await outline('Fein').click();
  await expect.poll(appearance).toEqual([1, '#674882', '#5b9878']);
  await palette.locator('.shape-fill-trigger').click();
  await outline('Form transparent gefüllt').click();
  await expect.poll(appearance).toEqual([1, '#674882', 'rgba(91, 152, 120, 0.24)']);
  await palette.locator('.shape-fill-trigger').click();
  await outline('Form deckend gefüllt').click();
  await border.click();
  await outline('Automatische Rahmenfarbe').click();
  await expect.poll(appearance).toEqual([1, '#385e4a', '#5b9878']);
  await border.click();
  await palette.getByRole('button', {name:'Ohne Rahmen', exact:true}).click();
  await expect.poll(appearance).toEqual([2, '#5b9878', '#5b9878']);
  await border.click();
  await outline('Rahmenfarbe: Weiß').click();
  await expect.poll(appearance).toEqual([2, '#ffffff', '#5b9878']);
  await border.click();
  await outline('Ohne Rahmen').click();
  await expect.poll(appearance).toEqual([2, '#5b9878', '#5b9878']);

  await button('Stift').click();
  await page.mouse.move(surface.x + 700, surface.y + 650);
  await page.mouse.down();
  await page.mouse.move(surface.x + 760, surface.y + 680, {steps: 6});
  await page.mouse.up();
  await page.waitForFunction(() => window.clipFixture.api.getSceneElements().some(element => element.type === 'freedraw'));
  const ink = await page.evaluate(() => {
    const line = window.clipFixture.api.getSceneElements().find(element => element.type === 'freedraw');
    return [line.x, line.y];
  });
  assert.ok(Math.hypot(ink[0] - 700, ink[1] - 650) < 3, 'Switching to the pen preserves the drawing position');
  // This fixture sends the same immediate command and React props as the teacher toolbar.
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/canvas/text-background.browser.html`);
  await page.waitForFunction(() => window.inkFixture?.port && !window.inkFixture.api.getAppState().isLoading);
  await button('Helles Blatt').click();
  await page.waitForFunction(() => window.inkFixture.api.getSceneElements().some(e => e.type === 'image'));
  await page.evaluate(() => {
    const {api} = window.inkFixture;
    api.updateScene({elements: api.getSceneElements().map(e => e.type === 'image'
      ? {...e, angle: Math.PI / 6, version: e.version + 1} : e)});
    window.toolActivations = [];
    const activate = api.setActiveTool.bind(api);
    api.setActiveTool = (tool, ...args) => {
      window.toolActivations.push(tool.type);
      return activate(tool, ...args);
    };
  });
  await button('Stift').click();
  await button('Marker').click();
  const start = {x: 540, y: 330};
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 120, start.y, {steps: 8});
  await page.mouse.up();
  await page.waitForFunction(() => window.inkFixture.api.getSceneElements().some(e => e.customData?.role === 'marker-ribbon'));
  const mark = await page.evaluate(() => {
    const {api} = window.inkFixture;
    const e = api.getSceneElements().find(e => e.customData?.role === 'marker-ribbon');
    const s = api.getAppState();
    return {calls:window.toolActivations, color:e.backgroundColor, height:e.height,
      centerY:(e.y + e.height / 2 + s.scrollY) * s.zoom.value + s.offsetTop};
  });
  assert.deepEqual(mark.calls, ['freedraw', 'freedraw'], 'one engine activation per explicit switch');
  assert.equal(mark.color, '#ffff00');
  assert.ok(Math.abs(mark.height - 20 * 4.25) < 0.1, 'first marker stroke has the selected nib width');
  assert.ok(Math.abs(mark.centerY - start.y) < 1, 'first marker stroke stays on the tapped row');
  console.log('Rotated worksheet: one activation per tool, first marker color, width and position passed.');
  // A grouped note must survive copying a previously unselected player from its DOM menu.
  await page.route(/^https:/, route => route.abort());
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/live/clip.browser.html?lesson=lesson-start`);
  await page.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await button('Testinhalt').click();
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async text => { window.playerClipboard = text; },
    });
    window.clipFixture.port.placeYouTube({
      archiveMaterialPath: 'material/links/fixture', title: 'Testvideo',
      url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE', videoId: 'M7lc1UVf-VE',
    }, {clientX: 800, clientY: 550});
  });
  const activation = page.locator('.youtube-canvas-player__activation');
  await activation.waitFor();
  const original = await page.evaluate(() => {
    const {api} = window.clipFixture;
    const elements = api.getSceneElements();
    const video = elements.find(e => e.customData?.materialKind === 'youtube');
    const note = elements.find(e => e.type === 'text');
    api.updateScene({
      elements: elements.map(e => e === note ? {
        ...e, version: e.version + 1, x: video.x + 10, y: video.y + 10, groupIds: video.groupIds,
      } : e),
      appState: {selectedElementIds: {}, selectedGroupIds: {}, editingGroupId: null},
    });
    return {videoId: video.id, noteId: note.id, text: note.text};
  });
  await activation.click({button: 'right', position: {x: 100, y: 80}});
  await page.getByRole('menuitem', {name: /Kopieren/}).click();
  const copied = await page.evaluate(() => JSON.parse(window.playerClipboard).elements.map(e => e.id));
  assert.deepEqual(copied.sort(), [original.videoId, original.noteId].sort(), 'Copy the player with its note');

  const pasteSurface = page.locator('.canvas-engine .excalidraw');
  await pasteSurface.hover({position: {x: 1250, y: 650}});
  await pasteSurface.evaluate(element => {
    const data = new DataTransfer();
    data.setData('text/plain', window.playerClipboard);
    element.focus();
    element.dispatchEvent(new ClipboardEvent('paste', {bubbles: true, cancelable: true, clipboardData: data}));
  });
  await page.waitForFunction(({videoId, noteId, text}) => {
    const elements = window.clipFixture.api.getSceneElements();
    const video = elements.find(e => e.id !== videoId && e.customData?.materialKind === 'youtube');
    const note = elements.find(e => e.id !== noteId && e.type === 'text' && e.text === text);
    return video && note && video.groupIds.some(id => note.groupIds.includes(id))
      && elements.some(e => e.id === videoId && !e.groupIds.some(id => video.groupIds.includes(id)))
      && elements.some(e => e.id === noteId);
  }, original, {timeout: 5000});
  const copiedIds = await page.evaluate(({videoId, noteId, text}) => {
    const elements = window.clipFixture.api.getSceneElements();
    return {
      videoId: elements.find(e => e.id !== videoId && e.customData?.materialKind === 'youtube').id,
      noteId: elements.find(e => e.id !== noteId && e.type === 'text' && e.text === text).id,
    };
  }, original);
  const ids = [original.videoId, original.noteId, copiedIds.videoId, copiedIds.noteId];
  const positions = () => page.evaluate(ids => ids.map(id => {
    const {x, y} = window.clipFixture.api.getSceneElements().find(e => e.id === id);
    return {x, y};
  }), ids);
  const before = await positions();
  const player = page.locator(`[data-canvas-element-id="${copiedIds.videoId}"] .youtube-canvas-player__activation`);
  await player.hover({position: {x: 150, y: 80}});
  const bounds = await player.boundingBox();
  await page.mouse.down();
  await page.mouse.move(bounds.x + 190, bounds.y + 104, {steps: 6});
  await page.mouse.up();
  const after = await positions();
  assert.deepEqual(after.slice(0, 2), before.slice(0, 2), 'Dragging the copy leaves both originals in place');
  const deltas = after.slice(2).map((point, i) => ({
    x: point.x - before[i + 2].x, y: point.y - before[i + 2].y,
  }));
  assert.ok(Math.abs(deltas[0].x - 40) <= 1 && Math.abs(deltas[0].y - 24) <= 1, 'The copied player follows the drag');
  assert.deepEqual(deltas[1], deltas[0], 'The copied note follows the copied player');
  await applyHistory(page, 'undo');
  assert.deepEqual(await positions(), before, 'Projected player and note must return together on Undo');
  await applyHistory(page, 'redo');
  assert.deepEqual(await positions(), after, 'Projected player and note must move together again on Redo');
  if (browser.browserType().name() === 'chromium') await checkTwoFingerPlayerDrag(page, original, copiedIds, positions);
  await checkCoveredPlayerCopy(page, copiedIds, positions);
  console.log('Copied player and note moved together, both originals stayed in place.');
  // Exercise both inputs from a selection of the pasted sheet alone. Selecting
  // its note as well could mask a missed binding through native group movement.
  await button('Testinhalt').click();
  await page.evaluate(() => window.clipFixture.port.placeInteractiveHtml({
    archiveMaterialPath: 'material/interaktiv/scroll-test', id: 'scroll-test', lessonId: 'lesson-start',
    entry: 'index.html', title: 'Scrolltest', print: null, defaultViewport: {width: 600, height: 448},
  }, {clientX: 650, clientY: 400}));
  const sheetFrame = id => page.locator(`.interactive-html-canvas-frame[data-canvas-element-id="${id}"]`);
  async function scrollSheet(frame, y) {
    const line = frame.frameLocator('iframe').locator('#line');
    await line.evaluate((el, y) => el.ownerDocument.defaultView.scrollTo(0, y), y);
  }
  await scrollSheet(page.locator('.interactive-html-canvas-frame'), 100);
  const sourceIds = await page.evaluate(() => {
    const {api} = window.clipFixture;
    const elements = api.getSceneElements();
    const sheet = elements.find(e => e.customData?.materialKind === 'interactive-html');
    const note = elements.find(e => e.type === 'text');
    const groupIds = [`tafelraum-image-annotations:${sheet.id}`];
    api.updateScene({
      elements: elements.map(e => {
        // Excalidraw identifies a changed element in history by versionNonce.
        const revision = {version: e.version + 1, versionNonce: e.versionNonce + 1};
        if (e === sheet) return {...e, ...revision, groupIds};
        if (e === note) return {...e, ...revision, groupIds, x: sheet.x + 30, y: sheet.y + 150,
          customData: {...e.customData, interactiveHtmlScrollAnchor: {materialId: sheet.id, x: 0, y: 100}}};
        return e;
      }),
      appState: {selectedElementIds: {[sheet.id]: true, [note.id]: true}, selectedGroupIds: {[groupIds[0]]: true}},
    });
    window.playerClipboard = null;
    return {sheet: sheet.id, note: note.id, text: note.text};
  });
  async function checkNote(sheetId, noteId, expectedScroll) {
    const frame = sheetFrame(sheetId);
    const line = frame.frameLocator('iframe').locator('#line');
    const note = frame.locator('[data-canvas-text-note]');
    await note.first().waitFor({ state: 'visible' });
    assert.equal(await note.count(), 1, 'Exactly one text note on ' + sheetId);
    assert.equal(await note.getAttribute('data-canvas-text-note'), noteId);
    // Allow the iframe scroll message and the host overlay to paint independently.
    for (let attempt = 0; attempt < 30; attempt++) {
      const [a, b] = await Promise.all([note.boundingBox(), line.boundingBox()]);
      const scroll = await line.evaluate(el => el.ownerDocument.defaultView.scrollY);
      if (scroll === expectedScroll && a && b && Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2) return;
      if (attempt === 29) assert.fail(JSON.stringify({sheetId, expectedScroll, scroll, note: a, line: b}));
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
  }
  await checkNote(sourceIds.sheet, sourceIds.note, 100);
  const sourceEdge = page.locator(`[data-canvas-element-id="${sourceIds.sheet}"] .interactive-html-canvas-frame__move-edge.at-n.is-before`);
  await sourceEdge.click({button: 'right'});
  await page.getByRole('menuitem', {name: /Kopieren/}).click();
  assert.deepEqual(await page.evaluate(() => JSON.parse(window.playerClipboard).elements.map(e => e.id).sort()),
    [sourceIds.sheet, sourceIds.note].sort());
  await pasteSurface.hover({position: {x: 1250, y: 650}});
  await pasteSurface.evaluate(el => {
    const data = new DataTransfer();
    data.setData('text/plain', window.playerClipboard);
    el.focus();
    el.dispatchEvent(new ClipboardEvent('paste', {bubbles: true, cancelable: true, clipboardData: data}));
  });
  const htmlIds = await (await page.waitForFunction(source => {
    const elements = window.clipFixture.api.getSceneElements();
    const sheet = elements.find(e => e.id !== source.sheet && e.customData?.materialKind === 'interactive-html');
    const note = elements.find(e => e.id !== source.note && e.text === source.text);
    return sheet && note && [source.sheet, source.note, sheet.id, note.id];
  }, sourceIds, {timeout: 5000})).jsonValue();
  await checkNote(htmlIds[0], htmlIds[1], 100);
  await checkNote(htmlIds[2], htmlIds[3], 0);
  await scrollSheet(sheetFrame(htmlIds[2]), 180);
  await checkNote(htmlIds[2], htmlIds[3], 180);
  await checkNote(htmlIds[0], htmlIds[1], 100);
  async function contextSelection(locator, previousIds, position) {
    await page.evaluate(ids => window.clipFixture.api.updateScene({appState: {
      selectedElementIds: Object.fromEntries(ids.map(id => [id, true])),
      selectedGroupIds: {}, editingGroupId: null,
    }}), previousIds);
    await locator.click({button: 'right', position});
    await page.getByRole('menuitem', {name: /Kopieren/}).waitFor();
    const selected = await page.evaluate(() => {
      const ids = window.clipFixture.api.getAppState().selectedElementIds;
      return Object.keys(ids).filter(id => ids[id]).sort();
    });
    await page.keyboard.press('Escape');
    return selected;
  }
  const bothNotes = [htmlIds[1], htmlIds[3]].sort();
  const contextResults = [];
  for (const [sheetId, noteId] of [[htmlIds[0], htmlIds[1]], [htmlIds[2], htmlIds[3]]]) {
    const frame = sheetFrame(sheetId);
    const note = frame.locator(`[data-canvas-text-note="${noteId}"]`);
    const edge = frame.locator('.interactive-html-canvas-frame__move-edge.at-n.is-before');
    contextResults.push({
      note: await contextSelection(note, [], {x: 12, y: 10}),
      // Selecting the sheet exposes its frame handles.
      frame: await contextSelection(edge, [sheetId]),
      multi: await contextSelection(note, bothNotes, {x: 12, y: 10}),
    });
  }
  assert.deepEqual(contextResults, [[htmlIds[0], htmlIds[1]], [htmlIds[2], htmlIds[3]]].map(([sheet, note]) => ({
    note: [note], frame: [sheet, note].sort(), multi: bothNotes,
  })), 'Right-click selects the visible note or sheet bundle and preserves a multi-selection');
  const htmlPositions = () => page.evaluate(ids => ids.map(id => {
    const {x, y} = window.clipFixture.api.getSceneElements().find(e => e.id === id);
    return [x, y];
  }), htmlIds);
  const selectSheet = () => page.evaluate(id => {
    window.clipFixture.api.updateScene({appState: {selectedElementIds: {[id]: true}, selectedGroupIds: {}, editingGroupId: null}});
  }, htmlIds[2]);
  const offsets = (before, after) => after.map(([x, y], i) => [x - before[i][0], y - before[i][1]]);
  await page.evaluate(() => window.clipFixture.api.updateScene({
    appState: {selectedElementIds: {}, selectedGroupIds: {}, editingGroupId: null},
  }));
  const visibleObjects = [
    sheetFrame(htmlIds[0]), sheetFrame(htmlIds[0]).locator(`[data-canvas-text-note="${htmlIds[1]}"]`),
    sheetFrame(htmlIds[2]), sheetFrame(htmlIds[2]).locator(`[data-canvas-text-note="${htmlIds[3]}"]`),
  ];
  const visiblePositions = () => Promise.all(visibleObjects.map(async object => {
    const box = await object.boundingBox();
    assert.ok(box, 'The sheet or note must still be visible');
    return [box.x, box.y];
  }));
  // Exercise the same physical drag distances on the scrolled copy at two camera zooms.
  const camera = await page.evaluate(() => {
    const {zoom, scrollX, scrollY} = window.clipFixture.api.getAppState();
    return {zoom, scrollX, scrollY};
  });
  const noteState = () => page.evaluate(async id => {
    const {findAnnotationBinding} = await import('/src/canvas/annotation-move.ts');
    const elements = window.clipFixture.api.getSceneElements();
    const note = elements.find(e => e.id === id);
    return {x: note.x, y: note.y, groups: note.groupIds, anchor: note.customData.interactiveHtmlScrollAnchor,
      sheet: findAnnotationBinding(note, elements)?.material.id};
  }, htmlIds[3]);
  const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const selection = () => page.evaluate(() => window.clipFixture.api.getAppState().selectedElementIds);
  const secondNote = visibleObjects[1];
  const secondPointerId = 42;
  // A synthetic second contact has no browser capture to acquire. Record the attempt
  // so the test can still require that the guard runs before setPointerCapture.
  await secondNote.evaluate((note, pointerId) => {
    const svg = note.ownerSVGElement;
    const capture = svg.setPointerCapture.bind(svg);
    svg.setPointerCapture = id => {
      if (id === pointerId) note.dataset.testCaptured = 'true';
      else capture(id);
    };
  }, secondPointerId);
  const secondContact = async end => {
    const {x, y} = await secondNote.boundingBox();
    const before = await selection();
    const positions = await visiblePositions();
    for (const [type, dx, buttons] of [['pointerdown', 12, 1], ['pointermove', 30, 1], [end, 30, 0]]) {
      await secondNote.dispatchEvent(type, {
        pointerId: secondPointerId, pointerType: 'touch', isPrimary: false,
        clientX: x + dx, clientY: y + 10, button: type === 'pointermove' ? -1 : 0, buttons,
      });
    }
    await paint();
    assert.deepEqual(await selection(), before, 'The second contact must preserve the first note selection');
    assert.equal(await secondNote.getAttribute('data-test-captured'), null, 'The second contact must not capture');
    assert.deepEqual(await visiblePositions(), positions, 'Only the first contact may change note positions');
  };
  for (const [zoom, distance, reason] of [[0.5, 1], [2, 3, 'pointercancel'], [2, 3, 'lostpointercapture'], [2, 3, 'blur']]) {
    await page.evaluate(([id, zoom]) => {
      const {api} = window.clipFixture;
      const sheet = api.getSceneElements().find(e => e.id === id);
      api.updateScene({appState:{zoom:{value:zoom}, scrollX:150 / zoom - sheet.x, scrollY:150 / zoom - sheet.y}});
    }, [htmlIds[2], zoom]);
    await paint();
    const before = await visiblePositions();
    const initial = await noteState();
    assert.equal(initial.sheet, htmlIds[2]);
    const [x,y] = before[3].map((v,i) => Math.round(v + (i ? 10 : 12) * zoom));
    await page.mouse.move(x, y);
    const copiedNote = visibleObjects[3];
    await copiedNote.evaluate(el => el.addEventListener('pointerdown', e => {
      window.noteTestPointerId = e.pointerId;
    }, {once:true}));
    await page.mouse.down();
    await page.mouse.move(x + distance, y);
    await paint();
    const expected = [[0,0],[0,0],[0,0], zoom === 2 ? [3,0] : [0,0]];
    assert.deepEqual(offsets(before, await visiblePositions()), expected, 'Only the three-pixel drag moves the copied note');
    if (reason === 'pointercancel') {
      await secondContact('pointercancel');
      await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', {pointerId:window.noteTestPointerId})));
    } else if (reason === 'lostpointercapture') {
      await copiedNote.evaluate(el => el.ownerSVGElement.releasePointerCapture(window.noteTestPointerId));
      await page.mouse.move(x + distance + 1, y);
    } else if (reason === 'blur') {
      await page.evaluate(() => window.dispatchEvent(new FocusEvent('blur')));
    }
    await page.mouse.up();
    await paint();
    assert.deepEqual(await visiblePositions(), before);
    assert.deepEqual(await noteState(), initial, (reason ?? 'Tap') + ' must preserve position, group, scroll anchor and owning sheet');
  }
  await page.evaluate(camera => window.clipFixture.api.updateScene({appState:camera}), camera);
  await paint();
  const startPositions = await visiblePositions();
  const [noteX, noteY] = startPositions[3];
  await page.mouse.move(noteX + 12, noteY + 10);
  await page.mouse.down();
  await page.mouse.move(noteX + 32, noteY + 22, {steps: 4});
  await secondContact('pointerup');
  await page.mouse.move(noteX + 52, noteY + 34, {steps: 8});
  const duringNoteDrag = await visiblePositions();
  await page.mouse.up();
  const afterNoteDrag = await visiblePositions();
  for (const positions of [duringNoteDrag, afterNoteDrag]) {
    assert.deepEqual(offsets(startPositions, positions), [[0, 0], [0, 0], [0, 0], [40, 24]],
      'Only the copied note follows the pointer, including after release');
  }
  await applyHistory(page, 'undo');
  assert.deepEqual(await visiblePositions(), startPositions, 'One Undo restores the entire first drag');
  await applyHistory(page, 'redo');
  assert.deepEqual(await visiblePositions(), afterNoteDrag, 'One Redo restores the complete move');
  await selectSheet();
  const edge = page.locator(`[data-canvas-element-id="${htmlIds[2]}"] .interactive-html-canvas-frame__move-edge.at-n.is-before`);
  await edge.waitFor();
  const edgeBox = await edge.boundingBox();
  const x = Math.round(edgeBox.x + edgeBox.width / 2);
  const y = Math.round(edgeBox.y + edgeBox.height / 2);
  const beforeDrag = await htmlPositions();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 24, {steps: 6});
  await page.mouse.up();
  const afterDrag = await htmlPositions();
  await selectSheet();
  await pasteSurface.focus();
  await page.keyboard.press('ArrowDown');
  const afterKey = await htmlPositions();
  assert.deepEqual({
    frameDrag: offsets(beforeDrag, afterDrag),
    arrowKey: offsets(afterDrag, afterKey),
  }, {
    frameDrag: [[0, 0], [0, 0], [40, 24], [40, 24]],
    arrowKey: [[0, 0], [0, 0], [0, 1], [0, 1]],
  }, 'Both HTML move commands carry the copied note and preserve both originals');
  // Select the two sheets without explicitly adding either bound note.
  await page.evaluate(ids => window.clipFixture.api.updateScene({appState:{
    selectedElementIds:{[ids[0]]:true, [ids[2]]:true}, selectedGroupIds:{}, editingGroupId:null,
  }}), htmlIds);
  await paint();
  const bothStart = await htmlPositions();
  const handle = await edge.boundingBox();
  const edgeX = Math.round(handle.x + handle.width / 2), edgeY = Math.round(handle.y + handle.height / 2);
  await page.mouse.move(edgeX, edgeY);
  await page.mouse.down();
  await page.mouse.move(edgeX + 32, edgeY + 16, {steps: 6});
  await page.mouse.up();
  const bothEnd = await htmlPositions();
  assert.deepEqual(offsets(bothStart, bothEnd), htmlIds.map(() => [32,16]), 'Both sheets carry their own notes once');
  await applyHistory(page, 'undo');
  assert.deepEqual(await htmlPositions(), bothStart);
  await applyHistory(page, 'redo');
  assert.deepEqual(await htmlPositions(), bothEnd);
  const coverPage = await browser.newPage({ viewport: page.viewportSize() });
  coverPage.on('pageerror', error => errors.push(error.message));
  await checkRapidImageCovers(coverPage);
  await coverPage.close();
  assert.deepEqual(errors, []);
  console.log('Text size and red pixels on the static scene, shape docking and fill, and pen position passed.');
} finally {
  await browser?.close();
  await server.close();
  await rm(temporary, {recursive: true, force: true, maxRetries: 3});
}
