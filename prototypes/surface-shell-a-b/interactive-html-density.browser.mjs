// Run with Node. The Room case uses the logical surface inside a half-size outer window.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";
import { createServer } from "vite";
import { renderInteractiveMaterialHtml } from "./archive-server.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const cacheDir = await mkdtemp(join(tmpdir(), "tafelraum-density-"));
const entry = join(root, "density-fixture.js");
const sheet = renderInteractiveMaterialHtml({}, '<body><div data-tafelraum-paint>Ink</div></body>',
  { entry: "index.html", displayDensity: "v1" }, "index.html", new URL("http://localhost/index.html"));
const server = await createServer({
  root, cacheDir, configFile: false, logLevel: "error",
  server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true, include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"] },
  plugins: [{
    name: "html-density-test",
    resolveId(id) { if (id === "/density-fixture.js") return entry; },
    load(id) {
      if (id !== entry) return;
      return `
        import { createElement, useRef } from "react";
        import { createRoot } from "react-dom/client";
        import { useInteractiveHtmlDensity } from "./src/canvas/useInteractiveHtmlDensity";
        import { mountRoomSurface } from "./src/live/room-surface";

        function Material({ left, scale, covered }) {
          const ref = useRef(null);
          useInteractiveHtmlDensity(ref, "/sheet", scale, covered);
          return createElement("iframe", { ref, src: "/sheet", sandbox: "allow-scripts",
            style: { position: "absolute", left, top: 50, border: 0, width: 300, height: 200,
              transformOrigin: "0 0", transform: "scale(" + scale + ")" } });
        }
        if (location.pathname === "/room.html") window.__TAFELRAUM_ROOM_DENSITY__ = 2;
        if (!mountRoomSurface()) {
          const root = createRoot(document.getElementById("root"));
          window.place = props => root.render(createElement(Material, props));
          window.place({ left: innerWidth, scale: 2 });
        }`;
    },
    configureServer(vite) {
      vite.middlewares.use((request, response, next) => {
        const path = request.url.split("?")[0];
        if (!["/room.html", "/teacher", "/sheet"].includes(path)) return next();
        response.setHeader("Content-Type", "text/html");
        response.end(path === "/sheet" ? sheet :
          '<!doctype html><body style="margin:0;overflow:hidden"><div id="root"></div><script type="module" src="/density-fixture.js"></script>');
      });
    },
  }],
});

async function verify(browser, room) {
  const page = await browser.newPage({ viewport: room ? { width: 400, height: 275 } : { width: 800, height: 550 } });
  try {
    page.setDefaultTimeout(5000);
    await page.goto(server.resolvedUrls.local[0] + (room ? "room.html" : "teacher"));
    const host = room ? page.frameLocator("iframe") : page;
    const frame = host.locator("iframe");
    const ink = frame.contentFrame().locator("[data-tafelraum-paint]");
    await ink.waitFor({ state: "attached" });
    // The initial edge must be observed before the first pan.
    const left = await frame.evaluate(async element => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return element.getBoundingClientRect().left;
    });
    assert.equal(left, 800);
    async function check(density, { left = 100, scale = 2, covered = false } = {}) {
      await frame.evaluate((_, props) => window.place(props), { left, scale, covered });
      await frame.contentFrame().locator('html[data-tafelraum-density="' + density + '"]').waitFor({ state: "attached", timeout: 3000 });
    }
    await check(2);
    await check(1, { left: 800 });
    await check(2);
    await check(1, { covered: true });
    await check(2);
    await check(1, { scale: 1 });
    console.log(browser.browserType().name(), room ? "Room" : "teacher", "edge, cover and zoom passed");
  } finally { await page.close(); }
}

try {
  await server.listen();
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      await verify(browser, false);
      await verify(browser, true);
    } finally { await browser.close(); }
  }
} finally {
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
