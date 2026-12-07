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
  const toggle = page.getByRole('button', {name: 'Stundenchat öffnen', exact: true});
  const panel = page.getByRole('complementary', {name: 'Stundenchat'});
  const prompt = panel.getByRole('textbox', {name: 'Nachricht zur Stunde'});
  const file = {name: 'Merksatz.txt', mimeType: 'text/plain', buffer: Buffer.from('Zuerst beobachten.')};
  const attach = () => panel.locator('input[type="file"]').setInputFiles(file);
  const send = async text => {
    await prompt.fill(text);
    const response = page.waitForResponse(item => item.url().endsWith('/_agent-experiment/turn'));
    await panel.getByRole('button', {name: 'Senden', exact: true}).click();
    return {response};
  };
  const contextList = panel.getByText('Gespeicherte Kontextdateien');
  await page.goto(started.teacherUrl);
  await toggle.click();

  if (approval) {
    await attach();
    const {response} = await send('Speichere die angehängte Kontextdatei für diese Stunde.');
    await panel.getByText(/Merksatz.txt.*als Kontext speichern/).waitFor();
    await panel.getByRole('button', {name: 'Zustimmen', exact: true}).click();
    assert.equal((await response).status(), 200);
    await contextList.waitFor();
    await contextList.click();
    await panel.getByRole('button', {name: 'Merksatz.txt', exact: true}).click();
    await panel.getByText('Zuerst beobachten.').waitFor();
    assert.deepEqual(errors, []);
    console.log(engine.name() + ' · Codex-Werkzeugaufruf fragt nach Freigabe und speichert Kontext erst danach.');
  } else {
    const target = 'Zwei Wege zur Bücherei';
    const previous = 'Satzmuster für begründete Entscheidungen';
    const title = text => panel.getByRole('heading', {name: text, exact: true});
    await title(target).waitFor();
    await panel.evaluate((node, source) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['Zuerst beobachten.'], source.name, {type: source.mimeType}));
      node.dispatchEvent(new DragEvent('dragover', {bubbles: true, cancelable: true, dataTransfer: transfer}));
      node.dispatchEvent(new DragEvent('drop', {bubbles: true, cancelable: true, dataTransfer: transfer}));
    }, {name: file.name, mimeType: file.mimeType});
    await panel.getByRole('checkbox', {name: 'Zur Stunde speichern'}).check();
    const {response} = await send(streamPrompt);
    await title('Laufender Vergleich').waitFor();
    await panel.getByRole('button', {name: 'Stundenchat einklappen'}).click();
    const archiveToggle = page.locator('.archive-toggle');
    if (await archiveToggle.getAttribute('aria-expanded') === 'false') await archiveToggle.click();
    const priorButton = page.locator('#archive-navigation').getByRole('button', {name: previous});
    await priorButton.click();
    await toggle.click();
    await title(previous).waitFor();
    assert.equal(await panel.getByText(streamPrompt).count(), 0);
    await panel.getByRole('button', {name: 'Zum laufenden Auftrag'}).click();
    assert.equal((await response).status(), 200);
    await title(target).waitFor();
    await panel.getByRole('columnheader', {name: 'Zweck'}).waitFor();
    assert.equal(await panel.locator('.lesson-chat-answer img, .lesson-chat-answer script').count(), 0);
    const interrupted = await send(streamPrompt);
    await panel.getByRole('button', {name: 'Auftrag abbrechen'}).click();
    const stopped = await (await interrupted.response).json();
    assert.equal(stopped.interrupted, true, JSON.stringify(stopped));
    await panel.getByText('Auftrag abgebrochen.').waitFor();

    await stop();
    const restarted = await start(false);
    assert.equal(restarted.profile, started.profile);
    await page.goto(restarted.teacherUrl);
    await toggle.click();
    await title(target).waitFor();
    await panel.getByRole('columnheader', {name: 'Zweck'}).waitFor();
    await panel.getByText('Auftrag abgebrochen.').waitFor();
    await contextList.click();
    await panel.getByRole('button', {name: 'Merksatz.txt', exact: true}).click();
    await panel.getByText('Zuerst beobachten.').waitFor();
    const materials = await page.request.post(origin + '/_agent-experiment/lesson', {data: {}, headers: {Origin: origin}});
    const {id} = await materials.json();
    const actual = await (await page.request.get(origin + '/api/archive/lessons/' + id + '/materials')).json();
    assert.ok(actual.materials.every(material => !material.name.includes('Merksatz')));
    const running = await send(streamPrompt);
    await panel.getByRole('button', {name: 'Auftrag abbrechen'}).waitFor();
    await panel.getByRole('button', {name: 'Merksatz.txt aus dem Stundenkontext entfernen'}).click();
    assert.equal((await running.response).status(), 409);
    await contextList.waitFor({state: 'hidden'});
    assert.deepEqual(errors, []);
    console.log(engine.name() + ' · Streaming, manuelle Navigation, Abbruch, Profilneustart und Kontextverwaltung bestätigt.');
  }
} finally {
  await browser.close();
  await stop();
}
