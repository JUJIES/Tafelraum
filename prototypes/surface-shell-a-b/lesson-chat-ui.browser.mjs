import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, webkit} from 'playwright';
import {createServer} from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const cacheDir = await mkdtemp(join(tmpdir(), 'tafelraum-lesson-chat-ui-'));
const entry = join(root, 'lesson-chat-ui-fixture.jsx');
const server = await createServer({
  root, cacheDir, configFile: false, logLevel: 'error',
  oxc: {jsx: {runtime: 'automatic'}},
  server: {host: '127.0.0.1', port: 0, watch: null},
  optimizeDeps: {noDiscovery: true, include: ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom/client', 'lucide-react', 'marked', '@tauri-apps/api/core']},
  plugins: [{
    name: 'lesson-chat-ui-fixture',
    resolveId(id) { if (id === '/lesson-chat-ui-fixture.jsx') return entry; },
    load(id) {
      if (id !== entry) return;
      return `
        import {createRoot} from 'react-dom/client';
        import {useState} from 'react';
        import {LessonChatPanel} from './src/LessonChatPanel';
        import {useLessonChat} from './src/lesson-chat-client';
        import {setUiLocale} from './src/i18n/locale';
        import './src/styles.css';
        const params = new URLSearchParams(location.search);
        setUiLocale(params.get('lang'));
        const noop = () => {};
        function Fixture() {
          const chat = useLessonChat('lesson', 'lesson');
          const [open, setOpen] = useState(true);
          const [workspace, setWorkspace] = useState(params.has('workspace'));
          return <div style={{'--lesson-chat-width': '280px'}}><LessonChatPanel chat={chat} lessonId="lesson" canvasRevision={() => '6eaa6836-c5ab-4451-a460-f39f729fb424:2'} open={open} width={280}
            lessonName={noop} workspace={workspace} onResize={noop} onOpenChange={setOpen}
            onWorkspaceChange={setWorkspace} onSettings={noop} onFollow={noop}/></div>;
        }
        createRoot(document.querySelector('#root')).render(<Fixture/>);
      `;
    },
    configureServer(vite) {
      vite.middlewares.use((request, response, next) => {
        if (new URL(request.url, 'http://127.0.0.1').pathname !== '/') return next();
        response.setHeader('content-type', 'text/html');
        response.end('<!doctype html><meta charset="utf-8"><meta name="tafelraum-lesson-chat" content="synthetic"><div id="root"></div><script type="module" src="/lesson-chat-ui-fixture.jsx"></script>');
      });
    },
  }],
});

async function connectedFixture(page, origin) {
  let selected = 'current';
  let chatVersion = 0;
  let connectionId = 'alpha';
  let busy = false;
  const records = new Map([
    ['current', {id: 'current', title: 'Kondensation am Glas', revision: 1, status: 'active', draftVersion: 0, messages: [
      {turnId: 'earlier', status: 'completed', question: 'Woher kommen die Tropfen?', answer: '**Wasserdampf** kondensiert am kalten Glas.', progress: ['Versuch abgeglichen.']},
    ]}],
    ['older', {id: 'older', title: 'Früherer Chat', revision: 1, status: 'archived', draftVersion: 0, messages: [
      {question: 'Was ist der Taupunkt?', answer: 'Hier kann Kondensation beginnen.'},
    ]}],
  ]);
  const mutations = [];
  const turns = [];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/_agent-experiment/')) return route.continue();
    if (url.pathname.endsWith('/state')) {
      const current = records.get(url.searchParams.get('conversationId') ?? selected);
      if (!current) return route.fulfill({status: 404, json: {error: 'Missing synthetic conversation'}});
      return route.fulfill({json: {
        lessonId: 'lesson', status: {phase: 'connected', activeAccountId: connectionId,
          accounts: [{id: connectionId, number: 1, email: connectionId + '@example.invalid'}]},
        busy, connectionId, chatVersion, conversationId: current.id,
        revision: current.revision, draftVersion: current.draftVersion, draft: current.draft, messages: current.messages,
        conversations: [...records.values()].map(({id, title, revision, status}) => ({id, title, revision, status})),
        ...(busy ? {running: {conversationId: selected, id: 'ongoing', question: 'Weiterarbeiten?', answer: '', progress: 'Auftrag läuft …'}} : {}),
      }});
    }
    const change = route.request().postDataJSON();
    if (url.pathname.endsWith('/turn')) {
      turns.push(change);
      return route.fulfill({json: {conversationId: selected, turnId: change.clientTurnId}});
    }
    assert.equal(url.pathname, '/_agent-experiment/conversation');
    const record = records.get(change.conversationId);
    if (change.op !== 'draft') mutations.push(change);
    if (change.op === 'select') selected = record.id;
    if (change.op === 'draft') {
      assert.equal(change.draftVersion, record.draftVersion);
      record.draft = change.draft;
      record.draftVersion++;
    } else if (change.op !== 'select') {
      assert.equal(change.revision, record.revision);
      record.revision++;
      if (change.op === 'rename') record.title = change.title;
      if (change.op === 'archive') record.status = 'archived';
      if (change.op === 'restore') record.status = record.beforeTrash ?? 'active';
      if (change.op === 'trash') { record.beforeTrash = record.status; record.status = 'trash'; }
      if (change.op === 'purge') {
        assert.equal(change.confirmed, true);
        records.delete(record.id);
        selected = 'current';
      }
    }
    chatVersion++;
    return route.fulfill({json: {
      conversationId: change.op === 'purge' ? selected : record.id, revision: record.revision, draftVersion: record.draftVersion,
    }});
  });
  return {
    mutations, turns,
    connectOtherAccount() { connectionId = 'beta'; chatVersion++; },
    startTurn() { busy = true; chatVersion++; },
  };
}

