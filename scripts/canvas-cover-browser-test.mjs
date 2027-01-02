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
  const covers = page.locator(".roller-layer .roller-cloth");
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
          const mask = rect(".roller-cloth"), hit = rect(".cover-hit");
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
  await expect(page.locator(".roller-open")).toHaveCount(2);
  await coverButton.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Alle wieder abdecken" }).click();
  await expect(covers).toHaveCount(2);
  await select([]);
  await expect(coverButton).toHaveAttribute("aria-label", "Abdecken");
  const mask = covers.first();
  const box = await mask.boundingBox();
  const pane = await mask.locator(".roller-window").elementHandle();
  await key("keydown");
  await expect(coverButton).toHaveAttribute("aria-pressed", "true");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 10 });
  await expect(page.locator(".cover-target")).toHaveCount(0);
  assert.ok(await pane.evaluate((el) => el.isConnected), "Hover preserves the original light animation");
  await page.mouse.click(box.x + 50, box.y + 50);
  await expect(page.locator(".roller-notice")).toContainText("schon ein Rollo");
  await key("keyup");
  await expect(covers).toHaveCount(2);
  await page.keyboard.press("Escape");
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
  await page.locator(".roller-pull").click();
  await expect(covers).toHaveCount(0);
  await page.locator(".roller-pull").click();
  await page.waitForFunction(()=>window.clipFixture.api.getSceneElements().some(e=>e.customData?.coverRect?.height===1));
  await expect(covers).toHaveCount(1);
  // Load a real mixed snapshot: discard old masks and memories, never their owners.
  const legacy=await page.evaluate(async()=>{
    const {api}=window.clipFixture;
    const {convertToExcalidrawElements}=await import("/@id/@excalidraw/excalidraw");
    const {rememberImageCover,initialImageCoverRect:rect}=await import("/src/canvas/image-cover.ts");
    const [owner,note,sheet,tab,free]=convertToExcalidrawElements(Array.from({length:5},(_,i)=>({
      type:"rectangle",x:600+i*100,y:550,width:80,height:70,
    })));
    const group="tafelraum-canvas-cover:"+owner.id;
    api.updateScene({elements:[...api.getSceneElements(),{...owner,groupIds:[group]},
      {...note,customData:rememberImageCover({},rect,"left")},
      {...sheet,groupIds:[group],customData:{role:"image-cover",imageId:owner.id,coverRect:rect}},
      {...tab,customData:{role:"free-tab",freeFrame:tab,coverRect:rect}},
      {...free,customData:{role:"image-cover",freeFrame:free,coverRect:rect}}],
      appState:{selectedElementIds:{},selectedGroupIds:{}}});
    return [owner.id,note.id,sheet.id,tab.id,free.id];
  });
  await page.evaluate(()=>window.clipFixture.port.flushPersistence());
  await page.reload();
  await page.waitForFunction(()=>window.clipFixture?.port?.initialScene.ready);
  await button("Auswahl").click();
  await expect(covers).toHaveCount(1);
  const reopened=await page.evaluate(ids=>{
    const scene=window.clipFixture.api.getSceneElements();
    return ids.map(id=>{
      const e=scene.find(el=>el.id===id);
      return e?[e.groupIds.length,!!e.customData?.tafelraumImageCoverMemory]:null;
    });
  },legacy);
  assert.deepEqual(reopened,[[0,false],[0,false],null,null,null]);
  await page.evaluate(()=>window.clipFixture.port.flushPersistence());
  await page.reload();
  await page.waitForFunction(()=>window.clipFixture?.port?.initialScene.ready);
  await button("Auswahl").click();
  await expect(covers).toHaveCount(1);
  console.log("Legacy masks discarded, owners and real roller survive reopen");
  await page.locator(".roller-pull").click();
  await expect(covers).toHaveCount(0);

  console.log("Text roller, reload and reveal passed");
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
  await page.locator(".roller-pull").click();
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
  await page.locator(".roller-pull").click();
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
  await page.locator(".roller-pull").click();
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
  await coverButton.click();
  await expect(covers).toHaveCount(0);
  await page.locator(".roller-shaft").hover({position:{x:18,y:6}});
  await page.locator(".roller-shaft button").click();
  await select([0, 1]);
  await expect(coverButton).toContainText("2");
  await coverButton.click();
  await expect(covers).toHaveCount(2);
  await expect(page.locator(".roller-cloth .roller-winding")).toHaveCount(2);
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
  // A grouped drawing owns one roller, even when the pointer hits a small member.
  const positions=await page.evaluate(async()=>{
    const {api}=window.clipFixture;
    const {convertToExcalidrawElements,sceneCoordsToViewportCoords}=await import("/@id/@excalidraw/excalidraw");
    const items=convertToExcalidrawElements(["ellipse","diamond","rectangle","rectangle"].map((type,i)=>({
      type, x:300+i*120,y:300+(i===1?80:0),width:i>1?30:100,height:i>1?30:100,backgroundColor:"#77aabb",fillStyle:"solid",
    }))).map((e,i)=>({...e,groupIds:i<3?["figure"]:[]}));
    api.updateScene({elements:items,appState:{selectedElementIds:{},selectedGroupIds:{},scrollX:0,scrollY:0}});
    return items.map(e=>sceneCoordsToViewportCoords({sceneX:e.x+15,sceneY:e.y+15},api.getAppState()));
  });
  await coverButton.click();
  const tiny=positions[3], member=positions[2];
  await page.mouse.click(tiny.x,tiny.y);
  await expect(page.locator(".roller-notice")).toContainText("zu klein");
  await page.mouse.move(member.x+10,member.y);
  await expect(page.locator('.image-roller.preview[data-edge="right"]')).toHaveCount(1);
  const previewBody = await page.locator(".image-roller.preview .roller-body").elementHandle();
  await page.mouse.move(member.x+10,member.y+9,{steps:9});
  await page.mouse.move(member.x+10,member.y,{steps:9});
  assert.ok(await previewBody.evaluate(el=>el.isConnected),"same group keeps the preview subtree");
  await page.mouse.click(member.x+10,member.y);
  await page.locator(".roller-pull").click();
  await page.waitForFunction(()=>window.clipFixture.api.getSceneElements().some(e=>e.customData?.coverRect?.width===1));
  const figure = () => page.evaluate(()=>window.clipFixture.api.getSceneElements().map(e=>[e.x,e.y,e.width,e.height]));
  const start=await figure();
  assert.equal(start.length,5);
  assert.ok(start[4][2]>=270&&start[4][3]>=180);
  assert.equal(start[0][2],100);
  await page.locator('.roller-area .cover-face').dblclick();
  await page.mouse.move(member.x,member.y);
  await page.mouse.down();
  await page.mouse.move(member.x+35,member.y+40,{steps:6});
  await page.mouse.up();
  await expect.poll(figure).toEqual(start.map(([x,y,w,h],i)=>i===3?[x,y,w,h]:[x+35,y+40,w,h]));
  await page.locator('.roller-shaft').hover();
  await page.locator('.roller-shaft button').click();
  await expect(covers).toHaveCount(0);
  assert.equal((await figure()).length,4);
  console.log("Group mount, move, removal and small-object feedback passed");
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
    // Send real, frame-paced samples. WebKit can deliver all eight synthetic
    // moves in one tick, of which the native marquee handles only the first.
    for (let step=1; step<=8; step++) {
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      await page.mouse.move(x+dx*step/8, y+dy*step/8);
    }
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
  const pullBound = page.locator(`.image-roller[data-roller-owner="${ownerId}"] .roller-pull`);
  await pullBound.click();
  await page.waitForFunction(()=>window.clipFixture.api.getSceneElements().some(e=>
    e.customData?.imageId && e.customData?.coverRect?.height < 1));
  await page.evaluate(()=>window.clipFixture.port.undo());
  await expect(bound).toBeVisible();
  await expect(free).toBeVisible();
  await page.evaluate(()=>window.clipFixture.port.redo());
  await expect(bound).toHaveCount(0);
  await expect(free).toBeVisible();
  await pullBound.click();
  await page.mouse.click(ox+750,oy+80);
  await page.waitForFunction(()=>window.clipFixture.api.getSceneElements().some(e=>
    e.customData?.imageId && e.customData?.coverRect?.height === 1));
  assert.equal((await geometry())[1][2],true,"finishing the grip keeps the next selection");
  await page.mouse.click(ox-60,oy-50);

  await bound.click();
  await free.click({ modifiers: ["Shift"] });
  await expect(page.locator("[data-roller-picked]")).toHaveCount(2);
  await expect(coverButton).toContainText("2");
  await press();
  await expect(covers).toHaveCount(0);
  const tabId=await page.evaluate(()=>window.clipFixture.api.getSceneElements().find(e=>e.customData?.role==="free-tab").id);
  const tab=page.locator(`.image-roller[data-roller-owner="${tabId}"]`);
  const originalTab=await tab.boundingBox();
  await drag(ox-60,oy-60,1000,340);
  // Native selection drags may coalesce pointer samples. The visible shaft
  // must track the actual neighbour and the native tab by exactly the same delta.
  await expect.poll(async()=> (await geometry()).filter(e=>e[2]).length).toBe(3);
  const previous = await geometry();
  await drag(ox+750,oy+80,40,25);
  await expect.poll(async()=> (await geometry())[1][0]).toBeGreaterThan(previous[1][0]);
  const moved = await geometry();
  const dx = moved[1][0] - previous[1][0], dy = moved[1][1] - previous[1][1];
  assert.ok(dy>0);
  assert.deepEqual(moved.map(([x,y])=>[x,y]),previous.map(([x,y])=>[x+dx,y+dy]));
  await expect.poll(async()=> (await tab.boundingBox()).x).toBeCloseTo(originalTab.x+dx,0);
  await expect.poll(async()=> (await tab.boundingBox()).y).toBeCloseTo(originalTab.y+dy,0);
  await page.evaluate(()=>window.clipFixture.port.undo());
  await expect.poll(async()=> (await tab.boundingBox()).x).toBeCloseTo(originalTab.x,0);
  await drag(ox-60,oy-60,1000,340);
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
  await expect(free).toBeVisible();
  await expect.poll(async () => (await free.boundingBox())?.x).toBeCloseTo(ox + 360, 0);
  await drag(ox + 145, oy + 140, -30, -20);
  await expect
    .poll(async () => (await geometry()).map(([x, y]) => [x, y]).sort())
    .toEqual(before.map(([x, y]) => [x + 15, y + 16]).sort());
  await expect.poll(async () => (await free.boundingBox())?.x).toBeCloseTo(ox + 330, 0);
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
  // Drive a mixed class set through the actual toolbar with Room open.
  await button("Auswahl").click();
  await page.evaluate(async()=>{
    const {api}=window.clipFixture;
    const {convertToExcalidrawElements}=await import("/@id/@excalidraw/excalidraw");
    const {penGeometry}=await import("/src/canvas/pen-stroke.ts");
    const {penElement}=await import("/src/canvas/ink-elements.ts");
    const items=convertToExcalidrawElements(Array.from({length:16},(_,i)=>({
      type:["rectangle","diamond","ellipse"][(i+Math.floor(i/4))%3],
      x:200+i%4*240,y:160+Math.floor(i/4)*165,width:140+i*4,height:80+i%5*7,
      backgroundColor:"#ecb567",fillStyle:"solid",
    })));
    const strokes=Array.from({length:120},(_,i)=>penElement("#407080",2,penGeometry(
      Array.from({length:100},(_,j)=>[200+i%10*115+j,110+Math.floor(i/10)*63+8*Math.sin(.1*j+i)]))));
    api.updateScene({elements:[...strokes,...items],appState:{selectedElementIds:Object.fromEntries(items.map(e=>[e.id,true])),selectedGroupIds:{}}});
    // Inspect the actual outgoing payload without cloning the drawing again.
    const post=BroadcastChannel.prototype.postMessage;
    const messages=[];
    BroadcastChannel.prototype.postMessage=function(data){
      if(data.type==="roller-preview"){
        const valid=Object.keys(data).sort().join()==="channel,generation,positions,revision,type" &&
          data.positions.every(p=>Object.keys(p).sort().join()==="height,id,width,x,y");
        messages.push(valid?"positions":"invalid");
      }else if(data.type==="frame") messages.push("frame");
      return post.call(this,data);
    };
    window.stopMessages=()=>{BroadcastChannel.prototype.postMessage=post;return messages;};
    const fractions=[];
    const off=api.onChange(elements=>{
      const masks=elements.filter(e=>!e.isDeleted&&e.customData?.roller===1);
      if(masks.length===16) fractions.push(masks.map(e=>e.customData.coverRect.height));
    });
    window.stopSamples=()=>{off();return fractions;};
  });
  const popup=page.waitForEvent("popup");
  await page.evaluate(()=>{const {room}=window.clipFixture;room.setCanvas();return room.start();});
  const room=await popup;
  room.on("pageerror",err=>errors.push(err.message));
  const remote=room.locator(".roller-layer .roller-cloth");
  await room.locator(".roller-layer").waitFor({state:"attached"});
  await expect(coverButton).toContainText("16");
  const heights=target=>target.locator(".roller-hem").evaluateAll(nodes=>nodes.map(el=>Math.round(new DOMMatrix(el.style.transform).m42)).sort((a,b)=>a-b));
  const track=target=>target.evaluate(()=>{
    const trace=[];
    let frame;
    function tick(t){
      const rail=document.querySelector(".roller-cloth .roller-hem");
      const y=rail?.style.transform;
      if(y!==trace.at(-1)?.y)trace.push({t,y});
      frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    window.stopTracking=()=>{cancelAnimationFrame(frame);return trace;};
  });
  const finish=target=>target.evaluate(()=>window.stopTracking());
  const updates=[];
  for(let pass=0;pass<3;pass++){
    await Promise.all([track(page),track(room)]);
    await press();
    await page.waitForFunction(()=>window.clipFixture.api.getSceneElements().filter(e=>e.customData?.coverRect?.height===1).length===16);
    await expect(covers).toHaveCount(16);
    const final=await heights(covers);
    await expect.poll(()=>heights(remote),{timeout:10000}).toEqual(final);
    const traces=await Promise.all([finish(page),finish(room)]);
    const positions=traces.map(t=>t.filter(f=>f.y).length);
    updates.push(positions[1]);
    console.log("Mixed board, distinct rail positions on teacher / Room",positions);
    await press();
    await expect(covers).toHaveCount(0);
    await expect(remote).toHaveCount(0);
    await expect(page.locator(".roller-open")).toHaveCount(16);
  }
  assert.ok(updates.some(n=>n>1),"Room must show motion, not only the endpoint");
  const messages=await page.evaluate(()=>window.stopMessages());
  assert.ok(messages.includes("positions")&&!messages.includes("invalid"),"Only public roller geometry during motion");
  assert.equal(messages.at(-1),"frame","A complete projection settles the gesture");
  await expect(page.locator(".roller-body.is-rolling")).toHaveCount(0);
  const samples=await page.evaluate(()=>window.stopSamples());
  assert.ok(samples.some(frame=>frame[0]>0&&frame[0]<1));
  assert.ok(samples.every(frame=>frame.every(f=>f===frame[0])));
  await page.evaluate(()=>window.clipFixture.port.undo());
  await expect(covers).toHaveCount(16);
  await expect(remote).toHaveCount(16);
  await page.evaluate(()=>window.clipFixture.port.redo());
  await expect(covers).toHaveCount(0);
  await expect(remote).toHaveCount(0);
  assert.equal(await page.evaluate(()=>window.clipFixture.api.getSceneElements().filter(e=>e.type==="freedraw").length),120);
  console.log("16 varied rollers, 120 strokes, Room sync and one undo/redo passed");
  // The text editor reveals the complete original, even for a partial mask.
  await button("Lange Textbox").click();
  await page.evaluate(()=>{
    const {api}=window.clipFixture;
    const template=api.getSceneElements().find(e=>e.type==="text");
    const note={...template,x:400,y:310,width:350,height:54,fontSize:40,lineHeight:1.35,
      text:"Antwort 123",originalText:"Antwort 123",customData:{},groupIds:[]};
    api.updateScene({elements:[note],appState:{selectedElementIds:{[note.id]:true},selectedGroupIds:{}}});
  });
  await expect(coverButton).toHaveAccessibleName("Abdecken");
  await coverButton.click();
  await expect(remote).toHaveCount(1);
  await expect.poll(()=>heights(remote)).toEqual([54]);
  const b=await remote.boundingBox();
  const x=b.x+b.width/3,y=b.y+b.height/2;
  const dialog=room.getByRole("dialog");
  await room.mouse.dblclick(x,y);
  await room.touchscreen.tap(x,y);
  await room.touchscreen.tap(x,y);
  await expect(dialog).toHaveCount(0);
  await coverButton.click();
  await expect(remote).toHaveCount(0);
  await room.mouse.dblclick(x,y);
  await expect(dialog.getByRole("textbox")).toHaveValue("Antwort 123");
  await coverButton.click();
  await expect(remote).toHaveCount(1);
  await expect(dialog).toHaveCount(0);
  console.log("Room protects closed notes, visible notes remain editable");
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server?.close();
  await rm(temp, { recursive: true, force: true });
}
