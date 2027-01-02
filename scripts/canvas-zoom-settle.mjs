// Run against ink-performance-production-server.mjs. See BROWSER_TESTS.md.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { bindBrowserTestArchive } from './browser-test-archive.mjs';

const require = createRequire(new URL('../prototypes/surface-shell-a-b/package.json', import.meta.url));
const { chromium, webkit } = require('playwright');
const engine = process.argv[2] ?? 'webkit';
assert.ok(['webkit', 'chromium'].includes(engine));
const origin = `http://127.0.0.1:${Number(process.env.TAFELRAUM_INK_PERF_PORT ?? 5178)}`;
const deviceScaleFactor = Number(process.env.TAFELRAUM_CAMERA_DPR ?? 1);
assert.ok([1, 2].includes(deviceScaleFactor));
const input = process.argv[3] ?? 'mouse';
assert.ok(['mouse', 'pen'].includes(input));
const browser = await ({ chromium, webkit })[engine].launch();
try {
  const page = await browser.newPage({ deviceScaleFactor, hasTouch: input === 'pen', viewport: { width: 1440, height: 1000 }, locale: 'de-DE' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await bindBrowserTestArchive(page.context(), origin);
  const lesson = 'zoom-settle-' + Date.now();
  await page.goto(`${origin}/src/live/clip.browser.html?shadows&lesson=${lesson}`);
  await page.waitForFunction(() => window.clipFixture?.port?.initialScene.ready);
  const click = name => {
    const button = page.getByRole('button', { name, exact: true });
    return input === 'pen' ? button.tap() : button.click();
  };
  const move = async (x, y) => {
    if (input === 'mouse') return page.mouse.move(x, y);
    await page.evaluate(({ x, y }) => {
      document.elementFromPoint(x, y).dispatchEvent(new PointerEvent('pointermove', {
        clientX: x, clientY: y, pointerType: 'pen', pointerId: 7, isPrimary: true, bubbles: true,
      }));
    }, { x, y });
  };
  await click('Testinhalt');
  await page.waitForFunction(() => clipFixture.api.getSceneElements().length === 6);
  const count = 768;
  await page.evaluate(count => {
    const { api } = clipFixture;
    const template = api.getSceneElements().find(e => e.type === 'rectangle');
    const elements = Array.from({ length: count }, (_, i) => ({
      ...template, id: 'box-' + i, index: null, groupIds: [], boundElements: [], seed: 10 + i, versionNonce: i + 1,
      x: 220 + 28 * (i % 32), y: 170 + 23 * Math.floor(i / 32), width: 16, height: 10,
      angle: i % 17 === 0 ? 0.34 : 0, opacity: i % 7 === 0 ? 61 : 100, backgroundColor: '#d0ebff',
    }));
    api.updateScene({ elements, appState: { scrollX: 0, scrollY: 0, zoom: { value: 1 }, selectedElementIds: {} } });
  }, count);
  await page.waitForFunction(n => document.querySelectorAll('.material-shadow-frame').length === n, count);
  await page.evaluate(() => clipFixture.port.flushPersistence());

  // Read actual DOM geometry during a gesture. A canvas hash cannot see
  // a CSS projection, a displaced hit target or a lagging shadow batch.
  const zoom = async (edit = false) => page.evaluate(async edit => {
    const { api } = clipFixture;
    const base = document.querySelector('.canvas-engine canvas.static');
    const input = document.querySelector('.canvas-engine canvas.interactive');
    const layer = document.querySelector('.material-shadow-layer');
    const bounds = input.getBoundingClientRect();
    const camera = api.getAppState();
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    async function waitForSharpPaint() {
      const deadline = performance.now() + 3000;
      while (api.getAppState().shouldCacheIgnoreZoom) {
        if (performance.now() > deadline) throw Error('Zoom did not settle');
        await frame();
      }
    }
    const point = { clientX: bounds.x + 700, clientY: bounds.y + 450, bubbles: true, cancelable: true };
    const wheel = () => input.dispatchEvent(new WheelEvent('wheel', { ...point, ctrlKey: true, deltaY: -1 }));
    function check() {
      const current = api.getAppState();
      const { scrollX, scrollY, zoom } = current;
      const root = layer.getBoundingClientRect();
      const hit = input.getBoundingClientRect();
      const shadows = [...layer.querySelectorAll('.material-shadow-frame')];
      const boxes = api.getSceneElements().filter(e => e.type === 'rectangle');
      if (shadows.length !== boxes.length) throw Error('Missing shadows');
      let error = Math.max(Math.abs(hit.x - bounds.x), Math.abs(hit.y - bounds.y), Math.abs(hit.width - bounds.width));
      boxes.forEach((box, i) => {
        const rect = shadows[i].getBoundingClientRect();
        error = Math.max(error,
          Math.abs(rect.x + rect.width / 2 - root.x - (box.x + box.width / 2 + scrollX) * zoom.value),
          Math.abs(rect.y + rect.height / 2 - root.y - (box.y + box.height / 2 + scrollY) * zoom.value));
      });
      return { error, projected: !!base.style.transform, zoom: zoom.value };
    }
    for (let i = 0; i < 8; i++) { wheel(); await frame(); }
    await frame();
    await frame();
    const moving = check();
    const { scrollX, scrollY, zoom } = api.getAppState();
    const rect = base.getBoundingClientRect();
    const projectionError = Math.max(
      Math.abs(rect.x - bounds.x - (scrollX - camera.scrollX) * zoom.value),
      Math.abs(rect.y - bounds.y - (scrollY - camera.scrollY) * zoom.value),
      Math.abs(rect.width - bounds.width * zoom.value / camera.zoom.value));
    if (!edit) return { moving, projectionError };

    // Interrupt the return to exact CSS, then change a box in the last
    // batch while the new gesture is still active.
    await waitForSharpPaint();
    await frame();
    const settling = check();
    wheel();
    await frame();
    await frame();
    const resumed = check();
    const boxes = [...api.getSceneElements()];
    const last = boxes.pop();
    // Move outward so this remains a CSS group during the subsequent pan.
    // Moving inward overlaps the previous card and requires a cutout.
    api.updateScene({ elements: [...boxes, { ...last, x: last.x + 12, opacity: 40,
      version: last.version + 1, versionNonce: last.versionNonce + 1 }] });
    await frame();
    await frame();
    const edited = check();
    await waitForSharpPaint();
    for (let i = 0; i < 8; i++) await frame();
    const final = check();
    const pending = layer.querySelectorAll('[style*="scale("], [style*="will-change"]').length;
    const pixels = base.toDataURL();
    api.updateScene({ elements: [...api.getSceneElements()] });
    await frame();
    await frame();
    const samePixels = pixels === base.toDataURL();

    // A translated group may be kept indefinitely. Releasing the temporary
    // compositing hint must neither reset its position nor move the input.
    const beforePan = api.getAppState().scrollX;
    for (let i = 0; i < 4; i++) {
      input.dispatchEvent(new WheelEvent('wheel', { ...point, deltaX: 3.25, deltaY: 1.75 }));
      await frame();
    }
    await frame();
    const panning = check();
    const hinted = !!layer.querySelector('[style*="will-change"]');
    const distance = (beforePan - api.getAppState().scrollX) * panning.zoom;
    await new Promise(resolve => setTimeout(resolve, 300));
    await frame();
    const stopped = check();
    const lingering = !!layer.querySelector('[style*="will-change"]');
    // Cross the neighbour after measuring group motion. Only the lower
    // shadow should switch to a mask. Moving back restores the full group.
    const moveLast = async x => {
      const current = [...api.getSceneElements()];
      const item = current.pop();
      api.updateScene({elements:[...current, {...item, x, version:item.version+1, versionNonce:item.versionNonce+1}]});
      await frame();
      await frame();
    };
    await moveLast(last.x - 12);
    if (layer.querySelectorAll('.material-shadow-frame').length !== boxes.length ||
        layer.querySelectorAll('canvas.shape-shadow-frame').length !== 1) throw Error('Expected one masked shadow');
    await moveLast(last.x + 12);
    if (check().error >= 0.25 || layer.querySelector('canvas.shape-shadow-frame')) throw Error('Shadow group did not recover');
    return { moving, projectionError, settling, resumed, edited, final, pending, samePixels,
      panning, distance, hinted, stopped, lingering };
  }, edit);
  // Move off the fixture toolbar. The real editor uses the most recent
  // pointer position as the zoom pivot.
  await move(700, 520);
  const result = await zoom(true);
  console.log(engine, input, deviceScaleFactor, result);
  assert.ok(result.moving.projected && result.projectionError < 0.25);
  for (const step of ['moving', 'settling', 'resumed', 'edited', 'final', 'panning', 'stopped']) {
    assert.ok(result[step].error < 0.25, step + ' shadow or hit target misaligned');
  }
  assert.equal(result.edited.projected, false);
  assert.equal(result.final.projected, false);
  assert.equal(result.pending, 0);
  assert.equal(result.samePixels, true);
  assert.ok(Math.abs(result.distance - 13) < 0.01);
  assert.equal(result.hinted, engine === 'chromium');
  assert.equal(result.lingering, false);

  await click('Stift');
  const start = { x: 875, y: 715 };
  await move(start.x, start.y);
  const pen = await zoom();
  if (input === 'pen') {
    await page.evaluate(start => {
      const sample = (type, fraction) => {
        const x = start.x + 70 * fraction, y = start.y + 28 * fraction;
        document.elementFromPoint(x, y).dispatchEvent(new PointerEvent(type, {
          clientX: x, clientY: y, pointerType: 'pen', pointerId: 7, isPrimary: true, bubbles: true,
          cancelable: true, buttons: type === 'pointerup' ? 0 : 1, pressure: type === 'pointerup' ? 0 : .5,
        }));
      };
      sample('pointerdown', 0);
      for (let i = 1; i <= 10; i++) sample('pointermove', i / 10);
      sample('pointerup', 1);
    }, start);
  } else {
    await page.mouse.down();
    await page.mouse.move(start.x + 70, start.y + 28, { steps: 10 });
    await page.mouse.up();
  }
  assert.ok(pen.moving.projected);
  await page.waitForFunction(n => clipFixture.api.getSceneElements().length === n + 1, count);
  const stroke = await page.evaluate(async () => {
    const { api, port } = clipFixture;
    await port.flushPersistence();
    const { scrollX, scrollY, zoom, offsetLeft, offsetTop } = api.getAppState();
    const e = api.getSceneElements().at(-1);
    return { id: e.id, type: e.type, x: (e.x + e.points[0][0] + scrollX) * zoom.value + offsetLeft,
      y: (e.y + e.points[0][1] + scrollY) * zoom.value + offsetTop };
  });
  assert.equal(stroke.type, 'freedraw');
  assert.ok(Math.hypot(stroke.x - start.x, stroke.y - start.y) < 1, JSON.stringify(stroke));
  await page.evaluate(() => clipFixture.port.undo());
  await page.waitForFunction(n => clipFixture.api.getSceneElements().length === n, count);
  await page.evaluate(() => clipFixture.port.redo());
  await page.waitForFunction(id => clipFixture.api.getSceneElements().at(-1)?.id === id, stroke.id);
  await page.evaluate(() => clipFixture.port.flushPersistence());
  const board = await page.evaluate(async lesson =>
    (await fetch('/api/archive/lessons/' + lesson + '/board')).json(), lesson);
  assert.deepEqual(board.elements.filter(e => !e.isDeleted && e.type === 'freedraw').map(e => e.id), [stroke.id]);
  assert.deepEqual(errors, []);
  console.log('Zoom, edit, pen, undo, redo and persistence passed.');
} finally {
  await browser.close();
}
