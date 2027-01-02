// Local teacher and Room with an empty synthetic lesson, no provider or external server.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { localExcalidrawFonts } from "../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts";
import { createArchiveMiddleware } from "../prototypes/surface-shell-a-b/archive-server.mjs";
import { initializeEmptyArchive } from "../prototypes/surface-shell-a-b/desktop-server.mjs";

const root = fileURLToPath(new URL("../prototypes/surface-shell-a-b/", import.meta.url));
const require = createRequire(root + "package.json");
const { createServer } = await import(require.resolve("vite"));
const { default: react } = await import(require.resolve("@vitejs/plugin-react"));
const playwright = require("playwright");
const { expect } = require("playwright/test");
const temp = await mkdtemp(join(tmpdir(), "canvas-cover-"));
let server, browser;
try {
  const archive = join(temp, "archive");
  await initializeEmptyArchive(archive);
  server = await createServer({
    root,
    configFile: false,
    cacheDir: join(temp, "vite"),
    define: { __TAFELRAUM_VERSION__: JSON.stringify("canvas-cover-check") },
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    plugins: [
      react(),
      localExcalidrawFonts(),
      {
        name: "room-archive",
        configureServer(vite) {
          vite.middlewares.use(createArchiveMiddleware(archive));
        },
      },
    ],
  });
  await server.listen();
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  const engine = playwright[process.argv[2] ?? "chromium"];
  browser = await engine.launch();
  const context = await browser.newContext({ viewport: { width: 1920, height: 1000 }, hasTouch: true });
  context.setDefaultTimeout(10000);
  context.setDefaultNavigationTimeout(30000);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const coverButton = page.locator(".cover-tool");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const covers = page.locator(".jade-layer .jade-mask:not(.leaving)");
  const key = (type) =>
    page.evaluate(
      (type) =>
        window.dispatchEvent(new KeyboardEvent(type, { code: "Backquote", key: "Dead", bubbles: true, cancelable: true })),
      type,
    );
  const press = async () => {
    await key("keydown");
    await key("keyup");
  };
  await page.goto(origin + "/?dev=1");
  await expect(coverButton).toBeEnabled();
  const group = page.locator(".toolbar .tool-group");
  await expect(group.locator('[data-tool="shape"] + .laser-tool-wrap + .cover-tool + .live-clip-tool')).toHaveCount(1);
  // Moving the camera between groups must preserve the centre of its animated lens.
  await expect(group.locator(".camera circle").first()).toHaveCSS("transform-box", "fill-box");
  const icon = coverButton.locator("svg.roller-gesture");
  await expect(icon).toBeVisible();
  await expect(icon).toHaveAttribute("data-raised", "false");
  await icon.hover();
  await expect.poll(() => icon.evaluate(svg =>
    svg.getAnimations({ subtree: true }).map(animation => animation.effect.target.dataset.part).sort(),
  )).toEqual(["bar", "handle", "sheet", "sleeve", "wrap"]);
  await page.mouse.move(440, 300);
  await expect.poll(() => icon.evaluate(svg => svg.getAnimations({ subtree: true }).length)).toBe(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await icon.hover();
  await page.waitForTimeout(210);
  assert.equal(await icon.evaluate(svg => svg.getAnimations({ subtree: true }).length), 0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await press();
  await expect(coverButton).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".toolbar-items [aria-pressed=true]")).toHaveCount(1);
  await expect.poll(() => coverButton.evaluate(button => {
    const strip = document.querySelector(".tool-indicator").getBoundingClientRect();
    const box = button.getBoundingClientRect();
    return strip.width > strip.height
      ? Math.abs(strip.x + strip.width / 2 - box.x - box.width / 2)
      : Math.abs(strip.y + strip.height / 2 - box.y - box.height / 2);
  })).toBeLessThan(1);
  await page.mouse.move(440, 300);
  await page.mouse.down();
  await page.mouse.move(790, 480, { steps: 5 });
  await page.mouse.up();
  await expect(covers).toHaveCount(1);
  await expect(coverButton).toHaveAccessibleName("Aufdecken");
  await expect(icon).toHaveAttribute("data-raised", "true");
  // The mask extends slightly past the native stroke for antialiasing.
  // Its centre and the actual hit target must move together during the slide.
  for (const selector of [".archive-toggle", ".archive-edge"]) {
    const { gap, travel } = await page.evaluate(async (selector) => {
      const rect = s => document.querySelector(s).getBoundingClientRect();
      const start = rect(".workspace").left;
      // WebKit can advance the shared compositor translation between rect reads,
      // even inside one frame. Compare only a pair from the same canvas position.
      const coverBoxes = () => {
        for (let i = 0; i < 5; i++) {
          const left = rect(".canvas-engine").left;
          const mask = rect(".jade-mask:not(.leaving)"), hit = rect(".cover-hit");
          if (left === rect(".canvas-engine").left) return { mask, hit };
        }
        throw Error("Could not sample cover geometry at a single canvas position");
      };
      document.querySelector(selector).click();
      let gap = 0;
      do {
        await new Promise(requestAnimationFrame);
        const { mask, hit } = coverBoxes();
        gap = Math.max(gap, Math.abs(hit.width - 350), Math.abs(hit.height - 180),
          Math.abs(mask.x + mask.width / 2 - hit.x - hit.width / 2),
          Math.abs(mask.y + mask.height / 2 - hit.y - hit.height / 2));
      } while (document.querySelector(".app-shell").getAnimations().some(a => a.transitionProperty === "--archive-progress"));
      return { gap, travel: Math.abs(rect(".workspace").left - start) };
    }, selector);
    assert.ok(travel > 100);
    assert.ok(gap < 1, "Cover target drift: " + gap);
  }
  if (process.env.COVER_SCREENSHOT) await page.screenshot({ path: process.env.COVER_SCREENSHOT });
  await page.locator(".cover-face").click();
  await expect(covers).toHaveCount(1);
  await page.locator('.image-roller[data-edge="left"] .roller-pull').click();
  await expect(covers).toHaveCount(0);
  await page.locator(".roller-pull").click();
  await expect.poll(()=>covers.locator(".roller-hem").evaluate(el=>new DOMMatrix(el.style.transform).m42)).toBeCloseTo(350,1);
  await expect(covers).toHaveCount(1);
  const face = page.locator(".cover-face");
  const area = await face.boundingBox();
  await page.mouse.move(area.x+80,area.y+90);
  await page.mouse.down();
  await page.mouse.move(area.x+110,area.y+110,{steps:5});
  await page.mouse.up();
  await expect.poll(async()=> (await face.boundingBox()).x).toBeCloseTo(area.x+30,0);
  await expect(page.locator(".roller-corners")).toHaveCount(0);
  await face.dblclick();
  const corner = await page.locator(".roller-corners .is-south-east").boundingBox();
  await page.mouse.move(corner.x+corner.width/2,corner.y+corner.height/2);
  await page.mouse.down();
  await page.mouse.move(corner.x+corner.width/2+40,corner.y+corner.height/2+30,{steps:5});
  await page.mouse.up();
  await expect.poll(async()=> (await face.boundingBox()).width).toBeCloseTo(390,0);
  await expect.poll(async()=> (await face.boundingBox()).height).toBeCloseTo(210,0);
  await page.locator(".cover-face").hover();
  await page.keyboard.press("Delete");
  await expect(covers).toHaveCount(0);
  console.log("App toolbar, German dead key and free area deletion passed");
  await page.goto(origin + "/src/live/clip.browser.html?lesson=lesson-start");
  await page.waitForFunction(() => window.clipFixture?.port?.initialScene.ready);
  await button("Testinhalt").click();
  await button("Auswahl").click();
  const select = (indices) =>
    page.evaluate((indices) => {
      const { api } = window.clipFixture;
      const elements = api.getSceneElements();
      api.updateScene({
        appState: {
          selectedElementIds: Object.fromEntries(indices.map((i) => [elements[i].id, true])),
          selectedGroupIds: {},
        },
      });
    }, indices);
  await select([0, 2]);
  await expect(coverButton).toContainText("2");
  await press();
  await expect(covers).toHaveCount(2);
  await expect(coverButton).toHaveAttribute("aria-label", "Aufdecken");
  await press();
  await expect(covers).toHaveCount(0);
  await expect(page.locator(".cover-tab")).toHaveCount(2);
  await coverButton.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Alle wieder abdecken" }).click();
  await expect(covers).toHaveCount(2);
  await select([]);
  await expect(coverButton).toHaveAttribute("aria-label", "Abdecken");
  const mask = covers.first();
  const box = await mask.boundingBox();
  const pane = await mask.locator(".jade-pane").elementHandle();
  await key("keydown");
  await expect(coverButton).toHaveAttribute("aria-pressed", "true");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 10 });
  await expect(page.locator(".cover-target")).toHaveCount(0);
  assert.ok(await pane.evaluate((el) => el.isConnected), "Hover preserves the original light animation");
  await page.mouse.click(box.x + 50, box.y + 50);
  await expect(covers).toHaveCount(1);
  await page.mouse.click(box.x + 50, box.y + 50);
  await key("keyup");
  await expect(covers).toHaveCount(2);
  await expect(coverButton).toHaveAttribute("aria-pressed", "false");
  await page.locator(".cover-face").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Abdeckung entfernen" }).click();
  await expect(covers).toHaveCount(1);
  assert.equal(
    await page.evaluate(
      () => window.clipFixture.api.getSceneElements().filter((e) => e.type === "rectangle" && !e.customData?.role).length,
    ),
    3,
  );
  console.log("Batch reveal, reset, held shortcut, stable hover and removal passed");
  await button("Lange Textbox").click();
  await coverButton.click();
  await expect(covers).toHaveCount(1);
  await page.locator(".cover-face").click();
  await page.locator(".cover-tab.text-tab").click();
  await expect(covers).toHaveCount(1);
  await page.evaluate(() => window.clipFixture.port.flushPersistence());
  await page.reload();
  await button("Auswahl").click();
  await expect(covers).toHaveCount(1);
  await page.locator(".cover-face").click();
  await expect(covers).toHaveCount(0);

  console.log("Text tab, reload and reveal passed");
  await page.evaluate(async () => {
    const { api, port } = window.clipFixture;
    api.updateScene({ elements: [], appState: { selectedElementIds: {} } });
    const sheet = document.createElement("canvas");
    sheet.width = 400;
    sheet.height = 570;
    const g = sheet.getContext("2d");
    g.fillStyle = "white";
    g.fillRect(0, 0, 400, 570);
    g.fillStyle = "black";
    g.font = "24px sans-serif";
    g.fillText("Arbeitsblatt · Seite 1", 36, 80);
    await port.placeImages(
      [
        {
          id: crypto.randomUUID(),
          dataUrl: sheet.toDataURL(),
          mimeType: "image/png",
          pixelWidth: 400,
          pixelHeight: 570,
          source: { fileName: "Test.pdf", kind: "pdf-page", pageNumber: 1 },
        },
      ],
      { clientX: 440, clientY: 460 },
    );
  });
  await select([]);
  await coverButton.click();
  await page.getByRole("radio", { name: "Tafelblau", exact: true }).click();
  await page.getByRole("radio", { name: "Segeltuch", exact: true }).click();
  const mount = await page.evaluate(async () => {
    const { sceneCoordsToViewportCoords } = await import("/@id/@excalidraw/excalidraw");
    const { api } = window.clipFixture;
    const image = api.getSceneElements()[0];
    return sceneCoordsToViewportCoords({ sceneX: image.x + 5, sceneY: image.y + image.height / 2 }, api.getAppState());
  });
  await page.touchscreen.tap(mount.x, mount.y);
  const pull = page.locator('.image-roller[data-edge="left"] .roller-pull');
  await expect(pull).toBeVisible();
  await expect(covers).toHaveCount(0);
  const handle = await pull.boundingBox();
  await page.mouse.move(handle.x + 22, handle.y + 22);
  await page.mouse.down();
  await page.mouse.move(handle.x + 22, handle.y + 12);
  await expect(covers).toHaveCount(0);
  await page.mouse.move(handle.x + 150, handle.y + 22, { steps: 6 });
  await page.mouse.up();
  await expect(covers).toHaveCount(1);
  await page.evaluate(() => window.clipFixture.port.undo());
  await expect(covers).toHaveCount(0);
  await expect(pull).toBeVisible();
  await page.evaluate(() => window.clipFixture.port.redo());
  await expect(covers).toHaveCount(1);
  await page.evaluate(() => window.clipFixture.port.flushPersistence());
  await page.reload();
  await button("Auswahl").click();
  await expect(pull).toBeVisible();
  await expect(page.locator('.roller-cloth[data-direction="left"]')).toHaveCount(1);
  await expect(covers.locator(".roller-drape")).toHaveCSS("background-color","rgb(51, 110, 148)");
  const pin = await covers.locator(".roller-rod b").first().boundingBox();
  const roll = await covers.locator(".roller-winding").boundingBox();
  await pull.tap();
  await expect(covers).toHaveCount(0);
  await pull.tap();
  await page.waitForFunction(()=>window.clipFixture.api.getSceneElements().some(e=>
    e.customData?.roller===1 && e.customData.coverRect.width===1));
  assert.ok((await covers.locator(".roller-winding").boundingBox()).width < roll.width);
  assert.equal((await covers.locator(".roller-rod b").first().boundingBox()).width,pin.width);
  await expect.poll(()=>pull.evaluate(el=>new DOMMatrix(el.style.transform).m41)).toBeCloseTo(0,1);
  const closed = await pull.boundingBox();
  await page.mouse.move(closed.x+22,closed.y+22);
  await page.mouse.down();
  await page.mouse.move(closed.x+62,closed.y+22,{steps:5});
  await expect(page.locator(".roller-cord.ready")).toHaveCount(1);
  await page.mouse.up();
  await expect(covers).toHaveCount(0);
  await page.locator(".roller-shaft").hover();
  await page.locator(".roller-shaft button").click();
  await expect(pull).toHaveCount(0);
  console.log("Touch mounting, partial pull, undo/redo and PDF roller reload passed");
  // Reselect the exposed sheet through the canvas after the archive reload.
  await page.mouse.click(mount.x + 120, mount.y);
  await expect(coverButton).toHaveAttribute("data-hint", "Abdecken");
  await coverButton.click();
  await expect(covers).toHaveCount(1);
  await page.locator(".cover-face").click();
  await expect(covers).toHaveCount(0);
  await page.route("**/materials/interactive/live-canvas-html/index.html*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><input aria-label="Antwort" style="position:absolute;left:120px;top:100px">',
    }),
  );
  await page.evaluate(() => window.clipFixture.api.updateScene({ elements: [], appState: { selectedElementIds: {} } }));
  await button("Test-HTML").click();
  const frame = page.locator(".interactive-html-canvas-frame");
  const input = frame.frameLocator("iframe").getByLabel("Antwort");
  await input.fill("42");
  await select([0]);
  await coverButton.click();
  await expect(frame).toHaveClass(/is-fully-covered/);
  await expect(covers).toHaveCount(1);
  await page.locator(".cover-face").click();
  await expect(frame).not.toHaveClass(/is-fully-covered/);
  await expect(input).toHaveValue("42");
  await input.fill("43");
  await expect(input).toHaveValue("43");
  console.log("Rendered PDF page and interactive HTML input after reveal passed");
  await page.evaluate(() => {
    const { api, port } = window.clipFixture;
    api.updateScene({ elements: [], appState: { selectedElementIds: {} } });
    port.placeInteractiveHtml(
      {
        id: "live-canvas-html",
        lessonId: "lesson-start",
        entry: "index.html",
        title: "A4",
        archiveMaterialPath: "material/interaktiv/live-canvas-html",
        defaultViewport: { width: 794, height: 1123 },
        print: { entry: "index.html", page: "A4", orientation: "portrait", mode: "template", layout: "shared-pages" },
      },
      { clientX: 680, clientY: 490 },
    );
  });
  await expect(input).toBeVisible();
  await select([0]);
  await coverButton.click();
  await expect(frame).toHaveClass(/is-fully-covered/);
  await page.locator(".cover-face").click();
  await expect(input).toBeVisible();
  await button("Testinhalt").click();
  await page.evaluate(() => {
    const { api } = window.clipFixture;
    const shapes = api
      .getSceneElements()
      .filter((el) => el.type === "rectangle")
      .slice(0, 2)
      .map((el, i) => ({ ...el, type: i ? "diamond" : "ellipse", roundness: null, version: el.version + 1 }));
    api.updateScene({ elements: shapes, appState: { selectedElementIds: { [shapes[0].id]: true } } });
  });
  await coverButton.click();
  await expect(covers).toHaveCount(1);
  await select([0, 1]);
  await expect(coverButton).toContainText("2");
  await coverButton.click();
  await expect(covers).toHaveCount(2);
  await expect(page.locator(".jade-layer .shaped")).toHaveCount(2);
  await coverButton.click();
  await expect(covers).toHaveCount(0);
  await page.evaluate(() => window.clipFixture.port.undo());
  await expect(covers).toHaveCount(2);
  await page.evaluate(() => window.clipFixture.port.redo());
  await expect(covers).toHaveCount(0);
  console.log("A4 HTML worksheet, mixed shape selection and batch undo/redo passed");
  for (const type of ["ellipse", "diamond", "text"]) {
    const point = await page.evaluate(async type => {
      const { api } = window.clipFixture;
      const { convertToExcalidrawElements, sceneCoordsToViewportCoords } = await import("/@id/@excalidraw/excalidraw");
      const [target] = convertToExcalidrawElements([{type,x:380,y:240,
        ...(type==="text"?{text:"Auflösung",fontSize:48}:{width:300,height:180,backgroundColor:"#ffcc00"})}]);
      api.updateScene({elements:[target],appState:{selectedElementIds:{},selectedGroupIds:{},scrollX:0,scrollY:0}});
      return sceneCoordsToViewportCoords({sceneX:target.x+target.width/2,sceneY:target.y+target.height-6},api.getAppState());
    }, type);
    await coverButton.click();
    await page.mouse.move(point.x,point.y);
    await page.locator('.image-roller.preview[data-edge="bottom"]').waitFor();
    await page.mouse.click(point.x,point.y);
    await page.locator('.roller-pull').click();
    await page.waitForFunction(()=>window.clipFixture.api.getSceneElements().some(e=>
      e.type==="rectangle" && e.customData?.roller===1 && e.customData.coverRect.height===1));
    await expect(covers.locator('.roller-hem')).toHaveCount(1);
    await page.locator('.roller-shaft').hover();
    await page.locator('.roller-shaft button').click();
    await expect(covers).toHaveCount(0);
  }
  console.log("Rectangular roller on ellipse, diamond and text passed");
  // Use real pointer events, including the canvas marquee around a plain neighbour.
  const ownerId = await page.evaluate(async () => {
    const { api } = window.clipFixture;
    const { convertToExcalidrawElements } = await import("/@id/@excalidraw/excalidraw");
    const elements = convertToExcalidrawElements(
      [360, 1000].map((x) => ({
        type: "rectangle",
        x,
        y: 280,
        width: 220,
        height: 180,
        backgroundColor: "#ffcc00",
        fillStyle: "solid",
      })),
    );
    api.updateScene({
      elements,
      appState: { selectedElementIds: {}, selectedGroupIds: {}, scrollX: 0, scrollY: 0, zoom: { value: 1 } },
    });
    return elements[0].id;
  });
  const drag = async (x, y, dx, dy) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
  };
  const geometry = () =>
    page.evaluate(() => {
      const { api } = window.clipFixture;
      return api.getSceneElements().map((e) => [e.x, e.y, !!api.getAppState().selectedElementIds[e.id]]);
    });
  const bound = page.locator(".roller-area:not(.free) .cover-face");
  const free = page.locator(".roller-area.free .cover-face");
  await coverButton.click();
  const originPoint = await page.evaluate(async () => {
    const { sceneCoordsToViewportCoords } = await import("/@id/@excalidraw/excalidraw");
    return sceneCoordsToViewportCoords({ sceneX: 360, sceneY: 280 }, window.clipFixture.api.getAppState());
  });
  const { x: ox, y: oy } = originPoint;
  await page.mouse.click(ox + 110, oy + 6);
  await page.locator(".roller-pull").click();
  await page.waitForFunction(() =>
    window.clipFixture.api.getSceneElements().some((e) => e.customData?.coverRect?.height === 1),
  );
  await bound.click();
  await expect(page.locator(".roller-options")).toBeVisible();
  await expect(page.locator("[data-roller-picked]")).toHaveCount(1);
  await page.getByRole("radio", { name: "Sand", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => window.clipFixture.api.getSceneElements().find((e) => e.customData?.roller)?.customData.finish.color,
      ),
    )
    .toBe(3);
  await drag(ox + 90, oy + 80, 40, 25);
  assert.deepEqual((await geometry())[0], [360, 280, false]);
  await bound.dblclick();
  await expect(page.locator(".roller-options")).toHaveCount(0);
  await expect.poll(async () => (await geometry())[0][2]).toBe(true);
  await drag(ox + 90, oy + 80, 40, 25);
  await expect.poll(async () => (await geometry())[0][0]).toBe(400);
  await page.mouse.click(ox - 60, oy - 50);
  await coverButton.click();
  await drag(ox + 315, oy, 240, 165);
  await bound.click();
  await free.click({ modifiers: ["Shift"] });
  await expect(page.locator("[data-roller-picked]")).toHaveCount(2);
  await expect(coverButton).toContainText("2");
  await press();
  await expect(covers).toHaveCount(0);
  await coverButton.click();
  await expect(covers).toHaveCount(2);
  await drag(ox - 60, oy - 60, 1000, 340);
  await expect.poll(async () => (await geometry()).filter((e) => e[2]).length).toBe(4);
  await expect(coverButton).toContainText("2");
  const before = await geometry();
  await drag(ox + 395, oy + 70, 45, 36);
  await expect
    .poll(async () => (await geometry()).map(([x, y]) => [x, y]))
    .toEqual(before.map(([x, y]) => [x + 45, y + 36]));
  await press();
  await expect(covers).toHaveCount(0);
  await press();
  await expect(covers).toHaveCount(2);
  await expect.poll(async () => (await free.boundingBox()).x).toBeCloseTo(ox + 360, 0);
  await drag(ox + 145, oy + 140, -30, -20);
  await expect
    .poll(async () => (await geometry()).map(([x, y]) => [x, y]).sort())
    .toEqual(before.map(([x, y]) => [x + 15, y + 16]).sort());
  await expect.poll(async () => (await free.boundingBox()).x).toBeCloseTo(ox + 330, 0);
  await page.mouse.click(ox - 60, oy - 50);
  await free.dblclick();
  await expect(page.locator(".roller-corners")).toHaveCount(1);
  await expect(page.locator(".roller-options")).toHaveCount(0);
  await bound.tap();
  await bound.tap();
  await expect.poll(async () => (await geometry())[0][2]).toBe(true);
  await expect(page.locator(".roller-corners")).toHaveCount(0);
  await expect(covers).toHaveCount(2);
  await press();
  await expect(covers).toHaveCount(1);
  await expect(free).toBeVisible();
  await press();
  await expect(covers).toHaveCount(2);
  await expect(page.locator('[data-roller-owner="' + ownerId + '"].roller-area')).toHaveCount(1);
  console.log("Fabric, double-click, Shift, mixed marquee movement and repeated batch toggle passed");
  // Verify native content after revealing, not just pixels behind the fabric.
  const strokes = () => page.evaluate(() => window.clipFixture.api.getSceneElements()
    .filter(e=>e.type==="freedraw"||e.customData?.role==="marker-ribbon")
    .map(e=>({id:e.id, right:e.x+e.width})));
  for(const placement of ["bound","free"]){
    await button("Auswahl").click();
    const shapeId = await page.evaluate(async () => {
      const {api}=window.clipFixture;
      const {convertToExcalidrawElements}=await import("/@id/@excalidraw/excalidraw");
      const [shape]=convertToExcalidrawElements([{type:"rectangle",x:360,y:280,width:220,height:180,
        backgroundColor:"#ffcc00",fillStyle:"solid"}]);
      api.updateScene({elements:[shape],appState:{selectedElementIds:{},selectedGroupIds:{}}});
      return shape.id;
    });
    const checkShape = async () => assert.equal(await page.evaluate(id=>
      window.clipFixture.api.getSceneElements().some(e=>e.id===id),shapeId),true,"Owner must survive erasing");
    await button("Stift").click();
    await drag(ox+40,oy+35,130,0);
    await drag(ox+40,oy+150,130,0);
    await button("Marker").click();
    await drag(ox+85,oy+75,60,0);
    await expect.poll(async()=> (await strokes()).length).toBe(3);
    const original=await strokes();
    await button("Auswahl").click();
    await coverButton.click();
    if(placement==="bound"){
      await page.mouse.click(ox+110,oy+6);
      await page.locator(".roller-pull").click();
      await page.waitForFunction(()=>window.clipFixture.api.getSceneElements().some(e=>e.customData?.coverRect?.height===1));
      await drag(ox+55,oy+180,0,-70);
    }else await drag(ox+15,oy,190,110);
    await expect(covers).toHaveCount(1);
    for(const [index,name] of ["Stift","Marker"].entries()){
      await button(name).click();
      await drag(ox+60,oy+55,80,0);
      assert.deepEqual(await strokes(),original);
      const y=oy+30+index*50;
      await page.mouse.move(ox-100,y);
      await page.mouse.down();
      await page.mouse.move(ox+310,y);
      await page.mouse.up();
      await expect.poll(async()=> (await strokes()).length).toBe(4);
      assert.ok((await strokes()).at(-1).right<=360+(placement==="free"?15:0),"No stroke through fabric");
      await button("Radierer").click();
      await drag(ox-70,y-16,0,32);
      await expect.poll(strokes).toEqual(original);
    }
    await drag(ox+110,oy+16,0,78);
    await drag(ox+110,oy+130,0,40);
    await expect.poll(strokes).toEqual([original[0],original[2]]);
    await checkShape();
    await expect(covers).toHaveCount(1);
    await button("Auswahl").click();
    await page.locator(".roller-pull").click();
    await expect(covers).toHaveCount(0);
    assert.deepEqual(await strokes(),[original[0],original[2]]);
    await button("Radierer").click();
    await drag(ox+110,oy+16,0,78);
    await expect.poll(strokes).toEqual([]);
    await checkShape();
    console.log(placement,"roller blocks pen, marker and erasure; visible ink remains erasable");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server?.close();
  await rm(temp, { recursive: true, force: true });
}
