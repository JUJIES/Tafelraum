import {holdChatRoute, newChatPage} from './lesson-chat-test-helpers.mjs';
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
  optimizeDeps: {noDiscovery: true, include: ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom/client', 'react-dom', 'lucide-react', 'marked', 'qrcode', '@tauri-apps/api/core']},
  plugins: [{
    name: 'lesson-chat-ui-fixture',
    resolveId(id) { if (id === '/lesson-chat-ui-fixture.jsx') return entry; },
    load(id) {
      if (id !== entry) return;
      return `
        import {createRoot} from 'react-dom/client';
        import {useState} from 'react';
        import {AgentRightsDialog} from './src/AgentRightsDialog';
        import {LessonChatSettings} from './src/LessonChatSettings';
        import {LessonChatPanel} from './src/LessonChatPanel';
        import {DesktopPersistenceGuard} from './src/DesktopPersistenceGuard';
        import {useLessonChat} from './src/lesson-chat-client';
        import {setUiLocale} from './src/i18n/locale';
        import './src/styles.css';
        const params = new URLSearchParams(location.search);
        setUiLocale(params.get('lang'));
        document.documentElement.dataset.theme = params.get('lang') === 'en' ? 'dark' : 'light';
        const noop = () => {};
        function Fixture() {
          const chat = useLessonChat('lesson', 'lesson');
          const [open, setOpen] = useState(true);
          const [workspace, setWorkspace] = useState(params.has('workspace'));
          const [trigger, setTrigger] = useState();
          const [paths, setPaths] = useState(['basis/cloud-copy.png', 'basis/html/transcript']);
          window.setPaths = setPaths;
          return <div style={{'--lesson-chat-width': '280px'}}><section aria-label="Settings fixture" style={params.has("website") ? {width:280} : undefined}>
            {params.has('exit') && <DesktopPersistenceGuard flush={async () => { window.flushed = true; }} draftsSaved={chat.draftsSaved}/>}
            <LessonChatSettings chat={chat} onAgentRights={setTrigger}/></section><LessonChatPanel chat={chat} lessonId="lesson" canvasUsage={{archivePaths: paths, legacyFileNames: []}} open={open} width={280}
            lessonName={noop} workspace={workspace} onResize={noop} onOpenChange={setOpen}
            onWorkspaceChange={setWorkspace} onFollow={ref => { window.openedReference = ref; }} onAgentRights={setTrigger}/>
            {trigger && <AgentRightsDialog chat={chat} trigger={trigger} onClose={() => setTrigger(undefined)}/>}</div>;
        }
        createRoot(document.querySelector('#root')).render(<Fixture/>);
      `;
    },
    configureServer(vite) {
      vite.middlewares.use((request, response, next) => {
        if (new URL(request.url, 'http://127.0.0.1').pathname !== '/') return next();
        response.setHeader('content-type', 'text/html');
        const personal = new URL(request.url, 'http://127.0.0.1').searchParams.has('website');
        response.end('<!doctype html><meta charset="utf-8"><meta name="tafelraum-lesson-chat" content="' + (personal ? 'personal' : 'synthetic') + '"><div id="root"></div><script type="module" src="/lesson-chat-ui-fixture.jsx"></script>');
      });
    },
  }],
});

function holdFileRead(page) {
  return page.evaluate(() => {
    const original = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function(file) {
      FileReader.prototype.readAsDataURL = original;
      window.finishFirstFile = () => original.call(this, file);
    };
  });
}

async function checkDraftRevert(browser, origin, lang) {
  const {page, issues} = await newConnectedPage(browser, origin);
  await page.goto(origin + '/?lang=' + lang);
  const field = page.locator('form.lesson-chat-composer textarea');
  const first = await holdChatRoute(page, 'conversation', () => field.fill('A'));
  assert.equal(first.request().postDataJSON().draft.text, 'A');
  await field.fill('AB');
  await field.fill('');
  const last = await holdChatRoute(page, 'conversation', () => first.fallback());
  const change = last.request().postDataJSON();
  assert.equal(change.draft.text, '');
  assert.equal(change.draft.attachments[0].name, 'Probe.txt');
  assert.equal(await field.inputValue(), '');
  const saved = page.waitForResponse(response => response.url().endsWith('/conversation') && response.ok());
  await last.fallback();
  await saved;
  await page.reload();
  await page.locator('.chat-draft-files summary').waitFor();
  assert.equal(await field.inputValue(), '');
  assert.deepEqual(issues, []);
  await page.close();
}

async function checkBackgroundDraft(browser, origin, lang, workspace) {
  const {page, issues, fixture} = await newConnectedPage(browser, origin, {width: 1190, height: 760});
  await page.goto(origin + '/?lang=' + lang + (workspace ? '&workspace' : ''));
  const overview = page.locator('.lesson-chat-overview');
  const current = overview.locator('[data-conversation-id="current"]');
  const older = overview.locator('[data-conversation-id="older"]');
  const openList = async () => {
    if (!workspace) await page.getByRole('button', {name: lang === 'de' ? 'Gespräche öffnen' : 'Open conversations'}).click();
  };
  await holdFileRead(page);
  await page.locator('form.lesson-chat-composer input[type="file"]').setInputFiles({
    name: 'Pending.txt', mimeType: 'text/plain', buffer: Buffer.from('Pending'),
  });
  await page.waitForFunction(() => window.finishFirstFile);
  await openList();
  await older.click();
  await page.getByRole('heading', {name: 'Früherer Chat', exact: true}).waitFor();
  await openList();
  await current.click({button: 'right'});
  const trash = overview.getByRole('menuitem', {name: lang === 'de' ? 'In den Papierkorb' : 'Move to bin'});
  assert.ok(await trash.isDisabled(), 'The source conversation must stay protected during a background read');
  const save = await holdChatRoute(page, 'conversation', () => page.evaluate(() => window.finishFirstFile()));
  assert.equal(save.request().postDataJSON().conversationId, 'current');
  // A bin request during the final write must stop if that write fails.
  await trash.click();
  await overview.locator('[data-conversation-id="current"][aria-disabled="true"]').waitFor();
  await save.fulfill({status: 500, json: {error: 'Disk full'}});
  await page.getByRole('alert').filter({hasText: 'Disk full'}).waitFor();
  assert.ok(!fixture.mutations.some(change => change.op === 'trash'));
  await current.click();
  await page.locator('.chat-draft-files .chat-file-name').filter({hasText: 'Pending.txt'}).waitFor({state: 'attached'});
  const retry = page.getByRole('button', {name: lang === 'de' ? 'Entwurf erneut speichern' : 'Retry saving draft'});
  await retry.waitFor();
  await openList();
  await older.click();
  await page.getByRole('heading', {name: 'Früherer Chat', exact: true}).waitFor();
  await openList();
  await current.click({button: 'right'});
  assert.ok(await trash.isDisabled(), 'A failed background draft must remain recoverable');
  await page.keyboard.press('Escape');
  await current.click();
  await retry.click();
  await retry.waitFor({state: 'hidden'});
  await page.reload();
  await page.locator('.chat-draft-files .chat-file-name').filter({hasText: 'Pending.txt'}).waitFor({state: 'attached'});
  await openList();
  await current.click({button: 'right'});
  assert.ok(await trash.isEnabled());
  assert.deepEqual(issues, []);
  await page.close();
}

async function checkDraftExit(browser, origin, lang) {
  const {page, issues} = await newConnectedPage(browser, origin);
  await page.addInitScript(() => {
    window.isTauri = true;
    window.handlers = {};
    window.acks = [];
    window.__TAURI_INTERNALS__ = {transformCallback: fn => fn, invoke: async (cmd, args) => {
      if (cmd === 'plugin:event|listen') window.handlers[args.event] = args.handler;
      if (cmd === 'confirm_desktop_persistence') window.acks.push(args);
    }};
  });
  await page.goto(origin + '/?exit&lang=' + lang);
  const field = page.locator('form.lesson-chat-composer textarea');
  const first = await holdChatRoute(page, 'conversation', () => field.fill('A'));
  await field.fill('AB');
  await holdFileRead(page);
  await page.locator('form.lesson-chat-composer input[type="file"]').setInputFiles({
    name: 'Probe.txt', mimeType: 'text/plain', buffer: Buffer.from('Probe'),
  });
  await page.evaluate(() => { void window.handlers['tafelraum-flush-before-exit']({payload: 1}); });
  await page.waitForFunction(() => window.flushed);
  assert.deepEqual(await page.evaluate(() => window.acks), []);
  const second = await holdChatRoute(page, 'conversation', () => first.fallback());
  assert.equal(second.request().postDataJSON().draft.text, 'AB');
  assert.deepEqual(await page.evaluate(() => window.acks), []);
  const third = await holdChatRoute(page, 'conversation', async () => {
    await second.fallback();
    await page.waitForFunction(() => window.finishFirstFile);
    await page.evaluate(() => window.finishFirstFile());
  });
  assert.equal(third.request().postDataJSON().draft.attachments[0].name, 'Probe.txt');
  assert.deepEqual(await page.evaluate(() => window.acks), []);
  const dialog = page.waitForEvent('dialog');
  await third.fulfill({status: 500, json: {error: 'Disk full'}});
  const prompt = await dialog;
  assert.match(prompt.message(), lang === 'de' ? /Chatentwürfe/ : /chat drafts/);
  await prompt.dismiss();
  await page.waitForFunction(() => window.acks.length === 1);
  assert.equal(await page.evaluate(() => window.acks[0].saved), false);
  assert.equal(await field.inputValue(), 'AB');
  page.once('dialog', dialog => dialog.accept());
  await page.evaluate(() => window.handlers['tafelraum-flush-before-exit']({payload: 2}));
  assert.deepEqual(await page.evaluate(() => window.acks[1]), {id: 2, saved: true});
  assert.deepEqual(issues, []);
  await page.close();
}

async function checkModelReconnect(browser, origin, lang) {
  const {page, issues, fixture} = await newConnectedPage(browser, origin, {width: 860, height: 800});
  await page.goto(origin + '/?lang=' + lang);
  const picker = page.locator('.chat-model-trigger');
  const menu = page.locator('.chat-model-list');
  const previous = await holdChatRoute(page, 'model', async () => {
    await picker.click();
    await menu.getByRole('button', {name:'GPT-6.1 Sol'}).click();
  });
  assert.equal(await picker.isEnabled(), false);
  fixture.connectOtherAccount();
  await menu.waitFor({state:'hidden'});
  assert.equal(await picker.isEnabled(), true, 'An old model change must not block a new connection');
  await picker.click();
  await previous.fulfill({status:409, json:{error:'Previous connection ended'}});
  await (await previous.request().response()).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.ok(await menu.isVisible());
  assert.equal(await menu.getByRole('alert').count(), 0, 'A stale model error belongs to the old connection');
  assert.deepEqual(issues, []);
  await page.close();
}

async function newConnectedPage(browser, origin, viewport) {
  const {page, issues} = await newChatPage(browser, {viewport});
  const fixture = await connectedFixture(page, origin);
  return {page, issues, fixture};
}

