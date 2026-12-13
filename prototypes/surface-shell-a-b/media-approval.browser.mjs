// Run explicitly with Node. The browser uses the actual chat panel and host
// approval. The native peer, archive and media provider are synthetic.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PassThrough} from 'node:stream';
import {fileURLToPath} from 'node:url';
import react from '@vitejs/plugin-react';
import {chromium, webkit} from 'playwright';
import {build} from 'vite';
import {waveHeader} from '../../scripts/lesson-audio.mjs';
import {createLiveTurn} from '../../experiments/agent-integration/live-turn.mjs';
import {approveMedia} from '../../experiments/agent-integration/media-approval.mjs';
import {createTeacherApprovalPipe} from './ai-settings-extension.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = await mkdtemp(join(tmpdir(), 'media-approval-browser-'));
const syntheticKey = 'sk-synthetic_native_browser_media_key';
const input = new PassThrough();
const output = new PassThrough();
const approval = createTeacherApprovalPipe(input, output);
const conversationId = randomUUID();
const connectionId = randomUUID();
const previewId = randomUUID();
const speechId = randomUUID();
const offeredSpeechId = randomUUID();
const uncertainId = randomUUID();
const samples = Buffer.alloc(2400);
const wav = Buffer.concat([waveHeader(24000, samples.length), samples]).toString('base64');
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0ioAAAAASUVORK5CYII=';
const image = {kind: 'image', size: '1536x1024', prompt: 'Ein Blatt.\nZeige <em>die Adern</em> und den Schatten.'};
const speech = {kind: 'speech', voice: 'marin', segments: [
  'Erster Abschnitt.\nDanach folgt die Gegenprobe.', 'Prüfe  zwei Leerzeichen.', 'Dritter Abschnitt.',
]};
let turn, outcome, grant, alter, page, lastAnswer, previewRequests = 0, credentialReplies = 0;
const errors = [];

output.on('data', async value => {
  const [command, challenge, id, digest, protocol, ...extra] = value.toString().trim().split(' ');
  try {
    assert.equal(command, 'TAFELRAUM_AI_CHECK');
    assert.equal(protocol, 'media-v1');
    assert.deepEqual(extra, []);
    // A native check can arrive after the local HTTP acknowledgement.
    await new Promise(resolve => setTimeout(resolve, 300));
    const valid = await page.evaluate(({id, digest, protocol}) => {
      if (window !== window.top || location.pathname !== '/' || !document.hasFocus()
        || !navigator.userActivation.isActive) return false;
      const consume = window.tafelraumConsumeTeacherAiAction;
      const accepted = consume?.(id, digest, protocol) === true;
      if (consume?.(id, digest, protocol) === true) throw Error('Repeated approval');
      return accepted;
    }, {id, digest, protocol});
    if (valid) {
      input.write('TAFELRAUM_AI_REPLY ' + challenge + ' approved\n');
      // Keychain can take longer than the action slot after the click was consumed.
      await new Promise(resolve => setTimeout(resolve, 3200));
      if (await page.evaluate(() => document.hasFocus())) {
        credentialReplies++;
        input.write('TAFELRAUM_AI_REPLY ' + challenge + ' key ' + syntheticKey + '\n');
        return;
      }
    }
    input.write('TAFELRAUM_AI_REPLY ' + challenge + ' no\n');
  } catch (error) {
    errors.push('Native fixture: ' + error.message);
    input.write('TAFELRAUM_AI_REPLY ' + challenge + ' no\n');
  }
});

