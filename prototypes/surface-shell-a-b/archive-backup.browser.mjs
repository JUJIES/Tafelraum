import { chromium, webkit } from 'playwright';
import { createServer } from 'vite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import { initializeEmptyArchive } from './desktop-server.mjs';
import assert from 'node:assert/strict';

const tmp = await mkdtemp(join(tmpdir(), 'archive-settings-'));
const root = join(tmp, 'unterrichtsarchiv');
await initializeEmptyArchive(root);
process.env.TAFELRAUM_ARCHIVE_ROOT_URL = pathToFileURL(root + '/').href;
process.env.TAFELRAUM_CAPTURE_CONFIG_PATH = join(tmp, 'capture.json');
process.env.TAFELRAUM_DOCUMENT_IMAGE_CONFIG_PATH = join(tmp, 'document.json');
const server = await createServer({
  root: import.meta.dirname,
  // Supply an unsaved quiz at the canvas boundary. The save guards and dialogs run unchanged.
  plugins: [
    {
      name: 'synthetic-quiz-input',
      enforce: 'pre',
      resolveId(source, importer) {
        if (
          source === './interactive-html-persistence' &&
          importer?.endsWith('/canvas/useInteractiveHtmlSession.ts')
        )
          return 'virtual:archive-quiz';
      },
      load(id) {
        if (id !== 'virtual:archive-quiz') return;
        return `
          export * from '/src/canvas/interactive-html-persistence.ts';
          import { unsavedInteractiveHtmlChanges as count } from '/src/canvas/interactive-html-persistence.ts';
          export function unsavedInteractiveHtmlChanges(...args) {
            if (!window.quizEdited) return count(...args);
            return count(new Set(['quiz']), new Map([['quiz', {answer:''}]]), new Map([['quiz', {answer:'Berlin'}]]));
          }
        `;
      },
    },
  ],
  cacheDir: join(tmp, 'cache'),
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0 },
});
try {
  await server.listen();
  const url = 'http://127.0.0.1:' + server.httpServer.address().port;
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(
      engine === chromium ? { channel: 'chromium' } : { executablePath: process.env.WEBKIT_PATH },
    );
    try {
      const context = await browser.newContext({
        viewport: { width: 960, height: 640 },
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
      });
      const open = async (mode) => {
        const page = await context.newPage();
        page.on('pageerror', (e) => console.log(e.message.slice(0, 200)));
        await page.addInitScript(() => {
          window.handlers = {};
          window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
          window.isTauri = true;
          window.requests = [];
          window.sources = [];
          window.archives = { active: 'main', entries: [{ id: 'main', name: 'Alt' }] };
          window.opened = [];
          window.removed = [];
          window.__TAURI_INTERNALS__ = {
            metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
            unregisterCallback: () => {},
            transformCallback: (fn) => fn,
            invoke: async (cmd, args) => {
              if (cmd === 'plugin:window|inner_size') return { width: innerWidth, height: innerHeight };
              if (cmd === 'plugin:window|scale_factor') return 1;
              if (cmd === 'plugin:event|listen') {
                window.handlers[args.event] = args.handler;
                return 1;
              }
              if (cmd === 'confirm_desktop_persistence') window.saved = args.saved;
              if (cmd === 'manage_archives') {
                const { entries } = window.archives;
                if (args.action === 'create') {
                  if (entries.some((item) => item.name === args.name)) throw 'duplicate';
                  entries.push({ id: 'b', name: args.name });
                }
                if (args.action === 'rename') entries.find((item) => item.id === args.id).name = args.name;
                if (args.action === 'trash') {
                  if (args.id === 'main' || !entries.some((e) => e.id === args.id && e.name === args.name))
                    throw 'invalid';
                  if (window.refuseTrash) throw 'trash';
                  window.removed.push(args.id);
                  entries.splice(
                    entries.findIndex((e) => e.id === args.id),
                    1,
                  );
                }
                if (args.action === 'open') {
                  window.saved = false;
                  await window.handlers['tafelraum-flush-before-exit']({ payload: 31 });
                  await window.handlers['tafelraum-exit-released']({});
                  if (!window.saved) throw 'switchStopped';
                  window.opened.push(args.id);
                }
                return structuredClone(window.archives);
              }
              if (cmd === 'archive_backup' && args.action === 'restore') {
                window.archives.entries.push({ id: window.removed.length ? 'd' : 'c', name: args.name });
                return true;
              }
              if (cmd === 'archive_backup') {
                window.requests.push(args.action);
                if (args.action === 'create') window.sources.push(args.archiveId);
                await new Promise((r) => setTimeout(r, 500));
                if (window.backupOutcome === 'error') throw 'space';
                if (window.backupOutcome === 'images') throw 'images';
                return window.backupOutcome !== 'cancel';
              }
              return null;
            },
          };
        });
        await page.goto(url);
        await page.waitForSelector('.settings-trigger', { timeout: 60000 });
        await page.click('.settings-trigger');
        await page.getByText('Unterrichtsarchive', { exact: true }).first().click({ timeout: 5000 });
        await page
          .getByRole('button', { name: mode === 'verify' ? 'Prüfen' : 'Sichern · Alt', exact: true })
          .click();
        return page;
      };
      const first = await open();
      await first.waitForTimeout(1400);
      const second = await open('verify');
      await second.waitForTimeout(1200);
      for (const [page, mode] of [
        [first, 'create'],
        [second, 'verify'],
      ]) {
        const dialog = page.locator('dialog.archive-backup[open]');
        await dialog.waitFor();
        assert(
          await dialog.evaluate(
            (el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().bottom <= innerHeight,
          ),
        );

        await dialog.locator('input').first().fill('synthetic-secret');
        if (mode === 'create') {
          await dialog.locator('input').last().fill('synthetic-typo');
          await dialog.locator('[type=submit]').click();
          await dialog.getByRole('alert').waitFor();
          for (const [source, hint] of [
            [first, 'Im interaktiven Material'],
            [second, 'In einem anderen Fenster'],
          ]) {
            await source.evaluate(() => (window.quizEdited = true));
            for (const input of await dialog.locator('input').all()) await input.fill('synthetic-secret');
            await dialog.locator('[type=submit]').click();
            await dialog.getByRole('alert').filter({ hasText: hint }).waitFor({ timeout: 5000 });
            assert.deepEqual(await first.evaluate(() => window.requests), []);
            await source.evaluate(() => (window.quizEdited = false));
          }
          for (const input of await dialog.locator('input').all()) await input.fill('synthetic-secret');
        }
        if (process.env.BACKUP_SCREENSHOT && mode === 'create')
          await page.screenshot({ path: process.env.BACKUP_SCREENSHOT });
        if (mode === 'create') {
          const pending = Promise.withResolvers(),
            release = Promise.withResolvers();
          await second.route('**/lessons/lesson-start/lesson-notes', async (route) => {
            if (route.request().method() === 'PUT') {
              pending.resolve();
              await release.promise;
            }
            await route.continue();
          });
          await second.evaluate(async () => {
            const { changeNote, notesRequest } = await import('/src/lesson-notes.ts');
            const note = await notesRequest('lessons/lesson-start/lesson-notes');
            changeNote(note, 'synthetic ' + crypto.randomUUID());
          });
          await dialog.locator('[type=submit]').click();
          await Promise.race([
            pending.promise,
            new Promise((_, reject) => setTimeout(() => reject(Error('missing note')), 5000)),
          ]);
          assert.deepEqual(await first.evaluate(() => window.requests), []);
          release.resolve();
        } else await dialog.locator('[type=submit]').click();
        await dialog.getByText('Fertig', { exact: true }).waitFor({ timeout: 8000 });
        console.log(engine.name(), mode, await dialog.innerText());
        assert.deepEqual(await page.evaluate(() => window.requests), [mode]);
        await dialog.getByText('Fertig', { exact: true }).click();
      }
      await first.click('.settings-trigger');
      await first.getByText('Unterrichtsarchive', { exact: true }).first().click();
      await first.getByText('Entpacken', { exact: true }).click();
      await first.locator('.archive-backup input').fill('synthetic-secret');
      await first.locator('.archive-backup [type=submit]').click();
      await first.getByText('Im Hintergrund fortfahren').click();
      await first
        .locator('.archive-backup-notice')
        .getByText(/Dateien liegen/)
        .waitFor({ timeout: 5000 });
      await first.locator('.archive-backup-notice').click();
      await first.getByText('Fertig', { exact: true }).click();

      await first.click('.settings-trigger');
      await first.getByText('Unterrichtsarchive', { exact: true }).first().click();
      const manager = first.locator('dialog.archive-manager[open]');
      const click = (name) => manager.getByRole('button', { name, exact: true }).click({ timeout: 5000 });
      await click('Sichern · Alt');
      await first.locator('.archive-backup input').first().fill('must-clear');
      await first.locator('.archive-backup').getByText('Zurück').click();
      await click('Sichern · Alt');
      assert.equal(await first.locator('.archive-backup input').first().inputValue(), '');
      await first.locator('.archive-backup').getByText('Zurück').click();
      await click('Umbenennen · Alt');
      await manager.locator('[name=name]').fill('Kurs A');
      await click('Umbenennen');
      await click('Archiv erstellen');
      await manager.locator('[name=name]').fill('Kurs A');
      await click('Archiv erstellen');
      await manager.getByRole('alert').waitFor({ timeout: 3000 });
      await manager.locator('[name=name]').fill('Semester B');
      await click('Archiv erstellen');
      await second.evaluate(() => (window.quizEdited = true));
      await click('Öffnen und neu starten');
      await manager
        .getByRole('alert')
        .filter({ hasText: 'In einem anderen Fenster' })
        .waitFor({ timeout: 5000 });
      await second.evaluate(() => (window.quizEdited = false));
      await first.evaluate(() => (window.quizEdited = true));
      const prompts = [];
      const respond = (accept) =>
        first.once('dialog', async (dialog) => {
          prompts.push(dialog.message());
          if (accept) await dialog.accept();
          else await dialog.dismiss();
        });
      respond(false);
      await click('Öffnen und neu starten');
      await manager
        .getByRole('alert')
        .filter({ hasText: 'Archivwechsel abgebrochen' })
        .waitFor({ timeout: 5000 });
      assert.deepEqual(await first.evaluate(() => window.opened), []);
      respond(true);
      await click('Öffnen und neu starten');
      await manager.locator('.archive-list').waitFor({ timeout: 5000 });
      assert.equal(prompts.length, 2);
      assert(prompts.every((text) => text.includes('Eingaben in interaktiven Materialien verwerfen')));
      await first.evaluate(() => (window.quizEdited = false));
      console.log(engine.name(), 'quiz backup, peer rejection, cancel and confirm verified');
      await manager
        .locator('.archive-list')
        .getByText('Semester B', { exact: true })
        .waitFor({ timeout: 5000 });
      assert.deepEqual(await first.evaluate(() => window.opened), ['b']);
      await click('Aus Sicherung wiederherstellen');
      await manager.locator('[name=name]').fill('Kopie');
      await manager.locator('[name=password]').fill('synthetic-secret');
      await click('Datei auswählen …');
      await click('Zurück');
      await manager.getByText('Kopie', { exact: true }).waitFor();
      assert(
        await manager.evaluate(
          (el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().bottom <= innerHeight,
        ),
      );
      await click('Schließen');

      await first.evaluate(async () => {
        const api = await import('/src/useArchiveBackupFlush.ts');
        const unregister = api.registerDraftWriter(async () => false);
        try {
          await api.freezeAndSavePeers();
          throw Error('draft rejection was ignored');
        } catch (err) {
          if (!String(err).includes('Chatänderungen')) throw err;
        } finally {
          unregister();
        }
        await api.freezeAndSavePeers();
      });
      const pause = second.locator('dialog[open]').filter({ hasText: 'Wird gespeichert' });
      await pause.waitFor({ timeout: 4000 });
      await second.keyboard.press('Escape');
      assert(await pause.isVisible());
      await first.evaluate(async () => {
        (await import('/src/useArchiveBackupFlush.ts')).releasePeers();
      });
      await pause.waitFor({ state: 'detached', timeout: 4000 });
      await first.click('.settings-trigger');
      await first.getByText('Unterrichtsarchive', { exact: true }).first().click();
      await click('Aus Sicherung wiederherstellen');
      await manager.locator('[name=password]').fill('synthetic-secret');
      await first.keyboard.press('Escape');
      await first.waitForFunction(
        () => !document.querySelector('.archive-manager input[type=password]')?.value,
      );
      console.log(engine.name(), 'peer freeze, release, chat draft error and password cleanup verified');

      // A stale revision in a peer must block a subsequent archive snapshot.
      await second.evaluate(async () => {
        const { changeNote, notesRequest } = await import('/src/lesson-notes.ts');
        const note = await notesRequest('lessons/lesson-start/lesson-notes');
        changeNote({ ...note, revision: '"obsolete"' }, 'conflicting edit');
      });
      await first.click('.settings-trigger');
      await first.getByText('Unterrichtsarchive', { exact: true }).first().click();
      const backup = first.locator('dialog.archive-backup');
      await click('Sichern · Kurs A');
      for (const field of await backup.locator('input').all()) await field.fill('synthetic-secret');
      await backup.locator('[type=submit]').click();
      await backup
        .getByRole('alert')
        .filter({ hasText: 'Änderungen sind noch nicht gespeichert' })
        .waitFor({ timeout: 5000 });
      assert.deepEqual(await first.evaluate(() => window.requests), ['create', 'extract']);
      await backup.getByRole('button', { name: 'Schließen' }).click();
      await first.click('.settings-trigger');
      await first.getByText('Unterrichtsarchive', { exact: true }).first().click();
      await click('Sichern · Semester B');
      await backup.getByText('Semester B', { exact: true }).waitFor();
      for (const field of await backup.locator('input').all()) await field.fill('synthetic-secret');
      await backup.locator('[type=submit]').click();
      await backup.getByText('Fertig', { exact: true }).click({ timeout: 5000 });
      assert.deepEqual(await first.evaluate(() => window.sources), ['main', 'b']);
      assert.equal(await first.evaluate(() => window.archives.active), 'main');
      await first.click('.settings-trigger');
      await first.getByText('Unterrichtsarchive', { exact: true }).first().click();
      first.setDefaultTimeout(7500);
      const snap = async (file) => {
        if (!process.env.TRASH_SCREENSHOTS || engine !== webkit) return;
        await first.mouse.move(10, 20);
        await first.waitForTimeout(200);
        await manager.screenshot({ path: join(process.env.TRASH_SCREENSHOTS, file + '.png') });
      };
      assert.equal(await manager.getByRole('button', { name: 'Archiv löschen · Kurs A' }).count(), 0);
      await snap('liste');
      await click('Archiv löschen · Kopie');
      await manager.getByText('Möchtest du das Archiv „Kopie“ wirklich löschen?').waitFor();
      await snap('hinweis');
      await click('Abbrechen');
      await click('Archiv löschen · Kopie');
      await click('Vorher sichern');
      const submitBackup = async (outcome) => {
        await first.evaluate((value) => (window.backupOutcome = value), outcome);
        await backup.locator('input').first().waitFor();
        for (const field of await backup.locator('input').all()) await field.fill('synthetic-secret');
        await backup.locator('[type=submit]').click();
      };
      await submitBackup('cancel');
      await backup.locator('input').first().waitFor();
      await backup.getByText('Zurück').click();
      await click('Archiv löschen · Kopie');
      await click('Vorher sichern');
      await submitBackup('error');
      await backup.getByRole('alert').waitFor();
      assert.deepEqual(await first.evaluate(() => window.removed), []);
      await submitBackup('images');
      await backup.getByRole('alert').filter({ hasText: 'Bilddaten' }).waitFor();
      assert.equal(await backup.getByText('Weiter', { exact: true }).count(), 0);
      assert.deepEqual(await first.evaluate(() => window.removed), []);
      await submitBackup('ok');
      await first.keyboard.press('Escape');
      await backup.getByText('Weiter', { exact: true }).click({ timeout: 5000 });
      await manager.getByText('Sicherung gespeichert und geprüft.').waitFor();
      assert.deepEqual(await first.evaluate(() => window.sources.slice(-3)), ['c', 'c', 'c']);
      assert.deepEqual(await first.evaluate(() => window.removed), []);
      await snap('gesichert');
      await first.evaluate(() => (window.refuseTrash = true));
      await click('Archiv löschen');
      await manager.getByRole('alert').waitFor();
      await first.evaluate(() => (window.refuseTrash = false));
      await manager.getByRole('button', { name: 'Archiv löschen', exact: true }).dblclick();
      await manager.locator('.archive-list').waitFor();
      assert.deepEqual(await first.evaluate(() => window.removed), ['c']);
      assert.equal(await manager.locator('.archive-list').getByText('Kopie', { exact: true }).count(), 0);
      assert.equal(await first.evaluate(() => window.archives.active), 'main');
      assert.doesNotMatch(await manager.innerText(), /Rückgängig|Zurückholen|Papierkorb|Kopie/);
      await click('Schließen');
      await first.click('.settings-trigger');
      await first.getByText('Unterrichtsarchive', { exact: true }).first().click();
      await manager.locator('.archive-list').waitFor();
      assert.doesNotMatch(await manager.innerText(), /Rückgängig|Zurückholen|Papierkorb|Kopie/);
      await snap('nachher');
      await click('Aus Sicherung wiederherstellen');
      await manager.locator('[name=name]').fill('Kopie');
      await manager.locator('[name=password]').fill('synthetic-secret');
      await click('Datei auswählen …');
      await click('Zurück');
      assert.equal(await first.evaluate(() => window.archives.active), 'main');
      await click('Archiv löschen · Kopie');
      await click('Archiv löschen');
      await manager.locator('.archive-list').waitFor();
      assert.deepEqual(await first.evaluate(() => window.removed), ['c', 'd']);
      console.log(engine.name(), 'trash, cancel, backup failure, verified backup and double click passed');
      await manager.getByRole('button', { name: 'Öffnen', exact: true }).first().click();
      await click('Öffnen und neu starten');
      await manager.getByRole('alert').waitFor({ timeout: 5000 });
      assert.deepEqual(await first.evaluate(() => window.opened), ['b']);
      console.log(engine.name(), 'delayed note and conflicting peer verified');
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
  await rm(tmp, { recursive: true, force: true });
}
