import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, webkit} from 'playwright';
import {createServer} from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const cacheDir = await mkdtemp(join(tmpdir(), 'tafelraum-lesson-chat-ui-'));
const entry = join(root, 'lesson-chat-results-fixture.jsx');
const lessonTitle = 'Naturwissenschaften in Jahrgangsstufe sieben – Wir untersuchen die Entstehung von Kondenswasser am kalten Glas und erklären die Veränderung mit dem Teilchenmodell';
const pdfWorker = await readFile(new URL(import.meta.resolve('pdfjs-dist/build/pdf.worker.min.mjs')));
const server = await createServer({
  root, cacheDir, configFile: false, logLevel: 'error',
  define: {__TAFELRAUM_VERSION__: JSON.stringify('synthetic')},
  worker: {format: 'es'},
  oxc: {jsx: {runtime: 'automatic'}},
  server: {host: '127.0.0.1', port: 0, watch: null},
  optimizeDeps: {noDiscovery: true, include: ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom/client', 'lucide-react', 'marked', '@tauri-apps/api/core', 'pdfjs-dist']},
  plugins: [{
    name: 'lesson-chat-results-fixture',
    resolveId(id) { if (id === '/lesson-chat-results-fixture.jsx') return entry; },
    load(id) {
      if (id !== entry) return;
      return `
        import {useLayoutEffect, useState} from 'react';
        import {canvasMaterialUsageFromElements} from './src/canvas/material-usage';
        import {createRoot} from 'react-dom/client';
        import {LessonChatPanel} from './src/LessonChatPanel';
        import {chatAction, useLessonChat} from './src/lesson-chat-client';
        import {setUiLocale} from './src/i18n/locale';
        import './src/styles.css';
        const params = new URLSearchParams(location.search);
        setUiLocale(params.get('lang'));
        document.documentElement.dataset.theme = 'light';
        const noop = () => {};
        const width = Number(params.get('width')) || 280;
        const lessonName = id => id === 'lesson' ? ${JSON.stringify(lessonTitle)} : undefined;
        function Fixture() {
          const [scene, setScene] = useState({lessonId: 'lesson', elements: []});
          const chat = useLessonChat(scene.lessonId, scene.lessonId);
          useLayoutEffect(() => {
            window.hostCommits = (window.hostCommits ?? 0) + 1;
            window.workMode = chat.workMode;
            window.chatFixture = chat;
            window.sceneRevision = scene.revision;
          });
          window.setScene = setScene;
          return <div style={{'--lesson-chat-width': width + 'px'}}>
            <LessonChatPanel chat={chat} lessonId={scene.lessonId} canvasUsage={canvasMaterialUsageFromElements(scene.elements)} open width={width} lessonName={lessonName}
              workspace={params.has('workspace')} onResize={noop} onOpenChange={noop} onWorkspaceChange={noop}
              onFollow={async reference => { window.openedReference = reference; }} onAgentRights={noop}
              materialActions={{onDrag: offer => {
                  if (!offer) return;
                  window.dragged = offer.artifactId;
                  window.draggedOffer = offer;
                  window.dragRevision = scene.revision;
                },
                onPlace: ({connectionId, conversationId, artifactId, lessonId, recoverMaterial}) =>
                  chatAction('artifact-adopt', {conversationId, artifactId, lessonId, recoverMaterial}, connectionId)}}/>
          </div>;
        }
        createRoot(document.querySelector('#root')).render(<Fixture/>);
      `;
    },
    configureServer(vite) {
      vite.middlewares.use((request, response, next) => {
        const {pathname} = new URL(request.url, 'http://127.0.0.1');
        if (pathname === '/pdfjs-worker/pdf.worker.min.mjs') {
          response.setHeader('content-type', 'text/javascript');
          return response.end(pdfWorker);
        }
        if (pathname !== '/') return next();
        response.setHeader('content-type', 'text/html');
        response.end('<!doctype html><meta charset="utf-8"><meta name="tafelraum-lesson-chat" content="synthetic"><div id="root"></div><script type="module" src="/lesson-chat-results-fixture.jsx"></script>');
      });
    },
  }],
});
const offers = [
  {id: 'sheet', title: 'Tau am Glas: Beobachtung und Auswertung', kind: 'worksheet', orientation: 'portrait', status: 'ready', preview: true},
  {id: 'cloud', title: 'Illustration: Wolke und Kondenswasser', kind: 'image', status: 'ready', preview: true},
  {id: 'rain', title: 'Interaktive Erklärung: Wassertropfen', kind: 'interactive', status: 'ready', preview: true},
  {id: 'audio', title: 'Vorlesetext zur Kondensation', kind: 'audio', status: 'ready', preview: true},
  {id: 'pdf', title: 'Begriffskarten.pdf', kind: 'file', status: 'ready'},
  {id: 'link', title: 'Wasserkreislauf im Schullexikon', kind: 'link', status: 'ready'},
  {id: 'video', title: 'Zeitlupe: Tropfen am Glas', kind: 'video', status: 'ready'},
  {id: 'failed', title: 'Zusatzbild für das Tafelbild', kind: 'image', status: 'unavailable'},
  {id: 'uncertain', title: 'Beobachtungsprotokoll.pdf', kind: 'file', status: 'uncertain', lessonId: 'lesson'},
];
const screenshotDir = process.env.TAFELRAUM_CHAT_SCREENSHOTS;
const viewport = {width: 1190, height: screenshotDir ? 1840 : 760};

// Render a portrait first page and a contrasting landscape second page.
function fixturePdf(scan) {
  function stream(bytes, attributes = '') {
    return Buffer.concat([Buffer.from(`<< /Length ${bytes.length} ${attributes} >>\nstream\n`),
      Buffer.from(bytes), Buffer.from('\nendstream')]);
  }
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 180 260] /Resources << ${scan
      ? '/XObject << /Scan 7 0 R >>' : '/Font << /F1 7 0 R >>'} >> /Contents 5 0 R >>`,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 260 180] /Resources << >> /Contents 6 0 R >>',
    stream(scan ? 'q 132 0 0 168 24 46 cm /Scan Do Q' :
      '0.06 0.21 0.36 rg BT /F1 19 Tf 19 218 Td (Kondensation) Tj 0 -29 Td /F1 12 Tf (Begriffe und Beispiele) Tj ET'),
    stream('1 0 1 rg 0 0 260 180 re f'),
    scan ? stream(Buffer.from([
      35, 101, 146, 171, 209, 224,
      196, 224, 203, 31, 94, 72,
    ]), '/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8')
      : '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const chunks = [Buffer.from('%PDF-1.4\n')];
  let length = chunks[0].length;
  const entries = objects.map((object, index) => {
    const start = length;
    const chunk = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), Buffer.from(object), Buffer.from('\nendobj\n')]);
    chunks.push(chunk);
    length += chunk.length;
    return `${String(start).padStart(10, '0')} 00000 n \n`;
  });
  chunks.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries.join('')}trailer\n`
    + `<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`));
  return Buffer.concat(chunks);
}

const pdfs = {
  'pdf-text': {title: 'Begriffskarten zur Kondensation.pdf', bytes: fixturePdf(false)},
  'pdf-scan': {title: 'Scan – Beobachtung am Glas.pdf', bytes: fixturePdf(true)},
  'pdf-invalid': {title: 'Defekte Probe.pdf', bytes: Buffer.from('Ungültiges PDF')},
  'pdf-large': {title: 'Großes PDF.pdf', bytes: fixturePdf(false)},
  'pdf-delayed': {title: 'Verzögerte Vorschau.pdf', bytes: fixturePdf(false)},
};
const pdfOffers = Object.entries(pdfs).map(([id, {title}]) => ({id, title, kind: 'file', status: 'ready', pdf: true, preview: true}));

async function assertFirstPdfPage(button, scan) {
  const size = await button.boundingBox();
  assert.ok(size.width >= 48 && size.width <= 176 && size.height >= 48 && size.height <= 121);
  const rendered = await button.locator('img, .lesson-material-raster canvas').evaluate(async image => {
    if (image instanceof HTMLImageElement) await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth || image.width;
    canvas.height = image.naturalHeight || image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const color = (x, y) => Array.from(context.getImageData(x * canvas.width, y * canvas.height, 1, 1).data).slice(0, 3);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let ink = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index] < 200) ink++;
    }
    return {ratio: canvas.width / canvas.height, ink, color: color(.25, .28)};
  });
  const frame = await button.boundingBox();
  assert.ok(Math.abs(frame.width - frame.height * rendered.ratio) < 1, 'PDF frame follows page one');
  assert.equal(rendered.ratio, 180 / 260, 'rendered portrait page one rather than landscape page two');
  assert.ok(rendered.ink > 300, 'rendered actual page content');
  assert.deepEqual(rendered.color, scan ? [35, 101, 146] : [255, 255, 255]);
}

