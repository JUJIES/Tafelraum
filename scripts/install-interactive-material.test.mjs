import assert from "node:assert/strict";
import { syncBuiltinESMExports } from "node:module";
import fs, { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readInteractiveMaterialPackage } from "../prototypes/surface-shell-a-b/interactive-material.mjs";
import { checkInteractiveMaterial } from "./check-interactive-material.mjs";
import { installInteractiveMaterial } from "./install-interactive-material.mjs";

async function writePackage(root, body = "<h1>Hallo</h1>") {
  const packageRoot = path.join(root, "motoren-quiz");
  await mkdir(packageRoot, { recursive: true });
  await writeFile(path.join(packageRoot, "manifest.json"), JSON.stringify({
    format: "tafelraum-interactive-html",
    schemaVersion: 1,
    id: "motoren-quiz",
    title: "Motoren-Quiz",
    entry: "index.html",
    defaultViewport: { width: 900, height: 600 },
  }));
  await writeFile(path.join(packageRoot, "index.html"), body);
  return packageRoot;
}

async function writeArchive(root) {
  const materialPath = "faecher/physik/reihen/motoren/stunden/stunde-1/material";
  await mkdir(path.join(root, materialPath), { recursive: true });
  await writeFile(path.join(root, "archive.json"), JSON.stringify({
    catalog: {
      lessons: [{
        id: "stunde-1",
        materialBasis: { scope: "lesson", archivePath: materialPath },
      }],
    },
  }));
}

