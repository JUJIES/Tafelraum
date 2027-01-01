// Run after the web build. Only chat replies are stubbed. Real archive, teacher UI and canvas.
import {linkPlacementHint} from './archive-server.mjs';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, webkit } from 'playwright';
import { createDesktopServer } from './desktop-server.mjs';
import { newChatPage } from './lesson-chat-test-helpers.mjs';

const stress = process.argv.includes('--stress');
const buttons = process.argv.includes('--buttons');
const root = fileURLToPath(new URL('.', import.meta.url));
const assets = join(root, 'pilot/tutorials/welcome/assets');
const api = '/api/archive/lessons/lesson-start/materials';
const png = await readFile(join(assets, 'einstieg.png'), 'base64');
const pdf = await readFile(join(assets, 'uebung.pdf'), 'base64');
const audio = await readFile(join(assets, '../audio/bye.mp3'), 'base64');

async function prepare(page, archive, origin) {
  let draftVersion = 0, draft = null;
  const { catalog } = JSON.parse(await readFile(join(archive, 'archive.json'), 'utf8'));
  const dir = join(archive, catalog.lessons[0].materialBasis.archivePath);
  await mkdir(join(dir, 'interaktiv'), { recursive: true });
  for (const id of ['starter-interactive', 'starter-worksheet']) {
    await cp(join(root, '../../docs/agent-examples', id), join(dir, 'interaktiv', id), { recursive: true });
  }
  for (const [file, name] of [
    [join(assets, 'einstieg.png'), 'bild.png'],
    [join(assets, 'uebung.pdf'), 'blatt.pdf'],
    [join(assets, '../audio/bye.mp3'), 'ton.mp3'],
    [join(root, '../../scripts/fixtures/agent-media/blue.mp4'), 'film.mp4'],
  ])
    await cp(file, join(dir, name));
  if (stress) await stressMaterials(dir);
  const artifacts = [];
  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') {
      const response = await route.fetch();
      return route.fulfill({
        response,
        body: (await response.text()).replace(
          '</head>',
          '<meta name="tafelraum-lesson-chat" content="personal"></head>',
        ),
      });
    }
    if (!url.pathname.startsWith('/_agent-experiment/')) return route.continue();
    const action = url.pathname.split('/').pop();
    if (action === 'access') return route.fulfill({ json: { access: 'synthetic' } });
    if (action === 'state')
      return route.fulfill({
        json: {
          lessonId: 'lesson-start',
          status: { phase: 'connected' },
          busy: false,
          chatVersion: artifacts.length,
          context: [],
          connectionId: 'connection',
          conversationId: 'synthetic',
          conversations: [{ id: 'synthetic', status: 'active', title: 'Material', revision: 1 }],
          draftVersion, draft,
          collection: false,
          workMode: 'prepare',
          messages: [{ turnId: 'one', status: 'completed', question: 'Material', answer: 'Bereit', artifacts }],
        },
      });
    if (action === 'turn') {
      return route.fulfill({ json: { conversationId: 'synthetic', turnId: req.postDataJSON().clientTurnId } });
    }
    if (action === 'conversation' && req.postDataJSON()?.op === 'draft') {
      draft = req.postDataJSON().draft;
      return route.fulfill({ json: { conversationId: 'synthetic', draftVersion: ++draftVersion } });
    }
    const id = req.postDataJSON()?.artifactId;
    if (action === 'artifact-adopt')
      return route.fulfill({
        json: {
          alreadyArchived: true,
          artifact: { references: [{ kind: 'material', lessonId: 'lesson-start', path: id }] },
        },
      });
    if (action === 'artifact-preview')
      return route.fulfill({
        json:
          id === 'ton.mp3'
            ? { type: 'audio/mpeg', data: audio }
            : id === 'blatt.pdf'
              ? { type: 'application/pdf', data: pdf }
              : { type: 'image/png', data: png },
      });
    return route.fulfill({ json: {} });
  });
  await page.goto(origin + api);
  const items = await page.evaluate(async (base) => {
    for (const url of ['https://example.org', 'https://www.youtube.com/watch?v=abcdefghijk']) {
      const r = await fetch(base + '/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      if (!r.ok) throw Error(await r.text());
    }
    return (await (await fetch(base)).json()).materials;
  }, api);
  for (const item of items) {
    const kind = item.kind === 'pdf' ? 'file' : item.print ? 'worksheet' : item.kind;
    artifacts.push({
      id: item.path,
      kind,
      title: item.kind === 'link' ? 'Unterrichtsbeispiel' : item.name,
      ...(item.kind === 'link' && linkPlacementHint(item.url)),
      orientation: item.print?.orientation,
      defaultViewport: item.defaultViewport,
      pdf: item.kind === 'pdf',
      status: 'ready',
      preview: true,
    });
  }
  assert.equal(items.length, stress ? 14 : 8);
  await page.goto(origin + (buttons ? '' : '?dev=1'));
  return items;
}

