import {ownLessonMaterialBasis} from '../prototypes/surface-shell-a-b/archive-material-paths.mjs';
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {initializeEmptyArchive} from "../prototypes/surface-shell-a-b/desktop-server.mjs";
import {createArchiveMiddleware} from "../prototypes/surface-shell-a-b/archive-server.mjs";
import {localExcalidrawFonts} from "../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts";

const app = fileURLToPath(new URL("../prototypes/surface-shell-a-b/", import.meta.url));
const require = createRequire(path.join(app, "package.json"));
const {createServer} = await import(require.resolve("vite"));
const {default: react} = await import(require.resolve("@vitejs/plugin-react"));
const {chromium, webkit} = require("playwright");
const {expect} = require("playwright/test");
const engine = process.argv[2] ?? "chromium";
assert.ok(["chromium", "webkit"].includes(engine));

const fixture = await mkdtemp(path.join(tmpdir(), "tafelraum-device-import-"));
const archive = path.join(fixture, "archive");
let server, browser, gate, boardGate;
const uploads = [];
try {
  await initializeEmptyArchive(archive);
  const catalogFile = path.join(archive, "archive.json");
  const document = JSON.parse(await readFile(catalogFile, "utf8"));
  const catalog = document.catalog;
  const [a] = catalog.lessons;
  a.title = "Import A";
  for (const suffix of ["B", "C"]) {
    const id = "lesson-" + suffix;
    const lesson = {...a, id, title: "Import " + suffix};
    lesson.materialBasis = ownLessonMaterialBasis(lesson);
    catalog.lessons.push(lesson);
    catalog.lessonOrderBySeriesId[a.seriesId].push(id);
  }
  await writeFile(catalogFile, JSON.stringify(document));

  const archiveApi = createArchiveMiddleware(archive);
  server = await createServer({
    root: app, configFile: false, cacheDir: path.join(fixture, "vite"),
    define: {__TAFELRAUM_VERSION__: JSON.stringify("import-test")},
    server: {host: "127.0.0.1", port: 0, watch: null, hmr: false},
    plugins: [react(), localExcalidrawFonts(), {name: "device-import-fixture", configureServer(vite) {
      vite.middlewares.use((request, response, next) => {
        const upload = request.method === "PUT" && request.url.includes("/materials/file?");
        if (upload) uploads.push(request.url);
        const board = request.method === "PUT" && request.url === "/api/archive/lessons/" + a.id + "/board";
        const link = request.method === "POST" && request.url.endsWith("/materials/links");
        const held = upload || link ? gate : board && boardGate;
        if (held) {
          // The real archive has committed when its middleware calls end().
          const end = response.end.bind(response);
          response.end = (...args) => {
            held.ready.resolve(response.statusCode);
            void held.release.promise.then(() => end(...args));
            return response;
          };
          if (held.fail) {
            response.writeHead(503, {"Content-Type": "application/json"});
            response.end(JSON.stringify({error: "Testarchiv nicht erreichbar"}));
            return;
          }
        }
        next();
      });
      vite.middlewares.use(archiveApi);
    }}],
  });
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const resource = (id, name) => origin + "api/archive/lessons/" + id + "/" + name;
  browser = await ({chromium, webkit})[engine].launch();
  const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
  await page.route(url => !url.href.startsWith(origin), route => route.abort());
  page.setDefaultTimeout(15000);
  await page.goto(origin);
  const button = name => page.getByRole("button", {name, exact: true});
  const current = title => page.locator('.lesson-link[aria-current="page"]').filter({hasText: title});
  const materialRow = page.locator(".lesson-material-item");
  await current("Import A").waitFor();
  await button("Material hinzufügen").click();
  await page.getByText("Noch kein Material", {exact: true}).waitFor();
  const deviceHint = page.locator(".lesson-material-footer").getByText("Word-Dateien bitte als PDF speichern und importieren.", {exact: true});
  assert.equal(await deviceHint.count(), 0);
  assert.equal(await button("Vom Gerät").getAttribute("aria-describedby"), null);
  const fileTypes = await page.locator('input[aria-label="Material auswählen"]').getAttribute("accept");
  assert.match(fileTypes, /application\/pdf/);
  assert.doesNotMatch(fileTypes, /docx|wordprocessing/i);
  async function pictureBytes(color, width, height) {
    return Buffer.from(await page.evaluate(({color, width, height}) => {
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext("2d");
      context.fillStyle = color; context.fillRect(0, 0, width, height);
      return canvas.toDataURL().split(",")[1];
    }, {color, width, height}), "base64");
  }
  const png = await pictureBytes("#f51c95", 180, 100);
  async function pick(name, buffer = png) {
    const chooser = page.waitForEvent("filechooser");
    await button("Vom Gerät").click();
    await (await chooser).setFiles({name, mimeType: "image/png", buffer});
  }
  async function dropFiles(files) {
    await page.locator(".canvas-engine").evaluate((canvas, entries) => {
      const transfer = new DataTransfer();
      for (const {name, bytes, type} of entries) {
        transfer.items.add(new File([Uint8Array.from(bytes)], name, {type}));
      }
      const box = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new DragEvent("drop", {bubbles: true, cancelable: true, dataTransfer: transfer,
        clientX: box.left + box.width / 2 - 200, clientY: box.top + box.height / 2}));
    }, files.map(file => ({...file, bytes: [...file.bytes]})));
  }
  function responseGate(fail = false) {
    return {ready: Promise.withResolvers(), release: Promise.withResolvers(), fail};
  }
  function holdUpload(fail = false) {
    gate = responseGate(fail);
  }
  async function heldStatus(held = gate) {
    const {promise, reject} = Promise.withResolvers();
    const timeout = setTimeout(() => reject(new Error("Testarchiv hat die erwartete Antwort nicht erreicht")), 15000);
    try { return await Promise.race([held.ready.promise, promise]); }
    finally { clearTimeout(timeout); }
  }
  function releaseUpload() {
    gate?.release.resolve();
    gate = undefined;
  }
  async function storedImages(lesson) {
    const response = await fetch(resource(lesson, "board"));
    if (response.status === 404) return [];
    assert.ok(response.ok);
    return (await response.json()).elements.filter(e => !e.isDeleted && e.type === "image");
  }
  async function materials(lesson) {
    const response = await fetch(resource(lesson, "materials"));
    assert.ok(response.ok);
    return (await response.json()).materials;
  }
  async function expectPicture(visible = true, rgb = [245, 28, 149]) {
    await page.waitForFunction(({visible, rgb}) => visible === [...document.querySelectorAll(".excalidraw canvas")].some(canvas => {
      if (!canvas.width || !canvas.height) return false;
      const {data} = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      for (let y = 0; y < canvas.height; y += 8) for (let x = 0; x < canvas.width; x += 8) {
        const i = 4 * (y * canvas.width + x);
        if (data[i] === rgb[0] && data[i + 1] === rgb[1] && data[i + 2] === rgb[2]) return true;
      }
      return false;
    }), {visible, rgb});
  }

  // An unfinished label belongs to the canvas where the URL was pasted.
  const pasteLink = () => page.locator(".canvas-engine .excalidraw").evaluate(canvas => {
    const data = new DataTransfer();
    data.setData("text/plain", "https://example.invalid/lesson-a");
    canvas.dispatchEvent(new ClipboardEvent("paste", {bubbles: true, cancelable: true, clipboardData: data}));
  });
  await pasteLink();
  const label = page.locator(".canvas-link-label-editor input");
  await label.fill("Nur in A");
  await button("Import B").click();
  await current("Import B").waitFor();
  assert.equal(await label.count(), 0, "A's link must not be submitted to B");
  await button("Import A").click();
  await current("Import A").waitFor();
  await page.getByText("Noch kein Material", {exact: true}).waitFor();

  await expect(label).toHaveValue("Nur in A");
  await label.press("Escape");

  const visitsToC = [];
  page.on("request", request => {
    if (request.url() === resource("lesson-C", "board")) visitsToC.push(request.method());
  });
  holdUpload();
  await pick("Importprobe.png");
  assert.equal(await heldStatus(), 201);
  const [material] = await materials(a.id);
  const archived = await fetch(resource(a.id, "materials/file?path=" + encodeURIComponent(material.path)));
  assert.deepEqual(Buffer.from(await archived.arrayBuffer()), png);
  await button("Import B").click();
  await button("Import C").click();
  releaseUpload();
  await button("Material hinzufügen").waitFor();
  await current("Import A").waitFor({state: "detached"});
  assert.equal((await storedImages(a.id)).length, 1, "the lesson switch must flush the newly placed image in A");
  await current("Import B").waitFor();
  await page.getByText("Noch kein Material", {exact: true}).waitFor();
  assert.equal(await button("Wird importiert").count(), 0);
  assert.equal(await page.locator('.lesson-material-item[data-focused="true"]').count(), 0);
  assert.deepEqual(await materials("lesson-B"), []);
  assert.deepEqual(await storedImages("lesson-B"), []);
  await expectPicture(false);
  assert.deepEqual(visitsToC, [], "the second navigation must not start another lesson");
  assert.equal(uploads.length, 1);
  await button("Import A").click();
  await current("Import A").waitFor();
  await materialRow.filter({hasText: "Importprobe.png"}).locator(".lesson-material-used").waitFor();
  await expectPicture();
  assert.equal((await materials(a.id)).length, 1);

  const control = (await storedImages(a.id))[0];
  const colors = {
    drop: [23, 140, 70],
    paste: [156, 80, 203],
    "device-after-switch": [37, 104, 221],
    "device-before-board-ack": [211, 73, 34],
  };
  const cases = process.argv[3] ? [process.argv[3]] : Object.keys(colors);
  const expectedFiles = new Map([[control.customData.sourceFileName, control.fileId]]);
  for (const order of cases) {
    assert.ok(Object.hasOwn(colors, order));
    const paste = order === "paste";
    const beforeSwitch = order === "drop" || paste;
    const earlyPlacement = order === "device-before-board-ack";
    const name = order + ".png";
    const rgb = colors[order];
    const bytes = await pictureBytes("rgb(" + rgb.join(",") + ")", 72, 54);
    const boardA = resource(a.id, "board");
    let savedBeforeOpeningB = false;
    const recordSave = response => {
      if (response.url() === boardA && response.request().method() === "PUT" && response.ok()
        && response.request().postDataJSON().elements.some(image => !image.isDeleted && image.customData?.sourceFileName === name)) {
        savedBeforeOpeningB = true;
      }
    };
    page.on("response", recordSave);
    const boardReads = [];
    const recordOpen = request => {
      if (request.url() === resource("lesson-B", "board") && request.method() === "GET") boardReads.push(savedBeforeOpeningB);
    };
    page.on("request", recordOpen);
    holdUpload();
    try {
      if (paste) {
        await page.locator(".canvas-engine .excalidraw").evaluate((canvas, {name, bytes}) => {
          const data = new DataTransfer();
          data.items.add(new File([Uint8Array.from(bytes)], name, {type: "image/png"}));
          canvas.dispatchEvent(new ClipboardEvent("paste", {bubbles: true, cancelable: true, clipboardData: data}));
        }, {name, bytes: [...bytes]});
      } else if (beforeSwitch) {
        await dropFiles([{name, bytes, type: "image/png"}]);
      } else {
        boardGate = responseGate();
        await button("Import B").click();
        assert.equal(await heldStatus(boardGate), 200);
        await current("Import A").waitFor();
        await pick(name, bytes);
      }
      assert.equal(await heldStatus(), 201);
      assert.equal((await materials(a.id)).filter(item => item.name === name).length, 1);
      if (order === "drop") {
        const {viewport} = await (await fetch(boardA)).json();
        const moved = page.waitForRequest(req => req.method() === "PUT" && req.url() === boardA
          && Math.abs(req.postDataJSON().viewport.scrollX - viewport.scrollX) > 40);
        await page.mouse.move(660, 510);
        await page.mouse.wheel(92, 0);
        await moved;
      }
      if (beforeSwitch) {
        await button("Import B").click();
      } else {
        await button("Import C").click();
        if (earlyPlacement) {
          releaseUpload();
          await expectPicture(true, rgb);
          await button("Material hinzufügen").waitFor();
        }
        const delivered = page.waitForResponse(r => r.url() === boardA && r.request().method() === "PUT" && r.ok());
        boardGate.release.resolve();
        boardGate = undefined;
        await (await delivered).finished();
      }
    } finally {
      boardGate?.release.resolve();
      boardGate = undefined;
      releaseUpload();
    }
    await current("Import B").waitFor();
    const saved = await storedImages(a.id);
    assert.deepEqual(saved.map(image => image.customData.sourceFileName).sort(), [...expectedFiles.keys(), name].sort(),
      order + ": Bestätigtes Board von A muss jedes angenommene Bild einmal enthalten");
    await page.getByText("Noch kein Material", {exact: true}).waitFor();
    await expectPicture(false, rgb);
    // Navigation and the empty material panel can appear before B requests its board.
    // Keep the value captured at each request, including any premature first read.
    await expect.poll(() => boardReads.length).toBeGreaterThan(0);
    assert.ok(boardReads.every(Boolean), "Das Bild in A muss vor dem ersten Boardabruf für B bestätigt sein");
    page.off("request", recordOpen);
    page.off("response", recordSave);
    assert.deepEqual(visitsToC, []);
    const added = saved.find(image => image.customData.sourceFileName === name);
    if (order === "drop") {
      const expectedX = control.x + control.width / 2 - 200;
      const actualX = added.x + added.width / 2;
      assert.ok(Math.abs(actualX - expectedX) < 1, `drop moved with the camera: ${actualX} vs ${expectedX}`);
    }
    assert.ok(added.fileId && ![...expectedFiles.values()].includes(added.fileId));
    expectedFiles.set(name, added.fileId);
    assert.equal(await page.locator('.lesson-material-item[data-focused="true"], .material-import-error').count(), 0);
    assert.equal(await button("Wird importiert").count(), 0);
    assert.deepEqual(await materials("lesson-B"), []);
    assert.deepEqual(await storedImages("lesson-B"), []);
    await button("Import A").click();
    await current("Import A").waitFor();
    await expectPicture(true, rgb);
    await page.reload();
    await current("Import A").waitFor();
    await expectPicture(true, rgb);
    await expectPicture();
    assert.deepEqual(new Map((await storedImages(a.id)).map(image => [image.customData.sourceFileName, image.fileId])), expectedFiles);
    if (!await button("Vom Gerät").isVisible()) await button("Material hinzufügen").click();
    await materialRow.filter({hasText: name}).locator(".lesson-material-used").waitFor();
    console.log(engine, order, "– Archivdatei, einmalige Platzierung in A, Bild-IDs und sichtbare Pixel nach Reload bestätigt.");
  }

  holdUpload(true);
  await pick("Fehler.png");
  assert.equal(await heldStatus(), 503);
  await button("Import B").click();
  releaseUpload();
  await page.getByRole("alert").filter({hasText: "Testarchiv nicht erreichbar"}).waitFor();
  assert.equal(await current("Import A").count(), 1);
  await button("Import B").click();
  await current("Import B").waitFor();
  assert.equal(await page.locator(".material-import-error").count(), 0);

  await pick("Ohne Wechsel.png");
  await materialRow.filter({hasText: "Ohne Wechsel.png"}).locator(".lesson-material-used").waitFor();
  await expectPicture();
  await button("Import A").click();
  await current("Import A").waitFor();
  assert.equal((await storedImages("lesson-B")).length, 1);
  assert.equal((await storedImages(a.id)).length, expectedFiles.size);
  assert.equal(uploads.length, 3 + cases.length);

  // A submitted link is a placement, even while the archive reply is delayed.
  await expectPicture();
  await pasteLink();
  await label.fill("Link in A");
  holdUpload();
  await label.press("Enter");
  assert.ok([200, 201].includes(await heldStatus()));
  await button("Import B").click();
  await button("Import C").click();
  releaseUpload();
  await current("Import B").waitFor();
  const links = async id => (await (await fetch(resource(id, "board"))).json()).elements
    .filter(item => item.customData?.sourceUrl === "https://example.invalid/lesson-a");
  assert.equal((await links(a.id)).length, 1, "the submitted link belongs on A's saved board");
  assert.equal((await links("lesson-B")).length, 0);
  await button("Import A").click();
  await current("Import A").waitFor();
  await expectPicture();

  const priorMaterials = await materials(a.id);
  const pdf = await readFile(new URL("./fixtures/agent-media/two-pages.pdf", import.meta.url));
  await dropFiles([
    {name: "PDF-Probe.pdf", bytes: pdf, type: "application/pdf"},
    {name: "Word-Probe.DOCX ", bytes: [0x50, 0x4b, 0x03, 0x04], type: ""},
  ]);
  await page.getByRole("alert").filter({hasText: "Word-Dateien bitte als PDF speichern und importieren."}).waitFor();
  assert.equal(uploads.length, 3 + cases.length, "mixed Word/PDF drops must not start any upload");
  assert.deepEqual(await materials(a.id), priorMaterials);
  assert.deepEqual(new Map((await storedImages(a.id)).map(image => [image.customData.sourceFileName, image.fileId])), expectedFiles);
  console.log(engine, "– Gemischter PDF-/DOCX-Drop vor dem ersten Upload mit PDF-Hinweis abgewiesen.");

  // The timeout is for the requested switch. A slow import without a switch has no such deadline.
  await page.clock.install();
  holdUpload();
  await pick("Zeitgrenze.png");
  assert.ok([200, 201].includes(await heldStatus()));
  await button("Import B").click();
  await page.clock.fastForward(120_001);
  await page.getByRole("alert").filter({hasText: "Der Dateiimport dauert zu lange"}).waitFor();
  assert.equal(await current("Import A").count(), 1);
  await button("Import B").click();
  await current("Import B").waitFor();
  releaseUpload();
  // The navigation row can change before B has loaded its saved canvas.
  await materialRow.filter({hasText: "Ohne Wechsel.png"}).locator(".lesson-material-used").waitFor();
  await expectPicture();
  await button("Import A").click();
  await current("Import A").waitFor();
  assert.equal((await storedImages(a.id)).length, expectedFiles.size, "late completion must not place an aborted image");
  assert.equal((await storedImages("lesson-B")).length, 1);
  // Reusing an archive image must also finish before the source board closes.
  const sourceRow = materialRow.filter({hasText: "Importprobe.png"});
  await sourceRow.locator(".lesson-material-used").waitFor();
  const read = responseGate();
  const holdRead = async route => {
    if (route.request().method() !== "GET" || route.request().resourceType() !== "fetch") return route.fallback();
    const response = await route.fetch();
    read.ready.resolve(response.status());
    await read.release.promise;
    await route.fulfill({response});
  };
  await page.route("**/materials/file?*", holdRead);
  try {
    await sourceRow.locator(".lesson-material-insert").click();
    assert.equal(await heldStatus(read), 200);
    await button("Import B").click();
    await button("Import C").click();
  } finally { read.release.resolve(); }
  await current("Import B").waitFor();
  assert.equal((await storedImages(a.id)).length, expectedFiles.size + 1, "archive insertion must persist in A");
  assert.equal((await storedImages("lesson-B")).length, 1);
  assert.equal(uploads.length, 4 + cases.length, "existing material must not upload again");
  await page.unroute("**/materials/file?*", holdRead);

  // An editable image copied from A must be archived and placed in B before C opens.
  await materialRow.filter({hasText: "Ohne Wechsel.png"}).locator(".lesson-material-used").waitFor();
  const canvas = page.locator(".canvas-engine .excalidraw");
  await canvas.click({position: {x: 405, y: 310}});
  holdUpload();
  try {
    await canvas.evaluate((element, scene) => {
      const data = new DataTransfer();
      data.setData("text/plain", JSON.stringify(scene));
      element.dispatchEvent(new ClipboardEvent("paste", {bubbles: true, cancelable: true, clipboardData: data}));
    }, {
      type: "excalidraw/clipboard",
      elements: [control, {...control, id: "second-copy", x: control.x + 212, index: null}],
      files: {[control.fileId]: {id: control.fileId, mimeType: "image/png", created: Date.now(),
        dataURL: "data:image/png;base64," + png.toString("base64")}},
    });
    assert.equal(await heldStatus(), 201);
    await button("Import C").click();
  } finally { releaseUpload(); }
  await current("Import C").waitFor();
  await page.getByText("Noch kein Material", {exact: true}).waitFor();
  const target = await (await fetch(resource("lesson-B", "materials"))).json();
  const copied = target.materials.find(item => item.name === "Importprobe.png");
  assert.ok(copied);
  const targetImages = await storedImages("lesson-B");
  assert.equal(targetImages.length, 3, "B must persist both editable copies before opening C");
  const pasted = targetImages.filter(image => image.customData?.sourceFileName === copied.name);
  assert.equal(pasted.length, 2);
  assert.notEqual(pasted[0].id, pasted[1].id);
  for (const image of pasted) {
    assert.equal(image.customData.archiveMaterialPath, path.posix.join(target.basis.archivePath, copied.path));
    assert.equal(image.fileId, control.fileId);
  }
  assert.equal(pasted[1].x - pasted[0].x, 212);
  const {viewport} = await (await fetch(resource("lesson-B", "board"))).json();
  const centerX = (pasted[0].x + pasted[1].x + control.width) / 2;
  const centerY = pasted[0].y + control.height / 2;
  assert.ok(Math.abs((centerX + viewport.scrollX) * viewport.zoom.value - 405) < 3, "paste X follows the original cursor");
  assert.ok(Math.abs((centerY + viewport.scrollY) * viewport.zoom.value - 310) < 3, "paste Y follows the original cursor");
  assert.equal(uploads.length, 5 + cases.length);
  await button("Import B").click();
  await current("Import B").waitFor();
  await sourceRow.locator(".lesson-material-used").waitFor();
  assert.deepEqual(await materials("lesson-C"), []);
  assert.deepEqual(await storedImages("lesson-C"), []);
  console.log(engine, "– Geräteimport, ausstehender Stundenwechsel, zweiter Klick und Fehlerfreigabe bestanden.");
} finally {
  gate?.release.resolve();
  boardGate?.release.resolve();
  await browser?.close();
  await server?.close();
  await rm(fixture, {recursive: true, force: true});
}
