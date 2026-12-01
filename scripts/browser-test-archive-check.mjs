// A real browser exercises both an isolated archive and an ordinary replacement on the same port.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { bindBrowserTestArchive, browserTestArchiveMiddleware, createBrowserTestArchive } from './browser-test-archive.mjs';
import { initializeEmptyArchive } from '../prototypes/surface-shell-a-b/desktop-server.mjs';
import { createArchiveMiddleware } from '../prototypes/surface-shell-a-b/archive-server.mjs';

const require = createRequire(new URL('../prototypes/surface-shell-a-b/package.json', import.meta.url));
const { chromium } = require('playwright');
const root = await createBrowserTestArchive();
const ordinary = await mkdtemp(path.join(tmpdir(), 'tafelraum-ordinary-fixture-'));
let browser, server;
try {
  await initializeEmptyArchive(root);
  await initializeEmptyArchive(ordinary);
  assert.throws(() => browserTestArchiveMiddleware(ordinary), /created by this browser test process/);
  const original = await readFile(path.join(ordinary, 'archive.json'));
  let middleware = browserTestArchiveMiddleware(root);
  server = createServer((req, res) => middleware(req, res, () => {
    res.writeHead(req.url === '/' ? 200 : 404, { 'Content-Type': 'text/html' });
    res.end('<title>QA</title>');
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless:true, executablePath:process.env.CHROME_EXECUTABLE || undefined });
  const context = await browser.newContext({serviceWorkers:'block'});
  await bindBrowserTestArchive(context, origin);
  const page = await context.newPage();
  await page.goto(origin);
  const writeClass = id => page.evaluate(async id => (await fetch('/api/archive/classes', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id, label:id})
  })).status, id);
  assert.equal(await writeClass('isolated'), 200);
  assert.ok(JSON.parse(await readFile(path.join(root, 'archive.json'))).classes.some(c => c.id === 'isolated'));
  middleware = createArchiveMiddleware(ordinary);
  await assert.rejects(bindBrowserTestArchive(context, origin), /No isolated browser test archive/);
  await page.reload();
  assert.equal(await writeClass('must-not-appear'), 404);
  assert.deepEqual(await readFile(path.join(ordinary, 'archive.json')), original);
  console.log('Chromium: isolated write confirmed; ordinary host and replacement on the same port refused.');
} finally {
  await browser?.close();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  await Promise.all([root, ordinary].map(dir => rm(dir, {recursive:true, force:true})));
}
