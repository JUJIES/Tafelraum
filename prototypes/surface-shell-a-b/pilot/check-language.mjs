import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { withTeacher, newPracticePage, waitForReplacement } from './check-preview.mjs';

async function check(engine, url, title) {
  const browser = await engine.launch();
  try {
    const page = await newPracticePage(browser, { viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(15000);
    // Cover both pointer and keyboard activation through the normal controls.
    const activate = button => engine === webkit ? button.press('Enter') : button.click();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.getByRole('heading', { name: title, exact: true }).waitFor();
    const settings = page.locator('[data-ui="settings-toggle"]');
    const frame = page.frameLocator('.lesson-dialog iframe');
    const picker = page.locator('[data-ui="lessons"]');
    for (const locale of ['en', 'de']) {
      const en = locale === 'en';
      await activate(settings);
      await page.locator('.settings-language select').selectOption(locale);
      await activate(settings);
      await activate(picker);
      const choice = page.locator('.lesson-choice[data-tutorial="welcome"]');
      assert.match(await choice.innerText(), en ? /Welcome to Tafelraum/ : /Willkommen im Tafelraum/);
      assert.match(await choice.innerText(), en ? /AI-generated voice/ : /KI-generierte Stimme/);
      const response = page.waitForResponse(r => /\/goal-[^/]+\.mp3$/.test(r.url()));
      await activate(choice);
      await page.locator('.lesson-dialog.running iframe:not([inert])').waitFor();
      await activate(frame.getByRole('button', { name: en ? 'Start demonstration' : 'Vorführung starten' }));
      await frame.locator('.pil.goal').waitFor();
      const expected = new URL('./tutorials/welcome/' + (en ? 'en/' : '') + 'audio/goal.mp3', import.meta.url);
      assert.ok((await (await response).body()).equals(await readFile(expected)));
      assert.match(await frame.locator('.lesson-controls').innerText(), en ? /Welcome to Tafelraum/ : /Willkommen im Tafelraum/);
      console.log(engine.name(), locale, 'opening and narration');
      if (process.env.PILOT_SCREEN)
        await page.screenshot({path: process.env.PILOT_SCREEN + '-' + engine.name() + '-' + locale + '.png'});
      const currentUrl = () => page.locator('.lesson-dialog iframe').getAttribute('src');
      if (en) {
        const first = await currentUrl();
        await activate(frame.locator('[data-guide-control="pause"]'));
        await activate(frame.getByRole('button', { name: 'Resume' }));
        await activate(frame.locator('[data-guide-control="steps"]'));
        await activate(frame.getByRole('button', { name: 'Start again' }));
        await waitForReplacement(page, first);
        await activate(frame.getByRole('button', { name: 'Start demonstration' }));
        await frame.locator('.pil.goal').waitFor();
      }
      const previous = await currentUrl();
      await activate(frame.locator('[data-guide-control="steps"]'));
      await activate(frame.locator('.lesson-controls-list div button').nth(3));
      await waitForReplacement(page, previous);
      await frame.locator('.pil.canvas').waitFor();
      await frame.getByRole('heading', { name: en ? 'The glass of ice water' : 'Das Glas mit Eiswürfeln' }).waitFor();
      assert.match(await frame.locator('.lesson-controls-switch').innerText(), en ? /4 of 11/ : /4 von 11/);
      if (en && process.argv.includes('--chapters')) {
        const chapters = JSON.parse(await readFile(new URL('./tutorials/welcome/en/chapters.json', import.meta.url)));
        for (const [index, chapter] of chapters.entries()) {
          if (index === 0 || index === 3) continue;
          const before = await currentUrl();
          await activate(frame.locator('[data-guide-control="steps"]'));
          await activate(frame.locator('.lesson-controls-list div button').nth(index));
          await waitForReplacement(page, before);
          await frame.locator('.pil.' + chapter.cues[0]).waitFor();
          assert.ok((await frame.locator('.lesson-controls-switch').innerText()).includes(chapter.title));
          console.log(engine.name(), chapter.title);
        }
        await frame.locator('.guide-rest[data-state="ended"]').waitFor({ timeout: 85000 });
        await activate(frame.getByRole('button', { name: 'Back to board', exact: true }));
      } else {
        await activate(frame.locator('[data-guide-control="exit"]'));
        await activate(frame.locator('.lesson-confirm').getByRole('button', { name: en ? 'End demonstration' : 'Vorführung beenden' }));
      }
      await page.locator('.lesson-dialog iframe').waitFor({ state: 'detached' });
      assert.equal(await page.locator('html').getAttribute('lang'), locale);
      console.log(engine.name(), locale, 'chapter, sample and exit');
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

await Promise.all([chromium, webkit].map(engine => withTeacher(engine, check)));