// Sample rendered frames during the gesture and fade. Report timing, never gate CI on host load.
function monitor() {
  const trace = (window.trace = { frames: [], moves: [], drops: 0 });
  const liveSelector = '.workspace :is(.interactive-html-canvas-frame, .local-video-canvas-player)[data-canvas-element-id]';
  let existing = new Set();
  for (const type of ['dragenter', 'dragover']) {
    document.addEventListener(type, e => trace.moves.push([performance.now(), e.clientX, e.clientY]), true);
  }
  document.addEventListener(
    'drop',
    () => {
      const box = document.querySelector('.chat-material-drop-outline:not([hidden])')?.getBoundingClientRect();
      trace.outline = box && {x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height};
      existing = new Set(Array.from(document.querySelectorAll(liveSelector), node => node.dataset.canvasElementId));
      trace.earlyReveal = false;
      trace.drops++;
      trace.dropTime = performance.now();
    },
    true,
  );
  function frame(t) {
    const layer = document.querySelector('.material-flight');
    if (layer) {
      const r = layer.getBoundingClientRect();
      const expanding = layer.querySelector('.material-lift.is-landing:has(canvas, img)');
      if (expanding?.getAnimations().some(a => a.transitionProperty === 'transform' && a.playState === 'running')) {
        for (const node of document.querySelectorAll(liveSelector)) {
          if (!existing.has(node.dataset.canvasElementId) && +getComputedStyle(node).opacity > 0) trace.earlyReveal = true;
        }
      }
      if (layer.querySelector('.material-arrived')) {
        trace.arrived = true;
        const face = layer.querySelector('.material-lift');
        if (face.getAnimations().some(animation => animation.playState === 'running')) trace.overlap = true;
      }
      trace.frames.push([t, r.x, r.y, getComputedStyle(layer).opacity]);
      const preview = layer.querySelector('.material-lift > img');
      const inlineImage = preview?.complete && preview.naturalWidth && !preview.draggable;
      if (preview && !trace.inlinePreview) {
        trace.inlinePreview = /^data:image\/(png|jpeg|webp);base64,/i.test(preview.currentSrc)
          && Array.from(document.querySelectorAll('.lesson-chat-panel img')).some(source =>
            source.currentSrc === preview.currentSrc && getComputedStyle(source).visibility === 'visible');
      }
      const name = layer.querySelector('.material-audio bdi');
      const play = layer.querySelector('.material-audio-toggle');
      const link = layer.querySelector('.material-link bdi');
      trace.face = link?.textContent && !layer.querySelector('a, button, iframe') ? 'link-chip'
        : name && play && name.scrollWidth <= name.clientWidth
        && name.offsetLeft + name.offsetWidth <= play.offsetLeft
        && layer.querySelector('.material-audio-track') && !layer.querySelector('audio, button, input')
        ? 'mini-player' : inlineImage || layer.querySelector('canvas') ? 'image' : layer.querySelector('b')?.textContent;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

async function checkSwing(page, row) {
  const box = await row.boundingBox();
  const x = box.x + 98, y = box.y + 21;
  const angle = () => page.locator('.material-lift').evaluate(el => {
    const m = new DOMMatrix(getComputedStyle(el).transform);
    return Math.atan2(m.b, m.a) * 180 / Math.PI;
  });
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 25; i++) {
    await page.mouse.move(x + (400 - x) * i / 25, y + (410 - y) * i / 25);
    await delay(16);
  }
  const left = await angle();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(400 + i * 18, 410);
    await delay(16);
  }
  const right = await angle();
  await delay(600);
  const still = await angle();
  assert.ok(left > still && right < still && Math.abs(still + 4) < .5, JSON.stringify({left,right,still}));
  await page.mouse.move(600, 24, {steps: 8});
  await page.mouse.up();
  await page.locator('.material-flight').waitFor({state: 'detached'});
  const flight = await page.evaluate(() => window.trace.frames.filter(([, , , opacity]) => +opacity < 1));
  assert.ok(flight.some(([, px]) => px > 700), 'Rejected drop flies back towards its source');
  assert.equal(await row.getAttribute('data-used'), null);
  console.log('Swing, rest and return passed', {left,right,still});
}

async function drag(page, source, target, label) {
  await source.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
  await page.waitForTimeout(360);
  const box = await source.boundingBox();
  const x = box.x + box.width * 0.36,
    y = box.y + box.height * 0.52;
  await page.evaluate(() => {
    window.trace.frames = [];
    window.trace.face = undefined;
    window.trace.moves = [];
    window.trace.inlinePreview = false;
    window.trace.drops = 0;
    window.trace.arrived = false;
    window.trace.overlap = false;
  });
  if (label.includes('chat bild.png')) {
    const hit = await source.evaluate((row, {x, y}) =>
      document.elementFromPoint(x, y) === row.querySelector('button.chat-preview'), {x, y});
    assert.ok(hit, label + ' the preview button must receive the pickup');
  }
  await page.mouse.move(x, y);
  await page.mouse.down();
  const start = performance.now();
  for (let i = 1; i <= 48; i++) {
    await page.mouse.move(x + ((target.x - x) * i) / 48, y + ((target.y - y) * i) / 48);
    await delay(Math.max(0, start + i * 16.67 - performance.now()));
  }
  await page.mouse.up();
  // The card now covers asynchronous placement, including embedded document load.
  await page.locator(".material-flight").waitFor({state: "detached", timeout: 5000});
  const { frames, moves, drops, face, dropTime } = await page.evaluate(() => window.trace);

  if (/interaktiv\/|film\.mp4|bild\.png|blatt\.pdf/.test(label)) assert.equal(face, 'image', label);
  if (label.includes('ton.mp3')) assert.equal(face, 'mini-player', label);
  if (label.includes('chat bild.png')) {
    assert.equal(await page.evaluate(() => window.trace.inlinePreview), true, label + ' reuses a visible local preview');
  }
  const gaps = frames.slice(1).map(([time], i) => time - frames[i][0]);
  const during = gaps.filter((_, i) => frames[i + 1][0] < dropTime);
  // A display can refresh faster than the input stream. Report all three
  // intervals so repeated positions are not mistaken for missed paints.
  const motion = frames.filter(([time, x, y], i) => time < dropTime &&
    (!i || Math.hypot(x - frames[i - 1][1], y - frames[i - 1][2]) > 1));
  const longestGap = samples => Math.round(Math.max(0, ...samples.slice(1).map(([time], i) => time - samples[i][0])));
  const positions = new Set(frames.map(([, x, y]) => x + ',' + y)).size;
  console.log(
    label,
    face,
    'positions',
    positions,
    'pickupMs',
    motion[1] && Math.round(motion[1][0] - motion[0][0]),
    'dragMax',
    Math.round(Math.max(...during)),
    'positionGapMs',
    longestGap(motion),
    'landingMaxMs',
    longestGap([[dropTime], ...frames.filter(([time]) => time >= dropTime)]),
    'eventGapMs',
    longestGap(moves),
    'frames',
    frames.length,
    'moves',
    moves.length,
    'max ms',
    Math.round(Math.max(...gaps)),
    'over 33.5ms',
    gaps.filter((g) => g > 33.5).length,
    'drops',
    drops,
  );
  assert.ok(positions > 2 && moves.length && drops === 1, label);
  if (!label.endsWith(' to tray')) {
    assert.deepEqual(await page.locator('.workspace').evaluate(el => [el.scrollLeft, el.scrollTop]), [0,0], label + ' shell scroll');
    assert.equal(await page.locator('.workspace [data-material-arriving]').count(), 0, label + ' released the live frame');
    assert.equal(await page.evaluate(() => window.trace.earlyReveal), false, label + ' no full-size frame behind an expanding card');
    assert.equal(await page.evaluate(() => window.trace.overlap), false, label + ' fade after settling');
    assert.equal(await page.evaluate(() => window.trace.arrived), true, label + ' placement feedback');
    const outline = await page.evaluate(() => window.trace.outline);
    assert.ok(outline && Math.hypot(outline.x - target.x, outline.y - target.y) < 3, label + ' outline center');
  }
  const landing = frames.filter(([, , , a]) => +a < 1);
  assert.ok(
    landing.length && landing.every(([, x, y]) => Math.hypot(target.x - x, target.y - y) < 3),
    label + ' landing',
  );
  assert.equal(await page.locator('.material-flight').count(), 0);
}

// An embedded browser can report capture loss shortly before mouse-up.
async function checkPlayerRelease(page) {
  const player = page.locator('.audio-canvas-player__surface');
  const start = await player.boundingBox();
  const x = Math.round(start.x + 105), y = Math.round(start.y + 20);
  assert.ok(await player.evaluate((el, [x, y]) => el.contains(document.elementFromPoint(x, y)), [x, y]));
  await player.evaluate(el => el.addEventListener('pointerdown', event => {
    el.dataset.pointer = String(event.pointerId);
  }, { once: true }));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 64, y + 32, { steps: 6 });
  assert.ok(await player.evaluate(el => el.hasPointerCapture(Number(el.dataset.pointer))));
  await player.evaluate(el => el.dispatchEvent(new PointerEvent('lostpointercapture', {
    pointerId: Number(el.dataset.pointer), pointerType: 'mouse', buttons: 0,
  })));
  await page.waitForTimeout(11);
  await page.mouse.up();
  await page.waitForTimeout(160);
  const end = await player.boundingBox();
  assert.ok(Math.abs(end.x - start.x + 64) < 1 && Math.abs(end.y - start.y - 32) < 1,
    'The player must stay at the released position after early capture loss');
}

