// Exercise the archive menu and the actual lesson-save boundary on an isolated archive.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {createArchiveMiddleware} from "../prototypes/surface-shell-a-b/archive-server.mjs";
import {initializeEmptyArchive} from "../prototypes/surface-shell-a-b/desktop-server.mjs";
import {localExcalidrawFonts} from "../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts";

const app = fileURLToPath(new URL("../prototypes/surface-shell-a-b/", import.meta.url));
const require = createRequire(path.join(app, "package.json"));
const {createServer} = await import(require.resolve("vite"));
const {default: react} = await import(require.resolve("@vitejs/plugin-react"));
const {chromium, webkit} = require("playwright");
const engine = process.argv[2] ?? "chromium";
assert.ok(["chromium", "webkit"].includes(engine));
const directory = await mkdtemp(path.join(tmpdir(), "tafelraum-trash-"));
let server, browser, releaseSave;
try {
  const archive = path.join(directory, "archive");
  await initializeEmptyArchive(archive);
  server = await createServer({
    root: app, configFile: false, cacheDir: path.join(directory, "vite"),
    define: {__TAFELRAUM_VERSION__: JSON.stringify("archive-trash-test")},
    server: {host: "127.0.0.1", port: 0, watch: null, hmr: false},
    plugins: [react(), localExcalidrawFonts(), {name: "test-archive", configureServer(vite) {
      vite.middlewares.use(createArchiveMiddleware(archive));
    }}],
  });
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const catalogUrl = origin + "api/archive";
  const boardUrl = id => catalogUrl + "/lessons/" + id + "/board";
  const catalog = async () => (await (await fetch(catalogUrl)).json()).catalog;
  const strokes = async id => (await (await fetch(boardUrl(id))).json()).elements
    .filter(element => !element.isDeleted && element.type === "freedraw")
    .map(({id, x, y, points}) => ({id, x, y, points}));
  browser = await ({chromium, webkit})[engine].launch();
  const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
  await page.route(url => !url.href.startsWith(origin), route => route.abort());
  const a = "Erster Unterricht", b = "Ersatzstunde";
  const button = name => page.getByRole("button", {name, exact: true});
  const row = name => page.locator(".lesson-link").filter({has: page.getByText(name, {exact: true})});
  const remove = page.getByRole("menuitem", {name: "Löschen", exact: true});
  async function current(name) {
    await page.locator('.lesson-link[aria-current="page"]').filter({hasText: name}).waitFor();
    assert.equal(await page.locator(".topbar-lesson-title").innerText(), name);
  }
  async function trash(name, accept = true, target = row(name)) {
    await target.click({button: "right"});
    const handled = page.waitForEvent("dialog").then(async dialog => {
      assert.ok(dialog.message().includes(name));
      if (accept) await dialog.accept(); else await dialog.dismiss();
    });
    await Promise.all([remove.click(), handled]);
  }
  function confirmedCatalog(matches) {
    return page.waitForResponse(r => r.url() === catalogUrl && r.request().method() === "PUT" &&
      r.ok() && matches(r.request().postDataJSON().catalog));
  }
  async function restore(name) {
    const action = button(name + " wiederherstellen");
    if (!await action.isVisible()) await page.locator(".archive-trash summary").click();
    await Promise.all([confirmedCatalog(c => !c.trash.some(i => i.label === name)), action.click()]);
  }
  async function penStroke(y) {
    await button("Stift").click();
    await page.mouse.move(700, y);
    await page.mouse.down();
    await page.mouse.move(800, y + 40, {steps: 10});
    await page.mouse.up();
  }
  async function draw(id, y, expectedCount = 1) {
    const saved = page.waitForResponse(r => r.url() === boardUrl(id) && r.request().method() === "PUT" &&
      r.ok() && r.request().postDataJSON().elements.filter(e => e.type === "freedraw" && !e.isDeleted).length === expectedCount);
    await penStroke(y);
    await saved;
    const result = await strokes(id);
    assert.equal(result.length, expectedCount);
    return result;
  }

  await page.goto(origin);
  await current(a);
  // A protected last lesson must still be operable without reaching for the mouse.
  await row(a).press("Shift+F10");
  const menu = page.getByRole("menu", {name: "Aktionen für " + a});
  await menu.waitFor();
  const focused = () => menu.locator("button:focus").allTextContents();
  assert.deepEqual(await focused(), ["Kopieren"]);
  await page.keyboard.press("ArrowUp");
  assert.deepEqual(await focused(), ["Umbenennen"], "Skip disabled delete when wrapping");
  await page.keyboard.press("ArrowDown");
  assert.deepEqual(await focused(), ["Kopieren"]);
  await page.keyboard.press("End");
  assert.deepEqual(await focused(), ["Umbenennen"]);
  await page.keyboard.press("Home");
  assert.deepEqual(await focused(), ["Kopieren"]);
  await page.keyboard.press("Escape");
  await menu.waitFor({state:"hidden"});
  assert.ok(await row(a).evaluate(element => document.activeElement === element));

  // Simulate a long archive by restricting the real tree's scroll area.
  const tree = page.locator(".archive-tree");
  await tree.evaluate(el => { el.style.maxHeight = "120px"; });
  await row(a).click({button: "right"});
  await menu.waitFor();
  await page.locator(".topbar").dispatchEvent("scroll");
  assert.ok(await menu.isVisible(), "Unrelated scrolling must not dismiss the menu");
  await tree.dispatchEvent("scroll");
  assert.ok(await menu.isVisible(), "A queued scroll with no further row movement must preserve the menu");
  const distance = await tree.evaluate(el => {
    const start = el.scrollTop;
    el.scrollTop = start === 0 ? 20 : 0;
    return Math.abs(el.scrollTop - start);
  });
  assert.ok(distance > 0, "The archive row must actually move");
  await menu.waitFor({state: "detached", timeout: 3000});
  await tree.evaluate(el => { el.style.removeProperty("max-height"); el.scrollTop = 0; });
  await row(a).press("Shift+F10");
  await menu.waitFor();
  await page.setViewportSize({width: 1024, height: 600});
  await menu.waitFor({state: "detached", timeout: 3000});
  assert.ok(await row(a).evaluate(el => el === document.activeElement));
  await page.setViewportSize({width: 1440, height: 1000});
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

  await row(a).press("Shift+F10");
  await menu.locator("button:focus").press("Enter");
  await menu.waitFor({state:"hidden"});
  const copied = page.locator(".lesson-link.is-copy-source");
  await copied.waitFor();
  assert.ok(await row(a).evaluate(element => document.activeElement === element));
  const settings = button("Einstellungen");
  await settings.click();
  const popover = page.getByRole("group", {name:"Einstellungen"});
  await popover.waitFor();
  await page.keyboard.press("Escape");
  await popover.waitFor({state:"hidden"});
  assert.equal(await copied.count(), 1, "Dismissing settings must preserve the archive copy");
  await settings.press("Enter");
  await button("Tastenkürzel").press("Enter");
  const help = page.getByRole("dialog", {name:"Tastenkürzel"});
  await help.waitFor();
  await page.keyboard.press("Escape");
  await help.waitFor({state:"hidden"});
  assert.ok(await popover.isVisible());
  assert.equal(await copied.count(), 1, "The shortcut dialog owns the first Escape");
  await page.keyboard.press("Escape");
  await popover.waitFor({state:"hidden"});
  assert.ok(await settings.evaluate(element => document.activeElement === element));
  assert.equal(await copied.count(), 1, "Returning focus to settings must preserve the archive copy");
  await settings.press("Enter");
  await page.locator(".settings-version").press("Enter");
  const version = page.getByRole("dialog", {name:'Über Tafelraum'});
  await version.waitFor();
  await settings.focus();
  await page.keyboard.press("Escape");
  await version.waitFor({state:"hidden"});
  assert.equal(await copied.count(), 1, "The version dialog handles Escape even with focus outside it");
  const classTrigger = page.locator(".class-picker-trigger");
  await classTrigger.press("ArrowDown");
  await page.locator(".class-picker-actions").getByRole("button", {name:"Umbenennen"}).press("Enter");
  const editor = page.locator(".class-picker-editor");
  assert.deepEqual(await editor.locator("button").allTextContents(), ["", ""]);
  await editor.getByRole("button", {name:"Speichern"}).locator("svg.lucide-check").waitFor();
  await editor.getByRole("button", {name:"Abbrechen"}).locator("svg.lucide-x").waitFor();
  await page.locator("#class-picker-name").press("Escape");
  await page.locator('.class-picker-option[aria-current="true"]:focus').waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".class-picker-popover").waitFor({state:"hidden"});
  assert.ok(await classTrigger.evaluate(element => document.activeElement === element));
  assert.equal(await copied.count(), 1, "Dismissing the class editor and picker must preserve the archive copy");
  await page.keyboard.press("Escape");
  await copied.waitFor({state:"hidden"});
  const aId = "lesson-start";
  const originalA = await draw(aId, 400);
  await row(a).click({button: "right"});
  assert.equal(await remove.isDisabled(), true, "last active lesson must be protected");
  assert.equal(await remove.getAttribute("title"), "Lege zuerst einen weiteren Unterricht an.");
  await page.keyboard.press("Escape");
  await page.reload();
  await current(a);
  assert.deepEqual((await catalog()).trash, []);
  assert.deepEqual(await strokes(aId), originalA);

  async function checkLastLesson() {
    await page.waitForFunction(() => {
      const list = document.querySelector('.lesson-link[aria-current="page"]')?.closest('.lesson-list');
      const row = list?.querySelector('.lesson-link:last-child');
      const title = row?.querySelector('.lesson-link-title');
      if(!title) return false;
      const end = list.getBoundingClientRect().bottom - parseFloat(getComputedStyle(list,'::before').bottom);
      const center = title.getBoundingClientRect().top + parseFloat(getComputedStyle(title).lineHeight)/2;
      return Math.abs(center - end - (row.hasAttribute('aria-current') ? 6 : 0)) < 1;
    });
  }
  await checkLastLesson();
  await button("Neuer Unterricht in Meine Reihe").click();
  const title = page.getByRole("textbox", {name: "Titel des Unterrichts"});
  await title.fill(b);
  await Promise.all([confirmedCatalog(c => c.lessons.some(l => l.title === b)), title.press("Enter")]);
  await current(b);
  const bId = (await catalog()).lessons.find(l => l.title === b).id;
  async function checkArchivePin() {
    await page.waitForFunction(() => {
      const pin = document.querySelector('.archive-path circle[opacity="1"]');
      const title = document.querySelector('.lesson-link[aria-current="page"] .lesson-link-title');
      if (!pin || !title) return false;
      const dot = pin.getBoundingClientRect();
      const line = title.getBoundingClientRect();
      return dot.width > 0 && dot.right < line.left &&
        Math.abs(dot.top + dot.height / 2 - line.top - parseFloat(getComputedStyle(title).lineHeight) / 2) < 1;
    });
  }
  await checkArchivePin();
  await checkLastLesson();
  await row(a).click();
  await current(a);
  await checkArchivePin();
  await checkLastLesson();
  // Native keyboard toggles must not change the active lesson. With reduced
  // motion the path ends at the closed series and resumes at its title.
  await page.emulateMedia({reducedMotion: "reduce"});
  const branch = page.locator(".archive-series > summary").first();
  await branch.press("Enter");
  await page.locator('.archive-path circle[opacity="0"]').waitFor({state: "attached"});
  assert.equal(await page.locator('.lesson-link[aria-current="page"]').getAttribute("data-lesson-id"), aId);
  await branch.press("Enter");
  await checkArchivePin();
  // The panel owns its disclosure. A round trip must keep the same native
  // details element, focus target and active lesson, even with motion disabled.
  await branch.press("Enter");
  const closedSeries = await branch.elementHandle();
  await page.locator(".archive-toggle").press("Enter");
  await page.locator(".archive-edge:focus").waitFor();
  assert.equal(await page.locator("#archive-navigation").evaluate(panel => panel.inert), true);
  await page.keyboard.press("Enter");
  await page.locator(".archive-toggle:focus").waitFor();
  assert.ok(await closedSeries.evaluate(summary => summary.isConnected && !summary.parentElement.open));
  await branch.press("Enter");
  await checkArchivePin();
  await current(a);
  await page.emulateMedia({reducedMotion: "no-preference"});
  await trash(a, false);
  assert.deepEqual((await catalog()).trash, []);

  // Prevent a successful switch by failing the final board write.
  const failSave = route => ["PUT", "POST"].includes(route.request().method())
    ? route.fulfill({status: 503, json: {error: "Synthetischer Speicherfehler"}}) : route.continue();
  await page.route(boardUrl(aId), failSave);
  await trash(a);
  await page.getByRole("alert").filter({hasText: "Die aktuelle Stunde konnte nicht gespeichert werden"}).waitFor();
  await current(a);
  assert.deepEqual((await catalog()).trash, []);
  await page.unroute(boardUrl(aId), failSave);

  // The initially valid fallback disappears while A is being saved.
  async function loseFallbackWhileSaving(name, target, fallbackName, fallbackId) {
    const gate = Promise.withResolvers();
    releaseSave = gate.resolve;
    const holdSave = async route => {
      if (!["PUT", "POST"].includes(route.request().method())) return route.continue();
      await gate.promise;
      await route.continue();
    };
    await page.route(boardUrl(aId), holdSave);
    const saving = page.waitForRequest(r => r.url() === boardUrl(aId) && ["PUT", "POST"].includes(r.method()));
    await trash(name, true, target);
    await saving;
    await Promise.all([confirmedCatalog(c => c.trash.some(i => i.id === fallbackId)), trash(fallbackName)]);
    const saved = page.waitForResponse(r => r.url() === boardUrl(aId) && ["PUT", "POST"].includes(r.request().method()) && r.ok());
    releaseSave();
    await saved;
    await page.unroute(boardUrl(aId), holdSave);
    await target.click({button: "right"});
    assert.equal(await remove.isDisabled(), true);
    await page.keyboard.press("Escape");
    await current(a);
    assert.deepEqual((await catalog()).trash.map(i => i.id), [fallbackId]);
  }
  await loseFallbackWhileSaving(a, row(a), b, bId);
  await restore(b);

  await Promise.all([confirmedCatalog(c => c.trash.some(i => i.id === aId)), trash(a)]);
  await current(b);
  await row(a).waitFor({state: "detached"});
  const editedB = await draw(bId, 510);
  assert.deepEqual(await strokes(aId), originalA);
  await page.reload();
  await current(b);
  assert.deepEqual((await catalog()).trash.map(i => i.id), [aId]);
  assert.deepEqual(await strokes(bId), editedB);
  await restore(a);
  await row(a).click();
  await current(a);
  assert.deepEqual(await strokes(aId), originalA);
  assert.deepEqual((await catalog()).trash, []);
  const seriesName = "Meine Reihe";
  const series = page.locator(".archive-series > summary").getByText(seriesName, {exact:true});
  await series.click({button:"right"});
  assert.equal(await remove.isDisabled(), true, "B in the same series cannot replace A");
  assert.equal(await remove.getAttribute("title"), "Lege zuerst einen Unterricht in einer anderen Reihe an.");
  await page.keyboard.press("Escape");
  const retainedA = await draw(aId, 450, 2);
  await page.reload();
  await current(a);
  assert.deepEqual(await strokes(aId), retainedA);
  assert.deepEqual(await strokes(bId), editedB);
  await row(b).waitFor();
  assert.deepEqual((await catalog()).trash, []);

  await page.getByRole("button", {name:/^Klassen & Kurse:/}).click();
  assert.equal(await button("Löschen").isDisabled(), true);
  assert.equal(await button("Löschen").getAttribute("title"), "Die letzte Klasse oder der letzte Kurs bleibt erhalten.");
  await page.keyboard.press("Escape");

  const outsideSeries = "Weitere Reihe", c = "Unterricht C";
  await button("Neue Reihe in Mein Fach").click();
  const seriesInput = page.getByRole("textbox", {name:"Name der Reihe"});
  await seriesInput.fill(outsideSeries);
  await seriesInput.press("Enter");
  await button("Neuer Unterricht in " + outsideSeries).click();
  await title.fill(c);
  await Promise.all([confirmedCatalog(cat => cat.lessons.some(l => l.title === c)), title.press("Enter")]);
  await current(c);
  const cId = (await catalog()).lessons.find(l => l.title === c).id;
  await row(a).click();
  await current(a);
  await page.route(boardUrl(aId), failSave);
  await trash(seriesName, true, series);
  await page.getByRole("alert").filter({hasText: "Die aktuelle Stunde konnte nicht gespeichert werden"}).waitFor();
  await current(a);
  assert.deepEqual((await catalog()).trash, []);
  await page.unroute(boardUrl(aId), failSave);

  await loseFallbackWhileSaving(seriesName, series, c, cId);
  await restore(c);
  await Promise.all([confirmedCatalog(cat => cat.trash.some(i => i.kind === "series" && i.label === seriesName)),
    trash(seriesName, true, series)]);
  await current(c);
  await row(a).waitFor({state:"detached"});
  await row(b).waitFor({state:"detached"});
  const editedC = await draw(cId, 620);
  await page.reload();
  await current(c);
  assert.deepEqual((await catalog()).trash.map(i => [i.kind, i.label]), [["series", seriesName]]);
  assert.deepEqual(await strokes(cId), editedC);
  await restore(seriesName);
  await row(b).waitFor();
  await row(a).click();
  await current(a);
  assert.deepEqual(await strokes(aId), retainedA);
  assert.deepEqual(await strokes(bId), editedB);
  assert.deepEqual((await catalog()).trash, []);
  // Ordinary row click: B is visible when chosen, then trashed after A commits but before its ACK.
  const beforeSwitchA = await draw(aId, 555, retainedA.length + 1);
  const bBoardRequests = [];
  page.on("request", request => {
    if (request.url() === boardUrl(bId)) bBoardRequests.push(request.method());
  });
  const committed = Promise.withResolvers();
  const ack = Promise.withResolvers();
  releaseSave = ack.resolve;
  const delayAck = async route => {
    if (!["PUT", "POST"].includes(route.request().method())) return route.continue();
    const response = await route.fetch();
    committed.resolve(response.status());
    await ack.promise;
    await route.fulfill({response});
  };
  await page.route(boardUrl(aId), delayAck);
  await row(b).click();
  const timeout = AbortSignal.timeout(12000);
  assert.equal(await Promise.race([committed.promise, new Promise((_, reject) =>
    timeout.addEventListener("abort", () => reject(new Error("Board-Commit von A fehlt")), {once: true}))]), 200);
  const hidden = confirmedCatalog(cat => cat.trash.some(item => item.kind === "lesson" && item.id === bId));
  await trash(b);
  await (await hidden).finished();
  await row(b).waitFor({state: "detached"});
  const acknowledged = page.waitForResponse(r => r.url() === boardUrl(aId) && ["PUT", "POST"].includes(r.request().method()) && r.ok());
  releaseSave();
  await (await acknowledged).finished();
  await page.unroute(boardUrl(aId), delayAck);

  // The committed new stroke identifies the actual active board on either side of the regression.
  const previousIds = new Set([...beforeSwitchA, ...editedB].map(element => element.id));
  const nextStroke = page.waitForResponse(r => [boardUrl(aId), boardUrl(bId)].includes(r.url())
    && r.request().method() === "PUT" && r.ok() && r.request().postDataJSON().elements.some(
      element => element.type === "freedraw" && !element.isDeleted && !previousIds.has(element.id)));
  await penStroke(710);
  assert.equal((await nextStroke).url(), boardUrl(aId), "Neuer Strich muss in der weiterhin sichtbaren Stunde A landen");
  await current(a);
  await page.reload();
  await current(a);
  await row(b).waitFor({state: "detached"});
  assert.deepEqual((await catalog()).trash.map(item => item.id), [bId]);
  const finalA = await strokes(aId);
  assert.equal(finalA.length, beforeSwitchA.length + 1);
  assert.deepEqual(finalA.filter(element => previousIds.has(element.id)), beforeSwitchA);
  assert.deepEqual(await strokes(bId), editedB);
  await draw(aId, 760, finalA.length + 1);
  assert.deepEqual(bBoardRequests, [], "Die Lehreransicht darf Bs Board weder laden noch beschreiben");
  await restore(b);
  await row(b).click();
  await current(b);
  assert.deepEqual(await strokes(bId), editedB);
  // A second writer trashes A while this page still has the pre-delete catalog.
  const other = await catalog();
  other.trash.push({kind: "lesson", id: aId, classId: "class-start", subjectId: "subject-start",
    seriesId: "series-start", label: a, deletedAt: new Date().toISOString()});
  assert.ok((await fetch(catalogUrl, {method: "PUT", headers: {"Content-Type": "application/json"},
    body: JSON.stringify({catalog: other})})).ok);
  await button("Neuer Unterricht in Meine Reihe").click();
  await title.fill("Dritte Stunde");
  await Promise.all([confirmedCatalog(c => c.lessons.some(l => l.title === "Dritte Stunde")), title.press("Enter")]);
  const afterCreate = await catalog();
  assert.deepEqual(afterCreate.trash.map(item => item.id), [aId]);
  // Catalog persistence and the outgoing board flush finish independently.
  await current("Dritte Stunde");
  const thirdId = afterCreate.lessons.find(l => l.title === "Dritte Stunde").id;
  await page.waitForFunction(id => localStorage.getItem("surface-lab-active-lesson") === id, thirdId);
  await page.reload();
  await current("Dritte Stunde");
  await row(a).waitFor({state: "detached"});
  await restore(a);
  assert.deepEqual((await catalog()).trash, []);
  // Commit a delete, delay only its acknowledgement, then restore in another tab.
  const deleted = Promise.withResolvers();
  const deleteAck = Promise.withResolvers();
  releaseSave = deleteAck.resolve;
  await page.route(catalogUrl, async route => {
    const response = await route.fetch();
    deleted.resolve(response.status());
    await deleteAck.promise;
    await route.fulfill({response});
  }, {times: 1});
  await trash(a);
  assert.equal(await deleted.promise, 200);
  const restored = await catalog();
  assert.deepEqual(restored.trash.map(item => item.id), [aId]);
  restored.trash = [];
  restored.lessons.find(lesson => lesson.id === aId).title = "Extern bestätigt";
  assert.ok((await fetch(catalogUrl, {method: "PUT", headers: {"Content-Type": "application/json"},
    body: JSON.stringify({catalog: restored})})).ok);
  await row(b).click({button: "right"});
  await page.getByRole("menuitem", {name: "Umbenennen", exact: true}).click();
  const rename = page.getByRole("textbox", {name: "Unterricht umbenennen"});
  await rename.fill("Umbenannt");
  const renamed = confirmedCatalog(c => c.lessons.some(l => l.title === "Umbenannt"));
  await rename.press("Enter");
  await row("Umbenannt").waitFor();
  deleteAck.resolve();
  await renamed;
  assert.deepEqual((await catalog()).trash, [], "the queued rename must not replay the acknowledged delete");
  assert.equal((await catalog()).lessons.find(lesson => lesson.id === aId).title, "Extern bestätigt",
    "the queued rename must preserve another lesson's confirmed title");
  // Deleting the current class opens the fallback lesson. Browsing a third class stays independent.
  const profilePath = path.join(archive, "archive.json");
  const profile = JSON.parse(await readFile(profilePath, "utf8"));
  profile.classes.push({id:"fallback", label:"Zielklasse"}, {id:"browse", label:"Andere Klasse"});
  const ids = {classId:"fallback", subjectId:"fallback-subject", seriesId:"fallback-series"};
  profile.catalog.subjects.push({id:ids.subjectId, classId:ids.classId, label:"Fach"});
  profile.catalog.series.push({...ids, id:ids.seriesId, label:"Reihe", archiveRole:"navigation"});
  profile.catalog.lessons.push({...profile.catalog.lessons[0], ...ids, id:"fallback-lesson", title:"Zielstunde"});
  await writeFile(profilePath, JSON.stringify(profile));
  await page.reload();
  await current("Dritte Stunde");
  const picker = page.locator(".class-picker-trigger");
  await page.route(boardUrl(thirdId), async route => {
    if (!["PUT", "POST"].includes(route.request().method())) return route.continue();
    const response = await route.fetch();
    await picker.click();
    await page.locator(".class-picker-option").filter({hasText:"Andere Klasse"}).click();
    await route.fulfill({response});
  });
  await picker.click();
  page.once("dialog", dialog => dialog.accept());
  await Promise.all([confirmedCatalog(cat => cat.trash.some(item => item.kind === "class")), button("Löschen").click()]);
  await page.locator(".topbar-lesson-title").filter({hasText:"Zielstunde"}).waitFor();
  assert.equal(await picker.textContent(), "Andere Klasse");
  assert.equal(await page.evaluate(() => localStorage.getItem("tafelraum-active-class")), "browse");
  console.log(engine, "– Manueller Wechsel mit ausgeblendetem Ziel, Strich in A, Reload und sichtbares Ziel bestanden.");
  console.log(engine, "– Papierkorbschutz, Speicherfehler, Wechselziel, Reload und Wiederherstellung bestanden.");
} finally {
  releaseSave?.();
  await browser?.close();
  await server?.close();
  await rm(directory, {recursive: true, force: true});
}
