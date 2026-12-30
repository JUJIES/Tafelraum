import {holdChatRoute} from '../../prototypes/surface-shell-a-b/lesson-chat-test-helpers.mjs';
import assert from 'node:assert/strict';
import {attachment, openLessonFiles} from './lesson-files.mjs';
import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {join} from 'node:path';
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
browserCheck: try {
  const started = await start(true);
  const compact = process.argv.includes('--compact');
  const dark = process.argv.includes('--dark');
  const context = await browser.newContext({
    viewport: compact ? {width: 960, height: 640} : {width: 1320, height: 900},
    colorScheme: dark ? 'dark' : 'light',
    reducedMotion: compact ? 'reduce' : 'no-preference',
  });
  await context.route('**/*', route => /^(data|blob):/.test(route.request().url()) || route.request().url().startsWith(origin + '/')
    ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.type() === 'confirm' ? dialog.accept() : dialog.dismiss());
  const toggle = page.getByRole('button', {name: 'Assistent öffnen', exact: true});
  const panel = page.locator('.lesson-chat-panel');
  const prompt = panel.getByRole('textbox', {name: 'Nachricht', exact: true});
  const history = panel.getByRole('button', {name: 'Gespräche öffnen'});
  const overview = panel.locator('#lesson-chat-overview');
  const expand = panel.getByRole('button', {name: 'Arbeitsbereich öffnen'});
  const shrink = panel.getByRole('button', {name: 'Zur Seitenleiste'});
  const selected = panel.locator('.lesson-chat-row[aria-current="true"]');
  // The sidebar mounts its rows only while the overview is open. Inspect
  // the actual visible list and leave the teacher in the same view.
  const inspectHistory = async read => {
    if (await overview.isVisible()) return read();
    await history.click();
    await overview.waitFor();
    const result = await read();
    await overview.press('Escape');
    await history.waitFor();
    return result;
  };
  const selectedId = () => inspectHistory(() => selected.getAttribute('data-conversation-id'));
  const row = id => overview.locator(`[data-conversation-id="${id}"]`);
  const screenshots = process.env.TAFELRAUM_CHAT_SCREENSHOT_DIR;
  const captureView = async view => {
    if (screenshots) await page.screenshot({path: join(screenshots, `${engine.name()}-${compact ? '960' : '1320'}${dark ? '-dark' : ''}-${view}.png`)});
  };
  const choose = async id => {
    await history.click();
    await row(id).click();
    await history.waitFor();
    await inspectHistory(() => row(id).and(selected).waitFor());
  };
  const file = {name: 'Merksatz.txt', mimeType: 'text/plain', buffer: Buffer.from('Zuerst beobachten.')};
  const attach = () => panel.locator('input[type="file"]').setInputFiles(file);
  const expectDraftFile = async () => {
    const details = panel.locator('.chat-draft-files details');
    await details.locator('summary').filter({hasText: file.name}).waitFor();
    if (await details.getAttribute('open') === null) await details.locator('summary').click();
    await panel.getByRole('button', {name: 'Anhang Merksatz.txt entfernen'}).waitFor();
  };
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
    await inspectHistory(() => row(conversationId).and(selected).waitFor());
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
  const contextList = panel.getByRole('button', {name: 'Gespeicherte Kontextdateien'});
  const streamQuestion = panel.locator('.lesson-chat-question').filter({hasText: streamPrompt});

  // Hold the first canvas load so the no-lesson send exercises the ordinary
  // teacher view with no acknowledged teaching session.
  const board = /\/api\/archive\/lessons\/[^/]+\/board$/;
  let releaseBoard;
  const boardHeld = new Promise(resolve => { releaseBoard = resolve; });
  if (!approval) await page.route(board, async route => { await boardHeld; await route.continue().catch(() => undefined); });

  await page.goto(started.teacherUrl);
  if (approval) await captureView('eingeklappt');
  await toggle.click();
  await prompt.waitFor();
  const original = await selectedId();

  if (process.argv.includes('--drafts')) {
    releaseBoard();
    await page.unroute(board);
    await openLesson(target);
    const changeURL = origin + '/_agent-experiment/conversation';
    const retry = panel.getByRole('button', {name: 'Entwurf erneut speichern'});
    const load = panel.getByRole('button', {name: 'Gespeicherte Fassung laden'});
    const replace = panel.getByRole('button', {name: 'Gespeicherten Entwurf löschen'});
    const state = async () => (await page.request.get(origin + '/_agent-experiment/state?version=-1&conversationId=' + original,
      {headers: {'X-Tafelraum-Agent': '1', Origin: origin}})).json();
    const competingSave = async text => {
      // The second window saves after this one has read the draft version.
      await page.route(changeURL, async route => {
        const change = route.request().postDataJSON();
        assert.equal(change.op, 'draft');
        const other = await page.request.post(changeURL, {headers: {Origin: origin},
          data: {...change, draft: {text, attachments: [], saved: [], keep: false}}});
        assert.equal(other.status(), 200, await other.text());
        await route.continue();
      }, {times: 1});
    };
    await competingSave('Fassung aus dem zweiten Fenster');
    await prompt.fill('Meine Fassung');
    await retry.click();
    await load.waitFor();
    assert.equal((await state()).draft.text, 'Fassung aus dem zweiten Fenster');
    assert.equal(await prompt.inputValue(), 'Meine Fassung');
    await captureView('entwurf-konflikt');
    await load.click();
    await page.waitForFunction(() => document.querySelector('.lesson-chat-composer textarea')?.value === 'Fassung aus dem zweiten Fenster');
    await competingSave('Weitere Änderung');
    await prompt.fill('');
    await retry.click();
    await replace.waitFor();
    const competing = await state();
    assert.equal(competing.draft.text, 'Weitere Änderung');
    const changedAgain = await page.request.post(changeURL, {headers: {Origin: origin},
      data: {op: 'draft', conversationId: original, draftVersion: competing.draftVersion,
        draft: {...competing.draft, text: 'Dritte Fassung'}}});
    assert.equal(changedAgain.status(), 200);
    await replace.click();
    await retry.waitFor();
    assert.equal((await state()).draft.text, 'Dritte Fassung');
    await retry.click();
    // A state poll during replacement must not dismiss the conflict before
    // the archive acknowledges the new version.
    const replacement = await holdChatRoute(page, 'conversation', () => replace.click(), 10_000);
    try {
      await page.waitForResponse(item => item.url().startsWith(origin + '/_agent-experiment/state?'));
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.ok(await replace.isVisible(), 'A pending replacement must stay visible');
      assert.ok(await replace.isDisabled());
    } finally { await replacement.continue(); }
    await replace.waitFor({state: 'hidden'});
    assert.equal((await state()).draft, null);

    await competingSave('Anderer Text');
    await prompt.fill('Lokale Änderung');
    await retry.click();
    const overwrite = panel.getByRole('button', {name: 'Mit meiner Fassung ersetzen'});
    await overwrite.click();
    await overwrite.waitFor({state: 'hidden'});
    assert.equal((await state()).draft.text, 'Lokale Änderung');

    // A poll sees the second window's newer draft before the first
    // window receives its own, already outdated save acknowledgement.
    const heldSave = await holdChatRoute(page, 'conversation', () => prompt.fill('Verzögerte Bestätigung'), 10_000);
    const firstSave = await heldSave.fetch();
    assert.equal(firstSave.status(), 200);
    const {draftVersion} = await firstSave.json();
    let remoteVersion;
    try {
      const [poll, second] = await Promise.all([
        page.waitForResponse(async response => response.url().startsWith(origin + '/_agent-experiment/state?')
          && (await response.json()).draftVersion > draftVersion),
        page.request.post(changeURL, {headers: {Origin: origin},
          data: {...heldSave.request().postDataJSON(), draftVersion,
            draft: {text: 'Neuer Entwurf', attachments: [], saved: [], keep: false}}}),
      ]);
      assert.equal(second.status(), 200);
      remoteVersion = (await second.json()).draftVersion;
      assert.equal((await poll.json()).draftVersion, remoteVersion);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await prompt.inputValue(), 'Verzögerte Bestätigung');
    } finally { await heldSave.fulfill({response: firstSave}); }
    await page.waitForFunction(() => document.querySelector('.lesson-chat-composer textarea')?.value === 'Neuer Entwurf',
      undefined, {timeout: 7500});
    assert.equal((await state()).draftVersion, remoteVersion);

    // Drop the reply after a successful write. A retry must not create another version.
    const lostSave = await holdChatRoute(page, 'conversation', () => prompt.fill('Gespeichert ohne Antwort'), 10_000);
    try {
      assert.equal((await lostSave.fetch()).status(), 200);
    } finally { await lostSave.abort(); }
    await retry.waitFor();
    const saved = await state();
    assert.equal(saved.draft.text, 'Gespeichert ohne Antwort');
    await retry.click();
    await retry.waitFor({state: 'hidden'});
    assert.equal((await state()).draftVersion, saved.draftVersion);

    await prompt.fill(streamPrompt);
    const lostTurn = await holdChatRoute(page, 'turn', () => sent.click(), 10_000);
    try {
      // A held request has not reached the host. Show the teacher's own
      // question immediately, with an explicit unconfirmed status.
      const echo = panel.locator('[data-sending]');
      await echo.getByText('Wird gesendet …').waitFor();
      assert.equal(await streamQuestion.count(), 1);
      const entry = streamQuestion.locator('..');
      const clientTurnId = lostTurn.request().postDataJSON().clientTurnId;
      assert.equal(await entry.getAttribute('data-exchange'), clientTurnId);
      assert.equal(await entry.locator('.lesson-chat-answer').count(), 0);
      assert.equal((await lostTurn.fetch()).status(), 200);
      await panel.getByRole('columnheader', {name: 'Zweck'}).waitFor();
      assert.equal(await echo.count(), 0);
      assert.equal(await streamQuestion.count(), 1);
      assert.equal(await entry.getAttribute('data-exchange'), clientTurnId);
      await prompt.fill('Nächster Entwurf');
    } finally {
      await Promise.all([
        page.waitForEvent('requestfailed', request => request === lostTurn.request()),
        lostTurn.abort(),
      ]);
    }
    await prompt.blur();
    assert.equal(await prompt.inputValue(), 'Nächster Entwurf');
    assert.equal(await panel.locator('[role=alert]').count(), 0);
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'draft conflicts, lost acknowledgements and delayed turn replies passed');
    break browserCheck;
  }

  if (approval) {
    await openLesson(target);
    await attach();
    const {response} = await send('Speichere die angehängte Kontextdatei für diese Stunde.');
    const approvalText = panel.getByText(/Merksatz.txt.*als Kontext speichern/);
    await approvalText.waitFor();
    await captureView('seitenleiste');
    await history.click();
    await overview.waitFor();
    assert.equal(await selected.evaluate(node => document.activeElement === node), true);
    await selected.getByText('Antwort nötig', {exact: true}).waitFor();
    assert.ok(await selected.locator('time').count(), 'chronology includes dates for new conversations');
    await captureView('uebersicht');
    await expand.click();
    await shrink.waitFor();
    await approvalText.waitFor();
    assert.equal(await page.locator('.lesson-chat-teacher-shell').evaluate(node => node.inert), true);
    assert.equal(await shrink.evaluate(node => document.activeElement === node), true);
    const toolbarButton = page.locator('.toolbar .drag-handle');
    await toolbarButton.evaluate(node => node.focus());
    assert.equal(await shrink.evaluate(node => document.activeElement === node), true, 'toolbar focus is blocked');
    await page.keyboard.press('Tab');
    assert.equal(await panel.evaluate(node => node.contains(document.activeElement)), true);
    await captureView('arbeitsbereich');
    await page.keyboard.press('Escape');
    await panel.locator('.lesson-chat-overview').waitFor();
    assert.equal(await history.count(), 0);
    assert.equal(await expand.evaluate(node => document.activeElement === node), true);
    await page.keyboard.press('Escape');
    await history.waitFor();
    await approvalText.waitFor();
    await page.keyboard.press('Escape');
    await toggle.waitFor();
    assert.equal(await toggle.evaluate(node => document.activeElement === node), true);
    await toggle.click();
    await approvalText.waitFor();
    const second = await create();
    await prompt.fill('Entwurf im zweiten Gespräch');
    await attach();
    await expand.click();
    await shrink.waitFor();
    assert.equal(await prompt.inputValue(), 'Entwurf im zweiten Gespräch');
    await expectDraftFile();
    await shrink.click();
    assert.equal(await approvalText.count(), 0);
    assert.equal(await panel.getByRole('button', {name: 'Zustimmen'}).count(), 0);
    await panel.getByRole('button', {name: 'Antwort nötig', exact: true}).click();
    await approvalText.waitFor();
    assert.equal(await selectedId(), original);
    const answer = page.waitForRequest(item => item.url().endsWith('/_agent-experiment/answer'));
    await panel.getByRole('button', {name: 'Zustimmen', exact: true}).click();
    const body = (await answer).postDataJSON();
    assert.equal(body.conversationId, original);
    const approved = await response;
    assert.equal(approved.status(), 200, await approved.text());
    assert.equal(body.turnId, (await approved.json()).turnId);
    await panel.getByRole('button', {name: 'Gespräch verwalten'}).click();
    await contextList.click();
    await panel.getByRole('button', {name: 'Merksatz.txt', exact: true}).click();
    await panel.getByText('Zuerst beobachten.').waitFor();
    await choose(second);
    await page.waitForFunction(() => document.querySelector('.lesson-chat-composer textarea')?.value === 'Entwurf im zweiten Gespräch');
    await expectDraftFile();
    // The local studio fixture exposes service permissions directly, without personal work modes.
    const archiveAccess = panel.getByRole('button', {name: 'Agentenrechte', exact: true});
    const scope = page.getByRole('dialog', {name: 'Agentenrechte', exact: true});
    const allow = scope.getByRole('switch', {name: 'Archiv durchsuchen', checked: false});
    const revoke = scope.getByRole('switch', {name: 'Archiv durchsuchen', checked: true});
    await archiveAccess.click();
    await scope.getByRole('button', {name: 'Info zu Archiv durchsuchen'}).click();
    await scope.getByText(/gesamte lokale Archiv.*früherer freigegebener Gespräche.*gespeicherter Kontextdateien.*an ChatGPT übermitteln.*bis zum Widerruf/).waitFor();
    await scope.getByText(/für dieses Archiv und Konto, auch nach einem Neustart/).waitFor();
    await captureView('archivzugriff');
    await allow.press('Enter');
    await revoke.waitFor();
    assert.equal(await revoke.evaluate(node => document.activeElement === node), true);
    await page.keyboard.press('Escape');
    await scope.waitFor({state: 'hidden'});
    assert.equal(await archiveAccess.evaluate(node => document.activeElement === node), true);

    const settings = page.getByRole('button', {name: 'Einstellungen', exact: true});
    await settings.click();
    const settingsRights = page.locator('.settings-popover').getByRole('button', {name: 'Agentenrechte', exact: true});
    await settingsRights.click();
    await revoke.waitFor();
    await page.keyboard.press('Escape');
    await scope.waitFor({state: 'hidden'});
    assert.equal(await settingsRights.evaluate(node => document.activeElement === node), true);
    await settings.click();

    const held = await send('Speichere die angehängte Kontextdatei für diese Stunde.');
    await approvalText.waitFor();
    await archiveAccess.click();
    await revoke.click();
    assert.equal((await held.response).status(), 409);
    await approvalText.waitFor({state: 'hidden'});
    await allow.waitFor();
    await scope.getByRole('button', {name: 'Schließen'}).click();
    assert.deepEqual(errors, []);
    console.log(engine.name() + ' · Ansichten, Fokus und Sammlungsfreigabe bestätigt.');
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
    await panel.locator('.chat-draft-files summary').filter({hasText: file.name}).waitFor();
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
    assert.equal(await selectedId(), original);
    assert.equal(await streamQuestion.count(), 1);
    const second = await create();
    const heldDraft = await holdChatRoute(page, 'conversation',
      () => prompt.fill('Dieser Entwurf bleibt im zweiten Gespräch.'), 10_000);
    try {
      assert.equal(heldDraft.request().postDataJSON().op, 'draft');
      assert.equal(await panel.getByText('Entwurf wird gespeichert …').count(), 0);
    } finally {
      const [draftResponse] = await Promise.all([
        page.waitForResponse(response => response.request() === heldDraft.request()),
        heldDraft.continue(),
      ]);
      assert.equal(draftResponse.status(), 200);
    }
    await attach();
    await expectDraftFile();
    // The completed turn in the first conversation must not block sending in this one.
    await page.waitForFunction(() => document.querySelector('.lesson-chat-send')?.disabled === false);
    releaseTurn();
    const completed = await response;
    assert.equal(completed.status(), 200, await completed.text());
    const body = completed.request().postDataJSON();
    assert.equal(body.conversationId, original);
    assert.equal(body.lessonId, targetID);
    assert.equal(body.attachments[0].name, file.name);
    assert.equal(body.keep, false);
    assert.equal(body.contextLessonId, undefined);
    assert.equal((await completed.json()).turnId, body.clientTurnId);
    assert.equal(await selectedId(), second);
    assert.equal(await streamQuestion.count(), 0);
    assert.equal(await prompt.inputValue(), 'Dieser Entwurf bleibt im zweiten Gespräch.');
    await expectDraftFile();

    await choose(original);
    await panel.getByRole('columnheader', {name: 'Zweck'}).waitFor();
    assert.equal(await panel.locator('.lesson-chat-answer img, .lesson-chat-answer script').count(), 0);
    assert.equal(await prompt.inputValue(), '');
    if (process.argv.includes('--stability')) {
      const longMessage = Array.from({length: 24}, (_, index) => 'Prüfzeile ' + (index + 1) + ' zum Gesprächsverlauf.').join('\n');
      const sentLongMessage = await send(longMessage);
      assert.equal((await sentLongMessage.response).status(), 200);
      await prompt.waitFor();
      // Polling and unrelated canvas controls must leave the visible chat alone.
      const chatScroll = panel.locator('.lesson-chat-scroll');
      await chatScroll.evaluate(node => { node.scrollTop = (node.scrollHeight - node.clientHeight) / 3; });
      const readPosition = () => chatScroll.evaluate(node => node.scrollTop);
      await page.waitForFunction(() => {
        const node = document.querySelector('.lesson-chat-scroll');
        return node && node.scrollTop > 2 && node.scrollHeight - node.clientHeight - node.scrollTop > 20;
      });
      const content = await chatScroll.locator('.lesson-chat-answer').first().evaluateHandle(node => node.firstChild);
      for (const name of ['Stift', 'Marker', 'Radierer', 'Hand', 'Widgets', 'Widgets', 'Material hinzufügen', 'Material hinzufügen']) {
        const previousPosition = await readPosition();
        const toolbar = page.getByRole('navigation', {name: 'Werkzeuge'});
        await toolbar.getByRole('button', {name, exact: true}).click();
        const currentPosition = await readPosition();
        assert.ok(Math.abs(currentPosition - previousPosition) <= 2,
          name + ' changed chat scroll from ' + previousPosition + ' to ' + currentPosition);
        assert.equal(await content.evaluate(node => node.isConnected), true, name + ' replaced an unchanged reply');
      }
      const poll = page.waitForResponse(response => response.url().startsWith(origin + '/_agent-experiment/state?'));
      const beforePoll = await readPosition();
      await poll;
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.ok(Math.abs(await readPosition() - beforePoll) <= 2, 'state polling preserved the reading position');
      assert.equal(await content.evaluate(node => node.isConnected), true, 'state polling preserved the reply');
      await content.dispose();

      const firstVisible = () => chatScroll.evaluate(node => {
        const top = node.getBoundingClientRect().top;
        return [...node.querySelectorAll('[data-exchange]')].find(item => item.getBoundingClientRect().bottom > top)?.dataset.exchange;
      });
      const anchor = await firstVisible();
      assert.ok(anchor);
      await panel.getByRole('separator', {name: 'Chatbreite ändern'}).press('ArrowLeft');
      assert.equal(await firstVisible(), anchor, 'resizing must keep the same reply visible');
      await expand.click();
      await shrink.click();
      assert.equal(await firstVisible(), anchor, 'workspace round trip must keep the same reply visible');
      await panel.getByRole('button', {name: 'Assistent einklappen'}).click();
      await toggle.click();
      assert.equal(await firstVisible(), anchor, 'closing and reopening the sidebar must restore the reply');

      await chatScroll.evaluate(node => { node.scrollTop = node.scrollHeight; });
      const bottomMessage = await send('Neue Nachricht am Gesprächsende.');
      assert.equal((await bottomMessage.response).status(), 200);
      await page.waitForFunction(() => {
        const node = document.querySelector('.lesson-chat-scroll');
        return node && node.scrollHeight - node.clientHeight - node.scrollTop <= 2;
      });

      console.log(engine.name() + ' · Werkzeuge, Polling, Entwurf, Größenwechsel und Rückkehr zum Chat mit stabiler Leseposition geprüft.');
      assert.deepEqual(errors, []);
      break browserCheck;
    }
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
    await choose(second);
    await page.waitForFunction(() => document.querySelector('.lesson-chat-composer textarea')?.value === 'Dieser Entwurf bleibt im zweiten Gespräch.');
    await panel.getByText('Entwurf wird gespeichert …').waitFor({state: 'hidden'});
    await stop();
    // A draft attachment stays private to the conversation. Exercise removal
    // separately with a pre-existing, explicitly saved lesson file.
    const {archive} = JSON.parse(await readFile(join(started.record, 'preview.json'), 'utf8'));
    const files = await openLessonFiles(archive);
    assert.deepEqual(await files.listContext(targetID), []);
    await files.saveContext(targetID, attachment({name: file.name, type: file.mimeType, data: file.buffer.toString('base64')}));
    const restarted = await start(false);
    assert.equal(restarted.profile, started.profile);
    await page.route(states, offline);
    await page.goto(restarted.teacherUrl);
    await toggle.click();
    await panel.getByText('Verbinde ChatGPT unter Einstellungen → Unterrichtsassistent.').waitFor();
    await page.waitForFunction(() => document.querySelector('.lesson-chat-composer textarea')?.value === 'Dieser Entwurf bleibt im zweiten Gespräch.');
    assert.equal(await selectedId(), second);
    await expectDraftFile();
    await choose(original);
    await panel.getByRole('columnheader', {name: 'Zweck'}).waitFor();
    await panel.getByText('Auftrag abgebrochen.').waitFor();
    assert.equal(await sent.isEnabled(), false);
    await page.unroute(states, offline);
    await openLesson(target);
    await panel.getByRole('button', {name: 'Gespräch verwalten'}).click();
    await contextList.click();
    await panel.getByRole('button', {name: 'Merksatz.txt', exact: true}).click();
    await panel.getByText('Zuerst beobachten.').waitFor();
    const actual = await (await page.request.get(origin + '/api/archive/lessons/' + targetID + '/materials')).json();
    assert.ok(actual.materials.every(material => !material.name.includes('Merksatz')));
    const running = await send(streamPrompt);
    await panel.getByRole('button', {name: 'Auftrag abbrechen'}).waitFor();
    await panel.getByRole('button', {name: 'Merksatz.txt aus dem Stundenkontext entfernen'}).click();
    assert.equal((await running.response).status(), 409);
    await panel.locator('.lesson-chat-context').waitFor({state: 'hidden'});
    await choose(second);
    await page.waitForFunction(() => document.querySelector('.lesson-chat-composer textarea')?.value === 'Dieser Entwurf bleibt im zweiten Gespräch.');
    const manage = async name => {
      await panel.getByRole('button', {name: 'Gespräch verwalten'}).click();
      await panel.getByRole('button', {name, exact: true}).click();
    };
    await manage('Umbenennen');
    await panel.getByRole('textbox', {name: 'Gesprächstitel'}).fill('Energieplanung');
    await panel.getByRole('button', {name: 'Speichern', exact: true}).click();
    await inspectHistory(() => row(second).filter({hasText: 'Energieplanung'}).waitFor());
    await manage('Archivieren');
    await inspectHistory(() => row(second).and(overview.locator('[data-status="archived"]')).waitFor());
    await manage('In den Papierkorb');
    await inspectHistory(async () => {
      await overview.locator('.lesson-chat-trash:not([open]) > summary').click();
      await row(second).and(overview.locator('[data-status="trash"]')).waitFor();
    });
    await manage('Wiederherstellen');
    await inspectHistory(() => row(second).and(overview.locator('[data-status="archived"]')).waitFor());
    await manage('Wiederherstellen');
    await page.waitForFunction(() => document.querySelector('.lesson-chat-composer textarea')?.value === 'Dieser Entwurf bleibt im zweiten Gespräch.');
    await expectDraftFile();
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
    assert.equal(await panel.locator('[data-sending]').count(), 0);
    assert.equal(await panel.locator('.lesson-chat-question').getByText(retryText, {exact: true}).count(), 0);
    assert.equal(await prompt.inputValue(), retryText);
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

    // Only legacy exchanges require explicit recall. Supply one alongside
    // the real replies and change the synthetic recipient on the next poll.
    let switched = false;
    await page.route(states, async route => {
      const url = new URL(route.request().url());
      url.searchParams.set('version', '-1');
      const response = await route.fetch({url: url.href});
      const state = await response.json();
      state.messages.push({question: 'Alte Frage', answer: 'Frühere Antwort'});
      if (switched) state.connectionId = 'synthetic-receiver-b';
      await route.fulfill({response, json: state});
    });
    await manage('Alte Beiträge freigeben');
    const recall = panel.getByRole('checkbox', {name: /Alte Frage/});
    await recall.check();
    await prompt.fill('Entwurf beim Kontowechsel.');
    switched = true;
    await recall.waitFor({state: 'hidden'});
    await manage('Alte Beiträge freigeben');
    assert.equal(await recall.isChecked(), false);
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