const fixture = join(here, 'media-approval-fixture.jsx');
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    const json = (body, status = 200) => {
      res.writeHead(status, {'Content-Type': 'application/json'});
      res.end(JSON.stringify(body));
    };
    if (url.pathname === '/_agent-experiment/state') {
      const running = turn?.snapshot(conversationId);
      if (alter && running?.pending?.media?.kind === 'image') {
        // Simulates alteration of the WebView's proposal before its trusted click.
        running.pending = {...running.pending, media: {...running.pending.media, prompt: 'Ausgetauschter Bildtext.'}};
      }
      return json({lessonId: '', status: {phase: 'connected'}, busy: Boolean(running), chatVersion: 1,
        connectionId, conversationId, conversations: [{id: conversationId, title: 'Synthetische Medien', revision: 1, status: 'active'}],
        draftVersion: 1, running, messages: grant ? [{
          question: 'Zeige ein Beispiel.', answer: 'Synthetischer Prüffall.', status: 'interrupted', interrupted: true,
          artifacts: [{id: 'audio-offer', kind: 'audio', title: 'Einstieg', status: 'ready', preview: true, mediaEffectId: offeredSpeechId}],
          webSources: [{title: 'Taupunkt', url: 'https://example.org/tau'}, {title: 'Versuch', url: 'https://example.org/test'}],
          effects: [{id: offeredSpeechId, status: 'confirmed', kind: 'media-speech', previewAvailable: false, transcriptCheck: 'unavailable'},
            {id: 'expired', status: 'confirmed', kind: 'media-speech', previewAvailable: false},
            {id: 'saved', status: 'confirmed', kind: 'material', title: 'Spam Musubi'},
            {id: 'unclear', status: 'uncertain', kind: 'canvas', lessonId: 'target'},
            {id: 'a', status: 'confirmed', kind: 'canvas', lessonId: 'target'},
            {id: 'b', status: 'confirmed', kind: 'canvas', lessonId: 'target'},
            {id: previewId, status: 'confirmed', kind: 'media-image', title: 'Bild'},
            {id: speechId, status: 'confirmed', kind: 'media-speech', index: 0, count: 2, transcriptCheck: 'review'},
            {id: uncertainId, status: 'uncertain', kind: 'media-speech', index: 1, count: 2, estimatedCents: 11}],
        }] : []});
    }
    if (req.method === 'POST' && url.pathname.startsWith('/_agent-experiment/')) {
      const value = JSON.parse((await Array.fromAsync(req)).map(String).join(''));
      if (url.pathname === '/_agent-experiment/answer') {
        lastAnswer = value;
        assert.equal(value.conversationId, conversationId);
        assert.equal(value.turnId, turn.id);
        const accepted = turn.answer(value.requestId, value.value);
        return json({ok: accepted}, accepted ? 200 : 409);
      }
      if (url.pathname === '/_agent-experiment/artifact-preview') {
        assert.equal(value.artifactId, 'audio-offer');
        return json({type: 'audio/wav', data: wav});
      }
      if (url.pathname === '/_agent-experiment/media-preview') {
        const {id, ...scope} = value;
        assert.deepEqual(scope, {conversationId});
        assert.equal(req.headers['x-tafelraum-chat-connection'], connectionId);
        assert.ok([previewId, speechId].includes(id));
        previewRequests++;
        return id === previewId ? json({type: 'image/png', data: png}) : json({type: 'audio/wav', data: wav});
      }
    }
    if (url.pathname === '/') {
      res.writeHead(200, {'Content-Type': 'text/html',
        'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' data: blob:"});
      return res.end(`<!doctype html><html lang="de"><head><meta charset="utf-8">
        <meta name="tafelraum-lesson-chat" content="fixture">
        <link rel="stylesheet" href="/fixture.css"></head>
        <body><main class="app-shell" id="app" style="--lesson-chat-width:340px"></main><script type="module" src="/fixture.js"></script></body></html>`);
    }
    if (url.pathname === '/fixture.js' || url.pathname === '/fixture.css') {
      res.writeHead(200, {'Content-Type': url.pathname.endsWith('.js') ? 'text/javascript' : 'text/css'});
      return res.end(await readFile(join(root, url.pathname.slice(1))));
    }
    res.writeHead(404).end();
  } catch (error) {
    errors.push('HTTP fixture: ' + error.message);
    res.writeHead(500).end();
  }
});

