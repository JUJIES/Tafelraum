// Run after the web build. The archive, teacher access and ChatGPT replies are synthetic.
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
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
      await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/') {
          const response = await route.fetch();
          return route.fulfill({response, body: (await response.text()).replace('</head>', '<meta name="tafelraum-lesson-chat" content="personal"></head>')});
        }
        if (!url.pathname.startsWith('/_agent-experiment/')) return route.continue();
        const action = url.pathname.split('/').pop();
        if (action === 'access') return route.fulfill({json: {access: 'synthetic'}});
        assert.equal(request.headers()['x-tafelraum-lesson-chat'], 'synthetic');
        if (action === 'state') {
          const connected = phase === 'connected';
          const account = {id: 'teacher', email: 'lehrkraft@example.invalid', number: 1};
          return route.fulfill({json: {lessonId: url.searchParams.get('lesson') ?? '', status: {phase,
            ...(phase === 'error' && {canDisconnect: true, detail: 'Verbindung unterbrochen. Versuche es erneut oder trenne ChatGPT.'}),
            ...(connected && {accounts: [account], activeAccountId: account.id, model: 'GPT-6.2 Sol'})},
            busy: false, chatVersion: calls.length, messages: [], context: [], connectionId: connected ? 'connection' : undefined,
            ...(phase !== 'disabled' && {conversationId: 'synthetic', conversations: [{id: 'synthetic', status: 'active', title: 'Taupunkt am Glas', revision: 1}], draftVersion: 0}),
            ...(connected && {collection: false, workMode: 'prepare'})}});
        }
        calls.push(action);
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
      assert.deepEqual(issues, []);
      console.log(engine.name(), 'connection, account and four docks at 1360 and 960 passed');
    } finally { await browser.close(); }
  }
} finally {
  server.close();
  server.closeAllConnections();
  await rm(root, {recursive: true, force: true});
}