test("installiert ein validiertes HTML-Paket additiv und erkennt bytegleiche Wiederholung", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-interactive-install-"));
  try {
    const archiveRoot = path.join(root, "archive");
    await writeArchive(archiveRoot);
    const sourceDirectory = await writePackage(path.join(root, "source"));
    const first = await installInteractiveMaterial({ archiveRoot, lessonId: "stunde-1", sourceDirectory });
    const second = await installInteractiveMaterial({ archiveRoot, lessonId: "stunde-1", sourceDirectory });
    assert.equal(first.created, true);
    assert.equal(second.created, false);
    assert.equal(await readFile(path.join(first.targetDirectory, "index.html"), "utf8"), "<h1>Hallo</h1>");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("leitet nur fehlende Stundenablagen ab und lässt den Bestandskatalog unverändert", async (t) => {
  const archiveRoot = await mkdtemp(path.join(os.tmpdir(), "tafelraum-material-basis-"));
  t.after(() => rm(archiveRoot, { recursive: true, force: true }));
  const sourceDirectory = await writePackage(path.join(archiveRoot, "source"));
  const lesson = { id: "lesson-start", subjectId: "subject-start", seriesId: "series-start" };
  const lessons = [
    lesson,
    { ...lesson, id: "legacy", materialBasis: { scope: "series", archivePath: "shared" } },
    { ...lesson, id: "mirror", materialBasis: { sourceMirrorPath: "alt", archivePath: "shared" } },
    { ...lesson, id: "unsafe", seriesId: "../outside" },
  ];
  const file = path.join(archiveRoot, "archive.json");
  const original = JSON.stringify({ catalog: { lessons } });
  await writeFile(file, original);
  const install = lessonId => installInteractiveMaterial({ archiveRoot, lessonId, sourceDirectory });
  const result = await install(lesson.id);
  assert.equal(result.targetDirectory, path.join(archiveRoot,
    "faecher/subject-start/reihen/series-start/stunden/lesson-start/material/interaktiv/motoren-quiz"));
  assert.equal((await install(lesson.id)).created, false);
  for (const id of ["legacy", "mirror"]) await assert.rejects(install(id), /stundenspezifische Materialbasis/);
  await assert.rejects(install("unsafe"), /Ungültige Archiv-ID/);
  assert.equal(await readFile(file, "utf8"), original);
  assert.deepEqual(await readdir(archiveRoot).then(entries => entries.sort()), ["archive.json", "faecher", "source"]);
});

test("überschreibt ein vorhandenes Paket mit abweichendem Inhalt nicht", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-interactive-conflict-"));
  try {
    const archiveRoot = path.join(root, "archive");
    await writeArchive(archiveRoot);
    const sourceDirectory = await writePackage(path.join(root, "source"));
    const installed = await installInteractiveMaterial({ archiveRoot, lessonId: "stunde-1", sourceDirectory });
    await writeFile(path.join(sourceDirectory, "index.html"), "<h1>Geändert</h1>");
    await assert.rejects(
      installInteractiveMaterial({ archiveRoot, lessonId: "stunde-1", sourceDirectory }),
      /anderem Inhalt/,
    );
    assert.equal(await readFile(path.join(installed.targetDirectory, "index.html"), "utf8"), "<h1>Hallo</h1>");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("lehnt Skriptpakete ohne Room-Zustandsvertrag vor der Archivübernahme ab", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-interactive-state-contract-"));
  try {
    const archiveRoot = path.join(root, "archive");
    await writeArchive(archiveRoot);
    const sourceDirectory = await writePackage(path.join(root, "source"),
      '<button id="next">Weiter</button><script src="app.js"></script>');
    await writeFile(path.join(sourceDirectory, "app.js"),
      'document.getElementById("next").onclick = () => { window.round = 2; };');
    assert.equal((await readInteractiveMaterialPackage(sourceDirectory, "motoren-quiz")).id, "motoren-quiz");
    await assert.rejects(checkInteractiveMaterial({ sourceDirectory }), /getState und applyState/);
    await assert.rejects(installInteractiveMaterial({ archiveRoot, lessonId: "stunde-1", sourceDirectory }), /getState und applyState/);
    await writeFile(path.join(sourceDirectory, "app.js"),
      'const url = /https?:\\/\\//; let round = 1; window.tafelraumLive = { getState: () => ({ round }), applyState(value) { round = value.round; } };');
    await checkInteractiveMaterial({ sourceDirectory });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("lässt skriptfreie Formularpakete und nicht ausführbare JSON-Daten zu", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-interactive-form-contract-"));
  try {
    const sourceDirectory = await writePackage(root,
      '<input name="antwort"><script type="application/json">{"hinweis":"statisch"}</script>');
    await checkInteractiveMaterial({ sourceDirectory });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("blockiert ein Arbeitsblatt ohne Druckfähigkeit in Prüfung und Installation vor Archivmutation", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-required-print-"));
  try {
    const archiveRoot = path.join(root, "archive");
    await writeArchive(archiveRoot);
    const sourceDirectory = await writePackage(path.join(root, "source"), '<textarea id="answer"></textarea>');
    await assert.rejects(checkInteractiveMaterial({ sourceDirectory, requirePrint: true }), /A4-Druckvorlage/);
    await assert.rejects(installInteractiveMaterial({ archiveRoot, lessonId: "stunde-1", sourceDirectory, requirePrint: true }), /A4-Druckvorlage/);
    await assert.rejects(readdir(path.join(archiveRoot, "faecher/physik/reihen/motoren/stunden/stunde-1/material/interaktiv")), { code: "ENOENT" });
    for (const [script, args] of [
      ["check-interactive-material.mjs", []],
      ["install-interactive-material.mjs", ["--lesson-id", "stunde-1", "--archive-root", archiveRoot]],
    ]) {
      const result = spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), "--require-print", "--source-dir", sourceDirectory, ...args], { encoding: "utf8" });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /A4-Druckvorlage/);
    }
    // The runtime and an intentionally digital tool still accept a base package.
    assert.equal((await checkInteractiveMaterial({ sourceDirectory })).print, null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("akzeptiert ein druckbares Arbeitsblatt und verweigert einen fehlenden Druck-Einstiegspunkt", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-print-template-"));
  try {
    const archiveRoot = path.join(root, "archive");
    await writeArchive(archiveRoot);
    const sourceDirectory = await writePackage(path.join(root, "source"));
    const manifestPath = path.join(sourceDirectory, "manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    manifest.print = { entry: "print.html", page: "A4", orientation: "portrait", mode: "template" };
    await writeFile(manifestPath, JSON.stringify(manifest));
    await assert.rejects(checkInteractiveMaterial({ sourceDirectory, requirePrint: true }), { code: "ENOENT" });
    await assert.rejects(installInteractiveMaterial({ archiveRoot, lessonId: "stunde-1", sourceDirectory, requirePrint: true }), { code: "ENOENT" });
    await writeFile(path.join(sourceDirectory, "print.html"), "<h1>Leere Druckvorlage</h1>");
    // Existing legacy packages stay readable, but cannot pass the new worksheet intake.
    assert.equal((await readInteractiveMaterialPackage(sourceDirectory, "motoren-quiz")).print.entry, "print.html");
    await assert.rejects(checkInteractiveMaterial({ sourceDirectory, requirePrint: true }), /gemeinsame A4-Seiten/);
    await assert.rejects(installInteractiveMaterial({ archiveRoot, lessonId: "stunde-1", sourceDirectory, requirePrint: true }), /gemeinsame A4-Seiten/);
    await assert.rejects(readdir(path.join(archiveRoot, "faecher/physik/reihen/motoren/stunden/stunde-1/material/interaktiv")), { code: "ENOENT" });
    manifest.print = { entry: "index.html", page: "A4", orientation: "portrait", mode: "template", layout: "shared-pages" };
    await writeFile(manifestPath, JSON.stringify(manifest));
    await assert.rejects(checkInteractiveMaterial({ sourceDirectory, requirePrint: true }), /data-tafelraum-page/);
    await writeFile(path.join(sourceDirectory, "index.html"), '<main data-tafelraum-page="1"><h1>Leere Druckvorlage</h1></main>');
    assert.equal((await checkInteractiveMaterial({ sourceDirectory, requirePrint: true })).print.layout, "shared-pages");
    const result = await installInteractiveMaterial({ archiveRoot, lessonId: "stunde-1", sourceDirectory, requirePrint: true });
    assert.equal(result.created, true);
    assert.equal(await readFile(path.join(result.targetDirectory, "print.html"), "utf8"), "<h1>Leere Druckvorlage</h1>");
    const cli = spawnSync(process.execPath, [fileURLToPath(new URL("check-interactive-material.mjs", import.meta.url)), "--source-dir", sourceDirectory, "--require-print"], { encoding: "utf8" });
    assert.equal(cli.status, 0, cli.stderr);
    assert.equal(JSON.parse(cli.stdout).print.page, "A4");
    const installCli = spawnSync(process.execPath, [fileURLToPath(new URL("install-interactive-material.mjs", import.meta.url)), "--source-dir", sourceDirectory, "--lesson-id", "stunde-1", "--archive-root", archiveRoot, "--require-print"], { encoding: "utf8" });
    assert.equal(installCli.status, 0, installCli.stderr);
    assert.equal(JSON.parse(installCli.stdout).created, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("wertet nur ausführbare Quellen des Einstiegs für Room und Playback aus", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-script-intake-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const archiveRoot = path.join(root, "archive");
  await writeArchive(archiveRoot);
  const sourceDirectory = await writePackage(path.join(root, "source"));
  const options = { archiveRoot, lessonId: "stunde-1", sourceDirectory };
  const write = (file, text) => writeFile(path.join(sourceDirectory, file), text);
  const live = "window.tafelraumLive = { getState() { return {}; }, applyState(value) {} };";
  const playback = "window.tafelraumPlayback = { getStatus() { return {}; }, execute(command) {} };";
  const catalog = await readFile(path.join(archiveRoot, "archive.json"));
  const before = await readdir(archiveRoot, { recursive: true });
  async function rejected(pattern) {
    await assert.rejects(checkInteractiveMaterial(options), pattern);
    await assert.rejects(installInteractiveMaterial(options), pattern);
    assert.deepEqual(await readdir(archiveRoot, { recursive: true }), before);
    assert.deepEqual(await readFile(path.join(archiveRoot, "archive.json")), catalog);
  }

  for (const quote of ["'", '"']) {
    const example = `<div data-example=${quote}> <script>${live}</script>${quote}></div>`;
    await write("index.html", example + "<script>window.round = 2;</script>");
    await rejected(/getState und applyState/);
    await write("index.html", example + `<script>${live}</script>`);
    await checkInteractiveMaterial(options);
  }
  await write("index.html", `<p title='<script src="missing.js"></script>'>Example</p>`);
  await checkInteractiveMaterial(options);

  await write("unused.js", "// " + live);
  await write("index.html", "<script>window.round = 2;</script>");
  await rejected(/getState und applyState/);
  await write("unused.js", live + playback);
  await write("other.html", `<script>${live}${playback}</script>`);
  await write("index.html", `<!-- <script>${live}</script> -->
    <template><template></template><script>${live}</script></template>
    <textarea><script>${live}</script></textarea>
    <script nomodule>${live}</script>
    <script type=application/json>"${live}"</script>
    <script src=app.js>${live}</script>`);
  await rejected(/HTML-Skript fehlt/);
  for (const fake of [`// ${live}`, `/* ${live} */`, `const example = "${live}";`, "const text = `" + live + "`;"]) {
    await write("app.js", "window.round = 2; " + fake);
    await rejected(/getState und applyState/);
  }

  const manifest = JSON.parse(await readFile(path.join(sourceDirectory, "manifest.json"), "utf8"));
  manifest.playback = { protocol: "room-v1", initialState: {} };
  manifest.entry = "view/start.html";
  await mkdir(path.join(sourceDirectory, "view"));
  await write("manifest.json", JSON.stringify(manifest));
  await write("view/start.html", '<script type="module" src="../app.js?v=2"></script>');
  await write("app.js", `${live} /* ${playback} */\n// import "./unused.js";`);
  await rejected(/getStatus und execute/);
  await write("app.js", `import "./view/player.mjs";\n${live}`);
  await write("view/player.mjs", `import "../app.js";\n${playback}`);
  assert.equal((await checkInteractiveMaterial(options)).entry, manifest.entry);
  await write("app.js", 'import { state, player } from "./view/player.mjs"; window.tafelraumLive = state; window.tafelraumPlayback = player;');
  await write("view/player.mjs", "export const state = { getState() {}, applyState(v) {} }, player = { getStatus() {}, execute(c) {} };");
  await checkInteractiveMaterial(options);
  await write("view/start.html", '<script src="apis.js"></script><script>window.tafelraumLive = state; window.tafelraumPlayback = player;</script>');
  await write("view/apis.js", "const state = { getState() {}, applyState(v) {} }, player = { getStatus() {}, execute(c) {} };");
  const result = await installInteractiveMaterial(options);
  assert.equal(result.created, true);
  assert.equal((await installInteractiveMaterial(options)).created, false);
});

test("unvollständige lange Escape-Folgen bleiben ohne Room-Nachweis und blockieren den Prüfer nicht", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-escapes-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = await writePackage(root);
  const fake = "window.tafelraumLive = {getState(){},applyState(){}}";
  for (const quote of ["'", '"', "`"]) {
    const body = quote + ("\\" + quote).repeat(150_000) + fake;
    await writeFile(path.join(source, "index.html"), "<script>" + body + "</script>");
    const cli = spawnSync(process.execPath, [fileURLToPath(new URL("check-interactive-material.mjs", import.meta.url)),
      "--source-dir", source], { encoding: "utf8", timeout: 5000 });
    assert.ifError(cli.error);
    assert.equal(cli.status, 1);
    assert.match(cli.stderr, /getState und applyState/);
    await writeFile(path.join(source, "index.html"), "<script>const text=" + body + quote + ";" + fake + "</script>");
    await checkInteractiveMaterial({ sourceDirectory: source });
  }
});

test("ersetzt auch einen unvollständigen vorhandenen Paketordner nicht", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-existing-target-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const archiveRoot = path.join(root, "archive");
  await writeArchive(archiveRoot);
  const sourceDirectory = await writePackage(path.join(root, "source"));
  const target = path.join(archiveRoot, "faecher/physik/reihen/motoren/stunden/stunde-1/material/interaktiv/motoren-quiz");
  await mkdir(target, { recursive: true });
  await assert.rejects(installInteractiveMaterial({ archiveRoot, lessonId: "stunde-1", sourceDirectory }), { code: "ENOENT" });
  assert.deepEqual(await readdir(target), []);
  assert.deepEqual(await readdir(path.dirname(target)), ["motoren-quiz"]);
});

test("folgt beim Installieren keinen verlinkten Archivunterordnern", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-linked-material-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const archiveRoot = path.join(root, "archive");
  const outside = path.join(root, "outside");
  const sourceDirectory = await writePackage(path.join(root, "source"));
  await mkdir(archiveRoot);
  await mkdir(outside);
  const lesson = { id: "stunde-1", materialBasis: { scope: "lesson", archivePath: "material/subdir" } };
  const catalog = JSON.stringify({ catalog: { lessons: [lesson] } });
  await writeFile(path.join(archiveRoot, "archive.json"), catalog);
  const linkedSource = path.join(root, "motoren-quiz");
  await symlink(sourceDirectory, linkedSource, "junction");
  await assert.rejects(installInteractiveMaterial({ archiveRoot, lessonId: lesson.id, sourceDirectory: linkedSource }), /Paketquelle/);
  assert.deepEqual(await readdir(archiveRoot), ["archive.json"]);
  await symlink(outside, path.join(archiveRoot, "material"), "junction");
  await assert.rejects(installInteractiveMaterial({ archiveRoot, lessonId: lesson.id, sourceDirectory }), /Materialpfad enthält einen Link/);
  assert.deepEqual(await readdir(outside), []);
  assert.equal(await readFile(path.join(archiveRoot, "archive.json"), "utf8"), catalog);
});

test("prüft die Zielstunde nach dem Kopieren und nach dem Bytevergleich erneut", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-reassigned-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const archiveRoot = path.join(root, "archive");
  await writeArchive(archiveRoot);
  const sourceDirectory = await writePackage(path.join(root, "source"));
  const install = () => installInteractiveMaterial({ archiveRoot, sourceDirectory, lessonId: "stunde-1" });
  const file = path.join(archiveRoot, "archive.json");
  const original = await readFile(file, "utf8");
  const directory = path.join(archiveRoot, JSON.parse(original).catalog.lessons[0].materialBasis.archivePath, "interaktiv");
  // Change the real test catalog on a staging read or target digest read, without timing races.
  const read = fs.readFile;
  let change;
  const mock = t.mock.method(fs, "readFile", async (name, ...args) => {
    const bytes = await read(name, ...args);
    if (change && name.startsWith(directory + path.sep) && name.endsWith("index.html")) {
      const document = JSON.parse(original);
      change(document.catalog);
      change = null;
      await writeFile(file, JSON.stringify(document));
    }
    return bytes;
  });
  syncBuiltinESMExports();
  try {
    change = catalog => { catalog.lessons[0].materialBasis.archivePath = "other"; };
    await assert.rejects(install, /Materialzuordnung/);
    assert.deepEqual(await readdir(directory), []);
    await writeFile(file, original);
    const installed = await install();
    assert.equal(installed.created, true);
    for (const edit of [
      catalog => { catalog.lessons[0].materialBasis.archivePath = "other"; },
      catalog => { catalog.hiddenLessonIds = ["stunde-1"]; },
      catalog => { catalog.trash = [{kind:"lesson", id:"stunde-1"}]; },
      catalog => { catalog.lessons = []; },
    ]) {
      change = edit;
      await assert.rejects(install, /Materialzuordnung|nicht mehr verfügbar|nicht gefunden/);
      assert.equal(change, null);
      await writeFile(file, original);
    }
    assert.deepEqual(await readdir(directory), ["motoren-quiz"]);
    assert.equal((await install()).created, false);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});
