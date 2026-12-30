import { previewUrl, chooseMaterials, waitForReplacement, newPracticePage } from './check-preview.mjs';
import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

async function verify(engine, width, height) {
  const browser = await engine.launch();
  try {
    const page = await newPracticePage(browser, { viewport: { width, height } });
    page.setDefaultTimeout(10000);
    await page.goto(previewUrl);
    await page.getByRole('button', { name: 'Lektionen' }).click();
    await chooseMaterials(page);
    await page.locator('.lesson-dialog.running iframe').waitFor();
    const f = page.frameLocator('.lesson-dialog iframe');
    await f.getByRole('button', { name: /Übung starten/ }).click();
    const results = [];
    for (const [chapter, end] of [
      [3, 'library'],
      [5, 'placed'],
    ]) {
      const previous = await page.locator('.lesson-dialog iframe').getAttribute('src');
      await f.locator('.lesson-controls-switch').click();
      await f
        .locator('.lesson-controls-list div button')
        .nth(chapter - 1)
        .click();
      await waitForReplacement(page, previous);
      const { traces, drop } = await f.locator('.guide-pointer').evaluate(
        (pointer, end) =>
          new Promise((resolve, reject) => {
            const traces = { open: [], pick: [], drag: [] };
            let drop;
            if (end === 'placed')
              document.addEventListener(
                'drop',
                (e) => {
                  drop = { x: e.clientX, y: e.clientY };
                },
                { once: true, capture: true },
              );
            const start = performance.now();
            function sample(now) {
              const cue = pointer.parentElement.classList;
              if (cue.contains(end)) return resolve({ traces, drop });
              if (now - start > 35000) return reject(Error('Did not reach ' + end));
              const name = Object.keys(traces).find((key) => cue.contains(key));
              if (name && Number(getComputedStyle(pointer).opacity) > 0.05) {
                const r = pointer.getBoundingClientRect();
                traces[name].push({
                  time: now,
                  x: r.left - pointer.offsetLeft,
                  y: r.top - pointer.offsetTop,
                });
              }
              requestAnimationFrame(sample);
            }
            requestAnimationFrame(sample);
          }),
        end,
      );
      for (const [name, points] of Object.entries(traces)) {
        if (!points.length) continue;
        const first = points[0],
          last = points.at(-1);
        const direct = distance(first, last);
        const length = points.slice(1).reduce((sum, p, i) => sum + distance(points[i], p), 0);
        const target =
          name === 'drag'
            ? null
            : await f
                .locator(
                  name === 'open'
                    ? 'button[data-chat-archive]'
                    : '[data-material-path="Morgen.png"] .lesson-material-thumb',
                )
                .boundingBox();
        const destination = target
          ? { x: target.x + target.width / 2, y: target.y + target.height / 2 }
          : drop;
        assert.ok(destination, 'No destination for ' + name);
        const miss = distance(last, destination);
        const moving = points.filter((p) => distance(first, p) > 1 && distance(last, p) > 1);
        assert.ok(moving.length > 5, 'Too few frames for ' + name);
        const duration = moving.at(-1).time - moving[0].time;
        // Measure the middle half of the same sampled interval. Dropping
        // both boundary frames shortens it by up to two frame periods.
        function atFraction(fraction) {
          const time = moving[0].time + duration * fraction;
          const i = moving.findIndex((point) => point.time >= time);
          const a = moving[i - 1], b = moving[i];
          const t = (time - a.time) / (b.time - a.time);
          return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
        }
        const share = distance(atFraction(0.25), atFraction(0.75)) / direct;
        assert.ok(share > 0.6 && share < 0.98, 'Check acceleration and braking for ' + name);
        console.log(
          engine.name(),
          width,
          name,
          Math.round(duration) + ' ms',
          'middle half', Math.round(share * 100) + '%',
          'path/direct/error (px)',
          ...[length, direct, miss].map(Math.round),
        );
        results.push({ name, length, direct, miss });
      }
    }
    assert.deepEqual(
      results.map((r) => r.name),
      ['open', 'pick', 'drag'],
    );
    for (const { name, length, direct, miss } of results) {
      assert.ok(direct > 40 && length <= direct * 1.04 + 2, name + ' detour or missing approach');
      assert.ok(miss < 2, name + ' missed target');
    }
  } finally {
    await browser.close();
  }
}
await Promise.all([verify(chromium, 1320, 840), verify(webkit, 960, 680)]);
