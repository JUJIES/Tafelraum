import { createHash } from "node:crypto";
import { Script } from "node:vm";
import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, open, readFile, readdir, rename, rm, symlink, unlink, utimes, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pruneRemovedMaterials } from "./material-removal.mjs";
import { createArchiveMiddleware, ensureLessonMaterialBases, materialRevocations } from "./archive-server.mjs";
import { spawn } from "node:child_process";

test("catalog saves preserve existing shared assignments but never create new ones", () => {
  const basis = {archiveSeriesId: "old", archivePath: "shared", scope: "series"};
  const existing = {id: "original", subjectId: "subject", seriesId: "old", materialBasis: basis};
  const old = {id: "old", materialBasis: basis};
  const saved = ensureLessonMaterialBases({
    series: [{id: "old"}, {...old, id: "copy", archiveRole: "material-basis"}],
    lessons: [{...existing, materialBasis: undefined}, {...existing, id: "added"},
      {...existing, id: "copy", seriesId: "copy", materialBasis: {...basis, scope: undefined, sourceMirrorPath: "old"}}],
  }, {series: [old], lessons: [existing]});
  assert.deepEqual(saved.series, [old, {id: "copy", archiveRole: "navigation"}]);
  assert.deepEqual(saved.lessons[0], existing);
  for (const lesson of saved.lessons.slice(1)) {
    assert.equal(lesson.materialBasis.scope, "lesson");
    assert.equal(lesson.materialBasis.archivePath, `faecher/subject/reihen/${lesson.seriesId}/stunden/${lesson.id}/material`);
  }
});

test("Windows atomic board replacement tolerates short locks and preserves data on persistent locks", {skip:process.platform!=="win32",timeout:20000}, async () => {
  const root=await mkdtemp(path.join(os.tmpdir(),"tafelraum-board-lock-"));
  const catalog=emptyCatalog();
  catalog.subjects=[{id:"subject",classId:"class",label:"Test"}];
  catalog.series=[{id:"series",classId:"class",subjectId:"subject",label:"Test"}];
  catalog.lessons=[{id:"lesson",classId:"class",subjectId:"subject",seriesId:"series",title:"Test",metadata:{scheduledFor:null},seed:{}}];
  await writeFile(path.join(root,"archive.json"),JSON.stringify({format:"tafelraum-unterrichtsarchiv",schemaVersion:1,classes:[{id:"class",label:"Test"}],catalog}));
  const middleware=createArchiveMiddleware(root),server=http.createServer((req,res)=>void middleware(req,res,()=>res.writeHead(404).end()));
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const url=`http://127.0.0.1:${server.address().port}/api/archive/lessons/lesson/board`;
  const file=path.join(root,"faecher/subject/reihen/series/stunden/lesson/board/scene.json");
  let locker;
  const lock=async()=>{
    const script=`$f=[System.IO.File]::Open('${file.replaceAll("'","''")}',[System.IO.FileMode]::Open,[System.IO.FileAccess]::Read,[System.IO.FileShare]::Read);[Console]::WriteLine('READY');[Console]::Out.Flush();[Console]::ReadLine() | Out-Null;$f.Dispose()`;
    locker=spawn(path.join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{stdio:['pipe','pipe','pipe']});
    await new Promise((resolve,reject)=>{let text='';locker.stdout.on('data',b=>{text+=b;if(text.includes('READY'))resolve();});locker.once('error',reject);locker.once('exit',code=>reject(new Error(`lock process exited ${code}: ${text}`)));});
  };
  const release=async()=>{const child=locker;locker=null;await new Promise(resolve=>{child.once('exit',resolve);child.stdin.end('\n');});};
  const put=(revision,value)=>fetch(url,{method:'PUT',headers:{'Content-Type':'application/json',...(revision?{'If-Match':revision}:{'If-None-Match':'*'})},body:JSON.stringify({schemaVersion:1,elements:[],files:{},testValue:value})});
  try {
    const first=await put(null,1);assert.equal(first.status,200);const revision=(await first.json()).revision;
    await lock();
    let settled=false;const replacement=put(revision,2).then(r=>{settled=true;return r;});
    await new Promise(resolve=>setTimeout(resolve,120));
    assert.equal(settled,false,'locked destination is not removed or acknowledged');
    assert.equal(JSON.parse(await readFile(file,'utf8')).testValue,1);
    await release();const success=await replacement;assert.equal(success.status,200,await success.clone().text());const next=(await success.json()).revision;
    assert.equal(JSON.parse(await readFile(file,'utf8')).testValue,2);
    await lock();const failed=await put(next,3);assert.equal(failed.status,500);assert.equal(JSON.parse(await readFile(file,'utf8')).testValue,2);
    assert.equal((await fetch(url)).headers.get('ETag'),next,'failed replacement preserves revision');
    assert.deepEqual(await readdir(path.dirname(file)), ["scene.json"], "failed replacement leaves no temporary board");
    await release();assert.equal((await put(revision,4)).status,409,'retry never bypasses stale-write protection');
    assert.equal((await put(next,3)).status,200,'normal write remains possible after lock release');
  } finally {if(locker)await release();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});}
});

function emptyCatalog() {
  return {
    version: 1,
    subjects: [],
    series: [],
    lessons: [],
    hiddenLessonIds: [],
    trash: [],
    subjectOrderByClassId: {},
    seriesOrderBySubjectId: {},
    lessonOrderBySeriesId: {},
  };
}

async function directoryEntries(directoryPath) {
  try {
    return await readdir(directoryPath);
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
}

test("catalog saves keep unchanged entity documents and histories stable", async () => {
  const archiveRoot = await mkdtemp(path.join(os.tmpdir(), "tafelraum-catalog-noop-test-"));
  const archive = {
    format: "tafelraum-unterrichtsarchiv",
    schemaVersion: 1,
    createdAt: "2026-08-30T12:00:00.000Z",
    updatedAt: "2026-08-30T12:00:00.000Z",
    classes: [{ id: "class-test", label: "Test" }],
    catalog: emptyCatalog(),
  };
  await writeFile(path.join(archiveRoot, "archive.json"), `${JSON.stringify(archive, null, 2)}\n`);
  const middleware = createArchiveMiddleware(archiveRoot);
  const server = http.createServer((request, response) => {
    void middleware(request, response, () => {
      response.statusCode = 404;
      response.end();
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const origin = `http://127.0.0.1:${address.port}`;
  const catalog = emptyCatalog();
  catalog.subjects.push({ id: "subject-test", classId: "class-test", label: "Englisch" });
  catalog.series.push({
    id: "series-test",
    classId: "class-test",
    subjectId: "subject-test",
    label: "Travel",
  });
  catalog.lessons.push({
    id: "lesson-test",
    classId: "class-test",
    subjectId: "subject-test",
    seriesId: "series-test",
    title: "Transport",
    metadata: { scheduledFor: null },
    seed: { prompt: "", showTransportImage: false },
  });

  try {
    const firstResponse = await fetch(`${origin}/api/archive`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catalog }),
    });
    assert.equal(firstResponse.status, 200);
    const firstArchive = await firstResponse.json();
    const subjectPath = path.join(archiveRoot, "faecher", "subject-test", "subject.json");
    const seriesPath = path.join(archiveRoot, "faecher", "subject-test", "reihen", "series-test", "series.json");
    const lessonRoot = path.join(
      archiveRoot,
      "faecher",
      "subject-test",
      "reihen",
      "series-test",
      "stunden",
      "lesson-test",
    );
    const lessonPath = path.join(lessonRoot, "lesson.json");
    const firstDocuments = await Promise.all([
      readFile(path.join(archiveRoot, "archive.json"), "utf8"),
      readFile(subjectPath, "utf8"),
      readFile(seriesPath, "utf8"),
      readFile(lessonPath, "utf8"),
    ]);

    const repeatedResponse = await fetch(`${origin}/api/archive`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catalog: firstArchive.catalog }),
    });
    assert.equal(repeatedResponse.status, 200);
    assert.equal((await repeatedResponse.json()).updatedAt, firstArchive.updatedAt);
    assert.deepEqual(await Promise.all([
      readFile(path.join(archiveRoot, "archive.json"), "utf8"),
      readFile(subjectPath, "utf8"),
      readFile(seriesPath, "utf8"),
      readFile(lessonPath, "utf8"),
    ]), firstDocuments);
    assert.equal((await directoryEntries(path.join(archiveRoot, "_history", "archive"))).length, 1);
    assert.deepEqual(await directoryEntries(path.join(lessonRoot, ".history")), []);

    const changedCatalog = structuredClone(firstArchive.catalog);
    changedCatalog.lessons[0].title = "Transport und Mobilität";
    const changedResponse = await fetch(`${origin}/api/archive`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catalog: changedCatalog }),
    });
    assert.equal(changedResponse.status, 200);
    assert.equal(await readFile(subjectPath, "utf8"), firstDocuments[1]);
    assert.equal(await readFile(seriesPath, "utf8"), firstDocuments[2]);
    assert.notEqual(await readFile(lessonPath, "utf8"), firstDocuments[3]);
    assert.equal((await directoryEntries(path.join(lessonRoot, ".history"))).length, 1);
    assert.equal((await directoryEntries(path.join(archiveRoot, "_history", "archive"))).length, 2);

    // A later batch must repair missing and malformed lesson projections
    // without replacing intact files or recording another catalog edit.
    const expanded = structuredClone(changedCatalog);
    for (let i = 1; i <= 16; i++) {
      const { materialBasis, ...lesson } = expanded.lessons[0];
      expanded.lessons.push({ ...lesson, id: "extra-" + i });
    }
    const save = async catalog => {
      const response = await fetch(origin + "/api/archive", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ catalog }),
      });
      assert.equal(response.status, 200);
      return response.json();
    };
    const many = await save(expanded);
    const extra = i => path.join(path.dirname(lessonRoot), "extra-" + i, "lesson.json");
    await unlink(extra(8));
    await writeFile(extra(16), "{");
    const repaired = await save(many.catalog);
    assert.equal(repaired.updatedAt, many.updatedAt);
    for (const i of [8, 16]) assert.equal(JSON.parse(await readFile(extra(i), "utf8")).id, "extra-" + i);
    assert.deepEqual(await directoryEntries(path.join(path.dirname(extra(1)), ".history")), []);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await rm(archiveRoot, { recursive: true, force: true });
  }
});

