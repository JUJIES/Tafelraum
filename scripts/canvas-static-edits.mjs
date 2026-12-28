// Run with ink-performance-production-server.mjs and an isolated test archive.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { bindBrowserTestArchive } from './browser-test-archive.mjs';

const require = createRequire(new URL('../prototypes/surface-shell-a-b/package.json', import.meta.url));
const { chromium, webkit } = require('playwright');
const origin = 'http://127.0.0.1:' + Number(process.env.TAFELRAUM_INK_PERF_PORT ?? 5178);
const engine = process.argv[2] ?? 'webkit';
assert.ok(['webkit', 'chromium'].includes(engine));
const browser = await ({ chromium, webkit })[engine].launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, hasTouch: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await bindBrowserTestArchive(page.context(), origin);
  const lesson = 'static-edits-' + Date.now();
  await page.goto(origin + '/src/live/clip.browser.html?lesson=' + lesson);
  await page.waitForFunction(() => window.clipFixture?.port?.initialScene.ready);
  const tool = name => page.getByRole('button', { name, exact: true }).tap();
  await tool('Testinhalt');
  await page.waitForFunction(() => clipFixture.api.getSceneElements().length === 6);
  await tool('Auswahl');
  const count = 2100;
  await page.evaluate(count => {
    const { api } = clipFixture;
    const template = api.getSceneElements().find(e => e.type === 'rectangle');
    const boxes = Array.from({ length: count }, (_, i) => ({
      ...template, id: 'rect-' + i, index: null, seed: i + 10, versionNonce: i + 1,
      groupIds: [], boundElements: [], x: 180 + (i % 60) * 16, y: 120 + Math.floor(i / 60) * 18,
      width: 12, height: 13, angle: i % 17 === 0 ? 0.41 : 0, opacity: i % 7 === 0 ? 37 : 100,
    }));
    Object.assign(boxes.at(-1), {
      x: 300, y: 310, width: 74, height: 50, angle: 0.2, opacity: 60, backgroundColor: '#9063d4',
    });
    api.updateScene({ elements: boxes, appState: {
      scrollX: 0, scrollY: 0, zoom: { value: 1 }, selectedElementIds: {},
    } });
  }, count);
  await page.waitForFunction(n => clipFixture.api.getSceneElements().length === n, count);
  await page.evaluate(() => clipFixture.port.flushPersistence());

  // Compare the same backing store to a forced full redraw. Count draws in
  // the interaction separately so falling back everywhere cannot pass.
  const gesture = async (name, x, y, dx, dy) => {
    await tool(name);
    const result = await page.evaluate(async ({ name, x, y, dx, dy }) => {
      const { api } = clipFixture;
      const frame = () => new Promise(requestAnimationFrame);
      const settle = async () => { await frame(); await frame(); await frame(); };
      await settle();
      const canvas = document.querySelector('.canvas-engine canvas.static');
      const ctx = canvas.getContext('2d');
      const original = ctx.drawImage;
      const batches = [];
      const markerStates = [];
      const sampleMarker = () => {
        const marker = api.getSceneElements().find(e => e.customData?.role === 'marker-ribbon');
        if (!marker) throw new Error('marker removed before eraser release');
        const { id, version, versionNonce, updated, locked } = marker;
        markerStates.push({ locked, revision: { id, version, versionNonce, updated } });
      };
      if (name === 'Radierer') sampleMarker();
      let draws = 0;
      const { offsetLeft, offsetTop } = api.getAppState();
      ctx.drawImage = function (...args) { draws++; return original.apply(this, args); };
      try {
        for (let i = 0; i <= 13; i++) {
          const up = i === 13;
          const t = Math.min(1, i / 12);
          const clientX = offsetLeft + x + dx * t;
          const clientY = offsetTop + y + dy * t;
          const ink = name === 'Stift' || name === 'Marker';
          const target = document.elementFromPoint(clientX, clientY);
          target.dispatchEvent(new PointerEvent(up ? 'pointerup' : i ? 'pointermove' : 'pointerdown', {
            clientX, clientY, pointerType: ink ? 'pen' : 'mouse', pointerId: ink ? 7 : 1,
            bubbles: true, cancelable: true, isPrimary: true, button: i && !up ? -1 : 0,
            buttons: up ? 0 : 1, pressure: up ? 0 : 0.5,
          }));
          await settle();
          if (name === 'Radierer' && !up) sampleMarker();
          batches.push(draws);
          draws = 0;
        }
      } finally {
        ctx.drawImage = original;
      }
      const pixels = () => ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const before = pixels();
      api.updateScene({ appState: { scrollX: 3 } });
      await settle();
      api.updateScene({ appState: { scrollX: 0 } });
      await settle();
      const after = pixels();
      let max = 0;
      for (let i = 0; i < before.length; i++) max = Math.max(max, Math.abs(before[i] - after[i]));
      const elements = api.getSceneElements();
      return { max, batches, markerStates, count: elements.length, x: elements.find(e => e.id === 'rect-2099').x };
    }, { name, x, y, dx, dy });
    console.log(engine, name, { ...result, markerStates: result.markerStates.length });
    assert.ok(result.batches.some(n => n > 0 && n < count / 2), name);
    assert.ok(result.max <= 1, name + ' differs from a full paint');
    return result;
  };
  const drag = await gesture('Auswahl', 337, 335, 176, 54);
  assert.equal(drag.count, count);
  assert.ok(Math.abs(drag.x - 476) <= 1);
  assert.equal((await gesture('Stift', 360, 460, 120, 22)).count, count + 1);
  assert.equal((await gesture('Marker', 370, 478, 114, -8)).count, count + 2);
  // Cross the full marker and move beyond its lower edge before release.
  const erase = await gesture('Radierer', 410, 390, 0, 180);
  assert.equal(erase.count, count);
  // A transient unlock and relock must not create edits or arm autosave.
  assert.equal(erase.markerStates[0].locked, true);
  assert.ok(erase.markerStates.some(state => !state.locked));
  assert.equal(erase.markerStates.at(-1).locked, true);
  for (const state of erase.markerStates) {
    assert.deepEqual(state.revision, erase.markerStates[0].revision);
  }
  await page.evaluate(() => clipFixture.port.undo());
  await page.waitForFunction(n => clipFixture.api.getSceneElements().length === n + 2, count);
  // Cross the marker before a second move in the same frame. The fork
  // consumes the first move on rAF but flushes the latest on early release.
  for (const earlyRelease of [false, true]) {
    await tool('Radierer');
    await page.evaluate(async early => {
      const { offsetLeft, offsetTop } = clipFixture.api.getAppState();
      const target = document.querySelector('.canvas-engine canvas.interactive');
      const send = (type, y) => target.dispatchEvent(new PointerEvent(type, {
        clientX: offsetLeft + 410, clientY: offsetTop + y,
        pointerType: 'mouse', pointerId: 1, bubbles: true, cancelable: true,
        isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1,
      }));
      send('pointerdown', 390);
      send('pointermove', early ? 430 : 512);
      send('pointermove', 570);
      if (!early) await new Promise(requestAnimationFrame);
      send('pointerup', 570);
    }, earlyRelease);
    await page.waitForFunction(n => clipFixture.api.getSceneElements().length === n, count);
    await page.evaluate(() => clipFixture.port.undo());
    await page.waitForFunction(n => clipFixture.api.getSceneElements().length === n + 2, count);
  }
  await page.evaluate(() => clipFixture.port.redo());
  await page.waitForFunction(n => clipFixture.api.getSceneElements().length === n, count);
  await page.evaluate(() => clipFixture.port.flushPersistence());
  const board = await page.evaluate(async id =>
    (await fetch('/api/archive/lessons/' + id + '/board')).json(), lesson);
  assert.equal(board.elements.filter(e => !e.isDeleted).length, count);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
