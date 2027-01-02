// Exercise the regular file chooser, review and archive switch with synthetic material.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { cp, mkdir, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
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
  let holdNextExport;
  server = await createServer({
    root: app, configFile: false, cacheDir: path.join(temporary, "vite"),
    define: { __TAFELRAUM_VERSION__: JSON.stringify("lesson-package-test") },
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    plugins: [react(), { name: "test-archive", configureServer(vite) {
      vite.middlewares.use((request,response,next)=>{
        if(holdNextExport && request.url.startsWith("/api/archive/packages/export?")){
          const notify=holdNextExport;
          holdNextExport=undefined;
          notify(response);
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
  const material = path.join(archive,"faecher/subject-start/reihen/series-start/stunden/lesson-start/material/interaktiv");
  await mkdir(material,{recursive:true});
  await cp(new URL("backup-lab/fixtures/volcanoes/volcanoes-field-sheet/",import.meta.url),
    path.join(material,"volcanoes-field-sheet"),{recursive:true});
  const activity=path.join(material,"volcanoes-field-sheet","index.html");
  await writeFile(activity,(await readFile(activity,"utf8")).replace("</body>",`<script>
    window.tafelraumLive={getState(){return {};},applyState(){}};
    document.body.dataset.started="yes";
  </script></body>`));
  const root = path.resolve(material,"../..");
  const sample = new URL("backup-lab/fixtures/volcanoes/",import.meta.url);
  await mkdir(path.join(root,"board"),{recursive:true});
  await cp(new URL("links.json",sample),path.join(root,"material/links.json"));
  const board = JSON.parse(await readFile(new URL("board.json",sample)));
  for (const {customData:data} of board.elements) {
    if (data?.archiveMaterialPath) data.archiveMaterialPath=data.archiveMaterialPath.replace("/volcanoes/material/","/lesson-start/material/");
    if (data?.sourceLessonId) data.sourceLessonId="lesson-start";
  }
  const {lesson:other} = await createArchiveLesson(archive,{title:"Quizquelle",classSelector:"class-start",
    subjectSelector:"subject-start",seriesSelector:"series-start"});
  await cp(material,path.join(path.dirname(root),other.id,"material/interaktiv"),{recursive:true});
  const first = board.elements.find(e=>e.customData?.materialKind==="interactive-html");
  const second = structuredClone(first);
  second.id="second-quiz";
  delete second.index;
  second.x+=second.width+50;
  second.customData.sourceLessonId=other.id;
  second.customData.archiveMaterialPath=first.customData.archiveMaterialPath.replace("/lesson-start/","/"+other.id+"/");
  delete second.customData.sourceTitle;
  board.elements.push(second);
  await cp(new URL("fixtures/agent-media/two-pages.pdf",import.meta.url),path.join(root,"material/Original.pdf"));
  await cp(new URL("fixtures/agent-media/blue.mp4",import.meta.url),path.join(root,"material/Video.mp4"));
  await writeFile(path.join(root,"material/.material-names.json"),JSON.stringify({schemaVersion:1,names:{"Original.pdf":"Übung"}}));
  await writeFile(path.join(root,"board/scene.json"),JSON.stringify(board));
  const profileFile=path.join(archive,"archive.json");
  const document=JSON.parse(await readFile(profileFile));
  const catalog=document.catalog;
  catalog.series.push({...catalog.series[0],id:"second-series",label:"Weitere Reihe"});
  catalog.series.push({...catalog.series[0],id:"third-series",label:"Weitere Reihe"});
  for(let n=0;n<24;n++) catalog.lessons.push({...catalog.lessons[0],id:"extra-"+n,title:"Übung "+n,seriesId:"second-series"});
  await writeFile(profileFile,JSON.stringify(document));
  browser = await ({ chromium, webkit })[engine].launch(engine==="chromium" ? {channel:"chromium"} : {});
  const page = await browser.newPage({viewport:{width:1280,height:800}});
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror",error=>errors.push(error.message));
  page.on("console",message=>{
    if(message.type()==="error" && message.text().includes("Canvasstand konnte")) errors.push(message.text());
  });
  // A browser reload tears down in-flight requests. Check persistence before
  // reloading so the reopen assertion covers the acknowledged archive state.
  const reopen=async()=>{
    await page.evaluate(async()=>{await (await import("/src/archive-file-persistence.ts")).flushArchiveWrites();});
    await page.reload();
  };
  page.on("response",response=>{
    if(response.request().method()==="PUT" && !response.ok()) errors.push("PUT "+response.url()+" "+response.status());
  });
  page.on("requestfailed",req=>{if(req.method()==="PUT") errors.push(req.url()+" "+req.failure()?.errorText);});
  await page.route(url=>url.pathname==="/pdfjs-worker/pdf.worker.min.mjs",route=>route.fulfill({
    path:require.resolve("pdfjs-dist/build/pdf.worker.min.mjs"),contentType:"text/javascript"}));
  // Exercise the external embed without contacting a live video service.
  await page.route(url=>url.hostname==="www.youtube-nocookie.com",
    route=>route.fulfill({contentType:"text/html",body:"<!doctype html><title>Offline fixture</title>"}));
  await page.goto(origin);
  await page.locator(".excalidraw").first().waitFor();
  const open = page.getByRole("button",{name:"Unterricht öffnen",exact:true});
  if (await open.isVisible()) await open.click();
  const menu = name=>page.getByRole("menuitem",{name});
  const modal = page.locator("dialog.lesson-package[open]");
  const tree = page.locator(".archive-tree");
  const shortcut = page.locator(".archive-import");
  const bin = page.locator("button.archive-trash");
  await shortcut.waitFor();
  const top = async locator=>Math.round((await locator.boundingBox()).y);
  const positions = [await top(shortcut),await top(bin)];
  assert.ok(positions[1]>positions[0] && positions[1]>700);
  assert.ok(await tree.evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop>0;}));
  await bin.click();
  await page.getByText("Der Papierkorb ist leer.").waitFor();
  assert.deepEqual([await top(shortcut),await top(bin)],positions);
  await bin.click();
  await tree.evaluate(el=>{el.scrollTop=0;});
  await page.locator(".archive-branch-label").first().waitFor();
  await page.locator(".archive-series .archive-branch-label").first().click({button:"right"});
  await menu("Stunde importieren").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".lesson-link").filter({hasText:"Erster Unterricht"}).first().click({button:"right"});
  const share = modal.getByRole("button",{name:"Teilen …",exact:true});
  // Simulate only the native boundary. No installed app receives a document.
  const macShare = async () => page.evaluate(()=>{
    window.isTauri = true;
    Object.defineProperty(navigator,"userAgent",{value:"Macintosh",configurable:true});
    window.shareCalls = [];
    window.__TAURI_INTERNALS__ = {metadata:{currentWindow:{label:"main"},currentWebview:{label:"main"}},invoke:async (cmd,args)=>{
      if(cmd!=="share_lesson_package") throw new Error(cmd);
      window.shareCalls.push(args);
      if(window.shareCalls.length===2) throw "Unavailable";
      return window.shareCalls.length===3;
    }};
  });
  const restoreBrowser = async () => page.evaluate(()=>{
    delete window.isTauri;
    delete navigator.userAgent;
    delete window.__TAURI_INTERNALS__;
  });
  await macShare();
  await menu("Stunde exportieren").click();
  await share.waitFor();
  if(process.env.SHARE_PROOF) await modal.screenshot({path:process.env.SHARE_PROOF});
  await share.click();
  await modal.getByRole("button",{name:"Datei speichern"}).waitFor();
  await share.click();
  await modal.getByRole("alert").filter({hasText:"Teilen ist gerade nicht möglich"}).waitFor();
  assert.ok(await modal.getByRole("button",{name:"Datei speichern"}).isEnabled());
  await share.click();
  await modal.waitFor({state:"hidden"});
  const calls = await page.evaluate(()=>window.shareCalls);
  assert.equal(calls.length,3);
  assert.equal(calls[0].name,"Erster Unterricht.tafelraum");
  assert.ok(calls.every(c=>c.ticket===calls[0].ticket && c.anchor.every(v=>v>0 && v<1)));
  await restoreBrowser();
  await page.locator(".lesson-link").filter({hasText:"Erster Unterricht"}).first().click({button:"right"});
  await menu("Stunde exportieren").click();
  await modal.getByRole("button",{name:"Datei speichern"}).waitFor();
  assert.equal(await share.count(),0);
  const category = name=>page.locator(".package-category").filter({hasText:name});
  const lightbox = page.locator("dialog.package-lightbox[open]");
  const closePreview = async()=>{await lightbox.getByRole("button",{name:"Schließen"}).click();};
  await category("Tafelbild").click();
  await page.locator(".package-pictures.board button").click();
  await lightbox.locator("img").waitFor();
  await page.keyboard.press("Escape");
  await lightbox.waitFor({state:"hidden"});
  assert.ok(await modal.isVisible());
  await category("Präsentationsclips").click();
  await page.locator(".package-pictures.clips img").nth(3).waitFor();
  await page.locator(".package-pictures.clips button").nth(1).click();
  await lightbox.frameLocator("iframe").locator("textarea").first().waitFor({state:"attached"});
  assert.ok((await lightbox.locator("img").boundingBox()).height>200);
  await closePreview();
  await category("Externer Link").click();
  assert.match(await page.locator(".package-link").getAttribute("href"),/youtube.com/);
  assert.equal(await page.locator(".package-link").getAttribute("target"),"_blank");
  const href=await page.locator(".package-link").getAttribute("href");
  await page.context().route(href,route=>route.fulfill({contentType:"text/html",body:"<title>Test link</title>"}));
  const popup=page.waitForEvent("popup");
  await page.locator(".package-link").click();
  const linkPage=await popup;
  await linkPage.waitForLoadState();
  assert.equal(await linkPage.title(),"Test link");
  await linkPage.close();
  await category("PDF").click();
  await page.getByText("Original.pdf",{exact:true}).waitFor();
  await page.locator(".package-thumb img").waitFor();
  await page.locator(".package-material").click();
  assert.ok(await lightbox.locator("img").evaluate(img=>img.naturalWidth>0));
  await closePreview();
  await category("Video").click();
  await page.locator(".package-material").click();
  await lightbox.locator("video").waitFor();
  await closePreview();
  await category("Interaktive Materialien").click();
  const firstPreview = page.locator(".package-material").first();
  const previewField = () => lightbox.frameLocator("iframe").locator("textarea").first();
  await firstPreview.click();
  await previewField().fill("Preview");
  await closePreview();
  await category("Interaktive Materialien").click();
  if(process.env.PACKAGE_SCREENSHOT) await modal.screenshot({path:process.env.PACKAGE_SCREENSHOT});
  assert.equal(await modal.getByRole("checkbox").count(),0);
  assert.equal(await modal.getByText("Als Vorschlag mitgeben").count(),0);
  const download = page.waitForEvent("download");
  await modal.getByRole("button",{name:"Datei speichern"}).click();
  const file = path.join(temporary,"Beispiel.tafelraum");
  await (await download).saveAs(file);
  const confirm = modal.getByRole("button",{name:"Als Kopie importieren"});
  async function importFile(){
    const choose = page.waitForEvent("filechooser");
    await shortcut.click();
    await (await choose).setFiles(file);
    await confirm.waitFor();
  }
  await page.locator(".archive-series .archive-branch-label").nth(1).click({button:"right"});
  const fromMenu=page.waitForEvent("filechooser");
  await menu("Stunde importieren").click();
  await (await fromMenu).setFiles(file);
  await confirm.waitFor();
  assert.equal(await modal.locator("#destination-series").inputValue(),"second-series");
  await modal.getByRole("button",{name:"Abbrechen"}).click();
  await importFile();
  const target = modal.locator("#destination-series");
  assert.equal(await target.inputValue(),"series-start");
  const title=modal.getByLabel("Stundentitel");
  assert.equal(await title.inputValue(),"Erster Unterricht (2)");
  assert.equal(await target.locator('option[value="second-series"]').textContent(),"Weitere Reihe (1) Übung 0");
  assert.equal(await target.locator('option[value="third-series"]').textContent(),"Weitere Reihe (2)");
  await target.selectOption("second-series");
  assert.equal(await title.inputValue(),"Erster Unterricht");
  await target.selectOption("series-start");
  assert.equal(await modal.getByRole("checkbox").count(),0);
  assert.ok(await confirm.isEnabled());
  await category("Interaktive Materialien").click();
  await firstPreview.waitFor();
  assert.ok(await firstPreview.isEnabled());
  await page.frameLocator(".package-thumb iframe").first().locator("textarea").first().waitFor({state:"attached"});
  assert.equal(await page.locator(".package-thumb iframe").first().getAttribute("sandbox"),"");
  assert.equal(await page.frameLocator(".package-thumb iframe").first().locator("body").getAttribute("data-started"),null);
  await firstPreview.click();
  assert.equal(await previewField().inputValue(),"");
  await lightbox.frameLocator("iframe").locator('body[data-started="yes"]').waitFor({state:"attached"});
  await previewField().fill("Temporary");
  await closePreview();
  await confirm.click();
  await modal.waitFor({state:"hidden"});
  await page.locator(".lesson-link").filter({hasText:"Erster Unterricht (2)"}).waitFor();
  // Export the now inactive source while its last save is still unconfirmed.
  // Hold the real PUT response so timing never depends on the debounce interval.
  const sourceBoard = "/api/archive/lessons/lesson-start/board";
  let release, started;
  const gate = new Promise(resolve=>{ release=resolve; });
  const writing = new Promise(resolve=>{ started=resolve; });
  const hold = async route=>{
    if(route.request().method()!=="PUT") return route.continue();
    started();
    await gate;
    await route.continue();
  };
  await page.evaluate(async()=>{
    const archive=await import("/src/archive-file-persistence.ts");
    await archive.flushFileCanvasSnapshot("lesson-start");
  });
  await page.route("**"+sourceBoard,hold);
  await page.evaluate(async url=>{
    const persistence=await import("/src/canvas/canvas-persistence.ts");
    const snapshot=await (await fetch(url)).json();
    await persistence.saveCanvasSnapshot("lesson-start",snapshot);
  },sourceBoard);
  const exportSource=async()=>{
    await page.locator(".lesson-link").first().click({button:"right"});
    await menu("Stunde exportieren").click();
  };
  try {
    await exportSource();
    await Promise.race([writing,modal.getByRole("alert").waitFor()]);
    assert.equal(await modal.getByRole("alert").count(),0,"queued save must finish before export");
    assert.equal(await modal.getByRole("button",{name:"Datei speichern"}).count(),0);
  } finally { release(); }
  await modal.getByRole("button",{name:"Datei speichern"}).waitFor();
  await modal.getByRole("button",{name:"Abbrechen"}).click();
  await page.unroute("**"+sourceBoard,hold);
  // Escape must abort a still pending HTTP preparation, even before a ticket exists.
  for(let n=0;n<3;n++) {
    const arrived = new Promise(resolve=>{holdNextExport=resolve;});
    await exportSource();
    const timeout=AbortSignal.timeout(10000);
    const deadline=new Promise((_,reject)=>timeout.addEventListener("abort",
      ()=>reject(Error("The pending export did not start or was not cancelled")),{once:true}));
    const pending = await Promise.race([arrived,deadline]);
    const closed = new Promise(resolve=>pending.once("close",resolve));
    if(n===1) await modal.getByRole("button",{name:"Abbrechen"}).click();
    else await page.keyboard.press("Escape");
    await modal.waitFor({state:"hidden"});
    await Promise.race([closed,deadline]);
  }
  await exportSource();
  await modal.getByRole("button",{name:"Datei speichern"}).waitFor();
  await modal.getByRole("button",{name:"Abbrechen"}).click();
  // A local recovery record with no corresponding queued PUT must still block export.
  await page.evaluate(async url=>{
    const persistence=await import("/src/canvas/canvas-persistence.ts");
    const snapshot=await (await fetch(url)).json();
    await persistence.cacheCanvasRecoveryDraft("lesson-start",{...snapshot,clips:[]});
  },sourceBoard);
  await exportSource();
  await modal.getByRole("alert").filter({hasText:"vor dem Export öffnen und speichern"}).waitFor();
  assert.equal(await modal.getByRole("button",{name:"Datei speichern"}).count(),0);
  await modal.getByRole("button",{name:"Abbrechen"}).click();
  const profile = await (await fetch(origin+"api/archive")).json();
  assert.equal(profile.catalog.lessons.length,27);
  const id = profile.catalog.lessons.at(-1).id;
  const materials = await (await fetch(origin+"api/archive/lessons/"+id+"/materials")).json();
  assert.ok(materials.materials.some(m=>m.id==="activity-1"));
  const worksheet = () => page.frameLocator('iframe[src*="/'+id+'/materials/interactive/activity-1/"]').first().locator("textarea").first();
  await worksheet().waitFor({state:"attached"});
  assert.equal(await worksheet().inputValue(),"");
  const duplicate = () => page.frameLocator('iframe[src*="/'+id+'/materials/interactive/activity-2/"]').first().locator("textarea").first();
  await duplicate().waitFor({state:"attached"});
  for(const [index,field] of [worksheet(),duplicate()].entries()) {
    await field.fill("Probe "+index,{force:true});
    assert.equal(await field.inputValue(),"Probe "+index);
  }
  const ready = field => field.evaluate(node => new Promise(resolve => {
    const doc = node.ownerDocument;
    if (doc.readyState === "complete") resolve(true);
    else doc.defaultView.addEventListener("load", () => resolve(true), { once: true });
  }));
  await Promise.all([ready(worksheet()), ready(duplicate())]);
  await reopen();
  await duplicate().waitFor({state:"attached"});
  await worksheet().waitFor({state:"attached"});
  for (const number of [1,2,3,4]) {
    const name=number===2 ? "Materialclip 2 zeigen" : "Clip "+number+" zeigen";
    await page.getByRole("button",{name,exact:true}).press("Enter");
    await page.getByRole("button",{name,exact:true,pressed:true}).waitFor();
  }
  if(await open.isVisible()) await open.click();
  await importFile();
  await title.fill("Erster Unterricht");
  await modal.getByRole("button",{name:/verwenden/}).click();
  assert.equal(await title.inputValue(),"Erster Unterricht (3)");
  await title.fill("Leben am Vulkan");
  await modal.locator("#destination-lessonClass").selectOption("+new");
  assert.ok(await modal.getByPlaceholder("Klasse / Kurs").evaluate(node=>node===document.activeElement));
  await modal.getByPlaceholder("Klasse / Kurs").fill("8c");
  assert.equal(await modal.getByPlaceholder("Fach").inputValue(),"Mein Fach");
  await modal.getByPlaceholder("Fach").fill("Geographie");
  await modal.getByPlaceholder("Reihe").fill("Vulkanismus");
  await page.route("**/api/archive/packages/commit?*",route=>route.fulfill({status:410,json:{}}),{times:1});
  await confirm.click();
  await modal.getByRole("button",{name:"Erneut prüfen"}).click();
  await confirm.waitFor();
  assert.equal(await modal.getByPlaceholder("Klasse / Kurs").inputValue(),"8c");
  assert.equal(await modal.getByPlaceholder("Fach").inputValue(),"Geographie");
  assert.equal(await modal.getByPlaceholder("Reihe").inputValue(),"Vulkanismus");
  assert.equal(await title.inputValue(),"Leben am Vulkan");
  await confirm.click();
  await modal.waitFor({state:"hidden"});
  await page.locator('.lesson-link[aria-current="page"]').filter({hasText:"Leben am Vulkan"}).waitFor();
  const result=await (await fetch(origin+"api/archive")).json();
  const added=result.catalog.lessons.at(-1);
  assert.equal(result.classes.find(c=>c.id===added.classId).label,"8c");
  assert.equal(result.catalog.subjects.find(c=>c.id===added.subjectId).label,"Geographie");
  assert.equal(result.catalog.series.find(c=>c.id===added.seriesId).label,"Vulkanismus");
  // The navigation selection changes before the new board and its frames have loaded.
  const fieldInNewClass=page.frameLocator('iframe[src*="/'+added.id+'/materials/interactive/activity-1/"]').first().locator("textarea").first();
  await fieldInNewClass.waitFor({state:"attached"});
  await ready(fieldInNewClass);
  await reopen();
  if(await open.isVisible()) await open.click();
  await page.locator('.lesson-link[aria-current="page"]').filter({hasText:"Leben am Vulkan"}).waitFor();
  await fieldInNewClass.waitFor({state:"attached"});
  // Reopen the original file from a different class, even though its source class still exists.
  const {hints}=await unpackPackage(file,path.join(temporary,"metadata"),()=>false);
  await importFile();
  assert.deepEqual(hints,{});
  assert.equal(await modal.getByText("Wird neu angelegt").count(),0);
  assert.equal(await modal.locator("#destination-lessonClass").inputValue(),added.classId);
  assert.equal(await modal.locator("#destination-subject").inputValue(),added.subjectId);
  assert.equal(await target.inputValue(),added.seriesId);
  await modal.locator("#destination-lessonClass").selectOption(document.classes[0].id);
  await modal.locator("#destination-subject").selectOption(catalog.subjects[0].id);
  await target.selectOption("series-start");
  assert.equal(await modal.locator("#destination-subject").inputValue(),catalog.subjects[0].id);
  assert.equal(await target.inputValue(),"series-start");
  await modal.getByRole("button",{name:"Abbrechen"}).click();
  // External drops use the same review. Never treat a lesson as a board attachment.
  const lessonBytes=(await readFile(file)).toString("base64");
  const png=await page.evaluate(()=>document.createElement("canvas").toDataURL().split(",")[1]);
  async function drag(locator,kind,material=false) {
    return locator.evaluate((node,{kind,bytes,material})=>{
      const dataTransfer=new DataTransfer();
      dataTransfer.items.add(new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],
        material?"Ablageprobe.png":"Stunde.TAFELRAUM",{type:material?"image/png":""}));
      const box=node.getBoundingClientRect();
      node.dispatchEvent(new DragEvent(kind,{bubbles:true,cancelable:true,dataTransfer,
        clientX:box.left+box.width/2,clientY:box.top+box.height/2}));
      return document.documentElement.dataset.fileDrop;
    },{kind,bytes:material?png:lessonBytes,material});
  }
  const canvas=page.locator(".canvas-engine").first();
  const cancelImport=async()=>{
    await modal.getByRole("button",{name:"Abbrechen"}).click();
    await modal.waitFor({state:"hidden"});
    assert.equal(await page.locator("[data-file-hover]").count(),0);
  };
  await page.getByRole("button",{name:"Unterricht schließen",exact:true}).click();
  // Protected drag data may reveal only the presence of a file until release.
  await canvas.evaluate(node=>{
    const over=new Event("dragover",{bubbles:true,cancelable:true});
    Object.defineProperties(over,{dataTransfer:{value:{types:["Files"],items:[{kind:"file",type:""}],files:[]}},clientX:{value:12}});
    node.dispatchEvent(over);
  });
  await page.locator('html[data-file-drop="archive"]').waitFor();
  await page.waitForFunction(()=>{
    const panel=document.querySelector(".archive-panel");
    return getComputedStyle(panel).opacity==="1" && panel.getBoundingClientRect().x===0 && !panel.inert;
  });
  await page.evaluate(()=>window.dispatchEvent(new Event("dragend")));
  await page.locator('html[data-file-drop]').waitFor({state:"detached"});
  assert.equal(await drag(canvas,"dragover"),"archive");
  await shortcut.waitFor();
  const row=page.locator(".archive-series summary").first();
  assert.equal(await drag(row,"dragover"),"archive");
  assert.ok(await row.evaluate(node=>node.hasAttribute("data-file-hover")));
  if(process.env.DROP_PROOF) await page.screenshot({path:process.env.DROP_PROOF+"-archive.png",animations:"disabled"});
  assert.equal(await drag(row,"drop"),undefined);
  await confirm.waitFor();
  assert.equal(await target.inputValue(),added.seriesId);
  assert.match(await modal.locator(".package-size").innerText(),/^[0-9.,]+ (KB|MB)$/);
  await cancelImport();
  assert.ok(await open.isVisible());
  await open.click();
  const picker=page.locator(".class-picker-trigger");
  await drag(picker,"dragover");
  const otherClass=page.locator(".class-picker-option").first();
  await otherClass.waitFor();
  await drag(otherClass,"drop");
  await confirm.waitFor();
  assert.equal(await modal.locator("#destination-lessonClass").inputValue(),document.classes[0].id);
  await cancelImport();
  await drag(page.locator(".archive-subject summary").first(),"drop");
  await confirm.waitFor();
  assert.equal(await modal.locator("#destination-subject").inputValue(),added.subjectId);
  assert.equal(await target.inputValue(),added.seriesId);
  await cancelImport();
  await page.getByRole("button",{name:"Material hinzufügen",exact:true}).click();
  const shelf=page.locator(".lesson-material-panel[data-state=open]");
  await shelf.waitFor();
  assert.equal(await drag(canvas,"dragover",true),"canvas");
  assert.equal(await drag(shelf,"dragover",true),"shelf");
  assert.equal(await drag(shelf,"dragover"),"archive");
  await drag(shelf,"drop");
  await confirm.waitFor();
  assert.equal(await modal.locator("#destination-lessonClass").inputValue(),added.classId);
  await cancelImport();
  await drag(shelf,"dragover",true);
  if(process.env.DROP_PROOF) await page.screenshot({path:process.env.DROP_PROOF+"-shelf.png",animations:"disabled"});
  await drag(shelf,"drop",true);
  const stored=shelf.locator(".lesson-material-item").filter({hasText:"Ablageprobe"});
  await stored.waitFor();
  assert.equal(await stored.getAttribute("data-used"),null);
  assert.equal((await (await fetch(origin+"api/archive")).json()).catalog.lessons.length,result.catalog.lessons.length);
  // An immediate release can cross the insertion line without another dragover.
  await picker.click();
  await otherClass.click();
  const reorder=page.locator('[data-import-series="second-series"]');
  await reorder.waitFor();
  // Keep the catalogue write pending while a new import starts.
  const gateOrder=Promise.withResolvers(),orderStarted=Promise.withResolvers();
  const holdOrder=async route=>{
    if(route.request().method()==="PUT"){
      orderStarted.resolve();
      await gateOrder.promise;
    }
    await route.continue();
  };
  await page.route(origin+"api/archive",holdOrder);
  // GET may already see the new order while PUT still projects the folders.
  const savedOrder=page.waitForResponse(response=>response.url()===origin+"api/archive" &&
    response.request().method()==="PUT");
  const marker=await reorder.evaluate(async branch=>{
    const [source,target]=branch.querySelectorAll(".lesson-link");
    const dataTransfer=new DataTransfer();
    const fire=(row,type,clientY)=>row.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer,clientY}));
    const bounds=target.getBoundingClientRect();
    fire(source,"dragstart",0);
    fire(target,"dragenter",bounds.top+2);
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const before=target.dataset.dropPosition;
    fire(target,"drop",bounds.bottom-2);
    fire(source,"dragend",0);
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    return [before,target.hasAttribute("data-drop-position")];
  });
  assert.deepEqual(marker,["before",false]);
  try {
    await orderStarted.promise;
    const pendingFile=page.waitForEvent("filechooser");
    await shortcut.click();
    await (await pendingFile).setFiles(file);
    await modal.getByRole("status").waitFor();
    assert.equal(await modal.getByRole("alert").count(),0);
    assert.equal(await confirm.count(),0);
  } finally { gateOrder.resolve(); }
  assert.ok((await savedOrder).ok());
  await page.unroute(origin+"api/archive",holdOrder);
  await confirm.waitFor();
  await modal.getByRole("button",{name:"Abbrechen"}).click();
  const persisted=await (await fetch(origin+"api/archive")).json();
  assert.deepEqual(persisted.catalog.lessonOrderBySeriesId["second-series"].slice(0,2),["extra-1","extra-0"]);
  assert.match(await reorder.locator(".lesson-link").first().innerText(),/Übung 1/);
  // An old board with sparse text and media metadata must open for teaching.
  const legacyRoot=path.join(path.dirname(root),other.id);
  const elements=[{type:"text",id:"legacy",text:"Test",x:10,y:30,width:200,height:45}];
  await mkdir(path.join(legacyRoot,"board"),{recursive:true});
  await cp(new URL("fixtures/agent-media/blue.mp4",import.meta.url),path.join(legacyRoot,"material/video.mp4"));
  await writeFile(path.join(legacyRoot,"material/audio.mp3"),"synthetic panel fixture");
  for(const [kind,name,y] of [["audio","audio.mp3",100],["video","video.mp4",250]]) {
    const source=path.join(legacyRoot,"material",name);
    elements.push({type:"rectangle",id:kind,x:30,y,width:310,height:120,customData:{
      materialKind:kind,archiveMaterialPath:path.relative(archive,source).split(path.sep).join("/")}});
  }
  await writeFile(path.join(legacyRoot,"board/scene.json"),JSON.stringify({schemaVersion:1,elements}));
  const request=(action,id,method)=>fetch(origin+"api/archive/packages/"+action+"?id="+id,
    {method,headers:{"X-Tafelraum-Package":"1"}});
  const {ticket}=await (await request("export",other.id,"POST")).json();
  const legacy=await request("download",ticket,"GET");
  assert.ok(legacy.ok);
  await writeFile(file,Buffer.from(await legacy.arrayBuffer()));
  await request("cancel",ticket,"DELETE");
  if(await open.isVisible()) await open.click();
  await importFile();
  await title.fill("Medientest");
  await confirm.click();
  await modal.waitFor({state:"hidden"});
  for(const media of ["video","audio"]) await page.locator(media+'[src*="path='+media+'."]').first().waitFor({state:"attached"});
  assert.deepEqual(errors,[]);

  await page.route("**/api/archive/packages/renew?id=synthetic",route=>route.fulfill({json:{}}));
  // Three OS requests followed by a consumed invalid document and a permanent bridge error.
  // Hold the first two at different points. Neither cancellation may affect the next review.
  await page.addInitScript(()=>{
    window.isTauri=true;
    window.reads=0;
    window.releases=[];
    window.alerts=[];
    window.alert=message=>window.alerts.push(message);
    window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener(){}};
    window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:"main"},currentWebview:{label:"main"}},
      transformCallback:()=>1,unregisterCallback(){},invoke:async (cmd,args)=>{
        if(cmd==="plugin:window|inner_size")return {width:innerWidth*devicePixelRatio,height:innerHeight*devicePixelRatio};
        if(cmd==="plugin:window|scale_factor")return devicePixelRatio;
        if(cmd==="plugin:event|listen" && args.event==="lesson-open") throw "unavailable";
        if(cmd==="next_opened_lesson"){
          if(++window.reads<=3) return {nativeId:window.reads,size:200000000};
          if(window.reads===4) throw "invalid-document";
          if(window.reads<=7) throw "invalid";
          return null;
        }
        if(cmd==="inspect_opened_lesson"){
          if(args.id===3 && !window.retried){window.retried=true;throw "service";}
          args.progress.onmessage(args.id===1?116000000:200000000);
          if(args.id===3) return new TextEncoder().encode(JSON.stringify({
            ticket:"synthetic",title:"Dritte Stunde",counts:{},items:[],links:[],empty:true,
          })).buffer;
          return new Promise((_,reject)=>{window.abortInspection=()=>reject("cancelled");});
        }
        if(cmd==="release_opened_lesson"){
          window.releases.push(args.id);
          window.abortInspection?.();
          return;
        }
        return cmd==="plugin:event|listen"?1:null;
      }};
  });
  await reopen();
  await modal.getByRole("progressbar").waitFor();
  assert.equal(await modal.getByRole("progressbar").evaluate(el=>el.position),0.58);
  await modal.getByText("58 %").waitFor();
  const cancelPosition=await top(modal.getByRole("button",{name:"Abbrechen"}));
  if(process.env.NATIVE_PROOF) await modal.screenshot({path:process.env.NATIVE_PROOF});
  await modal.getByRole("button",{name:"Abbrechen"}).click();
  await modal.getByText("Stunde wird geprüft …").waitFor();
  assert.equal(await top(modal.getByRole("button",{name:"Abbrechen"})),cancelPosition);
  await page.keyboard.press("Escape");
  await modal.getByRole("alert").filter({hasText:"Archivdienst nicht erkannt"}).waitFor();
  await modal.getByRole("button",{name:"Erneut prüfen"}).click();
  await confirm.waitFor();
  assert.equal(await title.inputValue(),"Dritte Stunde");
  assert.ok(await confirm.isEnabled());
  await modal.getByRole("button",{name:"Abbrechen"}).click();
  await page.waitForFunction(()=>window.alerts.length>=3);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  assert.deepEqual(await page.evaluate(()=>[window.reads,window.alerts.length,window.releases]),[5,3,[1,2,3]]);
  assert.deepEqual(errors,[]);
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0];
  if(page) console.error((await page.locator("body").innerText()).slice(-800));
  throw error;
} finally {
  await browser?.close();
  await server?.close();
  // Closing a browser connection does not stop work already inside the archive.
  await Promise.all(pendingArchiveRequests);
  await rm(temporary,{recursive:true,force:true});
}
console.log(engine,"lesson exchange OK");
