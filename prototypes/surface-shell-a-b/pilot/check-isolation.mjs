// Both workspaces are synthetic. Intentionally exercise the same lesson IDs in
// different generations and the real teacher shell's normal archive operations.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { withTeacher, chooseWelcome, chooseMaterials, waitForReplacement, newPracticePage } from './check-preview.mjs';

const reference = process.argv.includes('--reference');
const button = (ui, name) => ui.getByRole('button', { name, exact: true });
const read = (ui, path) =>
  ui.locator('body').evaluate(async (_, path) => {
    const r = await fetch('/api/archive' + path);
    if (!r.ok) throw Error(path + ' ' + r.status);
    return r.json();
  }, path);

// Compare with this build's teacher UI rather than freezing its sizes or colours.
const utilityButtons = ui => ui.locator('.topbar-utility-group .action-button.icon-only').evaluateAll(async buttons => {
  // A chapter jump can restore the teacher theme while the new frame is already visible.
  const transitions = buttons.flatMap(button => button.getAnimations({subtree: true}))
    .filter(animation => animation instanceof CSSTransition);
  await Promise.allSettled(transitions.map(animation => animation.finished));
  return buttons.map(button => {
    const css = getComputedStyle(button);
    const icon = getComputedStyle(button.querySelector('svg'));
    return [button.dataset.ui, css.width, css.height, css.borderRadius, css.backgroundColor,
      css.backgroundImage, css.boxShadow, css.color, icon.width, icon.height, icon.color];
  });
});

async function checkOfflineChat(ui) {
  const settings = button(ui, 'Einstellungen');
  await settings.click();
  const account = ui.getByRole('switch', { name: 'ChatGPT verbinden' });
  assert.equal(await account.isDisabled(), true);
  assert.equal(await account.isChecked(), false);
  assert.equal(await button(ui, 'Mit Gerätecode anmelden').count(), 0);
  assert.equal(await ui.locator('dialog.chat-login, .lesson-chat-device').count(), 0);
  await settings.click();
  await button(ui, 'Assistent öffnen').click();
  await ui.getByText('Im Übungsmodus ist die Anmeldung deaktiviert.', { exact: true }).waitFor();
  await button(ui, 'Assistent einklappen').click();
}

