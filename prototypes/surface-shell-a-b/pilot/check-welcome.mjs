// Standalone acceptance, never part of ordinary app builds. --full watches all
// spoken cues in order. The default path exercises direct entry to each chapter.
import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { previewUrl, waitForReplacement } from './check-preview.mjs';

const full = process.argv.includes('--full');
const cues = Object.keys(
  JSON.parse(readFileSync(new URL('./tutorials/welcome/narration.json', import.meta.url))),
);
async function verify(engine) {
  const browser = await engine.launch();
  const page = await browser.newPage({
    viewport: engine === webkit ? { width: 960, height: 680 } : { width: 1320, height: 840 },
    colorScheme: engine === webkit ? 'dark' : 'light',
  });
  const errors = [];
  const screen = async (id) => {
    if (process.env.PILOT_SCREEN)
      await page.screenshot({ path: process.env.PILOT_SCREEN + '-' + engine.name() + '-' + id + '.png' });
  };
  try {
    page.setDefaultTimeout(15500);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'warning') console.log(engine.name(), m.text().slice(0, 130));
    });
    await page.goto(previewUrl);
    await page.getByRole('button', { name: 'Lektionen', exact: true }).click();
    await page.getByRole('button', { name: /Willkommen bei Tafelraum/ }).click();
    await page.locator('.lesson-dialog.running iframe:not([inert])').waitFor();
    const frame = page.frameLocator('.lesson-dialog iframe');
    await frame.getByRole('button', { name: 'Vorführung starten' }).click();
    await frame.locator('.pil.goal').waitFor();
    await frame.getByLabel('Pause', { exact: true }).click();
    await frame.locator('.pil[data-paused="true"]').waitFor();
    assert.equal(await frame.locator('#root[inert]').count(), 1);
    await frame.getByLabel('Fortsetzen', { exact: true }).click();
    const toggle = frame.locator('.lesson-controls-switch');
    if (!full) {
      const initial = await page.locator('.lesson-dialog iframe').getAttribute('src');
      await toggle.click();
      await frame.getByRole('button', { name: 'Von vorne' }).click();
      await waitForReplacement(page, initial);
      await frame.getByRole('button', { name: 'Vorführung starten' }).click();
      await frame.locator('.pil.goal').waitFor();
      await frame.getByLabel('Vorführung beenden', { exact: true }).click();
      await frame.getByRole('button', { name: 'Weiter ansehen' }).click();
      await frame.locator('.pil[data-paused="false"]').waitFor();
    }
    for (const [index, cue] of cues.entries()) {
      if (!full && index % 2) continue;
      if (!full && index > 0) {
        const previous = await page.locator('.lesson-dialog iframe').getAttribute('src');
        await toggle.click();
        await frame
          .locator('.lesson-controls-list div button')
          .nth(index / 2)
          .click();
        await waitForReplacement(page, previous);
      }
      await frame.locator('.pil.' + cue).waitFor({ timeout: 26000 });
      assert.ok((await toggle.innerText()).includes(Math.floor(index / 2) + 1 + ' von 11'));
      assert.equal(await frame.locator('#root[inert]').count(), 1);
      if (cue === 'canvas')
        await frame
          .locator('.lesson-link[aria-current="page"]', { hasText: 'Wie schnell bist du eigentlich?' })
          .waitFor({ state: 'attached' });
      if (cue === 'game') await frame.locator('[data-material-path="interaktiv/duell"]').waitFor();
      if (cue === 'view') await frame.locator('.welcome-room iframe').waitFor();
      if (cue === 'assistant') await frame.locator('.welcome-assistant').waitFor();
      if (cue === 'settings') await frame.locator('.settings-popover').waitFor();
      if (process.env.PILOT_SCREEN) await page.waitForTimeout(1050);
      await screen(cue);
      console.log(engine.name(), cue);
    }
    await frame.locator('.guide-free').waitFor({ timeout: 30000 });
    assert.equal(await frame.locator('#root[inert]').count(), 1);
    await frame.locator('.guide-free').click();
    await page.locator('.lesson-dialog iframe').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Meine Tafel', exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } catch (error) {
    await screen('failure');
    console.error(engine.name(), errors);
    throw error;
  } finally {
    await browser.close();
  }
}
await Promise.all([verify(chromium), verify(webkit)]);
