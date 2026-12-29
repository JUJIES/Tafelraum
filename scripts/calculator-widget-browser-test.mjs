// Local teacher and Room with an empty synthetic lesson, no provider or external server.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localExcalidrawFonts } from '../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts';
import { createArchiveMiddleware } from '../prototypes/surface-shell-a-b/archive-server.mjs';
import { initializeEmptyArchive } from '../prototypes/surface-shell-a-b/desktop-server.mjs';

const root = fileURLToPath(new URL('../prototypes/surface-shell-a-b/', import.meta.url));
const require = createRequire(root + 'package.json');
const { createServer } = await import(require.resolve('vite'));
const { default: react } = await import(require.resolve('@vitejs/plugin-react'));
const playwright = require('playwright');
const { expect } = require('playwright/test');
const temp = await mkdtemp(join(tmpdir(), 'calculator-widget-'));
let server, browser;
try {
  const archive = join(temp, 'archive');
  await initializeEmptyArchive(archive);
  server = await createServer({
    root,
    configFile: false,
    cacheDir: join(temp, 'vite'),
    define: { __TAFELRAUM_VERSION__: JSON.stringify('calculator-widget-check') },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      react(),
      localExcalidrawFonts(),
      {
        name: 'room-archive',
        configureServer(vite) {
          vite.middlewares.use(createArchiveMiddleware(archive));
        },
      },
    ],
  });
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const engine = playwright[process.argv[2] ?? 'chromium'];
  browser = await engine.launch();
  const mouse = process.argv.includes('--mouse');
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, hasTouch: !mouse });
  context.setDefaultTimeout(15000);
  const errors = [];
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && !url.pathname.startsWith('/api/live/')) return route.continue();
    errors.push(url.pathname);
    return route.abort();
  });
  const host = await context.newPage();
  await host.goto(origin + '/src/live/clip.browser.html?lesson=lesson-start');
  await host.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await host.evaluate(() => window.clipFixture.port.placeCalculator({ clientX: 560, clientY: 490 }));
  const calc = host.locator('.calculator-widget');
  await calc.waitFor();
  const popup = host.waitForEvent('popup');
  await host.evaluate(() => {
    const { room } = window.clipFixture;
    room.setCanvas();
    return room.start();
  });
  const room = await popup;
  const projected = room.locator('.calculator-widget');
  await projected.waitFor();
  await host.waitForFunction(() => window.clipFixture.room.state.ready);
  assert.notEqual(
    await calc.getAttribute('data-calculator-id'),
    await projected.getAttribute('data-calculator-id'),
  );
  if (mouse) {
    for (const view of [calc, projected]) {
      assert.ok(await view.evaluate(() => matchMedia('(hover: hover)').matches));
      const housing = view.locator('.calculator-case');
      const idle = await housing.screenshot();
      for (const key of ['sin', '8', '=']) {
        await view.locator('[data-key="' + key + '"]').hover();
        const hovered = await housing.screenshot({ animations: 'disabled' });
        assert.ok(idle.equals(hovered), 'Hover changed the calculator over ' + key);
      }
      // At the end of the input, right arrow leaves the LCD unchanged even on release.
      const arrow = view.locator('[data-key="→"]');
      const lcd = view.locator('.lcd');
      const eight = view.locator('[data-key="8"]');
      const display = await lcd.screenshot();
      const label = await eight.screenshot();
      const pointer = view.page().mouse;
      const box = await arrow.boundingBox();
      await pointer.move(box.x + box.width * 0.7, box.y + box.height * 0.4);
      const settle = () => arrow.evaluate(async (key) => {
        await Promise.all(key.getAnimations({ subtree: true }).map((animation) => animation.finished));
      });
      await pointer.down();
      await expect(arrow).toHaveClass(/down/);
      await settle();
      // Browser screenshots can miss the native WebKit compositor switching to a 3D layer.
      const pressed = await arrow.locator('.cap').evaluate((cap) => {
        const matrix = new DOMMatrixReadOnly(getComputedStyle(cap).transform);
        return matrix.is2D && matrix.f > 0 && matrix.a < 1 && matrix.d < 1;
      });
      assert.ok(pressed, 'Only the key face should sink in 2D');
      assert.ok(display.equals(await lcd.screenshot()), 'Held key changed the LCD');
      assert.ok(label.equals(await eight.screenshot()), 'Held key changed another key');
      await pointer.up();
      await expect(arrow).not.toHaveClass(/down/);
      await settle();
      assert.ok(display.equals(await lcd.screenshot()), 'LCD changed after release');
      assert.ok(label.equals(await eight.screenshot()), 'Another key changed after release');
    }
  }
  const tap = async (view, ...keys) => {
    for (const key of keys) {
      const button = view.locator('[data-key="' + key + '"]');
      if (mouse) await button.click();
      else await button.tap();
    }
  };
  const check = async (text) => {
    for (const view of [calc, projected]) await expect(view.locator('.readout')).toHaveText(text);
  };
  const sound = (view) => view.getByRole('button', { name: 'Tastenton' });
  const soundBox = await sound(calc).boundingBox();
  assert.ok(soundBox.width >= 48 && soundBox.height >= 48);
  const checkSound = async (enabled) => {
    for (const view of [calc, projected]) await expect(sound(view)).toHaveAttribute('aria-pressed', String(enabled));
  };
  await checkSound(true);
  if (mouse) await sound(projected).click();
  else await sound(projected).tap();
  await checkSound(false);
  await sound(calc).press('Enter');
  await checkSound(true);
  await check('0');
  const eight = projected.locator('[data-key="8"]');
  const box = await eight.boundingBox();
  assert.ok(box.width >= 48 && box.height >= 48);
  await room.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await room.mouse.down();
  await expect(eight).toHaveClass(/down/);
  await room.mouse.move(5, 5);
  await room.mouse.up();
  await expect(eight).not.toHaveClass(/down/);
  await check('0');
  await tap(projected, '√', '3', '²', '+', '4', '²', ')', '=');
  await check('5');
  const checkCase = async (view) => {
    const box = await view.boundingBox(),
      face = await view.locator('.calculator-face').boundingBox();
    assert.ok(
      Math.abs(face.x + face.width / 2 - (box.x + box.width / 2)) < 2,
      'Key focus must not scroll the housing',
    );
    assert.ok(Math.abs(face.y + face.height / 2 - (box.y + box.height / 2)) < 3);
  };
  await checkCase(projected);
  const show = calc.getByTitle('Taschenrechner zeigen');
  await expect(show).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await show.click();
  await host.waitForFunction(
    () => window.clipFixture.room.state.ready && window.clipFixture.room.state.target.kind === 'material',
  );
  await host.waitForFunction(() => window.clipFixture.room.getPreviewSnapshot()?.roomCalculators?.length === 1);
  assert.equal(await host.evaluate(() => window.clipFixture.room.getPreviewSnapshot().scene.elements.length), 0,
    'The material frame must draw the calculator only in the widget layer');
  await expect(show).toHaveAttribute('aria-pressed', 'true');
  const outline = host.locator('.clip-frame.is-active .clip-material-outline');
  await expect(outline).toHaveCSS('border-width', '3px');
  await expect(outline).toHaveCSS('border-radius', '4px');
  await expect(host.locator('.clip-number')).toHaveCount(0);
  await tap(calc, 'sin', '3', '0', ')', '=');
  await check('0,5');
  await tap(projected, '=');
  await check('1 / 2');
  await tap(projected, 'AC', '2', '×10ˣ', '3', '=');
  await check('2000');
  await tap(projected, 'AC', '8', '8', '+', '2', '=');
  await check('90');
  await checkCase(projected);
  await room.reload();
  await check('90');
  await checkCase(projected);
  await tap(projected, '+', '1', '=');
  await check('91');
  await room.close();
  await host.reload();
  await expect(calc.locator('.readout')).toHaveText('0');
  assert.deepEqual(errors, []);
  console.log(engine.name() + (mouse ? ' mouse' : ' touch') + ': calculator, Room, focused view, reload passed');
} finally {
  await browser?.close();
  await server?.close();
  await rm(temp, { recursive: true, force: true });
}
