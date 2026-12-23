import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { withTeacher, waitForReplacement } from './check-preview.mjs';

async function verify(engine, url) {
  const browser = await engine.launch();
  const page = await browser.newPage({
    viewport: engine === webkit ? { width: 960, height: 680 } : { width: 1320, height: 840 },
    colorScheme: engine === webkit ? 'dark' : 'light',
  });
  const errors = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
    console.log(error.message);
  });
  await page.addInitScript(() => {
    const strokes = (window.strokes = []);
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
      window.addEventListener(
        type,
        (event) => {
          if (!event.target?.matches?.('canvas.interactive') || !document.querySelector('.pil.tools')) return;
          const pointer = document.querySelector('.guide-pointer');
          const style = getComputedStyle(pointer);
          const tip = new DOMMatrix(style.transform);
          strokes.push([type, event.clientX, event.clientY, tip.m41, tip.m42, Number(style.opacity)]);
        },
        true,
      );
    }
  });
  const frame = page.frameLocator('.lesson-dialog iframe');
  try {
    await page.goto(url);
    await page.getByRole('button', { name: 'Lektionen', exact: true }).click();
    await page.getByRole('button', { name: /Willkommen bei Tafelraum/ }).click();
    await page.locator('.lesson-dialog.running iframe:not([inert])').waitFor();
    await frame.getByRole('button', { name: 'Vorführung starten' }).click();
    await frame.locator('.pil.goal').waitFor();
    const previous = await page.locator('.lesson-dialog iframe').getAttribute('src');
    await frame.locator('.lesson-controls-switch').click();
    await frame.locator('.lesson-controls-list div button', { hasText: 'Werkzeuge' }).click();
    await waitForReplacement(page, previous);
    await frame.locator('.pil.tools').waitFor();
    const doc = await page
      .locator('.lesson-dialog iframe')
      .elementHandle()
      .then((el) => el.contentFrame());
    await doc.waitForFunction(() => window.strokes.some(([type]) => type === 'pointerup'), null, {
      timeout: 11000,
    });
    if (process.env.PILOT_SCREEN)
      await page.screenshot({ path: process.env.PILOT_SCREEN + '-' + engine.name() + '-first.png' });
    await doc.waitForFunction(() => window.strokes.filter(([type]) => type === 'pointerup').length === 2);
    if (process.env.PILOT_SCREEN)
      await page.screenshot({ path: process.env.PILOT_SCREEN + '-' + engine.name() + '-both.png' });
    const events = await doc.evaluate(() => window.strokes);
    const actions = events.filter(([type]) => type !== 'pointermove');
    assert.deepEqual(
      actions.map(([type]) => type),
      ['pointerdown', 'pointerup', 'pointerdown', 'pointerup'],
    );
    const [left, leftEnd, right, rightEnd] = actions.map(([, x]) => x);
    assert.ok(left < leftEnd && leftEnd < right && right < rightEnd);
    for (const [, x, y, tipX, tipY, opacity] of events) {
      assert.ok(Math.hypot(x - tipX, y - tipY) < 1 && opacity > 0.9, 'Marker lost the pointer');
    }
    for (const [start, end] of [
      [left, leftEnd],
      [right, rightEnd],
    ]) {
      assert.ok(
        events.some(([, x]) => x > start && x < end),
        'Missing intermediate marker positions',
      );
    }
    const saved = async () =>
      frame.locator('body').evaluate(async () => {
        const result = await fetch('/api/archive/lessons/lesson-speed/board');
        const board = await result.json();
        return board.elements
          .filter((e) => e.customData?.role === 'marker-ribbon' && !e.isDeleted)
          .map((e) => [e.x, e.y, e.width]);
      });
    await frame.locator('.pil.video').waitFor();
    const actual = await saved();
    assert.equal(actual.length, 2);
    // A replacement document has no user gesture to unlock Web Audio.
    await frame.getByRole('button', { name: 'Ton ausschalten' }).click();
    const current = await page.locator('.lesson-dialog iframe').getAttribute('src');
    await frame.locator('.lesson-controls-switch').click();
    await frame.locator('.lesson-controls-list div button', { hasText: 'Materialablage' }).click();
    await waitForReplacement(page, current);
    await frame.locator('.pil.library').waitFor();
    await frame.locator('.lesson-material-panel[data-state="open"]').waitFor();
    await frame.getByRole('button', { name: 'Ton einschalten' }).waitFor();
    assert.equal(await frame.locator('.guide-message').count(), 0);
    const restored = await saved();
    console.log(engine.name(), actual, restored);
    assert.equal(restored.length, 2);
    actual.forEach((row, i) => row.forEach((value, j) => assert.ok(Math.abs(value - restored[i][j]) < 3)));
    assert.deepEqual(errors, []);
  } finally {
    if (process.env.PILOT_SCREEN)
      await page.screenshot({ path: process.env.PILOT_SCREEN + '-' + engine.name() + '-end.png' });
    await browser.close();
  }
}
await Promise.all([withTeacher(chromium, verify), withTeacher(webkit, verify)]);