async function checkOutline(page, item, label) {
  const readPlacement = () => page.evaluate(async path => {
    const db = await new Promise(resolve => {
      const request = indexedDB.open('tafelraum-surface-lab');
      request.onsuccess = () => resolve(request.result);
    });
    const data = await new Promise(resolve => {
      const request = db.transaction('canvas-snapshots').objectStore('canvas-snapshots').get('lesson-start');
      request.onsuccess = () => resolve(typeof request.result === "string" ? JSON.parse(request.result) : request.result?.snapshot);
    });
    db.close();
    const matches = data?.elements.filter(e => !e.isDeleted && e.customData?.archiveMaterialPath?.endsWith(path));
    const element = matches?.[0];
    if (!element) return;
    const zoom = data.viewport.zoom.value;
    return {outline: window.trace.outline, fileId: element.fileId, pages: matches.map(e => e.customData.sourcePageNumber), zoom, width: element.width * zoom, height: element.height * zoom};
  }, item.path);
  let saved;
  for (let i = 0; i < 60 && !saved; i++) {
    saved = await readPlacement();
    if (!saved) await delay(100);
  }
  assert.ok(saved, label + ' saved placement');
  if (item.path === 'bild.png') {
    const response = await page.request.post(new URL('/api/archive/lessons/lesson-start/assets', page.url()).href,
      {data: {fileIds: [saved.fileId]}});
    assert.ok(response.ok(), label + ' archive image read');
    const {files} = await response.json();
    assert.ok(files.length === 1 && files[0].dataURL === 'data:image/png;base64,' + png,
      label + ' keeps the original PNG bytes');
  }
  if (item.path === 'gross.pdf') assert.deepEqual(saved.pages, Array.from({length: 12}, (_, i) => i + 1));
  const {outline, zoom, width, height} = saved;
  console.log('size', label, zoom, outline?.width, outline?.height, 'actual', width, height);
  assert.ok(outline && Math.abs(outline.width - width) < 3 && Math.abs(outline.height - height) < 3, label);
}

