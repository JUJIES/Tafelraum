import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { newPracticePage, withTeacher } from './check-preview.mjs';

async function check(engine, url) {
  const browser = await engine.launch();
  try {
    const page = await newPracticePage(browser, { viewport: { width: 960, height: 680 } });
    await page.goto(url);
    await page.locator('[data-ui="lessons"]').click();
    const choice = page.locator('[data-tutorial="welcome"]');
    await choice.waitFor();
    for (const [locale, notice] of [['de', 'KI-generierte Stimme'], ['en', 'AI-generated voice']]) {
      await page.evaluate(lang => {
        const key = 'tafelraum-ui-language-v1';
        localStorage.setItem(key, lang);
        dispatchEvent(new StorageEvent('storage', { key, newValue: lang }));
      }, locale);
      await page.getByRole('button', { name: new RegExp(notice) }).and(choice).waitFor({ timeout: 5000 });
      assert.ok(await choice.evaluate((el, text) => el.innerText.includes(text) &&
        el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight, notice));
      console.log(engine.name(), locale, notice);
    }
  } finally {
    await browser.close();
  }
}

for (const engine of [chromium, webkit]) await withTeacher(engine, check);
