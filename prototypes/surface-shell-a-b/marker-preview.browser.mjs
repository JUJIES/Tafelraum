// Run with Node. Exercise worker failure and fast erasure on the real CanvasSurface.
import assert from "node:assert/strict";
import {rm} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import react from "@vitejs/plugin-react";
import {chromium, webkit} from "playwright";
import {createServer} from "vite";
import {bindBrowserTestArchive, browserTestArchiveMiddleware, createBrowserTestArchive} from "../../scripts/browser-test-archive.mjs";
import {initializeEmptyArchive} from "./desktop-server.mjs";

async function check(page, origin) {
  await bindBrowserTestArchive(page.context(), origin);
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options);
        if (String(url).includes("marker-preview.worker")) window.markerWorker = this;
      }
    };
  });
  await page.goto(origin + "/src/live/clip.browser.html?lesson=lesson-start");
  await page.waitForFunction(() => window.clipFixture?.port?.initialScene.ready);
  await page.getByRole("button", {name: "Marker", exact: true}).click();
  const scene = () => page.evaluate(() => window.clipFixture.api.getSceneElements().map(e => e.customData?.role));
  for (const fault of ["cancel", "error", "messageerror"]) {
    await page.mouse.move(120, 250);
    await page.mouse.down();
    // A bend keeps the automatic straightening timer from repainting the stationary stroke.
    await page.mouse.move(430, 550, {steps: 4});
    await page.mouse.move(1100, 250, {steps: 5});
    await page.locator("canvas.marker-preview").waitFor();
    assert.deepEqual(await scene(), []);
    await page.evaluate(async fault => {
      window.markerWorker.dispatchEvent(fault === "messageerror"
        ? new MessageEvent(fault) : new ErrorEvent("error", {cancelable: true}));
      if (fault === "cancel") window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape"}));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, fault);
    assert.equal(await page.locator("canvas.marker-preview").count(), 0);
    assert.deepEqual(await page.evaluate(() => window.clipFixture.port.getInkInputState()),
      {active: fault !== "cancel", commitRevision: 0});
    assert.deepEqual(await scene(), fault === "cancel" ? [] : ["marker-ribbon"], fault + " before any pointer move");
    if (fault === "error") await page.keyboard.press("Escape");
    await page.mouse.up();
    if (fault === "messageerror") {
      assert.deepEqual(await scene(), ["marker-ribbon"]);
      await page.evaluate(() => window.clipFixture.port.undo());
    }
    assert.deepEqual(await scene(), []);
  }

  await page.mouse.move(680, 460);
  await page.mouse.down();
  await page.mouse.move(800, 460, {steps: 4});
  await page.mouse.up();
  assert.deepEqual(await scene(), ["marker-ribbon"]);
  await page.getByRole("button", {name: "Radierer", exact: true}).click();
  for (const sweep of ["pause before lift", "lift past pending move", "return before paint"]) {
    await page.locator("canvas.excalidraw__canvas.interactive").first().evaluate(async (canvas, sweep) => {
      const send = (type, clientY) => canvas.dispatchEvent(new PointerEvent(type, {
        pointerType: "mouse", pointerId: 1, isPrimary: true, clientX: 730, clientY,
        buttons: type === "pointerup" ? 0 : 1, button: type === "pointermove" ? -1 : 0, bubbles: true,
      }));
      send("pointerdown", 360);
      // WebKit can deliver all twelve moves in the same animation frame.
      const steps = sweep === "lift past pending move" ? 1 : 12;
      for (let i = 1; i <= steps; i++) send("pointermove", 360 + 200 * i / 12);
      if (sweep === "pause before lift") {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }
      send("pointerup", sweep === "return before paint" ? 360 : 560);
    }, sweep);
    assert.deepEqual(await scene(), [], sweep);
    await page.evaluate(() => window.clipFixture.port.undo());
    assert.deepEqual(await scene(), ["marker-ribbon"], sweep + " undo");
  }
}

for (const engine of [chromium, webkit]) {
  const archive = await createBrowserTestArchive();
  let server, browser;
  try {
    await initializeEmptyArchive(archive);
    server = await createServer({
      root: fileURLToPath(new URL(".", import.meta.url)), cacheDir: join(archive, "vite"), configFile: false,
      define: {__TAFELRAUM_VERSION__: JSON.stringify("marker-test")},
      server: {host: "127.0.0.1", port: 0, watch: null, hmr: false},
      plugins: [react(), {name: "marker-archive", configureServer(vite) {
        vite.middlewares.use(browserTestArchiveMiddleware(archive));
      }}],
    });
    await server.listen();
    browser = await engine.launch();
    const page = await browser.newPage({viewport: {width: 1360, height: 840}});
    await check(page, "http://127.0.0.1:" + server.httpServer.address().port);
    console.log(engine.name(), "marker worker fallback, cancel, fast eraser and undo passed");
  } finally {
    await browser?.close();
    await server?.close();
    await rm(archive, {recursive: true, force: true});
  }
}
