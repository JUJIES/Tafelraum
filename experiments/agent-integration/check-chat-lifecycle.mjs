import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {chromium, webkit} from '../../prototypes/surface-shell-a-b/node_modules/playwright/index.mjs';

const approval = process.argv.includes('--approval');
const engine = process.argv.includes('webkit') ? webkit : chromium;
const reserve = createServer().listen(0, '127.0.0.1');
await once(reserve, 'listening');
const port = reserve.address().port;
await new Promise(resolve => reserve.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const streamPrompt = 'Prüfe die laufende Markdown-Antwort.';
let child;
async function start(fresh) {
  const args = [fileURLToPath(new URL('start.mjs', import.meta.url))];
  if (approval) args.push('--studio-fixture');
  if (fresh) args.push('--fresh');
  child = spawn(process.execPath, args, {env: {...process.env, TAFELRAUM_EXPERIMENT_PORT: String(port)}, stdio: ['ignore', 'pipe', 'inherit']});
  const lines = createInterface({input: child.stdout});
  for await (const line of lines) {
    if (line.startsWith('{"previewUrl":')) return JSON.parse(line);
  }
  throw Error('Could not start the synthetic chat preview.');
}
async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const closed = once(child, 'close');
  child.kill('SIGTERM');
  await closed;
}

