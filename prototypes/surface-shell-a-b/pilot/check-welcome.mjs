// Standalone acceptance, never part of ordinary app builds. --full watches all
// spoken cues in order. The default path exercises direct entry to each chapter.
import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withTeacher, waitForReplacement } from './check-preview.mjs';
import { watchSync, checkSync } from './check-sync.mjs';

const timing = JSON.parse(readFileSync(new URL('./tutorials/welcome/timing.json', import.meta.url)));
const full = process.argv.includes('--full');
const chapters = JSON.parse(readFileSync(new URL('./tutorials/welcome/chapters.json', import.meta.url)));
const cues = chapters.flatMap(({ cues }, index) =>
  (full ? cues : cues.slice(0, 1)).map(cue => ({ index, cue })),
);
// Observe the actual rendered pointer across cue boundaries. Chapter jumps
// replace the frame, so only check this uninterrupted path on a full run.
async function watchArchive(frame) {
  await frame.locator('.guide-pointer').evaluate((pointer) => {
    const trace = window.archiveTrace = { clicks: [], gaps: 0, early: false };
    const menu = '[aria-controls="class-picker-popover"]';
    const targets = [menu, '[data-class-id="class-8b"]',
      '[data-subject-id="subject-physics"]', '[data-series-id="series-motion"]', '[data-lesson-id="lesson-speed"]', '[aria-controls="archive-navigation"]'];
    const observe = (event) => {
      const index = targets.findIndex((selector) => event.target.closest(selector));
      if (index < 0) return;
      const rect = event.target.closest(targets[index]).getBoundingClientRect();
      const tip = new DOMMatrix(getComputedStyle(pointer).transform);
      const closed = index === 2 || index === 3 ? !event.target.closest('details').open : undefined;
      trace.clicks.push({ index, closed, miss: Math.hypot(tip.m41 - rect.left - rect.width / 2, tip.m42 - rect.top - rect.height / 2) });
      if (index === targets.length - 1) document.removeEventListener('click', observe, true);
    };
    document.addEventListener('click', observe, true);
    function sample() {
      if (trace.clicks.length >= targets.length || !pointer.isConnected) return;
      if (trace.clicks.length < 5 && document.querySelector('[data-canvas-element-id="video"], [data-lesson-id="lesson-speed"][aria-current]'))
        trace.early = true;
      if (trace.clicks.length && Number(getComputedStyle(pointer).opacity) < 0.9) trace.gaps++;
      requestAnimationFrame(sample);
    }
    sample();
  });
}

