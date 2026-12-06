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
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:'
      ? route.continue() : route.abort();
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(preview);
  const settings = page.getByRole('button', {name: 'Einstellungen', exact: true});
  const toggle = page.getByRole('button', {name: 'Stundenchat', exact: true});
  const panel = page.getByRole('complementary', {name: 'Stundenchat'});
  await toggle.waitFor();
  await settings.click();
  await page.getByRole('button', {name: 'Mit KI verbinden'}).click();
  await page.getByText('Mit synthetischem Archiv verbunden').waitFor();
  await settings.click();
  const canvas = page.locator('.workspace');
  const before = (await canvas.boundingBox()).width;
  await toggle.click();
  const title = panel.getByRole('heading', {name: 'Zwei Wege zur Bücherei', exact: true});
  await title.waitFor();
  // The teacher layout reserves space for the panel and offers keyboard resize.
  const separator = panel.getByRole('separator');
  await separator.press('ArrowLeft');
  assert.equal(await separator.getAttribute('aria-valuenow'), '388');
  await page.waitForFunction(width => document.querySelector('.workspace').getBoundingClientRect().width < width, before);
  const context = await page.request.post(preview + 'lesson', {headers: {Origin: origin}, data: {}});
  const lesson = (await context.json()).id;
  const teacher = page;
  const prompt = page.getByRole('textbox', {name: 'Nachricht zur Stunde'});
  const send = page.getByRole('button', {name: 'Senden'});
  async function submit() {
    const pending = page.waitForResponse(response => response.url() === preview + 'turn');
    await send.click();
    const response = await pending;
    const body = await response.json();
    assert.equal(response.status(), 200, JSON.stringify(body));
    return body.text;
  }

  await prompt.fill('Erstelle ein Arbeitsblatt und platziere es auf dem Canvas.');
  const attachment = {name: 'Konzept.txt', mimeType: 'text/plain', buffer: Buffer.from('Synthetische Kontextdatei')};
  await panel.locator('input[type=file]').setInputFiles(attachment);
  await panel.getByRole('button', {name: 'Konzept.txt', exact: true}).click();
  await panel.getByText('Synthetische Kontextdatei').waitFor();
  await panel.getByRole('button', {name: 'Dateivorschau schließen'}).click();
  await panel.getByRole('button', {name: 'Anhang Konzept.txt entfernen'}).click();
  await panel.locator('input[type=file]').setInputFiles(attachment);
  await panel.getByRole('checkbox', {name: 'Zur Stunde speichern'}).check();
  assert.match(await submit(), /Satzmuster für begründete Entscheidungen/);
  const original = teacher.frameLocator('iframe[title="Zwei Wege zur Bücherei"]').locator('#observation');
  const assetCount = async () => {
    const response = await page.request.get(origin + '/api/archive/lessons/' + lesson + '/board');
    return (await response.json()).elements.filter(element => !element.isDeleted).map(element => element.id);
  };
  const idsBeforeReference = await assetCount();
  await panel.getByRole('button', {name: 'Zwei Wege zur Bücherei', exact: true}).click();
  const solution = panel.getByRole('button', {name: /Musterlösung|Lösung/}).first();
  await solution.click();
  await page.locator('.lesson-material-item:focus').waitFor();
  assert.deepEqual(await assetCount(), idsBeforeReference);
  await original.fill('Weg A hat mehr Querungen als Weg B.');
  assert.match(await original.inputValue(), /mehr Querungen/);
  await prompt.fill('Überarbeite Aufgabe 2 und ergänze für die Begründung einen Satzanfang.');
  assert.match(await submit(), /Canvas sichtbar/);
  const revised = teacher.frameLocator('iframe[title="Zwei Wege zur Bücherei · Satzhilfe"]');
  await revised.getByText('Satzanfang:', {exact: false}).waitFor();
  assert.match(await original.inputValue(), /mehr Querungen/);
  await page.screenshot({path: new URL(engine.name() + '-preview.png', output).pathname});
  await page.reload();
  await toggle.click();
  await title.waitFor();
  await panel.getByRole('button', {name: 'Zwei Wege zur Bücherei', exact: true}).waitFor();
  await panel.getByText('Gespeicherte Kontextdateien').click();
  await panel.getByRole('button', {name: 'Konzept.txt', exact: true}).click();
  await panel.getByText('Synthetische Kontextdatei').waitFor();
  await panel.getByRole('button', {name: 'Dateivorschau schließen'}).click();
  const room = await page.context().newPage();
  await room.goto(origin + '/room.html');
  assert.equal(await room.locator('#lesson-chat-panel').count(), 0);
  await room.close();
  await revised.getByText('Satzanfang:', {exact: false}).waitFor();
  assert.match(await original.inputValue(), /mehr Querungen/);
  const denied = await page.request.post(preview + 'turn', {
    headers: {Origin: 'http://127.0.0.1:19000'}, data: {text: 'Arbeitsblatt'},
  });
  assert.equal(denied.status(), 403);
  if (process.argv.includes('--external')) {
    const result = await page.request.post(preview + 'external-check', {
      headers: {Origin: origin}, data: {text: 'Externe Gegenprobe'},
    });
    const data = await result.json();
    assert.equal(result.status(), 200, JSON.stringify(data));
    assert.match(data.text, /archiviert und platziert/);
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
      headers: {Origin: origin}, data: {text: 'Externe Gegenprobe'},
    });
    assert.equal(repeated.status(), 200);
    assert.equal((await externalOnBoard()).length, 1);
  }
  assert.deepEqual(errors, []);
  console.log(engine.name() + ' · Kontext, Codex-Werkzeugaufrufe, Archiv, Canvas, Revision und Wiederöffnung bestätigt.');
} finally {
  await browser.close();
}