const browser = await engine.launch();
try {
  const started = await start(true);
  const context = await browser.newContext({viewport: {width: 1320, height: 900}});
  await context.route('**/*', route => /^(data|blob):/.test(route.request().url()) || route.request().url().startsWith(origin + '/')
    ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.type() === 'confirm' ? dialog.accept() : dialog.dismiss());
  const toggle = page.getByRole('button', {name: 'Assistent öffnen', exact: true});
  const panel = page.getByRole('complementary', {name: 'Unterrichtsassistent'});
  const prompt = panel.getByRole('textbox', {name: 'Nachricht', exact: true});
  const chooser = panel.getByRole('combobox', {name: 'Gespräch wählen'});
  const file = {name: 'Merksatz.txt', mimeType: 'text/plain', buffer: Buffer.from('Zuerst beobachten.')};
  const attach = () => panel.locator('input[type="file"]').setInputFiles(file);
  const sent = page.getByRole('button', {name: 'Senden', exact: true});
  const turnURL = origin + '/_agent-experiment/turn';
  const states = origin + '/_agent-experiment/state?**';
  const send = async text => {
    await prompt.fill(text);
    const response = page.waitForResponse(item => item.url() === turnURL, {timeout: 30_000});
    void response.catch(() => undefined);
    try { await sent.click(); }
    catch (error) { throw Error(await panel.innerText(), {cause: error}); }
    return {response};
  };
  const create = async () => {
    const created = page.waitForResponse(response => response.url().endsWith('/_agent-experiment/conversation')
      && response.request().postDataJSON().op === 'create');
    await panel.getByRole('button', {name: 'Neues Gespräch', exact: true}).click();
    const {conversationId} = await (await created).json();
    await chooser.locator('option:checked').and(page.locator(`[value="${conversationId}"]`)).waitFor({state: 'attached'});
    return conversationId;
  };
  const target = 'Zwei Wege zur Bücherei';
  const previous = 'Satzmuster für begründete Entscheidungen';
  const openLesson = async title => {
    const archiveToggle = page.locator('.archive-toggle');
    if (await archiveToggle.getAttribute('aria-expanded') === 'false') await archiveToggle.click();
    await page.locator('#archive-navigation').getByRole('button', {name: title}).click();
    await page.locator('.lesson-link[aria-current="page"]').filter({hasText: title}).waitFor();
    await page.waitForFunction(title => document.querySelector('.lesson-link[aria-current="page"]')?.textContent.includes(title)
      && document.querySelector('.excalidraw canvas'), title);
    const lesson = await page.request.post(origin + '/_agent-experiment/lesson', {data: {}, headers: {Origin: origin}});
    const state = await lesson.json();
    assert.equal(state.title, title);
    return state.id;
  };
  const contextList = panel.getByText('Gespeicherte Kontextdateien');
  const streamQuestion = panel.locator('.lesson-chat-question').filter({hasText: streamPrompt});

  // Hold the first canvas load so the no-lesson send exercises the ordinary
  // teacher view with no acknowledged teaching session.
  const board = /\/api\/archive\/lessons\/[^/]+\/board$/;
  let releaseBoard;
  const boardHeld = new Promise(resolve => { releaseBoard = resolve; });
  if (!approval) await page.route(board, async route => { await boardHeld; await route.continue().catch(() => undefined); });

  await page.goto(started.teacherUrl);
  await toggle.click();
  await prompt.waitFor();
  const original = await chooser.inputValue();

  if (approval) {
    await openLesson(target);
    await attach();
    const {response} = await send('Speichere die angehängte Kontextdatei für diese Stunde.');
    const approvalText = panel.getByText(/Merksatz.txt.*als Kontext speichern/);
    await approvalText.waitFor();
    const second = await create();
    await prompt.fill('Entwurf im zweiten Gespräch');
    assert.equal(await approvalText.count(), 0);
    assert.equal(await panel.getByRole('button', {name: 'Zustimmen'}).count(), 0);
    await panel.getByRole('button', {name: 'Zum laufenden Auftrag'}).click();
    await approvalText.waitFor();
    assert.equal(await chooser.inputValue(), original);
    const answer = page.waitForRequest(item => item.url().endsWith('/_agent-experiment/answer'));
    await panel.getByRole('button', {name: 'Zustimmen', exact: true}).click();
    const body = (await answer).postDataJSON();
    assert.equal(body.conversationId, original);
    const approved = await response;
    assert.equal(approved.status(), 200, await approved.text());
    assert.equal(body.turnId, (await approved.json()).turnId);
    await contextList.waitFor();
    await contextList.click();
    await panel.getByRole('button', {name: 'Merksatz.txt', exact: true}).click();
    await panel.getByText('Zuerst beobachten.').waitFor();
    await chooser.selectOption(second);
    await page.waitForFunction(() => document.querySelector('.lesson-chat-composer textarea')?.value === 'Entwurf im zweiten Gespräch');
    assert.deepEqual(errors, []);
    console.log(engine.name() + ' · Freigabe und Antwort bleiben im Ursprung, fremder Entwurf bleibt erhalten.');
  } else {
    const free = await send('Hilf mir, eine Unterrichtsreihe zum Thema Energie zu planen.');
    const freeResponse = await free.response;
    assert.equal(freeResponse.status(), 200, await freeResponse.text());
    assert.equal(freeResponse.request().postDataJSON().lessonId, undefined);
    assert.equal((await freeResponse.json()).conversationId, original);
    releaseBoard();
    await page.unroute(board);
    const targetID = await openLesson(target);

    await panel.evaluate((node, source) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['Zuerst beobachten.'], source.name, {type: source.mimeType}));
      node.dispatchEvent(new DragEvent('dragover', {bubbles: true, cancelable: true, dataTransfer: transfer}));
      node.dispatchEvent(new DragEvent('drop', {bubbles: true, cancelable: true, dataTransfer: transfer}));
    }, {name: file.name, mimeType: file.mimeType});
    await panel.getByRole('checkbox', {name: 'Zur Stunde speichern'}).check();
    let releaseTurn;
    const turnHeld = new Promise(resolve => { releaseTurn = resolve; });
    await page.route(turnURL, async route => {
      const reply = await route.fetch().catch(() => undefined);
      if (reply) {
        await turnHeld;
        await route.fulfill({response: reply}).catch(() => undefined);
      }
    }, {times: 1});
    const {response} = await send(streamPrompt);
    await panel.getByRole('heading', {name: 'Laufender Vergleich'}).waitFor();
    await openLesson(previous);
    assert.equal(await chooser.inputValue(), original);
    assert.equal(await streamQuestion.count(), 1);
    const second = await create();
    await prompt.fill('Dieser Entwurf bleibt im zweiten Gespräch.');
    await attach();
    await panel.getByRole('button', {name: 'Anhang Merksatz.txt entfernen'}).waitFor();
    releaseTurn();
    const completed = await response;
    assert.equal(completed.status(), 200, await completed.text());
    const body = completed.request().postDataJSON();
    assert.equal(body.conversationId, original);
    assert.equal(body.contextLessonId, targetID);
    assert.equal((await completed.json()).turnId, body.clientTurnId);
    assert.equal(await chooser.inputValue(), second);
    assert.equal(await streamQuestion.count(), 0);
    assert.equal(await prompt.inputValue(), 'Dieser Entwurf bleibt im zweiten Gespräch.');
    await panel.getByRole('button', {name: 'Anhang Merksatz.txt entfernen'}).waitFor();

    await chooser.selectOption(original);
    await panel.getByRole('columnheader', {name: 'Zweck'}).waitFor();
    assert.equal(await panel.locator('.lesson-chat-answer img, .lesson-chat-answer script').count(), 0);
    assert.equal(await prompt.inputValue(), '');
    const interrupted = await send(streamPrompt);
    await panel.getByRole('button', {name: 'Auftrag abbrechen'}).click();
    const stopped = await (await interrupted.response).json();
    assert.equal(stopped.interrupted, true, JSON.stringify(stopped));
    await panel.getByText('Auftrag abgebrochen.').waitFor();

    // Simulate the disconnected connection status on the wire without a live
    // account. Local selection, history and drafts must remain accessible.
    const offline = async route => {
      const response = await route.fetch();
      const state = await response.json();
      await route.fulfill({response, json: {...state, status: {phase: 'disconnected'}, running: undefined, context: undefined}});
    };
    await chooser.selectOption(second);
    await page.waitForFunction(() => document.querySelector('.lesson-chat-composer textarea')?.value === 'Dieser Entwurf bleibt im zweiten Gespräch.');
    await panel.getByText('Entwurf wird gespeichert …').waitFor({state: 'hidden'});
    await stop();
    const restarted = await start(false);
    assert.equal(restarted.profile, started.profile);
    await page.route(states, offline);
    await page.goto(restarted.teacherUrl);
    await toggle.click();
    await panel.getByText('Verbinde ChatGPT, um Nachrichten zu senden.').waitFor();
    await page.waitForFunction(() => document.querySelector('.lesson-chat-composer textarea')?.value === 'Dieser Entwurf bleibt im zweiten Gespräch.');
    assert.equal(await chooser.inputValue(), second);
    await panel.getByRole('button', {name: 'Anhang Merksatz.txt entfernen'}).waitFor();
    await chooser.selectOption(original);
    await panel.getByRole('columnheader', {name: 'Zweck'}).waitFor();
    await panel.getByText('Auftrag abgebrochen.').waitFor();
    assert.equal(await sent.isEnabled(), false);
    await page.unroute(states, offline);
    await openLesson(target);
    await contextList.click();
    await panel.getByRole('button', {name: 'Merksatz.txt', exact: true}).click();
    await panel.getByText('Zuerst beobachten.').waitFor();
    const actual = await (await page.request.get(origin + '/api/archive/lessons/' + targetID + '/materials')).json();
    assert.ok(actual.materials.every(material => !material.name.includes('Merksatz')));
    const running = await send(streamPrompt);
    await panel.getByRole('button', {name: 'Auftrag abbrechen'}).waitFor();
    await panel.getByRole('button', {name: 'Merksatz.txt aus dem Stundenkontext entfernen'}).click();
    assert.equal((await running.response).status(), 409);
    await contextList.waitFor({state: 'hidden'});
    await chooser.selectOption(second);
    await page.waitForFunction(() => document.querySelector('.lesson-chat-composer textarea')?.value === 'Dieser Entwurf bleibt im zweiten Gespräch.');
    await panel.getByText('Gespräch verwalten').click();
    await panel.getByRole('button', {name: 'Umbenennen'}).click();
    await panel.getByRole('textbox', {name: 'Gesprächstitel'}).fill('Energieplanung');
    await panel.getByRole('button', {name: 'Speichern', exact: true}).click();
    await chooser.getByRole('option', {name: 'Energieplanung'}).waitFor({state: 'attached'});
    await panel.getByRole('button', {name: 'Archivieren', exact: true}).click();
    await chooser.locator('optgroup[label="Archivierte Gespräche"]').getByRole('option', {name: 'Energieplanung'}).waitFor({state: 'attached'});
    await panel.getByRole('button', {name: 'In den Papierkorb', exact: true}).click();
    await chooser.locator('optgroup[label="Papierkorb"]').getByRole('option', {name: 'Energieplanung'}).waitFor({state: 'attached'});
    await panel.getByRole('button', {name: 'Wiederherstellen', exact: true}).click();
    await chooser.locator('optgroup[label="Archivierte Gespräche"]').getByRole('option', {name: 'Energieplanung'}).waitFor({state: 'attached'});
    await panel.getByRole('button', {name: 'Wiederherstellen', exact: true}).click();
    await page.waitForFunction(() => document.querySelector('.lesson-chat-composer textarea')?.value === 'Dieser Entwurf bleibt im zweiten Gespräch.');
    await panel.getByRole('button', {name: 'Anhang Merksatz.txt entfernen'}).waitFor();
    if (process.env.TAFELRAUM_CHAT_SCREENSHOT) await page.screenshot({path: process.env.TAFELRAUM_CHAT_SCREENSHOT});

    const retryConversation = await create();
    const attempts = [];
    const capture = request => {
      if (request.url() === turnURL) attempts.push(request.postDataJSON());
    };
    page.on('request', capture);
    const reset = panel.getByRole('button', {name: 'Sendeversuch zurücksetzen'});
    const retryText = 'Synthetische Prüfung eines verlorenen Sendeversuchs.';
    await page.route(turnURL, route => route.abort(), {times: 1});
    await prompt.fill(retryText);
    await sent.click();
    await reset.waitFor(); // Browser transport failed before the host received the request.
    assert.equal(attempts.length, 1);
    await openLesson(previous);
    await sent.click();
    await panel.getByText('Setze den Sendeversuch zurück und prüfe den Entwurf vor dem erneuten Senden.').waitFor();
    assert.equal(attempts.length, 1, 'a changed view must not send under the old identity');
    await reset.click();
    await reset.waitFor({state: 'hidden'});
    assert.equal(await prompt.inputValue(), retryText);
    assert.equal(attempts.length, 1, 'reset does not send anything');

    // In this attempt the host succeeds and the browser receives no turn
    // response. The durable turn is the only acknowledgement.
    await page.route(turnURL, async route => {
      const handled = await route.fetch();
      assert.equal(handled.status(), 200, await handled.text());
      await route.abort();
    }, {times: 1});
    await sent.click();
    await panel.locator('.lesson-chat-question').getByText(retryText, {exact: true}).waitFor();
    await page.waitForFunction(() => document.querySelector('.lesson-chat-composer textarea')?.value === '');
    assert.equal(attempts.length, 2);
    assert.equal(attempts[1].conversationId, retryConversation);
    assert.notEqual(attempts[1].clientTurnId, attempts[0].clientTurnId);
    assert.equal(await panel.locator('.lesson-chat-question').getByText(retryText, {exact: true}).count(), 1);
    const sameText = 'Synthetische Prüfung einer unveränderten Wiederholung.';
    await page.route(turnURL, route => route.abort(), {times: 1});
    await prompt.fill(sameText);
    await sent.click();
    await reset.waitFor();
    assert.equal(attempts.length, 3);
    const retry = page.waitForResponse(item => item.url() === turnURL);
    await sent.click();
    const accepted = await retry;
    assert.equal(accepted.status(), 200, await accepted.text());
    assert.equal(attempts.length, 4);
    assert.deepEqual(attempts[3], attempts[2]);

    // The local fixture has no external identity. Change the connection ID on
    // the state response to check the client-facing receiver boundary.
    const receiver = async route => {
      const response = await route.fetch();
      const state = await response.json();
      await route.fulfill({response, json: {...state, connectionId: 'synthetic-receiver-b'}});
    };
    const recall = panel.getByRole('checkbox', {name: 'Für die nächste Nachricht mitgeben'}).first();
    await recall.check();
    await prompt.fill('Entwurf beim Kontowechsel.');
    await page.route(states, receiver);
    await page.waitForFunction(() => {
      const control = document.querySelector('.lesson-chat-recall input');
      return control && !control.checked;
    });
    assert.equal(await prompt.inputValue(), 'Entwurf beim Kontowechsel.');
    assert.equal(attempts.length, 4, 'recipient changes must not send a draft');
    page.off('request', capture);
    assert.deepEqual(errors, []);
    console.log(engine.name() + ' · Einstieg ohne Stunde, Gesprächs- und Stundenwechsel, verzögerter und verlorener Empfang, Wiederholung, Entwurf mit Anhang, Offline-Verlauf, Neustart, Archivierung und Empfängerwechsel bestätigt.');
  }
} finally {
  for (const context of browser.contexts()) {
    for (const page of context.pages()) await page.unrouteAll({behavior: 'ignoreErrors'});
  }
  await browser.close();
  await stop();
}