test("persists catalog, canvas and assets additively and archives a reset", async () => {
  const archiveRoot = await mkdtemp(path.join(os.tmpdir(), "tafelraum-archive-test-"));
  const archive = {
    format: "tafelraum-unterrichtsarchiv",
    schemaVersion: 1,
    createdAt: "2026-08-30T12:00:00.000Z",
    updatedAt: "2026-08-30T12:00:00.000Z",
    classes: [{ id: "class-test", label: "Test" }],
    catalog: emptyCatalog(),
  };
  await mkdir(archiveRoot, { recursive: true });
  await writeFile(path.join(archiveRoot, "archive.json"), `${JSON.stringify(archive, null, 2)}\n`);
  const middleware = createArchiveMiddleware(archiveRoot);
  const server = http.createServer((request, response) => {
    void middleware(request, response, () => {
      response.statusCode = 404;
      response.end();
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const origin = `http://127.0.0.1:${address.port}`;

  try {
    const catalog = emptyCatalog();
    catalog.subjects.push({ id: "subject-test", classId: "class-test", label: "Englisch" });
    catalog.series.push({
      id: "series-test",
      classId: "class-test",
      subjectId: "subject-test",
      label: "Travel",
      materialBasis: {
        archiveSeriesId: "series-test",
        archivePath: "faecher/subject-test/reihen/series-test",
        sourceMirrorPath: "Englisch/Travel",
        sourceMapPath: "_migration/current-source-map.json",
      },
    });
    catalog.lessons.push({
      id: "lesson-test",
      classId: "class-test",
      subjectId: "subject-test",
      seriesId: "series-test",
      title: "Transport",
      metadata: { scheduledFor: "2026-08-31" },
      seed: { prompt: "", showTransportImage: false },
    });
    const catalogResponse = await fetch(`${origin}/api/archive`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catalog }),
    });
    assert.equal(catalogResponse.status, 200);
    const savedCatalog = await catalogResponse.json();
    const savedLesson = savedCatalog.catalog.lessons.find((lesson) => lesson.id === "lesson-test");
    assert.equal(savedLesson.materialBasis.scope, "lesson");
    assert.equal(
      savedLesson.materialBasis.archivePath,
      "faecher/subject-test/reihen/series-test/stunden/lesson-test/material",
    );

    catalog.lessons[0].materialBasis = {
      archiveSeriesId: "series-test",
      archivePath: "faecher/subject-test/reihen/series-test",
      sourceMirrorPath: "Englisch/Travel",
      sourceMapPath: "_migration/current-source-map.json",
    };
    const staleBrowserResponse = await fetch(`${origin}/api/archive`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catalog }),
    });
    const afterStaleBrowserSave = await staleBrowserResponse.json();
    assert.equal(
      afterStaleBrowserSave.catalog.lessons.find((lesson) => lesson.id === "lesson-test").materialBasis.archivePath,
      "faecher/subject-test/reihen/series-test/stunden/lesson-test/material",
    );
    delete catalog.lessons[0].materialBasis;

    const generatedLessonResponse = await fetch(`${origin}/api/archive/lessons`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        classSelector: "Test",
        subjectSelector: "Englisch",
        seriesSelector: "Travel",
        title: "Offene Planung",
        sourceReferences: [{ path: "Englisch/Travel/reihenspiegel.md", evidence: "planned" }],
      }),
    });
    assert.equal(generatedLessonResponse.status, 201);
    const generatedLesson = await generatedLessonResponse.json();
    assert.equal(generatedLesson.created, true);
    assert.equal(generatedLesson.lesson.metadata.scheduledFor, null);
    assert.equal(generatedLesson.lesson.materialBasis.archiveSeriesId, "series-test");
    assert.equal(
      generatedLesson.lesson.materialBasis.archivePath,
      `faecher/subject-test/reihen/series-test/stunden/${generatedLesson.lesson.id}/material`,
    );
    assert.deepEqual(generatedLesson.lesson.sourceReferences, [
      { path: "Englisch/Travel/reihenspiegel.md", evidence: "planned" },
    ]);

    const repeatedLessonResponse = await fetch(`${origin}/api/archive/lessons`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        classSelector: "class-test",
        subjectSelector: "subject-test",
        seriesSelector: "series-test",
        title: "Offene Planung",
      }),
    });
    assert.equal(repeatedLessonResponse.status, 200);
    assert.equal((await repeatedLessonResponse.json()).created, false);

    catalog.trash.push({
      kind: "lesson",
      id: "lesson-test",
      label: "Transport",
      classId: "class-test",
      subjectId: "subject-test",
      seriesId: "series-test",
      deletedAt: "2026-08-30T12:01:00.000Z",
    });
    await fetch(`${origin}/api/archive`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catalog }),
    });
    catalog.trash = [];
    const restoredCatalog = await (await fetch(`${origin}/api/archive`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catalog }),
    })).json();
    assert.equal(restoredCatalog.catalog.trash.length, 0);

    const seriesRoot = path.join(archiveRoot, "faecher", "subject-test", "reihen", "series-test");
    const materialRoot = path.join(seriesRoot, "stunden", "lesson-test", "material");
    await mkdir(path.join(materialRoot, "arbeitsblaetter", "output"), { recursive: true });
    await mkdir(path.join(seriesRoot, "stunden", "lesson-test", "assets"), { recursive: true });
    await writeFile(path.join(seriesRoot, "Shared.png"), Buffer.from("legacy series image"));
    await writeFile(path.join(materialRoot, "arbeitsblaetter", "output", "Starter.png"), Buffer.from("source image"));
    await writeFile(path.join(materialRoot, "arbeitsblaetter", "Handout.pdf"), Buffer.from("source pdf"));
    await writeFile(path.join(materialRoot, "arbeitsblaetter", "Podcast.mp3"), Buffer.from("source audio"));
    await writeFile(path.join(materialRoot, "Film.mp4"), Buffer.from("source video"));
    await writeFile(path.join(materialRoot, "arbeitsblaetter", "Notizen.md"), "not listed");
    const interactiveRoot = path.join(materialRoot, "interaktiv", "motoren-quiz");
    await mkdir(path.join(interactiveRoot, "assets"), { recursive: true });
    await writeFile(path.join(interactiveRoot, "manifest.json"), `${JSON.stringify({
      format: "tafelraum-interactive-html",
      schemaVersion: 1,
      id: "motoren-quiz",
      title: "Motoren-Quiz",
      entry: "index.html",
      live: { state: "v1" },
      print: { entry: "index.html", page: "A4", orientation: "portrait", mode: "template" },
      defaultViewport: { width: 1200, height: 760 },
    }, null, 2)}\n`);
    await writeFile(path.join(interactiveRoot, "index.html"), "<!doctype html><html><body><button>Motor starten</button></body></html>");
    await writeFile(path.join(interactiveRoot, "assets", "motor.png"), Buffer.from("motor image"));
    await writeFile(path.join(interactiveRoot, "assets", "film.mp4"), Buffer.from("0123456789"));
    const invalidInteractiveRoot = path.join(materialRoot, "interaktiv", "ungueltig");
    await mkdir(invalidInteractiveRoot, { recursive: true });
    await writeFile(path.join(invalidInteractiveRoot, "manifest.json"), JSON.stringify({
      format: "tafelraum-interactive-html",
      schemaVersion: 1,
      id: "andere-id",
      title: "Ungültig",
      entry: "index.html",
    }));
    await writeFile(path.join(invalidInteractiveRoot, "index.html"), "<!doctype html><title>Ungültig</title>");
    await writeFile(path.join(seriesRoot, "stunden", "lesson-test", "assets", "canvas.png"), Buffer.from("canvas asset"));

    const copy = path.join(materialRoot, "Kopie.png");
    const lookupCopy = async () => {
      const response = await fetch(`${origin}/api/archive/lessons/lesson-test/materials`);
      const {materials} = await response.json();
      return materials.find(item => item.path === "Kopie.png");
    };
    await writeFile(copy, "source image");
    assert.equal((await lookupCopy()).sameContentAs, "arbeitsblaetter/output/Starter.png");
    await writeFile(copy, "source imAge");
    assert.equal((await lookupCopy()).sameContentAs, undefined);
    await unlink(copy);
    const materialsResponse = await fetch(`${origin}/api/archive/lessons/lesson-test/materials`);
    assert.equal(materialsResponse.status, 200);
    const materials = await materialsResponse.json();
    assert.equal(materials.basis.archiveSeriesId, "series-test");
    assert.equal(materials.basis.scope, "lesson");
    assert.equal(materials.basis.label, "Transport");
    assert.deepEqual(materials.materials.map((material) => material.path), [
      "arbeitsblaetter/Handout.pdf",
      "arbeitsblaetter/output/Starter.png",
      "arbeitsblaetter/Podcast.mp3",
      "Film.mp4",
      "interaktiv/motoren-quiz",
    ]);
    assert.equal(materials.materials.find((material) => material.name === "Podcast.mp3").kind, "audio");
    assert.equal(materials.materials.find((material) => material.name === "Podcast.mp3").mimeType, "audio/mpeg");
    assert.equal(materials.materials.find((material) => material.name === "Film.mp4").kind, "video");
    assert.equal(materials.materials.find((material) => material.name === "Film.mp4").mimeType, "video/mp4");
    const interactiveMaterial = materials.materials.find((material) => material.kind === "interactive");
    assert.ok(interactiveMaterial);
    assert.deepEqual(interactiveMaterial, {
      path: "interaktiv/motoren-quiz",
      name: "Motoren-Quiz",
      folder: "interaktiv",
      kind: "interactive",
      mimeType: "text/html",
      size: interactiveMaterial.size,
      modifiedAt: interactiveMaterial.modifiedAt,
      id: "motoren-quiz",
      entry: "index.html",
      print: { entry: "index.html", page: "A4", orientation: "portrait", mode: "template" },
      defaultViewport: { width: 1200, height: 760 },
    });
    const interactiveEntryResponse = await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/interactive/motoren-quiz/index.html`,
    );
    assert.equal(interactiveEntryResponse.status, 200);
    assert.equal(interactiveEntryResponse.headers.get("content-type"), "text/html; charset=utf-8");
    assert.match(interactiveEntryResponse.headers.get("content-security-policy"), /default-src 'none'/);
    assert.match(interactiveEntryResponse.headers.get("content-security-policy"), /connect-src 'none'/);
    assert.equal(interactiveEntryResponse.headers.get("referrer-policy"), "no-referrer");
    const interactiveHtml = await interactiveEntryResponse.text();
    assert.match(interactiveHtml, /Motor starten/);
    assert.ok(interactiveHtml.indexOf("data-tafelraum-scrollbars") < interactiveHtml.indexOf("<body>"));
    assert.match(interactiveHtml, /data-tafelraum-scrollbars>@media screen/);
    assert.equal(await readFile(path.join(interactiveRoot, "index.html"), "utf8"), "<!doctype html><html><body><button>Motor starten</button></body></html>");
    for (const script of interactiveHtml.matchAll(/<script(?: data-tafelraum-bridge)?>([\s\S]*?)<\/script>/g)) new Script(script[1]);
    assert.match(interactiveHtml, /tafelraum:interactive-zoom/);
    assert.match(interactiveHtml, /tafelraum:interactive-wheel-pan/);
    assert.match(interactiveHtml, /tafelraum:interactive-scroll/);
    assert.match(interactiveHtml, /postRootScroll/);
    assert.match(interactiveHtml, /canScrollToward/);
    assert.doesNotMatch(interactiveHtml, /tafelraum:interactive-print/);
    assert.match(interactiveHtml, /tafelraum:interactive-pan-mode/);
    assert.match(interactiveHtml, /data-tafelraum-interactive/);
    assert.match(interactiveHtml, /tafelraum:interactive-state/);
    assert.match(interactiveHtml, /contenteditable/);
    assert.match(interactiveHtml, /HTMLInputElement/);
    assert.match(interactiveHtml, /event.source!==window.parent/);
    const interactivePackageResponse = await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/interactive/motoren-quiz`,
    );
    assert.equal(interactivePackageResponse.status, 200);
    const interactivePackage = await interactivePackageResponse.json();
    assert.deepEqual(interactivePackage.live, { state: "v1" });
    assert.deepEqual(interactivePackage.print, { entry: "index.html", page: "A4", orientation: "portrait", mode: "template" });
    assert.deepEqual(interactivePackage.files.map((file) => file.path), ["assets/film.mp4", "assets/motor.png", "index.html", "manifest.json"]);
    const filmUrl = `${origin}/api/archive/lessons/lesson-test/materials/interactive/motoren-quiz/assets/film.mp4`;
    for (const [range, expected, contentRange] of [["bytes=2-5", "2345", "bytes 2-5/10"], ["bytes=-3", "789", "bytes 7-9/10"], ["bytes=7-", "789", "bytes 7-9/10"]]) {
      const part = await fetch(filmUrl, {headers: {Range: range}});
      assert.equal(part.status, 206);
      assert.equal(part.headers.get("content-type"), "video/mp4");
      assert.equal(part.headers.get("content-range"), contentRange);
      assert.equal(part.headers.get("accept-ranges"), "bytes");
      assert.match(part.headers.get("content-security-policy"), /connect-src 'none'/);
      assert.equal(await part.text(), expected);
    }
    const invalidRange = await fetch(filmUrl, {headers: {Range: "bytes=12-"}});
    assert.equal(invalidRange.status, 416);
    assert.equal(invalidRange.headers.get("content-range"), "bytes */10");
    assert.equal(await (await fetch(filmUrl)).text(), "0123456789");
    const interactiveAssetResponse = await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/interactive/motoren-quiz/assets/motor.png`,
    );
    assert.equal(interactiveAssetResponse.status, 200);
    assert.equal(interactiveAssetResponse.headers.get("content-type"), "image/png");
    assert.equal(Buffer.from(await interactiveAssetResponse.arrayBuffer()).toString(), "motor image");
    assert.equal((await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/interactive/motoren-quiz/${encodeURIComponent("assets/../index.html")}`,
    )).status, 404);
    const materialFileResponse = await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/file?path=${encodeURIComponent("arbeitsblaetter/output/Starter.png")}`,
    );
    assert.equal(materialFileResponse.status, 200);
    assert.equal(materialFileResponse.headers.get("content-type"), "image/png");
    assert.equal(materialFileResponse.headers.get("accept-ranges"), "bytes");
    assert.equal(Buffer.from(await materialFileResponse.arrayBuffer()).toString(), "source image");
    const rangedAudioResponse = await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/file?path=${encodeURIComponent("arbeitsblaetter/Podcast.mp3")}`,
      { headers: { Range: "bytes=7-11" } },
    );
    assert.equal(rangedAudioResponse.status, 206);
    assert.equal(rangedAudioResponse.headers.get("accept-ranges"), "bytes");
    assert.equal(rangedAudioResponse.headers.get("content-range"), "bytes 7-11/12");
    assert.equal(Buffer.from(await rangedAudioResponse.arrayBuffer()).toString(), "audio");
    const unsatisfiedRangeResponse = await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/file?path=${encodeURIComponent("arbeitsblaetter/Podcast.mp3")}`,
      { headers: { Range: "bytes=99-" } },
    );
    assert.equal(unsatisfiedRangeResponse.status, 416);
    assert.equal(unsatisfiedRangeResponse.headers.get("content-range"), "bytes */12");
    const rangedVideoResponse = await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/file?path=${encodeURIComponent("Film.mp4")}`,
      { headers: { Range: "bytes=7-11" } },
    );
    assert.equal(rangedVideoResponse.status, 206);
    assert.equal(rangedVideoResponse.headers.get("content-type"), "video/mp4");
    assert.equal(rangedVideoResponse.headers.get("content-range"), "bytes 7-11/12");
    assert.equal(Buffer.from(await rangedVideoResponse.arrayBuffer()).toString(), "video");
    const uploadResponse = await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/file?name=${encodeURIComponent("Hörtext.mp3")}`,
      { method: "PUT", headers: { "Content-Type": "audio/mpeg" }, body: Buffer.from("new audio") },
    );
    assert.equal(uploadResponse.status, 201);
    const uploaded = await uploadResponse.json();
    assert.equal(uploaded.material.kind, "audio");
    assert.equal(uploaded.material.mimeType, "audio/mpeg");
    assert.equal(
      uploaded.archiveMaterialPath,
      "faecher/subject-test/reihen/series-test/stunden/lesson-test/material/Hörtext.mp3",
    );
    assert.equal(Buffer.from(await (await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/file?path=${encodeURIComponent("Hörtext.mp3")}`,
    )).arrayBuffer()).toString(), "new audio");
    assert.equal((await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/file?name=${encodeURIComponent("Hörtext.mp3")}`,
      { method: "PUT", headers: { "Content-Type": "audio/mpeg" }, body: Buffer.from("new audio") },
    )).status, 200);
    const conflictUpload = await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/file?name=${encodeURIComponent("Hörtext.mp3")}`,
      { method: "PUT", headers: { "Content-Type": "audio/mpeg" }, body: Buffer.from("different audio") },
    );
    assert.equal(conflictUpload.status, 201);
    assert.equal((await conflictUpload.json()).material.name, "Hörtext – Kopie.mp3");
    const videoUploadResponse = await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/file?name=${encodeURIComponent("Unterrichtsfilm.mp4")}`,
      { method: "PUT", headers: { "Content-Type": "video/mp4" }, body: Buffer.from("new video") },
    );
    assert.equal(videoUploadResponse.status, 201);
    const uploadedVideo = await videoUploadResponse.json();
    assert.equal(uploadedVideo.material.kind, "video");
    assert.equal(uploadedVideo.material.mimeType, "video/mp4");
    const imageUploadResponse = await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/file?name=${encodeURIComponent("Tafelbild.png")}`,
      { method: "PUT", headers: { "Content-Type": "image/png" }, body: Buffer.from("new image") },
    );
    assert.equal(imageUploadResponse.status, 201);
    const uploadedImage = await imageUploadResponse.json();
    assert.equal(uploadedImage.material.kind, "image");
    assert.equal(
      uploadedImage.archiveMaterialPath,
      "faecher/subject-test/reihen/series-test/stunden/lesson-test/material/Tafelbild.png",
    );
    assert.equal((await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/file?path=${encodeURIComponent("../archive.json")}`,
    )).status, 404);
    assert.equal((await fetch(
      `${origin}/api/archive/lessons/lesson-test/materials/file?path=${encodeURIComponent("stunden/lesson-test/assets/canvas.png")}`,
    )).status, 404);

    const linkResponse = await fetch(`${origin}/api/archive/lessons/lesson-test/materials/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://youtu.be/M7lc1UVf-VE?t=12" }),
    });
    assert.equal(linkResponse.status, 201);
    const savedLink = await linkResponse.json();
    assert.equal(savedLink.created, true);
    assert.equal(savedLink.material.kind, "link");
    assert.equal(savedLink.material.provider, "youtube");
    assert.equal(savedLink.material.videoId, "M7lc1UVf-VE");
    assert.equal(savedLink.material.url, "https://www.youtube.com/watch?v=M7lc1UVf-VE");
    assert.match(savedLink.archiveMaterialPath, /\/material\/@links\//);

    const repeatedLinkResponse = await fetch(`${origin}/api/archive/lessons/lesson-test/materials/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://www.youtube.com/watch?v=M7lc1UVf-VE&feature=share" }),
    });
    assert.equal(repeatedLinkResponse.status, 200);
    const repeatedLink = await repeatedLinkResponse.json();
    assert.equal(repeatedLink.created, false);
    assert.equal(repeatedLink.material.path, savedLink.material.path);

    const linkMaterials = await (await fetch(`${origin}/api/archive/lessons/lesson-test/materials`)).json();
    assert.equal(linkMaterials.materials.find((material) => material.path === savedLink.material.path).kind, "link");
    const linkDocument = JSON.parse(await readFile(path.join(materialRoot, "links.json"), "utf8"));
    assert.equal(linkDocument.schemaVersion, 1);
    assert.equal(linkDocument.links.length, 1);
    assert.equal(linkDocument.links[0].videoId, "M7lc1UVf-VE");

    const webLinkResponse = await fetch(`${origin}/api/archive/lessons/lesson-test/materials/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://vimeo.com/123456" }),
    });
    assert.equal(webLinkResponse.status, 201);
    const savedWebLink = await webLinkResponse.json();
    assert.equal(savedWebLink.material.provider, "web");
    assert.equal(savedWebLink.material.url, "https://vimeo.com/123456");
    assert.equal(savedWebLink.material.videoId, undefined);

    const repeatedWebLinkResponse = await fetch(`${origin}/api/archive/lessons/lesson-test/materials/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://vimeo.com/123456" }),
    });
    assert.equal(repeatedWebLinkResponse.status, 200);
    assert.equal((await repeatedWebLinkResponse.json()).material.path, savedWebLink.material.path);

    const invalidLinkResponse = await fetch(`${origin}/api/archive/lessons/lesson-test/materials/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "javascript:alert(1)" }),
    });
    assert.equal(invalidLinkResponse.status, 422);
    assert.match((await invalidLinkResponse.json()).error, /http/);

    const updatedLinkDocument = JSON.parse(await readFile(path.join(materialRoot, "links.json"), "utf8"));
    assert.equal(updatedLinkDocument.links.length, 2);

    const snapshot = { schemaVersion: 1, elements: [], viewport: { scrollX: 0, scrollY: 0, zoom: { value: 1 } } };
    const firstBoardSave = await fetch(`${origin}/api/archive/lessons/lesson-test/board`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "If-None-Match": "*" },
      body: JSON.stringify(snapshot),
    });
    assert.equal(firstBoardSave.status, 200);
    const firstRevision = (await firstBoardSave.json()).revision;
    assert.match(firstRevision, /^"sha256-[a-f0-9]{64}"$/);
    const firstBoardLoad = await fetch(`${origin}/api/archive/lessons/lesson-test/board`);
    assert.equal(firstBoardLoad.headers.get("ETag"), firstRevision);
    assert.deepEqual(await firstBoardLoad.json(), snapshot);

    const updatedSnapshot = { ...snapshot, elements: [{ id: "newer-element", type: "text" }] };
    const secondBoardSave = await fetch(`${origin}/api/archive/lessons/lesson-test/board`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "If-Match": firstRevision },
      body: JSON.stringify(updatedSnapshot),
    });
    assert.equal(secondBoardSave.status, 200);
    const secondRevision = (await secondBoardSave.json()).revision;
    assert.notEqual(secondRevision, firstRevision);

    const staleBoardSave = await fetch(`${origin}/api/archive/lessons/lesson-test/board`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "If-Match": firstRevision },
      body: JSON.stringify(snapshot),
    });
    assert.equal(staleBoardSave.status, 409);
    assert.equal((await staleBoardSave.json()).code, "board_revision_conflict");
    assert.deepEqual(await (await fetch(`${origin}/api/archive/lessons/lesson-test/board`)).json(), updatedSnapshot);

    const unguardedBoardSave = await fetch(`${origin}/api/archive/lessons/lesson-test/board`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(snapshot),
    });
    assert.equal(unguardedBoardSave.status, 428);
    assert.equal((await unguardedBoardSave.json()).code, "board_revision_required");

    const concurrentSnapshots = ["first-tab", "second-tab"].map((id) => ({
      ...snapshot,
      elements: [{ id, type: "text" }],
    }));
    const concurrentBoardSaves = await Promise.all(concurrentSnapshots.map((candidate) => fetch(
      `${origin}/api/archive/lessons/lesson-test/board`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", "If-Match": secondRevision },
        body: JSON.stringify(candidate),
      },
    )));
    assert.deepEqual(concurrentBoardSaves.map((response) => response.status).sort(), [200, 409]);
    const winningResponse = concurrentBoardSaves.find((response) => response.status === 200);
    assert.ok(winningResponse);
    let currentRevision = (await winningResponse.json()).revision;
    const storedConcurrentSnapshot = await (await fetch(`${origin}/api/archive/lessons/lesson-test/board`)).json();
    assert.ok(concurrentSnapshots.some((candidate) => candidate.elements[0].id === storedConcurrentSnapshot.elements[0].id));

    // An explicitly recovered draft must retain the competing archive version,
    // even while ordinary autosave history is still within its throttle window.
    const recovery = await fetch(`${origin}/api/archive/lessons/lesson-test/board`, {
      method: "PUT", headers: {"Content-Type":"application/json", "If-Match":currentRevision, "X-Tafelraum-Recovery":"1"},
      body: JSON.stringify(snapshot),
    });
    assert.equal(recovery.status, 200);
    currentRevision = (await recovery.json()).revision;
    const historyRoot = path.join(archiveRoot, "faecher", "subject-test", "reihen", "series-test", "stunden", "lesson-test", ".history", "board");
    const versions = await Promise.all((await readdir(historyRoot)).map(name => readFile(path.join(historyRoot, name), "utf8")));
    assert.ok(versions.some(value => JSON.stringify(JSON.parse(value)) === JSON.stringify(storedConcurrentSnapshot)));
    const staleRecovery = await fetch(`${origin}/api/archive/lessons/lesson-test/board`, {
      method:"PUT",headers:{"Content-Type":"application/json","If-Match":secondRevision,"X-Tafelraum-Recovery":"1"},body:JSON.stringify(updatedSnapshot),
    });
    assert.equal(staleRecovery.status,409,'recovery never bypasses revision guards');

    const file = {
      id: "asset-test",
      mimeType: "image/png",
      dataURL: `data:image/png;base64,${Buffer.from("test image").toString("base64")}`,
      created: 123,
      lastRetrieved: 456,
    };
    assert.equal((await fetch(`${origin}/api/archive/lessons/lesson-test/assets`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ files: [file] }),
    })).status, 200);
    const loadedAssets = await (await fetch(`${origin}/api/archive/lessons/lesson-test/assets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileIds: ["asset-test"] }),
    })).json();
    assert.equal(loadedAssets.files[0].dataURL, file.dataURL);
    assert.equal(loadedAssets.files[0].lastRetrieved, file.lastRetrieved);

    assert.equal((await fetch(`${origin}/api/archive/lessons/lesson-test/board`, {
      method: "DELETE",
      headers: { "If-Match": currentRevision },
    })).status, 200);
    assert.equal((await fetch(`${origin}/api/archive/lessons/lesson-test/board`)).status, 404);
    const lessonRoot = path.join(archiveRoot, "faecher", "subject-test", "reihen", "series-test", "stunden", "lesson-test");
    assert.ok((await readdir(path.join(lessonRoot, ".history", "board"))).some((name) => name.startsWith("scene-reset-")));
    assert.equal(JSON.parse(await readFile(path.join(lessonRoot, "lesson.json"), "utf8")).title, "Transport");
    const generatedLessonRoot = path.join(
      archiveRoot,
      "faecher",
      "subject-test",
      "reihen",
      "series-test",
      "stunden",
      generatedLesson.lesson.id,
    );
    assert.equal(
      JSON.parse(await readFile(path.join(generatedLessonRoot, "lesson.json"), "utf8")).metadata.scheduledFor,
      null,
    );
    assert.deepEqual(await readdir(path.join(generatedLessonRoot, "material")), []);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await rm(archiveRoot, { recursive: true, force: true });
  }
});

test("class creation and rename preserve catalog, concurrent classes and stale catalog saves", async () => {
  const archiveRoot = await mkdtemp(path.join(os.tmpdir(), "tafelraum-classes-test-"));
  const catalog = emptyCatalog();
  const classes = [{ id: "class-dinos", label: "Dinos" }, { id: "class-9-10", label: "9/10 B-Kurs" }];
  await writeFile(path.join(archiveRoot, "archive.json"), JSON.stringify({
    format: "tafelraum-unterrichtsarchiv", schemaVersion: 1, classes, catalog,
  }));
  const middleware = createArchiveMiddleware(archiveRoot);
  const server = http.createServer((req, res) => void middleware(req, res, () => res.end()));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const request = (route, method, body) => fetch(origin + "/api/archive" + route, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  try {
    const responses = await Promise.all([
      request("/classes", "POST", { id: "class-seminar", label: "GLT-Seminar" }),
      request("/classes", "POST", { id: "class-other", label: "Förderkurs" }),
    ]);
    for (const response of responses) assert.equal(response.status, 200);
    assert.equal((await request("/classes", "POST", { id: "class-seminar", label: "GLT-Seminar" })).status, 200);
    assert.equal((await request("/classes", "POST", { id: "class-duplicate", label: " dinos " })).status, 409);
    assert.equal((await request("/classes", "POST", { id: "class-empty", label: " " })).status, 400);
    assert.equal((await request("/classes/class-seminar", "PUT", { label: "Seminar", previousLabel: "veraltet" })).status, 409);
    assert.equal((await request("/classes/class-seminar", "PUT", { label: "Seminar", previousLabel: "GLT-Seminar" })).status, 200);
    assert.equal((await request("/classes/class-missing", "PUT", { label: "Neu", previousLabel: "Alt" })).status, 404);
    assert.equal((await request("", "PUT", { catalog, classes })).status, 200);
    const final = JSON.parse(await readFile(path.join(archiveRoot, "archive.json"), "utf8"));
    assert.deepEqual(final.catalog, catalog);
    assert.deepEqual(final.classes.slice(0, 2), classes);
    assert.equal(final.classes.length, 4);
    assert.equal(final.classes.find((entry) => entry.id === "class-seminar").label, "Seminar");
    assert.ok((await readdir(path.join(archiveRoot, "_history", "archive"))).length >= 3);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(archiveRoot, { recursive: true, force: true });
  }
});

test("a slow upload leaves other lessons usable and publishes only complete material", async t => {
  const {root, api} = await openCanvasArchive(t);
  const created = await api("/lessons", "POST", {...createInput, lessonId: "other"});
  assert.equal(created.status, 201);
  const list = await api("/lessons/lesson-start/materials");
  const directory = path.join(root, (await list.json()).basis.archivePath);
  await mkdir(directory, {recursive:true});
  const release = Promise.withResolvers();
  async function* chunks() {
    yield "first";
    await release.promise;
    yield "second";
  }
  const upload = fetch(list.url + "/file?name=slow.png", {method:"PUT", body:chunks(), duplex:"half"});
  try {
    const deadline = AbortSignal.timeout(3000);
    while (!(await readdir(directory)).some(name => name.startsWith(".upload-"))) {
      deadline.throwIfAborted();
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const other = await fetch(new URL("../other/materials", list.url), {signal: AbortSignal.timeout(3000)});
    assert.equal(other.status, 200);
    const during = await fetch(list.url, {signal: AbortSignal.timeout(3000)});
    assert.deepEqual((await during.json()).materials, []);
    // A faster upload may claim the same name while the first one is still streaming.
    const fast = await fetch(list.url + "/file?name=slow.png", {
      method: "PUT", body: "complete", signal: AbortSignal.timeout(3000),
    });
    assert.equal(fast.status, 201);
  } finally {
    release.resolve();
    await upload;
  }
  assert.equal((await upload).status, 201);
  const saved = await (await upload).json();
  assert.equal(saved.material.path, "slow – Kopie.png");
  assert.equal(await readFile(path.join(directory, "slow.png"), "utf8"), "complete");
  assert.equal(await readFile(path.join(directory, saved.material.path), "utf8"), "firstsecond");
  assert.ok(!(await readdir(directory)).some(name => name.startsWith(".upload-")));
});

test("Word upload is rejected and existing Word renditions remain PDF material", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-legacy-word-"));
  const catalog = emptyCatalog();
  catalog.subjects = [{id: "subject", classId: "class", label: "Test"}];
  catalog.series = [{id: "series", classId: "class", subjectId: "subject", label: "Test"}];
  const lesson = {id: "lesson", classId: "class", subjectId: "subject", seriesId: "series", title: "Test",
    metadata: {scheduledFor: null}, seed: {}};
  catalog.lessons = [lesson, {...lesson, id: "shared", materialBasis: {
    archiveSeriesId: "series", archivePath: "shared-material", scope: "series",
  }}];
  await writeFile(path.join(root, "archive.json"), JSON.stringify({format: "tafelraum-unterrichtsarchiv",
    schemaVersion: 1, classes: [{id: "class", label: "Test"}], catalog}));
  const middleware = createArchiveMiddleware(root);
  const server = http.createServer((request, response) => void middleware(request, response, () => response.writeHead(404).end()));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const lessons = `http://127.0.0.1:${server.address().port}/api/archive/lessons`;
  const materials = lessons + "/lesson/materials";
  const upload = (name, body, lessonId = "lesson") => fetch(
    `${lessons}/${lessonId}/materials/file?` + new URLSearchParams({name}), {method: "PUT", body},
  );
  try {
    const {basis} = await (await fetch(materials)).json();
    const materialRoot = path.join(root, basis.archivePath);
    const legacy = path.join(materialRoot, "Alt – Word");
    const pdf = await readFile(new URL("../../scripts/fixtures/agent-media/two-pages.pdf", import.meta.url));
    const source = Buffer.from("synthetic original Word companion");
    await mkdir(legacy, {recursive: true});
    await writeFile(path.join(legacy, "Alt.pdf"), pdf);
    await writeFile(path.join(legacy, "Alt.docx"), source);

    for (const lessonId of ["lesson", "shared"]) {
      const rejected = await upload("Neu.DOCX", source, lessonId);
      assert.equal(rejected.status, 415);
      const {code, error} = await rejected.json();
      assert.equal(code, "unsupported_material_format");
      assert.equal(error, "Word-Dateien bitte als PDF speichern und importieren.");
    }
    assert.equal((await upload("Neu.DOCX", source, "missing")).status, 404);
    assert.equal((await upload("Neu.pdf", pdf, "shared")).status, 409);
    await assert.rejects(readdir(path.join(root, "shared-material")), {code: "ENOENT"});
    assert.deepEqual(await readdir(materialRoot), ["Alt – Word"]);
    const list = (await (await fetch(materials)).json()).materials;
    assert.deepEqual(list.map(({kind, path}) => [kind, path]), [["pdf", "Alt – Word/Alt.pdf"]]);
    const oldPdf = await fetch(materials + "/file?" + new URLSearchParams({path: list[0].path}));
    assert.equal(oldPdf.headers.get("content-type"), "application/pdf");
    assert.deepEqual(Buffer.from(await oldPdf.arrayBuffer()), pdf);
    assert.deepEqual(await readFile(path.join(legacy, "Alt.docx")), source);

    const imported = await upload("Neu.pdf", pdf);
    assert.equal(imported.status, 201);
    assert.equal((await imported.json()).material.kind, "pdf");
    assert.equal((await upload("Neu.pdf", pdf)).status, 200);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(root, {recursive: true, force: true});
  }
});

