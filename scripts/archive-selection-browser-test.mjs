// Exercise lesson selection, ZIP export, copy and trash in a disposable archive.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createArchiveLesson, createArchiveMiddleware } from "../prototypes/surface-shell-a-b/archive-server.mjs";
import { unpackPackage } from "../prototypes/surface-shell-a-b/lesson-package-zip.mjs";
import { initializeEmptyArchive } from "../prototypes/surface-shell-a-b/desktop-server.mjs";

const app = fileURLToPath(new URL("../prototypes/surface-shell-a-b/", import.meta.url));
const require = createRequire(path.join(app, "package.json"));
const { createServer } = await import(require.resolve("vite"));
const { default: react } = await import(require.resolve("@vitejs/plugin-react"));
const { chromium, webkit } = require("playwright");
const engine = process.argv[2] ?? "chromium";
assert.ok(["chromium", "webkit"].includes(engine));

const temporary = await mkdtemp(path.join(tmpdir(), "tafelraum-lesson-package-"));
let server, browser;
const pendingArchiveRequests=new Set();
try {
  const archive = path.join(temporary, "archive");
  await initializeEmptyArchive(archive);
  const api = createArchiveMiddleware(archive);
  let pauseDownload, confirmStopped;
  const stopped = new Promise(resolve=>{confirmStopped=resolve;});
  server = await createServer({
    root: app, configFile: false, cacheDir: path.join(temporary, "vite"),
    define: { __TAFELRAUM_VERSION__: JSON.stringify("archive-selection-test") },
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    plugins: [react(), { name: "test-archive", configureServer(vite) {
      vite.middlewares.use((request,response,next)=>{
        if (pauseDownload && request.url.startsWith("/api/archive/packages/download?")) {
          response.once("close",confirmStopped);
          response.writeHead(200,{"Content-Type":"application/octet-stream","Content-Length":536870912});
          response.write(Buffer.alloc(1024*1024));
          pauseDownload();
          pauseDownload=null;
          return;
        }
        const pending=api(request,response,next);
        pendingArchiveRequests.add(pending);
        return pending.finally(()=>pendingArchiveRequests.delete(pending));
      });
    } }],
  });
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  for (const title of ["Quiz", "Übung", "Abschluss"]) {
    await createArchiveLesson(archive, {title, classSelector:"class-start",
      subjectSelector:"subject-start",seriesSelector:"series-start"});
  }
  const third = JSON.parse(await readFile(path.join(archive,"archive.json"))).catalog.lessons[2].id;
  const shelf = path.join(archive,"faecher/subject-start/reihen/series-start/stunden",third,"material");
  await mkdir(shelf,{recursive:true});
  await writeFile(path.join(shelf,"Arbeitsblatt.pdf"),await readFile(new URL("fixtures/agent-media/two-pages.pdf",import.meta.url)));
  browser = await ({ chromium, webkit })[engine].launch(engine==="chromium" ? {channel:"chromium"} : {});
  const page = await browser.newPage({viewport:{width:1280,height:800}});
  page.setDefaultTimeout(8000);
  await page.route(url => !url.href.startsWith(origin), route => route.abort());
  await page.goto(origin);
  await page.locator(".excalidraw").first().waitFor();
  const open = page.getByRole("button",{name:"Unterricht öffnen",exact:true});
  if (await open.isVisible()) await open.click();
  const menu = name=>page.getByRole("menuitem",{name});
  const rows = page.locator(".lesson-link");
  const marked = page.locator(".lesson-link.is-archive-selected");
  const add = { modifiers:["Meta"] };
  const right = {button:"right"};
  await rows.nth(0).click();
  await page.keyboard.press("Escape");
  await rows.nth(2).click(add);
  assert.equal(await marked.count(),1);
  await page.keyboard.press("Escape");
  await rows.nth(0).click(add);
  await rows.nth(1).click(add);
  await page.keyboard.press("Shift+F10");
  await menu("Kopieren").waitFor();
  assert.ok(await menu("Kopieren").evaluate(el=>el===document.activeElement));
  await page.keyboard.press("Meta+a");
  assert.equal(await marked.count(),4);
  assert.equal(await page.getByRole("menu").count(),0);
  await page.keyboard.press("Escape");
  for (let n=0;n<12;n++) await rows.nth(1).click(add);
  assert.equal(await marked.count(),0);
  await rows.nth(0).click(add);
  await rows.nth(1).click(add);
  await rows.nth(3).click(right);
  await menu("Stunde exportieren").waitFor();
  assert.equal(await marked.count(),0);
  await page.keyboard.press("Escape");
  await rows.nth(0).click(add);
  await rows.nth(2).click({modifiers:["Shift"]});
  assert.equal(await marked.count(),3);
  await rows.nth(1).click(add);
  assert.equal(await marked.count(),2);
  assert.equal(await rows.nth(0).getAttribute("aria-current"),"page");
  await rows.nth(2).focus();
  await page.keyboard.press("Shift+F10");
  await menu("Stunden exportieren").waitFor();
  if (process.env.SELECTION_SCREENSHOT) await page.screenshot({path:process.env.SELECTION_SCREENSHOT});
  await page.route("**/api/archive/packages/selection?*",route=>route.fulfill({
    status:400,json:{error:"Die Stunde ist nicht verfügbar.",selectionIndex:1}
  }),{times:1});
  await menu("Stunden exportieren").click();
  await page.locator("dialog.lesson-package [role=alert]").filter({hasText:"Stunde 2 „Übung“"}).waitFor();
  await page.getByRole("button",{name:"Erneut vorbereiten"}).click();
  const save = page.getByRole("button",{name:"Datei speichern"});
  await save.waitFor();
  const child = page.locator(".package-selection > li > button").nth(1);
  assert.match(await child.innerText(),/Nur in der Ablage: 1/);
  await child.click();
  await page.getByText("Nur in der Ablage: Arbeitsblatt.pdf").waitFor();
  if (process.env.SELECTION_SCREENSHOT) await page.screenshot({path:process.env.SELECTION_SCREENSHOT+".preview.png"});
  // Stall after the first bytes. The browser has headers and is reading the blob.
  let unblock;
  const stalled = new Promise(resolve=>{unblock=resolve;});
  pauseDownload=unblock;
  await save.click();
  await stalled;
  await page.getByRole("button",{name:"Abbrechen",exact:true}).click();
  await Promise.race([stopped,new Promise((_,reject)=>setTimeout(()=>reject(new Error("Download not aborted")),5000).unref())]);
  await page.locator("dialog.lesson-package").waitFor({state:"detached"});
  assert.ok(await rows.nth(2).evaluate(row=>row===document.activeElement));
  await rows.nth(2).click(right);
  await menu("Stunden exportieren").click();
  await save.waitFor();
  const download = page.waitForEvent("download");
  await save.click();
  const file = await download;
  assert.equal(file.suggestedFilename(),"Tafelraum.zip");
  const {ZipReader, Uint8ArrayReader, Uint8ArrayWriter} = require("@zip.js/zip.js");
  const reader = new ZipReader(new Uint8ArrayReader(await readFile(await file.path())), {useWebWorkers:false});
  const entries = await reader.getEntries();
  assert.equal(entries.length,3);
  assert.equal(entries[2].filename,"sammlung.json");
  const list=JSON.parse(new TextDecoder().decode(await entries[2].getData(new Uint8ArrayWriter())));
  for (const [index,entry] of entries.slice(0,2).entries()) {
    const child = path.join(temporary,index+".tafelraum");
    await writeFile(child,await entry.getData(new Uint8ArrayWriter()));
    assert.equal(list.lessons[index].sha256,createHash("sha256").update(await readFile(child)).digest("hex"));
    const manifest = await unpackPackage(child,path.join(temporary,"out"+index));
    assert.equal(manifest.title,await rows.nth(index*2).locator(".lesson-link-title").innerText());
  }
  await reader.close();
  await rows.nth(0).click(right);
  await menu("Kopieren").click();
  assert.ok(await rows.nth(0).evaluate(row=>row===document.activeElement));
  const sources = page.locator(".lesson-link.is-copy-source");
  assert.equal(await sources.count(),2);
  assert.deepEqual(await sources.evaluateAll(rows => rows.map(row => getComputedStyle(row,"::before").animationName)),
    ["archive-copy-march","archive-copy-march"]);
  const paste = async () => {
    await page.locator(".archive-series summary").first().click(right);
    await menu("Hier einfügen").click();
  };
  // A late catalogue acknowledgement must finish before the first material request.
  const held = Promise.withResolvers(), release = Promise.withResolvers();
  await page.route("**/api/archive", async route => {
    const response = await route.fetch();
    held.resolve();
    await release.promise;
    await route.fulfill({response});
  }, {times:1});
  await rows.nth(3).click(right);
  await menu("Umbenennen").click();
  const rename = page.getByRole("textbox",{name:"Unterricht umbenennen"});
  await rename.fill("Abschluss neu");
  await rename.press("Enter");
  await held.promise;
  let early = false;
  const observe = request => {
    if (request.url().endsWith("/materials/copy")) early = true;
  };
  page.on("request",observe);
  await page.route("**/lessons/"+third+"/board",route=>route.abort(),{times:1});
  await paste();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  page.off("request",observe);
  release.resolve();
  assert.equal(early,false);
  await page.locator(".archive-copy-error").waitFor();
  assert.equal(await rows.count(),4);
  let abandoned;
  await page.route("**/lessons/"+third+"/materials/copy", async route=>{
    abandoned=route.request().postDataJSON().id;
    const staged=await route.fetch();
    assert.equal(staged.status(),200);
    await route.abort();
  },{times:1});
  await paste();
  await page.locator(".archive-copy-error").filter({hasText:"Einfügen fehlgeschlagen"}).waitFor();
  assert.ok(abandoned);
  await assert.rejects(access(path.join(archive,"_unassigned","stunden",abandoned,".material-copy-ready")),{code:"ENOENT"});
  const catalogUrl=origin+"api/archive";
  const concurrent=(await (await fetch(catalogUrl)).json()).catalog;
  concurrent.lessons[3].title="Parallel";
  assert.equal((await fetch(catalogUrl,{method:"PUT",body:JSON.stringify({catalog:concurrent})})).status,200);
  // If both responses are unavailable, retry the same IDs rather than copying twice.
  await page.route("**/api/archive",route=>route.abort(),{times:2});
  await paste();
  await rows.nth(5).waitFor();
  await page.locator(".archive-copy-error").filter({hasText:"lokal vorgemerkt"}).waitFor();
  const stagedIds=await rows.evaluateAll(nodes=>nodes.map(node=>node.dataset.lessonId));
  // The server received the copy, but both the acknowledgement and receipt were lost.
  // A subsequent failed deletion and copy retry must not be confirmed by those older IDs.
  await page.route("**/api/archive",async route=>{
    if (route.request().method()==="PUT") assert.equal((await route.fetch()).status(),200);
    await route.abort();
  },{times:2});
  await paste();
  await page.locator(".archive-copy-error").filter({hasText:"lokal vorgemerkt"}).waitFor();
  assert.equal((await (await fetch(catalogUrl)).json()).catalog.lessons.length,6);
  await page.route("**/api/archive",route=>route.request().method()==="PUT" ? route.abort() : route.continue());
  await rows.nth(3).click(right);
  page.once("dialog", dialog=>dialog.accept());
  await menu("Löschen").click();
  await rows.nth(5).waitFor({state:"detached"});
  await paste();
  await page.locator(".archive-copy-error").filter({hasText:"lokal vorgemerkt"}).waitFor();
  const dirty=await page.evaluate(()=>JSON.parse(localStorage.getItem("surface-lab-local-archive-dirty-v1")));
  assert.equal(dirty.edits["trash:lesson:"+concurrent.lessons[3].id],"delete");
  assert.equal((await (await fetch(catalogUrl)).json()).catalog.trash.length,0);
  await page.unroute("**/api/archive");
  const lost = new Promise(resolve=>page.route("**/api/archive",async route=>{
    if (route.request().method()!=="PUT") return route.continue();
    const response=await route.fetch();
    await route.abort();
    resolve(response.status());
  }));
  await paste();
  assert.equal(await lost,200);
  await page.unroute("**/api/archive");
  await page.evaluate(async()=>{await (await import("/src/archive-file-persistence.ts")).flushArchiveWrites();});
  await page.waitForFunction(()=>!localStorage.getItem("surface-lab-local-archive-dirty-v1"));
  assert.equal(await page.locator(".archive-copy-error").count(),0);
  assert.equal((await (await fetch(catalogUrl)).json()).catalog.trash.length,1);
  await page.locator("button.archive-trash").click();
  await page.locator(".archive-trash-item button").first().click();
  await page.locator("button.archive-trash").click();
  await rows.nth(5).waitFor();
  await page.waitForFunction(()=>!localStorage.getItem("surface-lab-local-archive-dirty-v1"));
  assert.deepEqual(await rows.evaluateAll(nodes=>nodes.map(node=>node.dataset.lessonId)),stagedIds);
  await rows.nth(5).waitFor();
  await page.keyboard.press("Escape");
  await rows.nth(0).click(add);
  await page.keyboard.press("Meta+a");
  assert.equal(await marked.count(),6);
  await rows.nth(0).click(right);
  assert.ok(await menu("Löschen").isDisabled());
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await rows.nth(0).click(add);
  await rows.nth(1).click(add);
  for (const accept of [false,true]) {
    await rows.nth(1).click(right);
    page.once("dialog", dialog => accept ? dialog.accept() : dialog.dismiss());
    await menu("Löschen").click();
  }
  await page.locator('.lesson-link[aria-current="page"]').filter({hasText:"Übung"}).waitFor();
  await page.evaluate(async()=>{await (await import("/src/archive-file-persistence.ts")).flushArchiveWrites();});
  const catalog=JSON.parse(await readFile(path.join(archive,"archive.json"))).catalog;
  assert.equal(catalog.trash.length,2);
  assert.equal(catalog.lessons.length,6);
  assert.equal(catalog.lessons[3].title,"Parallel");
  await page.reload();
  await rows.nth(3).waitFor();
  assert.equal(await rows.count(),4);
  for (let i=0;i<2;i++) {
    await page.locator(".archive-series summary").first().click(right);
    await menu("Duplizieren").click();
    await page.locator(".archive-series").nth(i+1).waitFor();
  }
  const series=page.locator(".archive-series");
  await series.nth(1).locator(".lesson-link").first().click();
  await series.nth(1).locator('[aria-current="page"]').waitFor();
  await series.nth(1).locator("summary").click();
  await series.nth(2).locator(".lesson-link").first().click(add);
  assert.equal(await marked.count(),1);
  await page.keyboard.press("Escape");
  await series.first().locator(".lesson-link").first().click();
  await series.first().locator('[aria-current="page"]').waitFor();
  await page.keyboard.press("Escape");
  await series.nth(0).locator(".lesson-link").last().click(add);
  await series.nth(2).locator(".lesson-link").first().click({modifiers:["Shift"]});
  assert.equal(await marked.count(),2);
  // A second writer commits after the editor flush but before the copy reads its source.
  await page.keyboard.press("Escape");
  const live=page.locator('.lesson-link[aria-current="page"]');
  const currentId=await live.getAttribute("data-lesson-id");
  const boardUrl=origin+"api/archive/lessons/"+currentId+"/board";
  const sibling=series.first().locator('.lesson-link:not([aria-current])').first();
  await live.click(add);
  await sibling.click(add);
  await live.click(right);
  await menu("Kopieren").click();
  let foreignRevision;
  await page.route(boardUrl,async route=>{
    if (route.request().method()!=="GET") return route.continue();
    const before=await fetch(boardUrl);
    const snapshot=await before.json();
    snapshot.elements.push({id:"parallel",type:"rectangle",x:30,y:20,width:100,height:100});
    const result=await fetch(boardUrl,{method:"PUT",headers:{"If-Match":before.headers.get("etag")},
      body:JSON.stringify(snapshot)});
    assert.equal(result.status,200);
    foreignRevision=(await result.json()).revision;
    await route.continue();
  });
  const published=page.waitForResponse(r=>r.url()===origin+"api/archive" && r.request().method()==="PUT" && r.ok());
  await paste();
  await published;
  await page.unroute(boardUrl);
  assert.ok(foreignRevision);
  const conflict=page.waitForResponse(r=>r.url()===boardUrl && r.request().method()==="PUT");
  // Clean lesson switches no longer write the previous board. Make a real
  // edit so the stale editor has something to save against its original ETag.
  await page.getByRole("button",{name:"Stift",exact:true}).click();
  await page.mouse.move(600,340);
  await page.mouse.down();
  await page.mouse.move(725,435,{steps:5});
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await sibling.click();
  const rejected=await conflict;
  assert.equal(rejected.status(),409);
  assert.notEqual(rejected.request().headers()["if-match"],foreignRevision);
  assert.ok((await (await fetch(boardUrl)).json()).elements.some(e=>e.id==="parallel"));
  console.log(engine,"archive selection OK");
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0];
  if(page) console.error((await page.locator("body").innerText()).slice(0,900));
  throw error;
} finally {
  await browser?.close();
  await server?.close();
  await Promise.all(pendingArchiveRequests);
  await rm(temporary,{recursive:true,force:true});
}
