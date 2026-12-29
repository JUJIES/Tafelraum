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
async function loadChart(folder) {
  const chart = join(root, "../..", folder);
  const manifest = JSON.parse(await readFile(join(chart, "manifest.json"), "utf8"));
  const sheet = renderInteractiveMaterialHtml({}, await readFile(join(chart, manifest.entry), "utf8"),
    manifest, manifest.entry, new URL("http://localhost/index.html"));
  return { manifest, sheet };
}
const native = await loadChart("docs/agent-examples/starter-chart");
const legacy = await loadChart("scripts/html-zoom-lab/fixtures/starter-chart");
assert.deepEqual(native.manifest.defaultViewport, legacy.manifest.defaultViewport);
assert.equal(native.manifest.displayDensity, undefined);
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

        const src = new URLSearchParams(location.search).has("legacy") ? "/legacy-sheet" : "/sheet";
        function Material({ left, scale, covered }) {
          const ref = useRef(null);
          useInteractiveHtmlDensity(ref, src, scale, covered);
          return createElement("iframe", { ref, src, sandbox: "allow-scripts",
            style: { position: "absolute", left, top: 50, border: 0, ...${JSON.stringify(native.manifest.defaultViewport)},
              transformOrigin: "0 0", transform: "scale(" + scale + ")" } });
        }
        if (location.pathname === "/room.html") window.__TAFELRAUM_ROOM_DENSITY__ = 2;
        if (!mountRoomSurface()) {
          window.densityReady = false;
          window.visibilityLog = [];
          const watch = new IntersectionObserver(entries => {
            for (const e of entries) window.visibilityLog.push([e.boundingClientRect.left, e.intersectionRatio, e.isIntersecting, e.rootBounds?.height, e.intersectionRect.height]);
          }, { threshold: Number.EPSILON });
          window.addEventListener("message", event => {
            if (event.data?.type === "tafelraum:density-ready" && event.source === document.querySelector("iframe")?.contentWindow) {
              window.densityReady = true;
              watch.observe(document.querySelector("iframe"));
            }
          });
          const root = createRoot(document.getElementById("root"));
          window.place = props => root.render(createElement(Material, props));
          window.place({ left: innerWidth, scale: 2 });
        }`;
    },
    configureServer(vite) {
      vite.middlewares.use((request, response, next) => {
        const path = request.url.split("?")[0];
        if (!["/room.html", "/teacher", "/sheet", "/legacy-sheet"].includes(path)) return next();
        response.setHeader("Content-Type", "text/html");
        response.end(path === "/sheet" ? native.sheet : path === "/legacy-sheet" ? legacy.sheet :
          // Match the full-size clipping area in src/styles.css. The absolute iframe contributes no flow height.
          '<!doctype html><style>html,body,#root{width:100%;height:100%;margin:0;overflow:hidden}#root{position:relative}</style>' +
          '<body><div id="root"></div><script type="module" src="/density-fixture.js"></script>');
      });
    },
  }],
});

async function verify(browser, isLegacy, room, incoming) {
  const page = await browser.newPage({ viewport: room ? { width: 400, height: 275 } : { width: 800, height: 550 } });
  try {
    page.setDefaultTimeout(5000);
    await page.goto(server.resolvedUrls.local[0] + (room ? "room.html" : "teacher") + (isLegacy ? "?legacy" : ""));
    const host = room ? page.frameLocator("iframe") : page;
    const frame = host.locator("iframe");
    const ink = frame.contentFrame().locator("figure svg");
    await ink.waitFor({ state: "attached" });
    // The bridge posts readiness on load, after the SVG enters the DOM.
    const owner = await (await frame.elementHandle()).ownerFrame();
    if (isLegacy) await owner.waitForFunction(() => window.densityReady);
    // The initial edge must be observed before the first pan.
    const left = await frame.evaluate(async element => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return element.getBoundingClientRect().left;
    });
    assert.equal(left, 800);
    const inside = frame.contentFrame();
    const geometry = () => ink.evaluate(layer => {
      const field = document.querySelector("#interval");
      return [innerWidth, document.body.scrollHeight, layer.getBoundingClientRect().width,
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
    const waitForAnswer = value => owner.waitForFunction(expected => window.answer?.interval === expected, value);
    if (incoming) await waitForAnswer(incoming.interval);
    assert.equal(await interval.inputValue(), incoming?.interval ?? "");
    async function check(density, { left = 100, scale = 2, covered = false } = {}) {
      await frame.evaluate((_, props) => window.place(props), { left, scale, covered });
      await owner.waitForFunction(({left, scale}) => {
        const rect = document.querySelector("iframe").getBoundingClientRect();
        return rect.left === left && Math.abs(rect.width - scale * 794) < 1;
      }, {left, scale});
      assert.equal(await frame.evaluate(el => document.elementFromPoint(110, 60) === el), left === 100);
      if (!isLegacy && browser.browserType().name() === "webkit") {
        const mac = await page.evaluate(() => /Macintosh/.test(navigator.userAgent) && !navigator.maxTouchPoints);
        if (mac) await inside.locator("html[data-tafelraum-scroll]").waitFor({
          state: scale > 1 && !covered ? "attached" : "detached",
        });
      }
      if (isLegacy) {
        await inside.locator('html[data-tafelraum-density="' + density + '"]').waitFor({ state: "attached", timeout: 3000 }).catch(async error => {
          console.error("Expected density", density, await owner.evaluate(() => ({
            visibility: document.visibilityState, observations: window.visibilityLog,
            rect: document.querySelector("iframe").getBoundingClientRect().toJSON(),
          })), "actual", await inside.locator("html").getAttribute("data-tafelraum-density"));
          throw error;
        });
        assert.deepEqual(await inside.locator("canvas").evaluate(c => [c.width, c.height]), [680*density, 260*density]);
      } else {
        assert.equal(await inside.locator("canvas, [data-tafelraum-density]").count(), 0);
        assert.equal(await ink.locator("polyline").evaluate(line => line.points.length), 5);
      }
      assert.deepEqual(await geometry(), initial);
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
    console.log(browser.browserType().name(), room ? "Room" : "teacher", isLegacy ? "v1" : "native", "edge, cover and zoom passed");
    return answer;
  } finally { await page.close(); }
}

// A digital surface owns the same scroll position reported to annotations
// and Room. Exercise actual parent messages without modifying the worksheet.
async function verifyViewport(browser) {
  const {manifest} = legacy;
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

// Synthetic precision wheel / touch sequences inside the real sandbox bridge.
// Explicit host messages also exercise the Mac route on non-Mac CI workers.
async function verifyScroll(browser, room) {
  const page = await browser.newPage();
  try {
    page.setDefaultTimeout(5000);
    const html = renderInteractiveMaterialHtml({}, `<!doctype html><body style="margin:0">
      <textarea style="box-sizing:border-box;width:240px;height:80px">${"Line\n".repeat(80)}</textarea>
      <main style="height:1200px">End</main></body>`, native.manifest, native.manifest.entry, new URL("http://localhost/index.html"));
    await page.setContent('<iframe sandbox="allow-scripts" width="640" height="420"></iframe>');
    await page.evaluate(source => {
      window.events = [];
      window.addEventListener("message", e => window.events.push(e.data));
      document.querySelector("iframe").srcdoc = source;
    }, html.toString());
    const frame = page.frameLocator("iframe");
    const field = frame.locator("textarea");
    await field.waitFor();
    const send = data => page.evaluate(message =>
      document.querySelector("iframe").contentWindow.postMessage(message, "*"), data);
    const check = name => page.waitForFunction(type => window.events.some(e => e.type === type), "tafelraum:interactive-" + name);
    const dimensions = () => field.evaluate(el => [el.value,el.offsetWidth,el.offsetHeight,el.scrollHeight]);
    const original = await dimensions();
    if (room) await send({type:"tafelraum:interactive-room-input"});
    await send({type:"tafelraum:interactive-scroll-mode", enlarged:true});
    await frame.locator("textarea[data-tafelraum-scroll]").waitFor();
    await field.focus();
    const actual = await field.evaluate(el => {
      const wheel = (deltaY, ctrlKey=false) => el.dispatchEvent(new WheelEvent("wheel",
        {bubbles:true,cancelable:true,clientX:24,clientY:24,deltaY,ctrlKey}));
      for (const dy of [16,8,4,2,1,.5,.5,.25,.25,.25,.25]) wheel(dy);
      wheel(100,true);
      const precise = el.scrollTop;
      const touch = (type,y) => {
        const event = new Event(type,{bubbles:true,cancelable:true});
        Object.defineProperty(event,"touches",{value:[{identifier:1,clientX:24,clientY:y}]});
        el.dispatchEvent(event);
      };
      touch("touchstart",60);
      touch("touchmove",25);
      touch("touchend",25);
      return [precise,el.scrollTop,scrollY,document.activeElement===el];
    });
    assert.deepEqual(actual,[33,68,0,true]);
    await check("zoom");
    if (room) await check("room-scroll-state");
    await field.evaluate(el => {
      el.scrollTop = el.scrollHeight;
      el.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,clientX:24,clientY:24,deltaY:40}));
    });
    assert.equal(await field.evaluate(() => scrollY),40);
    await check("scroll");
    await field.evaluate(el => el.blur());
    await frame.locator("body").evaluate(body => body.dispatchEvent(new KeyboardEvent("keydown",
      {key:"PageDown",bubbles:true,cancelable:true})));
    assert.ok(await field.evaluate(() => scrollY > 40));
    if (!room) {
      await field.evaluate(el => {
        window.scrollTo(0,document.body.scrollHeight);
        el.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,deltaY:20}));
      });
      await check("wheel-pan");
    }
    const position = await field.evaluate(el => [el.scrollTop,scrollY]);
    await send({type:"tafelraum:interactive-scroll-mode", enlarged:false});
    await frame.locator("textarea[data-tafelraum-scroll]").waitFor({state:"detached"});
    assert.deepEqual(await dimensions(),original);
    assert.deepEqual(await field.evaluate(el => [el.scrollTop,scrollY]),position);
    console.log(browser.browserType().name(), room ? "Room" : "teacher", "precision wheel, touch and scroll restoration passed");
  } finally { await page.close(); }
}

try {
  await server.listen();
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      await verifyScroll(browser, false);
      await verifyScroll(browser, true);
      await verifyViewport(browser);
      for (const isLegacy of [false, true]) {
        const teacher = await verify(browser, isLegacy, false);
        const room = await verify(browser, isLegacy, true, teacher);
        await verify(browser, isLegacy, false, room);
      }
    } finally { await browser.close(); }
  }
} finally {
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
