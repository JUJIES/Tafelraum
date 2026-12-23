// Hold the real source board response while the teacher chooses a tutorial.
// No child may start before the board is ready and its writes have settled.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { chooseMaterials, withTeacher } from './check-preview.mjs';

async function verify(engine, url) {
  const browser = await engine.launch();
  const gate = Promise.withResolvers();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(9000);
    let launches = 0;
    page.on('request', (req) => {
      if (new URL(req.url()).pathname === '/new-lesson') launches++;
    });
    const board = /\/api\/archive\/lessons\/lesson-start\/board(?:\?.*)?$/;
    await page.route(board, async (route) => {
      await gate.promise;
      await route.continue();
    });
    const loading = page.waitForRequest(board);
    await page.goto(url);
    await loading;
    await page.getByRole('button', { name: 'Lektionen', exact: true }).click();
    await chooseMaterials(page);
    await page.getByText('Übung wird vorbereitet …', { exact: true }).waitFor({ timeout: 2000 });
    assert.equal(launches, 0);
    gate.resolve();
    await page.locator('.lesson-dialog.running iframe:not([inert])').waitFor();
    assert.equal(launches, 1);
    console.log(engine.name(), 'lesson starts once after source board load');
  } finally {
    gate.resolve();
    await browser.close();
  }
}
await Promise.all([chromium, webkit].map((engine) => withTeacher(engine, verify)));