test("archive material removal cleans all referencing boards and blocks stale resurrection", async () => {
  const archiveRoot = await mkdtemp(path.join(os.tmpdir(), "tafelraum-material-remove-"));
  const catalog = emptyCatalog();
  catalog.subjects = [{id: "subject-test", classId: "class-test", label: "Test"}];
  catalog.series = [{id: "series-test", classId: "class-test", subjectId: "subject-test", label: "Test"}];
  catalog.lessons = ["lesson-test", "lesson-copy"].map(id => ({id, classId: "class-test", subjectId: "subject-test", seriesId: "series-test", title: id,
    metadata: {scheduledFor: null}, seed: {prompt: "", showTransportImage: false}}));
  await writeFile(path.join(archiveRoot, "archive.json"), JSON.stringify({format: "tafelraum-unterrichtsarchiv", schemaVersion: 1,
    classes: [{id: "class-test", label: "Test"}], catalog}));
  const middleware = createArchiveMiddleware(archiveRoot);
  const server = http.createServer((req, res) => void middleware(req, res, () => {res.statusCode = 404; res.end();}));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}/api/archive`;
  const sourcePath = "faecher/subject-test/reihen/series-test/stunden/lesson-test/material/Audio.mp3";
  const root = path.join(archiveRoot, path.posix.dirname(sourcePath));
  await mkdir(root, {recursive: true});
  await writeFile(path.join(root, "Audio.mp3"), "source bytes");
  await writeFile(path.join(root, "Keep.png"), "other source");
  const snapshot = {schemaVersion: 1, elements: [
    {id: "audio", type: "rectangle", groupIds: [], customData: {materialKind: "audio", archiveMaterialPath: sourcePath}},
    {id: "annotation", type: "freedraw", groupIds: ["tafelraum-image-annotations:audio"]},
    {id: "cover", type: "rectangle", customData: {imageId: "audio"}, groupIds: []},
    {id: "unrelated", type: "text", groupIds: [], customData: {}},
  ], clips: [{id: "material-clip", number: 1, kind: "material", elementId: "audio"},
    {id: "area", number: 2, x: 0, y: 0, width: 100, height: 100}], interactiveHtmlStates: {audio: {state: 1}},
    viewport: {scrollX: 0, scrollY: 0, zoom: {value: 1}}};
  const remove = materialPath => fetch(`${origin}/lessons/lesson-test/materials`, {method: "DELETE",
    headers: {"Content-Type": "application/json"}, body: JSON.stringify({path: materialPath})});
  try {
    for (const id of ["lesson-test", "lesson-copy"]) {
      const response = await fetch(`${origin}/lessons/${id}/board`, {method: "PUT", headers: {"Content-Type": "application/json", "If-None-Match": "*"}, body: JSON.stringify(snapshot)});
      assert.equal(response.status, 200);
    }
    assert.equal((await remove("../archive.json")).status, 404);
    const boardUrl = origin + "/lessons/lesson-test/board";
    const previous = (await fetch(boardUrl)).headers.get("etag");
    const removal = await remove("Audio.mp3");
    assert.equal(removal.status, 200);
    const revision = (await fetch(boardUrl)).headers.get("etag");
    assert.notEqual(previous, revision);
    assert.deepEqual((await removal.json()).boardChange, { previous, revision });
    const revoked = (await materialRevocations(archiveRoot)).get(sourcePath);
    assert.match(revoked, /^[a-f0-9-]{36}$/);
    assert.deepEqual((await (await fetch(`${origin}/lessons/lesson-test/materials`)).json()).materials.map(item => item.path), ["Keep.png"]);
    assert.equal((await fetch(`${origin}/lessons/lesson-test/materials/file?path=Audio.mp3`)).status, 404);
    for (const id of ["lesson-test", "lesson-copy"]) {
      const response = await fetch(`${origin}/lessons/${id}/board`);
      const board = await response.json();
      assert.deepEqual(board.elements.map(item => item.id), ["unrelated"]);
      assert.deepEqual(board.clips.map(item => item.id), ["area"]);
      assert.deepEqual(board.interactiveHtmlStates, {});
      const stale = await fetch(`${origin}/lessons/${id}/board`, {method: "PUT", headers: {"Content-Type": "application/json", "If-Match": response.headers.get("ETag")}, body: JSON.stringify(snapshot)});
      assert.equal(stale.status, 200);
      assert.deepEqual((await (await fetch(`${origin}/lessons/${id}/board`)).json()).elements.map(item => item.id), ["unrelated"]);
    }
    const histories = await readdir(path.join(root, ".history", "removed-materials"));
    assert.equal(histories.length, 1);
    assert.equal(await readFile(path.join(root, ".history", "removed-materials", histories[0], "Audio.mp3"), "utf8"), "source bytes");
    const removalFile = path.join(archiveRoot, ".material-removals.json");
    const recorded = await readFile(removalFile);
    await writeFile(path.join(root, "Audio.mp3"), "restored source");
    const search = await (await fetch(origin + "/lessons/lesson-test/materials?readOnly=1")).json();
    assert.deepEqual(search.materials.map(item => item.path), ["Audio.mp3", "Keep.png"]);
    assert.equal((await materialRevocations(archiveRoot)).get(sourcePath), revoked);
    assert.deepEqual(await readFile(removalFile), recorded);
    await rm(path.join(root, "Audio.mp3"));
    const upload = await fetch(`${origin}/lessons/lesson-test/materials/file?name=Audio.mp3`, {method: "PUT", body: "new source"});
    assert.equal(upload.status, 201);
    assert.equal((await (await fetch(`${origin}/material-removals`)).json()).removals.length, 0);
    assert.equal((await materialRevocations(archiveRoot)).get(sourcePath), revoked);
    const link = await (await fetch(`${origin}/lessons/lesson-test/materials/links`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({url: "https://example.com"})})).json();
    assert.equal((await remove(link.material.path)).status, 200);
    assert.ok(!(await (await fetch(`${origin}/lessons/lesson-test/materials`)).json()).materials.some(item => item.path === link.material.path));
    await mkdir(path.join(root, "interaktiv", "test"), {recursive: true});
    await writeFile(path.join(root, "interaktiv", "test", "manifest.json"), JSON.stringify({format: "tafelraum-interactive-html", schemaVersion: 1, id: "test", title: "Test", entry: "index.html", defaultViewport: {width: 800, height: 600}}));
    await writeFile(path.join(root, "interaktiv", "test", "index.html"), "<!doctype html><title>Test</title>");
    // Native paste renames the innermost group. Later notes use the copy's own ID.
    const current = await fetch(boardUrl);
    const copied = await current.json();
    copied.elements.push(
      {id: "sheet", type: "rectangle", groupIds: ["pasted", "outer", "tafelraum-image-annotations:sheet"],
        customData: {materialKind: "interactive-html", archiveMaterialPath: path.posix.join(path.posix.dirname(sourcePath), "interaktiv/test")}},
      {id: "pasted-note", type: "text", groupIds: ["pasted", "outer"]},
      {id: "later-note", type: "text", groupIds: ["tafelraum-image-annotations:sheet"]},
      {id: "other", type: "text", groupIds: ["outer"]},
    );
    const put = await fetch(boardUrl, {method: "PUT", headers: {"Content-Type": "application/json", "If-Match": current.headers.get("etag")}, body: JSON.stringify(copied)});
    assert.equal(put.status, 200);
    assert.equal((await remove("interaktiv/test")).status, 200);
    assert.deepEqual((await (await fetch(boardUrl)).json()).elements.map(e => e.id), ["unrelated", "other"]);
    assert.equal((await fetch(`${origin}/lessons/lesson-test/materials/interactive/test/index.html`)).status, 404);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(archiveRoot, {recursive: true, force: true});
  }
});


test("removing a shared entry keeps same-named independent copies on other boards", () => {
  const record = {archiveMaterialPath: "series/material/a.png", lessonId: "lesson-a", fileName: "a.png"};
  const image = (id, archiveMaterialPath) => ({id, type: "image", customData: {archiveMaterialPath, sourceFileName: "a.png"}});
  const shared = image("shared", record.archiveMaterialPath);
  const copy = image("copy", "lesson-b/material/a.png");
  const legacy = image("legacy", undefined);
  const board = {elements: [shared, copy, legacy]};
  assert.deepEqual(pruneRemovedMaterials(board, [record], "lesson-b").elements, [copy, legacy]);
});

test("removal preserves unrelated groups and scopes remembered IDs to their lesson", () => {
  const record = {archiveMaterialPath: "material/a.png", lessonId: "lesson-a", fileName: "a.png",
    elementIdsByLesson: {"lesson-a": ["owner", "ink"]}};
  const original = {elements: [
    {id: "owner", type: "image", groupIds: ["user-group"], customData: {archiveMaterialPath: "material/a.png"}},
    {id: "ink", type: "text", groupIds: ["tafelraum-image-annotations:owner"]},
    {id: "rendition", type: "image", customData: {role: "rich-text-rendition-v1", richTextSourceId: "ink"}},
    {id: "independent", type: "rectangle", groupIds: ["user-group"]},
  ], clips: [{kind: "material", elementId: "owner"}, {number: 2}], interactiveHtmlStates: {owner: {x: 1}, independent: {x: 2}}};
  const cleaned = pruneRemovedMaterials(original, [record], "lesson-a");
  assert.deepEqual(cleaned.elements.map(element => element.id), ["independent"]);
  assert.deepEqual(cleaned.clips, [{number: 2}]);
  assert.deepEqual(cleaned.interactiveHtmlStates, {independent: {x: 2}});
  // A clip-only undo must not reclaim the removed slot.
  assert.deepEqual(pruneRemovedMaterials({...cleaned, clips: original.clips}, [record], "lesson-a").clips, [{number: 2}]);
  const other = {elements: [{id: "owner", type: "image", customData: {archiveMaterialPath: "material/b.png"}}]};
  assert.equal(pruneRemovedMaterials(other, [record], "lesson-b"), other);
});

test("uploading identical material under a filesystem alias keeps the stored path and display name", async t => {
  const {root, api} = await openCanvasArchive(t);
  const route = "/lessons/lesson-start/materials";
  const upload = name => api(route + "/file?name=" + encodeURIComponent(name), "PUT", "same bytes");
  const original = await (await upload("Aufgabe.png")).json();
  assert.equal((await api(route, "PATCH", {path: original.material.path,
    previousDisplayName: original.material.name, displayName: "Einstieg"})).status, 200);
  const alias = "aufgabe.PNG";
  const aliasPath = path.join(root, path.dirname(original.archiveMaterialPath), alias);
  const sameFile = await readFile(aliasPath).then(() => true, error => {
    if (error.code === "ENOENT") return false;
    throw error;
  });
  const retry = await upload(alias);
  assert.equal(retry.status, sameFile ? 200 : 201);
  const result = await retry.json();
  assert.equal(result.material.path, sameFile ? original.material.path : alias);
  assert.equal(result.material.displayName, sameFile ? "Einstieg" : undefined);
  const {materials} = await (await api(route)).json();
  assert.equal(materials.length, sameFile ? 1 : 2);
});

test("material display names persist by source path for every kind without changing sources, order or boards", async () => {
  const archiveRoot = await mkdtemp(path.join(os.tmpdir(), "tafelraum-material-names-"));
  const catalog = emptyCatalog();
  catalog.subjects.push({id: "subject-test", classId: "class-test", label: "Test"});
  catalog.series.push({id: "series-test", classId: "class-test", subjectId: "subject-test", label: "Test"});
  catalog.lessons.push(...["lesson-test", "lesson-shared"].map(id => ({id, classId: "class-test",
    subjectId: "subject-test", seriesId: "series-test", title: id, metadata: {scheduledFor: null}, seed: {},
    materialBasis: {archiveSeriesId: "series-test", archivePath: "shared-material", scope: "series"}})));
  await writeFile(path.join(archiveRoot, "archive.json"), JSON.stringify({format: "tafelraum-unterrichtsarchiv", schemaVersion: 1, classes: [{id: "class-test", label: "Test"}], catalog}));
  const materialRoot = path.join(archiveRoot, "shared-material");
  await mkdir(path.join(materialRoot, "interaktiv", "test"), {recursive: true});
  const originalSources = {
    "links.json": JSON.stringify({schemaVersion: 1, links: [
      {id: "web", title: "Website", url: "https://example.com/", provider: "web", updatedAt: "2026-10-14T10:00:00Z"},
      {id: "youtube", title: "Video", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", provider: "youtube", videoId: "dQw4w9WgXcQ", updatedAt: "2026-10-14T10:00:00Z"},
    ]}),
    "01.png": "original image", "02.pdf": "original pdf", "03.mp3": "original audio", "04.mp4": "original video",
    "interaktiv/test/manifest.json": JSON.stringify({format: "tafelraum-interactive-html", schemaVersion: 1,
      id: "test", title: "Original quiz", entry: "index.html", defaultViewport: {width: 800, height: 600}}),
    "interaktiv/test/index.html": "<!doctype html><title>Original quiz</title>",
  };
  for (const [file, bytes] of Object.entries(originalSources)) await writeFile(path.join(materialRoot, file), bytes);
  const servers = [];
  const open = async () => {
    const middleware = createArchiveMiddleware(archiveRoot);
    const server = http.createServer((req, res) => void middleware(req, res, () => {res.statusCode = 404; res.end();}));
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve)); servers.push(server);
    return `http://127.0.0.1:${server.address().port}/api/archive`;
  };
  let origin = await open();
  const list = async (lesson = "lesson-test") => (await (await fetch(`${origin}/lessons/${lesson}/materials`)).json()).materials;
  const renameMaterial = (materialPath, displayName, previousDisplayName, lesson = "lesson-test") => fetch(`${origin}/lessons/${lesson}/materials`, {
    method: "PATCH", headers: {"Content-Type": "application/json"}, body: JSON.stringify({path: materialPath, displayName, previousDisplayName}),
  });
  try {
    const board = {schemaVersion: 1, elements: [{id: "one", type: "image", customData: {archiveMaterialPath: "shared-material/01.png"}},
      {id: "two", type: "image", customData: {archiveMaterialPath: "shared-material/01.png"}},
      {id: "cover", type: "rectangle", customData: {imageId: "one"}}], clips: [{id: "clip", kind: "material", number: 1, elementId: "one"}],
      viewport: {scrollX: 5, scrollY: 10, zoom: {value: 0.5}}};
    assert.equal((await fetch(`${origin}/lessons/lesson-test/board`, {method: "PUT", headers: {"Content-Type": "application/json", "If-None-Match": "*"}, body: JSON.stringify(board)})).status, 200);
    const boardUrl = `${origin}/lessons/lesson-test/board`;
    const originalBoard = await (await fetch(boardUrl)).text();
    const original = await list();
    assert.equal(original.length, 7);
    if (process.platform !== "win32") {
      const catalogFile = path.join(archiveRoot, "archive.json");
      const backup = path.join(archiveRoot, "other-catalog.json");
      await rename(catalogFile, backup);
      for (const connect of [symlink, link]) {
        await connect(backup, catalogFile);
        assert.equal((await fetch(origin)).ok, false);
        await unlink(catalogFile);
      }
      await rename(backup, catalogFile);
      assert.equal((await fetch(origin)).ok, true);
      for (const key of ["links.json", "interaktiv/test/manifest.json"]) {
        const file = path.join(materialRoot, key);
        const other = path.join(archiveRoot, "foreign.json");
        await rename(file, other);
        for (const connect of [symlink, link]) {
          await connect(other, file);
          const filtered = await list();
          if (key === "links.json") assert.equal(filtered, undefined);
          else assert.ok(!filtered.some(item => item.kind === "interactive"));
          await unlink(file);
        }
        await rename(other, file);
      }
      assert.deepEqual(await list(), original);
    }
    // Independent concurrent renames share the existing serialized material-write path.
    const responses = await Promise.all(original.map(item => renameMaterial(item.path, "  Start  ", item.name)));
    assert.ok(responses.every(response => response.status === 200));
    const namesFile = path.join(materialRoot, ".material-names.json");
    const named = await list();
    assert.deepEqual(named.map(item => item.path), original.map(item => item.path));
    assert.deepEqual(named.map(item => item.name), original.map(item => item.name));
    assert.ok(named.every(item => item.displayName === "Start"));
    assert.deepEqual(await list("lesson-shared"), named);
    assert.equal(await (await fetch(boardUrl)).text(), originalBoard);
    for (const [file, bytes] of Object.entries(originalSources)) assert.equal(await readFile(path.join(materialRoot, file), "utf8"), bytes);
    const namesBefore = await readFile(namesFile, "utf8");
    assert.equal((await renameMaterial("01.png", "Stale", "01.png")).status, 409);
    assert.equal((await renameMaterial("../archive.json", "Escape", "Start")).status, 404);
    for (const invalid of ["", "  ", "x".repeat(161), "a\nb", "bad\u0000name", 1, null]) {
      assert.equal((await renameMaterial("01.png", invalid, "Start")).status, 400);
    }
    assert.equal(await readFile(namesFile, "utf8"), namesBefore);
    const historyBefore = await directoryEntries(path.join(materialRoot, ".history", "material-names"));
    assert.equal((await renameMaterial("01.png", "Start", "Start")).status, 200);
    assert.deepEqual(await directoryEntries(path.join(materialRoot, ".history", "material-names")), historyBefore);
    // A fresh server reads the same names; restoring the source name removes only its override.
    origin = await open();
    assert.deepEqual(await list(), named);
    assert.equal((await renameMaterial("01.png", "01.png", "Start")).status, 200);
    assert.equal((await list()).find(item => item.path === "01.png").displayName, undefined);
    assert.ok((await list()).filter(item => item.path !== "01.png").every(item => item.displayName === "Start"));
    assert.ok((await directoryEntries(path.join(materialRoot, ".history", "material-names"))).length > 0);
    // Corrupt metadata must be visible as an error and never silently overwritten.
    await writeFile(namesFile, '{"schemaVersion":99,"names":{}}');
    assert.equal((await renameMaterial("01.png", "New", "01.png")).status, 500);
    assert.equal(await readFile(namesFile, "utf8"), '{"schemaVersion":99,"names":{}}');
  } finally {
    for (const server of servers) await new Promise(resolve => server.close(resolve));
    await rm(archiveRoot, {recursive: true, force: true});
  }
});

