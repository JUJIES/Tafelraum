// Separate onboarding check. Exercise translated controls, renamed archive
// records and real overflow in a docked toolbar on the disposable origin.
import welcome from './tutorials/welcome/chapters.json' with { type: 'json' };
import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { chooseMaterials, waitForReplacement, withTeacher, newPracticePage } from './check-preview.mjs';

async function verify(engine) {
  const browser = await engine.launch();
  const dock = engine === chromium ? 'left' : 'right';
  try {
    // Each concurrent teacher needs its own archive, including on first desktop launch.
    const lessons = process.argv.includes('--reference') ? ['materials', 'welcome'] : ['welcome'];
    await Promise.all(lessons.map((lesson) => withTeacher(engine, async (_, url) => {
      const page = await newPracticePage(browser, { viewport: { width: 1024, height: 560 } });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.setDefaultTimeout(16000);
      await page.addInitScript((dock) => {
        const address = new URL(location.href);
        if (!address.searchParams.has('host') || !address.searchParams.has('session')) return;
        address.searchParams.set('toolbar', dock);
        history.replaceState(null, '', address);
        // The module bootstrap installs per-frame memory storage before DOMContentLoaded.
        document.addEventListener('DOMContentLoaded', () => {
          const key = 'tafelraum-ui-language-v1';
          localStorage.setItem(key, 'en');
          dispatchEvent(new StorageEvent('storage', { key, newValue: 'en' }));
        });
        document.addEventListener('click', (event) => {
          const trigger = event.target.closest('button[data-chat-archive]');
          if (!trigger || !document.querySelector('.guide-pointer.tap')) return;
          const area = trigger.closest('.toolbar-items');
          const bounds = area.getBoundingClientRect();
          const rect = trigger.getBoundingClientRect();
          const tip = new DOMMatrix(getComputedStyle(document.querySelector('.guide-pointer')).transform);
          window.materialTap = {
            visible: rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1,
            scrolled: area.scrollTop > 0,
            distance: Math.hypot(tip.m41 - rect.left - rect.width / 2, tip.m42 - rect.top - rect.height / 2),
          };
        }, true);
        // Vary names in the returned synthetic catalogue only. Keep the
        // original browser request, session checks and archive unchanged.
        const fetchResource = window.fetch.bind(window);
        window.fetch = async (...args) => {
          const response = await fetchResource(...args);
          if (!response.ok || new URL(response.url).pathname !== '/api/archive' ||
            (args[1]?.method ?? 'GET') !== 'GET') return response;
          const json = await response.json();
          for (const group of json.classes) if (group.id === 'class-8b') group.label = '8c';
          for (const subject of json.catalog.subjects) if (subject.id === 'subject-physics') subject.label = 'Science';
          for (const series of json.catalog.series) if (series.id === 'series-heat') series.label = 'Heat';
          for (const item of json.catalog.lessons) if (item.id === 'lesson-water') item.title = 'The cold glass';
          return Response.json(json);
        };
      }, dock);
      const iframe = page.locator('.lesson-dialog iframe');
      const frame = page.frameLocator('.lesson-dialog iframe');
      const jump = async (chapter, cue) => {
        const previous = await iframe.getAttribute('src');
        await frame.locator('.lesson-controls-switch').click();
        await frame.locator('.lesson-controls-list div button').nth(chapter - 1).click();
        await waitForReplacement(page, previous);
        await frame.locator('.pil.' + cue).waitFor();
        await frame.locator('html[data-toolbar="' + dock + '"] button[aria-label="Add material"]').waitFor();
      };
      try {
        await page.goto(url);
        await page.getByRole('button', { name: 'Lektionen', exact: true }).click();
        if (lesson === 'materials') await chooseMaterials(page);
        else await page.getByRole('button', { name: /Willkommen im Tafelraum/ }).click();
        await page.locator('.lesson-dialog.running iframe:not([inert])').waitFor();
        const material = frame.locator('button[data-chat-archive]');
        await frame.locator('button[aria-label="Fit to content"]').waitFor();
        assert.ok(await material.evaluate((button) => {
          const area = button.closest('.toolbar-items');
          return area.scrollHeight > area.clientHeight &&
            button.getBoundingClientRect().bottom > area.getBoundingClientRect().bottom;
        }), 'Test requires a clipped material button before the demo starts');
        await frame.getByRole('button', { name: /Übung starten|Vorführung starten/ }).click();
        await frame.locator('.pil.goal').waitFor();
        if (lesson === 'welcome') {
          await jump(welcome.findIndex((chapter) => chapter.id === 'archive') + 1, 'archive');
          // Only the class is highlighted during navigation. Observe the actual
          // open folder rather than the earlier overview's subject pulse.
          await frame.locator('.archive-subject[open] > summary', { hasText: 'Science' }).waitFor();
          await frame.locator('.lesson-link[aria-current="page"]', { hasText: 'The cold glass' }).waitFor();
          await jump(welcome.findIndex((chapter) => chapter.id === 'library') + 1, 'library');
        } else await jump(3, 'open');
        const close = frame.locator('button[aria-label="Close materials"]');
        await close.waitFor();
        const tap = await material.evaluate(() => window.materialTap);
        assert.ok(tap?.visible && tap.scrolled && tap.distance < 2, JSON.stringify({ lesson, dock, tap }));
        if (lesson === 'materials') {
          await jump(7, 'try');
          await close.click();
          await frame.locator('.pil.reopen').waitFor();
          await material.click();
          await frame.locator('.pil.try').waitFor();
          await frame.locator('[data-material-path="Nacht.png"] .lesson-material-insert').click();
          await frame.locator('.pil.done').waitFor();
        } else {
          await frame.locator('.pil.worksheet').waitFor();
          await close.waitFor({ state: 'hidden' });
          await frame.locator('button[aria-label="Start room view"][data-guide-icon]').waitFor();
        }
        assert.deepEqual(errors, []);
        console.log(engine.name(), lesson, dock, tap);
      } catch (error) {
        console.error(engine.name(), lesson, errors, await frame.locator('.pil').getAttribute('class', { timeout: 500 }).catch(() => 'no frame'));
        throw error;
      } finally {
        await page.close();
      }
    })));
  } finally {
    await browser.close();
  }
}

await Promise.all([chromium, webkit].map(verify));