try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  for (const [engine, lang, workspace] of [[chromium, 'de', true], [webkit, 'en', false]]) {
    const browser = await engine.launch();
    try {
      const de = lang === 'de';
      const page = await browser.newPage({viewport: {width: workspace ? 1190 : 800, height: 760}});
      page.setDefaultTimeout(7500);
      const issues = [];
      page.on('pageerror', error => issues.push(error.message));
      await page.addInitScript(() => {
        window.copied = '';
        Object.defineProperty(navigator, 'clipboard', {value: {writeText: async text => {
          if (window.failCopy) throw Error('Synthetic clipboard error');
          window.copied = text;
        }}});
      });
      const fixture = await connectedFixture(page, origin);
      await page.goto(origin + '/?lang=' + lang + (workspace ? '&workspace' : ''));
      const button = (german, english) => page.getByRole('button', {name: de ? german : english, exact: true});
      const menu = button('Gespräch verwalten', 'Manage conversation');
      const rename = button('Umbenennen', 'Rename');
      const trash = button('In den Papierkorb', 'Move to bin');
      const restore = button('Wiederherstellen', 'Restore');
      const copy = button('Antwort kopieren', 'Copy reply');
      await copy.click();
      assert.equal(await page.evaluate(() => window.copied), '**Wasserdampf** kondensiert am kalten Glas.');
      await page.getByText(de ? 'Kopiert' : 'Copied', {exact: true}).waitFor();
      await page.evaluate(() => { window.failCopy = true; });
      await copy.click();
      await page.getByText(de ? 'Die Antwort konnte nicht kopiert werden.' : 'Could not copy the reply.').waitFor();
      assert.deepEqual(await page.getByRole('checkbox').evaluateAll(items => items.map(item => item.closest('label').className)), ['lesson-chat-canvas-grant']);

      await menu.focus();
      await page.keyboard.press('Enter');
      await rename.waitFor();
      const bounds = await trash.boundingBox();
      assert(bounds.height >= 48 && bounds.width >= 48);
      assert(bounds.x + bounds.width <= page.viewportSize().width);
      assert.equal(await rename.evaluate(el => document.activeElement === el), true);
      await page.keyboard.press('End');
      assert.equal(await trash.evaluate(el => document.activeElement === el), true);
      await page.keyboard.press('Escape');
      assert.equal(await menu.evaluate(el => document.activeElement === el), true);
      assert.equal(await trash.isVisible(), false);
      if (process.env.TAFELRAUM_CHAT_SCREENSHOTS && workspace) {
        const screenshots = process.env.TAFELRAUM_CHAT_SCREENSHOTS;
        await page.evaluate(() => { window.failCopy = false; });
        await copy.click();
        await page.waitForFunction(() => !document.querySelector('.lesson-chat-copy [role=status]').textContent);
        await page.screenshot({path: join(screenshots, 'Gespräch-im-Browser.png')});
        await menu.click();
        await page.screenshot({path: join(screenshots, 'Menü-im-Browser.png')});
        await menu.click();
      }

      await menu.click();
      await rename.click();
      const title = page.getByRole('textbox', {name: de ? 'Gesprächstitel' : 'Conversation title'});
      assert.equal(await title.evaluate(el => document.activeElement === el), true);
      await title.fill('Taupunkt am Glas');
      await button('Speichern', 'Save').click();
      await page.getByRole('heading', {name: 'Taupunkt am Glas', exact: true}).waitFor();
      assert.equal(await menu.evaluate(el => document.activeElement === el), true);

      async function select(title) {
        if (!workspace) await button('Gespräche öffnen', 'Open conversations').click();
        await page.locator('.lesson-chat-overview').getByRole('button', {name: title, exact: false}).click();
        await page.getByRole('heading', {name: title, exact: true}).waitFor();
      }
      const message = page.getByRole('textbox', {name: de ? 'Nachricht' : 'Message'});
      await message.fill('Nicht gesendeter Entwurf.');
      await select('Früherer Chat');
      await select('Taupunkt am Glas');
      assert.equal(await message.inputValue(), 'Nicht gesendeter Entwurf.');
      await page.reload();
      await message.waitFor();
      assert.equal(await message.inputValue(), 'Nicht gesendeter Entwurf.');
      await select('Früherer Chat');
      await menu.click();
      await restore.click();
      const legacy = page.locator('.lesson-chat-legacy');
      await legacy.locator('summary').click();
      const consent = legacy.getByRole('checkbox');
      await consent.check();
      await legacy.getByText('alpha@example.invalid', {exact: false}).waitFor();
      const grant = page.getByRole('checkbox', {name: de ? 'Tafel einmal bearbeiten' : 'Edit board once'});
      assert.equal(await grant.isChecked(), false);
      await grant.check();
      await message.fill('Erkläre das noch einmal.');
      await Promise.all([
        page.waitForResponse(response => response.url().endsWith('/_agent-experiment/turn')),
        button('Senden', 'Send').click(),
      ]);
      assert.equal(fixture.turns.at(-1)?.canvasRevision, '6eaa6836-c5ab-4451-a460-f39f729fb424:2');
      await grant.waitFor();
      assert.equal(await grant.isChecked(), false);
      assert.deepEqual(fixture.turns.at(-1)?.recall, [0]);
      assert.equal(fixture.turns.at(-1)?.legacyRecallConfirmed, true);
      await message.fill('Zeige mir ein Beispiel.');
      await Promise.all([
        page.waitForResponse(response => response.url().endsWith('/_agent-experiment/turn')),
        button('Senden', 'Send').click(),
      ]);
      assert.equal('canvasRevision' in fixture.turns.at(-1), false);
      assert.equal('legacyRecallConfirmed' in fixture.turns.at(-1), false);
      assert.equal('recall' in fixture.turns.at(-1), false);

      if (!await consent.isVisible()) await legacy.locator('summary').click();
      await consent.check();
      fixture.connectOtherAccount();
      await page.waitForFunction(() => document.querySelector('.lesson-chat-legacy summary')?.textContent.endsWith('freigeben')
        || document.querySelector('.lesson-chat-legacy summary')?.textContent === 'Share older exchanges');
      if (!await consent.isVisible()) await legacy.locator('summary').click();
      await legacy.getByText('beta@example.invalid', {exact: false}).waitFor();
      assert.equal(await consent.isChecked(), false);

      await menu.click();
      await trash.click();
      await menu.click();
      const purge = button('Endgültig löschen', 'Delete permanently');
      await purge.waitFor();
      page.once('dialog', dialog => dialog.dismiss());
      await purge.click();
      assert.equal(fixture.mutations.at(-1)?.op, 'trash');
      await menu.click();
      page.once('dialog', dialog => dialog.accept());
      await purge.click();
      await page.getByRole('heading', {name: 'Taupunkt am Glas', exact: true}).waitFor();
      assert.equal(fixture.mutations.at(-1)?.op, 'purge');

      fixture.startTurn();
      await page.getByText('Weiterarbeiten?').waitFor();
      await menu.click();
      assert.equal(await button('Archivieren', 'Archive').isDisabled(), true);
      assert.deepEqual(issues, []);
      console.log(engine.name(), lang, workspace ? 'workspace' : '280px sidebar', 'passed');
    } finally { await browser.close(); }
  }
} finally {
  await server.close();
  await rm(cacheDir, {recursive: true, force: true});
}