test("material order persists in the basis, rejects stale/invalid writes and appends new sources without changing boards", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-material-order-"));
  const catalog = emptyCatalog();
  catalog.subjects.push({id:"subject",classId:"class-test",label:"Test"});
  catalog.series.push({id:"series",classId:"class-test",subjectId:"subject",label:"Test"});
  catalog.lessons.push(...["one","two"].map(id=>({id,classId:"class-test",subjectId:"subject",seriesId:"series",title:id,
    metadata:{scheduledFor:null},seed:{},materialBasis:{archiveSeriesId:"series",archivePath:"shared-material",scope:"series"}})));
  await writeFile(path.join(root,"archive.json"),JSON.stringify({format:"tafelraum-unterrichtsarchiv",schemaVersion:1,classes:[{id:"class-test",label:"Test"}],catalog}));
  const materialRoot=path.join(root,"shared-material");await mkdir(materialRoot);
  for (const name of ["a.png","b.pdf","c.mp3"]) await writeFile(path.join(materialRoot,name),name);
  await writeFile(path.join(materialRoot,"links.json"),JSON.stringify({schemaVersion:1,links:[{id:"web",title:"Web",url:"https://example.com/",provider:"web",updatedAt:"2026-10-18T08:00:00Z"}]}));
  const servers=[];
  const open=async()=>{
    const middleware=createArchiveMiddleware(root),server=http.createServer((req,res)=>void middleware(req,res,()=>res.writeHead(404).end()));
    await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));servers.push(server);return `http://127.0.0.1:${server.address().port}/api/archive/lessons`;
  };
  let origin=await open();
  const list=async(id="one")=>(await(await fetch(`${origin}/${id}/materials`)).json()).materials;
  const reorder=(paths,previousPaths,id="one")=>fetch(`${origin}/${id}/materials/order`,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({paths,previousPaths})});
  try {
    const board={schemaVersion:1,elements:[],files:{}};
    assert.equal((await fetch(`${origin}/one/board`,{method:"PUT",headers:{"Content-Type":"application/json","If-None-Match":"*"},body:JSON.stringify(board)})).status,200);
    const originalBoard=await(await fetch(`${origin}/one/board`)).text();
    const initial=(await list()).map(item=>item.path),reversed=[...initial].reverse();
    assert.equal(initial.length,4);
    assert.equal((await reorder(reversed,initial)).status,200);
    assert.deepEqual((await list("two")).map(item=>item.path),reversed);
    assert.equal((await reorder(initial,initial)).status,409);
    assert.equal((await reorder([reversed[0],reversed[0]],reversed)).status,400);
    assert.equal((await reorder(["../outside",...reversed.slice(1)],reversed)).status,400);
    assert.equal((await reorder(reversed.slice(1),reversed)).status,400);
    assert.equal((await reorder(reversed,reversed,"missing")).status,404);
    origin=await open();assert.deepEqual((await list()).map(item=>item.path),reversed);
    await writeFile(path.join(materialRoot,"00-new.png"),"new");
    assert.deepEqual((await list()).map(item=>item.path),[...reversed,"00-new.png"]);
    assert.equal((await reorder(initial,reversed)).status,409);
    await unlink(path.join(materialRoot,"b.pdf"));
    assert.deepEqual((await list()).map(item=>item.path),[...reversed.filter(item=>item!=="b.pdf"),"00-new.png"]);
    for (const name of ["a.png","c.mp3"])assert.equal(await readFile(path.join(materialRoot,name),"utf8"),name);
    assert.equal(await(await fetch(`${origin}/one/board`)).text(),originalBoard);
    assert.equal(JSON.parse(await readFile(path.join(materialRoot,".material-order.json"),"utf8")).schemaVersion,1);
  } finally {
    for(const server of servers)await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});
  }
});

