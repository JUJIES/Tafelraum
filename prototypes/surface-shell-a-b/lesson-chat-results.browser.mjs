import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, webkit} from 'playwright';
import {createServer} from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const cacheDir = await mkdtemp(join(tmpdir(), 'tafelraum-lesson-chat-ui-'));
const entry = join(root, 'lesson-chat-results-fixture.jsx');
const lessonTitle = 'Naturwissenschaften in Jahrgangsstufe sieben – Wir untersuchen die Entstehung von Kondenswasser am kalten Glas und erklären die Veränderung mit dem Teilchenmodell';
const server = await createServer({
  root, cacheDir, configFile: false, logLevel: 'error',
  oxc: {jsx: {runtime: 'automatic'}},
  server: {host: '127.0.0.1', port: 0, watch: null},
  optimizeDeps: {noDiscovery: true, include: ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom/client', 'lucide-react', 'marked', '@tauri-apps/api/core']},
  plugins: [{
    name: 'lesson-chat-results-fixture',
    resolveId(id) { if (id === '/lesson-chat-results-fixture.jsx') return entry; },
    load(id) {
      if (id !== entry) return;
      return `
        import {createRoot} from 'react-dom/client';
        import {LessonChatPanel} from './src/LessonChatPanel';
        import {useLessonChat} from './src/lesson-chat-client';
        import {setUiLocale} from './src/i18n/locale';
        import './src/styles.css';
        const params = new URLSearchParams(location.search);
        setUiLocale(params.get('lang'));
        document.documentElement.dataset.theme = 'light';
        const noop = () => {};
        const width = Number(params.get('width')) || 280;
        const lessonName = id => id === 'lesson' ? ${JSON.stringify(lessonTitle)} : undefined;
        function Fixture() {
          const chat = useLessonChat('lesson', 'lesson');
          return <div style={{'--lesson-chat-width': width + 'px'}}>
            <LessonChatPanel chat={chat} lessonId="lesson" open width={width} lessonName={lessonName}
              workspace={params.has('workspace')} onResize={noop} onOpenChange={noop} onWorkspaceChange={noop}
              onFollow={async reference => { window.openedReference = reference; }} onAgentRights={noop}/>
          </div>;
        }
        createRoot(document.querySelector('#root')).render(<Fixture/>);
      `;
    },
    configureServer(vite) {
      vite.middlewares.use((request, response, next) => {
        if (new URL(request.url, 'http://127.0.0.1').pathname !== '/') return next();
        response.setHeader('content-type', 'text/html');
        response.end('<!doctype html><meta charset="utf-8"><meta name="tafelraum-lesson-chat" content="synthetic"><div id="root"></div><script type="module" src="/lesson-chat-results-fixture.jsx"></script>');
      });
    },
  }],
});
const offers = [
  {id: 'sheet', title: 'Tau am Glas: Beobachtung und Auswertung', kind: 'worksheet', status: 'ready', preview: true},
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
      ['sheet', '#fff8e9', '#245668', 'Tau am Glas'],
      ['cloud', '#91c4df', '#f4fbfc', 'Wolke'],
      ['rain', '#d2f3e8', '#145d56', 'Wassertropfen'],
    ].map(([id, bg, fg, label]) => {
      const canvas = document.createElement('canvas');
      canvas.width = 352;
      canvas.height = 220;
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
  const wav = Buffer.alloc(8044);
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

async function run(browser, engine, workspace, origin, width) {
  const page = await browser.newPage({viewport});
  page.setDefaultTimeout(7500);
  const previews = await preparePreviews(page);
  const stem = engine + (workspace ? '-Arbeitsbereich' : '-Seitenleiste-' + width);
  const issues = [];
  page.on('pageerror', error => issues.push(error.message));
  const requests = [];
  const artifacts = structuredClone(offers);
  const archived = [
    {kind: 'interactive', id: 'sheet', name: 'Tau am Glas: Beobachtung und Auswertung', path: 'html/sheet', entry: 'index.html',
      print: {entry: 'druck.html', page: 'A4', orientation: 'portrait', mode: 'template'}, defaultViewport: {width: 794, height: 1123}},
    {kind: 'interactive', id: 'solution', name: 'Tau am Glas: Lösung', path: 'html/solution', entry: 'index.html',
      print: {entry: 'druck.html', page: 'A4', orientation: 'portrait', mode: 'template'}, defaultViewport: {width: 794, height: 1123}},
  ];
  let version = 0;
  let includeMixed = false;
  let offerCount = !workspace && width === 280 ? 2 : 3;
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
    if (url.pathname === '/api/archive/lessons/lesson/materials') return route.fulfill({
      json: {materials: artifacts[0].status === 'confirmed' ? archived : []},
    });
    if (/\/materials\/interactive\/(sheet|solution)\//.test(url.pathname)) return route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><body style="background:#fff8e9;color:#245668;margin:60px;font:30px system-ui"><h1>Tau am Glas</h1><p>Beobachtung und Auswertung</p><div style="border:3px solid;height:260px"></div></body>',
    });
    if (!url.pathname.startsWith('/_agent-experiment/')) return route.continue();
    if (url.pathname.endsWith('/state')) return route.fulfill({json: {
      lessonId: 'lesson', status: {phase: 'connected', model: 'gpt-6.2-sol'},
      busy: false, connectionId: 'alpha', chatVersion: version, workMode: 'confirm',
      conversationId: 'current', revision: 1, draftVersion: 0,
      conversations: [{id: 'current', title: 'Kondensation am Glas', revision: 1, status: 'active'}],
      messages: [{turnId: 'earlier', status: 'completed', question: 'Erstelle Material zur Kondensation.',
        answer: 'Hier ist das Material zur Beobachtung am kalten Glas.',
        artifacts: includeMixed ? artifacts : artifacts.slice(0, offerCount),
        webSources: [{title: 'Übersicht zur Kondensation', url: 'https://example.org/kondensation'}],
      }],
    }});
    const body = route.request().postDataJSON();
    requests.push({path: url.pathname, body});
    if (url.pathname.endsWith('/artifact-preview')) return route.fulfill({json: body.artifactId === 'audio'
      ? {type: 'audio/wav', data: silence()} : {type: 'image/png', data: previews[body.artifactId]}});
    if (url.pathname.endsWith('/artifact-open')) return route.fulfill({json: {path: body.role === 'solution' ? '/__chat_material/solution/index.html' : '/__chat_material/sheet/index.html'}});
    if (url.pathname.endsWith('/artifact-adopt')) {
      assert.equal(body.conversationId, 'current');
      assert.equal(body.lessonId, 'lesson');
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
  const sheet = exchange.getByRole('button', {name: offers[0].title + ' im Browser öffnen', exact: true});
  const cloud = exchange.getByRole('button', {name: offers[1].title + ' vergrößern', exact: true});
  const rain = exchange.getByRole('button', {name: offers[2].title + ' im Browser öffnen', exact: true});
  await cards.first().scrollIntoViewIfNeeded();
  await sheet.waitFor();
  if (offerCount === 2) {
    await cloud.locator('img').evaluate(img => img.decode());
    assert.equal(await cards.count(), 2);
    assert.ok(await cards.first().locator('.chat-result-adopt').isVisible());
    assert.ok(await cards.nth(1).getByText('Übernehmen', {exact: true}).isVisible());
    await screenshots(page, stem + '-Zwei-Angebote');
    offerCount = 3;
    version++;
    await cards.nth(2).scrollIntoViewIfNeeded();
  }
  for (const button of [sheet, cloud, rain]) {
    await button.locator('img').evaluate(img => img.decode());
  }
  assert.equal(await exchange.locator('details').count(), 0);
  assert.equal(await exchange.getByRole('link', {name: 'Übersicht zur Kondensation · example.org'}).count(), 1);
  await page.mouse.move(1, 1);
  await exchange.locator('.lesson-chat-question').scrollIntoViewIfNeeded();
  const previewBoxes = await results.locator('.chat-preview').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect()));
  assert.equal(previewBoxes.length, 3);
  assert.ok(previewBoxes.every(rect => rect.width >= 110 && rect.width <= 176 && rect.height >= 48));
  if (workspace) assert.ok(Math.abs(previewBoxes[2].top - previewBoxes[0].top) < 1);
  else assert.ok(previewBoxes[2].top > previewBoxes[0].bottom);
  assert.ok(Math.abs(previewBoxes[1].top - previewBoxes[0].top) < 1);
  const target = exchange.locator('.chat-result-target');
  assert.equal(await target.count(), 1);
  assert.equal(await target.locator('bdi').getAttribute('title'), lessonTitle);
  assert.equal(await target.locator('bdi').textContent(), lessonTitle);
  assert.ok((await target.boundingBox()).height < 25, 'the destination fits on one line');
  if (!workspace) assert.ok(await target.locator('bdi').evaluate(name => name.scrollWidth > name.clientWidth));
  const adopt = card => card.locator('.chat-result-adopt');
  const first = cards.first();
  const firstAdoption = adopt(first);
  const adoptionName = `„${offers[0].title}“ in die Stunde „${lessonTitle}“ übernehmen`;
  assert.equal(await firstAdoption.getAttribute('aria-label'), adoptionName);
  assert.equal(await firstAdoption.getAttribute('title'), adoptionName);
  const buttonBox = await firstAdoption.boundingBox();
  assert.ok(buttonBox.width >= 48 && buttonBox.height >= 48);
  const firstPreview = await sheet.boundingBox();
  const firstTitle = await first.locator('.chat-result-title').boundingBox();
  assert.ok(firstTitle.y - firstPreview.y - firstPreview.height <= 8);
  assert.ok(buttonBox.y - firstTitle.y - firstTitle.height <= 8);
  const key = first.getByRole('button', {name: 'Lösung zu „' + offers[0].title + '“ im Browser öffnen'});
  const keyBox = await key.boundingBox();
  assert.ok(keyBox.width >= 48 && keyBox.height >= 48);
  assert.ok(Math.abs(keyBox.y - buttonBox.y) < 1);
  assert.equal(await firstAdoption.getByText('Übernehmen', {exact: true}).isVisible(), firstPreview.width > 168);
  await screenshots(page, stem + '-Drei-Angebote');
  const popupPromise = page.waitForEvent('popup');
  await sheet.click();
  const popup = await popupPromise;
  await popup.getByRole('textbox').fill('Tropfen außen');
  await popup.close();
  const solutionPromise = page.waitForEvent('popup');
  await key.click();
  const solution = await solutionPromise;
  await solution.getByRole('heading', {name: 'Lösung zum Tauversuch'}).waitFor();
  await solution.close();
  await cloud.click();
  await exchange.getByRole('dialog', {name: offers[1].title}).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await exchange.getByRole('dialog').count(), 0);
  assert.equal(requests.filter(request => request.path.endsWith('/artifact-adopt')).length, 0);

  includeMixed = true;
  version++;
  await cards.nth(offers.length - 1).waitFor();
  assert.equal(await cards.count(), offers.length);
  for (const [index, offer] of offers.entries()) {
    assert.equal(await cards.nth(index).locator('.chat-result-title bdi').textContent(), offer.title);
    assert.equal(await cards.nth(index).evaluate(element => getComputedStyle(element).borderBlockStartWidth), '0px');
  }
  for (const index of [4, 5, 6]) {
    const row = cards.nth(index);
    const title = await row.locator('.chat-result-title').boundingBox();
    const action = await adopt(row).boundingBox();
    assert.ok(action.width >= 48 && action.height >= 48);
    assert.equal(await adopt(row).getByText('Übernehmen', {exact: true}).isVisible(), workspace || width > 280);
    assert.equal(await adopt(row).getAttribute('aria-label'), `„${offers[index].title}“ in die Stunde „${lessonTitle}“ übernehmen`);
    assert.ok(Math.abs(title.y + title.height / 2 - action.y - action.height / 2) < 2);
  }
  const unavailable = cards.nth(7);
  await unavailable.getByText('Ergebnis nicht verfügbar').waitFor();
  assert.equal(await adopt(unavailable).count(), 0);
  const uncertain = cards.nth(8);
  await uncertain.getByRole('alert').getByText('Übernahme unklar. Bitte prüfe die Stunde.', {exact: false}).waitFor();
  assert.equal(await uncertain.locator('.chat-result-status-target').textContent(), lessonTitle);
  assert.equal(await adopt(uncertain).count(), 0);
  const audio = cards.nth(3);
  assert.equal(await audio.getByRole('button', {name: 'Anhören'}).count(), 1);
  await audio.getByRole('button', {name: 'Anhören'}).click();
  await audio.locator('audio').evaluate(audio => new Promise((resolve, reject) => {
    if (audio.readyState >= 1) resolve();
    else {
      audio.addEventListener('loadedmetadata', resolve, {once: true});
      audio.addEventListener('error', reject, {once: true});
    }
  }));
  await page.mouse.move(1, 1);
  await screenshots(page, stem + '-Gemischt');
  await adopt(cards.nth(1)).click();
  await cards.nth(1).getByRole('alert').getByText('Übernahme nicht bestätigt.', {exact: false}).waitFor();
  assert.equal(await adopt(cards.nth(1)).isEnabled(), true);
  await firstAdoption.focus();
  await page.keyboard.press('Enter');
  await first.getByRole('status').getByText('Übernahme läuft…').waitFor();
  assert.equal(await firstAdoption.count(), 0);
  finishAdoption();
  await first.getByText('Übernommen', {exact: true}).waitFor();
  assert.equal(await first.locator('.chat-result-title bdi').textContent(), offers[0].title);
  assert.equal(await first.getByText(lessonTitle).count(), 0);
  assert.equal(await firstAdoption.count(), 0);
  await first.locator('.chat-preview iframe').first().waitFor();
  assert.equal(await first.locator('.chat-adopted-references .chat-preview').count(), 2);
  const pair = await first.locator('.chat-adopted-references .chat-preview').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect()));
  assert.ok(pair.every(box => box.width >= 76 && box.height >= 48 && Math.abs(box.y - pair[0].y) < 1));
  const adoptedReference = first.getByRole('button', {name: offers[0].title + ' in der Stunde zeigen', exact: true});
  assert.equal(await adoptedReference.evaluate(button => button === document.activeElement), true);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.openedReference?.path === 'html/sheet');
  assert.equal(requests.filter(request => request.path.endsWith('/artifact-adopt') && request.body.artifactId === 'sheet').length, 1);
  await first.scrollIntoViewIfNeeded();
  await page.mouse.move(1, 1);
  await screenshots(page, stem + '-Uebernommen');
  assert.deepEqual(issues, []);
  console.log(stem, 'passed', previewBoxes.map(rect => rect.width.toFixed(1)).join(' / ') + ' px');
  await page.close();
}

try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const [workspace, width] of [[false, 280], [false, 364], [true, 364]]) await run(browser, engine.name(), workspace, origin, width);
    } finally { await browser.close(); }
  }
} finally {
  await server.close();
  await rm(cacheDir, {recursive: true, force: true});
}
