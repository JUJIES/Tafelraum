// Use the packaged HTML, a real service restart, and one persistent browser origin.
import { chromium, webkit } from 'playwright';
import { build } from 'vite';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { createDesktopServer, initializeEmptyArchive } from './desktop-server.mjs';

const dataRoot = await mkdtemp(join(tmpdir(), 'tr-archive-session-'));
const webRoot = join(dataRoot, 'web');
const browser =
  process.argv[2] === 'chromium'
    ? await chromium.launch({ channel: 'chromium' })
    : await webkit.launch({ executablePath: process.env.WEBKIT_PATH });
try {
  await build({ root: import.meta.dirname, logLevel: 'error', build: { outDir: webRoot } });
  const context = await browser.newContext();
  const canvas = await context.newPage();
  const png = async (width) =>
    Buffer.from(
      await canvas.evaluate((width) => {
        const el = document.createElement('canvas');
        el.width = width;
        el.height = 1;
        return el.toDataURL().split(',')[1];
      }, width),
      'base64',
    );
  const loadImage = (page) =>
    page.evaluate(async () => {
      const img = new Image();
      const generation = document.querySelector('meta[name=tafelraum-session]').content.split('.')[1];
      img.src =
        '/api/archive/lessons/lesson-start/materials/file?path=Demo.png&trSession=' +
        generation +
        '&probe=' +
        crypto.randomUUID();
      try {
        await img.decode();
        return img.naturalWidth;
      } catch {
        return 0;
      }
    });
  let port = 0,
    previous;
  const second = 'b'.repeat(64);
  const names = {
    main: 'Schuljahr 2026/27',
    [second]: 'Fortbildung Medienpädagogik und Unterrichtsentwicklung – Semester 2027',
  };
  const classes = { main: '7b', [second]: 'LeistungskursMediengestaltungUndKommunikation2027' };
  for (const archiveId of ['main', second, 'main']) {
    const archiveRoot =
      archiveId === 'main'
        ? join(dataRoot, 'unterrichtsarchiv')
        : join(dataRoot, 'archives', archiveId, 'unterrichtsarchiv');
    if (await initializeEmptyArchive(archiveRoot)) {
      const f = join(archiveRoot, 'archive.json');
      const doc = JSON.parse(await readFile(f));
      doc.classes[0].label = classes[archiveId];
      doc.catalog.lessons[0].title = archiveId === 'main' ? 'Only in A' : 'Only in B';
      await writeFile(f, JSON.stringify(doc));
      const dir = join(
        archiveRoot,
        'faecher/subject-start/reihen/series-start/stunden/lesson-start/material',
      );
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'Demo.png'), await png(archiveId === 'main' ? 1 : 2));
    }
    const server = await createDesktopServer({ archiveRoot, archiveId, webRoot, dataRoot, port });
    try {
      port = server.address().port;
      const base = 'http://127.0.0.1:' + port;
      if (previous) {
        assert.equal(await previous.evaluate(async () => (await fetch('/api/archive')).status), 409);
        // WebKit can satisfy repeated img.src from its decoded-image cache.
        // Require an actual delayed request, including the server's rejection.
        const late = previous.waitForResponse((response) => response.url().includes('probe='), {
          timeout: 5000,
        });
        assert.equal(await loadImage(previous), 0, 'an old window cannot load new bytes');
        assert.equal((await late).status(), 409);
        await previous.close();
      }
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.addInitScript(
        ({ active, entries }) => {
          window.confirmed = [];
          window.isTauri = true;
          window.handlers = {};
          window.ack = [];
          window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
          window.__TAURI_INTERNALS__ = {
            metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
            transformCallback: (fn) => fn,
            unregisterCallback: () => {},
            invoke: async (cmd, args) => {
              if (cmd === 'plugin:event|listen') {
                window.handlers[args.event] = args.handler;
                return 1;
              }
              if (cmd === 'confirm_desktop_persistence') window.ack.push(args);
              if (cmd === 'manage_archives') {
                if (args.action === 'ready') window.confirmed.push(args.id);
                if (args.action === 'open') window.requestedArchive = args.id;
                if (args.action === 'rename') entries.find((e) => e.id === args.id).name = args.name;
                return structuredClone({ active, entries });
              }
              return null;
            },
          };
        },
        { active: archiveId, entries: Object.entries(names).map(([id, name]) => ({ id, name })) },
      );
      const pause = Promise.withResolvers(),
        pending = Promise.withResolvers();
      await page.route('**/api/archive', async (route) => {
        if (route.request().method() === 'GET') {
          pending.resolve();
          await pause.promise;
        }
        await route.continue();
      });
      await page.goto(base);
      await Promise.race([
        pending.promise,
        new Promise((_, reject) => setTimeout(() => reject(Error('missing profile')), 8000)),
      ]);
      assert.deepEqual(await page.evaluate(() => window.confirmed), []);
      assert.equal(await page.locator('.archive-picker-trigger').count(), 0);
      pause.resolve();
      await page.waitForFunction(() => window.confirmed.length > 0, undefined, { timeout: 8000 });
      assert.deepEqual(await page.evaluate(() => window.confirmed), [archiveId]);
      await page.waitForSelector('.settings-trigger', { timeout: 20000 });
      const key = (archiveId === 'main' ? '' : 'archive:' + archiveId + ':') + 'surface-lab-active-lesson';
      await page.waitForFunction((k) => localStorage.getItem(k) === 'lesson-start', key, { timeout: 15000 });
      const title = archiveId === 'main' ? 'Only in A' : 'Only in B';
      await page.getByText(title, { exact: true }).first().waitFor({ state: 'attached', timeout: 8000 });
      assert.equal(
        await page.getByText(archiveId === 'main' ? 'Only in B' : 'Only in A', { exact: true }).count(),
        0,
      );
      assert.equal(await loadImage(page), archiveId === 'main' ? 1 : 2);
      const picker = page.locator('.archive-picker-trigger');
      const classPicker = page.locator('.class-picker-trigger');
      const toggle = page.locator('.archive-toggle');
      if ((await toggle.getAttribute('aria-expanded')) === 'false') await page.locator('.archive-edge').click();
      await picker.waitFor({ timeout: 4000 });
      await page.waitForFunction(
        () => document.querySelector('.archive-panel').getBoundingClientRect().x === 0,
      );
      assert.equal(await picker.textContent(), names[archiveId]);
      assert.equal(await picker.getAttribute('title'), names[archiveId]);
      assert.equal(await classPicker.getAttribute('title'), classes[archiveId]);
      for (const width of [960, 1366]) {
        await page.setViewportSize({ width, height: 768 });
        const [a, c, t] = await Promise.all([picker, classPicker, toggle].map((b) => b.boundingBox()));
        assert(a.width >= 48 && c.width >= 48 && a.height === 48 && c.height === 48);
        assert(a.x + a.width <= c.x && c.x + c.width <= t.x);
        for (const trigger of [picker, classPicker]) {
          assert.equal(
            await trigger.locator('span').evaluate((s) => s.scrollWidth > s.clientWidth),
            archiveId === second || (width === 960 && trigger === picker),
          );
        }
      }
      const snap = async (file) => {
        if (!process.env.ARCHIVE_HEADER_SHOTS) return;
        await page.mouse.move(800, 450);
        await page.screenshot({
          path: join(process.env.ARCHIVE_HEADER_SHOTS, file + '.png'),
          clip: { x: 0, y: 0, width: 536, height: 326 },
        });
      };
      await snap(archiveId === 'main' ? (previous ? 'zurueck' : 'klasse') : 'lang');
      await classPicker.click();
      const menu = await page.locator('.class-picker-popover').boundingBox();
      assert(menu.x >= 0 && menu.x + menu.width <= 304);
      await snap('klassen-' + (archiveId === 'main' ? 'kurz' : 'lang'));
      await page.keyboard.press('Escape');
      await picker.press('Enter');
      const manager = page.locator('dialog.archive-manager[open]');
      await manager.getByText(names[archiveId], { exact: true }).waitFor({ timeout: 4000 });
      if (!previous) {
        await manager.getByRole('button', { name: 'Umbenennen · ' + names.main }).click();
        await manager.locator('input').fill('Schuljahr 2027/28');
        await manager.getByRole('button', { name: 'Umbenennen', exact: true }).click();
        await manager.getByText('Schuljahr 2027/28', { exact: true }).waitFor();
        assert.equal(await picker.textContent(), 'Schuljahr 2027/28');
        names.main = 'Schuljahr 2027/28';
      }
      assert(await manager.evaluate((dialog) => dialog.contains(document.activeElement)));
      await page.keyboard.press('Escape');
      await manager.waitFor({ state: 'hidden', timeout: 3000 });
      await toggle.click();
      await page.locator('.archive-edge').click();
      assert.equal(await picker.textContent(), names[archiveId]);
      if (!previous) {
        const peer = await context.newPage();
        await peer.goto(base);
        await peer
          .getByText('Only in A', { exact: true })
          .first()
          .waitFor({ state: 'attached', timeout: 12000 });
        await peer.waitForTimeout(1400);
        const saved = peer.waitForResponse(
          (res) =>
            res.url().endsWith('/lesson-start/board') &&
            res.request().method() === 'PUT' &&
            res.status() === 200,
          { timeout: 10000 },
        );
        await peer.getByRole('button', { name: 'Stift', exact: true }).click();
        await peer.mouse.move(600, 400);
        await peer.mouse.down();
        await peer.mouse.move(700, 450, { steps: 12 });
        await peer.mouse.up();
        await saved;
        const readPeerBoard = async () =>
          await (await fetch(base + '/api/archive/lessons/lesson-start/board')).text();
        const latest = await readPeerBoard();
        assert(JSON.parse(latest).elements.length > 0);
        const writes = [];
        page.on('request', (req) => {
          if (req.method() === 'PUT' && req.url().endsWith('/board')) writes.push(req.url());
        });
        await page.evaluate(() => window.handlers['tafelraum-flush-before-exit']({ payload: 31 }));
        assert.deepEqual(await page.evaluate(() => window.ack), [{ id: 31, saved: true }]);
        assert.deepEqual(writes, [], 'clean teacher window must not submit another board revision');
        assert.equal(await readPeerBoard(), latest);
        const paused = peer.locator('dialog[open]').filter({ hasText: 'Wird gespeichert' });
        await paused.waitFor({ timeout: 4000 });
        await page.evaluate(() => window.handlers['tafelraum-exit-released']({}));
        await paused.waitFor({ state: 'detached', timeout: 4000 });
        await peer.close();
        console.log('native save and release events, no duplicate board write');
      }
      if (!previous || archiveId === second) {
        const next = archiveId === 'main' ? second : 'main';
        await picker.click();
        await manager.getByRole('button', { name: 'Öffnen', exact: true }).click();
        await manager.getByText(names[next], { exact: true }).waitFor();
        await manager.getByRole('button', { name: 'Öffnen und neu starten' }).click();
        await page.waitForFunction((id) => window.requestedArchive === id, next, { timeout: 5000 });
        // Only a new, confirmed session can replace the active label.
        assert.equal(await picker.textContent(), names[archiveId]);
      }
      assert.deepEqual(errors, []);
      console.log(title, 'verified, same lesson ID, same origin');
      previous = page;
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  }
  const rescue = await createDesktopServer({
    archiveRoot: join(dataRoot, 'missing'),
    archiveId: 'recovery',
    webRoot,
    dataRoot,
    port,
  });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (cmd, args) => {
          if (cmd === 'manage_archives' && args.action === 'list') {
            window.attempts = (window.attempts ?? 0) + 1;
            if (window.attempts === 1) throw 'service';
            return {
              active: 'main',
              entries: [
                { id: 'main', name: 'Kurs A' },
                { id: 'b', name: 'Kurs B' },
              ],
            };
          }
          return null;
        },
      };
    });
    const base = 'http://127.0.0.1:' + port;
    await page.goto(base);
    const dialog = page.locator('.archive-manager[open]');
    const retry = dialog.getByRole('button', { name: 'Erneut versuchen' });
    await retry.click({ timeout: 8000 });
    await retry.waitFor({ state: 'hidden', timeout: 4000 });
    await dialog.getByText('Kurs B').waitFor({ timeout: 8000 });
    await page.keyboard.press('Escape');
    assert(await dialog.isVisible());
    assert.equal(await dialog.getByRole('button', { name: 'Schließen' }).count(), 0);
    await dialog.getByRole('button', { name: 'Öffnen' }).click();
    await dialog.getByRole('button', { name: 'Zurück' }).click();
    assert.equal((await fetch(base + '/api/archive')).status, 503);
    assert.equal((await fetch(base + '/api/canvas-agent/sessions')).status, 503);
    if (process.env.RESCUE_SCREENSHOT) await page.screenshot({ path: process.env.RESCUE_SCREENSHOT });
    console.log('recovery UI with archive and agent endpoints closed');
  } finally {
    rescue.closeAllConnections();
    await new Promise((resolve) => rescue.close(resolve));
  }
} finally {
  await browser.close();
  await rm(dataRoot, { recursive: true, force: true });
}