// Optional heavy pass. Real PDF decoding, multiple live frames and repeated
// short drags at different zoom levels. Never run this against a user archive.
async function stressMaterials(dir) {
  const printer = await chromium.launch();
  try {
    const paper = await printer.newPage();
    await paper.setContent(Array.from({length: 12}, (_, i) =>
      `<section style="break-after:page;font:30px sans-serif">Testblatt ${i+1}<br><img width="600" src="data:image/png;base64,${png}"></section>`).join(''));
    await paper.pdf({format: 'A4', path: join(dir, 'gross.pdf')});
  } finally { await printer.close(); }
  for (let i = 1; i <= 5; i++) await cp(join(dir, 'bild.png'), join(dir, 'sprint'+i+'.png'));
}

async function stressBoard(page, engine) {
  const row = path => page.locator('[data-material-path="'+path+'"]');
  for (const [i, path] of ['interaktiv/starter-interactive','interaktiv/starter-worksheet','film.mp4','ton.mp3','gross.pdf'].entries()) {
    await drag(page, row(path), {x: 400 + i*143, y: 200 + (i%2)*400}, engine.name()+' tray '+path);
    await page.locator('[data-used=true]').nth(i).waitFor();
  }
  await checkOutline(page, {path: 'gross.pdf'}, 'multi-page PDF');
  assert.ok(await page.locator('.interactive-html-canvas-frame iframe').count() >= 2);
  // Zoom must remain reachable alongside the folded toolbar and material tray.
  await page.locator(".canvas-zoom-button:enabled").first().click({ trial: true });
  await page.getByRole('button',{name:'Werkzeugleiste ausblenden'}).click();
  const zoom = page.locator('.canvas-zoom-value');
  for (let i = 1; i <= 5; i++) {
    const previous = await zoom.innerText();
    await page.locator('.canvas-zoom-button:enabled').first().click();
    await page.waitForFunction(value => document.querySelector('.canvas-zoom-value').innerText !== value, previous);
    const source = row('sprint'+i+'.png');
    await source.scrollIntoViewIfNeeded();
    await delay(120);
    const box = await source.boundingBox();
    const x = box.x + 95, y = box.y + 21;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let j = 1; j <= 12; j++) {
      await page.mouse.move(x + (375+i*105-x)*j/12, y + (220+i*70-y)*j/12);
      await delay(10);
    }
    await page.mouse.up();
    await page.locator('[data-used=true]').nth(i+4).waitFor();
  }
  await page.locator('.material-flight').waitFor({state:'detached'});
  assert.equal(await page.locator('.workspace').evaluate(el => Math.abs(el.scrollLeft)+Math.abs(el.scrollTop)), 0);
  console.log(engine.name(), '12 PDF pages, 2 HTML frames, media and 5 fast placements passed');
}

