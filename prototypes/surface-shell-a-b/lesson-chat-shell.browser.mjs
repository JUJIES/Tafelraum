// Run after the web build. The archive, teacher access and ChatGPT replies are synthetic.
import {holdChatRoute, newChatPage} from './lesson-chat-test-helpers.mjs';
import assert from 'node:assert/strict';
import {settle as settleMotion} from '../../scripts/browser-animation.mjs';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import jsQR from 'jsqr';
import {PNG} from 'pngjs';
import {chromium, webkit} from 'playwright';
import {createDesktopServer, initializeEmptyArchive} from './desktop-server.mjs';

const root = await mkdtemp(join(tmpdir(), 'teacher-chat-shell-'));
const evidence = process.env.TAFELRAUM_CHAT_SCREENSHOTS;
const webRoot = fileURLToPath(new URL('./dist', import.meta.url));

async function checkLessonSwitch(browser, origin) {
  const {page, issues} = await newChatPage(browser, {viewport: {width: 1360, height: 850}, locale: 'de-DE'});
  const changes = [];
  const first = 'lesson-start', second = 'lesson-b';
  const messages = Array.from({length: 30}, (_, i) => ({
    turnId: 'turn-' + i, status: 'completed', question: 'Frage ' + i, answer: 'Antwort auf Frage ' + i,
  }));
  function materials(lesson) {
    return messages.slice(0, 6).map((_, index) => ({index, artifacts: [{
      kind: 'interactive', id: 'item-' + index, title: 'Versuch ' + index, defaultViewport: {width: 800, height: 500},
      ...(lesson === first ? {status: 'confirmed', lessonId: first,
        references: [{kind: 'material', lessonId: first, title: 'Versuch', path: 'html/x' + index}]} : {status: 'ready'}),
    }]}));
  }
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') {
      const response = await route.fetch();
      return route.fulfill({response, body: (await response.text()).replace('</head>', '<meta name="tafelraum-lesson-chat" content="personal"></head>')});
    }
    if (url.pathname.endsWith('/_agent-experiment/access')) return route.fulfill({json: {access: 'synthetic'}});
    if (!url.pathname.endsWith('/_agent-experiment/state')) return route.continue();
    const lesson = url.searchParams.get('lesson'), previous = url.searchParams.get('previousLesson');
    const full = url.searchParams.get('version') !== '7';
    if (full || previous !== null) changes.push([full, previous, lesson]);
    return route.fulfill({json: {
      lessonId: lesson, status: {phase: 'connected'}, busy: false, connectionId: 'alpha', chatVersion: 7,
      conversationId: 'current', revision: 1, draftVersion: 0,
      ...(full && {conversations: [{id: 'current', title: 'Versuche', revision: 1, status: 'active'}],
        messages: messages.map((message, index) => ({...message, artifacts: materials(lesson)[index]?.artifacts}))}),
      ...(previous !== null && {materialUpdates: materials(lesson), context: []}),
    }});
  });
  await page.goto(origin);
  await page.locator('.lesson-chat-edge').click();
  await settleMotion(page.locator('.app-shell'));
  const anchor = page.locator('[data-exchange="turn-16"]');
  await anchor.evaluate(row => {
    const node = row.closest('.lesson-chat-scroll');
    node.scrollTop += row.getBoundingClientRect().top - node.getBoundingClientRect().top;
  });
  const position = () => anchor.evaluate(async row => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return row.getBoundingClientRect().top;
  });
  const y = await position();
  const edge = page.locator('.lesson-chat-edge');
  const close = page.locator('[data-ui="chat-close"]');
  const shell = page.locator('.app-shell');
  await close.click();
  await settleMotion(shell);
  assert.ok(await edge.evaluate(node => node === document.activeElement));
  await edge.click();
  await settleMotion(shell);
  assert.ok(await page.locator('.lesson-chat-history').evaluate(node => node === document.activeElement));
  assert.ok(Math.abs(await position() - y) <= 1, 'Reopening keeps the reading anchor');
  // A new interaction before the slide's first frame takes precedence.
  await close.evaluate(async button => {
    button.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: 1}));
    await Promise.resolve();
    document.querySelector('.archive-toggle').focus({preventScroll: true});
  });
  await settleMotion(shell);
  assert.ok(await page.locator('.archive-toggle').evaluate(node => node === document.activeElement));
  await edge.click();
  await settleMotion(shell);
  assert.ok(Math.abs(await position() - y) <= 1);
  const original = await anchor.elementHandle();
  for (const id of [second, first]) {
    await page.locator('.lesson-link[data-lesson-id="' + id + '"]').click();
    await page.locator(id === first ? '.chat-adopted-references' : '.chat-result-preview').first().waitFor();
    assert.equal(await original.evaluate(row => row.isConnected), true);
    assert.ok(Math.abs(await position() - y) <= 1, 'Keep the same question at the reading edge');
  }
  assert.deepEqual(changes.slice(changes.findIndex(change => change[2] === first) + 1),
    [[false, first, second], [false, second, first]]);
  assert.deepEqual(issues, []);
  await page.close();
}

async function checkRepeatedDrop(page, sent, draft, archivePath) {
  const canvas = page.locator('.canvas-engine').first();
  const dialog = page.locator('dialog[open][aria-labelledby="material-duplicate-title"]');
  const repeat = () => draft.dragTo(canvas, {targetPosition:{x:320,y:280}});
  const board = new URL('/api/archive/lessons/lesson-start/board', page.url()).href;
  const copies = snapshot => snapshot.elements.filter(element =>
    !element.isDeleted && element.type === 'image' && element.customData?.archiveMaterialPath === archivePath);

  // The toolbar is already enabled while the first transfer is in flight.
  const pending = await holdChatRoute(page, 'artifact-adopt', () =>
    sent.dragTo(canvas, {targetPosition:{x:240,y:240}}));
  await repeat();
  assert.equal(await dialog.count(), 0, 'No duplicate prompt before the first placement');
  await Promise.all([
    page.waitForResponse(response => response.url() === board && response.ok()
      && response.request().method() === 'PUT' && copies(response.request().postDataJSON()).length === 1),
    pending.fallback(),
  ]);
  await repeat();
  await dialog.getByText('Abbrechen', {exact:true}).click();
  await dialog.waitFor({state:'detached'});
  const saved = await page.request.get(board);
  assert.ok(saved.ok());
  assert.equal(copies(await saved.json()).length, 1, 'Cancelling must keep just the original image');
}