async function openCanvasArchive(t) {
  const { createDesktopServer } = await import("./desktop-server.mjs");
  const directory = await mkdtemp(path.join(os.tmpdir(), "tafelraum-canvas-archive-"));
  const root = path.join(directory, "archive");
  await writeFile(path.join(directory, "index.html"), "<!doctype html>");
  const server = await createDesktopServer({ archiveRoot: root, webRoot: directory });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  const origin = `http://127.0.0.1:${server.address().port}/api/archive`;
  const api = (suffix, method = "GET", body, headers = {}) => fetch(origin + suffix, {
    method, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
  });
  return { root, api };
}

test("conditional agent reads verify current catalog bytes even for same-size changes", async t => {
  const {root, api} = await openCanvasArchive(t);
  const file = path.join(root, "archive.json");
  const archive = JSON.parse(await readFile(file, "utf8"));
  archive.catalog.lessons[0].title = "Übung – Größe";
  // The change sits beyond a full read block. The title must round-trip on a miss.
  const original = " ".repeat(310_001) + JSON.stringify(archive);
  const stamp = new Date("2026-01-01T00:00:00Z");
  const replace = async text => {
    await writeFile(file, text);
    await utimes(file, stamp, stamp);
  };
  const get = revision => api("", "GET", undefined, {
    "X-Tafelraum-Agent": "1", ...(revision && {"If-None-Match": revision}),
  });
  const tag = bytes => `"sha256-${createHash("sha256").update(bytes).digest("hex")}"`;
  await replace(original);
  const revision = tag(original);
  const first = await get(revision);
  assert.equal(first.status, 200, "a caller-supplied digest alone cannot skip validation");
  assert.equal(first.headers.get("etag"), revision);
  assert.deepEqual(await first.json(), archive);
  const repeats = await Promise.all([get(revision), get(revision), get(revision)]);
  for (const response of repeats) {
    assert.equal(response.status, 304);
    assert.equal(response.headers.get("etag"), revision);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  const ui = await api("", "GET", undefined, {"If-None-Match": revision});
  assert.equal(ui.status, 200);
  assert.deepEqual(await ui.json(), archive);

  const changed = original.replace("Größe", "Grüße");
  assert.equal(Buffer.byteLength(original), Buffer.byteLength(changed));
  await replace(changed);
  const fresh = await get(revision);
  assert.equal(fresh.status, 200);
  assert.equal(fresh.headers.get("etag"), tag(changed));
  assert.equal((await fresh.json()).catalog.lessons[0].title, "Übung – Grüße");
  assert.equal((await get(tag(changed))).status, 304);
  const invalid = "!" + changed.slice(1);
  await replace(invalid);
  assert.equal((await get(tag(changed))).status, 500);
  assert.equal((await get(tag(invalid))).status, 500);
});

test("conditional agent reads retry a truncated catalog and fail closed on a second interruption", async t => {
  const {root, api} = await openCanvasArchive(t);
  const file = path.join(root, "archive.json");
  const handle = await open(file, "r");
  const prototype = Object.getPrototypeOf(handle);
  await handle.close();
  const original = await readFile(file, "utf8");
  await writeFile(file, original + " ".repeat(310_001));
  const headers = {"X-Tafelraum-Agent": "1"};
  const initial = await api("", "GET", undefined, headers);
  const read = prototype.read;
  let truncate = true;
  let interrupted = false;
  t.mock.method(prototype, "read", async function (buffer, start, length, offset) {
    if (interrupted) return {bytesRead: 0, buffer};
    const result = await read.call(this, buffer, start, length, offset);
    if (truncate && offset === 0) {
      truncate = false;
      await writeFile(file, original);
    }
    return result;
  });
  const conditional = etag => api("", "GET", undefined, {...headers, "If-None-Match": etag});
  const fresh = await conditional(initial.headers.get("etag"));
  assert.equal(fresh.status, 200);
  assert.notEqual(fresh.headers.get("etag"), initial.headers.get("etag"));
  assert.deepEqual(await fresh.json(), JSON.parse(original));
  interrupted = true;
  const unstable = await conditional(fresh.headers.get("etag"));
  assert.equal(unstable.status, 500);
  assert.match((await unstable.json()).error, /während des Lesens geändert/);
});

test("catalog reads discard an interrupted snapshot and reject a second change", async t => {
  const {root, api} = await openCanvasArchive(t);
  const file = path.join(root, "archive.json");
  const handle = await open(file, "r");
  const prototype = Object.getPrototypeOf(handle);
  await handle.close();
  const read = prototype.readFile;
  let expected = await readFile(file, "utf8");
  let changes = 0;
  let remaining = 1;
  // Change the catalog after the bytes arrive, before the final metadata check.
  t.mock.method(prototype, "readFile", async function (...args) {
    const bytes = await read.apply(this, args);
    if (remaining && bytes === expected) {
      remaining--;
      // Change size deterministically, even where an open file cannot be renamed.
      expected = JSON.stringify({...JSON.parse(bytes), testRevision: ++changes}) + " ".repeat(bytes.length);
      await writeFile(file, expected);
    }
    return bytes;
  });
  const stable = await api("");
  assert.equal(stable.status, 200);
  assert.equal((await stable.json()).testRevision, 1);
  remaining = 2;
  const unstable = await api("");
  assert.equal(unstable.status, 500);
  assert.match((await unstable.json()).error, /während des Lesens geändert/);
  assert.equal(changes, 3);
});

test("independent archive requests preserve every acknowledged image and order resets with uploads", async t => {
  const { api } = await openCanvasArchive(t);
  const endpoint = "/lessons/lesson-start/assets";
  const files = Array.from({ length: 16 }, (_, i) => ({
    id: `image-${i}`, created: 1, mimeType: "image/png",
    dataURL: "data:image/png;base64," + Buffer.alloc(i * 5000 + 1, i).toString("base64"),
  }));
  const save = file => api(endpoint, "PUT", { files: [file] });
  const read = async () => (await (await api(endpoint, "POST", { fileIds: files.map(f => f.id) })).json()).files;
  const responses = await Promise.all(files.map(save));
  assert.ok(responses.every(r => r.status === 200));
  const order = by => [...by].sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(order(await read()), order(files));
  const race = await Promise.all([api(endpoint, "DELETE"), save(files[0])]);
  assert.ok(race.every(r => r.ok));
  const remaining = await read();
  assert.ok(remaining.length === 0 || remaining.length === 1 && remaining[0].id === files[0].id);
  assert.ok((await save(files[1])).ok);
  assert.deepEqual((await read()).find(file => file.id === files[1].id), files[1]);
});

test("split legacy copies recover missing images, preserve current data and respect an explicit reset", async t => {
  const { root, api } = await openCanvasArchive(t);
  const old = id => ({ id, mimeType: "image/png", dataURL: "data:image/png;base64,T0xE", created: 1 });
  const target = id => `/lessons/${id}/assets`;
  const { catalog } = await (await api("")).json();
  const lesson = catalog.lessons[0];
  const mergedId = "legacy-edited", resetId = "legacy-reset";
  for (const id of [mergedId, resetId]) {
    assert.ok((await api(target(id), "PUT", { files: [old("same-id"), old("missing")] })).ok);
  }
  // Old versions registered the lesson but left the previously written images under _unassigned.
  const archivePath = path.join(root, "archive.json");
  const document = JSON.parse(await readFile(archivePath, "utf8"));
  for (const id of [mergedId, resetId]) document.catalog.lessons.push({ ...lesson, id });
  await writeFile(archivePath, JSON.stringify(document));
  const lessonDir = id => path.join(root, "faecher", lesson.subjectId, "reihen", lesson.seriesId, "stunden", id);
  const current = { ...old("same-id"), dataURL: "data:image/png;base64,TkVX" };
  const assets = path.join(lessonDir(mergedId), "assets");
  await mkdir(assets, { recursive: true });
  await writeFile(path.join(assets, "same-id.png"), Buffer.from("NEW"));
  await writeFile(path.join(assets, "manifest.json"), JSON.stringify({ schemaVersion: 1, assets: [
    { fileId: current.id, mimeType: current.mimeType, created: 1, fileName: "same-id.png" },
  ] }));
  await mkdir(path.join(lessonDir(resetId), ".history", "assets-reset"), { recursive: true });
  const read = async id => (await (await api(target(id), "POST", { fileIds: ["same-id", "missing"] })).json()).files;
  assert.deepEqual(await read(mergedId), [current, old("missing")]);
  assert.deepEqual(await read(mergedId), [current, old("missing")], "recovery is idempotent");
  assert.deepEqual(await read(resetId), []);
  const retained = await readdir(path.join(lessonDir(mergedId), ".history"));
  assert.ok(retained.some(name => name.startsWith("pre-catalog-assets-")));
});

test("failed adoption keeps a multi-lesson copy out of the catalog until retry", async t => {
  const { root, api } = await openCanvasArchive(t);
  const { catalog } = await (await api("")).json();
  const original = catalog.lessons[0];
  const copies = ["first-copy", "second-copy"];
  const file = { id: "img", mimeType: "image/png", dataURL: "data:image/png;base64,QQ==", created: 1 };
  for (const id of copies) {
    catalog.lessons.push({ ...original, id });
    assert.ok((await api(`/lessons/${id}/assets`, "PUT", { files: [file] })).ok);
  }
  const board = "/lessons/first-copy/board";
  const saved = await api(board, "PUT", { elements: [], value: 1 }, { "If-None-Match": "*" });
  assert.equal(saved.status, 200);
  const parent = path.join(root, "faecher", original.subjectId, "reihen", original.seriesId, "stunden");
  await mkdir(parent, { recursive: true });
  const obstacle = path.join(parent, copies[1]);
  await writeFile(obstacle, "synthetic filesystem failure");
  assert.equal((await api("", "PUT", { catalog })).status, 500);
  assert.deepEqual((await (await api("")).json()).catalog.lessons.map(l => l.id), [original.id]);
  // The pending browser catalogue can reopen the first copy before the retry.
  const reopened = await api(board);
  assert.equal(reopened.status, 200, "the first confirmed board must still be readable after the second adoption fails");
  assert.equal(reopened.headers.get("etag"), saved.headers.get("etag"));
  assert.deepEqual((await (await api("/lessons/first-copy/assets", "POST", { fileIds: [file.id] })).json()).files, [file]);
  const edited = await api(board, "PUT", { elements: [], value: 2 }, { "If-Match": reopened.headers.get("etag") });
  assert.equal(edited.status, 200);
  await unlink(obstacle);
  // A failure in the publication itself must return all newly moved folders, too.
  const history = path.join(root, "_history", "archive");
  await mkdir(path.dirname(history), { recursive: true });
  await writeFile(history, "synthetic history failure");
  assert.equal((await api("", "PUT", { catalog })).status, 500);
  assert.equal((await api(board)).headers.get("etag"), edited.headers.get("etag"));
  await unlink(history);
  assert.ok((await api("", "PUT", { catalog })).ok);
  assert.equal((await (await api(board)).json()).value, 2);
  for (const id of copies) {
    const response = await api(`/lessons/${id}/assets`, "POST", { fileIds: [file.id] });
    assert.deepEqual((await response.json()).files, [file]);
  }
});


test("retrying a registered image preserves its manifest filename and readable bytes", async t => {
  const { root, api } = await openCanvasArchive(t);
  const assets = path.join(root, "_unassigned", "stunden", "existing-image", "assets");
  const endpoint = "/lessons/existing-image/assets";
  const asset = { fileId: "photo", fileName: "photo.jpeg", mimeType: "image/jpeg", created: 1 };
  await mkdir(assets, { recursive: true });
  await writeFile(path.join(assets, asset.fileName), Buffer.from([255, 216, 255, 217]));
  await writeFile(path.join(assets, "manifest.json"), JSON.stringify({ schemaVersion: 1, assets: [asset] }));
  const read = async () => {
    const response = await api(endpoint, "POST", { fileIds: [asset.fileId] });
    assert.equal(response.status, 200);
    return (await response.json()).files;
  };
  const original = await read();
  assert.equal(original.length, 1);
  assert.equal((await api(endpoint, "PUT", { files: original })).status, 200);
  assert.deepEqual(await read(), original);
});

test("asset retry repairs an unregistered partial write and protects committed bytes", async t => {
  const { root, api } = await openCanvasArchive(t);
  const lesson = path.join(root, "_unassigned", "stunden", "partial-write");
  const assets = path.join(lesson, "assets");
  await mkdir(assets, { recursive: true });
  await writeFile(path.join(assets, "image.png"), Buffer.from([1]));
  const endpoint = "/lessons/partial-write/assets";
  const save = bytes => api(endpoint, "PUT", { files: [{ id: "image", mimeType: "image/png",
    created: 1, dataURL: "data:image/png;base64," + Buffer.from(bytes).toString("base64") }] });
  assert.equal((await save([1, 2, 3])).status, 200);
  assert.equal((await save([1, 2, 3])).status, 200);
  assert.equal((await save([1, 2, 3, 4])).status, 409);
  assert.deepEqual(await readFile(path.join(assets, "image.png")), Buffer.from([1, 2, 3]));
  const history = path.join(lesson, ".history", "partial-assets");
  const entries = await readdir(history);
  assert.equal(entries.length, 1);
  assert.deepEqual(await readFile(path.join(history, entries[0])), Buffer.from([1]));
  assert.equal(JSON.parse(await readFile(path.join(assets, "manifest.json"))).assets.length, 1);
});

test("catalog rejects newly broken ancestry before writes and allows old defects to be repaired", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-hierarchy-"));
  const catalog = emptyCatalog();
  catalog.subjects.push({ id: "legacy", classId: "absent", label: "Alt" });
  const doc = { format: "tafelraum-unterrichtsarchiv", schemaVersion: 1,
    classes: [{ id: "course", label: "Kurs" }], catalog };
  const file = path.join(root, "archive.json");
  await writeFile(file, JSON.stringify(doc));
  const middleware = createArchiveMiddleware(root);
  const server = http.createServer((req, res) => middleware(req, res, () => res.end()));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(root, { recursive: true, force: true }); });
  const save = incoming => fetch(`http://127.0.0.1:${server.address().port}/api/archive`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ catalog: incoming }) });
  for (const amend of [
    c => c.subjects.push({ id: "new", classId: "absent" }),
    c => { c.subjects[0].classId = "another-missing-parent"; },
    c => c.series.push({ id: "s", subjectId: "missing", classId: "course" }),
    c => c.series.push({ id: "s", subjectId: "legacy", classId: "course" }),
    c => c.lessons.push({ id: "lesson", subjectId: "legacy", classId: "absent", seriesId: "missing" }),
    c => { c.subjects.push({ id: "other", classId: "course" });
      c.series.push({ id: "s", subjectId: "other", classId: "course" });
      c.lessons.push({ id: "lesson", subjectId: "legacy", classId: "absent", seriesId: "s" }); },
  ]) {
    const incoming = structuredClone(catalog);
    amend(incoming);
    const response = await save(incoming);
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, "catalog_hierarchy_conflict");
    assert.equal(await readFile(file, "utf8"), JSON.stringify(doc));
    assert.deepEqual(await readdir(root), ["archive.json"]);
  }
  for (const invalid of [{}, { ...catalog, subjects: [null] },
    { ...catalog, subjects: [...catalog.subjects, ...catalog.subjects] },
    { ...catalog, seriesOrderBySubjectId: { legacy: "s" } }]) {
    assert.equal((await save(invalid)).status, 400);
    assert.equal(await readFile(file, "utf8"), JSON.stringify(doc));
  }
  catalog.subjects.push({ id: "valid", classId: "course", label: "Neu" });
  assert.equal((await save(catalog)).status, 200);
  catalog.subjects[0].classId = "course";
  assert.equal((await save(catalog)).status, 200);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")).catalog.subjects, catalog.subjects);
});