const sorting = process.argv.includes('--sort');
async function checkEdgeScroll(page) {
  const list = page.locator('.lesson-material-list');
  await list.locator('[data-material-path]').nth(4).waitFor();
  await list.evaluate(el => { el.style.flex = '0 0 170px'; el.scrollTop = 0; });
  await list.evaluate(el => {
    const source = el.querySelector('[data-material-path]');
    const box = el.getBoundingClientRect();
    const dataTransfer = new DataTransfer();
    const send = (target, type, clientY) => target.dispatchEvent(new DragEvent(type, {
      bubbles:true, cancelable:true, clientX:box.left + box.width / 2, clientY, dataTransfer
    }));
    send(source, 'dragstart', box.top + 24);
    send(el, 'dragover', box.bottom - 6);
    window.finishSort = () => send(source, 'dragend', box.top);
  });
  await page.waitForFunction(() => document.querySelector('.lesson-material-list').scrollTop > 45);
  const stopped = await list.evaluate(el => {
    window.finishSort();
    return el.scrollTop;
  });
  await page.locator('.material-flight').waitFor({state:'detached'});
  assert.equal(await list.evaluate(el => el.scrollTop), stopped);
  assert.equal(await list.locator('[data-drop-position]').count(), 0);
}

const references = process.argv.includes('--references');
async function checkReferences(page, material) {
  const input = page.locator('textarea[aria-label=Nachricht]');
  const chips = page.locator('.chat-input-source');
  await input.waitFor();
  await material.click();
  const item = page.locator('[data-material-path="interaktiv/starter-interactive"]').first();
  await item.scrollIntoViewIfNeeded();
  const box = await item.boundingBox();
  const composer = await input.boundingBox();
  const x = composer.x + composer.width / 2;
  await page.mouse.move(box.x + box.width * .36, box.y + box.height * .52);
  await page.mouse.down();
  // A release can follow dragenter without a dragover on the new child.
  // Inspect the native event after React has had the chance to accept it.
  await page.evaluate(() => {
    window.trace.entries = [];
    document.addEventListener('dragenter', event => {
      if (!event.target.closest('.lesson-chat-panel')) return;
      const card = document.querySelector('.material-flight')?.getBoundingClientRect();
      window.trace.entries.push({
        accepted: event.defaultPrevented,
        tracked: !!card && Math.hypot(card.x - event.clientX, card.y - event.clientY) < 2,
      });
    });
  });
  await page.mouse.move(x, 350, {steps: 24});
  const hint = page.locator('.chat-reference-target');
  await hint.waitFor();
  const entries = await page.evaluate(() => window.trace.entries);
  assert.ok(entries.length && entries.every(e => e.accepted && e.tracked), JSON.stringify(entries));
  assert.equal(await chips.count(), 0);
  assert.deepEqual(await input.boundingBox(), composer);
  await page.mouse.move(420, 400, {steps: 18});
  await hint.waitFor({state: 'detached'});
  await page.locator('.chat-material-drop-outline:not([hidden])').waitFor();
  await page.mouse.move(x, 410, {steps: 18});
  await hint.waitFor();
  assert.equal(await page.locator('.chat-material-drop-outline:not([hidden])').count(), 0);
  await page.mouse.up();
  await chips.first().waitFor();
  await hint.waitFor({state: 'detached'});
  await page.locator('.material-flight').waitFor({state: 'detached'});
  const icon = await chips.first().locator('svg').first().boundingBox();
  const landing = await page.evaluate(() => window.trace.frames.filter(([t]) => t >= window.trace.dropTime));
  assert.ok(landing.some(([, px, py, opacity]) => +opacity < 1
    && Math.hypot(px - icon.x - icon.width / 2, py - icon.y - icon.height / 2) < 40),
    'The lifted card must reach its reference, even when released high in the chat');
  assert.equal(await item.getAttribute('data-used'), null);
  await chips.first().evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  await page.emulateMedia({reducedMotion: 'reduce'});
  await item.dragTo(input);
  await page.locator('.material-flight').waitFor({state: 'detached'});
  assert.equal(await chips.first().evaluate(el => el.getAnimations().length), 0);
  await page.emulateMedia({reducedMotion: 'no-preference'});
  assert.equal(await chips.count(), 1);
  assert.equal(await input.inputValue(), '');
  await page.locator('[data-ui=materials-close]').click();
  const beforeFile = await input.boundingBox();
  await input.evaluate(el => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['test'], 'Probe.pdf', {type:'application/pdf'}));
    el.dispatchEvent(new DragEvent('dragenter', {dataTransfer, bubbles:true, cancelable:true}));
  });
  await hint.waitFor();
  assert.match(await hint.innerText(), /Anhang|attachment/i);
  assert.deepEqual(await input.boundingBox(), beforeFile);
  await input.drop({files: [{name: 'Probe.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf, 'base64')}]});
  await page.locator('.chat-draft-files .chat-file-name').filter({hasText:'Probe.pdf'}).first().waitFor();
  await page.mouse.click(360, 350);
  await page.getByRole('button', {name:'Form',exact:true}).click();
  await page.mouse.move(380, 360);
  await page.mouse.down();
  await page.mouse.move(530, 450, {steps: 12});
  await page.mouse.up();
  await page.getByRole('button', {name: 'Auswahl', exact: true}).click();
  // Marquee the whole drawing. WebKit may coalesce the final pointer moves.
  await page.mouse.move(340, 310);
  await page.mouse.down();
  await page.mouse.move(650, 540, {steps: 16});
  await page.mouse.up();
  await page.locator('.chat-add-selection').waitFor();
  const saved = page.waitForRequest(r => r.url().endsWith('/conversation')
    && r.postDataJSON()?.draft?.inputReferences?.length === 2);
  await page.locator('.chat-add-selection').click();
  const draft = (await saved).postDataJSON().draft;
  assert.equal(draft.attachments.length, 1);
  const [ref, selection] = draft.inputReferences;
  assert.equal(ref.kind, 'material');
  assert.equal(ref.path, 'interaktiv/starter-interactive');
  assert.equal(selection.kind, 'selection');
  assert.equal(selection.elementIds.length, 1);
  assert.equal(selection.lessonId, ref.lessonId);
  await chips.first().locator('button').click();
  assert.equal(await chips.count(), 1);
  await material.click();
  await item.dragTo(input);
  await input.fill('Vergleiche beide Quellen.');
  const sent = page.waitForRequest(r => r.url().endsWith('/turn'));
  await page.locator('.lesson-chat-send').click();
  const turn = (await sent).postDataJSON();
  assert.deepEqual(turn.inputReferences, [selection, ref]);
  assert.equal(turn.attachments.length, 1);
}

async function run(engine, chat) {
  const archive = await mkdtemp(join(tmpdir(), 'tr-motion-'));
  const server = await createDesktopServer({ archiveRoot: archive, webRoot: join(root, 'dist') });
  const browser = await engine.launch();
  const { page, issues } = await newChatPage(browser, { viewport: { width: 1440, height: 940 }, locale: 'de-DE' });
  page.setDefaultTimeout(6000);
  try {
    await page.addInitScript(monitor);
    const items = await prepare(page, archive, 'http://127.0.0.1:' + server.address().port);
    const material = page.locator('button[data-chat-archive]:enabled');
    await material.waitFor();
    if (chat) await page.locator('.lesson-chat-edge').click();
    else await material.click();
    await page.waitForTimeout(550);
    if (sorting) {
      await checkEdgeScroll(page);
      assert.deepEqual(issues, []);
      console.log(engine.name(), 'tray edge scroll and cancel passed');
      return;
    }
    if (references) {
      await checkReferences(page, material);
      assert.deepEqual(issues, []);
      console.log(engine.name(), 'material and selection references passed');
      return;
    }
    if (!buttons && engine === webkit) {
      await page.locator('.canvas-zoom-button:enabled').first().press('Enter');
      await page.locator('.canvas-zoom-value').filter({hasText: '90 %'}).waitFor();
    }
    if (stress) {
      await stressBoard(page, engine);
      assert.deepEqual(issues, []);
      return;
    }
    // Exercise the player before larger documents can obscure its drag surface.
    const entries = Array.from(items.entries());
    if (buttons && !chat) entries.sort((a, b) => Number(b[1].kind === 'audio') - Number(a[1].kind === 'audio'));
    for (const [index, item] of entries) {
      const row = page.locator('[data-material-path="' + item.path + '"]');
      const source = chat ? page.locator('.chat-result').nth(index).locator('[draggable=true]').first() : row;
      const label = [engine.name(), chat ? 'chat' : 'tray', item.provider || item.path].join(' ');
      await source.waitFor();
      if (!chat && !buttons && item.path === 'bild.png') await checkSwing(page, row);
      if (!buttons) {
        await drag(page, source, { x: 365 + (index % 3) * 218, y: 170 + Math.floor(index / 3) * 250 }, label);
      } else {
        const card = page.locator('.chat-result').nth(index);
        if (chat) {
          const box = await material.boundingBox();
          const target = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
          const [response] = await Promise.all([
            page.waitForResponse((r) => r.url().endsWith('/artifact-adopt')),
            drag(page, source, target, label + ' to tray'),
          ]);
          assert.equal(response.request().postDataJSON().artifactId, item.path);
        }
        const button = chat ? card.locator('.chat-keyboard-place') : row.locator('[data-ui="material-insert"]');
        await button.scrollIntoViewIfNeeded();
        await page.evaluate(() => {
          window.trace.face = undefined;
          window.trace.frames = [];
        });
        if (chat) await button.press('Enter');
        else await button.click();
        await page.waitForTimeout(640);
        const fade = await page.evaluate(() => window.trace.frames.filter(([, , , opacity]) => +opacity < 1));
        assert.ok(
          fade.length && fade.every(([, x, y]) => Math.hypot(x - fade[0][1], y - fade[0][2]) < 2),
          label + ' button landing',
        );
        console.log(label, 'button passed');
      }
      if (item.kind === 'link') {
        assert.equal(await page.evaluate(() => window.trace.face), 'link-chip', label);
      }
      assert.equal(
        await page.locator('.workspace:is(.is-material-dragging,[data-chat-material-drag])').count(),
        0,
      );
      if (chat) await material.click();
      await page.locator('[data-material-path="' + item.path + '"][data-used=true]').waitFor();
      if (!buttons) await checkOutline(page, item, label);
      if (chat) await page.locator('[data-ui="materials-close"]').click();
      if (buttons && !chat && item.kind === 'audio') await checkPlayerRelease(page);
    }
    assert.deepEqual(issues, []);
  } catch (e) {
    await page.screenshot({ path: join(tmpdir(), 'tr-motion-error.png') });
    throw e;
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
    await rm(archive, { recursive: true, force: true });
  }
}
for (const engine of [chromium, webkit]) for (const chat of references ? [true] : stress || sorting ? [false] : [false, true]) await run(engine, chat);
