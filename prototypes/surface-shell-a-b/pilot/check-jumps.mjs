import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
async function verify(engine) {
  const browser = await engine.launch();
  try {
    const errors = [];
    const page = await browser.newPage({
      viewport: engine === webkit ? { width: 960, height: 680 } : { width: 1320, height: 840 },
      colorScheme: engine === webkit ? 'dark' : 'light',
    });
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.log(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'warning') console.log(m.text().slice(0, 100));
    });
    page.setDefaultTimeout(7500);
    await page.goto('http://127.0.0.1:51985/');
    await page.getByRole('button', { name: 'Lektionen' }).click();
    // Hold the child navigation to verify that no blank frame replaces the picker.
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    await page.route('**/*', async (route) => {
      if (route.request().isNavigationRequest()) await pending;
      await route.continue();
    });
    await page.locator('.lesson-choice').click();
    const loading = page.locator('.lesson-dialog iframe[inert]');
    await loading.waitFor({ state: 'attached' });
    assert.equal(await loading.evaluate((el) => getComputedStyle(el).opacity), '0');
    assert.ok(await page.getByText('Übung wird vorbereitet …').isVisible());
    release();
    const f = page.frameLocator('iframe[title="Materialien platzieren"]');
    await page.locator('.lesson-dialog.running iframe:not([inert])').waitFor();
    await f.getByRole('button', { name: /Übung starten/ }).click();
    const toggle = f.locator('.lesson-controls-switch');
    const menu = f.locator('.lesson-controls-list');
    const jump = async (i, cue) => {
      await toggle.click();
      await menu.locator('button[aria-current]').waitFor();
      await menu
        .locator('div button')
        .nth(i - 1)
        .click();
      await f.locator('.pil.' + cue).waitFor();
      assert.ok((await toggle.innerText()).includes(i + ' von 7'));
      console.log(engine.name(), cue);
    };
    await f.getByLabel('Pause', { exact: true }).click();
    await toggle.click();
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
    await f.getByLabel('Fortsetzen').click();
    await f.getByLabel('Erklärtext').click();
    await jump(7, 'try');
    assert.equal(await f.locator('.lesson-controls p').count(), 0);
    await f.getByLabel('Erklärtext').click();
    await f.locator('[data-material-path="Morgen.png"][data-used="true"]').waitFor();
    if (process.env.PILOT_SCREEN)
      await page.screenshot({ path: process.env.PILOT_SCREEN + engine.name() + '-seek.png' });
    await f.locator('[data-material-path="Nacht.png"] .lesson-material-insert').click();
    await f.locator('.pil.done').waitFor();
    await jump(2, 'canvas');
    assert.equal(await f.locator('.lesson-material-panel[data-state=open]').count(), 0);
    await jump(6, 'placed');
    await f.locator('.lesson-material-used[data-guide-icon]').waitFor();
    assert.equal(await f.locator('[data-used=true]').count(), 1);
    await jump(4, 'library');
    assert.equal(await f.locator('[data-used=true]').count(), 0);
    await jump(3, 'open');
    await jump(5, 'pick');
    await f.locator('.pil.drag').waitFor({ timeout: 15000 });
    await page.waitForTimeout(1300);
    await toggle.click();
    const pointer = f.locator('.guide-pointer');
    await page.waitForTimeout(120);
    const at = await pointer.evaluate((el) => getComputedStyle(el).transform);
    await page.waitForTimeout(1000);
    assert.equal(await pointer.evaluate((el) => getComputedStyle(el).transform), at);
    await page.keyboard.press('Escape');
    await jump(1, 'goal');
    await jump(7, 'try');
    await jump(7, 'try');
    await f.getByRole('button', { name: 'Übung beenden', exact: true }).click();
    const confirm = f.getByRole('dialog', { name: 'Übung beenden?' });
    await confirm.waitFor();
    if (process.env.PILOT_SCREEN) {
      await page.waitForTimeout(300);
      await page.screenshot({ path: process.env.PILOT_SCREEN + engine.name() + '-exit.png' });
    }
    await confirm.getByText('Weiter üben').click();
    await page.keyboard.press('Escape');
    await f.locator('dialog[open]').getByRole('button', { name: 'Übung beenden', exact: true }).click();
    await page.locator('iframe[title]').waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'passed');
  } finally {
    await browser.close();
  }
}
await Promise.all([verify(chromium), verify(webkit)]);
