// Run a production build on loopback with an isolated, generated archive.
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {webkit, chromium} from 'playwright';
import {PNG} from 'pngjs';

const switchesOnly = process.env.SWITCHES_ONLY === '1';
const exerciseAssistant = process.env.ASSISTANT === '1';
const messageCount = Number(process.env.MESSAGES ?? 18);
const width = Number(process.env.WINDOW_WIDTH ?? 1440);
assert.ok(Number.isInteger(messageCount) && messageCount >= 0);
assert.ok(Number.isInteger(width) && width >= 1000, 'Start with the archive expanded');
const rounds = Number(process.env.ROUNDS ?? 5);
assert.ok(Number.isInteger(rounds) && rounds >= 1);
const warmSwitches = rounds * 2;
const count = Number(process.env.LESSONS ?? 88);
const visible = Number(process.env.VISIBLE ?? count);
assert.ok(Number.isInteger(count) && count >= 2 && Number.isInteger(visible) && visible >= 2 && visible <= count);
const acrossSeries = process.env.ACROSS_SERIES === '1';
const richCount = Number(process.env.RICH_TEXTS ?? 0);
assert.ok(Number.isInteger(richCount) && richCount >= 0 && richCount <= 12);
const textWidth = 390;
function textFixture(id, i) {
  const text = 'Aufgabe ' + i + ' · ' + id + ' Vergleiche die beiden Beispiele und begründe deine Entscheidung.';
  const style = {fontFamily:6, fontSize:20, color:'#204582', underline:false, strike:false};
  return {type:'text', text, originalText:text, fontFamily:6, fontSize:20, lineHeight:1.25,
    width:textWidth, height:75, x:(i%3)*400, y:Math.floor(i/3)*102, textAlign:'left',
    verticalAlign:'top', autoResize:false, containerId:null, strokeColor:'transparent',
    customData:{richText:{version:1, text, paragraphs:[{start:0,align:'left'}], runs:[
      {start:0,end:10,style:{...style,underline:true}}, {start:10,end:text.length,style},
    ]}}};
}
const strokes = Number(process.env.INK_STROKES ?? 0);
assert.ok(Number.isInteger(strokes) && strokes >= 0 && strokes <= 1000);
const checkInk = process.env.CHECK_INK_REUSE === '1';
if (checkInk) assert.ok(switchesOnly && strokes === 120 && width === 1440, 'Use 120 strokes and the standard window');
function inkFixture(id, i) {
  // Keep the historical three-shape benchmark available. For the reuse
  // check every stroke, including its counterpart on the other board, differs.
  const phase = checkInk ? i * .033 + (id === 'lesson-start' ? 0 : 1.04) : 0;
  const points = Array.from({length: 225}, (_, k) => [
    Number((k * 1.0654).toFixed(3)), Number(((9 + i % 3) * Math.sin(k * .17 + phase)).toFixed(3)),
  ]);
  return {
    id: 'ink-' + id + '-' + i, type: 'freedraw', backgroundColor: 'transparent', strokeWidth: 1.75,
    points, pressures: points.map(() => .5), simulatePressure: false, lastCommittedPoint: null,
    x: 12 + (i % 5) * 170, y: 100 + Math.floor(i / 5) * 17, width: points.at(-1)[0], height: 2 * (9 + i % 3),
  };
}
const photos = Number(process.env.PHOTOS ?? 0);
assert.ok(Number.isInteger(photos) && photos >= 0 && photos <= 35);
if (photos) assert.ok(switchesOnly && width === 1440, 'Use lesson switches and the standard window for image measurements');
function photoFixture(id, i) {
  // Distinct widths identify the originals without copying a data URL
  // in the draw probe. Use repeatable paper noise for realistic file sizes.
  const png = new PNG({width: 960 + i * 4, height: 680});
  let seed = 1234567 + id.length * 217 + i * 197;
  for (let k = 0; k < png.data.length; k += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const value = (k / 4 % png.width % 60 < 5 ? 117 : 245) + seed % 5;
    png.data[k] = value;
    png.data[k+1] = value - 10;
    png.data[k+2] = value - 23;
    png.data[k+3] = 255;
  }
  return {id: 'photo-' + id + '-' + i, mimeType: 'image/png', created: 1,
    dataURL: 'data:image/png;base64,' + PNG.sync.write(png).toString('base64')};
}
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
  const catalog = data.catalog;
  for (let n = 1; n < count; n++) {
    const group = Math.floor(n / visible);
    const classId = group ? 'class-' + group : 'class-start';
    const subjectId = group ? 'subject-' + group : 'subject-start';
    const seriesId = group ? 'series-' + group : 'series-start';
    if (n % visible === 0) {
      data.classes.push({id:classId, label:'Class ' + group});
      catalog.subjects.push({id:subjectId, classId, label:'Subject ' + group});
      catalog.series.push({id:seriesId, classId, subjectId, label:'Series ' + group, archiveRole:'navigation'});
      catalog.subjectOrderByClassId[classId] = [subjectId];
      catalog.seriesOrderBySubjectId[subjectId] = [seriesId];
      catalog.lessonOrderBySeriesId[seriesId] = [];
    }
    const id = 'lesson-synthetic-' + n;
    catalog.lessons.push({...catalog.lessons[0], materialBasis: undefined, classId, subjectId, seriesId, id, title:'Lesson '+n});
    catalog.lessonOrderBySeriesId[seriesId].push(id);
  }
  if (acrossSeries) {
    // Put the second target at the start of the next series in the same class.
    const order = catalog.lessonOrderBySeriesId['series-start'];
    const size = Math.ceil(visible / 10);
    for (let first = 1; first < visible; first += size) {
      const seriesId = 'next-' + first;
      catalog.series.push({...catalog.series[0], id:seriesId, label:'Next series ' + first});
      catalog.seriesOrderBySubjectId['subject-start'].push(seriesId);
      catalog.lessonOrderBySeriesId[seriesId] = order.splice(1, size);
      for (const lesson of catalog.lessons.slice(first, Math.min(first + size, visible))) lesson.seriesId = seriesId;
    }
  }
  const {ensureLessonMaterialBases} = await import('./archive-server.mjs');
  data.catalog = ensureLessonMaterialBases(catalog);
  const targets = data.catalog.lessons.slice(0, 2);
  // Keep the two buttons adjacent, but separate their positions on disk.
  data.catalog.lessons.push(...data.catalog.lessons.splice(1,1));
  await writeFile(file, JSON.stringify(data));
  server = await createDesktopServer({archiveRoot, webRoot});
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const {id} of targets) {
    const marker = {
      id: "marker-" + id, type: "rectangle", x: 420, y: 240, width: 100, height: 90, angle: 0,
      strokeColor: "#253b51", backgroundColor: "#adceec", fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid",
      roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 3, version: 1,
      versionNonce: 7, isDeleted: false, boundElements: [], updated: 1, link: null, locked: false,
    };
    const elements = Array.from({length: dense ? 480 : 24}, (_, i) => ({
      ...marker, id: marker.id + '-' + i, x: (i % 6) * 112, y: Math.floor(i / 6) * 105,
      ...(i < richCount ? textFixture(id, i) : {}),
    }));
    for (let i = 0; i < strokes; i++) elements.push({...marker, ...inkFixture(id, i)});
    if (photos) {
      const files = Array.from({length: photos}, (_, i) => photoFixture(id, i));
      const saved = await fetch(origin + '/api/archive/lessons/' + id + '/assets', {method: 'PUT',
        headers: {'Content-Type': 'application/json'}, body: JSON.stringify({files})});
      assert.equal(saved.status, 200);
      for (const [i, file] of files.entries()) elements.push({...marker, id: file.id, type: 'image',
        fileId: file.id, status: 'saved', scale: [1,1], crop: null, backgroundColor: 'transparent',
        strokeColor: 'transparent', x: 10 + i % 7 * 114, y: 120 + Math.floor(i / 7) * 96, width: 106, height: 84});
    }
    const response = await fetch(origin + "/api/archive/lessons/" + id + "/board", {method: "PUT",
      headers: {"Content-Type": "application/json", "If-None-Match": "*"},
      body: JSON.stringify({schemaVersion: 1, elements, viewport: {scrollX: 0, scrollY: 0, zoom: {value: 1}}}),
    });
    assert.equal(response.status, 200);
  }
  browser = await (process.env.ENGINE === 'chromium' ? chromium : webkit).launch();
  const page = await browser.newPage({viewport: {width, height: 900}, locale:'de-DE'});
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
  // Simulate the same conversation across switches without a model or login.
  let fullReads = 0, unboundReads = 0, contextReads = 0;
  const messages = Array.from({length: messageCount}, (_, i) => ({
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
    const changed = !full && url.searchParams.has('previousLesson');
    if (changed) contextReads++;
    if (full) fullReads++;
    if (full && !lessonId) unboundReads++;
    return route.fulfill({json: {
      lessonId, status: {phase:'connected'}, busy: false, connectionId:'synthetic', chatVersion:1,
      conversationId:'current', revision:1, draftVersion:0,
      ...(changed && {context: [], materialUpdates: []}),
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
  if (checkInk) await page.addInitScript(() => {
    const paths = new Set();
    const fill = CanvasRenderingContext2D.prototype.fill;
    window.inkCounts = {distinct: 0, draws: 0};
    CanvasRenderingContext2D.prototype.fill = function (...args) {
      if (args[0] instanceof Path2D) {
        paths.add(args[0]);
        window.inkCounts.distinct = paths.size;
        window.inkCounts.draws++;
      }
      return fill.apply(this, args);
    };
  });
  page.on('request', request => {
    if (['PUT', 'POST'].includes(request.method()) && request.url().endsWith('/board')) boardWrites++;
    if (request.url() === origin + '/api/desktop/performance' && request.method() === 'POST')
      phases.push(...(request.postDataJSON().events ?? []));
  });
  const sync = page.waitForResponse(r => r.url() === origin + '/api/archive'
    && r.request().method() === 'PUT', {timeout:120000});
  const start = performance.now();
  await page.goto(origin + '/?dev=1');
  await page.locator('.canvas-engine .excalidraw').waitFor();
  await page.locator('.lesson-link').nth(1).waitFor();
  console.log('launch to canvas and navigation ms', Math.round(performance.now()-start));
  assert.deepEqual(await page.locator('.lesson-link').evaluateAll(rows => rows.slice(0,2).map(row => row.dataset.lessonId)), targets.map(t => t.id));
  assert.equal((await sync).status(), 200);
  console.log('launch through catalog sync ms', Math.round(performance.now()-start));
  if (!resources) await page.locator('[data-ui="chat-composer"]').waitFor({state: 'attached'});
  fullReads = unboundReads = contextReads = 0;
  const metrics = await page.evaluate(async ({switchesOnly, exerciseAssistant, rounds, richCount, textWidth, photos}) => {
    // Observe first use of the text renditions and original photos separately.
    // Follow bitmap copies through the engine to the visible static canvas.
    let sample;
    if (richCount) {
      const encode = HTMLCanvasElement.prototype.toDataURL;
      HTMLCanvasElement.prototype.toDataURL = function(...args) {
        if (sample && this.width === textWidth * 2 && args[0] === 'image/png') sample.encodes++;
        return encode.apply(this, args);
      };
    }
    if (richCount || photos) {
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
        const start = sample && photos ? performance.now() : 0;
        const result = draw.call(this, image, ...args);
        if (sample && photos && !sample.source.isConnected) {
          const original = image instanceof HTMLImageElement && image.naturalWidth >= 960 && image.naturalHeight === 680;
          const ids = original ? [image.naturalWidth] : sample.copies.get(image);
          if (original && !sample.photos.has(image.naturalWidth)) {
            sample.drawCost += performance.now() - start;
            sample.photos.add(image.naturalWidth);
          }
          if (ids && this.canvas.isConnected && this.canvas.classList.contains('static')) {
            for (const id of ids) sample.visible.add(id);
            if (sample.visible.size === photos) sample.complete ??= performance.now() - sample.start;
          } else if (ids) {
            if (!sample.copies.has(this.canvas)) sample.copies.set(this.canvas, new Set());
            for (const id of ids) sample.copies.get(this.canvas).add(id);
          }
        }
        if (sample && !sample.source.isConnected && image instanceof HTMLImageElement
          && image.naturalWidth === textWidth * 2 && image.src.startsWith('data:image/png')
          && !sample.images.has(image.src)) {
          sample.images.add(image.src);
          sample.drawn = performance.now() - sample.start;
        }
        return result;
      };
    }
    const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now())));
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    await wait(500);
    // A remounted editor can briefly replace the host locale and immediately
    // restore it. Checking only the final value would miss both mutations.
    window.localeWrites = 0;
    const locale = new MutationObserver(records => { window.localeWrites += records.length; });
    locale.observe(document.documentElement, { attributeFilter: ['lang', 'dir'] });
    const results = [];
    const workspace = document.querySelector('.workspace');
    const rect = () => {
      const {x,y,width,height} = workspace.getBoundingClientRect();
      return [x,y,width,height].join(',');
    };
    for (let run = 0; run <= rounds; run++) {
      if (run === 1) {
        window.warmWrites = window.snapshotWrites;
        if (window.inkCounts) window.coldInk = {...window.inkCounts};
      }
      for (const [action, element] of [
        ['archive', '.archive-toggle'], ['archive', '.archive-edge'],
        ['toolbar', '.toolbar-visibility-button'], ['toolbar', '.toolbar-recall'],
        ...(exerciseAssistant ? [['assistant', '.lesson-chat-edge'], ['assistant', '[data-ui="chat-close"]']] : []),
        ['lesson', 1], ['lesson', 0],
      ]) {
        if (switchesOnly && action !== 'lesson') continue;
        const button = typeof element === 'string' ? document.querySelector(element) : document.querySelectorAll('.lesson-link')[element];
        if (!button || button.closest('[inert]')) throw Error('Unavailable ' + element);
        const initial = rect();
        const canvas = document.querySelector('.canvas-engine');
        let previous = initial, first, last, feedback, worst = 0, changes = 0;
        const start = await frame();
        let now = start;
        sample = (richCount || photos) && action === 'lesson' ? {
          source: canvas, start, images: new Set(), encodes: 0, photos: new Set(), visible: new Set(), copies: new WeakMap(), drawCost: 0,
        } : null;
        button.click();
        do {
          const next = await frame();
          worst = Math.max(worst, next - now);
          now = next;
          if (action === 'lesson' && !feedback && button.matches('[aria-busy=true], [aria-current=page]')) {
            feedback = now - start;
          }
          const value = action === 'lesson' ? String(canvas.isConnected) : rect();
          if (action === 'lesson' ? !canvas.isConnected && !first : value !== previous) {
            first ??= now - start;
            last = now - start;
            previous = value;
            changes++;
          }
        } while (now - start < (photos ? 950 : 510));
        if (!changes || (action === 'lesson' && !button.matches('[aria-current=page]'))) throw Error('No change: ' + action);
        if (sample && sample.images.size !== richCount) throw Error('Drawn text images: ' + sample.images.size);
        if (photos && (sample.photos.size !== photos || !sample.complete)) throw Error('Missing photo draws');
        if (run) results.push({action, feedback, first, last, worst, changes, encodes: sample?.encodes,
          drawn: sample?.drawn, drawCost: sample?.drawCost, complete: sample?.complete});
        sample = null;
      }
    }
    locale.disconnect();
    return results;
  }, {switchesOnly, exerciseAssistant, rounds, richCount, textWidth, photos});
  if (checkInk) {
    const [cold, total] = await page.evaluate(() => [window.coldInk, window.inkCounts]);
    console.log('ink paths after warm-up and at end', cold, total);
    assert.equal(cold.distinct, 2 * strokes);
    assert.equal(total.distinct, cold.distinct, 'Unchanged strokes must reuse their outlines');
    assert.ok(total.draws - cold.draws >= strokes * warmSwitches, 'Reopened boards must paint the ink');
  }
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
  const {snapshotWrites, warmWrites, localeWrites} = await page.evaluate(() => ({
    localeWrites: window.localeWrites,
    snapshotWrites: window.snapshotWrites, warmWrites: window.snapshotWrites - window.warmWrites,
  }));
  console.log({fullReads, unboundReads, contextReads, boardWrites, snapshotWrites, warmWrites, localeWrites});
  assert.ok(boardWrites >= warmSwitches + 2, 'Every departure still requires archive confirmation');
  if (!resources) {
    // A confirmed, unchanged departure rechecks the revision without
    // staging and acknowledging a second copy of the scene.
    assert.equal(localeWrites, 0, 'Lesson switches must preserve the page language and direction');
    assert.equal(warmWrites, 0, 'Unexpected cache writes after warm-up');
    assert.equal(fullReads, 0, 'Lesson and panel changes must retain the conversation version');
    assert.equal(contextReads, warmSwitches + 2, 'Read the new context once per mounted lesson');
  }
  const mounted = await page.locator('.lesson-link').count();
  console.log({count, visible, mounted, acrossSeries, width, messageCount, strokes});
  if (!resources && visible >= 1500) assert.ok(mounted < 100);
  if (visible < count) {
    for (const [id, lesson] of [['class-1', 'lesson-synthetic-' + visible], ['class-start', targets[0].id]]) {
      await page.locator('.class-picker-trigger').click();
      const elapsed = await page.locator('.class-picker-option[data-class-id="' + id + '"]').evaluate(async (option, lesson) => {
        const start = performance.now();
        option.click();
        do {
          await new Promise(resolve => requestAnimationFrame(resolve));
          if (performance.now() - start > 5000) throw Error('Class selection timed out');
        } while (!document.querySelector('.lesson-link[data-lesson-id="' + lesson + '"]'));
        return Math.round(performance.now() - start);
      }, lesson);
      console.log('class selection to first row ms', id, elapsed);
    }
    await page.locator('.lesson-link[aria-current="page"]').waitFor();
    assert.deepEqual(errors, []);
  }
  // Timing a fast switch to the wrong scene would hide a data regression.
  for (const {id} of targets) {
    const response = await fetch(origin + '/api/archive/lessons/' + id + '/board');
    assert.equal(response.status, 200);
    const {elements} = await response.json();
    const images = elements.filter(e => e.customData?.role === 'rich-text-rendition-v1');
    assert.equal(images.length, richCount);
    const sources = elements.filter(e => e.type === 'text');
    assert.equal(sources.length, richCount);
    for (const [i, source] of sources.entries()) {
      assert.deepEqual(source.customData.richText, textFixture(id,i).customData.richText);
      assert.equal(images[i].customData.richTextSourceId, source.id);
    }
    const ids = Array.from({length: dense ? 480 : 24}, (_, i) => 'marker-' + id + '-' + i);
    const ink = elements.filter(e => e.type === 'freedraw');
    assert.equal(ink.length, strokes);
    for (const [i, stroke] of ink.entries()) {
      const expected = inkFixture(id, i);
      ids.push(expected.id);
      assert.deepEqual(stroke.points, expected.points);
      assert.deepEqual(stroke.pressures, expected.pressures);
    }
    for (let i = 0; i < photos; i++) ids.push('photo-' + id + '-' + i);
    assert.deepEqual(elements.filter(e => !images.includes(e)).map(e => e.id), ids);
  }
  const switches = phases.filter(e => e.phase === 'switch');
  assert.equal(switches.length, warmSwitches + 2);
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
  console.log('switch through ready p95 ms', Math.round(ready[Math.ceil(ready.length * .95) - 1]));
  if (richCount) {
    const rows = metrics.filter(m => m.action === 'lesson');
    console.log('switch through text draw (median/max ms)', stats(rows.map(r => r.drawn)));
    console.log('warm text PNG encodes', rows.reduce((sum, r) => sum + r.encodes, 0));
  }
  if (photos) {
    console.log('photo count per lesson', photos);
    console.log('first draws of originals, cumulative (median/max ms)', stats(metrics.map(m => m.drawCost)));
    console.log('switch through last photo on static canvas (median/max ms)', stats(metrics.map(m => m.complete)));
  }
  const feedback = metrics.filter(m => m.action === 'lesson').map(m => m.feedback);
  assert.ok(feedback.every(Number.isFinite));
  console.log('first frame with busy or selected row (median/max ms)', stats(feedback));
  console.log('source flush (median/max ms)', stats(switches.slice(2).map(e => e.ms)));
  for (const phase of ['board', 'ready']) {
    const events = phases.filter(e => e.phase === phase).slice(-warmSwitches);
    console.log(phase, stats(events.map(e => e.ms)), 'from flush end', stats(events.map((e,i) => e.at - switches[i+2].at)));
  }
  for (const action of new Set(metrics.map(m => m.action))) {
    const rows = metrics.filter(m => m.action === action);
    const result = {};
    for (const name of ['first', 'last', 'worst', 'changes']) {
      result[name] = stats(rows.map(r => r[name]));
    }
    const longest = rows.map(row => row.worst).sort((a,b) => a-b);
    result.worstP95 = Math.round(longest[Math.ceil(longest.length * .95) - 1]);
    result.over33 = rows.filter(row => row.worst > 1000 / 30).length;
    result.actions = rows.length;
    console.log(action, JSON.stringify(result));
  }
} finally {
  await browser?.close();
  server?.closeAllConnections();
  server?.close();
  await rm(root,{recursive:true,force:true});
}