test("interactive routes and listing reject linked packages and ancestors below the archive root", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tafelraum-linked-routes-"));
  t.after(() => rm(root, {recursive:true, force:true}));
  const archive = path.join(root, "archive"), basis = "subject/material";
  const folder = path.join(archive, basis, "interaktiv", "quiz");
  await mkdir(folder, {recursive:true});
  const catalog = emptyCatalog();
  catalog.lessons.push({id:"lesson", materialBasis:{scope:"lesson", archivePath:basis}});
  await writeFile(path.join(archive, "archive.json"), JSON.stringify({format:"tafelraum-unterrichtsarchiv", schemaVersion:1, catalog}));
  await writeFile(path.join(folder, "manifest.json"), JSON.stringify({
    format:"tafelraum-interactive-html", schemaVersion:1, id:"quiz", title:"Quiz", entry:"index.html",
    sentenceCheck:{protocol:"video-lab-v1", projectId:"example"},
  }));
  await writeFile(path.join(folder, "index.html"), "<p>Quiz</p>");
  await writeFile(path.join(folder, "picture.png"), "picture");
  let calls = 0;
  const middleware = createArchiveMiddleware(archive, {sentenceGateway:async () => {
    calls++;
    return {correct:true, feedback:"OK"};
  }});
  const server = http.createServer((req,res) => void middleware(req,res,() => {res.statusCode=404; res.end();}));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const list = origin + "/api/archive/lessons/lesson/materials", base = list + "/interactive/quiz";
  async function check(allowed) {
    const response = await fetch(list);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).materials.map(item => item.path), allowed ? ["interaktiv/quiz"] : []);
    for (const url of [base, base+"/index.html", base+"/picture.png", list+"/file?path=interaktiv/quiz/picture.png"]) {
      const result = await fetch(url);
      assert.equal(result.status, allowed ? 200 : 404, url);
      await result.arrayBuffer();
    }
    const sentence = await fetch(base+"/sentence-check", {method:"POST", headers:{Origin:origin,"Content-Type":"application/json"}, body:"{}"});
    assert.equal(sentence.status, allowed ? 200 : 404);
    await sentence.arrayBuffer();
  }
  await check(true);
  for (const dir of [folder, path.dirname(folder), path.join(archive,basis), path.join(archive,"subject")]) {
    const moved = path.join(root, "outside");
    await rename(dir, moved);
    await symlink(moved, dir, "junction");
    await check(false);
    await unlink(dir);
    await rename(moved, dir);
  }
  const alias = path.join(folder, "alias.png");
  await symlink(path.join(folder, "picture.png"), alias, "file");
  const linkedFile = await fetch(list+"/file?path=interaktiv/quiz/alias.png");
  assert.equal(linkedFile.status, 404);
  await linkedFile.arrayBuffer();
  await unlink(alias);
  assert.equal(calls, 1);
  await check(true);
});

const createInput = { classSelector: "class-start", subjectSelector: "subject-start", seriesSelector: "series-start", title: "Retry" };

test("lesson creation retries repair a partial projection before confirming the same ID", async t => {
  const { root, api } = await openCanvasArchive(t);
  const folder = path.join(root, "faecher/subject-start/reihen/series-start/stunden/new");
  await mkdir(folder, { recursive: true });
  const blocked = path.join(folder, "material");
  await writeFile(blocked, "keep");
  const create = input => api("/lessons", "POST", input);
  assert.equal((await create({ ...createInput, lessonId: "new" })).status, 500);
  const canonical = await readFile(path.join(root, "archive.json"), "utf8");
  assert.equal(JSON.parse(canonical).catalog.lessons.filter(l => l.id === "new").length, 1);
  assert.equal((await create(createInput)).status, 500);
  assert.equal(await readFile(blocked, "utf8"), "keep");
  await unlink(blocked);
  const answers = await Promise.all([create(createInput), create({ ...createInput, lessonId: "new" })]);
  for (const response of answers) {
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.created, false);
    assert.equal(result.lesson.id, "new");
  }
  assert.deepEqual(await readdir(blocked), []);
  assert.equal(JSON.parse(await readFile(path.join(folder, "lesson.json"), "utf8")).id, "new");
  assert.equal(await readFile(path.join(root, "archive.json"), "utf8"), canonical);
  assert.deepEqual(await directoryEntries(path.join(folder, ".history")), []);
});

test("lesson creation cannot extend a broken hierarchy or acknowledge hidden lessons", async t => {
  const { root, api } = await openCanvasArchive(t);
  const file = path.join(root, "archive.json");
  const doc = JSON.parse(await readFile(file, "utf8"));
  const create = input => api("/lessons", "POST", input);
  doc.catalog.series[0].classId = "other";
  await writeFile(file, JSON.stringify(doc));
  assert.equal((await create(createInput)).status, 409);
  assert.equal(await readFile(file, "utf8"), JSON.stringify(doc));
  doc.catalog.series[0].classId = "class-start";
  doc.catalog.hiddenLessonIds = ["lesson-start", "hidden-without-record"];
  doc.catalog.lessons[0].title = createInput.title;
  await writeFile(file, JSON.stringify(doc));
  assert.equal((await create({ ...createInput, lessonId: "lesson-start" })).status, 409);
  assert.equal((await create({ ...createInput, lessonId: "hidden-without-record" })).status, 409);
  const created = await create(createInput);
  assert.equal(created.status, 201);
  assert.notEqual((await created.json()).lesson.id, "lesson-start");
});

test("competing first board saves report a revision conflict, not missing preconditions", async t => {
  const { api } = await openCanvasArchive(t);
  const url = "/lessons/lesson-start/board";
  const save = value => api(url, "PUT", { elements: [], value }, { "If-None-Match": "*" });
  assert.equal((await save(1)).status, 200);
  const stale = await save(2);
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).code, "board_revision_conflict");
  assert.equal((await (await api(url)).json()).value, 1);
  assert.equal((await api(url, "PUT", {})).status, 428);
});

test("catalog saves preserve previously assigned legacy material even for an older client", async t => {
  const { root, api } = await openCanvasArchive(t);
  const file = path.join(root, "archive.json");
  const doc = JSON.parse(await readFile(file, "utf8"));
  const basis = { archiveSeriesId: "series-start", archivePath: "legacy/shared" };
  doc.catalog.lessons[0].materialBasis = basis;
  await mkdir(path.join(root, basis.archivePath), { recursive: true });
  await writeFile(path.join(root, basis.archivePath, "sample.pdf"), "sample");
  await writeFile(file, JSON.stringify(doc));
  const list = async () => (await (await api("/lessons/lesson-start/materials")).json()).materials.map(m => m.path);
  assert.deepEqual(await list(), ["sample.pdf"]);
  for (const omit of [false, true]) {
    if (omit) delete doc.catalog.lessons[0].materialBasis;
    const saved = await api("", "PUT", { catalog: doc.catalog });
    assert.equal(saved.status, 200);
    assert.deepEqual((await saved.json()).catalog.lessons[0].materialBasis, basis);
    assert.deepEqual(await list(), ["sample.pdf"]);
  }
});