async function connectedFixture(page, origin, memoryEnabled) {
  let configured = false;
  let selected = 'current';
  let suggestionTurnId;
  let chatVersion = 0;
  let connectionId = 'alpha';
  let quotaRevision = 0;
  const models = [{slug: 'gpt-6.3-astra', label: 'GPT-6.3-Astra', efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent']}, {slug: 'gpt-6.1-sol', label: 'GPT-6.1 Sol'}];
  let model = models[0].slug;
  let searchAvailable = true;
  let effort = 'medium';
  let busy = false;
  let activities, previewKinds;
  let collection = true;
  let workMode = 'confirm';
  let workModeError = false;
  let steering = [];
  let rejectingSteer = false;
  let request;
  const websiteAnswers = [];
  let stopping = false;
  const interrupts = [];
  const automation = {media: {enabled: true, needsDecision: false}, search: {enabled: true}};
  const records = new Map([
    ['current', {id: 'current', title: 'Kondensation am Glas', revision: 1, status: 'active', draftVersion: 0,
      draft: {text:'', saved:[], keep:true, contextLessonId:'older-lesson',
        attachments:[{name:'Probe.txt',type:'text/plain',data:'QQ=='}]}, messages: [
      {turnId: 'earlier', status: 'completed', question: 'Woher kommen die Tropfen?', answer: '**Wasserdampf** kondensiert am kalten Glas.', progress: ['Versuch abgeglichen.']},
    ]}],
    ['older', {id: 'older', title: 'Früherer Chat', revision: 1, status: 'archived', draftVersion: 0, messages: [
      {question: 'Was ist der Taupunkt?', answer: 'Hier kann Kondensation beginnen.'},
    ]}],
  ]);
  const mutations = [];
  const turns = [];
  const modes = [];
  const guidance = [];
  const context = ['A', 'B'].map(id => ({id, name: id + '.txt', type: 'text/plain', size: 1}));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/archive/lessons/lesson/materials') return route.fulfill({json: {lessonId: 'lesson', basis: {archivePath: 'basis'}, materials: [
      {kind: 'image', name: 'Wolke.png', path: 'cloud.png'},
      {kind: 'image', name: 'Kopie.png', path: 'cloud-copy.png', sameContentAs: 'cloud.png'},
      {kind: 'interactive', name: 'Testblatt', path: 'html/sheet', id: 'sheet', entry: 'aufgabe.html',
        print: {entry: 'druck.html', page: 'A4', orientation: 'portrait', mode: 'template'},
        defaultViewport: {width: 794, height: 1123}},
      {kind: 'interactive', name: 'Transkript', path: 'html/transcript', id: 'transcript', entry: 'index.html',
        defaultViewport: {width: 794, height: 1123}},
      {kind: 'interactive', name: 'Wassertropfen', path: 'html/rain', id: 'rain', entry: 'index.html',
        defaultViewport: {width: 800, height: 500}},
    ]}});
    if (url.pathname.endsWith('/materials/file')) return route.fulfill({contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="320"><rect width="640" height="320" fill="#9cd1e7"/><path fill="white" d="M170 220a55 55 0 0 1 0-110 80 80 0 0 1 150-10 60 60 0 0 1 80 120Z"/></svg>'});
    if (url.pathname.endsWith('/sheet/druck.html') || url.pathname.endsWith('/transcript/index.html')) return route.fulfill({contentType: 'text/html',
      body: '<!doctype html><body style="background:white;color:#193e51;font:28px system-ui;margin:60px"><main data-tafelraum-page><h1>Tau am Glas</h1><p>1. Was beobachtest du?</p><div style="border:3px solid #85a4ba;height:220px"></div><p>2. Erkläre das Ergebnis.</p><div style="border:3px solid #85a4ba;height:310px"></div></main></body>'});
    if (url.pathname.endsWith('/rain/index.html')) return route.fulfill({contentType: 'text/html',
      body: '<!doctype html><body style="background:#eff9fc;color:#114968;font:28px system-ui;padding:40px"><h1>Wassertropfen</h1><p>Wann entsteht Tau?</p><button>Start</button></body>'});
    if (!url.pathname.startsWith('/_agent-experiment/')) return route.continue();
    if (url.pathname.endsWith('/memory')) {
      const {op, confirmed} = route.request().postDataJSON();
      if (op === 'enable') memoryEnabled = configured = true;
      if (op === 'pause') memoryEnabled = false;
      if (op === 'reset' && confirmed) memoryEnabled = configured = false;
      return route.fulfill({json: {enabled: memoryEnabled, configured, preferences: configured ? ['Kurze Einstiege'] : []}});
    }
    if (url.pathname.endsWith('/state')) {
      const current = records.get(url.searchParams.get('conversationId') ?? selected);
      if (!current) return route.fulfill({status: 404, json: {error: 'Missing synthetic conversation'}});
      return route.fulfill({json: {
        lessonId: 'lesson', status: {phase: 'connected', quotaRevision, model, effort, models, searchAvailable, memoryEnabled, email: connectionId + '@example.invalid'},
        busy, connectionId, chatVersion, suggestionTurnId, workMode, workModeError, collection, automation, conversationId: current.id,
        revision: current.revision, draftVersion: current.draftVersion, draft: current.draft, messages: current.messages, context,
        conversations: [...records.values()].map(({id, title, revision, status}) => ({id, title, revision, status})),
        ...(busy ? {running: {conversationId: 'current', id: 'ongoing', ...(current.id === 'current'
          ? {question: 'Weiterarbeiten?', answer: '',
            previewKinds, activities,
            progress: stopping ? 'Auftrag wird abgebrochen …' : 'Auftrag läuft …',
            steerable: !stopping, steering, pending: request}
          : request ? {pendingRequestId: request.id} : {})}} : {}),
      }});
    }
    const change = route.request().postDataJSON();
    if (url.pathname.endsWith('/context-read') || url.pathname.endsWith('/context-remove')) {
      const file = context.find(item => item.id === change.id);
      assert.equal(change.lessonId, 'lesson');
      assert.ok(file);
      if (url.pathname.endsWith('/context-read')) {
        return route.fulfill({json: {...file, data: Buffer.from(file.id).toString('base64')}});
      }
      context.splice(context.indexOf(file), 1);
      chatVersion++;
      return route.fulfill({json: {ok: true}});
    }
    if (url.pathname.endsWith('/access')) return route.fulfill({json: {access:'synthetic'}});
    if (url.pathname.endsWith('/quota')) {
      assert.equal(route.request().headers()['x-tafelraum-chat-connection'], connectionId);
      const weekly = {remaining: 40, minutes: 10080, reset: 2100000000000};
      return route.fulfill({json: {windows: connectionId === 'beta' ? [] : quotaRevision ? [weekly]
        : [{remaining: 72, minutes: 300, reset: null}, weekly]}});
    }
    if (url.pathname.endsWith('/website-access')) {
      assert.equal(route.request().headers()['x-tafelraum-chat-connection'], connectionId);
      return route.fulfill({json:{origins: change.forget ? [] : ['https://school.invalid']}});
    }
    if (url.pathname.endsWith('/answer') && request?.website) {
      websiteAnswers.push(change.value);
      request = undefined;
      busy = false;
      chatVersion++;
      return route.fulfill({json:{ok:true}});
    }
    if (url.pathname.endsWith('/model')) {
      assert.equal(route.request().headers()['x-tafelraum-chat-connection'], connectionId);
      assert.ok(models.some(entry => entry.slug === change.model));
      model = change.model;
      effort = change.effort;
      return route.fulfill({json: {model, effort, chatVersion: ++chatVersion}});
    }
    if (url.pathname.endsWith('/automation')) {
      assert.deepEqual(change, {kind: 'media', enabled: false});
      automation.media = {enabled: false, needsDecision: false};
      chatVersion++;
      return route.fulfill({json: {automation}});
    }
    if (url.pathname.endsWith('/collection')) {
      assert.equal(route.request().headers()['x-tafelraum-chat-connection'], connectionId);
      collection = change.granted;
      chatVersion++;
      return route.fulfill({json: {collection}});
    }
    if (url.pathname.endsWith('/work-mode')) {
      assert.equal(route.request().headers()['x-tafelraum-chat-connection'], connectionId);
      assert.equal(change.expectedMode, workMode);
      assert.deepEqual(Object.keys(change).sort(), ['expectedMode', 'mode']);
      modes.push(change);
      workMode = change.mode;
      workModeError = false;
      chatVersion++;
      return route.fulfill({json: {workMode}});
    }
    if (url.pathname.endsWith('/steer')) {
      assert.equal(route.request().headers()['x-tafelraum-chat-connection'], connectionId);
      assert.equal(change.conversationId, 'current');
      assert.equal(change.turnId, 'ongoing');
      guidance.push(change);
      if (rejectingSteer) {
        busy = false;
        chatVersion++;
        return route.fulfill({status: 409, json: {error: 'Dieser Auftrag nimmt keine Hinweise mehr an.'}});
      }
      steering = [...steering, {id: change.clientMessageId, text: change.text, status: 'accepted'}];
      return route.fulfill({json: {ok: true}});
    }
    if (url.pathname.endsWith('/interrupt')) {
      interrupts.push(change);
      request = undefined;
      stopping = true;
      chatVersion++;
      return route.fulfill({json: {ok: true}});
    }
    if (url.pathname.endsWith('/reference')) return route.fulfill({json: change});
    if (url.pathname.endsWith('/suggest')) {
      assert.equal(change.turnId, turns.at(-1).clientTurnId);
      assert.equal(change.conversationId, selected);
      return route.fulfill({json: {text: 'Erstelle eine Musterlösung mit Rechenweg.'}});
    }
    if (url.pathname.endsWith('/turn')) {
      assert.equal(change.model, model);
      turns.push(change);
      suggestionTurnId = change.recall ? undefined : change.clientTurnId;
      return route.fulfill({json: {conversationId: selected, turnId: change.clientTurnId, canSuggest: !change.recall}});
    }
    assert.equal(url.pathname, '/_agent-experiment/conversation');
    const record = records.get(change.op === 'order' ? selected : change.conversationId);
    if (change.op !== 'draft') mutations.push(change);
    if (change.op === 'select') selected = record.id;
    if (change.op === 'order') {
      assert.deepEqual(change.previous, [...records.keys()]);
      for (const id of change.ids) {
        const item = records.get(id);
        records.delete(id);
        records.set(id, item);
      }
    } else if (change.op === 'draft') {
      assert.equal(change.draftVersion, record.draftVersion);
      record.draft = change.draft;
      record.draftVersion++;
    } else if (change.op !== 'select') {
      assert.equal(change.revision, record.revision);
      record.revision++;
      if (change.op === 'rename') record.title = change.title;
      if (change.op === 'archive') record.status = 'archived';
      if (change.op === 'restore') {
        record.status = record.beforeTrash ?? 'active';
        delete record.beforeTrash;
      }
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
    mutations, turns, modes, guidance, interrupts,
    imagesOnly() { automation.media = {enabled: true, imageOnly: true, needsDecision: false}; chatVersion++; },
    websiteAnswers,
    website(kind, research) {
      busy = true;
      request = {id: kind, kind: 'approval', text: 'Website', website: {
        kind, research, origin: 'https://school.invalid', navigation: kind === 'open', remember: true, password: kind === 'login'}};
      chatVersion++;
    },
    disableSearchService() { searchAvailable = false; chatVersion++; },
    revokeSource() { suggestionTurnId = undefined; },
    replayEligibility() { suggestionTurnId = turns.at(-1).clientTurnId; },
    quotaChanged() { quotaRevision++; },
    connectOtherAccount() { connectionId = 'beta'; chatVersion++; },
    startTurn() { busy = true; chatVersion++; },
    setActivities(value, kinds = ['worksheet']) { activities = value; previewKinds = kinds; },
    rejectSteer() { rejectingSteer = true; },
    prepareOffscreenQuestion() {
      const current = records.get('current');
      current.messages.unshift(...Array.from({length: 6}, (_, i) => ({
        turnId: 'older-exchange-' + i, status: 'completed', question: 'Frühere Beobachtung ' + i,
        answer: ('Wasserdampf kondensiert am kalten Glas. Der Prüfaufbau besteht aus zwei verschiedenen Gläsern. ').repeat(4),
      })));
      records.set('spare', {id: 'spare', title: 'Testgespräch ohne Auftrag', revision: 1, status: 'active', draftVersion: 0, messages: []});
      chatVersion++;
    },
    askMedia(media) {
      request = {id: 'media-' + media.kind, kind: 'approval', text: 'Medien an OpenAI senden?', media};
      chatVersion++;
    },
    askQuestion(id = 'clarification', question = 'Wie lange soll der Versuch dauern?') {
      request = {id, kind: 'questions', questions: [{id: 'dauer', question}]};
      chatVersion++;
    },
    withoutModes() { workMode = undefined; chatVersion++; },
    lockMode() { workModeError = true; chatVersion++; },
    addTables() {
      records.get('current').messages.push({turnId: 'tables', status: 'completed', question: 'Stundenplan',
        answer: [
          '| Zeit | Unterrichtsphase | Arbeitsauftrag | Sozialform |',
          '|---|---|---|---|',
          '| 5 Min. | Einstieg | Beobachten | Plenum |',
          '| 15 Min. | Erarbeitung | Ordnet die Stationen des Reflexbogens. | Partnerarbeit |',
          '',
          '| Unterrichtsphase | Arbeitsauftrag | Sozialform | Differenzierung | Ergebnissicherung |',
          '|---|---|---|---|---|',
          '| Einstieg | Beobachten | Plenum | Bild | Text |',
        ].join('\n')});
      chatVersion++;
    },
    addEffects() {
      records.get('current').messages.push({turnId: 'effects', status: 'interrupted', question: 'Synthetische Wirkung', answer: '', effects: [
        {id: 'placed', kind: 'placement', status: 'confirmed', lessonId: 'lesson', path: 'material'},
        {id: 'clip', kind: 'clip', status: 'uncertain', lessonId: 'lesson'},
        {id: 'material', kind: 'import', status: 'confirmed', lessonId: 'lesson', path: 'material', title: 'Begleitdatei.pdf'},
      ], sources: [{lessonId: 'lesson', title: 'Duplicate', lesson: 'Lesson'}], references: [
        {kind: 'material', lessonId: 'lesson', path: 'material', title: 'Begleitdatei.pdf'},
      ]});
      chatVersion++;
    },
    addArchivedImage() {
      records.get('current').messages.push({turnId: 'adopted-image', status: 'completed',
        question: 'Zeige die Wolke.', answer: 'Hier ist die Wolke.',
        artifacts: [{id: 'cloud-offer', kind: 'image', title: 'Wolke im Archiv', status: 'confirmed',
          lessonId: 'lesson', mediaEffectId: 'generated-cloud',
          references: [{kind: 'material', lessonId: 'lesson', path: 'cloud.png', title: 'Wolke im Archiv'}]}],
        effects: [{id: 'generated-cloud', kind: 'media-image', status: 'confirmed'}],
      });
      chatVersion++;
    },
    addMixedPreviews() {
      records.get('current').messages.push({turnId: 'mixed', status: 'completed',
        question: 'Erstelle ein Bild und ein Arbeitsblatt.',
        answer: 'Die Wolke ist jetzt im Arbeitsblatt eingebaut.',
        effects: [
          {id: 'image', kind: 'import', status: 'confirmed', lessonId: 'lesson', path: 'cloud.png', title: 'Wolkenbild'},
          {id: 'board', kind: 'canvas', status: 'confirmed', lessonId: 'lesson'},
        ],
        references: [{kind: 'material', lessonId: 'lesson', path: 'html/transcript', title: 'Wolkenblatt'}],
      });
      chatVersion++;
    },
    addPreviews(count = 3) {
      records.get('current').messages.push({turnId: 'materials' + count, status: 'completed',
        webSources: count === 3 ? [{title: 'Taupunkt', url: 'https://example.org/tau'}, {title: 'Invalid', url: 'file:///private'}] : [],
        question: 'Erstelle mir ein Arbeitsblatt und eine Übung zum Taupunkt mit Bild.',
        answer: 'Auf dem **Arbeitsblatt** halten die Kinder ihre Beobachtungen fest. Die Übung greift anschließend die Frage auf, woher die Tropfen kommen.',
        references: [
        {kind: 'material', lessonId: 'lesson', path: 'html/sheet', title: 'Testblatt'},
        {kind: 'material', lessonId: 'lesson', path: 'cloud.png', title: 'Wolke'},
        {kind: 'material', lessonId: 'lesson', path: 'html/rain', title: 'Wassertropfen'},
      ].slice(-count)});
      chatVersion++;
    },
  };
}

async function checkTeamwork(browser, origin, lang, workspace) {
  const {page, issues, fixture} = await newConnectedPage(browser, origin, {width:1190, height:760});
  const de = lang === 'de';
  await page.goto(origin + '/?website&lang=' + lang + (workspace ? '&workspace' : ''));
  const composer = page.locator('form.lesson-chat-composer');
  const field = composer.locator('textarea');
  const toggle = composer.getByRole('button', {name:de ? 'Teamarbeit für diesen Auftrag' : 'Teamwork for this request'});
  await composer.locator('.chat-draft-files summary').click();
  await composer.getByRole('button', {name:/Probe.txt/}).last().click();
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-native-chat-dictation', '');
    document.dispatchEvent(new Event('tafelraum:native-chat-dictation-ready'));
  });
  const capture = async name => {
    const path = process.env.TAFELRAUM_CHAT_SCREENSHOTS;
    if (path) await composer.screenshot({animations:'disabled', path:join(path, name + '-' + lang + '.png')});
    assert.ok(await composer.evaluate(el => el.scrollWidth <= el.clientWidth));
  };
  assert.ok(await composer.evaluate(el => {
    const rights = el.querySelector('.agent-rights-quick').getBoundingClientRect();
    const robot = el.querySelector('.chat-team').getBoundingClientRect();
    return Math.abs(rights.right - robot.left) < 1 && Math.abs(rights.top - robot.top) < 1;
  }));
  assert.equal(await composer.locator('.chat-model-trigger').isVisible(), workspace);
  const checkRobots = async count => {
    const visible = await toggle.locator('svg.lucide-bot').evaluateAll(async icons => {
      await Promise.all(icons.flatMap(icon => icon.getAnimations().map(animation => animation.finished)));
      return icons.filter(icon => getComputedStyle(icon).opacity === '1').length;
    });
    assert.equal(visible, count);
  };
  await capture('Robot');
  await checkRobots(1);
  await toggle.hover();
  await capture('Hover');
  await checkRobots(2);
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
  await toggle.click();
  await page.mouse.move(0,0);
  await capture('Team');
  await checkRobots(2);
  assert.equal(await composer.locator('.lesson-chat-actions').evaluate(el => el.offsetHeight), 48);
  assert.ok(await field.evaluate(el => el.scrollHeight <= el.clientHeight + 1));
  assert.ok(await toggle.evaluate(el => el.offsetWidth >= 48 && el.offsetHeight >= 48));
  assert.equal(await field.inputValue(), '');
  assert.equal(await field.getAttribute('placeholder'), de ? 'Beschreibe, was deine Subagenten tun sollen …' : 'Describe what your subagents should do …');
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
  await field.press('Enter');
  assert.equal(fixture.turns.length, 0);
  await field.fill('Drei Ideen');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
  await page.mouse.move(0,0);
  await checkRobots(1);
  assert.equal(await field.inputValue(), 'Drei Ideen');
  await toggle.click();
  await capture('TeamText');
  await field.press('Enter');
  await page.locator('textarea[data-suggestion]').waitFor();
  assert.equal(fixture.turns[0].teamwork, true);
  assert.equal(fixture.turns[0].text, 'Drei Ideen');
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
  await toggle.click();
  assert.equal(await field.getAttribute('data-suggestion'), null);
  await toggle.click();
  await field.fill('Weiter');
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/turn')), field.press('Enter')]);
  assert.equal('teamwork' in fixture.turns[1], false);
  assert.deepEqual(issues, []);
  await page.close();
}