try {
  for (const engine of [chromium, webkit]) {
    // The uploads have different names but identical bytes. Each run needs a fresh board.
    const archiveRoot = join(root, engine.name());
    await initializeEmptyArchive(archiveRoot);
    const path = join(archiveRoot, 'archive.json');
    const document = JSON.parse(await readFile(path, 'utf8'));
    const [seed] = document.catalog.lessons;
    document.catalog.lessons.push({...seed, id: 'lesson-b', title: 'Versuche'});
    document.catalog.lessonOrderBySeriesId[seed.seriesId].push('lesson-b');
    await writeFile(path, JSON.stringify(document));
    const server = await createDesktopServer({archiveRoot, webRoot});
    const origin = 'http://127.0.0.1:' + server.address().port;
    let browser;
    try {
      browser = await engine.launch();
      await checkLessonSwitch(browser, origin);
      const {page, issues} = await newChatPage(browser, {
        viewport: {width: 1360, height: 850}, colorScheme: 'dark', locale: 'de-DE',
      });
      let phase = 'disabled';
      const file = {type:'image/png', name: engine.name() + '-Vorlage.png',
        data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOQD6sFAAGKAPP3WdHFAAAAAElFTkSuQmCC'};
      let withFiles = false;
      let stored;
      const calls = [];
      const messages = [];
      let draftVersion = 0;
      let failNextDraft = false;
      const film = await readFile(new URL('../../scripts/fixtures/agent-media/blue.mp4', import.meta.url));
      await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/') {
          const response = await route.fetch();
          return route.fulfill({response, body: (await response.text()).replace('</head>', '<meta name="tafelraum-lesson-chat" content="personal"></head>')});
        }
        if (url.pathname === '/__chat_material/film.mp4') return route.fulfill({contentType: 'video/mp4', body: film});
        if (url.pathname === '/__chat_material/test.html') return route.fulfill({contentType: 'text/html; charset=utf-8',
          body: `<!doctype html><meta charset="utf-8"><style>body{background:#e2f4fa;color:#1b4562;margin:8%;font:26px system-ui}button{font:inherit}</style>
            <h1>Tau am Glas</h1><p>Wo entstehen die Tropfen?</p><button onclick="this.textContent='Außen am Glas'">Auflösen</button>`});
        if (!url.pathname.startsWith('/_agent-experiment/')) return route.continue();
        const action = url.pathname.split('/').pop();
        if (action === 'access') return route.fulfill({json: {access: 'synthetic'}});
        assert.equal(request.headers()['x-tafelraum-lesson-chat'], 'synthetic');
        if (action === 'quota') {
          assert.equal(request.headers()['x-tafelraum-chat-connection'], 'connection');
          return route.fulfill({json: {windows: []}});
        }
        if (action === 'state') {
          const connected = phase === 'connected';
          return route.fulfill({json: {lessonId: url.searchParams.get('lesson') ?? '', status: {phase,
            ...(phase === 'authorizing' && {attemptId: 'test', device: {
              verificationUrl: 'https://auth.openai.com/codex/device', userCode: 'TEST-1234'}}),
            ...(phase === 'error' && {canDisconnect: true, detail: 'Verbindung unterbrochen. Versuche es erneut oder trenne ChatGPT.'}),
            ...(connected && {email: 'lehrkraft@example.invalid', model: 'GPT-6.2 Sol'})},
            busy: false, chatVersion: calls.length, context: [],
            ...(withFiles && {draft: {text:'', saved:[], keep:false, attachments:[file]}}),
            messages: withFiles ? [{turnId:'one', status:'completed', question:'Meine Vorlage', answer:'Bereit',
              references: stored ? [{kind:'material', lessonId:'lesson-start', path:stored.material.path, title:file.name}] : [],
              attachments:[file.name], uploads:[{index:0, id:'sent', kind:'image', status:'ready', title:file.name}]}] : messages, connectionId: connected ? 'connection' : undefined,
            ...(phase !== 'disabled' && {conversationId: 'synthetic', conversations: [{id: 'synthetic', status: 'active', title: 'Taupunkt am Glas', revision: 1}], draftVersion}),
            ...(connected && {collection: false, workMode: 'prepare'})}});
        }
        if (action === 'reference' && withFiles) {
          return route.fulfill({json: {...request.postDataJSON(), archivePath: stored.archiveMaterialPath}});
        }
        if (action === 'artifact-adopt' && withFiles) {
          const {lessonId,artifactId} = request.postDataJSON();
          assert.equal(artifactId, 'sent');
          return route.fulfill({json:{alreadyArchived:true, artifact:{references:[{kind:'material', lessonId, path:stored.material.path}]}}});
        }
        calls.push(action);
        if (action === 'conversation') {
          assert.equal(request.postDataJSON().op, 'draft');
          if (failNextDraft) {
            failNextDraft = false;
            return route.fulfill({status: 409, json: {error: 'Entwurf geändert'}});
          }
          return route.fulfill({json: {conversationId: 'synthetic', draftVersion: ++draftVersion}});
        }
        if (action === 'turn') {
          const {text, clientTurnId} = request.postDataJSON();
          messages.push({turnId: clientTurnId, question: text, status: 'completed', answer: 'Warum bleibt ein warmes Glas trocken?',
            artifacts: [{id: 'task-v2', revisionOf: 'task', kind: 'interactive', title: 'Transferfrage', status: 'ready'}]});
          return route.fulfill({json: {conversationId: 'synthetic', turnId: clientTurnId}});
        }
        if (action === 'artifact-preview') return route.fulfill({status: 409, json: {error: 'Kein Standbild'}});
        if (action === 'artifact-open') {
          const {artifactId, embedded} = request.postDataJSON();
          assert.equal(embedded, true);
          return route.fulfill({json: {path: '/__chat_material/' + (artifactId === 'film' ? 'film.mp4' : 'test.html'),
            defaultViewport: {width: 900, height: 600}}});
        }
        if (action === 'enable') phase = 'disconnected';
        else if (action === 'login') {
          if (request.postDataJSON().type === 'chatgptDeviceCode') {
            phase = 'authorizing';
            return route.fulfill({json: {}});
          }
          assert.deepEqual(request.postDataJSON(), {});
          const resume = phase === 'error';
          phase = 'connected';
          return route.fulfill({json: resume ? {} : {authorizationUrl: origin + '/#synthetic'}});
        } else if (action === 'login-cancel') {
          assert.deepEqual(request.postDataJSON(), {attemptId: 'test'});
          phase = 'disconnected';
        } else if (action === 'logout') {
          assert.deepEqual(request.postDataJSON(), {});
          assert.equal(request.headers()['x-tafelraum-chat-connection'], phase === 'connected' ? 'connection' : undefined);
          phase = 'disconnected';
        } else throw Error(action);
        return route.fulfill({json: {ok: true}});
      });
      await page.goto(origin);
      const edge = page.locator('.lesson-chat-edge');
      await edge.locator('svg').waitFor();
      await page.locator('.toolbar button[aria-label="Material hinzufügen"]:enabled').waitFor();
      const iconHover = async target => {
        await target.hover();
        await settleMotion(target);
        const paint = await target.evaluate(node => {
          const style = getComputedStyle(node);
          return {width: node.offsetWidth, height: node.offsetHeight, image: style.backgroundImage,
            surface: style.backgroundColor, tint: style.getPropertyValue('--icon-tint')};
        });
        assert.ok(paint.width >= 48 && paint.height >= 48);
        assert.equal(paint.surface, 'rgba(0, 0, 0, 0)');
        assert.match(paint.image, /radial-gradient/);
        assert.notEqual(paint.tint, 'rgba(0, 0, 0, 0)');
        return paint.image;
      };
      const settingsTrigger = page.locator('.settings-trigger');
      const highlight = await iconHover(settingsTrigger);
      // Contact is visible on the first paint. Dragging away must still cancel the click.
      await page.mouse.down();
      const contact = await settingsTrigger.evaluate(button => ({
        paint: getComputedStyle(button).backgroundImage,
        fading: button.getAnimations().some(a => a.transitionProperty === '--icon-tint'),
        expanded: button.getAttribute('aria-expanded'),
      }));
      await page.mouse.move(10, 10);
      await page.mouse.up();
      assert.notEqual(contact.paint, highlight);
      assert.equal(contact.fading, false);
      assert.equal(contact.expanded, 'false');
      assert.equal(await settingsTrigger.getAttribute('aria-expanded'), 'false');
      assert.equal(await iconHover(page.locator('.toolbar button[aria-label="Auswahl"]')), highlight);
      const series = page.locator('.archive-series > summary').first();
      const rowColor = () => series.evaluate(node => getComputedStyle(node).backgroundColor);
      const idle = await rowColor();
      await series.hover();
      await settleMotion(series);
      assert.notEqual(await rowColor(), idle);
      assert.equal(await iconHover(series.locator('.archive-add-button')), highlight);
      assert.equal(await rowColor(), idle, 'The add button must not highlight its parent row');
      await page.mouse.move(10, 10);
      // Inspect a real intermediate frame independently of the test machine's frame rate.
      const checkSlide = async (control, property) => {
        const sample = await page.evaluate(async ({control, property}) => {
          const shell = document.querySelector('.app-shell');
          const rect = selector => document.querySelector(selector).getBoundingClientRect();
          const geometry = () => {
            const board = rect('.workspace');
            // A moving shell must not propagate new dimensions to every lesson.
            const row = getComputedStyle(document.querySelector('.lesson-link'));
            const rowLayout = ['--archive-progress', '--archive-offset', '--lesson-chat-progress',
              '--lesson-chat-expanded-width', '--lesson-chat-width', '--canvas-right', '--right-edge']
              .map(name => row.getPropertyValue(name));
            const engine = rect('.canvas-viewport > .canvas-engine');
            const viewport = rect('.canvas-viewport');
            const outside = document.elementFromPoint(board.right + 4, board.top + board.height / 2);
            const inset = selector => {
              const style = getComputedStyle(document.querySelector(selector), '::before');
              return style.content === 'none' ? 'none' : style.boxShadow;
            };
            const shadows = [inset('.workspace'), inset('.canvas-engine'), inset('.canvas-viewport')];
            return {rowLayout, shadows, engineLeft: engine.left, engineRight: engine.right, clipRight: viewport.right,
              leaks: Boolean(outside?.closest('.canvas-engine')),
              left: board.left, right: board.right, archive: rect('.archive-panel').right,
              chat: rect('.lesson-chat-panel').left, content: rect('.lesson-chat-content').width};
          };
          const before = geometry();
          document.querySelector(control).click();
          await new Promise(requestAnimationFrame);
          const slide = shell.getAnimations().find(animation => animation.transitionProperty === property);
          if (!slide) throw Error('Missing panel transition ' + property);
          // Sample the layout and the compositor layers on the same timeline.
          const motion = [slide, ...shell.getAnimations({subtree:true}).filter(animation =>
            ['transform', 'translate'].includes(animation.transitionProperty) &&
            animation.effect.target.matches('.archive-panel, .lesson-chat-panel, .canvas-viewport, .canvas-engine'))];
          const moves = selector => motion.some(a => a.effect.target.matches(selector));
          const archive = property === '--archive-progress';
          if (!moves(archive ? '.archive-panel' : '.lesson-chat-panel') ||
              !moves('.canvas-engine') || (!archive && !moves('.canvas-viewport'))) {
            throw Error('Missing matching canvas or panel transform for ' + property);
          }
          const midpoint = slide.effect.getTiming().duration / 2;
          for (const animation of motion) {
            animation.pause();
            animation.currentTime = midpoint;
          }
          const during = geometry();
          for (const animation of motion) animation.finish();
          if (control === '.archive-edge') {
            // Complete the panel layers before the slide drops its temporary gradient.
            const panel = shell.querySelector('.archive-panel');
            for (const animation of panel.getAnimations()) animation.finish();
            await slide.finished;
            if (panel.getAnimations().some(a => a.transitionProperty === 'background-color')) {
              throw Error('Archive background still fading over the frame after opening');
            }
          }
          const after = geometry();
          await new Promise(requestAnimationFrame);
          return {before, during, after, settledShadows: geometry().shadows};
        }, {control, property});
        const {before, during, after} = sample;
        const side = property === '--archive-progress' ? 'left' : 'right';
        assert.ok((during[side] - before[side]) * (after[side] - during[side]) > 0, JSON.stringify(sample));
        assert.ok(Math.abs(during.left - during.archive) < 1 && Math.abs(during.right - during.chat) < 1);
        // A layout-owned inset can trail the composited edge on a busy frame.
        // On close, only the moving canvas layers should paint the shadow.
        const [inset] = before.shadows;
        assert.notEqual(inset, 'none');
        assert.deepEqual(sample.settledShadows, [inset, 'none', 'none']);
        if (after.left < before.left) assert.deepEqual(during.shadows, ['none', inset, 'none']);
        if (after.right > before.right) assert.deepEqual(during.shadows, ['none', inset, inset]);
        assert.equal(during.content, after.content);
        assert.deepEqual(during.rowLayout, before.rowLayout);
        assert.deepEqual(after.rowLayout, before.rowLayout);
        for (const frame of [before, during, after]) {
          // Layout uses subpixel units while a transform interpolates continuously.
          if (frame === during) {
            assert.ok(Math.abs(frame.engineLeft - frame.left) < 1 / 32, JSON.stringify(frame));
            assert.ok(Math.abs(frame.clipRight - frame.right) < 1 / 32, JSON.stringify(frame));
          } else {
            assert.equal(frame.engineLeft, frame.left, 'Keep the pointer origin aligned');
            assert.equal(frame.clipRight, frame.right, 'Keep the clip aligned');
          }
          assert.equal(frame.leaks, false, 'The covered area must not accept canvas input');
        }
        assert.equal(before.engineRight, before.right);
        assert.equal(after.engineRight, after.right);
        const wide = Math.max(before.right - before.left, after.right - after.left);
        assert.ok(Math.abs(during.engineRight - during.engineLeft - wide) < 1,
          'Use the wider canvas throughout the slide ' + JSON.stringify(sample));
      };
      await checkSlide('.archive-toggle', '--archive-progress');
      await checkSlide('.archive-edge', '--archive-progress');
      await checkSlide('.lesson-chat-edge', '--lesson-chat-progress');
      await checkSlide('[aria-label="Assistent einklappen"]', '--lesson-chat-progress');
      const priorSize = page.viewportSize();
      // The first tool must stay beside the grip even as the two pagers
      // appear. Check layout after resize delivery, including the last paint.
      for (const width of [1360, 760]) {
        await page.setViewportSize({width, height: 850});
        const samples = await page.locator('.toolbar').evaluate(async bar => {
          const strip = bar.querySelector('.toolbar-items');
          const grip = bar.querySelector('.drag-handle');
          const frames = [];
          const sample = () => {
            const row = strip.getBoundingClientRect();
            const end = bar.querySelector('.toolbar-visibility-button').getBoundingClientRect();
            frames.push({
              gap: row.left - grip.getBoundingClientRect().right,
              inset: bar.getBoundingClientRect().right - end.right,
              pages: bar.querySelectorAll('.toolbar-overflow-button').length,
              width: row.width,
            });
          };
          const observer = new ResizeObserver(sample);
          observer.observe(bar);
          observer.observe(strip);
          const frame = () => new Promise(requestAnimationFrame);
          await frame();
          for (const selector of ['.lesson-chat-edge', '[data-ui="chat-close"]']) {
            document.querySelector(selector).click();
            await frame();
            await Promise.all(document.querySelector('.app-shell').getAnimations().map(a => a.finished));
            await frame();
            await frame();
            sample();
          }
          observer.disconnect();
          return frames;
        });
        assert.ok(samples.some(s => s.pages === 2));
        if (width === 1360) assert.ok(samples.some(s => !s.pages));
        for (const s of samples) {
          assert.equal(s.gap, 0, JSON.stringify(s));
          assert.equal(s.inset, 5, JSON.stringify(s));
          if (s.pages) assert.equal(s.width % 48, 0, JSON.stringify(s));
        }
      }
      // Both folded offsets depend on window width. They must follow a resize
      // immediately without starting an unrelated panel animation.
      await page.setViewportSize(priorSize);
      await page.locator('.archive-toggle').click();
      await settleMotion(page.locator('.app-shell'));
      for (const size of [{width: 930, height: 750}, priorSize]) {
        await page.setViewportSize(size);
        await page.evaluate(async () => {
          await new Promise(requestAnimationFrame);
          for (const selector of ['.canvas-viewport', '.canvas-engine', '.archive-panel', '.lesson-chat-panel']) {
            if (document.querySelector(selector).getAnimations().some(a =>
              ['translate', 'transform'].includes(a.transitionProperty))) throw Error('Resize animated ' + selector);
          }
        });
      }
      await page.locator('.archive-edge').click();
      await settleMotion(page.locator('.app-shell'));
      await edge.focus();
      await page.keyboard.press('Enter');
      await page.getByText('Verbinde ChatGPT unter Einstellungen → Unterrichtsassistent.', {exact: true}).waitFor();
      assert.equal(await page.locator('.lesson-chat-conversation-heading').count(), 0);
      assert.equal(await page.getByRole('button', {name: 'Assistent einklappen'}).evaluate(el => el === document.activeElement), true);
      if (evidence) await page.locator('.lesson-chat-panel').screenshot({path: join(evidence, 'Einstieg-' + engine.name() + '.png')});
      await page.keyboard.press('Escape');
      assert.equal(await edge.evaluate(el => el === document.activeElement), true);
      const material = page.locator('.toolbar button[aria-label="Material hinzufügen"]');
      const panel = page.locator('.lesson-material-panel');
      const grip = page.locator('.material-drag-handle');
      const settle = async () => {
        await grip.waitFor();
        await page.waitForFunction(() => !document.querySelector('.lesson-material-panel').getAnimations().some(a => a.playState === 'running'));
      };
      await material.click();
      await settle();
      // Reverse a close before the drawer unmounts. Its old exit must not close the new drawer.
      await material.evaluate(async button => {
        button.click();
        await Promise.resolve();
        const drawer = document.querySelector('.lesson-material-panel');
        if (!drawer?.inert) throw Error('Closing drawer still accepts input');
        button.click();
      });
      await settle();
      assert.equal(await panel.getAttribute('data-state'), 'open');
      assert.equal(await panel.evaluate(el => el.inert), false);
      assert.doesNotMatch(await panel.innerText(), /Word-Dateien/);
      await grip.click();
      assert.equal(await panel.getAttribute('data-position'), null);
      const start = await panel.boundingBox();
      const box = await grip.boundingBox();
      await page.mouse.move(box.x + 15, box.y + 20);
      await page.mouse.down();
      await page.mouse.move(box.x - 185, box.y + 20, {steps: 8});
      await page.mouse.up();
      await page.waitForFunction(x => Math.abs(document.querySelector('.lesson-material-panel').getBoundingClientRect().x - x) < 2, start.x - 200);
      assert.equal(await panel.getAttribute('data-position'), 'manual');
      await grip.press('ArrowLeft');
      const moved = await panel.boundingBox();
      assert.ok(Math.abs(moved.x - start.x + 210) < 2 && Math.abs(moved.y - start.y) < 2);
      if (evidence && engine === chromium) await page.screenshot({path: join(evidence, 'Material.png')});
      await page.reload();
      await material.click();
      await settle();
      const restored = await panel.boundingBox();
      assert.ok(Math.abs(restored.x - moved.x) < 2 && Math.abs(restored.y - moved.y) < 2);
      await edge.click();
      const handle = page.locator('.toolbar .drag-handle');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.toolbar), 'bottom');
      for (const [width, height] of [[1180, 720], [960, 680]]) {
        await page.setViewportSize({width, height});
        for (const [side, key] of [['bottom', 'Down'], ['left', 'Left'], ['top', 'Up'], ['right', 'Right']]) {
          await handle.press('Arrow' + key);
          await page.waitForFunction(side => document.documentElement.dataset.toolbar === side, side);
          await page.waitForFunction(() => {
            const rect = selector => document.querySelector(selector).getBoundingClientRect();
            const p = rect('.lesson-material-panel');
            const board = rect('.workspace');
            const separate = r => p.right <= r.left + 1 || p.left >= r.right - 1 || p.bottom <= r.top + 1 || p.top >= r.bottom - 1;
            const dock = rect('.toolbar');
            return p.width > 0 && p.height > 0 && p.left >= board.left && p.right <= board.right + 1
              && p.top >= board.top && p.bottom <= board.bottom + 1
              && separate(dock)
              && !document.getAnimations().some(animation => animation instanceof CSSTransition);
          });
          if (evidence && engine === chromium) await page.screenshot({path: join(evidence, 'Material-' + width + '-' + side + '.png')});
        }
      }
      await handle.press('ArrowDown');
      await page.getByRole('button', {name: 'Assistent einklappen'}).click();
      await page.setViewportSize({width: 1360, height: 850});
      await page.waitForFunction(({x, y}) => {
        const rect = document.querySelector('.lesson-material-panel').getBoundingClientRect();
        return Math.abs(rect.x - x) < 2 && Math.abs(rect.y - y) < 2;
      }, moved);
      await grip.dblclick();
      assert.equal(await panel.getAttribute('data-position'), null);
      await panel.getByLabel('Material schließen').click();
      await panel.waitFor({state:'detached'});
      // With just one visible slot the selected hand is on another page.
      // Grow the strip between press and release of the material command.
      await page.setViewportSize({width: 760, height: 850});
      await edge.click();
      await settleMotion(page.locator('.app-shell'));
      await material.scrollIntoViewIfNeeded();
      const target = await material.boundingBox();
      const x = target.x + target.width / 2, y = target.y + target.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.locator('[data-ui="chat-close"]').evaluate(button => button.click());
      await settleMotion(page.locator('.app-shell'));
      assert.ok(await material.evaluate((button, point) =>
        button.contains(document.elementFromPoint(point.x, point.y)), {x, y}));
      await page.mouse.up();
      await settle();
      await panel.getByLabel('Material schließen').click();
      await page.setViewportSize({width: 1360, height: 850});
      await edge.click();
      assert.equal(await page.locator('.lesson-chat-connection button').count(), 0);
      await page.getByRole('button', {name: 'Einstellungen', exact: true}).click();
      const toggle = page.locator('.lesson-chat-account');
      await toggle.waitFor();
      assert.equal(await toggle.getAttribute('aria-checked'), 'false');
      const chooser = page.getByRole('dialog', {name: 'Mit ChatGPT verbinden'});
      const browserLogin = chooser.getByRole('button', {name: /Im Browser anmelden/});
      const deviceLogin = chooser.getByRole('button', {name: /Mit Gerätecode anmelden/});
      assert.equal(await page.getByText('Mit Gerätecode anmelden').isVisible(), false);
      await toggle.click();
      await chooser.waitFor();
      assert.equal(await chooser.getAttribute('aria-describedby'), 'chat-login-privacy');
      const privacy = chooser.locator('#chat-login-privacy');
      assert.ok(await privacy.isVisible());
      assert.match(await privacy.innerText(), /private.*ChatGPT.*Erinnerungen.*Unterrichtsinhalte.*OpenAI/s);
      assert.equal(await chooser.locator('svg').count(), 2);
      async function checkPrivacyLink(dialog, name, file) {
        const link = dialog.getByRole('link', {name, exact: true});
        const url = 'https://github.com/JUJIES/Tafelraum/blob/main/docs/' + file;
        assert.equal(await link.getAttribute('href'), url);
        assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
        assert.equal(await link.getAttribute('target'), '_blank');
        await page.evaluate(() => {
          window.__TAURI_INTERNALS__ = {invoke: async (command, args) => { window.externalLink = [command, args]; }};
        });
        try {
          await link.click();
          await page.waitForFunction(() => window.externalLink);
          assert.deepEqual(await page.evaluate(() => window.externalLink), ['open_external_web_url', {url}]);
          assert.ok(await dialog.isVisible());
          assert.deepEqual(calls, []);
        } finally {
          await page.evaluate(() => { delete window.__TAURI_INTERNALS__; delete window.externalLink; });
        }
      }
      await checkPrivacyLink(chooser, 'Mehr zum Datenschutz', 'CHATGPT.de.md');
      if (evidence) await chooser.screenshot({path: join(evidence, 'Anmeldung-' + engine.name() + '.png')});
      await chooser.getByRole('button', {name: 'Abbrechen'}).click();
      await chooser.waitFor({state: 'hidden'});
      assert.equal(await toggle.getAttribute('aria-checked'), 'false');
      await page.getByRole('combobox', {name: 'Sprache', exact: true}).selectOption('en');
      await toggle.press('Enter');
      const english = page.getByRole('dialog', {name: 'Connect to ChatGPT'});
      await english.waitFor();
      assert.match(await english.locator('#chat-login-privacy').innerText(), /private ChatGPT chats or memories.*lesson content.*OpenAI/s);
      await checkPrivacyLink(english, 'More about privacy', 'CHATGPT.md');
      if (evidence) await english.screenshot({path: join(evidence, 'Login-' + engine.name() + '.png')});
      await page.keyboard.press('Escape');
      await english.waitFor({state: 'hidden'});
      await page.getByRole('combobox', {name: 'Language', exact: true}).selectOption('de');
      assert.deepEqual(calls, []);
      await toggle.click();
      await browserLogin.click();
      await chooser.waitFor({state: 'hidden'});
      await page.locator('.lesson-chat-account[aria-checked="true"]').waitFor();
      assert.deepEqual(calls, ['enable', 'login']);
      assert.match(await toggle.innerText(), /lehrkraft@example.invalid/);
      assert.doesNotMatch(await page.locator('.lesson-chat-settings').innerText(), /Vorschau|Konto 1/);
      if (evidence) await page.locator('.lesson-chat-settings').screenshot({path: join(evidence, 'Verbindung-' + engine.name() + '.png')});
      await toggle.click();
      await page.locator('.lesson-chat-account[aria-checked="false"]').waitFor();
      assert.deepEqual(calls, ['enable', 'login', 'logout']);
      const settings = page.locator('.lesson-chat-settings');
      const disconnect = settings.getByRole('button', {name: 'ChatGPT trennen', exact: true});
      assert.equal(await settings.locator('select').count(), 0);
      assert.doesNotMatch(await settings.innerText(), /lehrkraft@example.invalid/);
      assert.equal(await disconnect.count(), 0);
      await toggle.click();
      await browserLogin.click();
      await chooser.waitFor({state: 'hidden'});
      await page.locator('.lesson-chat-account[aria-checked="true"]').waitFor();
      const beforeResume = page.url();
      phase = 'error';
      await disconnect.waitFor();
      assert.match(await toggle.innerText(), /Verbindung unterbrochen/);
      assert.doesNotMatch(await settings.innerText(), /lehrkraft@example.invalid/);
      assert.ok((await disconnect.boundingBox()).height >= 48);
      if (evidence) await settings.screenshot({path: join(evidence, 'Unterbrochen-' + engine.name() + '.png')});
      await toggle.press('Enter');
      await page.locator('.lesson-chat-account[aria-checked="true"]').waitFor();
      assert.equal(page.url(), beforeResume);
      assert.match(await toggle.innerText(), /lehrkraft@example.invalid/);
      phase = 'error';
      await disconnect.waitFor();
      await disconnect.click();
      await disconnect.waitFor({state: 'detached'});
      assert.equal(await toggle.getAttribute('aria-checked'), 'false');
      assert.deepEqual(calls, ['enable', 'login', 'logout', 'login', 'login', 'logout']);
      await toggle.click();
      await deviceLogin.click();
      await settings.getByText('TEST-1234').waitFor();
      assert.equal(await toggle.isDisabled(), true);
      assert.equal(page.url(), beforeResume);
      const verificationUrl = 'https://auth.openai.com/codex/device';
      assert.equal(await chooser.getByRole('link').getAttribute('href'), verificationUrl);
      const qr = chooser.getByRole('img', {name: 'QR-Code zur Geräteanmeldung bei OpenAI'});
      const {data, width, height} = PNG.sync.read(await qr.screenshot());
      assert.equal(jsQR(new Uint8ClampedArray(data), width, height)?.data, verificationUrl);
      assert.equal(await page.locator('.lesson-chat-panel').getByText('TEST-1234').count(), 0);
      assert.equal(await privacy.count(), 0);
      assert.equal(await chooser.getAttribute('aria-describedby'), null);
      if (evidence) await chooser.screenshot({path: join(evidence, 'Geraetecode-' + engine.name() + '.png')});
      await settings.getByRole('button', {name: 'Anmeldung abbrechen'}).click();
      await chooser.waitFor({state: 'hidden'});
      assert.equal(await settings.getByText('TEST-1234').count(), 0);
      assert.equal(await settings.locator('.lesson-chat-device img').count(), 0);
      assert.deepEqual(calls.slice(-2), ['login', 'login-cancel']);
      await toggle.click();
      await deviceLogin.click();
      await chooser.getByText('TEST-1234').waitFor();
      phase = 'connected';
      await chooser.waitFor({state: 'hidden'});
      assert.equal(await toggle.getAttribute('aria-checked'), 'true');
      await toggle.click();
      await page.locator('.lesson-chat-account[aria-checked="false"]').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('.lesson-chat-panel').waitFor();
      assert.equal(await page.locator('.archive-toggle').getAttribute('aria-expanded'), 'true');
      assert.equal(await page.locator('.lesson-chat-panel').getAttribute('data-open'), 'true');
      const dock = page.locator('.toolbar');
      const settleDock = async () => {
        await settleMotion(page.locator('.workspace'));
        await settleMotion(dock);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      };
      assert.equal(await page.locator('.topbar .live-clip-tool, .topbar .laser-tool-wrap').count(), 0);
      const pointer = dock.getByRole('button', {name:'Zeiger', exact:true});
      const clip = dock.getByRole('button', {name:'Clip aufnehmen', exact:true});
      for (const width of [1500, 960, 760]) {
        await page.setViewportSize({width, height: 850});
        for (const [side, key] of [['bottom', 'Down'], ['left', 'Left'], ['right', 'Right'], ['top', 'Up']]) {
          await handle.press('Arrow' + key);
          await page.waitForFunction(side => document.documentElement.dataset.toolbar === side, side);
          await settleDock();
          const result = await page.evaluate(side => {
            const rect = selector => document.querySelector(selector).getBoundingClientRect();
            const board = rect('.workspace'), bar = rect('.toolbar');
            const left = rect('.archive-panel').right, right = rect('.lesson-chat-panel').left;
            const top = rect('.topbar').bottom;
            const vertical = side === 'left' || side === 'right';
            const fits = vertical
              ? bar.top === top && bar.bottom === innerHeight && board.top === top && board.bottom === innerHeight
                && (side === 'left' ? bar.left === left && bar.right === board.left && board.right === right
                  : board.left === left && board.right === bar.left && bar.right === right)
              : bar.left === left && bar.right === right && board.left === left && board.right === right
                && (side === 'top' ? bar.top === top && bar.bottom === board.top && board.bottom === innerHeight
                  : board.top === top && board.bottom === bar.top && bar.bottom === innerHeight);
            const buttons = [...document.querySelectorAll('.toolbar-items button')];
            const invalid = buttons.filter(button => {
              const box = button.getBoundingClientRect();
              return button.title || !button.getAttribute('aria-label') || button.innerText.trim()
                || box.width < 48 || box.height < 48;
            });
            return {fits, invalid:invalid.map(b=>b.getAttribute("aria-label")), actions:
              [...document.querySelectorAll('.toolbar .canvas-history-actions button')].map(button => button.getAttribute('aria-label')),
              usable:rect('.toolbar-items').width >= 48 && rect('.toolbar-items').height >= 48};
          },side);
          assert.deepEqual(result, {fits:true, invalid:[], actions:[
            'Zeiger', 'Clip aufnehmen', 'Abdecken', 'Inhalt finden', 'Stundennotizen', 'Rückgängig', 'Wiederholen',
          ], usable:true}, width + ' ' + side + JSON.stringify(result));
          if (width === 1500) {
            const selection = dock.getByRole('button', {name:'Auswahl', exact:true});
            const hint = dock.getByRole('tooltip');
            await selection.hover();
            assert.equal(await hint.isVisible(), false);
            await hint.waitFor({timeout:2000});
            assert.equal(await hint.locator('span').innerText(), 'Auswahl');
            assert.equal(await hint.locator('kbd').innerText(), 'A');
            const box = await hint.boundingBox(), bar = await dock.boundingBox();
            assert.ok(({bottom:box.y + box.height < bar.y, top:box.y > bar.y + bar.height,
              left:box.x > bar.x + bar.width, right:box.x + box.width < bar.x})[side]);
            await page.keyboard.press('Escape');
            await hint.waitFor({state:'hidden'});
            await pointer.click();
            await pointer.click();
            const palette = page.locator('.laser-options');
            await palette.waitFor();
            const bounds = await palette.boundingBox();
            assert.ok(bounds.x >= bar.x + bar.width || bounds.x + bounds.width <= bar.x ||
              bounds.y >= bar.y + bar.height || bounds.y + bounds.height <= bar.y);
            await page.keyboard.press('Escape');
            await page.keyboard.press('Escape');
            await clip.click();
            assert.equal(await clip.getAttribute('aria-pressed'),'true');
            await clip.click();
            await page.mouse.move(20, 100);
          }
          if (evidence && engine === chromium) await page.screenshot({path: join(evidence, 'Tafel-' + width + '-' + side + '.png')});
        }
      }
      // In the smallest split, the hide button follows Redo inside the strip.
      // Every action must be reachable by paging, including the last one.
      const forward = dock.getByRole('button', {name:'Weitere Werkzeuge'});
      const strip = dock.locator('.toolbar-items');
      const unseen = new Set(await strip.locator('button').evaluateAll(nodes=>nodes.map(b=>b.getAttribute("aria-label"))));
      await page.emulateMedia({reducedMotion:'reduce'});
      for (let i=0; i<20; i++) {
        const visible = await strip.locator('button').evaluateAll(nodes => nodes.filter(el => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }).map(el => el.getAttribute("aria-label")));
        for (const title of visible) unseen.delete(title);
        if (!await forward.isEnabled()) break;
        const old = await strip.evaluate(el=>el.scrollLeft);
        await forward.click();
        await page.waitForFunction(old => document.querySelector('.toolbar-items').scrollLeft > old, old);
        await settleDock();
      }
      assert.deepEqual([...unseen], []);
      await page.emulateMedia({reducedMotion:'no-preference'});
      // Cross the paging boundary with the assistant open. Its responsive
      // width changes too. Observer delivery must not trigger a nested resize.
      for (const width of [1500, 760, 1680, 760, 1500]) {
        await page.setViewportSize({width, height:900});
        await settleDock();
        await page.waitForFunction(count =>
          document.querySelectorAll('.toolbar-overflow-button').length === count, width === 1680 ? 0 : 2);
        assert.equal(await strip.evaluate(el => el.clientWidth >= 48), true);
      }
      // Hold layout still while the compositor advances, as during a long
      // main-thread task. Measure the visible edges, not just the toolbar.
      await settleDock();
      for (const key of ['Down', 'Left', 'Right', 'Up']) {
        const sample = await handle.evaluate(async (grip, key) => {
          const board = document.querySelector('.workspace');
          const clip = board.querySelector('.canvas-viewport');
          const engine = clip.querySelector('.canvas-engine');
          const marker = document.querySelector('.toolbar .tool-indicator').getBoundingClientRect();
          const strip = document.querySelector('.toolbar-items').getBoundingClientRect();
          grip.dispatchEvent(new KeyboardEvent('keydown', {key: 'Arrow' + key, bubbles: true, cancelable: true}));
          await new Promise(requestAnimationFrame);
          const copy = document.querySelector('.dock-departure .departing-indicator');
          const painted = marker.width > 0 && marker.left >= strip.left && marker.right <= strip.right &&
            marker.top >= strip.top && marker.bottom <= strip.bottom;
          if (painted !== !!copy) throw Error('Lost or off-page departure marker ' + key);
          if (copy && (copy.offsetWidth !== Math.round(marker.width) || copy.offsetHeight !== Math.round(marker.height)))
            throw Error('Departure marker changed axis ' + key);
          const layout = board.getAnimations().filter(a => a.transitionProperty?.startsWith('--dock-'));
          const layers = [clip, engine].flatMap(node => node.getAnimations()).filter(a => a.transitionProperty === 'translate');
          if (!layout.length || !layers.length) throw Error('Missing dock motion ' + key);
          const seek = (animations, fraction) => {
            for (const a of animations) {
              a.pause();
              a.currentTime = a.effect.getTiming().duration * fraction;
            }
          };
          const measure = () => {
            const b = board.getBoundingClientRect(), c = clip.getBoundingClientRect(), e = engine.getBoundingClientRect();
            return {layout: [b.left, b.top, b.right, b.bottom], visible: [e.left, e.top, c.right, c.bottom],
              bitmap: [e.width, e.height]};
          };
          seek([...layout, ...layers], .1);
          const start = measure();
          seek(layers, .7);
          const busy = measure();
          seek(layout, .7);
          const caughtUp = measure();
          for (const a of [...layout, ...layers]) a.finish();
          return {start, busy, caughtUp};
        }, key);
        const {start, busy, caughtUp} = sample;
        assert.deepEqual(start.layout, busy.layout);
        assert.ok(busy.visible.some((value, i) => Math.abs(value - start.visible[i]) > 10), JSON.stringify(sample));
        for (const point of [start, caughtUp]) {
          assert.deepEqual(point.bitmap, busy.bitmap);
          assert.ok(point.visible.every((v, i) => Math.abs(v - point.layout[i]) < 0.1), JSON.stringify(sample));
        }
        await settleDock();
        assert.equal(await page.locator('.workspace[data-docking]').count(), 0);
      }
      // Fold while the new dock is still arriving. The entry must not
      // brighten the tools over the label after the workspace has folded.
      const interrupted = await handle.evaluate(async grip => {
        const bar = grip.closest('.toolbar');
        const recall = document.querySelector('.toolbar-recall');
        grip.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowDown', bubbles:true, cancelable:true}));
        await new Promise(requestAnimationFrame);
        const entry = bar.getAnimations().find(a => !(a instanceof CSSTransition));
        if (!entry) throw Error('Missing toolbar arrival');
        entry.currentTime = entry.effect.getTiming().duration / 4;
        const before = Number(getComputedStyle(bar).opacity);
        bar.querySelector('.toolbar-visibility-button').click();
        await new Promise(requestAnimationFrame);
        await Promise.all(recall.getAnimations().map(a => a.finished));
        return {before, tools: Number(getComputedStyle(bar).opacity), label: Number(getComputedStyle(recall).opacity)};
      });
      assert.ok(interrupted.before > 0 && interrupted.before < 1);
      assert.equal(interrupted.label, 1);
      assert.equal(interrupted.tools, 0, JSON.stringify(interrupted));
      await page.locator('.toolbar-recall').click();
      await settleDock();
      const checkFold = async side => {
        const sample = await page.evaluate(async edge => {
          const workspace = document.querySelector('.workspace');
          const engine = workspace.querySelector('.canvas-engine');
          const measure = () => {
            const board = workspace.getBoundingClientRect();
            const bitmap = engine.getBoundingClientRect();
            const vertical = edge === 'top' || edge === 'bottom';
            const size = vertical ? 'height' : 'width';
            const x = !vertical ? board.right + 1 : board.left + board.width / 2;
            const y = vertical ? board.bottom + 1 : board.top + board.height / 2;
            return {board: board[size], bitmap: bitmap[size], offset: [bitmap.left - board.left, bitmap.top - board.top],
              leaks: !!document.elementFromPoint(x, y)?.closest('.canvas-engine')};
          };
          const before = measure();
          document.querySelector('.toolbar-visibility-button').click();
          await new Promise(requestAnimationFrame);
          // The dock animates a number. CSS resolves the length once at the current page zoom.
          const property = `--dock-${edge}-px`;
          const animations = workspace.getAnimations();
          const slide = animations.find(animation => animation.transitionProperty === property);
          if (!slide) throw Error(`Missing ${property} transition. Active: ${animations.map(a => a.transitionProperty).join(', ') || 'none'}`);
          slide.pause();
          slide.currentTime = slide.effect.getTiming().duration / 2;
          const during = measure();
          slide.finish();
          return {before, during, after: measure(), clips: CSS.supports('width', 'mod(9px, 2px)')};
        }, side);
        const {before, during, after} = sample;
        for (const point of [before, during, after]) {
          assert.deepEqual(point.offset, [0, 0]);
          assert.equal(point.leaks, false, JSON.stringify(sample));
        }
        assert.equal(before.board, before.bitmap);
        assert.equal(after.board, after.bitmap);
        assert.ok(before.board < during.board && during.board < after.board, JSON.stringify(sample));
        if (sample.clips) assert.ok(Math.abs(during.bitmap - after.bitmap) < 1, JSON.stringify(sample));
        await settleDock();
      };
      await handle.press('ArrowUp');
      await settleDock();
      await checkFold('top');
      await page.locator('.toolbar-recall').click();
      await settleDock();
      await handle.press('ArrowDown');
      await settleDock();
      await checkFold('bottom');
      assert.equal((await page.locator('.workspace').boundingBox()).height, 900 - 68 - 48);
      assert.equal(await page.locator('.toolbar-recall').innerText(), 'Werkzeugleiste');
      await page.locator('.toolbar-recall').click();
      await settleDock();
      await handle.click();
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Enter');
      await settleDock();
      assert.equal(await page.locator('html').getAttribute('data-toolbar'), 'right');
      await page.getByRole('button', {name:'Assistent einklappen'}).click();
      await settleMotion(page.locator('.app-shell'));
      await checkFold('right');
      const recall = page.locator('.toolbar-recall');
      await settleMotion(recall);
      const upper = await edge.boundingBox(), lower = await recall.boundingBox();
      assert.equal(upper.x, lower.x);
      assert.equal(upper.y + upper.height, lower.y);
      await recall.click();
      await settleDock();
      await edge.click();
      await settleMotion(page.locator('.app-shell'));
      await handle.press('ArrowDown');
      await settleDock();
      const bounds = await page.locator('.workspace').boundingBox();
      const boxHandle = await handle.boundingBox();
      await page.mouse.move(boxHandle.x + 24, boxHandle.y + 24);
      await page.mouse.down();
      await page.mouse.move(bounds.x + 2, bounds.y + 180, {steps:6});
      await page.waitForFunction(() => document.documentElement.dataset.toolbar === 'left');
      assert.equal(await page.evaluate(() => localStorage.getItem('surface-lab-toolbar')), 'bottom');
      await page.mouse.move(bounds.x + bounds.width/2, bounds.y + bounds.height/2);
      const dockPreview = page.locator('.dock-preview');
      assert.equal(await dockPreview.getAttribute('data-side'), 'left');
      await settleMotion(dockPreview);
      assert.equal(await dockPreview.evaluate(el => getComputedStyle(el).opacity), '0',
        'The target glow should disappear before the grip is released');
      await page.mouse.up();
      await page.waitForFunction(()=>document.documentElement.dataset.toolbar === 'left');
      await settleDock();
      await page.locator('.archive-toggle').click();
      await settleMotion(page.locator('.app-shell'));
      await checkFold('left');
      const archiveEdge = page.locator('.archive-edge');
      await settleMotion(archiveEdge);
      await settleMotion(recall);
      const archiveHalf = await archiveEdge.boundingBox(), toolsHalf = await recall.boundingBox();
      assert.equal(archiveHalf.x, toolsHalf.x);
      assert.equal(archiveHalf.y + archiveHalf.height, toolsHalf.y);
      await archiveEdge.click();
      await settleMotion(page.locator('.app-shell'));
      await recall.click();
      await settleDock();
      await page.setViewportSize({width:960, height:620});
      await handle.press('ArrowRight');
      await settleDock();
      await dock.getByRole('button', {name:'Form', exact:true}).click();
      const colors = dock.locator('.shape-color-options');
      await colors.waitFor();
      const colorBox = await colors.boundingBox();
      const bar = await dock.boundingBox();
      assert.ok(colorBox.x + colorBox.width <= bar.x, 'Short vertical palette must clear the tool strip');
      await dock.getByRole('button', {name:'Hand', exact:true}).click();
      await handle.press('ArrowLeft');
      await page.waitForFunction(()=>document.documentElement.dataset.toolbar === 'left');
      // Check the persisted dock on the same reload that opens the Room fixture.
      // Keep a visible board on the independent Room channel while preparing material.
      phase = 'connected';
      messages.push({turnId: 'materials', status: 'completed', question: 'Plane eine Beobachtung zur Kondensation.',
        answer: '## Tau am Glas\n\nStelle ein Glas mit Eiswasser neben ein Glas mit warmem Wasser. Lass die Klasse vorhersagen, an welchem Glas sich Tropfen bilden.',
        artifacts: [{id: 'task', kind: 'interactive', title: 'Beobachtungsauftrag', status: 'ready'},
          {id: 'film', kind: 'video', title: 'Versuchsfilm', status: 'ready'}]});
      await page.setViewportSize({width: 1920, height: 1080});
      await page.reload();
      await page.waitForFunction(()=>document.documentElement.dataset.toolbar === 'left');
      assert.deepEqual(issues, []);
      console.log(engine.name(), 'connection, account and four integrated docks, paging, visibility and persisted drag passed');
      const button = name => page.getByRole('button', {name, exact: true});
      await page.locator('.toolbar button[aria-label="Material hinzufügen"]:enabled').waitFor();
      await button('Stift').click();
      const saved = page.waitForResponse(r => r.url().endsWith('/lesson-start/board') && r.request().method() === 'PUT' && r.ok());
      await page.mouse.move(600, 400);
      await page.mouse.down();
      await page.mouse.move(800, 540, {steps: 12});
      await page.mouse.up();
      await saved;
      const popup = page.waitForEvent('popup');
      await button('Raumansicht starten').click();
      const room = await popup;
      await room.getByText('Gleich geht’s weiter', {exact: true}).waitFor();
      await page.getByRole('button', {name: /^Room Canvas,/}).click();
      await button('Tafelfläche live zeigen').click();
      const board = room.locator('.live-view-canvas.is-ready');
      await board.waitFor();
      const painting = board.locator('canvas.static').first();
      await room.waitForFunction(() => {
        const node = document.querySelector('.live-view-canvas.is-ready canvas.static');
        if (!node?.width || !node.height) return false;
        const pixels = node.getContext('2d').getImageData(0, 0, node.width, node.height).data;
        const colors = new Uint32Array(pixels.buffer);
        return colors.some(pixel => pixel !== colors[0]);
      });
      const painted = await painting.evaluate(node => node.toDataURL());
      await page.keyboard.press('Escape');
      await edge.click();
      const currentHighlight = await iconHover(page.locator('.settings-trigger'));
      assert.equal(await iconHover(button('Arbeitsbereich öffnen')), currentHighlight);
      await button('Arbeitsbereich öffnen').click();
      const management = button('Gespräch verwalten');
      const menu = page.locator('.lesson-chat-menu');
      await management.click();
      assert.equal(await menu.evaluate(node => getComputedStyle(node).animationName), 'menu-reveal');
      assert.ok(await menu.evaluate(node => node.contains(document.activeElement)));
      if (evidence) await page.screenshot({path: join(evidence, engine.name() + '-Menü.png')});
      await page.keyboard.press('Escape');
      assert.ok(await management.evaluate(node => document.activeElement === node));
      await page.emulateMedia({reducedMotion:'reduce'});
      await management.click();
      assert.equal(await menu.evaluate(node => getComputedStyle(node).animationName), 'none');
      await page.keyboard.press('Escape');
      await page.emulateMedia({reducedMotion:'no-preference'});
      const answer = page.locator('.lesson-chat-answer').first();
      const font = () => answer.evaluate(node => getComputedStyle(node).fontSize);
      assert.equal(await font(), '18px');
      await button('„Beobachtungsauftrag“ neben dem Chat öffnen').click();
      const reveal = selector => page.locator(selector).evaluate(node => getComputedStyle(node).animationName);
      const overview = '.lesson-chat-overview';
      const preview = '.chat-side-stage';
      assert.equal(await reveal(overview), 'chat-reveal');
      assert.equal(await reveal(preview), 'chat-reveal');
      await page.emulateMedia({reducedMotion:'reduce'});
      assert.equal(await reveal(overview), 'none');
      assert.equal(await reveal(preview), 'none');
      await page.emulateMedia({reducedMotion:'no-preference'});
      const frame = page.frameLocator('.chat-side iframe');
      await frame.getByRole('button', {name: 'Auflösen'}).click();
      const input = page.locator('.lesson-chat-composer textarea');
      const team = button('Teamarbeit für diesen Auftrag');
      await team.click();
      await page.mouse.move(0,0);
      if (evidence) {
        const {x,y,width,height} = await page.locator('.lesson-chat-composer').boundingBox();
        await page.screenshot({path:join(evidence,'Teamarbeit-' + engine.name() + '.png'), animations:'disabled',
          clip:{x:x-12,y:y-12,width:width+24,height:height+24}});
      }
      await team.click();
      await input.fill('Gib mir eine Transferfrage.');
      await input.press('Meta+=');
      assert.equal(await font(), '19px');
      await input.press('Enter');
      await page.getByText('Warum bleibt ein warmes Glas trocken?').waitFor();
      await page.getByText('Überarbeitete Fassung', {exact:true}).waitFor();
      // A revision arriving must not reset the already solved exercise.
      await frame.getByRole('button', {name: 'Außen am Glas'}).waitFor();
      if (evidence) await page.screenshot({path: join(evidence, engine.name() + '-Arbeitsbereich.png')});
      await button('Gesprächsliste').click();
      await button('Chat-Schriftgröße').click();
      const zoom = page.locator('.chat-zoom-controls');
      const smaller = zoom.getByRole('button', {name:'Schrift verkleinern'});
      const larger = zoom.getByRole('button', {name:'Schrift vergrößern'});
      const focused = control => control.evaluate(node => node === document.activeElement);
      await smaller.focus();
      for (let i = 0; i < 6; i++) await page.keyboard.press('Enter');
      assert.ok(await focused(smaller));
      assert.ok(await smaller.isDisabled());
      assert.equal(await font(), '14px');
      await page.keyboard.press('Escape');
      assert.equal(await zoom.count(), 0, 'Escape must close zoom even after reaching its minimum');
      assert.ok(await focused(button('Chat-Schriftgröße')));
      await page.keyboard.press('Enter');
      await larger.focus();
      for (let i = 0; i < 13; i++) await page.keyboard.press('Meta+=');
      assert.ok(await focused(larger));
      assert.ok(await larger.isDisabled());
      assert.equal(await font(), '26px');
      await page.keyboard.press('Escape');
      assert.equal(await zoom.count(), 0, 'Escape must close zoom even after reaching its maximum');
      assert.ok(await focused(button('Chat-Schriftgröße')));
      await page.keyboard.press('Enter');
      await page.locator('.chat-zoom-controls').getByRole('button', {name: 'Zurücksetzen'}).click();
      assert.equal(await font(), '18px');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.chat-zoom-controls').count(), 0);
      assert.ok(await page.locator('.chat-side iframe').isVisible());
      if (evidence) await page.screenshot({path: join(evidence, engine.name() + '-Vorschau.png')});
      await button('„Transferfrage“ neben dem Chat öffnen').click();
      await frame.getByRole('button', {name: 'Auflösen'}).waitFor();
      await button('„Versuchsfilm“ neben dem Chat öffnen').click();
      await page.locator('.chat-side video').evaluate(async video => {
        video.muted = true;
        await video.play();
      });
      await page.waitForFunction(() => document.querySelector('.chat-side video')?.currentTime > 0);
      assert.ok(await board.isVisible());
      assert.equal(await room.locator('.lesson-chat-panel, .chat-side').count(), 0);
      assert.equal(calls.includes('artifact-adopt'), false);
      // A regular acknowledgement is silent. Failure and recovery must still update the editor.
      failNextDraft = true;
      await input.fill('Eine zweite Idee');
      const retryDraft = button('Entwurf erneut speichern');
      await retryDraft.waitFor();
      const savedAgain = page.waitForRequest(request => request.url().endsWith('/conversation')
        && request.postDataJSON().draft?.text === 'Eine zweite Idee');
      await retryDraft.click();
      await savedAgain;
      await retryDraft.waitFor({state: 'detached'});
      assert.equal(await input.inputValue(), 'Eine zweite Idee');
      await input.press('Meta+=');
      await button('Zur Seitenleiste').click();
      assert.equal(await font(), '15px');
      assert.equal(await page.locator('.chat-side').count(), 0);
      assert.ok(await board.isVisible());
      assert.ok(await painting.evaluate((node, before) => node.toDataURL() === before, painted), 'Room retains the same painting');
      await button('Arbeitsbereich öffnen').click();
      assert.equal(await font(), '19px');
      assert.equal(await input.inputValue(), 'Eine zweite Idee');
      await input.press('Meta+0');
      assert.equal(await font(), '18px');
      await room.close();
      await button('Zur Seitenleiste').click();
      // Start a separate chat fixture for drag and drop after the Room proof.
      await page.setViewportSize({width:1860,height:950});
      phase = 'connected';
      withFiles = true;
      await page.reload();
      await page.locator('.toolbar [data-chat-archive]:enabled').waitFor();
      if (await edge.isVisible()) await edge.click();
      const draft = page.locator('.chat-draft-files summary[draggable=true]');
      await draft.waitFor();
      await page.waitForFunction(() => !document.getAnimations().some(a => a instanceof CSSTransition));
      const upload = page.waitForResponse(res => res.request().method() === 'PUT' && res.url().includes('/materials/file'));
      await draft.dragTo(material);
      stored = await (await upload).json();
      await page.getByText('Im Materialarchiv gespeichert',{exact:true}).waitFor();
      const locate = page.locator('.lesson-chat-references .chat-locate');
      // A slow first lookup must not reopen a preview the teacher already dismissed.
      const delayed = await holdChatRoute(page, 'reference', () => locate.press('Enter'));
      await locate.press('Enter');
      await panel.locator('.lesson-material-hover-preview').waitFor();
      await panel.getByLabel('Material schließen').click();
      await panel.waitFor({state:'detached'});
      await delayed.fulfill({json: {...delayed.request().postDataJSON(), archivePath: stored.archiveMaterialPath}});
      await (await delayed.request().response())?.finished();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await panel.count(), 0, 'An obsolete reference reopened the material panel');
      await material.click();
      await settle();
      const row = panel.locator('[data-material-path]').filter({hasText:file.name});
      await row.waitFor();
      assert.equal(await row.count(), 1);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await panel.locator('.lesson-material-hover-preview').count(), 0, 'manual reopen must not replay a chat reference');
      const disclosure = page.locator('.lesson-chat-steering-history summary');
      await disclosure.click();
      const sent = page.locator('.lesson-chat-steering-history li[draggable=true]');
      await sent.dragTo(panel.locator('.lesson-material-header'));
      await page.getByText('Bereits im Materialarchiv',{exact:true}).waitFor();
      await panel.getByLabel('Material schließen').click();
      await checkRepeatedDrop(page, sent, draft, stored.archiveMaterialPath);
      await page.setViewportSize({width: 1100, height: 800});
      await page.getByRole('button', {name:'Arbeitsbereich öffnen'}).click();
      await page.locator('.lesson-chat-panel[data-workspace]').waitFor();
      const startDrag = await draft.boundingBox();
      await page.mouse.move(startDrag.x + 10, startDrag.y + 12);
      await page.mouse.down();
      await page.mouse.move(startDrag.x + 45, startDrag.y - 30, {steps: 6});
      const targets = page.locator('.chat-drop-targets');
      await targets.waitFor();
      if (evidence) await page.screenshot({path:join(evidence,'Ablage-' + engine.name() + '.png')});
      assert.equal(await targets.locator('span').count(), 2);
      const archive = await targets.locator('[data-chat-archive]').boundingBox();
      await page.mouse.move(archive.x + 24, archive.y + 20, {steps: 6});
      await page.mouse.move(archive.x + 30, archive.y + 24, {steps: 3});
      await page.mouse.up();
      await page.getByText('Bereits im Materialarchiv',{exact:true}).waitFor();
      await targets.waitFor({state:'detached'});
      assert.deepEqual(issues, []);
      console.log(engine.name(), 'connection, docks, Room isolation, zoom, drafts and material previews passed');
    } finally {
      server.close();
      server.closeAllConnections();
      await browser?.close();
    }
  }
} finally {
  await rm(root, {recursive: true, force: true});
}