async function verify(engine, previewUrl, teacherTitle) {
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
    const newWindows = [];
    page.on('popup', popup => newWindows.push(popup.url()));
    await watchSync(page);
    await page.goto(previewUrl);
    const originalUrl = page.url();
    await page.getByRole('button', { name: teacherTitle, exact: true }).waitFor();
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
    for (const { index, cue } of cues) {
      if (!full && index > 0) {
        const previous = await page.locator('.lesson-dialog iframe').getAttribute('src');
        await toggle.click();
        await frame
          .locator('.lesson-controls-list div button')
          .nth(index)
          .click();
        await waitForReplacement(page, previous);
      }
      await frame.locator('.pil.' + cue).waitFor({ timeout: 26000 });
      assert.ok((await toggle.innerText()).includes(index + 1 + ' von ' + chapters.length));
      assert.equal(await frame.locator('#root[inert]').count(), 1);
      await frame.locator('.topbar [data-ui="lessons"][aria-pressed="true"] svg').waitFor();
      if (cue === 'goal') {
        await frame.locator('[data-lesson-id="lesson-start"][aria-current="page"]', { hasText: 'Meine Tafel' }).waitFor({ state: 'attached' });
        await frame.locator('h1', { hasText: 'Meine Tafel' }).waitFor();
        assert.equal(await frame.locator('[data-canvas-element-id="video"]').count(), 0);
        for (const beat of Object.keys(timing.goal)) {
          if (beat === 'open') await frame.locator('[data-ui="assistant"][data-open="true"] [data-ui="chat-close"]').waitFor();
          else await frame.locator('.pil.goal[data-beat="' + beat + '"]').waitFor();
          if (beat === 'open' || process.env.PILOT_SCREEN) {
            await page.waitForTimeout(500);
            if (beat === 'open') {
              assert.equal(await frame.locator('[data-ui="chat-answer"]').count(), 0);
              const panel = await frame.locator('[data-ui="assistant"]').boundingBox();
              for (const selector of ['[data-guide-control="bar"]', '.lesson-controls p']) {
                const bounds = await frame.locator(selector).boundingBox();
                assert.ok(bounds.x + bounds.width <= panel.x, selector + ' overlaps the chat');
              }
            }
            await screen('goal-' + beat);
          }
        }
        await frame.locator('.pil.tour').waitFor();
        await frame.locator('[data-ui="assistant"][data-open="false"]').waitFor();
        await checkSync(frame, engine, { goal: timing.goal });
      }
      if (!full && cue === 'archive') {
        // A denied autoplay request must not freeze the menu for the clip timeout.
        await frame.locator('[data-class-id="class-8b"]').waitFor({ timeout: 4200 });
        const sound = frame.getByLabel('Ton einschalten', { exact: true });
        if (await sound.isVisible()) {
          await sound.click();
          await frame.getByLabel('Ton ausschalten', { exact: true }).waitFor();
        }
        await frame.getByLabel('Pause', { exact: true }).click();
        assert.ok(await frame.locator('[data-class-id="class-8b"]').isVisible());
        assert.ok(await frame.locator('[data-class-id="class-start"][aria-current="true"]').isVisible());
        await frame.getByLabel('Fortsetzen', { exact: true }).click();
        await frame.locator('.pil[data-beat="eighth"]').waitFor();
        assert.ok(await frame.locator('[data-class-id="class-start"][aria-current="true"]').isVisible());
        await frame.locator('[aria-controls="class-picker-popover"]', { hasText: '8b' }).waitFor();
        await frame.locator('.pil.lesson').waitFor();
        await frame.locator('[data-lesson-id="lesson-speed"][aria-current="page"]').waitFor();
      }
      if (full && cue === 'bar') await watchArchive(frame);
      if (full && cue === 'canvas') {
        const trace = await frame.locator('.pil').evaluate(() => window.archiveTrace);
        console.log(engine.name(), trace);
        assert.equal(trace.gaps, 0);
        assert.equal(trace.early, false);
        assert.ok(trace.clicks[2].closed && trace.clicks[3].closed);
        assert.deepEqual(trace.clicks.map(({ index }) => index), [0, 1, 2, 3, 4, 5]);
        assert.ok(trace.clicks.every(({ miss }) => miss < 2));
        await checkSync(frame, engine, { archive: timing.archive, lesson: timing.lesson });
      }
      if (cue === 'canvas')
        await frame
          .locator('.lesson-link[aria-current="page"]', { hasText: 'Wie schnell bist du eigentlich?' })
          .waitFor({ state: 'attached' });
      // Verify the live controls and time-dependent contents of both tabs.
      // A visible iframe alone can hide a blocked script or a blank document.
      const comparison = frame.frameLocator(
        '.interactive-html-canvas-frame iframe[src*="/interactive/laufvergleich/"]',
      );
      if (cue === 'video') {
        await comparison.locator('#sim[aria-pressed="true"]').waitFor();
        await comparison.locator('#race').waitFor();
        assert.equal(await comparison.locator('body').evaluate((body) => getComputedStyle(body).display), 'grid');
      }
      if (cue === 'play') {
        await comparison.getByRole('button', { name: 'Pause', exact: true }).waitFor();
        await comparison.locator('#dot0', { hasText: '60,0 m' }).waitFor();
      }
      if (cue === 'presentation' || cue === 'solution' || cue === 'result') {
        const embed = frame.locator('.interactive-html-canvas-frame iframe[src*="/interactive/tempo-rechenweg-v3/"]');
        const calculation = await (await embed.elementHandle()).contentFrame();
        await calculation.locator('#next').waitFor();
        assert.equal(await calculation.locator('#pen, #hint, #note, #toggle').count(), 0);
        for (const step of cue === 'presentation' ? [0] : cue === 'solution' ? [1, 2] : [3, 4, 5]) {
          await calculation.waitForFunction(expected => window.tafelraumLive.getState().step === expected, step);
        }
      }
      if (cue === 'worksheet') await frame.locator('.guide-pointer .material-lift').waitFor();
      if (cue === 'library') await frame.locator('[data-material-path="uebung.pdf"]').waitFor();
      if (cue === 'view' || (!full && cue === 'room')) {
        const image = frame.locator('.welcome-room img');
        await image.waitFor();
        assert.ok(await image.evaluate(async (img) => {
          await img.decode();
          return img.naturalHeight > img.naturalWidth && img.naturalWidth > 0;
        }), 'The projected PDF page must render in portrait format');
      }
      if (cue === 'assistant' || (!full && cue === 'origin')) {
        const panel = frame.locator('.lesson-chat-panel[data-open="true"]');
        await panel.locator('.lesson-chat-question', { hasText: 'Ich möchte die Stunde für die 8b' }).waitFor();
        await panel.locator('.lesson-chat-answer', { hasText: 'Laufvergleich' }).waitFor();
        assert.equal(await panel.locator('textarea:enabled').count(), 0);
        await panel.getByText('Beispielgespräch · Nur lesen').waitFor();
        const history = panel.locator('.lesson-chat-scroll');
        assert.equal(await history.evaluate((node) => node.scrollTop), 0);
        await screen('chat-question');
        await frame.locator('.pil.assistant[data-beat="chatAnswer"]').waitFor();
        assert.ok(await history.evaluate((node) => {
          const top = node.querySelector('.lesson-chat-answer').getBoundingClientRect().top;
          return top - node.getBoundingClientRect().top <= 2 ||
            node.scrollHeight - node.clientHeight - node.scrollTop <= 2;
        }));
        await screen('chat-answer');
        await panel.waitFor({ state: 'hidden' });
      }
      if (cue === 'recap' || cue === 'formats') {
        for (const beat of Object.keys(timing[cue])) {
          await frame.locator('.pil.' + cue + '[data-beat="' + beat + '"]').waitFor();
          await page.waitForTimeout(540);
          await screen(cue + '-' + beat);
        }
        if (!full) {
          await frame.locator('.pil.bye').waitFor({ timeout: 35000 });
          await checkSync(frame, engine, { recap: timing.recap, formats: timing.formats });
        }
      }
      if (cue === 'bye' || (!full && cue === 'recap')) {
        await frame.locator('.topbar [data-ui="lessons"][data-guide-icon]').waitFor();
        await screen('active-cap');
      }
      if (cue === 'settings') await frame.locator('.settings-popover').waitFor();
      if (process.env.PILOT_SCREEN) await page.waitForTimeout(1050);
      await screen(cue);
      console.log(engine.name(), cue);
    }
    if (full) await checkSync(frame, engine, timing);
    await frame.locator('.guide-free').waitFor({ timeout: 30000 });
    assert.equal(await frame.locator('#root[inert]').count(), 1);
    await frame.locator('.guide-free').click();
    await page.locator('.lesson-dialog iframe').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: teacherTitle, exact: true }).waitFor();
    assert.equal(page.url(), originalUrl);
    assert.deepEqual(newWindows, []);
    assert.deepEqual(errors, []);
  } catch (error) {
    await screen('failure');
    console.error(engine.name(), errors);
    throw error;
  } finally {
    await browser.close();
  }
}
await Promise.all([chromium, webkit].map((engine) => withTeacher(engine, verify)));