async function screenshots(page, stem) {
  if (!screenshotDir) return;
  await page.locator('.lesson-chat-scroll').evaluate(scroll => { scroll.scrollTop = 0; });
  await page.locator('.lesson-chat-panel').screenshot({
    path: join(screenshotDir, stem + '.png'), animations: 'disabled',
  });
}

async function preparePreviews(page) {
  return page.evaluate(() => {
    return Object.fromEntries([
      ...['Reiz', 'Sinneszelle', 'Rückenmark', 'Reaktion'].map((topic, i) =>
        ['station-' + i, '#fffefa', '#245668', (i + 1) + ' · ' + topic]),
      ['sheet', '#fff8e9', '#245668', 'Tau am Glas'],
      ['cloud', '#91c4df', '#f4fbfc', 'Wolke'],
      ['rain', '#d2f3e8', '#145d56', 'Wassertropfen'],
    ].map(([id, bg, fg, label]) => {
      const canvas = document.createElement('canvas');
      canvas.width = 352;
      const heights = {sheet: 498, 'station-0': 498, 'station-1': 352, 'station-2': 220, 'station-3': 1200};
      canvas.height = heights[id] ?? 220;
      const paint = canvas.getContext('2d');
      paint.fillStyle = bg;
      paint.fillRect(0, 0, canvas.width, canvas.height);
      paint.fillStyle = fg;
      paint.font = 'bold 25px system-ui';
      paint.fillText(label, 18, 38);
      if (id === 'cloud') {
        [[131, 118, 41], [184, 107, 53], [238, 128, 37]].forEach(([x, y, radius]) => {
          paint.beginPath();
          paint.arc(x, y, radius, 0, Math.PI * 2);
          paint.fill();
        });
      } else {
        paint.lineWidth = 2;
        paint.strokeStyle = fg;
        for (const y of [65, 92, 118, 145]) paint.strokeRect(18, y, id === 'sheet' ? 294 : 180, 17);
        if (id === 'rain') { paint.beginPath(); paint.arc(272, 95, 29, 0, Math.PI * 2); paint.fill(); }
      }
      return [id, canvas.toDataURL('image/png').split(',')[1]];
    }));
  });
}
function silence() {
  const wav = Buffer.alloc(40044);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  wav.fill(128, 44);
  return wav.toString('base64');
}

async function checkSelection(browser, origin, workspace) {
  const page = await browser.newPage({viewport, reducedMotion: workspace ? 'reduce' : 'no-preference'});
  const conversations = ['a', 'b', 'c'].map(id => ({id, title: 'Chat ' + id, revision: 1, status: 'active'}));
  const firstWrite = Promise.withResolvers();
  const firstRead = Promise.withResolvers();
  const staleRead = Promise.withResolvers();
  const writes = [];
  await page.route('**/_agent-experiment/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/conversation')) {
      const {conversationId} = route.request().postDataJSON();
      writes.push(conversationId);
      if (writes.length === 1) await firstWrite.promise;
      if (writes.length === 5) return route.fulfill({status: 409, json: {error: 'Synthetic rejection'}});
      return route.fulfill({json: {conversationId}});
    }
    if (!url.pathname.endsWith('/state')) return route.abort();
    const id = url.searchParams.get('conversationId') || 'a';
    if (id === 'c') await firstRead.promise;
    if (id === 'b') await staleRead.promise;
    return route.fulfill({json: {
      lessonId: 'lesson', status: {phase: 'connected'}, busy: false, connectionId: 'alpha', chatVersion: 1,
      conversationId: id, revision: 1, draftVersion: 0, conversations, draft: {text: id, attachments: [], saved: []},
      messages: [{question: 'Question ' + id, answer: 'Answer ' + id}],
    }});
  });
  await page.goto(origin + (workspace ? '/?lang=en&workspace' : '/?lang=de'));
  const row = id => page.locator('[data-conversation-id="' + id + '"]');
  const select = async id => {
    if (!workspace) await page.locator('.lesson-chat-history').click();
    await row(id).click();
  };
  const ready = async id => {
    await page.locator('.lesson-chat-answer').getByText('Answer ' + id, {exact: true}).waitFor();
    assert.equal(await page.locator('.lesson-chat-conversation textarea').inputValue(), id);
    assert.equal(await page.locator('.lesson-chat-loading').count(), 0);
  };
  await ready('a');
  const posted = page.waitForRequest(request => request.url().endsWith('/conversation'));
  await select('b');
  await posted;
  assert.equal(await row('b').getAttribute('aria-busy'), 'true');
  await row('c').click();
  firstWrite.resolve();
  const loading = page.locator('.lesson-chat-loading');
  await loading.filter({hasText: workspace ? 'Loading chat…' : 'Chat lädt …'}).waitFor({timeout: 3000});
  assert.equal(await loading.evaluate(node => getComputedStyle(node, '::before').animationName), workspace ? 'none' : 'chat-loading');
  assert.equal(await page.locator('.lesson-chat-exchange, .lesson-chat-conversation textarea').count(), 0);
  assert.deepEqual(writes, ['b', 'c']);
  if (screenshotDir) await page.screenshot({path: join(screenshotDir, 'loading-' + browser.browserType().name() + '-' + workspace + '.png')});
  firstRead.resolve();
  await ready('c');
  const read = page.waitForRequest(request => new URL(request.url()).searchParams.get('conversationId') === 'b');
  await select('b');
  await read;
  await select('a');
  await ready('a');
  staleRead.resolve();
  await select('c');
  await page.getByText('Synthetic rejection', {exact: true}).waitFor();
  assert.equal(await page.locator('.lesson-chat-loading').count(), 0);
  assert.equal(await page.evaluate(() => window.chatFixture.readDraft().text), 'a');
  await page.close();
}

async function checkDraftWrites(browser, origin) {
  const page = await browser.newPage({viewport});
  const requests = [];
  let version = 0;
  await page.route('**/_agent-experiment/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/state')) return route.fulfill({json: {
      lessonId: 'lesson', status: {phase: 'connected'}, busy: false, connectionId: 'alpha', chatVersion: 1,
      conversationId: 'current', revision: 1, draftVersion: 0, messages: [],
      conversations: [{id: 'current', title: 'Tau am Glas', revision: 1, status: 'active'}],
    }});
    const body = route.request().postDataJSON();
    requests.push(body);
    if (path.endsWith('/conversation')) return route.fulfill({json: {conversationId: 'current', draftVersion: ++version}});
    if (path.endsWith('/turn')) return route.fulfill({json: {conversationId: 'current', turnId: body.clientTurnId}});
    return route.abort();
  });
  await page.goto(origin + '/?lang=de');
  await page.waitForFunction(() => window.chatFixture?.conversation?.id === 'current');
  // Exercise the same save barrier that precedes desktop exit.
  assert.deepEqual(await page.evaluate(async () => {
    const chat = window.chatFixture;
    for (const text of ['T', 'Tau', 'Tau am Glas']) chat.editDraft('current', () => ({text}));
    return [chat.readDraft().text, await chat.draftsSaved()];
  }), ['Tau am Glas', true]);
  assert.deepEqual(requests.map(r => [r.draftVersion, r.draft.text]), [[0, 'Tau am Glas']]);
  // Send in the same task as the last keystroke. Save the turn ID with
  // the latest text before handing it to the host, then clear that draft.
  await page.evaluate(async () => {
    const chat = window.chatFixture;
    chat.editDraft('current', () => ({text: 'Warum Tau?'}));
    await chat.send();
  });
  assert.equal(requests.length, 4);
  const [, draft, turn, cleared] = requests;
  assert.ok(draft.draft.clientTurnId);
  assert.deepEqual([draft.draftVersion, draft.draft.text, draft.draft.clientTurnId], [1, 'Warum Tau?', turn.clientTurnId]);
  assert.equal(turn.text, draft.draft.text);
  assert.deepEqual([cleared.draftVersion, cleared.draft], [2, null]);
  await page.close();
}

