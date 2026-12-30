// Real teacher navigation, IndexedDB and archive. Use a new browser context after duplicating.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createArchiveMiddleware } from "../prototypes/surface-shell-a-b/archive-server.mjs";
import { initializeEmptyArchive } from "../prototypes/surface-shell-a-b/desktop-server.mjs";

const app = fileURLToPath(new URL("../prototypes/surface-shell-a-b/", import.meta.url));
const require = createRequire(path.join(app, "package.json"));
const { createServer } = await import(require.resolve("vite"));
const { default: react } = await import(require.resolve("@vitejs/plugin-react"));
const { chromium, webkit } = require("playwright");
const engine = process.argv[2] ?? "chromium";
assert.ok(["chromium", "webkit"].includes(engine));

const temporary = await mkdtemp(path.join(tmpdir(), "tafelraum-archive-copy-"));
let server, browser;
try {
  const archive = path.join(temporary, "archive");
  await initializeEmptyArchive(archive);
  const profile = path.join(archive, "archive.json");
  const initial = JSON.parse(await readFile(profile, "utf8"));
  initial.classes.push({ id: "class-other", label: "Andere Klasse" });
  await writeFile(profile, JSON.stringify(initial));
  const api = createArchiveMiddleware(archive);
  server = await createServer({
    root: app, configFile: false, cacheDir: path.join(temporary, "vite"),
    define: { __TAFELRAUM_VERSION__: JSON.stringify("archive-copy-test") },
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    plugins: [react(), { name: "test-archive", configureServer(vite) { vite.middlewares.use(api); } }],
  });
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const apiUrl = origin + "api/archive/lessons/";
  browser = await ({ chromium, webkit })[engine].launch();
  let first = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  let page = await first.newPage();
  const files = await page.evaluate(() => ["#ea1897", "#16c596"].map((color, i) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 64, 64);
    return { id: "image-" + i, mimeType: "image/png", dataURL: canvas.toDataURL(), created: 1 };
  }));
  const geometry = {
    x: 360, y: 240, width: 100, height: 100, angle: 0, opacity: 100, strokeColor: "transparent",
    backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid",
    roughness: 0, version: 1, isDeleted: false, groupIds: [], boundElements: null,
    frameId: null, roundness: null, updated: 1, link: null, locked: false,
  };
  const elements = files.map(({ id }, i) => ({
    ...geometry, type: "image", id: "element-" + i, fileId: id, x: 360 + 150*i,
    seed: i+1, versionNonce: i+1, status: "saved", scale: [1, 1], crop: null,
  }));
  // Remains visible in the source after its two image files have been removed.
  const sourceMarker = {
    ...geometry, type: "rectangle", id: "source-ready", x: 660,
    backgroundColor: "#2448cc", seed: 3, versionNonce: 3,
  };
  const source = apiUrl + "lesson-start/";
  const stageUrl = source + "materials/copy";
  const emptyStage = await fetch(stageUrl, {
    method: "POST",
    body: JSON.stringify({ id: "empty-copy-check", subjectId: "subject-start", seriesId: "series-start" }),
  });
  assert.equal(emptyStage.status, 200);
  const emptyStageResult = await emptyStage.json();
  assert.equal(emptyStageResult.sourceArchivePath, "faecher/subject-start/reihen/series-start/stunden/lesson-start/material");
  assert.deepEqual(emptyStageResult.paths, []);
  const pngBytes = Buffer.from(files[0].dataURL.split(",")[1], "base64");
  const uploaded = await fetch(source + "materials/file?name=source.png", {
    method: "PUT", body: pngBytes,
  });
  assert.equal(uploaded.status, 201);
  const { archiveMaterialPath: sourceMaterialPath } = await uploaded.json();
  elements[0].customData = { archiveMaterialPath: sourceMaterialPath, sourceFileName: "source.png" };
  assert.equal((await fetch(source + "materials/links", {
    method: "POST", body: JSON.stringify({ url: "https://example.invalid/synthetic" }),
  })).status, 201);
  const sourceBasis = sourceMaterialPath.slice(0, -"/source.png".length);
  const restoredName = "restored.png";
  const restoredSource = path.join(archive, sourceBasis, restoredName);
  await writeFile(restoredSource, pngBytes);
  const removedFixture = await fetch(source + "materials", { method: "DELETE", body: JSON.stringify({ path: restoredName }) });
  assert.equal(removedFixture.status, 200, await removedFixture.text());
  const interactive = path.join(archive, sourceBasis, "interaktiv", "example");
  await mkdir(interactive, { recursive: true });
  await writeFile(path.join(interactive, "manifest.json"), JSON.stringify({
    format: "tafelraum-interactive-html", schemaVersion: 1, id: "example",
    title: "Test page", entry: "index.html",
  }));
  await writeFile(path.join(interactive, "index.html"), "<!doctype html><title>Synthetic</title>");
  const put = async (url, body, headers = {}) => {
    const res = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
    assert.equal(res.status, 200, await res.text());
  };
  await put(source + "assets", { files });
  await put(source + "board", { schemaVersion: 1, elements: [...elements, sourceMarker], viewport: { scrollX: 0, scrollY: 0, zoom: { value: 1 } } }, { "If-None-Match": "*" });

  async function openNavigation(page) {
    await page.goto(origin);
    await page.locator(".excalidraw").first().waitFor();
    const open = page.getByRole("button", { name: "Unterricht öffnen", exact: true });
    if (await open.isVisible()) await open.click();
    await page.locator(".lesson-link").filter({ hasText: "Erster Unterricht" }).first().waitFor();
  }
  async function expectCanvasColors(page, expected) {
    await page.waitForFunction(expected => {
      const colors = new Set();
      for (const canvas of document.querySelectorAll(".excalidraw canvas")) {
        const ctx = canvas.getContext("2d");
        if (!ctx || !canvas.width || !canvas.height) continue;
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        for (let y = 0; y < canvas.height; y += 12) {
          for (let x = 0; x < canvas.width; x += 12) {
            const n = (canvas.width * y + x) * 4;
            const rgb = (data[n] << 16) | (data[n+1] << 8) | data[n+2];
            if (expected.includes(rgb)) colors.add(rgb);
          }
        }
      }
      return colors.size === expected.length;
    }, expected, { polling: 250 });
  }
  await openNavigation(page);
  await expectCanvasColors(page, [0xea1897, 0x16c596]);
  async function duplicateSource() {
    await page.locator(".lesson-link").filter({ hasText: /^Erster Unterricht$/ }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Duplizieren" }).click();
  }
  // Simulate another archive writer placing a new link after the material snapshot.
  let racedPath;
  await page.route(stageUrl, async route => {
    const staged = await route.fetch();
    assert.equal(staged.status(), 200);
    const added = await fetch(source + "materials/links", {
      method: "POST", body: JSON.stringify({ url: "https://example.invalid/late-link" }),
    });
    assert.equal(added.status, 201);
    const { material, archiveMaterialPath } = await added.json();
    racedPath = material.path;
    const board = await fetch(source + "board");
    const snapshot = await board.json();
    snapshot.elements.push({
      ...sourceMarker,
      id: "late-link",
      customData: { materialKind: "link", archiveMaterialPath },
    });
    await put(source + "board", snapshot, { "If-Match": board.headers.get("ETag") });
    await route.fulfill({ response: staged });
  }, { times: 1 });
  await duplicateSource();
  await page.locator(".archive-copy-error").filter({ hasText: "Duplizieren fehlgeschlagen" }).waitFor();
  assert.ok(racedPath);
  assert.equal((await (await fetch(origin + "api/archive")).json()).catalog.lessons.length, 1);
  const removeLateLink = await fetch(source + "materials", { method: "DELETE", body: JSON.stringify({ path: racedPath }) });
  assert.equal(removeLateLink.status, 200, await removeLateLink.text());
  // Reload after the external write so the next copy begins at the new board revision.
  await first.close();
  first = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  page = await first.newPage();
  await openNavigation(page);
  await expectCanvasColors(page, [0xea1897, 0x16c596]);

  // Restore a previously removed file immediately before staging, without listing the source first.
  await page.route(stageUrl, async route => {
    await writeFile(restoredSource, pngBytes);
    await route.continue();
  }, { times: 1 });
  // Navigation stays available while a large copy waits for the archive.
  const selectClass = async (target, name) => {
    await target.locator(".class-picker-trigger").click();
    await target.locator(".class-picker-option").filter({ hasText: name }).click();
  };
  const picker = page.locator(".class-picker-trigger");
  await page.route(origin + "api/archive", async route => {
    if (route.request().method() !== "PUT") return route.continue();
    await selectClass(page, "Andere Klasse");
    assert.equal(await picker.textContent(), "Andere Klasse");
    await route.continue();
  });
  const saved = page.waitForResponse(r => r.url() === origin + "api/archive" && r.request().method() === "PUT" &&
    r.request().postDataJSON().catalog.lessons.length === 2);
  await duplicateSource();
  assert.ok((await saved).ok());
  await page.evaluate(async () => (await import("/src/archive-file-persistence.ts")).flushArchiveWrites());
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await picker.textContent(), "Andere Klasse", "a late copy must not undo newer class navigation");
  const { catalog } = await (await fetch(origin + "api/archive")).json();
  const copy = catalog.lessons.find(lesson => lesson.id !== "lesson-start");
  assert.ok(copy);
  const copyUrl = apiUrl + copy.id + "/";
  const copyMaterialResponse = await fetch(copyUrl + "materials");
  assert.equal(copyMaterialResponse.status, 200);
  const { materials } = await copyMaterialResponse.json();
  assert.deepEqual(materials.map(material => material.kind).sort(), ["image", "image", "interactive", "link"]);
  const copiedSource = await fetch(copyUrl + "materials/file?path=source.png");
  assert.deepEqual(Buffer.from(await copiedSource.arrayBuffer()), pngBytes);
  const copiedRestoredSource = await fetch(copyUrl + "materials/file?path=restored.png");
  assert.equal(copiedRestoredSource.status, 200);
  assert.deepEqual(Buffer.from(await copiedRestoredSource.arrayBuffer()), pngBytes);
  const copiedPackage = await fetch(copyUrl + "materials/interactive/example/index.html");
  assert.equal(copiedPackage.status, 200);
  assert.match(await copiedPackage.text(), /<title>Synthetic<\/title>/);
  const copiedBoard = await (await fetch(copyUrl + "board")).json();
  assert.equal(copiedBoard.elements[0].customData.archiveMaterialPath, copy.materialBasis.archivePath + "/source.png");
  const conflicts = await page.evaluate(async files => {
    const storage = await import("/src/canvas/canvas-persistence.ts");
    const archive = await import("/src/archive-file-persistence.ts");
    const source = "lesson-start";
    const [a, b] = files;
    const valid = { ...a, id: "valid-in-same-batch" };
    let rejected;
    try {
      await storage.saveCanvasFiles(source, [valid, { ...a, dataURL: b.dataURL }, { ...b, dataURL: a.dataURL }]);
    } catch (error) {
      rejected = error.fileIds;
    }
    const next = { ...b, id: "after-conflict" };
    await storage.saveCanvasFiles(source, [next]);
    await archive.flushArchiveWrites();
    const loaded = await storage.loadCanvasFiles(source, [a.id, b.id, valid.id, next.id]);
    return { rejected, actual: [a, b, valid, next].map(({ id }) => loaded[id]?.dataURL) };
  }, files);
  assert.deepEqual(conflicts.rejected.sort(), files.map(f => f.id).sort());
  assert.deepEqual(conflicts.actual, [files[0], files[1], files[0], files[1]].map(f => f.dataURL));
  await first.close();

  // Archive removal follows provenance across lessons, even when raster assets are independent.
  const removed = await fetch(source + "materials", { method: "DELETE", body: JSON.stringify({ path: "source.png" }) });
  assert.equal(removed.status, 200, await removed.text());
  const independentBoard = await (await fetch(copyUrl + "board")).json();
  assert.ok(independentBoard.elements.some(element => element.id === elements[0].id));
  // Remove the source images from this disposable archive to prove the copy is independent.
  assert.ok((await fetch(source + "assets", { method: "DELETE" })).ok);
  const fresh = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const reopened = await fresh.newPage();
  await openNavigation(reopened);
  // Lesson switching flushes the active canvas and rejects a still-loading scene.
  await reopened.locator(".lesson-link[aria-current=page]").filter({ hasText: /^Erster Unterricht$/ }).waitFor();
  await expectCanvasColors(reopened, [0x2448cc]);
  // The chosen lesson still opens, but its delayed board save must not undo newer browsing.
  const classPicker = reopened.locator(".class-picker-trigger");
  const sourceClass = await classPicker.textContent();
  await reopened.route(source + "board", async route => {
    if (!["PUT", "POST"].includes(route.request().method())) return route.continue();
    const response = await route.fetch();
    await selectClass(reopened, "Andere Klasse");
    await route.fulfill({ response });
  }, { times: 1 });
  await reopened.locator(".lesson-link").filter({ hasText: copy.title }).click();
  await expectCanvasColors(reopened, [0xea1897, 0x16c596]);
  assert.equal(await classPicker.textContent(), "Andere Klasse", "a late board save must not undo a newer class selection");
  await selectClass(reopened, sourceClass);
  // Startup can load the copy before the click. Verify the durable bytes independently.
  const stored = await fresh.request.post(apiUrl + copy.id + "/assets", {
    data: { fileIds: files.map(file => file.id) },
  });
  assert.equal(stored.status(), 200);
  const { files: restored } = await stored.json();
  const imageBytes = items => Object.fromEntries(items.map(f => [f.id, f.dataURL]));
  assert.deepEqual(imageBytes(restored), imageBytes(files));
  // The source still references its explicitly removed files. An incomplete second copy must fail.
  const navigation = reopened.getByRole("button", { name: "Unterricht öffnen", exact: true });
  if (await navigation.isVisible()) await navigation.click();
  await reopened.locator(".lesson-link").filter({ hasText: /^Erster Unterricht$/ }).click({ button: "right" });
  await reopened.getByRole("menuitem", { name: "Duplizieren" }).click();
  await reopened.locator(".archive-copy-error").filter({ hasText: "Duplizieren fehlgeschlagen" }).waitFor();
  const afterFailure = await (await fetch(origin + "api/archive")).json();
  assert.deepEqual(afterFailure.catalog.lessons.map(l => l.id), catalog.lessons.map(l => l.id));
  console.log(engine, "– Duplizieren im Kontextmenü, beide PNGs bytegleich und im frischen Browser sichtbar.");
} finally {
  await browser?.close();
  await server?.close();
  await rm(temporary, { recursive: true, force: true });
}