try {
  await build({root: here, configFile: false, logLevel: 'error', plugins: [react(), {
    name: 'media-approval-fixture',
    resolveId(id) { if (id === 'media-approval-fixture') return fixture; },
    load(id) { if (id === fixture) return `
      import {createRoot} from 'react-dom/client';
      import {LessonChatPanel} from './src/LessonChatPanel';
      import {useLessonChat} from './src/lesson-chat-client';
      import {setUiLocale} from './src/i18n';
      import './src/styles.css';
      const params = new URLSearchParams(location.search);
      setUiLocale(params.get('lang') === 'en' ? 'en' : 'de');
      document.documentElement.dataset.theme = params.get('theme') || 'light';
      const noop = () => {};
      function Fixture() {
        const chat = useLessonChat('');
        return <LessonChatPanel chat={chat} open width={340} onResize={noop}
          onOpenChange={noop} workspace={false} onWorkspaceChange={noop} onSettings={noop}
          lessonName={noop} onFollow={noop} onAgentRights={noop}/>;
      }
      createRoot(document.querySelector('#app')).render(<Fixture/>);
    `;},
  }], build: {outDir: root, rollupOptions: {
    input: 'media-approval-fixture', output: {entryFileNames: 'fixture.js', assetFileNames: 'fixture.[ext]'},
  }}});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const evidence = process.env.TAFELRAUM_MEDIA_UI_EVIDENCE;
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      async function openPage() {
        if (page && !page.isClosed()) await page.close();
        page = await browser.newPage({viewport: {width: 960, height: 640},
          userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15'});
        const opened = page;
        opened.setDefaultTimeout(5000);
        opened.on('pageerror', error => errors.push('Browser: ' + error.message));
        opened.on('request', request => {
          const url = new URL(request.url());
          if (url.origin !== origin && url.protocol !== 'data:') errors.push('Request outside fixture');
        });
        await opened.addInitScript(() => {
          window.isTauri = true;
          window.__TAURI_INTERNALS__ = {metadata: {currentWindow: {label: 'main'}}, async invoke(command, args) {
            if (command === 'save_chat_audio') { window.savedClip = args; return; }
            if (command === 'desktop_update_overview') return {updateChannel: 'colleagues'};
            throw Error(command);
          }};
        });
      }
      const firstReplies = credentialReplies;

      async function propose(request, {language = 'de', changed = false, previousUncertainCents} = {}) {
        grant = undefined;
        lastAnswer = undefined;
        alter = changed;
        turn = createLiveTurn(conversationId, 'Synthetischer Medienauftrag', []);
        outcome = approveMedia({approval, turnId: turn.id, signal: turn.signal, liveTurn: turn, checkAccess: async () => true, request, previousUncertainCents})
          .then(result => grant = result, error => error.message);
        await openPage();
        await page.goto(origin + '/?lang=' + language + '&theme=' + (language === 'en' ? 'dark' : 'light'));
        const box = page.getByRole('group', {name: language === 'en' ? 'Send media request to OpenAI?' : 'Medien an OpenAI senden?'});
        await box.waitFor();
        return box;
      }

      const box = await propose({...image, background: 'transparent'});
      assert.match(await box.innerText(), /transparenter Hintergrund/);
      const content = box.getByRole('region', {name: 'Text für OpenAI'});
      assert.equal(await content.locator('p').textContent(), image.prompt);
      assert.equal(await content.locator('em').count(), 0);
      assert.match(await box.innerText(), /1 Bild.*1536 × 1024[\s\S]*OpenAI kann diese Anfrage über deinen API-Key berechnen/);
      const send = box.getByRole('button', {name: 'Einmal an OpenAI senden'});
      assert.ok((await send.boundingBox()).height >= 48);
      await send.evaluate(button => button.click());
      assert.equal(lastAnswer, undefined);
      if (evidence) await box.screenshot({path: join(evidence, 'A-' + engine.name() + '-bild.png')});
      await send.click();
      assert.equal((await outcome).maximumUsd, 0.07);
      assert.equal(credentialReplies, firstReplies + 1);
      assert.equal(Object.keys(lastAnswer.value).join(','), 'mediaAction');
      assert.ok(!JSON.stringify(lastAnswer).includes(syntheticKey));
      assert.ok(!await page.evaluate(() => window.tafelraumConsumeTeacherAiAction));
      const generated = page.locator('.chat-generated-image');
      await generated.waitFor({state: 'attached'});
      assert.equal(await page.getByText('Erzeugt: Bild', {exact: true}).count(), 0);
      await page.getByText('Sprachabschnitt 1/2', {exact: true}).waitFor();
      assert.doesNotMatch(await page.locator('.lesson-chat-effects').innerText(), /Tafeländerungen|Tafel geändert|Gespeichert:|Spam Musubi/);
      await page.getByText('Ausgang unklar: Tafeländerung', {exact: true}).waitFor();
      assert.deepEqual(await page.locator('.chat-link-title').allTextContents(), ['Taupunkt', 'Versuch']);
      assert.equal(await page.locator('.chat-speech').count(), 1);
      const offer = page.locator('.chat-result');
      await offer.getByRole('button', {name: 'Anhören'}).waitFor();
      await offer.getByText('Der Textabgleich fehlt. Bitte Aufnahme anhören.', {exact: true}).waitFor();
      await page.getByText('Der erkannte Text weicht ab. Bitte Aufnahme anhören.', {exact: true}).waitFor();
      await page.getByText(/Der Anbieter kann diese Anfrage berechnet haben/).waitFor();
      const preview = page.locator('.lesson-chat-effects .chat-preview');
      await generated.scrollIntoViewIfNeeded();
      await page.waitForFunction(() => document.querySelector('.lesson-chat-effects .chat-preview img')?.naturalWidth === 1);
      const before = previewRequests;
      await preview.click();
      await page.locator('.chat-image-dialog[open]').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('.chat-image-dialog[open]').waitFor({state: 'detached'});
      await preview.waitFor();
      const clip = page.getByRole('group', {name: 'Sprachabschnitt 1/2'});
      await clip.getByRole('button', {name: 'Audio herunterladen'}).click();
      await page.waitForFunction(() => window.savedClip);
      assert.deepEqual(await page.evaluate(() => window.savedClip), {name: 'Sprachabschnitt 1-2.wav', data: wav});
      assert.ok(await clip.locator('audio').evaluate(audio => audio.paused));
      await clip.getByRole('button', {name: 'Anhören'}).click();
      await page.waitForFunction(() => document.querySelector('.lesson-chat-effects audio')?.duration === 0.05);
      assert.equal(previewRequests, before + 1);

      await offer.getByRole('button', {name: 'Anhören'}).click();
      await page.waitForFunction(() => document.querySelector('.chat-result audio')?.duration === 0.05);
      assert.equal(previewRequests, before + 1, 'recovered audio uses the private result, never the expired session');

      const speechBox = await propose(speech, {language: 'en', previousUncertainCents: 11});
      assert.deepEqual(await speechBox.locator('ol li p').allTextContents(), speech.segments);
      assert.match(await speechBox.innerText(), /3 speech segments · voice marin/);
      assert.match(await speechBox.innerText(), /OpenAI may charge for this request through your API key/);
      assert.match(await speechBox.innerText(), /The provider may have charged separately for earlier attempts/);
      if (evidence) await speechBox.screenshot({path: join(evidence, 'A-' + engine.name() + '-sprache.png')});
      await speechBox.getByRole('button', {name: 'Decline'}).click();
      assert.match(await outcome, /nicht freigegeben/);
      assert.equal(credentialReplies, firstReplies + 1);

      const altered = await propose(image, {changed: true});
      await altered.getByText('Ausgetauschter Bildtext.', {exact: true}).waitFor();
      await altered.getByRole('button', {name: 'Einmal an OpenAI senden'}).click();
      assert.match(await outcome, /native Medienfreigabe/);
      assert.equal(credentialReplies, firstReplies + 1);
      assert.deepEqual(errors, []);
      console.log(engine.name() + ': exact image and speech proposals, trusted click, delayed native check, denial, changed digest and PNG/WAV previews verified');
    } finally { await browser.close(); }
  }
} finally {
  approval.close();
  if (server.listening) await new Promise(resolve => server.close(resolve));
  await rm(root, {force: true, recursive: true});
}
