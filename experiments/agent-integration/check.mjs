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
  const page = await browser.newPage({viewport: {width: 1480, height: 980}});
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === origin || url.protocol === 'data:' || url.protocol === 'blob:'
      ? route.continue() : route.abort();
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(preview);
  const title = page.locator('#lesson');
  await title.getByText('Zwei Wege zur Bücherei', {exact: true}).waitFor();
  const context = await page.request.post(preview + 'lesson', {
    headers: {Origin: origin}, data: {},
  });
  const lesson = (await context.json()).id;
  const teacher = page.frameLocator('iframe[title="Tafelraum-Lehreransicht"]');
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

  assert.match(await submit(), /Satzmuster für begründete Entscheidungen/);
  const original = teacher.frameLocator('iframe[title="Zwei Wege zur Bücherei"]').locator('#observation');
  await original.fill('Weg A hat mehr Querungen als Weg B.');
  assert.match(await original.inputValue(), /mehr Querungen/);
  await prompt.fill('Überarbeite Aufgabe 2 und ergänze für die Begründung einen Satzanfang.');
  assert.match(await submit(), /Canvas sichtbar/);
  const revised = teacher.frameLocator('iframe[title="Zwei Wege zur Bücherei · Satzhilfe"]');
  await revised.getByText('Satzanfang:', {exact: false}).waitFor();
  assert.match(await original.inputValue(), /mehr Querungen/);
  await page.screenshot({path: new URL(engine.name() + '-preview.png', output).pathname});
  await page.reload();
  await title.getByText('Zwei Wege zur Bücherei', {exact: true}).waitFor();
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
