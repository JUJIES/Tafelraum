import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {createArchiveMiddleware} from "../prototypes/surface-shell-a-b/archive-server.mjs";
import {canvasAgentPlugin, teachingAgentPlugin} from "../prototypes/surface-shell-a-b/canvas-agent-server.mjs";
import {initializeEmptyArchive} from "../prototypes/surface-shell-a-b/desktop-server.mjs";
import {localExcalidrawFonts} from "../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts";
import {createTeachingClient, runTeachingCommand} from "./tafelraum-unterricht.mjs";

const app = fileURLToPath(new URL("../prototypes/surface-shell-a-b/", import.meta.url));
const require = createRequire(path.join(app, "package.json"));
const {createServer} = await import(require.resolve("vite"));
const {default: react} = await import(require.resolve("@vitejs/plugin-react"));
const {chromium, webkit} = require("playwright");
const engine = process.argv[2] ?? "chromium";
assert.ok(["chromium", "webkit"].includes(engine));

const fixture = await mkdtemp(path.join(tmpdir(), "tafelraum-agent-switch-"));
const archive = path.join(fixture, "archive");
const lessons = [
  {id: "lesson-start", title: "Probe A", color: "#36ba75"},
  {id: "lesson-b", title: "Probe B", color: "#6156ce"},
  {id: "lesson-c", title: "Probe C", color: "#e82296"},
  {id: "lesson-1500", title: "Probe 1500", color: "#b25a09"},
];
const [a, b, c, distant] = lessons;
let browser, server, releaseAck;
try {
  await initializeEmptyArchive(archive);
  const catalogFile = path.join(archive, "archive.json");
  const document = JSON.parse(await readFile(catalogFile, "utf8"));
  const [seed] = document.catalog.lessons;
  document.catalog.lessons = lessons.map(({id, title}) => ({...seed, id, title}));
  // Keep the first three markers together and the final one far outside the viewport.
  const middle = Array.from({length: 1500 - lessons.length}, (_, i) =>
    ({...seed, materialBase: undefined, id: "lesson-" + (i + 4), title: "Probe " + (i + 4)}));
  document.catalog.lessons.splice(3, 0, ...middle);
  document.catalog.lessonOrderBySeriesId[seed.seriesId] = document.catalog.lessons.map(lesson => lesson.id);
  await writeFile(catalogFile, JSON.stringify(document));

  server = await createServer({
    root: app, configFile: false, cacheDir: path.join(fixture, "vite"),
    define: {__TAFELRAUM_VERSION__: JSON.stringify("agent-switch-test")},
    server: {host: "127.0.0.1", port: 0, watch: null, hmr: false},
    plugins: [{
      name: "capture-test-canvas-port", enforce: "pre",
      transform(code, id) {
        if (!id.endsWith("/src/canvas/CanvasSurface.tsx")) return;
        return code.replace("onPortReady(port);", "if (port) window.testPort = port; onPortReady(port);");
      },
    }, react(), localExcalidrawFonts(), canvasAgentPlugin(), teachingAgentPlugin(), {
      name: "synthetic-archive", configureServer(vite) {
        vite.middlewares.use(createArchiveMiddleware(archive));
      },
    }],
  });
  await server.listen();
  const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
  const board = lesson => origin + "/api/archive/lessons/" + lesson.id + "/board";
  for (const {id, color} of lessons) {
    const marker = {
      id: "marker-" + id, type: "rectangle", x: 420, y: 240, width: 100, height: 90, angle: 0,
      strokeColor: color, backgroundColor: color, fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid",
      roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 3, version: 1,
      versionNonce: 7, isDeleted: false, boundElements: [], updated: 1, link: null, locked: false,
    };
    const response = await fetch(board({id}), {method: "PUT",
      headers: {"Content-Type": "application/json", "If-None-Match": "*"},
      body: JSON.stringify({schemaVersion: 1, elements: [marker], viewport: {scrollX: 0, scrollY: 0, zoom: {value: 1}}}),
    });
    assert.equal(response.status, 200);
  }
  async function storedMarkers() {
    return Promise.all(lessons.map(async lesson => {
      const response = await fetch(board(lesson));
      assert.ok(response.ok);
      return (await response.json()).elements.map(({id, type, x, y, width, height, backgroundColor, isDeleted}) =>
        ({id, type, x, y, width, height, backgroundColor, isDeleted}));
    }));
  }
  const catalog = async () => (await (await fetch(origin + "/api/archive")).json()).catalog;
  browser = await ({chromium, webkit})[engine].launch();
  const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
  page.setDefaultTimeout(15000);
  await page.route(url => !url.href.startsWith(origin + "/"), route => route.abort());
  const client = createTeachingClient(origin);
  const button = name => page.getByRole("button", {name, exact: true});
  async function expectLesson(lesson) {
    await page.locator('.lesson-link[aria-current="page"]').filter({hasText: lesson.title}).waitFor();
    await page.waitForFunction(rgb => [...document.querySelectorAll(".excalidraw canvas")].some(canvas => {
      if (!canvas.width || !canvas.height) return false;
      const {data} = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      for (let y = 0; y < canvas.height; y += 8) for (let x = 0; x < canvas.width; x += 8) {
        const i = 4 * (y * canvas.width + x);
        if (((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]) === rgb) return true;
      }
      return false;
    }), parseInt(lesson.color.slice(1), 16));
  }
  const releaseInitial = Promise.withResolvers();
  let unreadyWrites = 0;
  const holdInitial = async route => {
    if (route.request().method() === "GET") {
      await releaseInitial.promise;
      return route.continue();
    }
    if (["PUT", "POST"].includes(route.request().method())) unreadyWrites++;
    return route.continue();
  };
  await page.route(board(a), holdInitial);
  const initialLoad = page.waitForRequest(request => request.url() === board(a) && request.method() === "GET");
  const listening = page.waitForRequest(request => request.url().includes("/api/teaching-agent/sessions/") && request.url().endsWith("/poll"));
  await page.goto(origin);
  const sessionId = new URL((await listening).url()).pathname.split("/").at(-2);
  try {
    await initialLoad;
    // The browser reports the poll before the server marks the session ready.
    // Keep the board GET blocked until the server actually accepts commands.
    await page.waitForFunction(async id => {
      const response = await fetch("/api/teaching-agent/sessions", {headers: {"X-Tafelraum-Agent": "1"}});
      return (await response.json()).sessions.some(session => session.id === id);
    }, sessionId);
    const starting = (await client.command({type: "context"}, {sessionId})).context;
    assert.equal(starting.lessonId, a.id);
    assert.equal(starting.revision, null);
    assert.equal(starting.ready, false);
    await assert.rejects(runTeachingCommand("open", {url: origin, lesson: c.id, session: sessionId, "from-lesson": b.id}),
      /Lehrkraft hat die Stunde gewechselt/);
    const opened = await runTeachingCommand("open", {url: origin, lesson: c.id, session: sessionId});
    assert.equal(opened.context.lessonId, c.id);
    assert.equal(opened.context.ready, true);
    assert.ok(opened.context.revision);
    assert.equal(unreadyWrites, 0);
    await expectLesson(c);
  } finally {
    releaseInitial.resolve();
    await page.unroute(board(a), holdInitial);
  }
  await button(a.title).click();
  await expectLesson(a);
  assert.equal(await page.evaluate(async id => {
    const {fileCanvasSaveStatus} = await import("/src/archive-file-persistence.ts");
    return fileCanvasSaveStatus(id).pending;
  }, c.id), false, "Unmounting a confirmed lesson must not enqueue another save");
  await assert.rejects(client.command({type: "openLesson", lessonId: c.id, expectedLessonId: a.id, expectedRevision: null}, {sessionId}),
    /Lehreransicht wurde verändert oder wird gerade bedient/);
  const originalCatalog = await catalog(), originalMarkers = await storedMarkers();

  async function holdBoardSave(lesson, profileRead) {
    const held = Promise.withResolvers(), release = Promise.withResolvers();
    releaseAck = release.resolve;
    await page.route(board(lesson), async route => {
      if (!["PUT", "POST"].includes(route.request().method())) return route.continue();
      await profileRead;
      const response = await route.fetch();
      held.resolve(response.status());
      await release.promise;
      await route.fulfill({response});
    }, {times: 1});
    return {
      release: release.resolve,
      async wait() {
        const timeout = AbortSignal.timeout(12000);
        assert.equal(await Promise.race([held.promise, new Promise((_, reject) =>
          timeout.addEventListener("abort", () => reject(new Error("No archive acknowledgement for " + lesson.id)), {once: true}))]), 200);
      },
    };
  }

  async function openWhileSaving(requestId, clickLesson) {
    const profileRead = page.waitForResponse(response => response.url() === origin + "/api/archive" && response.request().method() === "GET");
    const save = await holdBoardSave(a, profileRead);
    const result = runTeachingCommand("open", {url: origin, lesson: c.id, session: sessionId, "request-id": requestId})
      .then(value => ({value}), error => ({error: error.message}));
    try {
      await save.wait();
      await button(clickLesson.title).click();
    } finally {
      save.release();
    }
    const cli = await result;
    const job = await client.request("/api/teaching-agent/sessions/" + sessionId + "/jobs/" + requestId);
    return {cli, job};
  }

  // A slow source save shows the destination immediately without claiming it is current.
  const delayed = await holdBoardSave(a);
  try {
    await button(b.title).click();
    await delayed.wait();
    await page.mouse.move(0, 0);
    assert.equal(await button(b.title).getAttribute("aria-busy"), "true");
    const fill = row => row.evaluate(el => getComputedStyle(el).backgroundColor);
    assert.notEqual(await fill(button(b.title)), await fill(button(c.title)));
    if (process.env.ARCHIVE_WINDOW_SHOT) {
      await page.locator(".archive-tree").screenshot({path: path.join(process.env.ARCHIVE_WINDOW_SHOT, engine + "-busy.png")});
    }
    assert.equal(await button(a.title).getAttribute("aria-current"), "page");
  } finally { delayed.release(); }
  await expectLesson(b);
  await page.locator('.lesson-link[aria-busy=true]').waitFor({state:"detached"});
  await button(a.title).click();
  await expectLesson(a);
  await page.evaluate(() => {
    if (!window.testPort?.initialScene.ready) throw Error("Source missing");
    window.previousPort = window.testPort;
  });

  // Clicking the already active row does not accept a teacher switch.
  const ordinary = await openWhileSaving("unchanged-current-row", a);
  assert.equal(ordinary.job.result.opened, true);
  assert.equal(ordinary.cli.value.context.lessonId, c.id);
  await expectLesson(c);
  assert.deepEqual(await page.evaluate(async () => {
    const port = window.previousPort;
    const writes = await Promise.allSettled([port.flushPersistence(), port.cacheRecoveryDraft()]);
    return [port.initialScene.ready, ...writes.map(w => w.reason?.message)];
  }), [false, "Die Lehreransicht hat die Stunde gewechselt.", "Die Lehreransicht hat die Stunde gewechselt."]);
  assert.deepEqual(await storedMarkers(), originalMarkers);
  await button(a.title).click();
  await expectLesson(a);

  await page.evaluate(() => {
    window.activeLessons = [];
    const record = () => {
      const title = document.querySelector('.lesson-link[aria-current="page"]')?.textContent.trim();
      if (title && title !== window.activeLessons.at(-1)) window.activeLessons.push(title);
    };
    record();
    new MutationObserver(record).observe(document.body, {subtree: true, attributes: true, childList: true});
  });
  const readsOfC = [];
  page.on("request", request => { if (request.method() === "GET" && request.url() === board(c)) readsOfC.push(request.url()); });
  const {cli, job} = await openWhileSaving("teacher-selected-b", b);
  await expectLesson(b);
  const active = await page.evaluate(() => window.activeLessons);
  console.log(engine, {active, readsOfC, opened: job.result.opened, cliError: cli.error});
  assert.equal(job.status, "completed");
  assert.equal(job.result.ok, false);
  assert.match(job.result.error, /Lehreransicht wurde verändert oder wird gerade bedient/);
  assert.equal(cli.error, job.result.error, "the CLI must report the host rejection directly");
  assert.deepEqual(active, [a.title, b.title]);
  assert.deepEqual(readsOfC, []);
  assert.equal((await client.command({type: "context"}, {sessionId})).context.lessonId, b.id);
  assert.deepEqual(await catalog(), originalCatalog);
  assert.deepEqual(await storedMarkers(), originalMarkers);
  // Starting Room while the teacher waits for the source board to save
  // must still require the same decision before the lesson changes.
  const save = await holdBoardSave(b);
  await button(c.title).click();
  await save.wait();
  const roomOpened = page.waitForEvent("popup");
  await button("Raumansicht starten").click();
  const room = await roomOpened;
  save.release();
  await page.locator('.lesson-link[aria-current="page"]').filter({hasText: c.title}).or(page.getByRole("dialog")).first().waitFor();
  assert.equal(await page.getByRole("dialog").count(), 1, "Room started during the save needs a decision");
  await page.getByRole("dialog").getByRole("button", {name: "Abbrechen"}).click();
  await expectLesson(b);
  await assert.rejects(runTeachingCommand("open", {url: origin, lesson: c.id, session: sessionId}),
    /laufende Präsentation oder ungespeicherte HTML-Eingaben/);
  await button(c.title).click();
  await page.getByRole("dialog").getByRole("button", {name: "Abbrechen"}).click();
  await expectLesson(b);
  assert.deepEqual(readsOfC, []);
  await button(c.title).click();
  await page.getByRole("dialog").getByRole("button", {name: "Stunde zeigen",exact:true}).click();
  await expectLesson(c);
  await room.getByText("Gleich geht’s weiter",{exact:true}).waitFor();
  await room.close();
  await page.reload();
  await expectLesson(c);
  // The host may have several windows. A chat request belongs to the
  // initiating document even if both show the same lesson.
  await page.route(origin + "/_agent-experiment/**", route => {
    const headers = route.request().headers();
    return route.fulfill({json: {id: headers["x-tafelraum-teaching-session"], bearer: !!headers.authorization}});
  });
  const send = action => page.evaluate(async action => {
    const {chatAction} = await import("/src/lesson-chat-client.ts");
    return chatAction(action);
  }, action);
  const own = await send("turn");
  assert.ok(own.id && own.id !== sessionId);
  assert.equal(own.bearer, false);
  assert.deepEqual(await send("artifact-adopt"), own);
  assert.deepEqual(await send("lesson"), own);
  assert.deepEqual(await send("artifact-preview"), {bearer: false});
  const context = (await client.command({type: "context"}, {sessionId: own.id})).context;
  const canvas = await client.request("/api/canvas-agent/sessions");
  assert.ok(canvas.sessions.some(session => session.id === context.canvasSessionId && session.lessonId === c.id));
  const resumed = page.waitForRequest(request => request.method() === "POST"
    && request.url().includes("/api/teaching-agent/sessions/") && !request.url().includes(own.id) && request.url().endsWith("/poll"));
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", {persisted: true})));
  await assert.rejects(send("artifact-adopt"), /Lehreransicht ist noch nicht verbunden/);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true})));
  const nextId = new URL((await resumed).url()).pathname.split("/").at(-2);
  assert.deepEqual(await send("turn"), {id: nextId, bearer: false});
  const remaining = await client.request("/api/teaching-agent/sessions");
  assert.deepEqual(remaining.sessions.map(session => session.id), [nextId]);
  async function openDistantRow(source, target) {
    // No Playwright action on the target before the hit test. A click would
    // scroll the row into view and conceal missing agent-driven navigation.
    const targetRow = page.locator(`.lesson-link[data-lesson-id="${target.id}"]`);
    await targetRow.waitFor({state: "detached"});
    const opened = await runTeachingCommand("open", {url: origin, lesson: target.id, session: nextId, "from-lesson": source.id});
    assert.equal(opened.context.lessonId, target.id);
    assert.ok(opened.context.ready && opened.context.revision);
    await expectLesson(target);
    await page.waitForFunction(id => {
      const row = document.querySelector('.lesson-link[aria-current="page"]');
      if (row?.dataset.lessonId !== id) return false;
      const {x, y, width, height} = row.getBoundingClientRect();
      return row.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }, target.id);
    const sessions = await client.request("/api/canvas-agent/sessions");
    assert.ok(sessions.sessions.some(s => s.id === opened.context.canvasSessionId && s.lessonId === target.id));
  }
  // Force the target to be painted and queryable before its Canvas host
  // registers. The CLI must not return that incomplete context as success.
  const hosts = origin + "/api/canvas-agent/hosts";
  const firstReady = page.waitForRequest(request => {
    if (request.method() !== "PUT" || !request.url().includes("/api/teaching-agent/sessions/" + nextId + "/jobs/")) return false;
    const context = request.postDataJSON()?.context;
    return context?.lessonId === distant.id && context.ready;
  });
  const delayRegistration = async route => {
    if (route.request().postDataJSON().lessonId === distant.id) await firstReady;
    await route.continue();
  };
  await page.route(hosts, delayRegistration);
  try {
    await openDistantRow(c, distant);
    assert.equal((await firstReady).postDataJSON().context.canvasSessionId, undefined);
  } finally {
    await page.unroute(hosts, delayRegistration);
  }
  const renamed = {...distant, title: "Probe 1500 neu"};
  await button(distant.title).click({button: "right"});
  await page.getByRole("menuitem", {name: "Umbenennen", exact: true}).click();
  const name = page.getByRole("textbox", {name: "Unterricht umbenennen"});
  await name.fill(renamed.title);
  // A previous catalogue save can acknowledge after Enter. Only the PUT
  // carrying this rename can confirm it. Verify the persisted title below.
  const saved = page.waitForResponse(response => {
    const request = response.request();
    return response.url() === origin + "/api/archive" && request.method() === "PUT"
      && request.postDataJSON().catalog?.lessons.some(lesson => lesson.id === renamed.id && lesson.title === renamed.title);
  });
  await name.press("Enter");
  assert.equal((await saved).status(), 200);
  assert.equal((await catalog()).lessons.find(l => l.id === renamed.id).title, renamed.title);
  await openDistantRow(renamed, a);
  await openDistantRow(a, renamed);
  assert.deepEqual(await storedMarkers(), originalMarkers);
  console.log(engine, "– Agentenwechsel zur letzten von 1500 Stunden, Umbenennen und Rückkehr bestätigt.");
  console.log(engine, "– Manueller Wechsel, Agentenantwort, Archiv und Reload bestätigt.");
} finally {
  releaseAck?.();
  await browser?.close();
  await server?.close();
  await rm(fixture, {recursive: true, force: true});
}
