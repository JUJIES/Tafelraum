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
    await page.locator('.lesson-choice').click();
    const f = page.frameLocator('iframe[title="Tag und Nacht"]');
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
    await f.getByLabel('Übung beenden').click();
    await f.getByText('Weiter üben').click();
    await page.keyboard.press('Escape');
    await f.locator('dialog[open]').getByText('Übung beenden').click();
    await page.locator('iframe[title]').waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'passed');
  } finally {
    await browser.close();
  }
}
await Promise.all([verify(chromium), verify(webkit)]);
