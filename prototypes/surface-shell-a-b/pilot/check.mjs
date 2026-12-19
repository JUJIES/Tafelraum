import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';

async function check(engine, drag) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport: drag ? { width: 1280, height: 800 } : { width: 1024, height: 690 },
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === '127.0.0.1' && url.port !== '49317' && url.port !== '49318')
        return route.continue();
      errors.push(url.origin);
      return route.abort();
    });
    page.setDefaultTimeout(6000);
    await page.goto('http://127.0.0.1:51983/');
    const start = () => page.getByRole('button', { name: /Übung starten/ }).click();
    await start();
    await page.locator('.pil.try').waitFor({ timeout: 26000 });
    const night = page.locator('[data-material-path="Nacht.png"]');
    assert.equal(await night.getAttribute('data-used'), null);
    if (drag) {
      const from = await night.boundingBox();
      const to = await page.locator('.guide-target').boundingBox();
      await page.mouse.move(from.x + 28, from.y + 28);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 32 });
      await page.mouse.up();
    } else {
      await page.getByLabel('Material schließen', { exact: true }).click();
      await page.locator('.pil.reopen').waitFor();
      await page.locator('button[data-chat-archive]').click();
      await night.locator('.lesson-material-insert').click();
    }
    await page.locator('.pil.done').waitFor();
    await page.waitForTimeout(700);
    assert.ok(await page.locator('.pil.done').isVisible());
    if (process.env.PILOT_SCREEN)
      await page.screenshot({ path: process.env.PILOT_SCREEN + '-' + engine.name() + '.png' });
    const old = page.url();
    if (drag) {
      await page.getByText('Frei ausprobieren').click();
      await page.reload();
    } else await page.getByLabel('Von vorne').click();
    await page.locator('.pil.welcome').waitFor();
    assert.notEqual(page.url(), old);
    await start();
    await page.locator('.pil.pick').waitFor();
    assert.equal(await page.locator('[data-used=true]').count(), 0);
    await page.keyboard.press('Escape');
    await page.locator('.pil').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#root').getAttribute('inert'), null);
    await page.waitForTimeout(3600);
    assert.equal(await page.locator('[data-used=true]').count(), 0);
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'passed');
  } finally {
    await browser.close();
  }
}
await Promise.all([check(chromium, true), check(webkit, false)]);