async function checkStreaming(browser, origin) {
  const page = await browser.newPage({viewport});
  page.setDefaultTimeout(7500);
  const question = 'Wie entsteht Tau?';
  let running = {conversationId: 'current', id: 'one', question, answer: 'Erster Satz.', progress: 'Auftrag läuft …', streamVersion: 1};
  let workMode = 'draft';
  await page.route('**/_agent-experiment/**', route => {
    const url = new URL(route.request().url());
    if (!url.pathname.endsWith('/state')) return route.abort();
    const version = running ? 1 : 2;
    const full = url.searchParams.get('version') !== String(version);
    return route.fulfill({json: {
      lessonId: 'lesson', status: {phase: 'connected'}, busy: !!running, connectionId: 'alpha', chatVersion: version, workMode,
      conversationId: 'current', revision: version, draftVersion: 0, running,
      conversations: full ? [
        ...Array.from({length: 24}, (_, index) => ({id: 'older-' + index, title: 'Thema ' + index, revision: 1, status: 'active'})),
        {id: 'current', title: 'Tau am Glas', revision: version, status: 'active'},
      ] : undefined,
      messages: !running ? [{turnId: 'one', status: 'completed', question, answer: 'Gespeicherte Antwort.'}] : full ? [] : undefined,
    }});
  });
  await page.goto(origin + '/?lang=de');
  const answer = page.locator('.lesson-chat-answer');
  await answer.waitFor();
  const expectText = text => page.waitForFunction(value => document.querySelector('.lesson-chat-answer')?.textContent.trim() === value, text);
  // The full response already established the streaming subscription.
  const firstCommit = await page.evaluate(() => window.hostCommits);
  running = {...running, answer: 'Zweiter Satz.', streamVersion: 2};
  await expectText(running.answer);
  const commits = await page.evaluate(() => window.hostCommits);
  assert.equal(commits, firstCommit, 'The first text update must also stay within the chat');
  running = {...running, answer: 'Korrigierter Satz.', streamVersion: 3};
  await expectText(running.answer);
  assert.equal(await page.evaluate(() => window.hostCommits), commits, 'Text-only updates must stay within the chat');
  // Hold a board response across a return to the original lesson. Its
  // cursor and permissions must not replace the still-streaming answer.
  const held = Promise.withResolvers();
  await page.route('**/_agent-experiment/state?lesson=other&*', route => held.resolve(route), {times: 1});
  const switchTo = lessonId => page.evaluate(lessonId => window.setScene({lessonId, elements: []}), lessonId);
  const request = page.waitForRequest('**/_agent-experiment/state?lesson=other&*');
  await switchTo('other');
  const query = new URL((await request).url()).searchParams;
  assert.equal(query.get('version'), '1');
  assert.equal(query.get('previousLesson'), 'lesson');
  await switchTo('lesson');
  await page.waitForFunction(() => window.chatFixture.isCurrent('current', 'alpha', 'lesson'));
  running = {...running, answer: 'Nach dem Wechsel.', streamVersion: 4};
  await (await held.promise).fulfill({json: {
    lessonId: 'other', status: {phase: 'connected'}, busy: false, connectionId: 'alpha',
    chatVersion: 1, conversationId: 'current', workMode: 'confirm', context: [], materialUpdates: [],
  }});
  await expectText(running.answer);
  assert.equal(await page.evaluate(() => window.workMode), 'draft');
  // The host can change rights and ask for approval without replacing the saved conversation.
  workMode = 'confirm';
  await page.waitForFunction(() => window.workMode === 'confirm');
  running = {...running, pending: {id: 'gate', kind: 'approval', text: 'Beispiel freigeben?'}};
  await page.getByText('Beispiel freigeben?', {exact: true}).waitFor();
  running = {...running, pending: undefined, answer: 'Neuer Entwurf.', streamVersion: 5};
  await expectText(running.answer);
  await page.locator('.lesson-chat-request-card').waitFor({state: 'detached'});
  running = {...running, answer: '', streamVersion: 6};
  await answer.waitFor({state: 'detached'});
  running = undefined;
  await expectText('Gespeicherte Antwort.');
  assert.equal(await page.locator('.lesson-chat-exchange').count(), 1);
  const history = page.locator('.lesson-chat-history');
  await history.press('Enter');
  const current = page.locator('.lesson-chat-overview [aria-current="true"]');
  assert.ok(await current.evaluate(row => {
    const rect = row.getBoundingClientRect();
    const list = row.closest('.lesson-chat-overview').getBoundingClientRect();
    return row === document.activeElement && rect.top >= list.top && rect.bottom <= list.bottom;
  }), 'The focused conversation must be visible in a long list');
  await page.keyboard.press('Escape');
  assert.ok(await history.evaluate(button => button === document.activeElement));
  await page.close();
}

async function checkHandoff(browser, origin, workspace, reading) {
  const page = await browser.newPage({viewport, reducedMotion: reading ? 'reduce' : 'no-preference'});
  page.setDefaultTimeout(7500);
  const previews = await preparePreviews(page);
  const history = Array.from({length: 18}, (_, i) => ({
    turnId: 'old-' + i, status: 'completed', question: 'Frage ' + i, answer: 'Eine frühere Antwort.',
  }));
  const question = 'Erstelle Material zur Kondensation.';
  const initialAnswer = workspace ? '' : 'Ich prüfe die Druckansicht.';
  let interim = initialAnswer;
  let busy = true;
  await page.route('**/_agent-experiment/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/artifact-preview')) return route.fulfill({json: {
      type: 'image/png', data: previews[route.request().postDataJSON().artifactId],
    }});
    if (!url.pathname.endsWith('/state')) return route.abort();
    return route.fulfill({json: {
      lessonId: 'lesson', status: {phase: 'connected'}, busy, connectionId: 'alpha', chatVersion: busy ? 1 : 2,
      conversationId: 'current', revision: busy ? 1 : 2, draftVersion: 0,
      conversations: [{id: 'current', title: 'Tau am Glas', revision: busy ? 1 : 2, status: 'active'}],
      running: busy ? {conversationId: 'current', id: 'one', question, answer: interim,
        progress: 'Auftrag läuft …', previewKinds: ['worksheet', 'interactive']} : undefined,
      messages: busy ? history : [...history, {turnId: 'one', status: 'completed', question,
        answer: 'Woher kommt das Wasser außen am Glas? '.repeat(5), artifacts: [{...offers[0], withoutSolution: reading}, {...offers[2], defaultViewport: {width: 800, height: 620}}]}],
    }});
  });
  await page.goto(origin + '/?lang=de&width=364' + (workspace ? '&workspace' : ''));
  const scroll = page.locator('.lesson-chat-scroll');
  const tile = scroll.locator('.chat-preview').first();
  const bottom = node => node.scrollHeight - node.clientHeight - node.scrollTop;
  await tile.waitFor();
  await page.waitForFunction(() => {
    const node = document.querySelector('.lesson-chat-scroll');
    return node.scrollTop > 0 && Math.abs(node.scrollHeight - node.clientHeight - node.scrollTop) <= 1;
  });
  // Let the reader leave the pinned end during a streamed line break. Returning
  // to the end must resume following the reply through the final handoff.
  if (!workspace && !reading) {
    const box = await scroll.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    interim += ' ' + 'Ein weiteres Beispiel. '.repeat(5);
    await page.waitForFunction(() => document.querySelector('.lesson-chat-exchange:last-child .lesson-chat-answer')
      ?.getAnimations().some(animation => animation.playState === 'running'));
    await page.mouse.wheel(0, -180);
    const settled = answer => page.waitForFunction(text => {
      const last = document.querySelector('.lesson-chat-exchange:last-child .lesson-chat-answer');
      return last?.textContent.trim() === text && !last.getAnimations().length;
    }, answer.trim());
    await settled(interim);
    assert.ok(await scroll.evaluate(bottom) > 100, 'A growing reply must not swallow a wheel scroll');
    const top = await scroll.evaluate(node => node.scrollTop);
    interim = initialAnswer;
    await settled(interim);
    assert.equal(await scroll.evaluate(node => node.scrollTop), top);
    await scroll.evaluate(node => { node.scrollTop = node.scrollHeight; });
  }
  const before = await tile.boundingBox();
  const exercise = scroll.locator('.chat-preview').last();
  const reservedWidth = (await exercise.boundingBox()).width;
  if (reading) assert.equal(await tile.evaluate(el => getComputedStyle(el).animationName), 'none');
  else assert.equal(await tile.evaluate(el => getComputedStyle(el).animationDuration), '0.15s');
  if (reading) {
    await scroll.evaluate(node => { node.scrollTop = 90; });
    await page.waitForFunction(() => document.querySelector('.lesson-chat-scroll').scrollTop === 90);
  }
  await scroll.evaluate(node => {
    window.handoff = [];
    const sample = () => {
      const row = node.querySelector('.lesson-chat-exchange:last-child');
      window.handoff.push([row.querySelector('.lesson-chat-answer')?.getBoundingClientRect().height ?? 0,
        row.querySelectorAll('.chat-preview')[1]?.getBoundingClientRect().width]);
      window.sampling = requestAnimationFrame(sample);
    };
    sample();
  });
  busy = false;
  await scroll.locator('.chat-result-title').first().waitFor();
  await page.waitForFunction(() => !document.querySelector('.lesson-chat-exchange:last-child .lesson-chat-answer').getAnimations().length);
  const frames = await page.evaluate(() => {
    cancelAnimationFrame(window.sampling);
    return window.handoff;
  });
  assert.equal((await scroll.locator('.chat-result-title .sr-only').first().textContent()).trim(),
    reading ? 'Arbeitsblatt' : 'Arbeitsblatt und Lösung');
  const finalHeight = (await scroll.locator('.lesson-chat-answer').last().boundingBox()).height;
  const finalWidth = (await exercise.boundingBox()).width;
  assert.ok(finalWidth < reservedWidth && frames[0][0] < finalHeight);
  assert.equal(frames.some(([h]) => h > frames[0][0] + 1 && h < finalHeight - 1), !reading);
  assert.equal(frames.some(([, w]) => w > finalWidth + 1 && w < reservedWidth - 1), !reading);
  if (reading) assert.equal(await scroll.evaluate(node => node.scrollTop), 90);
  else {
    await tile.locator('img').waitFor();
    assert.ok(Math.abs(await scroll.evaluate(bottom)) <= 1);
    assert.ok(Math.abs((await tile.boundingBox()).y - before.y) <= 1, 'Caption replaces the status without moving the worksheet');
    assert.equal(await tile.locator('img').evaluate(el => getComputedStyle(el).animationDuration), '0.18s');
  }
  await page.close();
}