async function check(engine, previewUrl, teacherTitle) {
  const browser = await engine.launch();
  try {
    const page = await newPracticePage(browser, { viewport: { width: 1440, height: 940 } });
    page.setDefaultTimeout(11000);
    const errors = [];
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', event => {
        if (event.effectiveDirective === 'font-src') throw Error('Blocked font: ' + event.blockedURI);
      });
    });
    page.on('request', request => {
      const {pathname, origin} = new URL(request.url());
      const desktopTeacher = process.argv.includes('--desktop') && request.frame() === page.mainFrame()
        && origin === new URL(previewUrl).origin;
      // This synthetic desktop has no native approval pipe.
      if (desktopTeacher && pathname !== '/_agent-experiment/access') return;
      if (/^\/(?:_agent-experiment|__chat_material|api\/(?:mobile-capture|canvas-agent|teaching-agent))\//.test(pathname))
        errors.push(pathname);
    });
    page.on('pageerror', (e) => errors.push(e.message));
    const newWindows = [];
    page.on('popup', popup => newWindows.push(popup.url()));
    // Deliberately disagree with the OS so a fallback in the exercise is visible.
    const dark = engine === chromium;
    await page.emulateMedia({ colorScheme: dark ? 'light' : 'dark' });
    await page.goto(previewUrl);
    const originalUrl = page.url();
    await button(page, teacherTitle).waitFor();
    if (!process.argv.includes('--desktop')) await checkOfflineChat(page);
    await button(page, 'Einstellungen').click();
    await page.getByRole('switch', { name: dark ? 'Dunkles Design aktivieren' : 'Helles Design aktivieren' }).click();
    await button(page, 'Einstellungen').click();
    const palette = (ui) => ui.locator('html').evaluate((root) => [
      root.dataset.theme, root.dataset.themeVariant, getComputedStyle(root).getPropertyValue('--canvas'),
    ]);
    const expected = await palette(page);
    assert.deepEqual(expected.slice(0, 2), dark ? ['dark', 'clear'] : ['light', 'calm']);
    const parent = new URL(page.url()).origin;
    const boardPath = '/lessons/lesson-start/board';
    const saved = page.waitForResponse(
      (r) =>
        r.url() === parent + '/api/archive' + boardPath &&
        r.request().method() === 'PUT' &&
        r.ok() &&
        r
          .request()
          .postDataJSON()
          .elements.some((el) => el.type === 'freedraw'),
    );
    await button(page, 'Stift').click();
    await page.mouse.move(640, 350);
    await page.mouse.down();
    await page.mouse.move(760, 400, { steps: 10 });
    await page.mouse.up();
    await saved;
    const board = await read(page, boardPath);
    const catalog = await read(page, '');
    await page.evaluate(() => localStorage.setItem('test-draft', 'parent'));
    const frame = page.frameLocator('.lesson-dialog iframe');
    const source = () => page.locator('.lesson-dialog iframe').getAttribute('src');
    const teacherButtons = await utilityButtons(page);
    assert.ok(teacherButtons.length >= 3);
    const open = async () => {
      await button(page, 'Lektionen').click();
      await (reference ? chooseMaterials : chooseWelcome)(page);
      await page.locator('.lesson-dialog.running iframe:not([inert])').waitFor();
      assert.deepEqual(await palette(frame), expected);
      assert.deepEqual(await utilityButtons(frame), teacherButtons);
      const url = await source();
      assert.notEqual(new URL(url).origin, parent);
      assert.equal(await frame.locator('body').evaluate(() => localStorage.getItem('test-draft')), null);
      const sample = await read(frame, '');
      assert.equal(sample.catalog.lessons.find((l) => l.id === 'lesson-start').title, 'Meine Tafel');
      const id = reference ? 'lesson-day-night' : 'lesson-start';
      await frame.locator('[data-lesson-id="' + id + '"][aria-current="page"]', {
        hasText: reference ? 'Tag und Nacht' : 'Meine Tafel',
      }).waitFor({ state: 'attached' });
      assert.ok(!sample.classes.some((c) => c.label === 'Probegruppe'));
      return url;
    };
    const close = async () => {
      await page.locator('.lesson-dialog iframe').waitFor({ state: 'detached' });
      await button(page, teacherTitle).waitFor();
      assert.deepEqual(await palette(page), expected);
      assert.equal(await page.evaluate(() => localStorage.getItem('test-draft')), 'parent');
      assert.deepEqual(await read(page, ''), catalog);
      assert.deepEqual(await read(page, boardPath), board);
    };
    const initial = await open();
    await frame.locator('body').evaluate(() => localStorage.setItem('test-draft', 'discard'));
    if (!reference) {
      await button(frame, 'Vorführung starten').click();
      await frame.locator('.lesson-controls-switch').click();
      await frame.locator('.lesson-controls-list div button', {hasText: 'Unterrichtsarchiv'}).click();
      await waitForReplacement(page, initial);
      await frame.locator('.pil.archive').waitFor();
      assert.deepEqual(await palette(frame), expected);
      assert.deepEqual(await utilityButtons(frame), teacherButtons);
      assert.equal(await frame.locator('body').evaluate(() => localStorage.getItem('test-draft')), null);
      assert.equal(await frame.locator('#root[inert]').count(), 1);
      await button(frame, 'Vorführung beenden').click();
      await frame.locator('dialog[open]').getByRole('button', { name: 'Vorführung beenden' }).click();
      await close();
      await open();
      await frame.locator('.guide-card [aria-label="Zurück zur Tafel"]').click();
      await close();
      assert.equal(page.url(), originalUrl);
      assert.deepEqual(newWindows, []);
      assert.deepEqual(errors, []);
      console.log(engine.name(), 'demo isolation, chapter jump, reopen and parent persistence passed');
      return;
    }
    await frame.getByRole('button', { name: /Übung starten/ }).click();
    await frame.locator('.lesson-controls-switch').click();
    await frame.getByRole('button', { name: /Selbst ausprobieren/ }).click();
    await waitForReplacement(page, initial);
    assert.deepEqual(await palette(frame), expected);
    await frame.locator('.pil.try').waitFor();
    assert.equal(await frame.locator('body').evaluate(() => localStorage.getItem('test-draft')), null);
    // Guided practice accepts placement, but must not accidentally open settings,
    // a rename editor or a deletion dialog. Use real clicks, not dispatched events.
    await button(frame, 'Einstellungen').click();
    assert.equal(await frame.getByRole('group', { name: 'Einstellungen' }).count(), 0);
    await frame.getByRole('button', { name: /Nacht.png umbenennen/ }).click();
    assert.equal(await frame.locator('.lesson-material-name-form').count(), 0);
    await frame.getByRole('button', { name: /Nacht.png aus dem Materialarchiv entfernen/ }).click();
    assert.equal(await frame.locator('dialog[open]').count(), 0);
    await frame.locator('[data-material-path="Nacht.png"] .lesson-material-insert').click();
    await button(frame, 'Frei ausprobieren').click();
    await checkOfflineChat(frame);
    await button(frame, 'Unterricht öffnen').click();
    await frame.locator('.class-picker-trigger').click();
    await button(frame, 'Klasse oder Kurs anlegen').click();
    async function enter(name, text) {
      const input = frame.getByRole('textbox', { name, exact: true });
      await input.fill(text);
      await input.press('Enter');
    }
    await enter('Name', 'Probegruppe');
    await button(frame, 'Fach in Probegruppe anlegen').click();
    await enter('Name des Fachs', 'Testfach');
    await button(frame, 'Neue Reihe in Testfach').click();
    await enter('Name der Reihe', 'Testreihe');
    await button(frame, 'Neuer Unterricht in Testreihe').click();
    const childOrigin = new URL(await source()).origin;
    const created = page.waitForResponse(
      (r) =>
        r.url() === childOrigin + '/api/archive' &&
        r.request().method() === 'PUT' &&
        r.ok() &&
        r
          .request()
          .postDataJSON()
          .catalog.lessons.some((l) => l.title === 'Teststunde'),
    );
    await enter('Titel des Unterrichts', 'Teststunde');
    await created;
    assert.ok((await read(frame, '')).classes.some((c) => c.label === 'Probegruppe'));
    await frame.locator('.topbar [aria-label="Zurück zur Tafel"]').click();
    await close();
    await open();
    await frame.locator('.guide-card [aria-label="Zurück zur Tafel"]').click();
    await close();
    assert.equal(page.url(), originalUrl);
    assert.deepEqual(newWindows, []);
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'practice edits, jump, reopen and parent persistence passed');
  } finally {
    await browser.close();
  }
}
await Promise.all([chromium, webkit].map((engine) => withTeacher(engine, check)));
