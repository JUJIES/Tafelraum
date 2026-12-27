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
const browser = await ({ chromium, webkit })[engine].launch();
try {
  for (const [images, strokes] of [[20, 100], [50, 500], [100, 2000]]) {
    for (const motion of ['pan', 'wheel']) {
      const page = await browser.newPage({ deviceScaleFactor, viewport: { width: 1440, height: 1000 }, locale: 'de-DE' });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await bindBrowserTestArchive(page.context(), origin);
      await page.goto(`${origin}/src/live/clip.browser.html?shadows&lesson=camera-${motion}-${Date.now()}`);
      await page.waitForFunction(() => window.clipFixture?.port?.initialScene.ready);
      const click = name => page.getByRole('button', { name, exact: true }).click();
      await click('Testbild');
      await page.waitForFunction(() => clipFixture.api.getSceneElements().some(e => e.type === 'image'));
      await click('Stift');
      await page.mouse.move(900, 700);
      await page.mouse.down();
      await page.mouse.move(950, 740, { steps: 10 });
      await page.mouse.up();
      await page.waitForFunction(() => clipFixture.api.getSceneElements().some(e => e.type === 'freedraw'));
      await click('Hand');
      await page.evaluate(({ images, strokes }) => {
        const { api } = clipFixture;
        const template = type => api.getSceneElements().find(e => e.type === type);
        const image = template('image'), stroke = template('freedraw');
        const copy = (e, i) => ({
          ...e, id: e.type + i, index: null, groupIds: [], seed: 10 + i, versionNonce: 100 + i,
        });
        const elements = Array.from({ length: images }, (_, i) => ({
          ...copy(image, i), x: (i % 7) * 192, y: Math.floor(i / 7) * 150, width: 180, height: 120,
        }));
        for (let i = 0; i < strokes; i++) {
          const points = Array.from({ length: 32 }, (_, j) => [j * 2, Math.sin(j * .33) * 6]);
          elements.push({
            ...copy(stroke, i), x: (i * 71) % 1300, y: Math.floor(i / 18) * 24 + 10,
            width: 62, height: 12, points, pressures: points.map(() => .5),
            simulatePressure: false, lastCommittedPoint: null,
          });
        }
        api.updateScene({ elements, appState: { scrollX: 0, scrollY: 0, zoom: { value: 1 }, selectedElementIds: {} } });
      }, { images, strokes });
      await page.waitForFunction(n => clipFixture.api.getSceneElements().length === n, images + strokes);
      await page.waitForTimeout(800);
      const result = await page.evaluate(async motion => {
        const { api, port } = clipFixture;
        const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now())));
        const intervals = [];
        let last = await frame();
        for (let i = 1; i <= 70; i++) {
          if (motion === 'pan') api.updateScene({ appState: { scrollY: -i * 5 } });
          else document.querySelector('.canvas-engine canvas.interactive').dispatchEvent(new WheelEvent('wheel', {
            clientX: 700, clientY: 500, ctrlKey: true, deltaY: i < 40 ? 4 : -4, bubbles: true, cancelable: true,
          }));
          const now = await frame();
          if (i > 10) intervals.push(now - last);
          last = now;
        }
        await frame();
        await port.flushPersistence();
        const { scrollX, scrollY, zoom } = api.getAppState();
        const elements = api.getSceneElements();
        // The first visible image can change during the pan. Check all
        // visible centres after timing, including the new origin and zoom.
        const layer = document.querySelector('.material-shadow-layer').getBoundingClientRect();
        const shadows = [...document.querySelectorAll('.material-shadow-frame.has-material-shadow')]
          .map(node => node.getBoundingClientRect());
        const visible = elements.filter(e => e.type === 'image').map(e => ({
          x: (e.x + e.width / 2 + scrollX) * zoom.value,
          y: (e.y + e.height / 2 + scrollY) * zoom.value,
        })).filter(p => p.x >= 0 && p.x < layer.width && p.y >= 0 && p.y < layer.height);
        const aligned = visible.every(({ x, y }) => shadows.some(s =>
          Math.abs(s.x + s.width / 2 - layer.x - x) < 1 && Math.abs(s.y + s.height / 2 - layer.y - y) < 1));
        intervals.sort((a, b) => a - b);
        return {
          images: elements.filter(e => e.type === 'image').length,
          strokes: elements.filter(e => e.type === 'freedraw').length,
          visible: visible.length, aligned, scrollY, zoom: zoom.value, medianMs: (intervals[29] + intervals[30]) / 2,
          p95Ms: intervals[56], maxMs: intervals.at(-1),
        };
      }, motion);
      assert.equal(result.images, images);
      assert.equal(result.strokes, strokes);
      assert.ok(result.visible && result.aligned, 'Visible image shadows follow the viewport');
      if (motion === 'pan') assert.equal(result.scrollY, -350);
      else assert.notEqual(result.zoom, 1);
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ engine, deviceScaleFactor, motion, ...result }));
      await page.context().close();
    }
  }
} finally {
  await browser.close();
}