async function run(browser, engine, workspace, origin, width, browserPreviews = false) {
  const page = await browser.newPage({viewport, hasTouch: browserPreviews && !workspace});
  page.setDefaultTimeout(7500);
  const previews = await preparePreviews(page);
  const stem = engine + (workspace ? '-Arbeitsbereich' : '-Seitenleiste-' + width);
  const issues = [];
  page.on('pageerror', error => issues.push(error.message));
  const requests = [];
  const artifacts = structuredClone(offers);
  const stations = Array.from({length: 4}, (_, index) => ({
    ...offers[1], id: 'station-' + index, title: 'Reflexbogen – Station ' + (index + 1),
  }));
  if (browserPreviews) stations[3].preview = false;
  const openedPdfs = [];
  let proofViews = 0;
  let delayFirstPreview;
  const delayedPreview = new Promise(resolve => { delayFirstPreview = resolve; });
  const archivedAudio = {kind: 'audio', name: 'probe.wav', path: 'material/probe.wav'};
  const archivedPdf = {kind: 'pdf', id: 'pdf-text', name: pdfs['pdf-text'].title, path: 'material/karten.pdf', modifiedAt: 1};
  const archived = [
    {kind: 'interactive', id: 'sheet', name: 'Tau am Glas: Beobachtung und Auswertung', path: 'html/sheet', entry: 'index.html',
      print: {entry: 'druck.html', page: 'A4', orientation: 'portrait', mode: 'template'}, defaultViewport: {width: 794, height: 1123}},
    {kind: 'interactive', id: 'solution', name: 'Tau am Glas: Lösung', path: 'html/solution', entry: 'index.html',
      defaultViewport: {width: 794, height: 1123}},
  ];
  let version = 0;
  let includeMixed = false;
  let removed = false;
  let holdReads;
  let heldReads = 0;
  let offerCount = workspace ? 3 : width === 280 ? 2 : 1;
  let releaseMedia;
  const mediaReady = new Promise(resolve => { releaseMedia = resolve; });
  let releaseSheet;
  const sheetReady = new Promise(resolve => { releaseSheet = resolve; });
  let finishAdoption;
  const adoption = new Promise(resolve => { finishAdoption = resolve; });
  await page.context().route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/__chat_material/solution/index.html') return route.fulfill({
      contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><h1>Lösung zum Tauversuch</h1>',
    });
    if (url.pathname === '/__chat_material/sheet/index.html') return route.fulfill({
      contentType: 'text/html', body: '<!doctype html><h1>Tau am Glas</h1><label>Beobachtung <textarea></textarea></label>',
    });
    const pdfFile = url.pathname.match(/^\/__chat_material\/(pdf-[a-z]+)\/document\.pdf$/);
    if (pdfFile) {
      const id = pdfFile[1];
      openedPdfs.push(id);
      return route.fulfill({contentType: 'application/pdf', body: pdfs[id].bytes});
    }
    if (url.pathname === '/api/archive/lessons/lesson/materials') {
      if (holdReads) { heldReads++; await holdReads; }
      return route.fulfill({json: {lessonId: 'lesson', basis: {archivePath: 'basis'}, materials: [
        archivedAudio,
        ...(artifacts[0].status === 'confirmed' && !removed ? archived : []),
        ...(artifacts.some(item => item.id === archivedPdf.id && item.status === 'confirmed') ? [archivedPdf] : []),
      ]}});
    }
    if (url.pathname === '/api/archive/lessons/lesson/materials/file' && url.searchParams.get('path') === archivedPdf.path) {
      return route.fulfill({contentType: 'application/pdf', body: pdfs['pdf-text'].bytes});
    }
    if (/\/materials\/interactive\/(sheet|solution)\//.test(url.pathname)) return route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><body style="background:#fff8e9;color:#245668;margin:60px;font:30px system-ui"><h1>Tau am Glas</h1><p>Beobachtung und Auswertung</p><div style="border:3px solid;height:260px"></div></body>',
    });
    if (!url.pathname.startsWith('/_agent-experiment/')) return route.continue();
    if (url.pathname.endsWith('/state')) return route.fulfill({json: {
      lessonId: url.searchParams.get('lesson'), status: {phase: 'connected', model: 'gpt-6.2-sol'},
      busy: false, connectionId: 'alpha', chatVersion: version, workMode: 'confirm',
      conversationId: 'current', revision: 1, draftVersion: 0,
      conversations: [{id: 'current', title: 'Kondensation am Glas', revision: 1, status: 'active'}],
      messages: [{turnId: 'earlier', status: 'completed', question: browserPreviews ? 'Zeig mir vier Stationen zum Reflexbogen mit Quellenlinks.' : 'Erstelle Material zur Kondensation.',
        steering: browserPreviews ? [] : ['Bitte kurz halten.', 'Mit einem Bild.', 'Für Klasse sechs.'].map((text, id) => ({id: String(id), text, status: 'accepted'})),
        answer: browserPreviews ? 'Hier sind die vier Vorschauen. [Hilfe](https://school.invalid/help) [Fremdlink](https://unknown.invalid/)\n\n**[Quelle](https://school.invalid/station-0)**\n\n[Material auf Website öffnen](https://school.invalid/station-1)' : 'Hier ist das Material zur Beobachtung am kalten Glas.',
        effects: browserPreviews ? [] : Array.from({length: artifacts[2].hasAudio ? 4 : 1}, (_, index) => ({
          kind: 'media-speech', status: 'confirmed', id: 'clip-' + index, index, count: 4, transcriptCheck: 'review',
        })),
        artifacts: browserPreviews ? stations : url.searchParams.get('lesson') === 'other'
          ? artifacts.map(item => item.status === 'confirmed' ? {...item, status:'ready', references:undefined, lessonId:undefined} : item)
          : includeMixed ? artifacts : artifacts.slice(0, offerCount),
        webSources: browserPreviews
          ? [{title:'Suchtreffer', url:'https://SCHOOL.invalid/station-1'},
            ...stations.map(({id, title}, index) => ({title, url: 'https://school.invalid/' + id, artifactId: index ? id : undefined})),
            {title:'Hilfe', url:'https://school.invalid/help'}, {title:'Übersicht',url:'https://example.org/'},
            {title:'Zusatz',url:'https://school.invalid/extra'}, {title:'Duplikat',url:'https://school.invalid/extra'}]
          : [{title: 'Übersicht zur Kondensation', url: 'https://example.org/kondensation'}],
      }],
    }});
    const body = route.request().postDataJSON();
    requests.push({path: url.pathname, body});
    if (width === 364 && url.pathname.endsWith('/artifact-preview') && ['cloud', 'rain'].includes(body.artifactId)) await mediaReady;
    if (url.pathname.endsWith('/artifact-preview') && body.artifactId === 'sheet') await sheetReady;
    if (url.pathname.endsWith('/artifact-preview') && pdfs[body.artifactId]) {
      if (body.artifactId === 'pdf-large') return route.fulfill({status: 409, json: {error: 'Vorschau-Limit'}});
      if (body.artifactId === 'pdf-delayed' && ++proofViews === 1) {
        await delayedPreview;
        // The requesting tab has already aborted its HTTP request.
        return route.abort().catch(() => {});
      }
      return route.fulfill({json: {type: 'application/pdf', data: pdfs[body.artifactId].bytes.toString('base64')}});
    }
    if (url.pathname.endsWith('/artifact-preview')) return route.fulfill({json: body.artifactId === 'audio'
      ? {name: 'probe.wav', type: 'audio/wav', data: silence()} : {type: 'image/png', data: previews[body.artifactId === 'video' ? 'cloud' : body.artifactId]}});
    if (url.pathname.endsWith('/artifact-open') && pdfs[body.artifactId]) {
      assert.equal(body.conversationId, 'current');
      assert.equal(body.role, undefined);
      if (body.artifactId === 'pdf-invalid') return route.fulfill({status: 403, json: {error: 'Quellenzugriff entzogen'}});
      return route.fulfill({json: {path: '/__chat_material/' + body.artifactId + '/document.pdf'}});
    }
    if (url.pathname.endsWith('/artifact-open')) return route.fulfill({json: {path: body.role === 'solution' ? '/__chat_material/solution/index.html' : '/__chat_material/sheet/index.html'}});
    if (url.pathname.endsWith('/artifact-adopt')) {
      assert.equal(body.conversationId, 'current');
      assert.equal(body.lessonId, 'lesson');
      if (body.artifactId === 'audio') {
        if (artifacts[3].status === 'ready') {
          Object.assign(artifacts[3], {status: 'uncertain', lessonId: 'lesson', recoverable: true});
          version++;
          return route.fulfill({status: 409, json: {error: 'Import unterbrochen'}});
        }
        assert.equal(body.recoverMaterial, true);
        Object.assign(artifacts[3], {status: 'confirmed', lessonId: 'lesson',
          references: [{kind: 'material', lessonId: 'lesson', path: archivedAudio.path, title: archivedAudio.name}]});
        version++;
        return route.fulfill({json: {ok: true}});
      }
      if (body.artifactId === 'pdf-text') {
        const item = artifacts.find(artifact => artifact.id === body.artifactId);
        item.status = 'confirmed';
        item.lessonId = 'lesson';
        item.references = [{kind: 'material', lessonId: 'lesson', path: archivedPdf.path, title: archivedPdf.name}];
        version++;
        return route.fulfill({json: {ok: true}});
      }
      if (body.artifactId !== 'sheet') return route.fulfill({status: 409, json: {error: 'Synthetischer Fehler'}});
      const item = artifacts[0];
      item.status = 'pending';
      version++;
      await adoption;
      item.status = 'confirmed';
      item.lessonId = 'lesson';
      item.references = archived.map(entry => ({kind: 'material', lessonId: 'lesson', path: entry.path, title: entry.name}));
      version++;
      return route.fulfill({json: {ok: true}});
    }
    if (url.pathname.endsWith('/reference')) return route.fulfill({json: body});
    return route.fulfill({status: 404, json: {error: 'Unused synthetic route'}});
  });
  await page.goto(origin + '/?lang=de&width=' + width + (workspace ? '&workspace' : ''));
  const exchange = page.locator('.lesson-chat-exchange').first();
  const results = exchange.locator('.chat-results');
  const cards = results.locator(':scope > .chat-result');
  const thumbnail = (title,action) => exchange.getByRole('button', {exact: true, name: workspace
    ? '„' + title + '“ neben dem Chat öffnen' : title + ' ' + action});
  if (browserPreviews) {
    // The existing card must start loading when a later reply adds its preview.
    await cards.nth(3).waitFor();
    await thumbnail(stations[0].title, 'vergrößern').locator('img').waitFor();
    assert.ok(!requests.some(request => request.path.endsWith('/artifact-preview')
      && request.body.artifactId === stations[3].id));
    stations[3].preview = true;
    version++;
    for (const {title, id} of stations) {
      const preview = thumbnail(title,'vergrößern');
      const box = await preview.locator('img').evaluate(async img => {
        await img.decode();
        const {width, height} = img.getBoundingClientRect();
        return {width, height, radius: getComputedStyle(img).borderRadius, ratio: img.naturalWidth / img.naturalHeight, fit: getComputedStyle(img).objectFit};
      });
      assert.equal(box.fit, 'contain');
      assert.equal(box.radius, '6px');
      assert.ok(box.height >= (workspace ? 125 : 48) && box.height <= (workspace ? 190 : 110));
      if (box.width > 48) assert.ok(Math.abs(box.width - box.height * box.ratio) < 1, id);
      const source = exchange.getByRole('link', {name: 'Quelle · ' + title + ' · school.invalid'});
      assert.equal(await source.getAttribute('href'), 'https://school.invalid/' + id);
      assert.equal(await source.isVisible(), true);
      assert.equal(await source.locator('bdi').innerText(), title);
      const target = await source.boundingBox();
      if (!workspace) assert.ok(target.width >= 48 && target.height >= 48);
      assert.ok(target.y >= (await preview.boundingBox()).y + box.height - 1);
    }
    assert.equal(await cards.count(), 4);
    const captions = await cards.locator('.chat-result-title .chat-card-source').evaluateAll(nodes =>
      nodes.map(node => node.getBoundingClientRect().top));
    assert.equal(captions.length, 4);
    assert.ok(Math.abs(captions[0] - captions[1]) < 1);
    if (!workspace) assert.ok(Math.abs(captions[2] - captions[3]) < 1);
    assert.doesNotMatch(await exchange.locator('.lesson-chat-answer').innerText(),/Quelle|Material auf/);
    assert.deepEqual(await exchange.locator('.lesson-chat-answer a').evaluateAll(nodes => nodes.map(n => n.href)),
      ['https://school.invalid/help']);
    const more = exchange.locator('.chat-more-sources');
    assert.equal(await more.locator('a').count(),2);
    assert.equal(await more.locator('a').first().isVisible(),false);
    await more.locator('summary').click();
    assert.equal(await more.locator('a').first().isVisible(),true);
    assert.ok(await exchange.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (screenshotDir) await exchange.screenshot({path: join(screenshotDir, stem + '-Quellen.png')});
    assert.deepEqual(issues, []);
    console.log(stem, 'four screenshots and source links passed');
    await page.close();
    return;
  }
  const [sheet, cloud, rain] = [0, 1, 2].map(index =>
    thumbnail(offers[index].title,index === 1 ? 'vergrößern' : 'im Browser öffnen'));
  await cards.first().scrollIntoViewIfNeeded();
  await sheet.waitFor();
  await sheet.locator('.chat-preview-loading').waitFor();
  assert.ok(await sheet.isEnabled());
  async function checkCaption() {
    const offset = await cards.first().evaluate(card => {
      const preview = card.querySelector('.chat-preview').getBoundingClientRect();
      // A hyphenated first line can include a separate rectangle for the hyphen.
      const rects = [...card.querySelector('.chat-result-title bdi').getClientRects()];
      const line = rects.filter(rect => rect.top === rects[0].top);
      const center = (Math.min(...line.map(r => r.left)) + Math.max(...line.map(r => r.right))) / 2;
      return center - (preview.x + preview.width / 2);
    });
    assert.ok(Math.abs(offset) < 1, 'Portrait caption offset ' + offset);
  }
  await checkCaption();
  const reserved = await sheet.boundingBox();
  assert.ok(Math.abs(reserved.x - (await results.boundingBox()).x) < 1, 'First sheet starts at the text margin');
  releaseSheet();
  await sheet.locator('img').evaluate(img => img.decode());
  const loaded = await sheet.boundingBox();
  assert.ok(Math.abs(loaded.height - reserved.height) < 1 && Math.abs(loaded.width - reserved.width) < 1);
  await checkCaption();
  if (offerCount === 1) {
    await screenshots(page, stem + '-Ein-Angebot');
    offerCount = 3;
    version++;
    await cards.nth(2).waitFor();
  }
  if (offerCount === 2) {
    await cloud.locator('img').evaluate(img => img.decode());
    assert.equal(await cards.count(), 2);
    assert.equal(await cards.locator('.chat-result-preview[draggable=true]').count(), 2);
    await screenshots(page, stem + '-Zwei-Angebote');
    offerCount = 3;
    version++;
    await cards.nth(2).scrollIntoViewIfNeeded();
  }
  const layout = () => results.evaluate(node => {
    const top = node.getBoundingClientRect().top;
    return [...node.querySelectorAll('.chat-preview, .chat-result-title')].map(element => {
      const rect = element.getBoundingClientRect();
      return [rect.left, rect.top - top, rect.width, rect.height];
    });
  });
  if (width === 364) {
    await results.locator('.chat-preview-loading[data-kind="image"][data-animate]').waitFor();
    await results.locator('.chat-preview-loading[data-kind="interactive"][data-animate]').waitFor();
    // The worksheet can finish its crossfade during the preference change.
    const shimmer = () => results.locator('.chat-preview-loading[data-kind="image"]').evaluate(node => getComputedStyle(node, '::after').animationName);
    assert.equal(await shimmer(), 'preview-sweep');
    await page.emulateMedia({reducedMotion: 'reduce'});
    assert.equal(await shimmer(), 'none');
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await screenshots(page, stem + '-Laden');
  }
  const initialLayout = await layout();
  releaseMedia();
  for (const button of [sheet, cloud, rain]) {
    await button.locator('img').evaluate(img => img.decode());
  }
  assert.deepEqual(await layout(), initialLayout, 'Preview and title positions stay fixed through decode');
  await results.locator('.chat-preview-loading').first().waitFor({state: 'detached'});
  assert.equal(await exchange.locator('details:not(.lesson-chat-steering-history)').count(), 0);
  assert.equal(await exchange.getByRole('link', {name: 'Übersicht zur Kondensation · example.org'}).count(), 1);
  await page.mouse.move(1, 1);
  await exchange.locator('.lesson-chat-question').scrollIntoViewIfNeeded();
  const previewBoxes = await results.locator('.chat-preview').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect()));
  assert.equal(previewBoxes.length, 3);
  assert.ok(Math.abs(previewBoxes[0].height - previewBoxes[1].height) < 1);
  assert.ok(Math.abs(previewBoxes[0].width - previewBoxes[0].height * 352 / 498) < 1);
  assert.ok(previewBoxes.slice(1).every(rect => rect.width >= (workspace ? 200 : 110) && rect.width <= (workspace ? 304 : 176) && rect.height >= 48));
  if (workspace) {
    assert.ok(Math.abs(previewBoxes[2].top - previewBoxes[0].top) < 1);
    assert.ok(Math.abs(previewBoxes[1].left - previewBoxes[0].right - 12) < 1);
  } else assert.ok(previewBoxes[2].top > previewBoxes[0].bottom);
  assert.ok(Math.abs(previewBoxes[1].top - previewBoxes[0].top) < 1);
  assert.equal(await exchange.getByText(lessonTitle).count(), 0);
  const notes = exchange.locator('.lesson-chat-steering-history');
  const summary = notes.locator('summary');
  assert.equal(await summary.innerText(), '3 Ergänzungen');
  assert.equal(await notes.getByRole('listitem').count(), 0);
  await summary.click();
  assert.equal(await notes.getByRole('listitem').count(), 3);
  await summary.click();
  assert.equal(await notes.evaluate(node => Boolean(node.closest('.lesson-chat-question'))), true);
  // Read both boxes together. Collapsing the hints can scroll the conversation
  // between two Playwright calls without changing the gap.
  const noteGap = await exchange.evaluate(node => {
    const question = node.querySelector('.lesson-chat-question').getBoundingClientRect();
    const answer = node.querySelector('.lesson-chat-answer').getBoundingClientRect();
    return answer.top - question.bottom;
  });
  assert.ok(noteGap >= 8 && noteGap <= 12, 'Collapsed hints have compact spacing');
  const header = page.locator('.lesson-chat-header');
  assert.ok((await header.boundingBox()).height <= 50);
  assert.ok(await header.evaluate(node => node.scrollWidth <= node.clientWidth));
  const adopt = card => card.locator('.chat-keyboard-place');
  const first = cards.first();
  const firstAdoption = adopt(first);
  const adoptionName = `„${offers[0].title}“ in die Stunde „${lessonTitle}“ übernehmen`;
  assert.equal(await firstAdoption.getAttribute('aria-label'), adoptionName);
  assert.equal(await firstAdoption.evaluate(el => getComputedStyle(el).pointerEvents), 'none');
  assert.equal(await exchange.locator('.chat-speech').count(), 1);
  await checkCaption();
  const firstPreview = await sheet.boundingBox();
  const firstTitle = await first.locator('.chat-result-title').boundingBox();
  assert.ok(firstTitle.y - firstPreview.y - firstPreview.height <= 8);

  await sheet.hover();
  assert.equal(await cards.getByRole('button', {name: /ins Materialarchiv übernehmen|Lösung zu „/}).count(), 0);
  assert.equal(await cards.locator('.lucide-archive, .lucide-key-round').count(), 0);
  await screenshots(page, stem + '-Drei-Angebote');
  if (workspace) {
    await sheet.click();
    await page.frameLocator('.chat-side iframe').getByRole('textbox').fill('Tropfen außen');
    assert.equal(await results.getByText('Vorschau', {exact: true}).count(), 0);
  }
  const popupPromise = page.waitForEvent('popup');
  if (workspace) await page.getByRole('button', {name: 'Im Browser öffnen', exact: true}).click();
  else await sheet.click();
  const popup = await popupPromise;
  await popup.getByRole('textbox').fill('Tropfen außen');
  await popup.close();
  await cloud.click();
  if (workspace) {
    const image = page.locator('.chat-side img');
    await image.evaluate(node => node.decode());
    assert.equal(await image.getAttribute('alt'), offers[1].title);
    await page.locator('.chat-side').getByRole('button', {name: 'Vergrößern', exact: true}).click();
  }
  await exchange.getByRole('dialog', {name: offers[1].title}).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await exchange.getByRole('dialog').count(), 0);
  if (workspace) {
    await page.getByRole('button', {name: 'Materialvorschau schließen'}).click();
    assert.ok(await cloud.evaluate(node => document.activeElement === node));
  }
  assert.equal(requests.filter(request => request.path.endsWith('/artifact-adopt')).length, 0);

  // A silent package must not take over a separate speech result. A package
  // with an audio asset carries the warning instead of four extra players.
  artifacts[2].hasAudio = true;
  version++;
  await cards.nth(2).getByText('Der erkannte Text weicht ab. Bitte Aufnahme anhören.').waitFor();
  assert.equal(await exchange.locator('.chat-speech').count(), 0);
  assert.equal(await exchange.locator('.chat-audio').count(), 0);
  if (screenshotDir) await cards.nth(2).screenshot({path: join(screenshotDir, stem + '-Narration.png')});
  includeMixed = true;
  version++;
  await cards.nth(offers.length - 1).waitFor();
  assert.equal(await cards.count(), offers.length);
  // The result cards can stay unchanged while the editor replaces its event handlers.
  await page.evaluate(() => window.setScene(scene => ({...scene, revision: 1})));
  await page.waitForFunction(() => window.sceneRevision === 1);
  for (const [index, offer] of offers.entries()) {
    const drag = cards.nth(index).locator('[draggable=true]').first();
    if (offer.status === 'ready') {
      if (!workspace && width === 280 && ['cloud', 'link'].includes(offer.id)) {
        await drag.scrollIntoViewIfNeeded();
        const box = await drag.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(240, 260, {steps: 16});
        const preview = page.locator('.material-flight');
        if (offer.id === 'cloud') {
          // Pickup reuses the loaded inline PNG to avoid a synchronous WebKit canvas decode.
          const image = preview.locator('.material-lift > img');
          await image.waitFor();
          assert.ok(await image.evaluate(async (node, png) => {
            await node.decode();
            return !node.draggable && node.naturalWidth > 0 && node.currentSrc === 'data:image/png;base64,' + png;
          }, previews.cloud));
        } else {
          const label = preview.locator('.material-link bdi');
          await label.waitFor();
          assert.equal(await label.textContent(), offer.title);
        }
        await page.mouse.up();
        await preview.waitFor({state: 'detached'});
      }
      await drag.evaluate(node => {
        node.dispatchEvent(new DragEvent('dragstart', {bubbles:true, dataTransfer:new DataTransfer()}));
        node.dispatchEvent(new DragEvent('dragend', {bubbles:true}));
      });
      assert.deepEqual(await page.evaluate(() => [window.dragged, window.dragRevision]), [offer.id, 1],
        'drag uses the latest scene handler in the same lesson');
    } else assert.equal(await drag.count(), 0);
    assert.equal(await cards.nth(index).locator('.chat-result-title bdi').textContent(), offer.title);
    assert.equal(await cards.nth(index).evaluate(element => getComputedStyle(element).borderBlockStartWidth), '0px');
  }
  for (const index of [4, 5, 6]) {
    const row = cards.nth(index);
    assert.equal(await row.locator(workspace && index === 6 ? '.chat-result-preview' : '.chat-result-title').getAttribute('draggable'), 'true');
    assert.equal(await adopt(row).getAttribute('aria-label'), `„${offers[index].title}“ in die Stunde „${lessonTitle}“ übernehmen`);
  }
  for (const index of [1, 2, 6]) {
    Object.assign(artifacts[index], {status: 'uncertain', lessonId: 'lesson', recoverable: true});
  }
  version++;
  for (const index of [1, 2, 6]) {
    const card = cards.nth(index);
    await card.getByRole('button', {name: 'Prüfen und platzieren'}).waitFor();
    assert.equal(await card.locator('.chat-result-title').getAttribute('draggable'), 'true');
    Object.assign(artifacts[index], offers[index], {status: 'ready', recoverable: false, lessonId: undefined});
  }
  version++;
  const unavailable = cards.nth(7);
  await unavailable.getByText('Ergebnis nicht verfügbar').waitFor();
  assert.equal(await adopt(unavailable).count(), 0);
  const uncertain = cards.nth(8);
  await uncertain.getByRole('alert').getByText('Übernahme unklar. Bitte prüfe die Stunde.', {exact: false}).waitFor();
  assert.equal(await uncertain.locator('.chat-result-status-target').textContent(), lessonTitle);
  assert.equal(await adopt(uncertain).count(), 0);
  const audio = cards.nth(3);
  assert.equal(await exchange.locator('.chat-speech, .chat-result details, audio[controls]').count(), 0);
  await audio.getByText('Der erkannte Text weicht ab. Bitte Aufnahme anhören.').waitFor();
  const play = audio.getByRole('button', {name: 'Anhören'});
  await play.hover();
  await play.locator('.lucide-play').waitFor();
  if (screenshotDir) await audio.screenshot({path: join(screenshotDir, stem + '-Play.png')});
  // A short viewport scrolls the question into view between mousedown and
  // dragstart, moving a different card under the pointer. Use the fixed header.
  await play.dragTo(header);
  assert.equal(await page.evaluate(() => window.dragged), 'audio');
  assert.equal(requests.filter(r => r.body.artifactId === 'audio').length, 0);
  await play.click();
  const pause = audio.getByRole('button', {name: 'Pausieren'});
  await pause.waitFor();
  await page.waitForFunction(() => document.querySelector('.chat-result audio')?.currentTime > 0);
  await pause.click();
  await play.waitFor();
  assert.equal(await audio.getByRole('alert').count(), 0);
  await play.press('Space');
  await pause.waitFor();
  await pause.press('Space');
  await play.waitFor();
  assert.equal(requests.filter(r => r.body.artifactId === 'audio').length, 1);
  const track = audio.getByRole('slider', {name: 'Wiedergabeposition'});
  await track.press('Home');
  await track.press('ArrowRight');
  await page.waitForFunction(() => Math.abs(document.querySelector('.chat-result audio').currentTime - 0.1) < 0.01);
  await track.click();
  await page.waitForFunction(() => Math.abs(document.querySelector('.chat-result audio').currentTime - 2.5) < 0.2);
  const saving = page.waitForEvent('download');
  await audio.getByRole('button', {name: 'Audio herunterladen'}).click();
  const file = await saving;
  assert.equal(file.suggestedFilename(), 'probe.wav');
  assert.equal((await readFile(await file.path())).toString('base64'), silence());
  assert.equal(requests.filter(r => r.body.artifactId === 'audio').length, 1);
  if (screenshotDir && workspace) {
    await page.mouse.move(1, 1);
    await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
    await audio.locator('.chat-audio').screenshot({path: join(screenshotDir, stem + '-Player.png')});
    await page.evaluate(() => document.documentElement.dataset.theme = 'light');
  }
  await play.evaluate(button => button.blur());
  assert.ok(await audio.locator('audio').evaluate(el => el.paused && !el.controls));
  await page.mouse.move(1, 1);
  await screenshots(page, stem + '-Gemischt');
  await adopt(cards.nth(1)).focus();
  await page.keyboard.press('Enter');
  await cards.nth(1).getByRole('alert').getByText('Übernahme nicht bestätigt.', {exact: false}).waitFor();
  assert.equal(await adopt(cards.nth(1)).isEnabled(), true);
  await firstAdoption.focus();
  await page.keyboard.press('Enter');
  await first.getByRole('status').getByText('Übernahme läuft…').waitFor();
  assert.equal(await firstAdoption.count(), 0);
  assert.equal(await first.locator('.chat-preview-pending').count(), 1);
  assert.equal(await first.locator('button.chat-preview').count(), 0);
  finishAdoption();
  await first.getByText('Übernommen', {exact: true}).waitFor();
  assert.equal(await first.locator('.chat-result-title bdi').textContent(), offers[0].title);
  assert.equal(await first.getByText(lessonTitle).count(), 0);
  assert.equal(await firstAdoption.count(), 1, 'allow placing again');
  await first.locator('.chat-preview iframe').first().waitFor();
  assert.equal(await first.locator('.chat-adopted-references .chat-preview').count(), 2);
  const pair = await first.locator('.chat-adopted-references .chat-preview').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect()));
  assert.ok(pair.every(box => box.width >= 48 && Math.abs(box.width - box.height * 210 / 297) < 1 && box.height >= 48 && Math.abs(box.y - pair[0].y) < 1));
  const adoptedReference = first.getByRole('button', {name: offers[0].title + ' in der Stunde zeigen', exact: true});
  assert.equal(await adoptedReference.evaluate(button => button === document.activeElement), true);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.openedReference?.path === 'html/sheet');
  assert.equal(requests.filter(request => request.path.endsWith('/artifact-adopt') && request.body.artifactId === 'sheet').length, 1);
  await first.scrollIntoViewIfNeeded();
  await page.mouse.move(1, 1);
  await screenshots(page, stem + '-Uebernommen');
  if (workspace) {
    await first.locator('.chat-preview').first().click();
    await page.frameLocator('.chat-side iframe').getByRole('heading', {name: 'Tau am Glas'}).waitFor();
    assert.match(await page.locator('.chat-side iframe').getAttribute('src'), /chat-preview=workspace/);
    await page.getByRole('button', {name: 'Materialvorschau schließen'}).click();
  }
  const mark = card => card.getByRole('img', {name: 'Im Canvas'});
  const scene = (elements, lessonId = 'lesson') => page.evaluate(value => window.setScene(value), {lessonId, elements});
  const student = {type: 'rectangle', customData: {archiveMaterialPath: 'basis/html/sheet', materialKind: 'interactive-html'}};
  assert.equal(await mark(first).count(), 0, 'archive adoption alone has no canvas check');
  await scene([student]);
  await mark(first).waitFor();
  assert.equal(await mark(first.locator('.chat-preview').first()).count(), 1);
  assert.equal(await mark(first.locator('.chat-preview').last()).count(), 0);
  let release;
  holdReads = new Promise(resolve => { release = resolve; });
  const firstRead = page.waitForRequest(request => request.url().endsWith('/api/archive/lessons/lesson/materials'));
  await scene([student], 'other');
  await firstRead;
  await mark(first).waitFor({state: 'detached'});
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  holdReads = undefined;
  release();
  assert.equal(heldReads, 1, 'Visible previews share the previous lesson read during a switch');
  await first.locator('.chat-result-preview').waitFor();
  assert.equal(await cards.nth(1).getByRole('alert').count(), 0, 'A placement failure belongs to the original lesson');
  removed = true;
  await scene([student]);
  const stale = first.locator('.chat-adopted-references .chat-file-reference[draggable=true]');
  await stale.nth(1).waitFor();
  for (const index of [0, 1]) {
    await stale.nth(index).evaluate(node => node.dispatchEvent(new DragEvent('dragstart', {bubbles:true, dataTransfer:new DataTransfer()})));
    const offer = await page.evaluate(() => window.draggedOffer);
    assert.equal(offer.artifactId, 'sheet');
    assert.equal(offer.referenceIndex, index);
    assert.equal(offer.source, undefined, 'revalidate private source instead of trusting old archive path');
  }
  removed = false;
  await scene([student], 'other');
  await first.locator('.chat-result-preview').waitFor();
  await scene([student]);
  await mark(first).waitFor();
  await scene([{...student, isDeleted: true}]);
  await mark(first).waitFor({state: 'detached'});
  await adopt(audio).focus();
  await page.keyboard.press('Enter');
  const retry = audio.getByRole('button', {name: 'Prüfen und platzieren'});
  await retry.waitFor();
  await audio.getByText('Der erkannte Text weicht ab. Bitte Aufnahme anhören.').waitFor();
  assert.equal(await exchange.locator('.chat-speech').count(), 0);
  await play.click();
  await pause.click();
  const recoveredDownload = page.waitForEvent('download');
  await audio.getByRole('button', {name: 'Audio herunterladen'}).click();
  assert.equal((await readFile(await (await recoveredDownload).path())).toString('base64'), silence());
  if (screenshotDir) await audio.screenshot({path: join(screenshotDir, stem + '-Recovery.png')});
  await retry.click();
  await audio.locator('.chat-audio-reference').waitFor();
  assert.equal(await mark(audio).count(), 0);
  const clip = {type: 'rectangle', customData: {archiveMaterialPath: 'basis/material/probe.wav', materialKind: 'audio'}};
  await scene([student, clip]);
  await mark(audio).waitFor();
  await mark(first).waitFor();
  await play.click();
  await pause.click();
  if (screenshotDir && workspace) {
    await page.mouse.move(1, 1);
    await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
    await first.screenshot({path: join(screenshotDir, stem + '-Blatt.png')});
    await audio.locator('.chat-audio-reference').screenshot({path: join(screenshotDir, stem + '-Audio.png')});
  }
  await scene([student]);
  await mark(audio).waitFor({state: 'detached'});
  if (!workspace && width === 280) {
    // The delayed PDF must be able to leave the viewport even in screenshot mode.
    await page.setViewportSize({...viewport, height: 760});
    artifacts.push(...structuredClone(pdfOffers.filter(item => item.id !== 'pdf-delayed')));
    version++;
    const pdfButton = id => exchange.getByRole('button', {name: pdfs[id].title + ' im Browser öffnen', exact: true});
    const card = id => cards.filter({has: page.locator('.chat-result-title bdi', {hasText: pdfs[id].title})});
    const text = pdfButton('pdf-text');
    const scan = pdfButton('pdf-scan');
    await text.scrollIntoViewIfNeeded();
    await assertFirstPdfPage(text, false);
    await scan.scrollIntoViewIfNeeded();
    await assertFirstPdfPage(scan, true);
    assert.ok(await results.evaluate(list => list.scrollWidth <= list.clientWidth));
    assert.equal(await card('pdf-text').locator('.chat-preview').count(), 1);
    assert.equal(await first.locator('.chat-preview-pdf').count(), 0, 'worksheet proofs stay HTML references');
    if (screenshotDir) {
      await page.mouse.move(1, 1);
      await card('pdf-text').screenshot({path: join(screenshotDir, stem + '-PDF-Text.png'), animations: 'disabled'});
      await card('pdf-scan').screenshot({path: join(screenshotDir, stem + '-PDF-Scan.png'), animations: 'disabled'});
    }
    const offeredPdf = artifacts.find(item => item.id === 'pdf-text');
    Object.assign(offeredPdf, {status: 'uncertain', lessonId: 'lesson', recoverable: true});
    version++;
    const retryPdf = card('pdf-text').getByRole('button', {name: 'Prüfen und platzieren'});
    await retryPdf.waitFor();
    assert.equal(await card('pdf-text').locator('.chat-result-title').getAttribute('draggable'), 'true');
    Object.assign(offeredPdf, {status: 'ready', recoverable: false, lessonId: undefined});
    version++;
    await retryPdf.waitFor({state: 'detached'});
    async function openPdf(id) {
      const button = pdfButton(id);
      const navigation = page.context().waitForEvent('request', {
        predicate: request => new URL(request.url()).pathname === '/__chat_material/' + id + '/document.pdf',
      });
      const opened = new Set(page.context().pages());
      await button.focus();
      await page.keyboard.press('Enter');
      await navigation;
      await page.waitForFunction(() => !document.querySelector('.chat-preview-pdf:disabled'));
      for (const tab of page.context().pages()) if (!opened.has(tab)) await tab.close();
    }
    await openPdf('pdf-text');
    await openPdf('pdf-scan');
    const invalid = card('pdf-invalid');
    await invalid.scrollIntoViewIfNeeded();
    await invalid.getByRole('status').getByText('Vorschau nicht verfügbar').waitFor();
    await pdfButton('pdf-invalid').click();
    await invalid.getByRole('alert').getByText('PDF konnte nicht geöffnet werden.').waitFor();
    const large = card('pdf-large');
    await large.scrollIntoViewIfNeeded();
    await large.getByRole('status').getByText('Vorschau nicht verfügbar').waitFor();
    await openPdf('pdf-large');
    assert.deepEqual(openedPdfs, ['pdf-text', 'pdf-scan', 'pdf-large']);
    // Start the cancellation case only after navigating the other PDFs.
    artifacts.push(structuredClone(pdfOffers.find(item => item.id === 'pdf-delayed')));
    version++;
    const delayed = card('pdf-delayed');
    await Promise.all([
      proofViews || page.waitForRequest(request =>
        request.url().endsWith('/artifact-preview') && request.postDataJSON()?.artifactId === 'pdf-delayed'),
      delayed.scrollIntoViewIfNeeded(),
    ]);
    const aborted = page.waitForEvent('requestfailed', {predicate: request =>
      request.url().endsWith('/artifact-preview') && request.postDataJSON()?.artifactId === 'pdf-delayed'});
    await page.locator('.lesson-chat-scroll').evaluate(scroll => { scroll.scrollTop = 0; });
    await aborted;
    delayFirstPreview();
    await delayed.scrollIntoViewIfNeeded();
    await assertFirstPdfPage(pdfButton('pdf-delayed'), false);
    assert.equal(proofViews, 2);
    const adopted = card('pdf-text');
    await adopt(adopted).focus();
    await page.keyboard.press('Enter');
    await adopted.getByText('Übernommen', {exact: true}).waitFor();
    const reference = adopted.getByRole('button', {name: pdfs['pdf-text'].title + ' in der Stunde zeigen'});
    await reference.scrollIntoViewIfNeeded();
    await assertFirstPdfPage(reference, false);
    await scene([{type: 'image', customData: {archiveMaterialPath: 'basis/' + archivedPdf.path}}]);
    await mark(adopted).waitFor();
    assert.equal(await reference.evaluate(button => button === document.activeElement), true);
    assert.equal(await adopted.locator('.chat-preview').count(), 1, 'one archive reference replaces the private preview');
    if (screenshotDir) {
      await page.mouse.move(1, 1);
      await adopted.screenshot({path: join(screenshotDir, stem + '-PDF-Uebernommen.png'), animations: 'disabled'});
    }
    await page.keyboard.press('Enter');
    await page.waitForFunction(path => window.openedReference?.path === path, archivedPdf.path);
    console.log(engine, 'PDF text, raster, original, fallback, cancellation and adopted reference passed');
  }
  assert.deepEqual(issues, []);
  console.log(stem, 'passed', previewBoxes.map(rect => rect.width.toFixed(1)).join(' / ') + ' px');
  await page.close();
}

try {
  if (screenshotDir) await mkdir(screenshotDir, {recursive: true});
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const workspace of [false, true]) await checkSelection(browser, origin, workspace);
      await checkDraftWrites(browser, origin);
      await checkStreaming(browser, origin);
      console.log(engine.name(), 'live text, permission changes and final snapshot passed');
      for (const workspace of [false, true]) {
        for (const reading of [false, true]) await checkHandoff(browser, origin, workspace, reading);
      }
      console.log(engine.name(), 'live material handoff and reading position passed');
      for (const workspace of [false, true]) await run(browser, engine.name(), workspace, origin, 280, true);
      for (const [workspace, width] of [[false, 280], [false, 364], [true, 364]]) await run(browser, engine.name(), workspace, origin, width);
    } finally { await browser.close(); }
  }
} finally {
  await server.close();
  await rm(cacheDir, {recursive: true, force: true});
}
