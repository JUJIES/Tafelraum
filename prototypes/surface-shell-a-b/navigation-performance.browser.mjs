// Run a production build on loopback with an isolated, generated archive.
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {webkit, chromium} from 'playwright';

const switchesOnly = process.env.SWITCHES_ONLY === '1';
const dense = process.env.DENSE === '1';
const resources = process.argv[2] && resolve(process.argv[2]);
const webRoot = resources ? join(resources, 'web') : join(import.meta.dirname, 'dist');
const {initializeEmptyArchive, createDesktopServer} = await import(resources
  ? pathToFileURL(join(resources, 'server/desktop-server.mjs')).href : './desktop-server.mjs');
const root = await mkdtemp(join(tmpdir(), 'navigation-'));
const archiveRoot = join(root, 'archive');
let browser, server;
try {
  await initializeEmptyArchive(archiveRoot);
  const file = join(archiveRoot, 'archive.json');
  const data = JSON.parse(await readFile(file, 'utf8'));
  for (let n = 1; n < 88; n++) {
    const id = 'lesson-synthetic-' + n;
    data.catalog.lessons.push({...data.catalog.lessons[0], materialBase: undefined, id, title: 'Lesson ' + n});
    data.catalog.lessonOrderBySeriesId['series-start'].push(id);
  }
  await writeFile(file, JSON.stringify(data));
  server = await createDesktopServer({archiveRoot, webRoot});
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const {id} of data.catalog.lessons.slice(0, 2)) {
    const marker = {
      id: "marker-" + id, type: "rectangle", x: 420, y: 240, width: 100, height: 90, angle: 0,
      strokeColor: "#253b51", backgroundColor: "#adceec", fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid",
      roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 3, version: 1,
      versionNonce: 7, isDeleted: false, boundElements: [], updated: 1, link: null, locked: false,
    };
    const response = await fetch(origin + "/api/archive/lessons/" + id + "/board", {method: "PUT",
      headers: {"Content-Type": "application/json", "If-None-Match": "*"},
      body: JSON.stringify({schemaVersion: 1, elements: Array.from({length: dense ? 480 : 24}, (_, i) => ({
        ...marker, id: marker.id + '-' + i, x: (i % 6) * 112, y: Math.floor(i / 6) * 105,
      })), viewport: {scrollX: 0, scrollY: 0, zoom: {value: 1}}}),
    });
    assert.equal(response.status, 200);
  }
  browser = await (process.env.ENGINE === 'chromium' ? chromium : webkit).launch();
  const page = await browser.newPage({viewport: {width: 1440, height: 900}, locale:'de-DE'});
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
  // Simulate the same conversation across switches without a model or login.
  let fullReads = 0, unboundReads = 0;
  const messages = Array.from({length: 18}, (_, i) => ({
    turnId: 'old-' + i, status: 'completed', question: 'Frage ' + i,
    answer: 'Eine **kurze** Antwort. '.repeat(8),
  }));
  await page.route(origin + '/?dev=1', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('<head>', '<head><meta name="tafelraum-lesson-chat" content="synthetic">');
    await route.fulfill({response, body});
  });
  await page.route(origin + '/_agent-experiment/**', route => {
    const url = new URL(route.request().url());
    if (!url.pathname.endsWith('/state')) return route.abort();
    const lessonId = url.searchParams.get('lesson');
    const full = url.searchParams.get('version') !== '1';
    if (full) fullReads++;
    if (full && !lessonId) unboundReads++;
    return route.fulfill({json: {
      lessonId, status: {phase:'connected'}, busy: false, connectionId:'synthetic', chatVersion:1,
      conversationId:'current', revision:1, draftVersion:0,
      ...(full && {messages, conversations:[{id:'current', title:'Probe', revision:1, status:'active'}]}),
    }});
  });
  const phases = [];
  let boardWrites = 0;
  await page.addInitScript(() => {
    localStorage.setItem('tafelraum-performance-next', '1');
    window.snapshotWrites = 0;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'canvas-snapshots') window.snapshotWrites++;
      return put.apply(this, args);
    };
  });
  page.on('request', request => {
    if (request.method() === 'PUT' && request.url().endsWith('/board')) boardWrites++;
    if (request.url() === origin + '/api/desktop/performance' && request.method() === 'POST')
      phases.push(...(request.postDataJSON().events ?? []));
  });
  await page.goto(origin + '/?dev=1');
  await page.locator('.canvas-engine .excalidraw').waitFor();
  await page.locator('.lesson-link').nth(1).waitFor();
  fullReads = unboundReads = 0;
  const metrics = await page.evaluate(async switchesOnly => {
    const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now())));
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    await wait(500);
    const results = [];
    const workspace = document.querySelector('.workspace');
    const rect = () => {
      const {x,y,width,height} = workspace.getBoundingClientRect();
      return [x,y,width,height].join(',');
    };
    for (let run = 0; run < 6; run++) {
      if (run === 1) window.warmWrites = window.snapshotWrites;
      for (const [action, element] of [
        ['archive', '.archive-toggle'], ['archive', '.archive-edge'],
        ['toolbar', '.toolbar-visibility-button'], ['toolbar', '.toolbar-recall'],
        ['lesson', 1], ['lesson', 0],
      ]) {
        if (switchesOnly && action !== 'lesson') continue;
        const button = typeof element === 'string' ? document.querySelector(element) : document.querySelectorAll('.lesson-link')[element];
        if (!button || button.closest('[inert]')) throw Error('Unavailable ' + element);
        const initial = rect();
        const canvas = document.querySelector('.canvas-engine');
        let previous = initial, first, last, worst = 0, changes = 0;
        const start = await frame();
        let now = start;
        button.click();
        do {
          const next = await frame();
          worst = Math.max(worst, next - now);
          now = next;
          const value = action === 'lesson' ? String(canvas.isConnected) : rect();
          if (action === 'lesson' ? !canvas.isConnected && !first : value !== previous) {
            first ??= now - start;
            last = now - start;
            previous = value;
            changes++;
          }
        } while (now - start < 510);
        if (!changes || (action === 'lesson' && !button.matches('[aria-current=page]'))) throw Error('No change: ' + action);
        if (run) results.push({action, first, last, worst, changes});
      }
    }
    return results;
  }, switchesOnly);
  // Wait for the next desktop diagnostic sample, including the final ready event.
  await page.waitForTimeout(2200);
  await page.emulateMedia({reducedMotion: 'reduce'});
  for (const selector of ['.archive-toggle', '.archive-edge', '.toolbar-visibility-button', '.toolbar-recall']) {
    await page.locator(selector).press('Enter');
    const moving = await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return ['.app-shell', '.workspace'].some(selector =>
        document.querySelector(selector).getAnimations().some(animation =>
          /^--(archive|dock|lesson-chat)/.test(animation.transitionProperty)));
    });
    assert.equal(moving, false, 'Unexpected reduced-motion transition for ' + selector);
  }
  assert.deepEqual(errors, []);
  const {snapshotWrites, warmWrites} = await page.evaluate(() => ({
    snapshotWrites: window.snapshotWrites, warmWrites: window.snapshotWrites - window.warmWrites,
  }));
  console.log({fullReads, unboundReads, boardWrites, snapshotWrites, warmWrites});
  assert.ok(boardWrites >= 12, 'Every departure still requires archive confirmation');
  if (!resources) {
    // Ten departures need a draft and acknowledgement each. Merely mounting
    // an already confirmed board must not enqueue another copy.
    assert.equal(warmWrites, 20, 'Unexpected cache writes after warm-up');
  }
  assert.ok(fullReads >= 12);
  const switches = phases.filter(e => e.phase === 'switch');
  assert.equal(switches.length, 12);
  const ready = switches.map((e, i) => {
    const end = phases.find(r => r.phase === 'ready' && r.at >= e.at && r.at < (switches[i+1]?.at ?? Infinity));
    assert.ok(end, 'Missing initial scene');
    return end.at - e.at + e.ms;
  }).slice(2);
  const stats = values => {
    values.sort((a,b) => a-b);
    const mid = values.length / 2;
    return [Math.round((values[mid-1]+values[mid])/2), Math.round(values.at(-1))];
  };
  console.log('switch through ready (median/max ms)', stats(ready));
  console.log('source flush (median/max ms)', stats(switches.slice(2).map(e => e.ms)));
  for (const phase of ['board', 'ready']) {
    const events = phases.filter(e => e.phase === phase).slice(-10);
    console.log(phase, stats(events.map(e => e.ms)), 'from flush end', stats(events.map((e,i) => e.at - switches[i+2].at)));
  }
  for (const action of new Set(metrics.map(m => m.action))) {
    const rows = metrics.filter(m => m.action === action);
    const result = {};
    for (const name of ['first', 'last', 'worst', 'changes']) {
      result[name] = stats(rows.map(r => r[name]));
    }
    console.log(action, JSON.stringify(result));
  }
} finally {
  await browser?.close();
  server?.closeAllConnections();
  server?.close();
  await rm(root,{recursive:true,force:true});
}
