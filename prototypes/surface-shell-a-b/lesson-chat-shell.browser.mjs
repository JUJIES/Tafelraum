// Run after the web build. The archive, teacher access and ChatGPT replies are synthetic.
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, webkit} from 'playwright';
import {createDesktopServer} from './desktop-server.mjs';

const root = await mkdtemp(join(tmpdir(), 'teacher-chat-shell-'));
const server = await createDesktopServer({archiveRoot: join(root, 'archive'), webRoot: fileURLToPath(new URL('./dist', import.meta.url))});
const origin = 'http://127.0.0.1:' + server.address().port;
const evidence = process.env.TAFELRAUM_CHAT_SCREENSHOTS;
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({viewport: {width: 1360, height: 850}, colorScheme: 'dark', locale: 'de-DE'});
      page.setDefaultTimeout(7500);
      const issues = [];
      page.on('pageerror', error => { issues.push(error.message); console.error(error.stack); });
      let phase = 'disabled';
      const calls = [];
      const messages = [];
      let draftVersion = 0;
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
        if (action === 'state') {
          const connected = phase === 'connected';
          return route.fulfill({json: {lessonId: url.searchParams.get('lesson') ?? '', status: {phase,
            ...(phase === 'error' && {canDisconnect: true, detail: 'Verbindung unterbrochen. Versuche es erneut oder trenne ChatGPT.'}),
            ...(connected && {email: 'lehrkraft@example.invalid', model: 'GPT-6.2 Sol'})},
            busy: false, chatVersion: calls.length, messages, context: [], connectionId: connected ? 'connection' : undefined,
            ...(phase !== 'disabled' && {conversationId: 'synthetic', conversations: [{id: 'synthetic', status: 'active', title: 'Taupunkt am Glas', revision: 1}], draftVersion}),
            ...(connected && {collection: false, workMode: 'prepare'})}});
        }
        calls.push(action);
        if (action === 'conversation') {
          assert.equal(request.postDataJSON().op, 'draft');
          return route.fulfill({json: {conversationId: 'synthetic', draftVersion: ++draftVersion}});
        }
        if (action === 'turn') {
          const {text, clientTurnId} = request.postDataJSON();
          messages.push({turnId: clientTurnId, question: text, status: 'completed', answer: 'Warum bleibt ein warmes Glas trocken?'});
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
          assert.deepEqual(request.postDataJSON(), {});
          const resume = phase === 'error';
          phase = 'connected';
          return route.fulfill({json: resume ? {} : {authorizationUrl: origin + '/#synthetic'}});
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
      await edge.focus();
      await page.keyboard.press('Enter');
      await page.getByText('Verbinde ChatGPT unter Einstellungen → Verbindungen.', {exact: true}).waitFor();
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
            const actions = rect('.canvas-history-actions');
            const dock = rect('.toolbar');
            const clearActions = actions.bottom <= dock.top || actions.top >= dock.bottom
              || actions.left >= dock.right || actions.right <= dock.left;
            return clearActions && p.width > 0 && p.height > 0 && p.left >= board.left && p.right <= board.right + 1
              && p.top >= board.top && p.bottom <= board.bottom + 1
              && separate(dock) && separate(actions)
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
      await page.setViewportSize({width: 1360, height: 850});
      await edge.click();
      assert.equal(await page.locator('.lesson-chat-connection button').count(), 0);
      await page.getByRole('button', {name: 'Einstellungen', exact: true}).click();
      const toggle = page.locator('.lesson-chat-account');
      await toggle.waitFor();
      assert.equal(await toggle.getAttribute('aria-checked'), 'false');
      assert.deepEqual(calls, []);
      await toggle.click();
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
      await page.keyboard.press('Escape');
      await page.locator('.lesson-chat-panel').waitFor();
      for (const width of [1360, 960]) {
        await page.setViewportSize({width, height: 850});
        for (const [side, key] of [['bottom', 'Down'], ['left', 'Left'], ['right', 'Right'], ['top', 'Up']]) {
          await handle.press('Arrow' + key);
          await page.waitForFunction(side => document.documentElement.dataset.toolbar === side, side);
          await page.waitForFunction(() => !document.getAnimations().some(animation => animation instanceof CSSTransition));
          await page.waitForFunction(() => {
            const rect = selector => document.querySelector(selector).getBoundingClientRect();
            const row = rect('.canvas-history-actions');
            const board = rect('.workspace');
            const dock = rect('.toolbar');
            const inside = row.left >= board.left && row.right <= board.right && row.height <= 55;
            const separate = row.bottom <= dock.top || row.top >= dock.bottom || row.left >= dock.right || row.right <= dock.left;
            const center = Math.abs(row.left + row.right - board.left - board.right) <= 2;
            return inside && separate && (center || ['left', 'right'].includes(document.documentElement.dataset.toolbar));
          });
          const buttons = await page.locator('.canvas-history-actions > button').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
          assert.equal(buttons.length, 4);
          assert.equal(new Set(buttons).size, 1);
          if (evidence && engine === chromium) await page.screenshot({path: join(evidence, 'Tafel-' + width + '-' + side + '.png')});
        }
      }
      // Keep a visible board on the independent Room channel while preparing material.
      phase = 'connected';
      messages.push({turnId: 'materials', status: 'completed', question: 'Plane eine Beobachtung zur Kondensation.',
        answer: '## Tau am Glas\n\nStelle ein Glas mit Eiswasser neben ein Glas mit warmem Wasser. Lass die Klasse vorhersagen, an welchem Glas sich Tropfen bilden.',
        artifacts: [{id: 'task', kind: 'interactive', title: 'Beobachtungsauftrag', status: 'ready'},
          {id: 'film', kind: 'video', title: 'Versuchsfilm', status: 'ready'}]});
      await page.setViewportSize({width: 1920, height: 1080});
      await page.evaluate(() => localStorage.setItem('surface-lab-theme-variants-v1', JSON.stringify({dark: 'clear'})));
      await page.reload();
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
      await button('Arbeitsbereich öffnen').click();
      const answer = page.locator('.lesson-chat-answer').first();
      const font = () => answer.evaluate(node => getComputedStyle(node).fontSize);
      assert.equal(await font(), '18px');
      await button('„Beobachtungsauftrag“ neben dem Chat öffnen').click();
      const frame = page.frameLocator('.chat-side iframe');
      await frame.getByRole('button', {name: 'Auflösen'}).click();
      const input = page.locator('.lesson-chat-composer textarea');
      await input.fill('Gib mir eine Transferfrage.');
      await input.press('Meta+=');
      assert.equal(await font(), '19px');
      await input.press('Enter');
      await page.getByText('Warum bleibt ein warmes Glas trocken?').waitFor();
      await frame.getByRole('button', {name: 'Außen am Glas'}).waitFor();
      if (evidence) await page.screenshot({path: join(evidence, engine.name() + '-Arbeitsbereich.png')});
      await button('Gesprächsliste').click();
      await button('Chat-Schriftgröße').click();
      await page.locator('.chat-zoom-controls').getByRole('button', {name: 'Zurücksetzen'}).click();
      assert.equal(await font(), '18px');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.chat-zoom-controls').count(), 0);
      assert.ok(await page.locator('.chat-side iframe').isVisible());
      if (evidence) await page.screenshot({path: join(evidence, engine.name() + '-Vorschau.png')});
      await button('„Versuchsfilm“ neben dem Chat öffnen').click();
      await page.locator('.chat-side video').evaluate(async video => {
        video.muted = true;
        await video.play();
      });
      await page.waitForFunction(() => document.querySelector('.chat-side video')?.currentTime > 0);
      assert.ok(await board.isVisible());
      assert.equal(await room.locator('.lesson-chat-panel, .chat-side').count(), 0);
      assert.equal(calls.includes('artifact-adopt'), false);
      await input.fill('Eine zweite Idee');
      await input.press('Meta+=');
      await button('Zur Seitenleiste').click();
      assert.equal(await font(), '14px');
      assert.equal(await page.locator('.chat-side').count(), 0);
      assert.ok(await board.isVisible());
      assert.ok(await painting.evaluate((node, before) => node.toDataURL() === before, painted), 'Room retains the same painting');
      await button('Arbeitsbereich öffnen').click();
      assert.equal(await font(), '19px');
      assert.equal(await input.inputValue(), 'Eine zweite Idee');
      await input.press('Meta+0');
      assert.equal(await font(), '18px');
      await room.close();
      assert.deepEqual(issues, []);
      console.log(engine.name(), 'connection, docks, Room isolation, zoom, drafts and material previews passed');
    } finally { await browser.close(); }
  }
} finally {
  server.close();
  server.closeAllConnections();
  await rm(root, {recursive: true, force: true});
}
