import {summarize} from '../../scripts/compare-desktop-performance.mjs';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium, webkit} from 'playwright';
import {createDesktopServer, initializeEmptyArchive} from './desktop-server.mjs';

// Exercise the actual production editor before diagnostics start their own
// frame sampling. Count scheduling only, leaving all callbacks untouched.
async function checkIdleCanvas(page) {
  const canvas = page.locator('.canvas-engine canvas.excalidraw__canvas.interactive');
  await canvas.waitFor({state: 'visible'});
  const box = await canvas.boundingBox();
  assert.ok(box, 'The first board must be measurable before checking the pointer');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down('y');
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 20);
  const laser = page.locator('.canvas-engine .live-laser-overlay');
  await laser.waitFor({state: 'visible'});
  await page.keyboard.up('y');
  await laser.waitFor({state: 'hidden'});
  const frames = await page.evaluate(async () => {
    const schedule = window.requestAnimationFrame;
    let count = 0;
    window.requestAnimationFrame = callback => {
      count++;
      return schedule(callback);
    };
    try {
      await new Promise(resolve => setTimeout(resolve, 700));
      if (document.hidden) throw new Error('Idle probe requires a visible editor');
      return count;
    } finally {
      window.requestAnimationFrame = schedule;
    }
  });
  assert.ok(frames < 6, 'The idle board kept requesting frames: ' + frames);
}

for (const [engine, large] of [[webkit, false], [webkit, true], [chromium, false]]) {
  const root = await mkdtemp(join(tmpdir(), 'performance-fixture-'));
  const archiveRoot = join(root, 'archive');
  const reports = join(root, 'performance');
  let server, browser;
  try {
    await initializeEmptyArchive(archiveRoot);
    const file = join(archiveRoot, 'archive.json');
    const archive = JSON.parse(await readFile(file, 'utf8'));

    if (large) {
      for (let i = 0; i < 250; i++) {
        const id = 'lesson-synthetic-' + i;
        archive.catalog.lessons.push({...archive.catalog.lessons[0], materialBase: undefined, id, title: 'Private fixture ' + i});
        archive.catalog.lessonOrderBySeriesId['series-start'].push(id);
      }
      await writeFile(file, JSON.stringify(archive));
    }
    server = await createDesktopServer({archiveRoot, webRoot: join(import.meta.dirname, 'dist')});
    const origin = 'http://127.0.0.1:' + server.address().port;
    browser = await engine.launch();
    const page = await browser.newPage({viewport: {width: 1024, height: 680}});
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    await page.goto(origin + '/?dev=1');
    if (!large) await checkIdleCanvas(page);
    const open = async () => {
      await page.locator('[data-ui="settings-toggle"]').click();
      await page.locator('[aria-controls="performance-controls"]').click();
    };
    await open();
    await assert.rejects(readdir(reports), {code: 'ENOENT'});
    const controls = page.locator('#performance-controls');
    await controls.getByRole('switch').click();
    await page.reload();
    await open();
    assert.equal(await controls.getByRole('switch').getAttribute('aria-checked'), 'false');
    const stop = controls.getByText('Messung beenden');
    await stop.waitFor();
    await page.evaluate(async () => {
      await fetch('/api/archive');
      await new Promise(resolve => requestAnimationFrame(resolve));
      const end = performance.now() + 140;
      while (performance.now() < end) { /* deliberate test-only frame gap */ }
    });
    await controls.getByText(/FPS/).waitFor();
    await page.waitForFunction(() => parseInt(document.querySelector('#performance-controls p:nth-of-type(2)').textContent) >= 2);
    await stop.click();
    await controls.getByRole('status').waitFor();
    const names = await readdir(reports);
    assert.equal(names.length, 1);
    const text = await readFile(join(reports, names[0]), 'utf8');
    assert.doesNotMatch(text, /Private fixture|lesson-start|Erster Unterricht|lesson-synthetic/);
    const [header, ...samples] = text.trim().split('\n').map(line => JSON.parse(line));
    assert.equal(header.startup, true);
    assert.ok(samples.some(s => s.over100 && s.frames && s.requests.catalog));
    assert.ok(samples.some(s => s.lessons >= (large ? 251 : 1)));
    assert.ok(samples.some(s => s.events.some(e => e.phase === 'catalog')));
    assert.equal(samples.at(-1).stopped, true);
    assert.deepEqual(errors, []);
    const report = summarize(text);
    assert.ok(report.worstGapMs >= 100 && report.spikes.length && report.fps > 0 && report.firstSceneMs > 0);
    console.log(engine.name(), report.lessons, report.firstSceneMs, report.worstGapMs);
    await controls.getByText('Jetzt messen').click();
    await stop.click();
    await controls.getByRole('status').waitFor();
    assert.equal((await readdir(reports)).length, 2);
  } finally {
    await browser?.close();
    server?.closeAllConnections();
    server?.close();
    await rm(root, {force: true, recursive: true});
  }
}