async function checkTouchShortcut(browser, origin, lang) {
  const {page, issues} = await newChatPage(browser, {viewport: {width: 800, height: 760}, hasTouch: true});
  const fixture = await connectedFixture(page, origin);
  fixture.addMixedPreviews();
  await page.goto(origin + '/?lang=' + lang);
  const mixed = page.locator('[data-exchange="mixed"]');
  await mixed.locator('.chat-canvas-check').first().waitFor();
  const shortcut = mixed.locator('.chat-locate').last();
  assert.equal(await shortcut.evaluate(node => getComputedStyle(node).opacity), '1');
  const target = await shortcut.boundingBox();
  const tile = await mixed.locator('.chat-preview').last().boundingBox();
  assert.ok(target.width >= 48 && target.height >= 48 && target.y >= tile.y + tile.height - 1);
  await shortcut.tap();
  await page.waitForFunction(() => window.openedReference?.path === 'html/transcript');
  assert.deepEqual(issues, []);
  await page.close();
}

try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  for (const [engine, lang, workspace] of [[chromium, 'de', true], [webkit, 'en', false]]) {
    const browser = await engine.launch();
    try {
      const memory = await newChatPage(browser, {viewport: {width: 960, height: 720}});
      await connectedFixture(memory.page, origin, false);
      await memory.page.goto(origin + '/?lang=' + lang + (workspace ? '&workspace' : ''));
      const brain = memory.page.locator('.chat-memory-button');
      await brain.click();
      const memoryView = memory.page.locator('.chat-memory');
      const learning = memoryView.getByRole('switch');
      await learning.click();
      await memoryView.getByText('Kurze Einstiege').waitFor();
      assert.equal(await learning.getAttribute('aria-checked'), 'true');
      await learning.click();
      await memoryView.locator('[aria-checked="false"]').waitFor();
      assert.equal(await memoryView.locator('li').count(), 1);
      memory.page.once('dialog', dialog => dialog.accept());
      await memoryView.locator('.chat-memory-reset').click();
      await memoryView.locator('.chat-memory-reset').waitFor({state: 'detached'});
      await memory.page.keyboard.press('Escape');
      await memoryView.waitFor({state: 'hidden'});
      assert.deepEqual(memory.issues, []);
      await memory.page.close();
      await checkTeamwork(browser, origin, lang, workspace);
      await checkBackgroundDraft(browser, origin, lang, workspace);
      await checkTouchShortcut(browser, origin, lang);
      const de = lang === 'de';
      const qaPreview = await newConnectedPage(browser, origin, {width: 860, height: 800});
      qaPreview.fixture.withoutModes();
      await qaPreview.page.goto(origin + '/?lang=' + lang);
      const qaPreviewShield = qaPreview.page.locator('.agent-rights-shield[data-mode="services"]');
      await qaPreviewShield.click();
      const qaDialog = qaPreview.page.locator('.agent-rights-dialog');
      await qaDialog.getByRole('switch', {name: de ? 'Archiv durchsuchen' : 'Search the archive'}).waitFor();
      assert.equal(await qaDialog.locator('.agent-rights-modes, [role=alert]').count(), 0);
      assert.equal(await qaPreview.page.locator('.agent-rights-entry').innerText(), de ? 'Agentenrechte' : 'Agent permissions');
      assert.deepEqual(qaPreview.issues, []);
      await qaPreview.page.close();
      const {page: sites, issues: siteIssues, fixture: siteFixture} =
        await newConnectedPage(browser, origin, {width: 860, height: 800});
      await sites.goto(origin + '/?website&lang=' + lang);
      const quota = sites.locator('.chat-quota');
      const quotaSummary = quota.locator('.quota-summary');
      const quotaRows = quota.locator('.quota-row');
      await quotaRows.first().filter({hasText: de ? /5 Std\..*72/ : /5 hr.*72/}).waitFor();
      await quotaRows.last().filter({hasText: de ? /Woche.*40/ : /Week.*40/}).waitFor();
      assert.equal(await quotaSummary.getAttribute('aria-expanded'), 'false');
      assert.equal(await quota.locator('time').count(), 0);
      assert.ok(await quota.evaluate(el => el.scrollWidth <= el.clientWidth));
      await quotaSummary.press('Enter');
      await quota.getByText(de ? 'Erneuerung' : 'Resets', {exact: true}).waitFor();
      assert.equal(await quota.locator('time').count(), 1);
      await quotaSummary.press('Space');
      siteFixture.quotaChanged();
      await quotaRows.filter({hasText: /72/}).waitFor({state: 'detached'});
      await quotaRows.filter({hasText: /40/}).waitFor();
      assert.ok(await quotaSummary.evaluate(el => el.offsetHeight >= 48));
      await quotaSummary.click();
      const refreshQuota = quota.getByRole('button', {name: de ? 'Codex-Kontingent aktualisieren' : 'Refresh Codex usage limits'});
      for (const [low, high, levels] of [[9, 10, ['danger', 'warning']], [30, 31, ['warning', 'success']], [0, 100, ['danger', 'success']]]) {
        const read = await holdChatRoute(sites, 'quota', () => refreshQuota.click());
        await read.fulfill({json: {windows: [low, high].map((remaining, i) => ({remaining, minutes: i ? 10080 : 300, reset: null}))}});
        await quotaRows.nth(1).locator('strong').filter({hasText: String(high)}).waitFor();
        assert.deepEqual(await quotaRows.evaluateAll(els => els.map(el => el.dataset.level)), levels);
        assert.deepEqual(await quotaRows.locator('.quota-track > span').evaluateAll(els => els.map(el => el.style.width)), [low + '%', high + '%']);
        assert.equal(await quota.locator('time').count(), 0);
      }
      const expiring = await holdChatRoute(sites, 'quota', () => refreshQuota.click());
      await expiring.fulfill({json: {windows: [{remaining: 1, minutes: 300, reset: Date.now() + 1200}]}});
      await quotaRows.first().locator('strong').filter({hasText: /^1\s*%/}).waitFor();
      await quotaRows.filter({hasText: /40/}).waitFor();
      const heldQuota = await holdChatRoute(sites, 'quota', () => refreshQuota.click());
      siteFixture.connectOtherAccount();
      const unavailable = quota.getByText(de ? 'Derzeit nicht verfügbar' : 'Currently unavailable');
      await unavailable.waitFor();
      assert.equal(await quotaSummary.getAttribute('aria-expanded'), 'false');
      await heldQuota.fulfill({json: {windows: [{remaining: 90, minutes: 300, reset: null}]}});
      await unavailable.waitFor();
      await sites.getByRole('button', {name: de ? 'Website-Zugänge' : 'Website logins'}).click();
      await sites.getByRole('button', {name: /school.invalid/}).click();
      await sites.locator('.lesson-chat-websites').getByRole('button', {name: de ? 'Entfernen' : 'Remove', exact: true}).click();
      await sites.getByText(de ? 'Keine Website-Zugänge gespeichert.' : 'No saved website logins.').waitFor();
      for (const [kind, research] of [['open', false], ['login', false], ['open', true]]) {
        siteFixture.website(kind, research);
        const box = sites.locator('.lesson-chat-website');
        await box.waitFor();
        if (kind === 'open') {
          const label = research ? (de ? /Links, Suche, Filter/ : /links, searches, filters/)
            : (de ? /Links dieser Website/ : /Allow links on/);
          await box.getByRole('checkbox', {name:label}).waitFor();
        }
        const choices = box.getByRole('checkbox');
        assert.equal(await choices.count(), 2);
        for (const choice of await choices.all()) {
          assert.equal(await choice.isChecked(), false);
          await choice.check();
        }
        assert.ok(await box.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
        if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) await box.screenshot({
          path: join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, lang + '-' + kind + '.png')});
        await box.getByRole('button').last().click();
        await box.waitFor({state:'hidden'});
        assert.deepEqual(siteFixture.websiteAnswers.at(-1), {approved:true,remember:true,navigation:kind==='open',password:kind==='login'});
      }
      for (const kind of ['verify','verifyDownload']) {
        siteFixture.website(kind, false);
        const box = sites.locator('.lesson-chat-website');
        await box.getByText(de ? 'Sicherheitsprüfung im Browser' : 'Browser verification').waitFor();
        assert.equal(await box.getByRole('checkbox').count(), 0);
        assert.ok(await box.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
        if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) await box.screenshot({
          path: join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, lang + '-' + kind + '.png')});
        await box.getByRole('button').last().click();
        await box.waitFor({state:'hidden'});
        assert.equal(siteFixture.websiteAnswers.at(-1), true);
      }
      assert.deepEqual(siteIssues, []);
      console.log(engine.name(), lang, 'website choices and removal passed');
      await sites.close();
      await checkModelReconnect(browser, origin, lang);
      await checkDraftRevert(browser, origin, lang);
      await checkDraftExit(browser, origin, lang);
      const {page, issues, fixture} = await newConnectedPage(browser, origin, {
        width: workspace ? 1190 : 800, height: 760,
      });
      await page.goto(origin + '/?lang=' + lang + (workspace ? '&workspace' : ''));
      const button = (german, english) => page.getByRole('button', {name: de ? german : english, exact: true});
      const menu = button('Gespräch verwalten', 'Manage conversation');
      const rename = button('Umbenennen', 'Rename');
      const trash = button('In den Papierkorb', 'Move to bin');
      const restore = button('Wiederherstellen', 'Restore');
      const answer = page.locator('.lesson-chat-answer').first();
      await answer.locator('strong').dblclick();
      assert.equal(await page.evaluate(() => getSelection().toString().trim()), 'Wasserdampf');
      // Exercise the browser's copy event without writing to the system clipboard.
      await page.evaluate(() => {
        document.addEventListener('copy', event => {
          window.selectedForCopy = !event.defaultPrevented && getSelection().toString().trim();
          event.preventDefault();
        }, {once: true});
      });
      await page.keyboard.press('ControlOrMeta+c');
      assert.equal(await page.evaluate(() => window.selectedForCopy), 'Wasserdampf');
      await page.evaluate(() => getSelection().removeAllRanges());
      await answer.hover();
      assert.equal(await button('Antwort kopieren', 'Copy reply').count(), 0);
      assert.equal(await page.getByRole('checkbox').count(), 0);

      await menu.click();
      await button('Gespeicherte Kontextdateien', 'Saved context files').click();
      const contextPanel = page.locator('.lesson-chat-context');
      const previewTitle = page.locator('.lesson-chat-preview strong');
      // Hold an already delivered response so even cancelling the network request cannot retract its bytes.
      for (const selection of ['replace', 'close', 'escape', 'remove']) {
        await page.evaluate(() => {
          const original = window.fetch;
          window.fetch = async (...args) => {
            if (!String(args[0]).endsWith('/context-read')) return original(...args);
            window.fetch = original;
            const response = await original(...args);
            const data = await response.json();
            await new Promise(resolve => { window.releaseContextRead = resolve; });
            return Response.json(data);
          };
        });
        await button('A.txt', 'A.txt').click();
        await page.waitForFunction(() => !!window.releaseContextRead);
        if (selection === 'close' || selection === 'escape') {
          if (selection === 'close') await contextPanel.getByRole('button', {name: de ? 'Schließen' : 'Close'}).click();
          else await button('A.txt', 'A.txt').press('Escape');
          await contextPanel.waitFor({state: 'hidden'});
        } else if (selection === 'remove') {
          page.once('dialog', dialog => dialog.accept());
          await button('A.txt aus dem Stundenkontext entfernen', 'Remove A.txt from lesson context').click();
          await button('A.txt', 'A.txt').waitFor({state: 'hidden'});
        } else {
          await button('B.txt', 'B.txt').click();
          await previewTitle.filter({hasText: 'B.txt'}).waitFor();
        }
        await page.evaluate(async () => {
          window.releaseContextRead();
          delete window.releaseContextRead;
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        assert.deepEqual(await previewTitle.allTextContents(), selection === 'replace' ? ['B.txt'] : [], selection);
        if (selection === 'close' || selection === 'escape') {
          await menu.click();
          await button('Gespeicherte Kontextdateien', 'Saved context files').click();
        } else if (selection === 'replace') await button('Dateivorschau schließen', 'Close file preview').click();
      }
      await contextPanel.getByRole('button', {name: de ? 'Schließen' : 'Close'}).click();

      const rightsDialog = page.getByRole('dialog', {name: de ? 'Agentenrechte' : 'Agent permissions'});
      const shield = page.locator('.agent-rights-shield');
      const settingsEntry = page.locator('.agent-rights-entry');
      const prepare = button('Selbstständig vorbereiten', 'Prepare independently');
      const confirmMode = button('Vor Änderungen fragen', 'Ask before changes');
      const draftMode = button('Nur entwerfen', 'Draft only');
      const composer = page.locator('form.lesson-chat-composer');
      const field = composer.locator('textarea');
      const legacyFiles = composer.locator('.chat-draft-files');
      await legacyFiles.locator('summary').click();
      assert.equal(await composer.locator('.lesson-chat-status').count(), 0);
      await legacyFiles.getByRole('button', {name:de ? 'Anhang Probe.txt entfernen' : 'Remove attachment Probe.txt'}).click();
      const modelChoice = composer.locator('.chat-model-trigger');
      assert.equal(await composer.locator('.chat-dictation').count(), 0);
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-native-chat-dictation', '');
        document.dispatchEvent(new Event('tafelraum:native-chat-dictation-ready'));
      });
      await composer.locator('.chat-dictation').click();
      assert.equal(await field.evaluate(node => node === document.activeElement), true);
      assert.equal(await field.evaluate(node => getComputedStyle(node).resize), 'none');
      const initialHeight = (await field.boundingBox()).height;
      await field.fill('Ein langer Entwurf.\n'.repeat(10));
      assert.ok((await field.boundingBox()).height > initialHeight);
      await field.fill('Warum beschlägt das Glas?');
      assert.equal((await field.boundingBox()).height, initialHeight);
      const captureComposer = async name => {
        const path = process.env.TAFELRAUM_CHAT_SCREENSHOTS;
        if (path) await composer.screenshot({path: join(path, name + '-' + lang + '.png')});
        assert.ok(await composer.evaluate(node => node.scrollWidth <= node.clientWidth));
        assert.ok(await composer.locator('.lesson-chat-actions button').evaluateAll(nodes =>
          nodes.every(node => node.offsetWidth >= 48 && node.offsetHeight >= 48)));
      };
      await page.mouse.move(10, 10);
      await captureComposer('Eingabe');
      if (workspace) {
        await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
        await captureComposer('Dunkel');
        await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
      }
      assert.equal(await modelChoice.locator('span').innerText(), 'Astra 6.3');
      assert.ok(await modelChoice.locator('span').isVisible());
      assert.ok(await modelChoice.locator('span').evaluate(node => node.scrollWidth <= node.clientWidth),
        'the compact model label fits alongside both controls');
      await modelChoice.click();
      const modelMenu = page.locator('.chat-model-list');
      const recommended = modelMenu.getByRole('button', {name: de ? 'GPT-6.3-Astra Empfohlen' : 'GPT-6.3-Astra Recommended'});
      assert.equal(await recommended.getAttribute('aria-pressed'), 'true');
      assert.ok(await modelMenu.getByText(de ? /Tafelraum ist für Astra 6.3/ : /Tafelraum is optimized for Astra 6.3/).isVisible());
      assert.ok(await modelMenu.evaluate(node => node.scrollWidth <= node.clientWidth));
      if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) await modelMenu.screenshot({
        path: join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, 'Modelle-' + lang + '.png')});
      await page.locator('.chat-model-effort select').selectOption('high');
      await page.locator('.chat-model-list').waitFor({state: 'hidden'});
      await modelChoice.click();
      assert.equal(await page.locator('.chat-model-effort select').inputValue(), 'high');
      await page.getByText(de ? 'Die automatische Websuche bleibt beim Modellwechsel freigegeben.'
        : 'Automatic web search stays authorized when you switch models.').waitFor();
      await button('GPT-6.1 Sol', 'GPT-6.1 Sol').click();
      await page.locator('.chat-model-trigger[title="GPT-6.1 Sol"]').waitFor();
      assert.equal(await field.inputValue(), 'Warum beschlägt das Glas?');
      assert.equal(fixture.turns.length, 0);
      await modelChoice.click();
      assert.equal(await recommended.getAttribute('aria-pressed'), 'false');
      assert.equal(await modelMenu.locator('.chat-model-recommended').count(), 1);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.chat-model-list').count(), 0);
      await field.fill('');
      const attach = composer.locator('.chat-attach');
      const plusBox = await attach.boundingBox();
      const shieldBox = await shield.boundingBox();
      assert.ok(plusBox.x + plusBox.width <= shieldBox.x && Math.abs(plusBox.y - shieldBox.y) < 1);
      const chooser = page.waitForEvent('filechooser');
      await attach.click();
      assert.equal(await rightsDialog.count(), 0);
      const names = ['Unterrichtsentwurf mit sehr langem Dateinamen.txt', 'Lösung.txt', 'Text.txt'];
      const upload = name => ({name, mimeType:'text/plain', buffer:Buffer.from('Probe')});
      await field.fill('Mit allen Anhängen');
      await holdFileRead(page);
      await (await chooser).setFiles(upload(names[0]));
      await composer.locator('input[type="file"]').setInputFiles(names.slice(1).map(upload));
      assert.ok(await composer.locator('.lesson-chat-send').isDisabled());
      await page.evaluate(() => window.finishFirstFile());
      const files = composer.locator('.chat-draft-files');
      await files.locator('li').nth(2).waitFor({state: 'attached'});
      assert.deepEqual(await files.locator('li .chat-file-name').allTextContents(), names);
      assert.ok(await composer.locator('.lesson-chat-send').isEnabled());
      await field.fill('');
      await files.locator('summary').waitFor();
      assert.equal(await files.getByRole('listitem').count(), 0);
      assert.equal(await files.getByRole('checkbox').count(), 0);
      assert.ok((await files.boundingBox()).height <= 48);
      await files.locator('summary').press('Enter');
      assert.equal(await files.getByRole('listitem').count(), 3);
      assert.ok(await files.locator('li').evaluateAll(rows => rows.every(row => row.scrollWidth <= row.clientWidth)));
      for (const name of names.toReversed()) {
        await files.getByRole('button', {name: de ? 'Anhang ' + name + ' entfernen' : 'Remove attachment ' + name}).click();
      }
      assert.equal(await field.evaluate(node => node === document.activeElement), true);
      await field.fill('https://youtu.be/abcdefghijk');
      await button('Transkript einfügen', 'Paste transcript').click();
      const transcript = page.locator('dialog.chat-transcript');
      await transcript.locator('textarea').fill('00:01 Kondensation am Glas.');
      await transcript.locator('form').evaluate(form => {
        const original = FileReader.prototype.readAsDataURL;
        FileReader.prototype.readAsDataURL = function(file) {
          FileReader.prototype.readAsDataURL = original;
          window.finishTranscript = () => original.call(this, file);
        };
        form.requestSubmit();
        form.requestSubmit();
      });
      assert.ok(await transcript.locator('button[type=submit]').isDisabled());
      await page.evaluate(() => window.finishTranscript());
      await transcript.waitFor({state: 'hidden'});
      await page.waitForFunction(() => document.querySelector('.lesson-chat-send')?.disabled === false);
      assert.deepEqual(await files.locator('li .chat-file-name').allTextContents(), ['YouTube-abcdefghijk.txt']);
      await files.locator('summary').click();
      await files.getByRole('button', {name: de ? 'Anhang YouTube-abcdefghijk.txt entfernen' : 'Remove attachment YouTube-abcdefghijk.txt'}).click();
      await field.fill('');
      await shield.focus();
      await page.keyboard.press('Enter');
      await rightsDialog.waitFor();
      if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) await page.screenshot({path: join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, `Rechte-${lang}.png`)});
      assert.equal(await confirmMode.getAttribute('aria-pressed'), 'true');
      assert.equal(await confirmMode.evaluate(element => element === document.activeElement), true);
      await page.keyboard.press('Escape');
      await rightsDialog.waitFor({state: 'hidden'});
      assert.equal(await shield.evaluate(element => element === document.activeElement), true);
      if (workspace) await button('Zur Seitenleiste', 'Back to sidebar').click();
      await settingsEntry.click();
      await rightsDialog.getByText('alpha@example.invalid', {exact: false}).waitFor();
      const review = rightsDialog.getByRole('switch', {name: de ? 'KI-Zusatzprüfung' : 'Additional AI review'});
      assert.equal(await review.count(), 0);
      const reviewButton = composer.getByRole('button', {name:de ? 'Zusatzprüfung' : 'Additional review', exact:true});
      assert.equal(await reviewButton.count(), 0);
      await button('Schließen', 'Close').click();
      await rightsDialog.waitFor({state:'hidden'});
      const row = await composer.locator('.lesson-chat-actions').boundingBox();
      assert.equal(row.height, 48);
      assert.ok(await composer.evaluate(el => el.scrollWidth <= el.clientWidth));
      if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) await composer.screenshot({path:join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, 'Composer-' + lang + '.png')});
      await settingsEntry.click();
      const predictions = rightsDialog.getByRole('switch', {name: de ? 'Eingabevorschläge' : 'Message suggestions'});
      assert.equal(await predictions.getAttribute('aria-checked'), 'true');
      await predictions.click();
      assert.equal(await predictions.getAttribute('aria-checked'), 'false');
      await predictions.click();
      const mediaSwitch = rightsDialog.locator('[data-grant="media"] [role="switch"]');
      await mediaSwitch.waitFor();
      const imagesOnly = rightsDialog.getByRole('switch', {name: de ? 'Nur Bilder automatisch' : 'Automatic images only'});
      assert.equal(await imagesOnly.count(), 0);
      assert.equal(await rightsDialog.locator('[data-grant] select').count(), 0);
      assert.equal(await rightsDialog.getByText(de ? /Restbudget|12 Suchfragen/ : /Budget remaining|12 searches/).count(), 0);
      const searchSwitch = rightsDialog.locator('[data-grant="search"] [role="switch"]');
      assert.equal(await searchSwitch.isChecked(), true);
      assert.equal(await searchSwitch.isEnabled(), true);
      const searchInfo = rightsDialog.locator('[data-grant="search"] .agent-right-help');
      await searchInfo.click();
      await rightsDialog.getByText(de ? /öffentliche Websites bedienen/ : /interact with public websites/).waitFor();
      await searchInfo.click();
      fixture.disableSearchService();
      await rightsDialog.getByText(de ? 'Websuche derzeit nicht verfügbar' : 'Web search currently unavailable').waitFor();
      assert.equal(await searchSwitch.getAttribute('aria-disabled'), 'true');
      const mediaEnabled = await mediaSwitch.isChecked();
      await prepare.click();
      await rightsDialog.getByRole('button', {name: de ? 'Selbstständig vorbereiten' : 'Prepare independently', pressed: true}).waitFor();
      assert.deepEqual(fixture.modes.at(-1), {mode: 'prepare', expectedMode: 'confirm'});
      assert.equal(await mediaSwitch.isChecked(), mediaEnabled);
      const archive = rightsDialog.getByRole('switch', {name: de ? 'Archiv durchsuchen' : 'Search the archive'});
      const edit = rightsDialog.getByRole('switch', {name: de ? 'Unterricht ändern' : 'Edit lessons', exact: true});
      const independent = rightsDialog.getByRole('switch', {name: de ? 'Ohne Rückfrage ändern' : 'Edit without asking'});
      assert.equal(await archive.isChecked(), true);
      assert.equal(await independent.isChecked(), true);
      assert.equal(await edit.isChecked(), true);
      const capture = async name => {
        if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) await rightsDialog.screenshot({animations: 'disabled', path: join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, name + '-' + lang + '.png')});
      };
      await capture('Prepare');
      await mediaSwitch.click();
      await rightsDialog.locator('[data-grant="media"] [role="switch"][aria-checked="false"]').waitFor();
      await prepare.click();
      assert.equal(await mediaSwitch.isChecked(), false);
      assert.equal(await imagesOnly.isChecked(), false);
      fixture.imagesOnly();
      await rightsDialog.locator('[data-grant="image"] [aria-checked="true"]').waitFor();
      assert.equal(await mediaSwitch.count(), 0);
      await imagesOnly.click();
      await rightsDialog.locator('[data-grant="image"] [aria-checked="false"]').waitFor();
      await page.mouse.move(0, 0);
      if (de) await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
      await capture('Rechte-final');
      if (de) await page.evaluate(() => document.documentElement.dataset.theme = 'light');
      const info = rightsDialog.getByRole('button', {name: de ? 'Info zu Archiv durchsuchen' : 'About Search the archive'});
      await info.press('Enter');
      await rightsDialog.getByText(de ? /gesamte lokale Archiv/ : /entire local archive/).waitFor();
      await info.click();
      assert.equal(await info.getAttribute('aria-expanded'), 'false');
      await archive.click();
      await rightsDialog.getByRole('switch', {name: de ? 'Archiv durchsuchen' : 'Search the archive', checked: false}).waitFor();
      await rightsDialog.getByText(de ? 'Manuell' : 'Manual', {exact: true}).waitFor();
      assert.equal(await independent.isChecked(), true);
      await capture('Manual');
      await prepare.click();
      assert.equal(await archive.isChecked(), false);
      assert.equal(fixture.modes.length, 1);
      await independent.click();
      await rightsDialog.getByRole('switch', {name: de ? 'Ohne Rückfrage ändern' : 'Edit without asking', checked: false}).waitFor();
      assert.equal(fixture.modes.at(-1).mode, 'confirm');
      await independent.click();
      await rightsDialog.getByRole('switch', {name: de ? 'Ohne Rückfrage ändern' : 'Edit without asking', checked: true}).waitFor();
      await prepare.click();
      const viewport = page.viewportSize();
      await page.setViewportSize({width: 340, height: 640});
      assert.ok(await rightsDialog.evaluate(el => el.scrollWidth <= el.clientWidth));
      await capture('Narrow');
      await page.setViewportSize(viewport);
      await button('Schließen', 'Close').click();
      await rightsDialog.waitFor({state: 'hidden'});
      assert.equal(await settingsEntry.evaluate(element => element === document.activeElement), true);
      await page.locator('.agent-rights-shield[data-mode="prepare"]').waitFor();
      assert.equal(await page.locator('.lesson-chat-canvas-grant').count(), 0);
      if (process.argv.includes('--permissions')) {
        console.log(engine.name() + ' · Agent rights, simple switches and narrow layout verified.');
        continue;
      }
      await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.setAttribute('data-native-chat-dictation', '');
        document.dispatchEvent(new Event('tafelraum:native-chat-dictation-ready'));
      }));
      await page.reload();
      await page.locator('.agent-rights-shield[data-mode="prepare"]').waitFor();
      await shield.click();
      await draftMode.click();
      await page.locator('.agent-rights-shield[data-mode="draft"]').waitFor();
      await shield.click();
      await button('Alle Agentenrechte', 'All agent permissions').click();
      await rightsDialog.getByRole('button', {name: de ? 'Nur entwerfen' : 'Draft only', pressed: true}).waitFor();
      assert.equal(await page.locator('.lesson-chat-canvas-grant').count(), 0);
      assert.equal(await edit.isChecked(), false);
      assert.equal(await independent.getAttribute('aria-disabled'), 'true');
      await confirmMode.click();
      await rightsDialog.getByRole('button', {name: de ? 'Vor Änderungen fragen' : 'Ask before changes', pressed: true}).waitFor();
      await button('Schließen', 'Close').click();
      await rightsDialog.waitFor({state: 'hidden'});

      await page.locator('.agent-rights-shield:focus').waitFor();
      if (workspace) await page.locator('.lesson-chat-panel[data-workspace]').waitFor();
      assert.equal(await page.getByText('Versuch abgeglichen.').count(), 0);
      await menu.focus();
      await page.keyboard.press('Enter');
      await rename.waitFor();
      assert.equal(await button('Neues Gespräch', 'New conversation').count(), 1);
      assert.equal(await page.locator('.lesson-chat-menu').getByRole('button',
        {name: de ? 'Neues Gespräch' : 'New conversation'}).count(), workspace ? 0 : 1);
      await trash.waitFor();
      const bounds = await trash.boundingBox();
      assert(bounds && bounds.height >= 48 && bounds.width >= 48);
      assert(bounds.x + bounds.width <= page.viewportSize().width);
      assert.equal(await rename.evaluate(el => document.activeElement === el), true);
      await page.keyboard.press(engine === webkit ? 'Alt+Shift+Tab' : 'Shift+Tab');
      assert.equal(await menu.evaluate(el => document.activeElement === el), true);
      await page.keyboard.press('ArrowUp');
      assert.equal(await trash.evaluate(el => document.activeElement === el), true);
      await page.keyboard.press('ArrowDown');
      assert.equal(await rename.evaluate(el => document.activeElement === el), true);
      await page.keyboard.press('End');
      assert.equal(await trash.evaluate(el => document.activeElement === el), true);
      await page.keyboard.press('Escape');
      assert.equal(await menu.evaluate(el => document.activeElement === el), true);
      assert.equal(await trash.isVisible(), false);
      if (process.env.TAFELRAUM_CHAT_SCREENSHOTS && workspace) {
        const screenshots = process.env.TAFELRAUM_CHAT_SCREENSHOTS;
        await page.screenshot({path: join(screenshots, 'Gespräch-im-Browser.png')});
        await menu.click();
        await page.screenshot({path: join(screenshots, 'Menü-im-Browser.png')});
        await menu.click();
      }

      await menu.click();
      await rename.click();
      const title = page.getByRole('textbox', {name: de ? 'Gesprächstitel' : 'Conversation title'});
      assert.equal(await title.evaluate(el => document.activeElement === el), true);
      // A status change supersedes the revision captured by the rename form.
      await menu.click();
      await button('Archivieren', 'Archive').click();
      await menu.click();
      await restore.waitFor();
      assert.equal(await title.count(), 0, 'An obsolete rename form must not survive archiving');
      await restore.click();
      await menu.click();
      await button('Archivieren', 'Archive').waitFor();
      await rename.click();
      await title.fill('Taupunkt am Glas');
      const saving = await holdChatRoute(page, 'conversation', () => title.press('Enter'));
      assert.equal(saving.request().postDataJSON().op, 'rename');
      await page.keyboard.type('!');
      assert.equal(await title.inputValue(), 'Taupunkt am Glas', 'Do not accept edits that the pending save will discard');
      await saving.fallback();
      await page.getByRole('heading', {name: 'Taupunkt am Glas', exact: true}).waitFor();
      assert.equal(await menu.evaluate(el => document.activeElement === el), true);

      async function select(title) {
        if (!workspace) {
          await button('Gespräche öffnen', 'Open conversations').click();
          assert.equal(await page.locator('.lesson-chat-history').count(), 0);
          assert.equal(await page.locator('.lesson-chat-header h2').innerText(), de ? 'Unterrichtsassistent' : 'Teaching assistant');
        }
        await page.locator('.lesson-chat-overview').getByRole('button', {name: title, exact: false}).click();
        await page.getByRole('heading', {name: title, exact: true}).waitFor();
      }
      const message = page.getByRole('textbox', {name: de ? 'Nachricht' : 'Message'});
      await message.fill('Nicht gesendeter Entwurf.');
      if (!workspace) await button('Gespräche öffnen', 'Open conversations').click();
      const overview = page.locator('.lesson-chat-overview');
      const oldRow = overview.locator('[data-conversation-id="older"]');
      const currentRow = overview.locator('[data-conversation-id="current"]');
      const rowMenu = overview.getByRole('menu');
      await oldRow.click({button: 'right'});
      await rowMenu.waitFor();
      const rowBounds = await rowMenu.boundingBox();
      assert.ok(rowBounds.x >= 0 && rowBounds.x + rowBounds.width <= page.viewportSize().width);
      const captureRow = async name => {
        if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) await page.screenshot({
          path: join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, name + '-' + lang + '.png')});
      };
      await captureRow('Kontextmenü');
      await rowMenu.getByRole('menuitem', {name: de ? 'Umbenennen' : 'Rename'}).click();
      await title.fill('Taupunkt und Kondensation');
      await captureRow('Umbenennen');
      const actions = overview.locator('.lesson-chat-rename button');
      assert.deepEqual(await actions.allTextContents(), ['', '']);
      await actions.first().locator('svg.lucide-check').waitFor();
      await actions.last().locator('svg.lucide-x').waitFor();
      await overview.getByRole('button', {name: de ? 'Speichern' : 'Save', exact: true}).click();
      await oldRow.getByText('Taupunkt und Kondensation').waitFor();
      assert.equal(await currentRow.getAttribute('aria-current'), 'true');
      await oldRow.press('Shift+F10');
      await page.keyboard.press('Escape');
      assert.ok(await oldRow.evaluate(node => document.activeElement === node));
      const from = await oldRow.boundingBox();
      const to = await currentRow.boundingBox();
      await page.mouse.move(from.x + 30, from.y + 24);
      await page.mouse.down();
      await page.mouse.move(to.x + 30, to.y + 10, {steps: 12});
      await overview.locator('[data-drop-position="before"]').waitFor();
      await captureRow('Sortieren');
      await page.mouse.up();
      await overview.locator('li:first-child > [data-conversation-id="older"]').waitFor();
      await oldRow.press('Alt+ArrowDown');
      await overview.locator('li:first-child > [data-conversation-id="current"]').waitFor();
      await oldRow.click({button:'right'});
      await rowMenu.getByRole('menuitem', {name: de ? 'In den Papierkorb' : 'Move to bin'}).click();
      await overview.locator('.lesson-chat-trash summary').click();
      await oldRow.click({button:'right'});
      await rowMenu.getByRole('menuitem', {name: de ? 'Wiederherstellen' : 'Restore'}).click();
      await overview.locator('[data-status="archived"]').waitFor();
      assert.equal(await currentRow.getAttribute('aria-current'), 'true');
      await oldRow.click();
      await page.getByRole('heading', {name: 'Taupunkt und Kondensation', exact:true}).waitFor();
      await select('Taupunkt am Glas');
      assert.equal(await message.inputValue(), 'Nicht gesendeter Entwurf.');
      await page.reload();
      await message.waitFor();
      assert.equal(await message.inputValue(), 'Nicht gesendeter Entwurf.');
      await select('Taupunkt und Kondensation');
      await menu.click();
      await restore.click();
      const legacy = page.locator('.lesson-chat-legacy');
      const openLegacy = async () => {
        await menu.click();
        await button('Alte Beiträge freigeben', 'Share older exchanges').click();
      };
      await openLegacy();
      const consent = legacy.getByRole('checkbox');
      await consent.check();
      await legacy.getByText('alpha@example.invalid', {exact: false}).waitFor();
      await message.fill('Erkläre das noch einmal.');
      await Promise.all([
        page.waitForResponse(response => response.url().endsWith('/_agent-experiment/turn')),
        button('Senden', 'Send').click(),
      ]);
      assert.equal('canvasRevision' in fixture.turns.at(-1), false);
      assert.equal(fixture.turns.at(-1).keep, false);
      assert.equal(fixture.turns.at(-1).reviewAllowed, undefined);
      assert.equal(fixture.turns.at(-1).review, undefined);
      assert.deepEqual(fixture.turns.at(-1)?.recall, [0]);
      assert.equal(fixture.turns.at(-1)?.legacyRecallConfirmed, true);
      await message.fill('Zeige mir ein Beispiel.');
      await Promise.all([
        page.waitForResponse(response => response.url().endsWith('/_agent-experiment/turn')),
        button('Senden', 'Send').click(),
      ]);
      assert.equal('canvasRevision' in fixture.turns.at(-1), false);
      assert.equal(fixture.turns.at(-1).reviewAllowed, undefined);
      assert.equal(fixture.turns.at(-1).review, undefined);
      assert.equal('legacyRecallConfirmed' in fixture.turns.at(-1), false);
      assert.equal('recall' in fixture.turns.at(-1), false);

      const suggested = page.locator('textarea[data-suggestion]');
      await suggested.waitFor();
      if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) await composer.screenshot({
        path: join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, 'Vorschlag-' + lang + '.png')});
      assert.equal(await message.inputValue(), '');
      assert.equal(await button('Senden', 'Send').isDisabled(), true);
      await message.focus();
      await page.keyboard.down('Enter');
      await page.keyboard.down('Enter');
      await page.keyboard.up('Enter');
      assert.equal(await message.inputValue(), 'Erstelle eine Musterlösung mit Rechenweg.');
      assert.equal(fixture.turns.length, 2);
      await Promise.all([
        page.waitForResponse(response => response.url().endsWith('/_agent-experiment/turn')),
        message.press('Enter'),
      ]);
      assert.equal(fixture.turns.at(-1).text, 'Erstelle eine Musterlösung mit Rechenweg.');
      await suggested.waitFor();
      fixture.revokeSource();
      await suggested.waitFor({state: 'detached'});
      // A stale poll cannot reinstate a withdrawn placeholder or request another sample.
      fixture.replayEligibility();
      const statePoll = () => page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/_agent-experiment/state'));
      await statePoll();
      await statePoll();
      assert.equal(await suggested.count(), 0);
      await message.press('Enter');
      assert.equal(await message.inputValue(), '');
      assert.equal(fixture.turns.length, 3);
      await message.fill('Neue Frage');
      await message.press('Enter');
      await suggested.waitFor();
      await message.press('Shift+Enter');
      assert.equal(await message.inputValue(), '\n');
      await message.fill('Eigene Nachricht');
      await message.fill('');
      assert.equal(await suggested.count(), 0);

      if (!await consent.isVisible()) await openLegacy();
      await consent.check();
      fixture.connectOtherAccount();
      await consent.waitFor({state: 'hidden'});
      await openLegacy();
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

      fixture.addTables();
      const tables = page.locator('[data-exchange="tables"] .chat-table');
      await tables.first().waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll('.chat-table')].every(node => node.dataset.width));
      assert.equal(await tables.first().evaluate(box => box.classList.contains('stacked')), !workspace);
      assert.equal(await tables.first().getByRole('columnheader').count(), 4);
      assert.equal(await tables.first().getByRole('cell').count(), 8);
      assert.equal(await tables.first().locator('.chat-cell-label:visible').count(), workspace ? 0 : 8);
      if (workspace) {
        await button('Zur Seitenleiste', 'Back to sidebar').click();
        await page.locator('.lesson-chat-panel').evaluate(panel => panel.style.width = '364px');
        await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
        await captureComposer('Seitenleiste');
      }
      await tables.first().locator('.chat-cell-label').first().waitFor({state:'visible'});
      assert.equal(await tables.last().getAttribute('tabindex'), '0');
      assert.equal(await tables.first().locator('.chat-cell-label').count(), 8);
      fixture.addEffects();
      await page.getByText(de ? 'Ausgang unklar: Präsentationsausschnitt' : 'Outcome unknown: Presentation clip', {exact: true}).waitFor();
      assert.equal(await page.getByText(/Material auf der Tafel platziert|Material placed on the board/).count(), 0);
      assert.equal(await page.getByRole('button', {name: 'Begleitdatei.pdf', exact: true}).count(), 1);
      await page.getByRole('button', {name: 'Begleitdatei.pdf', exact: true}).click();
      await page.waitForFunction(() => window.openedReference?.path === 'material');
      assert.equal(await page.getByRole('button', {name: de ? 'Rückgängig' : 'Undo', exact: true}).count(), 0);
      assert.equal(await page.getByText(/Quellen anzeigen|Show sources/).count(), 0);
      await page.context().route('**/interactive/sheet/aufgabe.html*', route => route.fulfill({
        contentType: 'text/html', body: '<!doctype html><label>Beobachtung<textarea></textarea></label>',
      }));
      for (const count of [1, 2]) {
        fixture.addPreviews(count);
        const row = page.locator('.lesson-chat-references').last();
        await page.waitForFunction(count => document.querySelectorAll('.lesson-chat-references:last-of-type .chat-preview').length === (count === 1 ? 1 : 3), count);
        await row.scrollIntoViewIfNeeded();
        await row.locator('iframe').waitFor();
        const sizes = await row.locator('.chat-preview').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect()));
        assert.equal(sizes.length, count);
        assert.ok(sizes.every(rect => Math.abs(rect.y - sizes[0].y) < 1 && Math.abs(rect.height - sizes[0].height) < 1));
        await page.mouse.move(5, 5);
        if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) await row.screenshot({path: join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, 'Reihe-' + count + '-' + lang + '.png')});
      }
      fixture.addPreviews();
      const sheet = button('Testblatt im Browser öffnen', 'Open Testblatt in browser');
      await sheet.locator('iframe').waitFor({state: 'visible'});
      const web = page.locator('.lesson-chat-web-sources a');
      assert.equal(await web.count(), 1);
      assert.equal(await web.getAttribute('href'), 'https://example.org/tau');
      await web.evaluate(link => {
        getSelection().selectAllChildren(link);
        document.addEventListener('copy', event => {
          window.selectedForCopy = !event.defaultPrevented && getSelection().toString().trim();
          event.preventDefault();
        }, {once: true});
      });
      await page.keyboard.press('ControlOrMeta+c');
      assert.equal(await page.evaluate(() => window.selectedForCopy), 'example.org');
      await page.evaluate(() => getSelection().removeAllRanges());
      assert.equal(await page.locator('.lesson-chat-exchange details').count(), 0);
      await sheet.hover();
      assert.ok(await sheet.evaluate(button => {
        const rect = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      }), 'the archive shortcut leaves the centre of the sheet clickable');
      const sheetPopup = page.waitForEvent('popup');
      await sheet.click();
      const sheetPage = await sheetPopup;
      await sheetPage.getByRole('textbox').fill('Tropfen');
      assert.match(sheetPage.url(), /materials\/interactive\/sheet\/aufgabe.html\?chat-preview=1/);
      await sheetPage.close();
      assert.equal(await page.getByText('Testblatt', {exact: true}).count(), 0);
      const cloud = button('Wolke vergrößern', 'Enlarge Wolke').last();
      await cloud.click();
      await page.locator('.chat-image-dialog[open] img').evaluate(image => image.decode());
      await page.keyboard.press('Escape');
      const rain = button('Wassertropfen im Browser öffnen', 'Open Wassertropfen in browser').last();
      await rain.scrollIntoViewIfNeeded();
      await rain.locator('iframe').waitFor({state: 'visible'});
      await page.mouse.move(10, 10);
      await field.focus();
      const cloudBox = await cloud.boundingBox();
      const sheetBox = await sheet.boundingBox();
      for (const media of [sheet, sheet.locator('.lesson-material-preview-content'), cloud, cloud.locator('img'), rain]) {
        assert.equal(await media.evaluate(node => getComputedStyle(node).borderRadius), '6px');
      }
      const bitmap = await cloud.locator('img').boundingBox();
      assert.ok(Math.abs(bitmap.width - cloudBox.width) < 1 && Math.abs(bitmap.height * 2 - bitmap.width) < 1);
      assert.ok(Math.abs(bitmap.y + bitmap.height / 2 - cloudBox.y - cloudBox.height / 2) < 1);
      const rainBox = await rain.boundingBox();
      assert.ok(Math.abs(sheetBox.width - sheetBox.height * 210 / 297) < 1);
      assert.ok(Math.abs(cloudBox.x - sheetBox.x - sheetBox.width - 8) < 1);
      assert.ok(cloudBox.width <= 176 && rainBox.width <= 176 && Math.abs(cloudBox.y - sheetBox.y) <= 1);
      assert.ok([sheetBox, rainBox].every(rect => Math.abs(rect.height - cloudBox.height) < 1 && Math.abs(rect.y - cloudBox.y) < 1));
      assert.equal(await page.getByText('Wolke', {exact: true}).count(), 0);
      if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) await page.locator('.lesson-chat-panel').screenshot({
        path: join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, 'Chat-' + lang + '.png')});
      if (workspace) {
        const heading = page.locator('.lesson-chat-title bdi');
        assert.ok((await heading.boundingBox()).height <= 26, 'the heading fits one line at standard width');
      }
      const popup = page.waitForEvent('popup');
      await rain.click();
      const opened = await popup;
      assert.match(opened.url(), /materials\/interactive\/rain\/index.html\?chat-preview=1/);
      await opened.close();
      if (workspace) {
        await page.locator('.lesson-chat-panel').evaluate(panel => panel.style.removeProperty('width'));
        await button('Arbeitsbereich öffnen', 'Open assistant workspace').click();
        const results = page.locator('.lesson-chat-exchange').last();
        await results.scrollIntoViewIfNeeded();
        await page.mouse.move(5, 5);
        const tiles = await results.locator('.chat-preview').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect()));
        assert.equal(tiles.length, 3);
        assert.ok(tiles.every(rect => rect.width <= 304 && Math.abs(rect.y - tiles[0].y) <= 1 && Math.abs(rect.height - tiles[0].height) <= 1));
        if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) await results.screenshot({path: join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, 'Vollansicht.png')});
        await button('Zur Seitenleiste', 'Back to sidebar').click();
      }
      fixture.addMixedPreviews();
      const mixed = page.locator('[data-exchange="mixed"]');
      await mixed.scrollIntoViewIfNeeded();
      await mixed.locator('iframe').waitFor();
      await mixed.locator('.chat-preview img[src$="cloud.png"]').evaluate(image => image.decode());
      const badge = mixed.locator('.chat-canvas-check').first();
      await badge.waitFor();
      assert.equal(await mixed.locator('.chat-canvas-check').count(), 2);
      await page.mouse.move(5, 5);
      const shortcut = mixed.locator('.chat-locate').first();
      const shown = () => shortcut.evaluate(node => getComputedStyle(node).opacity);
      assert.equal(await shown(), await page.evaluate(() => matchMedia('(any-pointer: coarse), (hover: none)').matches) ? '1' : '0');
      await shortcut.focus();
      assert.equal(await shown(), '1');
      await shortcut.press('Enter');
      await page.waitForFunction(() => window.openedReference?.path === 'cloud-copy.png');
      const markBounds = await badge.boundingBox();
      const pagePreview = mixed.locator('.chat-preview').last();
      await pagePreview.hover();
      assert.equal(await mixed.locator('.chat-locate').last().evaluate(node => getComputedStyle(node).opacity), '1');
      assert.ok(markBounds.width <= 18);
      const pageMark = await pagePreview.locator('.chat-canvas-check').boundingBox();
      const arrow = await mixed.locator('.chat-locate svg').last().boundingBox();
      const [picture, paper] = await mixed.locator('.chat-preview').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect()));
      assert.ok(Math.abs(pageMark.x + pageMark.width - paper.right) < 6);
      assert.ok(Math.abs(arrow.x + arrow.width - paper.right) < 6);
      assert.ok(Math.abs(markBounds.x + markBounds.width - picture.right) < 6 && Math.abs(markBounds.y - picture.y) < 6);
      assert.ok(Math.abs(picture.y - paper.y) < 1 && Math.abs(picture.height - paper.height) < 1);
      assert.ok(Math.abs(picture.right + 8 - paper.left) < 1 && Math.abs(paper.width - paper.height * 210 / 297) < 1);
      if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) {
        await mixed.screenshot({path: join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, 'Bild-Blatt-' + lang + '.png')});
      }
      await page.evaluate(() => window.setPaths([]));
      await mixed.locator('.chat-canvas-check').first().waitFor({state: 'detached'});
      await page.evaluate(() => window.setPaths(['basis/cloud-copy.png', 'basis/cloud.png']));
      await mixed.locator('.chat-canvas-check').waitFor();
      await mixed.locator('.chat-locate').first().press('Enter');
      await page.waitForFunction(() => window.openedReference?.path === 'cloud.png');
      fixture.addArchivedImage();
      const adopted = page.locator('[data-exchange="adopted-image"]');
      await adopted.scrollIntoViewIfNeeded();
      await adopted.locator('.chat-adopted-references .chat-preview img').evaluate(image => image.decode());
      assert.equal(await adopted.locator('.chat-generated-image').count(), 0);
      assert.doesNotMatch(await adopted.innerText(), /Erzeugt:|Generated:|Vorschau nicht verfügbar|Preview unavailable/);
      if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) await adopted.screenshot({
        path: join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, 'Archivbild-' + lang + '.png')});
      fixture.lockMode();
      await page.locator('.agent-rights-shield[data-mode="locked"]').waitFor();
      assert.equal(await page.locator('.lesson-chat-canvas-grant').count(), 0);
      const progress = page.locator('.lesson-chat-progress');
      assert.equal(await progress.count(), 0);
      fixture.prepareOffscreenQuestion();
      fixture.startTurn();
      await page.getByText('Weiterarbeiten?').waitFor();
      await progress.waitFor();
      const generic = de ? 'Auftrag läuft …' : 'Task running…';
      assert.equal(await progress.innerText(), generic);
      assert.equal(await page.locator('.chat-activity summary').count(), 0);
      const creating = de ? 'Arbeitsblatt wird erstellt …' : 'Creating worksheet…';
      const steps = [{kind: 'read', status: 'ended'}, {kind: 'worksheet', status: 'running'}];
      fixture.setActivities(steps);
      const generating = page.locator('.lesson-chat-exchange [data-generating="worksheet"]');
      const tile = generating.locator('.chat-preview [data-kind="worksheet"]');
      await tile.waitFor();
      assert.ok((await tile.boundingBox()).height >= 100);
      assert.equal(await generating.locator('button, a, img, iframe, [draggable=true]').count(), 0);
      const activity = page.locator('.chat-activity');
      const summary = activity.locator('summary');
      assert.equal(await summary.innerText(), creating);
      assert.equal(await progress.count(), 1);
      assert.equal(await summary.locator('[role=status]').count(), 1);
      assert.equal(await generating.locator('.chat-result-title').count(), 0);
      assert.equal(await tile.evaluate(node => getComputedStyle(node).borderRadius), '6px');
      const frame = await tile.boundingBox();
      const line = await progress.boundingBox();
      assert.ok(Math.abs(frame.x - line.x) < 1, 'Worksheet and progress start on the same margin');
      assert.ok(line.y >= frame.y + frame.height && line.y - frame.y - frame.height <= 18);
      const height = (await summary.boundingBox()).height;
      await summary.press('Enter');
      await activity.locator('li').last().waitFor();
      assert.equal(await activity.locator('li').count(), 2);
      if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) await activity.screenshot({
        path: join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, 'Activity-' + lang + '.png'),
      });
      const checked = [steps[0], {kind: 'worksheet', status: 'ended'}];
      fixture.setActivities([...checked, {kind: 'proof', status: 'running'}]);
      await summary.getByText(de ? 'Druckansicht wird geprüft …' : 'Checking print preview…').waitFor();
      assert.equal(await activity.locator('li:visible').count(), 3);
      assert.equal((await summary.boundingBox()).height, height);
      assert.ok(await summary.evaluate(node => document.activeElement === node));
      await summary.press('Space');
      fixture.setActivities([...checked, {kind: 'proof', status: 'failed'}]);
      await summary.getByText(generic).waitFor();
      assert.equal(await activity.locator('li:visible').count(), 0);
      await summary.press('Enter');
      await activity.getByText(de ? 'Fehlgeschlagen' : 'Failed').waitFor();
      await summary.press('Enter');
      fixture.setActivities([...checked, {kind: 'interactive', status: 'running'}], ['worksheet', 'interactive']);
      const exercise = generating.locator('.chat-preview [data-kind="interactive"]');
      await exercise.waitFor();
      const retained = await tile.boundingBox();
      assert.ok(Math.abs(retained.x - frame.x) < 1, 'Adding HTML keeps the worksheet on the text margin');
      assert.ok((await exercise.boundingBox()).x >= retained.x + retained.width);
      assert.equal(await progress.count(), 1);
      assert.equal(await generating.locator('button, a, img, iframe, [draggable=true]').count(), 0);
      fixture.setActivities(steps);
      await summary.getByText(creating).waitFor();
      assert.equal(await progress.evaluate(node => getComputedStyle(node).animationName), 'agent-activity-shimmer');
      if (process.env.TAFELRAUM_CHAT_SCREENSHOTS) {
        await progress.evaluate(node => {
          const animation = node.getAnimations()[0];
          animation.pause();
          animation.currentTime = 972;
        });
        await progress.locator('..').screenshot({path: join(process.env.TAFELRAUM_CHAT_SCREENSHOTS, 'Fortschritt-' + lang + '.png')});
      }
      await page.emulateMedia({reducedMotion: 'reduce'});
      // Theme transitions settle on the next paint when motion preferences change.
      await page.waitForFunction(() => {
        const node = document.querySelector('.lesson-chat-progress');
        const style = getComputedStyle(node);
        return style.animationName === 'none' && style.color === getComputedStyle(node.parentElement).color;
      });
      await page.emulateMedia({reducedMotion: 'no-preference'});
      await menu.click();
      assert.equal(await button('Archivieren', 'Archive').isDisabled(), true);
      await page.keyboard.press('Escape');
      const steer = page.getByRole('textbox', {name: de ? 'Hinweis an den laufenden Auftrag' : 'Guide the current task', exact: true});
      await steer.fill('Bitte kürzer.');
      await button('Hinweis senden', 'Send guidance').click();
      await page.locator('.chat-live-notes').getByText('Bitte kürzer.', {exact: true}).waitFor();
      assert.equal(await steer.inputValue(), '');
      assert.equal(fixture.guidance.at(-1).text, 'Bitte kürzer.');
      assert.equal(fixture.turns.length, 4);
      await button('Auftrag abbrechen', 'Stop task').waitFor();
      fixture.rejectSteer();
      await steer.fill('Das als Folgeauftrag behalten.');
      await button('Hinweis senden', 'Send guidance').click();
      await page.locator('.lesson-chat-steering-retained').getByText('Das als Folgeauftrag behalten.', {exact: true}).waitFor();
      assert.equal(await message.inputValue(), 'Nicht gesendeter Entwurf.');
      assert.equal(await progress.count(), 0);
      assert.equal(await activity.count(), 0);
      assert.equal(await generating.count(), 0);
      await message.fill('');
      await button('Als Folgenachricht verwenden', 'Use as a follow-up').click();
      assert.equal(await message.inputValue(), 'Das als Folgeauftrag behalten.');
      assert.equal(fixture.guidance.length, 2);
      assert.equal(fixture.turns.length, 4);
      fixture.startTurn();
      await steer.waitFor();
      await steer.fill('Bitte mit einer Auswertung.');
      await button('Gespräche öffnen', 'Open conversations').click();
      await page.locator('.lesson-chat-overview').getByRole('button', {name: /Testgespräch ohne Auftrag/}).click();
      await page.getByRole('heading', {name: 'Testgespräch ohne Auftrag', exact: true}).waitFor();
      assert.equal(await progress.count(), 0);
      assert.equal(await activity.count(), 0);
      const needsReply = button('Antwort nötig', 'Reply needed');
      fixture.askQuestion();
      await needsReply.click();
      const requestCard = page.locator('#lesson-chat-current-request');
      await page.waitForFunction(() => document.activeElement?.id === 'lesson-chat-current-request');
      assert.equal(await progress.count(), 0);
      assert.equal(await activity.count(), 0);
      assert.equal(await steer.inputValue(), 'Bitte mit einer Auswertung.');
      await needsReply.waitFor({state: 'hidden'});
      const history = page.locator('.lesson-chat-scroll');
      await history.evaluate(node => { node.scrollTop = 0; });
      await needsReply.waitFor();
      assert.equal(await history.evaluate(node => node.scrollTop), 0);
      await needsReply.press('Enter');
      await needsReply.waitFor({state: 'hidden'});
      assert.equal(await requestCard.evaluate(node => document.activeElement === node), true);
      const partialAnswer = requestCard.locator('input[name="dauer"]');
      await partialAnswer.fill('Zehn Minuten.');
      const answerRoute = await holdChatRoute(page, 'answer', () => requestCard.locator('button[type="submit"]').click());
      assert.deepEqual(answerRoute.request().postDataJSON().value, {dauer: 'Zehn Minuten.'});
      await button('Gespräche öffnen', 'Open conversations').click();
      await page.locator('.lesson-chat-overview').getByRole('button', {name: /Testgespräch ohne Auftrag/}).click();
      await page.getByRole('heading', {name: 'Testgespräch ohne Auftrag', exact: true}).waitFor();
      assert.equal(await partialAnswer.count(), 0);
      await needsReply.click();
      assert.equal(await partialAnswer.inputValue(), 'Zehn Minuten.');
      assert.ok(await partialAnswer.isDisabled(), 'Switching back must not allow a duplicate answer while submission is pending');
      await answerRoute.fulfill({status: 409, json: {error: 'Synthetischer Antwortfehler'}});
      await requestCard.getByRole('alert').waitFor();
      assert.ok(await partialAnswer.isEnabled());
      assert.equal(await partialAnswer.inputValue(), 'Zehn Minuten.');
      fixture.askQuestion('next-clarification', 'Wie lange dauert die Auswertung?');
      await requestCard.getByText('Wie lange dauert die Auswertung?').waitFor();
      assert.equal(await page.getByText('Synthetischer Antwortfehler').count(), 0);
      assert.equal(await partialAnswer.inputValue(), '', 'another question must not inherit the previous answer');
      fixture.askMedia({kind: 'speech', dialogue: true, voice: 'marin', direction: 'Surprised', segments: [
        'Six?', {voice: 'cedar', direction: 'Reassuring', text: 'Yes, six.'},
      ]});
      const preview = page.locator('.lesson-chat-media-text');
      await preview.getByText(/Reassuring/).waitFor();
      assert.deepEqual(await preview.locator('strong').allTextContents(), ['marin', 'cedar']);
      assert.match(await preview.textContent(), /Surprised/);
      assert.match(await page.locator('.lesson-chat-media-request').textContent(), /zusätzliche Kosten|cost extra/);
      fixture.askMedia({kind: 'speech', dialogue: true, dialogueContext: 'text', voice: 'halo',
        segments: ['When?', {voice: 'vesper', text: 'Ten forty.'}]});
      await preview.getByText('Ten forty.').waitFor();
      assert.match(await page.locator('.lesson-chat-media-request').textContent(), /vorherige Dialogtext|previous line/);
      fixture.askMedia({kind: 'image', prompt: 'Suitcase', size: '1536x1024', references: [{path: 'station.png'}]});
      await preview.getByText(/station.png/).waitFor();
      assert.match(await page.locator('.lesson-chat-media-request').textContent(), /ChatGPT/);
      assert.doesNotMatch(await page.locator('.lesson-chat-media-request').textContent(), /API[- ]/);
      const stop = button('Auftrag abbrechen', 'Stop task');
      await stop.click();
      await requestCard.waitFor({state: 'hidden'});
      assert.equal(await stop.getAttribute('aria-disabled'), 'true');
      assert.equal(await page.locator('.lesson-chat-stopping').count(), 1);
      assert.equal(await progress.count(), 0);
      assert.equal(await activity.count(), 0);
      await stop.press('Enter');
      assert.deepEqual(fixture.interrupts, [{conversationId: 'current', turnId: 'ongoing'}]);
      assert.deepEqual(issues, []);
      console.log(engine.name(), lang, workspace ? 'workspace' : '280px sidebar', 'passed');
    } finally { await browser.close(); }
  }
} finally {
  await server.close();
  await rm(cacheDir, {recursive: true, force: true});
}
