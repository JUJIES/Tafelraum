import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium, webkit} from '../../prototypes/surface-shell-a-b/node_modules/playwright/index.mjs';

const origin = 'http://127.0.0.1:' + (process.env.TAFELRAUM_EXPERIMENT_PORT ?? 18746);
const preview = origin + '/_agent-experiment/';
const engine = process.argv[2] === 'webkit' ? webkit : chromium;
const output = new URL('../../output/agent-experiment/browser/', import.meta.url);
await mkdir(output, {recursive: true});
const browser = await engine.launch();
try {
  const browserContext = await browser.newContext({viewport: {width: 1480, height: 980}});
  const page = await browserContext.newPage();
  await browserContext.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:'
      ? route.continue() : route.abort();
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  async function capture(target, name, checkWorkspace = true) {
    if (checkWorkspace) {
      // The toolbar scrolls when the chat leaves less room than the action group needs.
      await target.waitForFunction(() => {
        const workspace = document.querySelector('.workspace').getBoundingClientRect();
        const rail = document.querySelector('.lesson-chat-panel').getBoundingClientRect();
        const toolbar = document.querySelector('.toolbar').getBoundingClientRect();
        return Math.abs(workspace.right - rail.left) < 1
          && toolbar.left >= workspace.left - 1 && toolbar.right <= workspace.right + 1;
      });
      const actions = target.locator('.canvas-history-actions button:visible');
      await actions.first().waitFor();
      const clipped = await actions.evaluateAll(buttons => buttons.filter(button => {
        button.scrollIntoView({inline: 'center', block: 'nearest', behavior: 'instant'});
        const viewport = button.closest('.toolbar-items').getBoundingClientRect();
        const rect = button.getBoundingClientRect();
        return rect.left < viewport.left - 1 || rect.right > viewport.right + 1;
      }).map(button => button.getAttribute('aria-label')));
      assert.deepEqual(clipped, [], 'Each canvas action must fit the scrollable toolbar');
    }
    await target.waitForFunction(() => !document.getAnimations().some(animation => animation instanceof CSSTransition));
    await target.screenshot({path: new URL(name, output).pathname, animations: 'disabled'});
  }
  await page.goto(preview);
  const settings = page.getByRole('button', {name: 'Einstellungen', exact: true});
  const toggle = page.getByRole('button', {name: 'Assistent öffnen', exact: true});
  const panel = page.getByRole('complementary', {name: 'Unterrichtsassistent'});
  await toggle.waitFor();
  assert.equal(await page.locator('.topbar .lesson-chat-edge, .topbar .lesson-chat-toggle').count(), 0);
  assert.equal((await toggle.boundingBox()).width, 47); // The rail includes its one-pixel divider.
  await settings.click();
  await page.getByRole('switch', {name: 'ChatGPT trennen'}).waitFor();
  await page.getByText('Testmodell · Mit synthetischem Archiv verbunden').waitFor();
  assert.equal(await page.getByRole('button', {name: 'Lokalen Agenten verbinden', exact: true}).count(), 0);
  assert.equal(await page.getByRole('button', {name: /^Medien-API/}).isDisabled(), true);
  await capture(page, 'connections.png', false);
  await settings.click();
  const canvas = page.locator('.workspace');
  const before = (await canvas.boundingBox()).width;
  await toggle.press('Enter');
  const collapse = panel.getByRole('button', {name: 'Assistent einklappen'});
  await page.waitForFunction(() => document.activeElement?.classList.contains('lesson-chat-history'));
  const selected = panel.locator('.lesson-chat-row[aria-current="true"]');
  await selected.waitFor({state: 'attached'});
  const conversationId = await selected.getAttribute('data-conversation-id');
  assert.ok(conversationId);
  // The teacher layout reserves space for the panel and offers keyboard resize.
  const separator = panel.getByRole('separator');
  await separator.press('ArrowLeft');
  assert.equal(await separator.getAttribute('aria-valuenow'), '388');
  await page.waitForFunction(width => document.querySelector('.workspace').getBoundingClientRect().width < width, before);
  await page.waitForFunction(() => {
    const panel = document.querySelector('.lesson-chat-panel').getBoundingClientRect();
    const canvas = document.querySelector('.workspace').getBoundingClientRect();
    return Math.abs(panel.left - canvas.right) < 1;
  });
  const teacher = page;
  const prompt = page.getByRole('textbox', {name: 'Nachricht'});
  const send = page.getByRole('button', {name: 'Senden'});
  async function submit() {
    const pending = page.waitForResponse(response => response.url() === preview + 'turn');
    await send.click();
    const response = await pending.catch(async error => {
      await page.screenshot({path: new URL('submit-failure.png', output).pathname});
      throw error;
    });
    const body = await response.json();
    assert.equal(response.status(), 200, JSON.stringify(body));
    return body.text;
  }

  // Wait for the synthetic host to switch from the welcome lesson before binding the attachment.
  await page.locator('.lesson-link[aria-current="page"]').filter({hasText:'Zwei Wege zur Bücherei'}).waitFor();
  await prompt.fill('Fragen zu https://youtu.be/AbC123_xYz0?t=30');
  await panel.getByRole('button', {name:'Transkript einfügen'}).click();
  const transcript = page.getByRole('dialog', {name:'Transkript einfügen'});
  await transcript.getByRole('textbox', {name:/Transkript mit/}).fill('0:30\nEine synthetische Szene.');
  await transcript.screenshot({path:new URL('transcript-' + engine.name() + '.png', output).pathname});
  await transcript.getByRole('button', {name:'Anhängen'}).click();
  async function previewDraftFile(name) {
    const attachments = panel.locator('.chat-draft-files');
    await attachments.locator('summary').click();
    await attachments.getByRole('list', {name: 'Anhänge'}).getByRole('button').filter({hasText: name}).click();
  }
  await previewDraftFile('YouTube-AbC123_xYz0.txt');
  await panel.getByText('YouTube: https://www.youtube.com/watch?v=AbC123_xYz0').waitFor();
  await panel.getByRole('button', {name:'Dateivorschau schließen'}).click();
  await panel.getByRole('button', {name:'Anhang YouTube-AbC123_xYz0.txt entfernen'}).click();
  await prompt.fill('Erstelle ein Arbeitsblatt und platziere es auf dem Canvas.');
  const attachment = {name: 'Konzept.txt', mimeType: 'text/plain', buffer: Buffer.from('Synthetische Kontextdatei')};
  await panel.locator('input[type=file]').setInputFiles(attachment);
  await previewDraftFile('Konzept.txt');
  await panel.getByText('Synthetische Kontextdatei').waitFor();
  await panel.getByRole('button', {name: 'Dateivorschau schließen'}).click();
  await panel.getByRole('button', {name: 'Anhang Konzept.txt entfernen'}).click();
  await panel.locator('input[type=file]').setInputFiles(attachment);
  await panel.locator('.chat-draft-files summary').filter({hasText: attachment.name}).waitFor();
  assert.match(await submit(), /Lehrer-Canvas sichtbar.*Lösung liegt im Materialarchiv/);
  const context = await page.request.post(preview + 'lesson', {headers: {Origin: origin}, data: {}});
  const lesson = (await context.json()).id;
  assert.ok(lesson, 'the preview provides the active lesson after the first canvas operation');
  const original = teacher.frameLocator('iframe[title="Zwei Wege zur Bücherei"]').locator('#observation');
  const assetCount = async () => {
    const response = await page.request.get(origin + '/api/archive/lessons/' + lesson + '/board');
    return (await response.json()).elements.filter(element => !element.isDeleted).map(element => element.id);
  };
  const idsBeforeReference = await assetCount();
  await panel.getByRole('button', {name: 'Zwei Wege zur Bücherei in der Stunde zeigen', exact: true}).press('Enter');
  const solution = panel.getByRole('button', {name: /(?:Musterlösung|Lösung).*in der Stunde zeigen/}).first();
  await solution.press("Enter");
  await page.locator('.lesson-material-item:focus').waitFor();
  assert.deepEqual(await assetCount(), idsBeforeReference);
  // The fixture uses the previous lesson in the worksheet, not in the acknowledgement.
  await teacher.frameLocator('iframe[title="Zwei Wege zur Bücherei"]').getByText('Zuerst eine Beobachtung nennen. Dann mit „weil“ begründen.', {exact: true}).waitFor();
  await original.fill('Weg A hat mehr Querungen als Weg B.');
  assert.match(await original.inputValue(), /mehr Querungen/);
  await prompt.fill('Überarbeite Aufgabe 2 und ergänze für die Begründung einen Satzanfang.');
  assert.match(await submit(), /Canvas sichtbar/);
  const revised = teacher.frameLocator('iframe[title="Zwei Wege zur Bücherei · Satzhilfe"]');
  await revised.getByText('Satzanfang:', {exact: false}).waitFor();
  assert.match(await original.inputValue(), /mehr Querungen/);
  await capture(page, engine.name() + '-preview.png');
  await collapse.click();
  await capture(page, engine.name() + '-chat-edge.png');
  await page.reload();
  await toggle.click();
  await page.waitForFunction(id => document.querySelector('.lesson-chat-row[aria-current="true"]')?.dataset.conversationId === id, conversationId);
  await panel.getByRole('button', {name: 'Zwei Wege zur Bücherei in der Stunde zeigen', exact: true}).waitFor();
  // Saving lesson context is a separate approved action in check-chat-lifecycle.
  await panel.locator('.lesson-chat-steering-history summary').filter({hasText: '1 Anhang'}).click();
  await panel.getByRole('list', {name: 'Anhänge'}).getByText(attachment.name, {exact: true}).waitFor();
  await panel.getByRole('button', {name: 'Gespräch verwalten'}).click();
  assert.equal(await panel.getByRole('button', {name: 'Gespeicherte Kontextdateien'}).count(), 0);
  await panel.getByRole('button', {name: 'Gespräch verwalten'}).click();
  const openedRoom = page.waitForEvent('popup');
  await page.getByRole('button', {name: 'Raumansicht starten', exact: true}).click();
  const room = await openedRoom;
  await room.locator('.room-view').waitFor();
  await page.getByRole('button', {name: /^Room Canvas,/}).click();
  await page.getByRole('button', {name: 'Tafelfläche live zeigen'}).click();
  await page.getByRole('region', {name: 'Präsentieren'}).getByRole('button', {name: 'Schließen'}).click();
  const projection = room.locator('[data-room-material-id]').first();
  await projection.waitFor();
  await panel.getByRole('button', {name: 'Arbeitsbereich öffnen'}).click();
  const workspace = page.getByRole('dialog', {name: 'Unterrichtsassistent'});
  await workspace.waitFor();
  await projection.waitFor();
  assert.equal(await room.locator('#lesson-chat-panel').count(), 0);
  await workspace.getByRole('button', {name: 'Zur Seitenleiste'}).click();
  await projection.waitFor();
  await room.close();
  console.log(engine.name() + ' · Raumprojektion bleibt beim Öffnen und Schließen des Assistenten sichtbar.');
  await revised.getByText('Satzanfang:', {exact: false}).waitFor();
  assert.match(await original.inputValue(), /mehr Querungen/);
  const denied = await page.request.post(preview + 'turn', {
    headers: {Origin: 'http://127.0.0.1:19000'}, data: {text: 'Arbeitsblatt'},
  });
  assert.equal(denied.status(), 403);
  if (process.argv.includes('--external')) {
    const external = {conversationId, lessonId: lesson, clientTurnId: crypto.randomUUID(), text: 'Externe Gegenprobe'};
    // Discard the successful response body. Recovery must work from the
    // durable turn alone, including individual material and canvas receipts.
    const result = await fetch(preview + 'external-check', {
      method: 'POST', headers: {Origin: origin, 'Content-Type': 'application/json'}, body: JSON.stringify(external),
    });
    assert.equal(result.status, 200);
    await result.body.cancel();
    const receipts = async () => {
      const response = await page.request.get(preview + 'state?conversationId=' + conversationId,
        {headers: {'X-Tafelraum-Agent': '1'}});
      const matches = (await response.json()).messages.filter(item => item.turnId === external.clientTurnId);
      assert.equal(matches.length, 1);
      assert.equal(matches[0].status, 'completed');
      return matches[0].effects;
    };
    const confirmed = await receipts();
    assert.equal(confirmed.length, 3);
    assert.ok(confirmed.every(item => item.status === 'confirmed' && item.lessonId === lesson));
    const archiveRoute = origin + '/api/archive/lessons/' + lesson;
    const get = async suffix => (await page.request.get(archiveRoute + suffix)).json();
    const paths = (await get('/materials')).materials.map(item => item.path);
    assert.ok(paths.includes('interaktiv/extern-wege'));
    assert.ok(paths.includes('interaktiv/extern-wege-loesung'));
    const externalOnBoard = async () => (await get('/board')).elements.filter(
      item => !item.isDeleted && item.customData?.sourceLessonId === lesson && item.customData?.interactiveHtmlId === 'extern-wege',
    );
    assert.equal((await externalOnBoard()).length, 1);
    const repeated = await page.request.post(preview + 'external-check', {
      headers: {Origin: origin}, data: external,
    });
    assert.equal(repeated.status(), 200);
    const data = await repeated.json();
    assert.equal(data.turnId, external.clientTurnId);
    assert.match(data.text, /archiviert und platziert/);
    assert.deepEqual(await receipts(), confirmed);
    const independent = await page.request.post(preview + 'external-check', {
      headers: {Origin: origin}, data: {...external, clientTurnId: crypto.randomUUID()},
    });
    assert.equal(independent.status(), 200);
    assert.equal((await externalOnBoard()).length, 1);
  }
  await page.close();
  if (engine === chromium) {
    // Exercise both provider states against the shipped web UI with a local,
    // deterministic connection response. This never performs OAuth.
    const ui = await browserContext.newPage();
    await ui.setViewportSize({width: 960, height: 720});
    let connected = false;
    await ui.route('**/*', async route => {
      const address = new URL(route.request().url());
      if (address.origin !== origin) return ['data:', 'blob:'].includes(address.protocol) ? route.continue() : route.abort();
      if (address.pathname === '/') {
        const response = await route.fetch();
        const html = (await response.text()).replace('name="tafelraum-lesson-chat" content="fixture"', 'name="tafelraum-lesson-chat" content="chatgpt"');
        return route.fulfill({response, body: html});
      }
      if (address.pathname === '/_agent-experiment/state') return route.fulfill({json: {
        lessonId: address.searchParams.get('lesson'), conversations: [], status: {phase: connected ? 'connected' : 'disconnected'}, busy: false, chatVersion: Number(connected), messages: [], context: [],
      }});
      if (address.pathname === '/_agent-experiment/logout') {
        connected = false;
        return route.fulfill({json: {phase: 'disconnected'}});
      }
      return route.continue();
    });
    await ui.goto(origin);
    const openEdge = ui.getByRole('button', {name: 'Assistent öffnen', exact: true});
    await openEdge.click();
    await ui.getByRole('button', {name: 'Einstellungen', exact: true}).click();
    const signIn = ui.getByRole('switch', {name: 'ChatGPT verbinden', exact: true});
    await signIn.waitFor();
    connected = true;
    const disconnect = ui.getByRole('switch', {name: 'ChatGPT trennen', exact: true});
    await disconnect.waitFor();
    const group = ui.getByRole('group', {name: 'Einstellungen', exact: true});
    const positions = await Promise.all([group.boundingBox(), disconnect.boundingBox()]);
    assert.ok(positions[1].height >= 48);
    assert.ok(positions[0].x < positions[1].x && positions[1].x + positions[1].width <= positions[0].x + positions[0].width);
    const themeSwitch = group.locator('.theme-switch');
    if (await themeSwitch.getAttribute('aria-checked') === 'false') await themeSwitch.click();
    await capture(ui, 'chromium-chat-settings-dark.png');
    await disconnect.click();
    await signIn.waitFor();
    await ui.getByRole('button', {name: 'Einstellungen', exact: true}).click();
    await ui.getByRole('button', {name: 'Assistent einklappen', exact: true}).press('Escape');
    assert.equal(await openEdge.evaluate(button => button === document.activeElement), true);
    await capture(ui, 'chromium-chat-edge-dark.png');
  }
  assert.deepEqual(errors, []);
  console.log(engine.name() + ' · Kontext, Codex-Werkzeugaufrufe, Archiv, Canvas, Revision und Wiederöffnung bestätigt.');
} finally {
  await browser.close();
}
