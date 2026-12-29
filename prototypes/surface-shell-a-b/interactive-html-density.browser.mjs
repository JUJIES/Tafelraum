// Run with Node. The Room case uses the logical surface inside a half-size outer window.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";
import { createServer } from "vite";
import { renderInteractiveMaterialHtml } from "./archive-server.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const cacheDir = await mkdtemp(join(tmpdir(), "tafelraum-density-"));
const entry = join(root, "density-fixture.js");
const chart = join(root, "../../docs/agent-examples/starter-chart");
const manifest = JSON.parse(await readFile(join(chart, "manifest.json"), "utf8"));
const sheet = renderInteractiveMaterialHtml({}, await readFile(join(chart, manifest.entry), "utf8"),
  manifest, manifest.entry, new URL("http://localhost/index.html"));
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
            style: { position: "absolute", left, top: 50, border: 0, ...${JSON.stringify(manifest.defaultViewport)},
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

async function verify(browser, room, incoming) {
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
    const inside = frame.contentFrame();
    const geometry = () => ink.evaluate(layer => {
      const field = document.querySelector("#interval");
      return [innerWidth, document.body.scrollHeight, layer.parentElement.offsetWidth,
        field.offsetLeft, field.offsetTop, field.offsetWidth, document.querySelector("#reason").offsetTop];
    });
    const initial = await geometry();
    assert.deepEqual(initial.slice(0, 3), [794, 1123, 680]);
    // Relay only the state emitted by the material bridge between isolated views.
    await frame.evaluate((element, state) => {
      window.addEventListener("message", event => {
        if (event.source === element.contentWindow && event.data?.type === "tafelraum:interactive-state")
          window.answer = event.data.state;
      });
      if (state) element.contentWindow.postMessage({ type: "tafelraum:interactive-apply", state }, "*");
    }, incoming);
    const interval = inside.locator("#interval");
    const owner = await (await frame.elementHandle()).ownerFrame();
    const waitForAnswer = value => owner.waitForFunction(expected => window.answer?.interval === expected, value);
    if (incoming) await waitForAnswer(incoming.interval);
    assert.equal(await interval.inputValue(), incoming?.interval ?? "");
    async function check(density, { left = 100, scale = 2, covered = false } = {}) {
      await frame.evaluate((_, props) => window.place(props), { left, scale, covered });
      await frame.contentFrame().locator('html[data-tafelraum-density="' + density + '"]').waitFor({ state: "attached", timeout: 3000 });
      assert.deepEqual(await geometry(), initial);
      assert.deepEqual(await inside.locator("canvas").evaluate(c => [c.width, c.height]), [680*density, 260*density]);
    }
    await check(2);
    // A user-expanded answer must extend the logical scroll area even at 2×.
    const reason = inside.locator("#reason");
    await reason.evaluate(field => field.style.height = "600px");
    await reason.evaluate(async field => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (field.getBoundingClientRect().bottom > document.body.scrollHeight + 1)
        throw Error("Expanded answer is clipped at high density");
    });
    await reason.evaluate(field => field.style.removeProperty("height"));
    const value = room ? "10 bis 12 Uhr" : "10 Uhr";
    await interval.fill(value);
    await waitForAnswer(value);
    await check(1, { left: 800 });
    await check(2, { scale: 1.6 });
    await check(1, { covered: true });
    await check(2);
    await check(1, { scale: 1 });
    assert.equal(await interval.inputValue(), value);
    const answer = await frame.evaluate(() => window.answer);
    assert.deepEqual(answer, { interval: value, reason: "" });
    console.log(browser.browserType().name(), room ? "Room" : "teacher", "edge, cover and zoom passed");
    return answer;
  } finally { await page.close(); }
}

// A digital surface owns the same scroll position reported to annotations
// and Room. Exercise actual parent messages without modifying the worksheet.
async function verifyViewport(browser) {
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  try {
    page.setDefaultTimeout(5000);
    const html = renderInteractiveMaterialHtml({}, `<!doctype html><body>
      <div data-tafelraum-surface><main style="height:900px;padding:20px">
        <button style="height:48px;width:144px" onclick="this.textContent='OK'">Start</button>
      </main></div></body>`, manifest, manifest.entry, new URL("http://localhost/index.html"));
    await page.setContent('<iframe sandbox="allow-scripts" width="640" height="420"></iframe>');
    await page.evaluate(source => {
      window.addEventListener("message", e => {
        if (e.data.type === "tafelraum:interactive-scroll") window.reported = e.data.scrollY;
      });
      document.querySelector("iframe").srcdoc = source;
    }, html.toString());
    const frame = page.frameLocator("iframe");
    const viewport = frame.locator("[data-tafelraum-surface]");
    await viewport.waitFor();
    const send = data => page.evaluate(message =>
      document.querySelector("iframe").contentWindow.postMessage(message, "*"), data);
    const resize = async density => {
      await send({type:"tafelraum:display-density", density});
      await frame.locator(`html[data-tafelraum-density="${density}"]`).waitFor();
      assert.deepEqual(await viewport.evaluate(el => [el.offsetWidth, el.offsetHeight,
        Number(getComputedStyle(el).zoom)]), [640,420,density]);
    };
    await resize(2);
    await frame.getByRole("button").click();
    await send({type:"tafelraum:interactive-room-scroll", scrollX:0, scrollY:120});
    await page.waitForFunction(() => window.reported === 120);
    await resize(1);
    assert.equal(await viewport.evaluate(el => el.scrollTop), 120);
    assert.equal(await frame.getByRole("button").textContent(), "OK");
    console.log(browser.browserType().name(), "digital surface click and Room scroll passed");
  } finally { await page.close(); }
}

try {
  await server.listen();
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      await verifyViewport(browser);
      const teacher = await verify(browser, false);
      const room = await verify(browser, true, teacher);
      await verify(browser, false, room);
    } finally { await browser.close(); }
  }
} finally {
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