test("a catalog edit cannot detach an existing board by changing its storage path", async t => {
  const { root, api } = await openCanvasArchive(t);
  const url = "/lessons/lesson-start/board";
  assert.equal((await api(url, "PUT", { elements: [], value: 1 }, { "If-None-Match": "*" })).status, 200);
  const canonical = await readFile(path.join(root, "archive.json"), "utf8");
  const { catalog } = JSON.parse(canonical);
  catalog.series.push({ ...catalog.series[0], id: "other" });
  catalog.lessons[0].seriesId = "other";
  const moved = await api("", "PUT", { catalog });
  assert.equal(moved.status, 409);
  assert.equal((await moved.json()).code, "lesson_path_conflict");
  assert.equal(await readFile(path.join(root, "archive.json"), "utf8"), canonical);
  assert.equal((await (await api(url)).json()).value, 1);
});

test("full catalog sync preserves equivalent JSON and repairs damaged projections with history", async t => {
  const { root, api } = await openCanvasArchive(t);
  const { catalog } = await (await api("")).json();
  const save = () => api("", "PUT", { catalog });
  assert.equal((await save()).status, 200);
  const folder = path.join(root, "faecher/subject-start/reihen/series-start/stunden/lesson-start");
  const file = path.join(folder, "lesson.json");
  const compact = JSON.stringify(JSON.parse(await readFile(file, "utf8")));
  await writeFile(file, compact);
  assert.equal((await save()).status, 200);
  assert.equal(await readFile(file, "utf8"), compact);
  await writeFile(file, "{damaged");
  assert.equal((await save()).status, 200);
  assert.equal(JSON.parse(await readFile(file, "utf8")).id, "lesson-start");
  const history = path.join(folder, ".history");
  const entries = await readdir(history);
  assert.equal(entries.length, 1);
  assert.equal(await readFile(path.join(history, entries[0]), "utf8"), "{damaged");
});

test("catalog retries keep untouched records and order while legacy writes still replace shared entries", async t => {
  const { api } = await openCanvasArchive(t);
  const draft = (await (await api("")).json()).catalog;
  const subject = draft.subjects[0];
  const sibling = { ...subject, id: "another" };
  draft.subjects.push(sibling);
  draft.subjectOrderByClassId[subject.classId] = [subject.id, sibling.id];
  const remote = structuredClone(draft);
  remote.subjects[0].label = "Updated elsewhere";
  remote.subjectOrderByClassId[subject.classId].reverse();
  assert.equal((await api("", "PUT", { catalog: remote })).status, 200);
  sibling.label = "My edit";
  const save = catalogChanges => api("", "PUT", { catalog: draft, catalogChanges, trashChanges: [] });
  assert.equal((await save("subjects:another")).status, 400);
  const {catalog} = await (await save(["subjects:another"])).json();
  assert.deepEqual(catalog.subjects.map(item => item.label), ["Updated elsewhere", "My edit"]);
  assert.deepEqual(catalog.subjectOrderByClassId, remote.subjectOrderByClassId);
  assert.deepEqual((await (await save(undefined)).json()).catalog.subjects, draft.subjects);
});

test("stale catalog edits keep unrelated trash and hidden IDs across delete and restore", async t => {
  const { api } = await openCanvasArchive(t);
  const initial = (await (await api("")).json()).catalog;
  initial.series.push({ ...initial.series[0], id: "other-series" });
  initial.lessons.push({ ...initial.lessons[0], id: "other", seriesId: "other-series", materialBasis: undefined });
  const lesson = { kind: "lesson", id: "lesson-start", deletedAt: "2026-01-01" };
  const series = { kind: "series", id: "series-start", deletedAt: "2026-01-02" };
  async function put(catalog, trashChanges) {
    const response = await api("", "PUT", { catalog, trashChanges });
    assert.equal(response.status, 200);
    return (await response.json()).catalog;
  }
  const deleted = await put({ ...initial, trash: [lesson], hiddenLessonIds: ["legacy"] });
  const stale = await put(initial, []);
  assert.deepEqual(stale.trash, [lesson]);
  assert.deepEqual(stale.hiddenLessonIds, ["legacy"]);
  assert.deepEqual((await put({ ...initial, trash: [series] }, ["series:series-start"])).trash, [lesson, series]);
  assert.deepEqual((await put(initial, ["lesson:lesson-start"])).trash, [series]);
  assert.deepEqual((await put(deleted, [])).trash, [series]);
});

test("an externally changed scene must validate even with a matching ETag", async t => {
  const { api, root } = await openCanvasArchive(t);
  const url = "/lessons/lesson-start/board";
  const file = path.join(root, "faecher/subject-start/reihen/series-start/stunden/lesson-start/board/scene.json");
  const board = { schemaVersion: 1, elements: [] };
  const saved = await api(url, "PUT", board, { "If-None-Match": "*" });
  assert.equal(saved.status, 200);
  const { revision } = await saved.json();
  const original = await readFile(file);
  const invalid = Buffer.from(original);
  invalid[0] = 0x21;
  await writeFile(file, invalid);
  const external = `"sha256-${createHash("sha256").update(invalid).digest("hex")}"`;
  const changed = { ...board, elements: [{ id: "edit", type: "text" }] };
  const refused = await api(url, "PUT", changed, { "If-Match": external });
  assert.equal(refused.status, 500);
  assert.deepEqual(await readFile(file), invalid);

  await writeFile(file, original);
  assert.equal((await api(url, "PUT", changed, { "If-Match": external })).status, 409);
  assert.equal((await api(url, "PUT", changed, { "If-Match": revision })).status, 200);
  assert.deepEqual(await (await api(url, "GET")).json(), changed);
});

test("identical board requests recheck removals and never reuse a filtered encoding", async t => {
  const { api, root } = await openCanvasArchive(t);
  const url = "/lessons/lesson-start/board";
  const file = path.join(root, "faecher/subject-start/reihen/series-start/stunden/lesson-start/board/scene.json");
  const removalFile = path.join(root, ".material-removals.json");
  const record = { lessonId: "lesson-start", fileName: "sheet.png", archiveMaterialPath: "material/sheet.png" };
  const keep = { id: "label", type: "text", text: "keep" };
  const board = { schemaVersion: 1, elements: [
    { id: "sheet", type: "image", customData: { archiveMaterialPath: record.archiveMaterialPath } },
    { id: "note", type: "freedraw", groupIds: ["tafelraum-image-annotations:sheet"] },
    keep,
  ] };
  const save = async headers => {
    const response = await api(url, "PUT", board, headers);
    assert.equal(response.status, 200);
    return (await response.json()).revision;
  };
  const revision = await save({ "If-None-Match": "*" });
  assert.equal(await save({ "If-Match": revision }), revision);

  // The removal list changes while both the request and scene file stay the same.
  await writeFile(removalFile, JSON.stringify({ schemaVersion: 1, removals: [record] }));
  assert.deepEqual((await (await api(url)).json()).elements, [keep]);
  const filtered = await save({ "If-Match": revision });
  assert.notEqual(filtered, revision);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")).elements, [keep]);
  await writeFile(removalFile, JSON.stringify({ schemaVersion: 1, removals: [] }));
  assert.equal(await save({ "If-Match": filtered }), revision);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), board);
});

test("a confirmed retry still rejects replacement and deletion outside the server", async t => {
  const { api, root } = await openCanvasArchive(t);
  const url = "/lessons/lesson-start/board";
  const file = path.join(root, "faecher/subject-start/reihen/series-start/stunden/lesson-start/board/scene.json");
  const board = { elements: [], value: 1 };
  const first = await api(url, "PUT", board, { "If-None-Match": "*" });
  const revision = (await first.json()).revision;
  const retry = () => api(url, "PUT", board, { "If-Match": revision });
  const external = { ...board, value: 2 };
  await writeFile(file, JSON.stringify(external, null, 2) + "\n");
  assert.equal((await retry()).status, 409);
  assert.deepEqual(await (await api(url)).json(), external);
  await rm(file);
  assert.equal((await retry()).status, 409);
  assert.equal((await api(url)).status, 404);
});

test("dense board saves confirm the exact bytes and still guard identical retries", async t => {
  const { api, root } = await openCanvasArchive(t);
  const url = "/lessons/lesson-start/board";
  const file = path.join(root, "faecher/subject-start/reihen/series-start/stunden/lesson-start/board/scene.json");
  const board = { schemaVersion: 1, elements: [
    { id: "label", type: "text", text: "Größe 📐" },
    { id: "ink", type: "freedraw", points: Array.from({ length: 4096 }, (_, i) => [i / 8, Math.sin(i)]) },
  ] };
  const saved = await api(url, "PUT", board, { "If-None-Match": "*" });
  assert.equal(saved.status, 200);
  const { revision } = await saved.json();
  const bytes = await readFile(file);
  assert.deepEqual(bytes, Buffer.from(`${JSON.stringify(board, null, 2)}\n`));
  assert.equal(revision, `"sha256-${createHash("sha256").update(bytes).digest("hex")}"`);
  assert.deepEqual(await (await api(url)).json(), board);
  const retry = await api(url, "PUT", board, { "If-Match": revision });
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).revision, revision);
  assert.equal((await api(url, "PUT", board, { "If-Match": '"stale"' })).status, 409);

  // Simulate different, valid JSON reaching disk. Never confirm it as the requested scene.
  const handle = await open(file, "r");
  const prototype = Object.getPrototypeOf(handle);
  await handle.close();
  const write = prototype.writeFile;
  t.mock.method(prototype, "writeFile", function () {
    return write.call(this, JSON.stringify({ elements: [], external: true }));
  }, { times: 1 });
  const changed = await api(url, "PUT", { elements: [] }, { "If-Match": revision });
  assert.equal(changed.status, 409);
  assert.equal((await changed.json()).code, "board_revision_conflict");
});

test("interrupted board writes leave room for retry and preserve the confirmed revision", async t => {
  const { api, root } = await openCanvasArchive(t);
  const url = "/lessons/lesson-start/board";
  const first = await api(url, "PUT", { elements: [], value: 1 }, { "If-None-Match": "*" });
  const revision = (await first.json()).revision;
  const folder = path.join(root, "faecher/subject-start/reihen/series-start/stunden/lesson-start/board");
  const save = () => api(url, "PUT", { elements: [], value: 2 }, { "If-Match": revision });
  const handle = await open(path.join(folder, "scene.json"), "r");
  const prototype = Object.getPrototypeOf(handle);
  await handle.close();
  const original = prototype.writeFile;
  const write = t.mock.method(prototype, "writeFile", async function (contents, options) {
    await original.call(this, contents.slice(0, 10), options);
    throw Object.assign(new Error("No space left on device"), { code: "ENOSPC" });
  }, { times: 1 });
  assert.equal((await save()).status, 500);
  assert.equal(write.mock.callCount(), 1);
  assert.deepEqual(await readdir(folder), ["scene.json"]);
  const confirmed = await api(url);
  assert.equal(confirmed.headers.get("etag"), revision);
  assert.equal((await confirmed.json()).value, 1);
  assert.equal((await save()).status, 200);
});

test("board history checks actual modification times beyond the first batch of names", async t => {
  const { api, root } = await openCanvasArchive(t);
  const history = path.join(root, "faecher/subject-start/reihen/series-start/stunden/lesson-start/.history/board");
  let revision;
  const save = async scrollX => {
    const headers = revision ? { "If-Match": revision } : { "If-None-Match": "*" };
    const response = await api("/lessons/lesson-start/board", "PUT", { elements: [], viewport: { scrollX } }, headers);
    assert.equal(response.status, 200);
    revision = (await response.json()).revision;
  };
  await save(1);
  await mkdir(history, { recursive: true });
  const old = new Date(Date.now() - 3_600_000);
  for (let i = 0; i < 35; i++) {
    const name = path.join(history, `scene-2099-${i}.json`);
    await writeFile(name, "{}");
    await utimes(name, old, old);
  }
  // An older name was just restored. The normal throttle must still apply.
  const restored = path.join(history, "scene-2000-restored.json");
  await writeFile(restored, "{}");
  await save(2);
  assert.equal((await readdir(history)).length, 36);
  await utimes(restored, old, old);
  await save(3);
  await save(4);
  const names = await readdir(history);
  assert.equal(names.length, 37);
  const copy = names.find(name => !name.startsWith("scene-2099-") && name !== path.basename(restored));
  assert.equal(JSON.parse(await readFile(path.join(history, copy), "utf8")).viewport.scrollX, 2);
});

test("explicit recovery protects the current version even when the first save is identical", async t => {
  const { api, root } = await openCanvasArchive(t);
  const url = "/lessons/lesson-start/board";
  const save = async (value, headers) => {
    const response = await api(url, "PUT", { elements: [], value }, headers);
    assert.equal(response.status, 200);
    return (await response.json()).revision;
  };
  const first = await save(1, { "If-None-Match": "*" });
  const second = await save(2, { "If-Match": first });
  assert.equal(await save(2, { "If-Match": second, "X-Tafelraum-Recovery": "1" }), second);
  await save(3, { "If-Match": second });
  const history = path.join(root, "faecher/subject-start/reihen/series-start/stunden/lesson-start/.history/board");
  const versions = await Promise.all((await readdir(history)).map(async file => JSON.parse(await readFile(path.join(history, file), "utf8")).value));
  assert.ok(versions.includes(2));
});

test("an implicit lesson directory cannot be redirected to a series by a stale client", async t => {
  const { api, root } = await openCanvasArchive(t);
  const file = path.join(root, "archive.json");
  const doc = JSON.parse(await readFile(file, "utf8"));
  delete doc.catalog.lessons[0].materialBasis;
  await writeFile(file, JSON.stringify(doc));
  const materials = "/lessons/lesson-start/materials";
  assert.equal((await api(materials + "/file?name=original.png", "PUT", "bytes")).status, 201);
  doc.catalog.lessons[0].materialBasis = { scope: "series", archivePath: "legacy/shared", archiveSeriesId: "series-start" };
  assert.equal((await api("", "PUT", { catalog: doc.catalog })).status, 200);
  assert.deepEqual((await (await api(materials)).json()).materials.map(item => item.path), ["original.png"]);
});

test("staged material copies reject occupied targets and survive a failed adoption", async t => {
  const { api, root } = await openCanvasArchive(t);
  const { catalog } = await (await api("")).json();
  const source = catalog.lessons[0];
  const target = { id: "copy", subjectId: source.subjectId, seriesId: source.seriesId };
  const route = "/lessons/lesson-start/materials";
  const prepare = data => api(route + "/copy", "POST", data);
  assert.equal((await api(route + "/file?name=source.png", "PUT", "copy me")).status, 201);
  assert.equal((await prepare(source)).status, 400);
  assert.equal((await prepare({ ...target, seriesId: ".." })).status, 400);
  const prepared = await prepare(target);
  assert.equal(prepared.status, 200);
  const { targetArchivePath } = await prepared.json();
  assert.equal((await prepare(target)).status, 409);
  const folder = path.join(root, targetArchivePath);
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, "other.txt"), "keep");
  catalog.lessons.push({ ...source, ...target, materialBasis: undefined });
  const save = () => api("", "PUT", { catalog });
  assert.equal((await save()).status, 409);
  assert.equal(await readFile(path.join(folder, "other.txt"), "utf8"), "keep");
  assert.equal((await (await api("")).json()).catalog.lessons.length, 1);
  await rename(folder, folder + "-original");
  assert.equal((await save()).status, 200);
  assert.equal((await api("/lessons/copy/materials/copy", "DELETE")).status, 409);
  assert.equal(await readFile(path.join(folder, "source.png"), "utf8"), JSON.stringify("copy me"));
});

