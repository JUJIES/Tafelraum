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
const engine = process.argv[2] ?? "chromium";
assert.ok(["chromium", "webkit"].includes(engine));

const fixture = await mkdtemp(path.join(tmpdir(), "tafelraum-device-import-"));
const archive = path.join(fixture, "archive");
let server, browser, gate;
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
    catalog.lessons.push({...a, id, title: "Import " + suffix});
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
        if (request.method === "PUT" && request.url.includes("/materials/file?")) {
          uploads.push(request.url);
          const held = gate;
          if (held) {
            // Hold the real HTTP response. The archive has committed when it calls end().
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
  const png = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 180; canvas.height = 100;
    const context = canvas.getContext("2d");
    context.fillStyle = "#f51c95"; context.fillRect(0, 0, 180, 100);
    return canvas.toDataURL().split(",")[1];
  }), "base64");
  async function pick(name) {
    const chooser = page.waitForEvent("filechooser");
    await button("Vom Gerät").click();
    await (await chooser).setFiles({name, mimeType: "image/png", buffer: png});
  }
  function holdUpload(fail = false) {
    gate = {ready: Promise.withResolvers(), release: Promise.withResolvers(), fail};
  }
  async function heldStatus() {
    const {promise, reject} = Promise.withResolvers();
    const timeout = setTimeout(() => reject(new Error("Fixture did not receive the upload")), 15000);
    try { return await Promise.race([gate.ready.promise, promise]); }
    finally { clearTimeout(timeout); }
  }
  function releaseUpload() {
    gate.release.resolve();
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
  async function expectPicture(visible = true) {
    await page.waitForFunction(expected => expected === [...document.querySelectorAll(".excalidraw canvas")].some(canvas => {
      if (!canvas.width || !canvas.height) return false;
      const {data} = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      for (let y = 0; y < canvas.height; y += 8) for (let x = 0; x < canvas.width; x += 8) {
        const i = 4 * (y * canvas.width + x);
        if (data[i] === 245 && data[i + 1] === 28 && data[i + 2] === 149) return true;
      }
      return false;
    }), visible);
  }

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
  assert.equal((await storedImages(a.id)).length, 1);
  assert.equal(uploads.length, 3);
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
  assert.equal((await storedImages(a.id)).length, 1, "late completion must not place an aborted image");
  assert.equal((await storedImages("lesson-B")).length, 1);
  console.log(engine, "– Geräteimport, ausstehender Stundenwechsel, zweiter Klick und Fehlerfreigabe bestanden.");
} finally {
  gate?.release.resolve();
  await browser?.close();
  await server?.close();
  await rm(fixture, {recursive: true, force: true});
}
