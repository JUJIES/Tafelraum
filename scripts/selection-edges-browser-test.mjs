// Run through widget-browser-test.mjs with its isolated lesson and server.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { bindBrowserTestArchive } from './browser-test-archive.mjs';

const { chromium, webkit } = await import(pathToFileURL(process.argv[2]).href);
const origin = 'http://127.0.0.1:' + process.env.LIVE_CANVAS_HOST_PORT;
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await bindBrowserTestArchive(page.context(), origin);
    await page.goto(origin + '/src/live/clip.browser.html?theme=dark&lesson=synthetic-edges-' + Date.now());
    await page.waitForFunction(() => window.clipFixture?.port && window.clipFixture.api?.getAppState().isLoading === false);
    await page.evaluate(() => window.clipFixture.port.placeWheel({ clientX: 550, clientY: 440 }));
    const wheel = page.locator('.wheel-widget');
    await wheel.waitFor();
    // Simulate fractional output scaling after the scene has been painted.
    // Reading the source canvas alone misses rows dropped by the compositor.
    await page.addStyleTag({ content: 'canvas.interactive { transform-origin: 0 0; transform: scale(.9); }' });
    const canvas = await page.locator('canvas.interactive').boundingBox();
    for (let offset = 0; offset < 10; offset++) {
      await page.evaluate(async offset => {
        window.clipFixture.api.updateScene({ appState: { scrollX: offset, scrollY: offset } });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }, offset);
      const box = await wheel.boundingBox();
      const png = await page.screenshot({clip: canvas});
      const edges = await page.evaluate(async ({ image, canvas, box }) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + image;
        await img.decode();
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.canvas.width = img.width;
        ctx.canvas.height = img.height;
        ctx.drawImage(img, 0, 0);
        const x = (box.x - canvas.x) * .9, y = (box.y - canvas.y) * .9;
        // Sample near the first corner, away from handles and the dial.
        const contrast = (x, y, w, h) => {
          const red = ctx.getImageData(x, y, w, h).data.filter((_, i) => i % 4 === 0);
          return Math.max(...red) - Math.min(...red);
        };
        return {
          top: contrast(x + 40, y - 10, 1, 21),
          bottom: contrast(x + 40, y + box.height * .9 - 10, 1, 21),
          left: contrast(x - 10, y + 40, 21, 1),
          right: contrast(x + box.width * .9 - 10, y + 40, 21, 1),
        };
      }, { image: png.toString('base64'), canvas, box });
      for (const [edge, contrast] of Object.entries(edges)) {
        assert.ok(contrast > 55, `${engine.name()} offset ${offset}: ${edge} contrast ${contrast}`);
      }
    }
    console.log(engine.name(), 'all four selection edges survive fractional output scaling');
  } finally {
    await browser.close();
  }
}