test("concurrent trash operations cannot remove each other's last fallback lesson", async t => {
  const { api } = await openCanvasArchive(t);
  await api("/lessons", "POST", { ...createInput, lessonId: "second" });
  const { catalog } = await (await api("")).json();
  const results = await Promise.all(["lesson-start", "second"].map(id => api("", "PUT", {
    catalog: { ...catalog, trash: [{ kind: "lesson", id }] }, trashChanges: [`lesson:${id}`],
  })));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal((await (await api("")).json()).catalog.trash.length, 1);
});

test("a lost delete acknowledgement cannot undo another tab's subsequent restore on retry", async t => {
  const { api } = await openCanvasArchive(t);
  await api("/lessons", "POST", { ...createInput, lessonId: "second" });
  const { catalog } = await (await api("")).json();
  const deletion = { kind: "lesson", id: "second", deletedAt: "2026-12-06T09:00:00.000Z" };
  const save = async (trash, title) => {
    const draft = structuredClone(catalog);
    draft.trash = trash;
    draft.lessons[0].title = title;
    const response = await api("", "PUT", { catalog: draft, trashChanges: ["lesson:second"] });
    assert.equal(response.status, 200);
    return (await response.json()).catalog;
  };
  await save([deletion], "A"); // Response lost after commit.
  await save([], "A");
  const retried = await save([deletion], "B");
  assert.deepEqual(retried.trash, []);
  assert.equal(retried.lessons[0].title, "B");
  const fresh = { ...deletion, deletedAt: "2026-12-06T09:05:00.000Z" };
  assert.deepEqual((await save([fresh], "B")).trash, [fresh]);
});

test("board and asset routes share a lazy catalogue lookup and reread same-size replacements", async t => {
  const { root, api } = await openCanvasArchive(t);
  const file = path.join(root, "archive.json");
  const source = await readFile(file, "utf8");
  const handle = await open(file, "r");
  const prototype = Object.getPrototypeOf(handle);
  await handle.close();
  const read = prototype.readFile;
  let reads = 0;
  t.mock.method(prototype, "readFile", async function (...args) {
    const bytes = await read.apply(this, args);
    if (bytes === source) reads++;
    return bytes;
  });
  const board = "/lessons/lesson-start/board";
  const assets = "/lessons/lesson-start/assets";
  const create = value => api(board, "PUT", {elements: [], value}, {"If-None-Match": "*"});
  assert.equal((await create("original")).status, 200);
  assert.equal(reads, 1);
  assert.equal((await (await api(board)).json()).value, "original");
  assert.equal((await api(assets, "POST", {fileIds: []})).status, 200);
  assert.equal(reads, 1, "warm routing retains only lesson coordinates");
  assert.equal((await api("")).status, 200);
  assert.equal(reads, 2, "a full catalogue read always sees the file");

  const moved = source.replaceAll("series-start", "series-other");
  assert.notEqual(source, moved);
  assert.equal(source.length, moved.length);
  await writeFile(file + ".new", moved);
  await rename(file + ".new", file);
  assert.equal((await api(board)).status, 404);
  assert.equal((await create("moved")).status, 200);
  await writeFile(file, source + "\n");
  assert.equal((await (await api(board)).json()).value, "original");
  assert.equal(reads, 2);
});

test("warm routing fails closed on broken catalogues, unsafe coordinates and links", async t => {
  const { root, api } = await openCanvasArchive(t);
  const file = path.join(root, "archive.json");
  const source = await readFile(file, "utf8");
  const board = "/lessons/lesson-start/board";
  const save = () => api(board, "PUT", {elements: []}, {"If-None-Match": "*"});
  assert.equal((await api(board)).status, 404);
  for (const invalid of ["{", "{}", JSON.stringify({...JSON.parse(source), catalog: {lessons: "bad"}}),
    source.replaceAll("series-start", "..")]) {
    await writeFile(file, invalid);
    assert.equal((await save()).status, 500);
  }
  await unlink(file);
  assert.equal((await save()).status, 500);
  await writeFile(file + ".original", source);
  await link(file + ".original", file);
  assert.equal((await save()).status, 500);
  await unlink(file);
  if (process.platform !== "win32") {
    await symlink(file + ".original", file);
    assert.equal((await save()).status, 500);
    await unlink(file);
  }
  await rename(file + ".original", file);
  assert.equal((await save()).status, 200, "failed writes never reached a previous or fallback path");
});

test("concurrent canvas reads adopt a previously unknown lesson after external registration", async t => {
  const { root, api } = await openCanvasArchive(t);
  const file = path.join(root, "archive.json");
  const doc = JSON.parse(await readFile(file, "utf8"));
  const board = id => "/lessons/" + id + "/board";
  const ids = ["lesson-start", "late"];
  for (const id of ids) {
    assert.equal((await api(board(id), "PUT", {elements: [], id}, {"If-None-Match": "*"})).status, 200);
  }
  const staged = path.join(root, "_unassigned", "stunden", "late", "board", "scene.json");
  assert.equal(JSON.parse(await readFile(staged, "utf8")).id, "late");
  doc.catalog.lessons.push({...doc.catalog.lessons[0], id: "late"});
  await writeFile(file + ".new", JSON.stringify(doc));
  await rename(file + ".new", file);
  const concurrent = await Promise.all([...ids, ...ids].map(async id => (await (await api(board(id))).json()).id));
  assert.deepEqual(concurrent, [...ids, ...ids]);
  await assert.rejects(readFile(staged), {code: "ENOENT"});
  const adopted = path.join(root, "faecher/subject-start/reihen/series-start/stunden/late/board/scene.json");
  assert.equal(JSON.parse(await readFile(adopted, "utf8")).id, "late");
});

test("view-only confirmations preserve board bytes and reject stale, malformed and unguarded views", async t => {
  const { api, root } = await openCanvasArchive(t);
  const url = "/lessons/lesson-start/board";
  const folder = path.join(root, "faecher/subject-start/reihen/series-start/stunden/lesson-start/board");
  const file = path.join(folder, "scene.json");
  const view = path.join(folder, "viewport.json");
  const scene = {schemaVersion: 1, elements: [{id: "box"}], viewport: {scrollX: 0, scrollY: 0, zoom: {value: 1}}};
  const viewport = {scrollX: -89.5, scrollY: 77, zoom: {value: 1.25}};
  const first = await api(url, "PUT", scene, {"If-None-Match": "*"});
  const revision = first.headers.get("etag");
  const headers = {"If-Match": revision};
  const bytes = await readFile(file);
  const post = data => api(url, "POST", data, headers);
  assert.equal((await api(url, "POST", {viewport})).status, 428);
  assert.equal((await post({viewport, elements: []})).status, 400);
  assert.equal((await post({viewport: {...viewport, zoom: {value: 0}}})).status, 400);
  assert.equal((await post({viewport})).status, 200);
  assert.deepEqual(await (await post({})).json(), {saved: true, revision});
  assert.deepEqual(await readFile(file), bytes);
  assert.deepEqual(await (await api(url)).json(), {...scene, viewport});
  const oldView = await readFile(view);
  const next = {...scene, elements: []};
  const second = await api(url, "PUT", next, headers);
  assert.equal(second.status, 200);
  assert.equal((await post({viewport})).status, 409);
  await writeFile(view, oldView);
  assert.deepEqual(await (await api(url)).json(), next);
  await writeFile(view, "{");
  assert.deepEqual(await (await api(url)).json(), next);
  assert.equal((await api(url, "DELETE", undefined, {"If-Match":second.headers.get("etag")})).status, 200);
  assert.equal((await post({viewport})).status, 409);
  assert.deepEqual(await readdir(folder), []);
});

test("batched Canvas assets escape metadata, preserve manifest order and fail before sending partial JSON", async t => {
  const { root, api } = await openCanvasArchive(t);
  const endpoint = "/lessons/batched/assets";
  const files = Array.from({ length: 6 }, (_, index) => ({
    id: "file-" + index, created: index, mimeType: "image/png",
    label: 'Übung "A" 🖍\n\\', nested: {dataURL: '", "extra": true'},
    dataURL: "data:image/png;base64," + Buffer.alloc(index + 1, 255).toString("base64"),
  }));
  assert.ok((await api(endpoint, "PUT", { files })).ok);
  const read = () => api(endpoint, "POST", { fileIds: ["file-5", "missing", ...files.map(f => f.id)] });
  const result = await read();
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.deepEqual(await result.json(), { files });
  await rm(path.join(root, "_unassigned", "stunden", "batched", "assets", "file-5.png"));
  const missing = await read();
  assert.equal(missing.ok, false);
  assert.ok((await missing.json()).error);
});

test("neighbor image reads respect budgets, staging and byte replacement under the same ID", async t => {
  const {root, api} = await openCanvasArchive(t);
  const target = "/lessons/lesson-start";
  const assets = target + "/assets";
  const prepare = async () => (await (await api(assets, "POST", {prepareImages:true})).json()).files;
  const png = (id, width, height, size = 52000) => {
    const bytes = Buffer.alloc(size);
    Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(bytes);
    bytes.writeUInt32BE(width, 16);
    bytes.writeUInt32BE(height, 20);
    return {id, created: 1, mimeType:"image/png", dataURL:"data:image/png;base64," + bytes.toString("base64")};
  };
  const files = [png("big",5000,5000), png("first",3000,3000), png("second",2000,2000),
    png("small",20,20,400), png("orphan",50,50)];
  assert.ok((await api(assets, "PUT", {files})).ok);
  const elements = files.map(({id}) => ({type:"image", fileId:id, isDeleted:id === "orphan"}));
  assert.ok((await api(target + "/board", "PUT", {elements}, {"If-None-Match":"*"})).ok);
  const [image, ...others] = await prepare();
  assert.equal(image.id, "first");
  assert.deepEqual(others, []);
  const read = async () => (await (await api(assets, "POST", {
    fileIds:["first"], prepared:[{id:image.id, version:image.version}],
  })).json()).files[0];
  assert.deepEqual(await read(), {id:"first", created:1, mimeType:"image/png"});
  const folder = path.join(root, "faecher/subject-start/reihen/series-start/stunden/lesson-start/assets");
  const changed = png("first", 3001, 3000);
  await writeFile(path.join(folder, "first.png"), Buffer.from(changed.dataURL.split(",")[1], "base64"));
  assert.deepEqual(await read(), changed);
  const staged = path.join(root, "_unassigned/stunden/lesson-start");
  await mkdir(staged, {recursive:true});
  assert.deepEqual(await prepare(), []);
  assert.deepEqual(await readdir(staged), []);
});

test("preparation accepts a bounded JPEG and ignores excessive bytes, file count and unsupported images", async t => {
  const {root, api} = await openCanvasArchive(t);
  const target = "/lessons/lesson-start";
  const jpeg = Buffer.alloc(51200);
  Buffer.from("ffd8ffe000040000ffc000110802800320", "hex").copy(jpeg);
  const file = id => ({id, mimeType:"image/jpeg", dataURL:"data:image/jpeg;base64," + jpeg.toString("base64")});
  const files = [file("large"), file("normal"), file("ignored"),
    {id:"vector",mimeType:"image/svg+xml",dataURL:"data:image/svg+xml;base64,PHN2Zy8+"}];
  assert.ok((await api(target + "/assets", "PUT", {files})).ok);
  const folder = path.join(root, "faecher/subject-start/reihen/series-start/stunden/lesson-start/assets");
  const {assets} = JSON.parse(await readFile(path.join(folder, "manifest.json"), "utf8"));
  const large = await open(path.join(folder, assets[0].fileName), "r+");
  try { await large.truncate(13 * 1024 * 1024); } finally { await large.close(); }
  const ids = ["large", "normal", "vector", ...Array.from({length:9}, (_,i) => "missing-" + i), "ignored"];
  const elements = ids.map(fileId => ({type:"image", fileId}));
  assert.ok((await api(target + "/board", "PUT", {elements}, {"If-None-Match":"*"})).ok);
  const response = await api(target + "/assets", "POST", {prepareImages:true});
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual((await response.json()).files.map(item => item.id), ["normal"]);
});

test("catalog receipts identify one save and a stale restore leaves a later deletion intact", async t => {
  const {api} = await openCanvasArchive(t);
  const {catalogEdits} = await import("./catalog-hierarchy.mjs");
  const initial = (await (await api("")).json()).catalog;
  const item = {kind:"lesson",id:"lesson-start",deletedAt:"2026-01-01"};
  initial.lessons.push({...initial.lessons[0],id:"other",materialBasis:undefined});
  const first = {...initial,trash:[item]};
  const second = {...initial,trash:[{...item,deletedAt:"2026-02-01"}]};
  const writeId = crypto.randomUUID();
  assert.equal((await api("","PUT",{catalog:first})).status,200);
  const restore = catalogEdits(first,initial);
  assert.equal((await api("","PUT",{catalog:initial,edits:restore,writeId})).status,200);
  for (const id of [writeId,crypto.randomUUID()]) {
    const probe=await api("","GET",undefined,{"X-Tafelraum-Write":id});
    assert.equal((await probe.json()).confirmed,id===writeId);
  }
  assert.equal((await api("","PUT",{catalog:second})).status,200);
  const replay=await api("","PUT",{catalog:initial,edits:restore});
  assert.deepEqual((await replay.json()).catalog.trash,second.trash);
});

test("failed publication keeps staged copies editable and unavailable as material sources", async t => {
  const { root, api } = await openCanvasArchive(t);
  const { catalog } = await (await api("")).json();
  const copy = { ...catalog.lessons[0], id: "copy", materialBasis: undefined };
  const board = "/lessons/copy/board";
  const materials = "/lessons/lesson-start/materials";
  assert.equal((await api(materials + "/file?name=test.pdf", "PUT", "pdf")).status, 201);
  assert.equal((await api(materials + "/copy", "POST", copy)).status, 200);
  assert.equal((await api("/lessons/copy/materials/copy", "POST", { ...copy, id: "second" })).status, 404);
  assert.equal((await api(board, "PUT", { value: "original" }, { "If-None-Match": "*" })).status, 200);
  catalog.lessons.push(copy);
  const history = path.join(root, "_history", "archive");
  await mkdir(path.dirname(history), { recursive: true });
  await writeFile(history, "block history");
  assert.equal((await api("", "PUT", { catalog })).status, 500);
  const staged = await api(board);
  assert.equal((await staged.json()).value, "original");
  assert.equal((await api(board, "PUT", { value: "edited" }, { "If-Match": staged.headers.get("etag") })).status, 200);
  await unlink(history);
  assert.equal((await api("", "PUT", { catalog })).status, 200);
  assert.equal((await (await api(board)).json()).value, "edited");
  assert.deepEqual((await (await api("/lessons/copy/materials")).json()).materials.map(item => item.path), ["test.pdf"]);
});
