// Exercise a disposable instance only. Run with node whole-sheet-check.mjs.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { webkit, chromium } = createRequire(
  new URL("../../prototypes/surface-shell-a-b/package.json", import.meta.url),
)("playwright");
const server = spawn(process.execPath, ["whole-sheet.mjs"], {
  cwd: import.meta.dirname,
  stdio: ["ignore", "pipe", "inherit"],
});
try {
  const url = String((await once(server.stdout, "data"))[0]).trim();
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({
        viewport: { width: 2048, height: 1500 },
      });
      await page.goto(url);
      await page.waitForSelector("nav output");
      await page.evaluate(async () => {
        const { port, api } = window.clipFixture;
        for (let i = 1; i < 9; i++)
          await port.placeInteractiveHtml(
            {
              id: "starter-chart",
              title: "Wetter",
              entry: "index.html",
              lessonId: "lesson-start",
              archiveMaterialPath: "material/interaktiv/starter-chart",
              defaultViewport: { width: 794, height: 1123 },
            },
            { clientX: 480, clientY: 440 },
          );
        api.updateScene({
          elements: api.getSceneElements().map((el, i) =>
            window.resizeSheet(el, {
              width: 794,
              height: 1123,
              x: (i % 3) * 820,
              y: Math.floor(i / 3) * 1150,
            }),
          ),
          appState: { selectedElementIds: {} },
        });
      });
      await page
        .locator("iframe[data-loaded]")
        .nth(8)
        .waitFor({ state: "attached" });
      const frames = page.frames().slice(1);
      assert.equal(frames.length, 9);
      let baseline;
      for (const z of [0.5, 1.1, 2, 1, 0.5, 2, 0.5]) {
        await page.evaluate(
          (value) =>
            window.labZoom(window.clipFixture.api, {
              zoom: { value },
              scrollX: 0,
              scrollY: 0,
            }),
          z,
        );
        await page.waitForTimeout(500);
        const values = await Promise.all(
          frames.map((f) =>
            f.evaluate(() => {
              const metrics = [
                ...document.querySelectorAll("h1,p,label,textarea,table"),
              ].map((el) => {
                // Compare actual line breaks. Glyph advances can differ by subpixels.
                const lines = [];
                if (el.matches("h1,p,label")) {
                  const r = document.createRange();
                  for (const m of el.firstChild.textContent.matchAll(/\S+/g)) {
                    r.setStart(el.firstChild, m.index);
                    r.setEnd(el.firstChild, m.index + m[0].length);
                    lines.push(Math.round(r.getBoundingClientRect().top));
                  }
                }
                const { x, y, width, height } = el.getBoundingClientRect();
                return [x, y, width, height, ...lines].map(Math.round);
              });
              return {
                metrics,
                high: document.querySelector("canvas").width === 1360,
              };
            }),
          ),
        );
        const count = values.filter((v) => v.high).length;
        console.log(engine.name(), z, count);
        baseline ??= values[0].metrics;
        for (const v of values) assert.deepEqual(v.metrics, baseline);
        assert.equal(count, z <= 1 ? 0 : z === 2 ? 2 : 6);
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
}
