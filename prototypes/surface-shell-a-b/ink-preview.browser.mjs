// Production bundle, disposable local archive, real teacher and Room windows.
import assert from "node:assert/strict";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {chromium, webkit} from "playwright";
import {createDesktopServer, initializeEmptyArchive} from "./desktop-server.mjs";

const background = Array.from({length: 500}, (_, i) => ({
  id: "shape-" + i, type: "rectangle", x: 20 + i % 25 * 30, y: 12 + Math.floor(i / 25) * 20,
  width: 23, height: 15, angle: 0, strokeColor: "#244477", backgroundColor: "#d0ebff",
  fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid", roughness: 0, opacity: 100,
  groupIds: [], frameId: null, roundness: null, seed: 3, version: 1, versionNonce: 7,
  isDeleted: false, boundElements: [], updated: 1, link: null, locked: false,
}));

// Diagnostic runs only. A timer can keep advancing while WebKit defers
// animation frames. Use one wall clock across both windows and the blank
// control, and keep only intervals long enough to investigate.
function observeStalls() {
  const events = [];
  let tick = Date.now(), frame = tick;
  setInterval(() => {
    const now = Date.now();
    if (now - tick >= 40) events.push([tick, "timer", now - tick]);
    tick = now;
  }, 8);
  const measure = () => {
    const now = Date.now();
    if (now - frame >= 40) events.push([frame, "frame", now - frame]);
    frame = now;
    requestAnimationFrame(measure);
  };
  requestAnimationFrame(measure);
  window.stallEvents = (start, end) => events.filter(([at]) => at >= start && at < end)
    .map(([at, kind, duration]) => [at - start, kind, duration]);
}

function observePaint() {
  const layer = "canvas.excalidraw__canvas:not(.interactive):not(.static)";
  const ctx = CanvasRenderingContext2D.prototype;
  const {drawImage, fillRect} = ctx;
  let backdrop = 0, strokes = 0;
  ctx.fillRect = function(...args) {
    if (this.canvas.matches("canvas.static")) backdrop++;
    return fillRect.apply(this, args);
  };
  ctx.drawImage = function(...args) {
    if (this.canvas.isConnected && this.canvas.matches(layer + ", canvas.marker-preview")) strokes++;
    return drawImage.apply(this, args);
  };
  window.paintCounts = () => ({backdrop, strokes});
  const pixels = () => {
    const base = document.querySelector("canvas.excalidraw__canvas.static");
    const scratch = document.createElement("canvas");
    scratch.width = base.width;
    scratch.height = base.height;
    const context = scratch.getContext("2d");
    context.drawImage(base, 0, 0);
    const ink = document.querySelector(layer);
    if (ink) context.drawImage(ink, 0, 0);
    const mask = document.querySelector("canvas.marker-preview");
    if (mask) {
      context.globalAlpha = Number(mask.style.opacity);
      context.drawImage(mask, 0, 0);
    }
    return context.getImageData(0, 0, base.width, base.height).data;
  };
  const samples = new Map();
  window.remember = name => samples.set(name, pixels()).size;
  window.difference = name => {
    const saved = samples.get(name);
    const current = pixels();
    if (saved.length !== current.length) throw Error("Canvas resized");
    let maximum = 0, changed = 0;
    for (let i = 0; i < saved.length; i++) {
      const delta = Math.abs(saved[i] - current[i]);
      if (delta) changed++;
      maximum = Math.max(maximum, delta);
    }
    return {maximum, changed};
  };
}

for (const engine of [chromium, webkit]) {
  if (process.env.INK_ENGINE && process.env.INK_ENGINE !== engine.name()) continue;
  const root = await mkdtemp(join(tmpdir(), "tafelraum-ink-"));
  const archiveRoot = join(root, "archive");
  let server, browser;
  try {
    await initializeEmptyArchive(archiveRoot);
    server = await createDesktopServer({archiveRoot, webRoot: resolve(process.env.INK_WEB_ROOT || "dist")});
    const origin = "http://127.0.0.1:" + server.address().port;
    const url = origin + "/api/archive/lessons/lesson-start/board";
    const board = () => fetch(url).then(response => response.json());
    const response = await fetch(url, {method: "PUT", headers: {
      "Content-Type": "application/json", "If-None-Match": "*",
    }, body: JSON.stringify({schemaVersion: 1, elements: background,
      viewport: {scrollX: 0, scrollY: 0, zoom: {value: 1}}})});
    assert.equal(response.status, 200);
    browser = await engine.launch();
    const context = await browser.newContext({viewport: {width: 1440, height: 868}});
    context.setDefaultTimeout(10000);
    await context.route(address => address.origin !== origin, route => route.abort());
    await context.addInitScript(observePaint);
    const trace = process.argv.includes("--measure") && process.argv.includes("--trace-stalls");
    if (trace) await context.addInitScript(observeStalls);
    const errors = [];
    context.on("weberror", event => errors.push(event.error().message));
    const page = await context.newPage();
    await page.goto(origin + "/?dev=1");
    const button = name => page.getByRole("button", {name, exact: true});
    const [room] = await Promise.all([
      page.waitForEvent("popup"), page.locator("[data-ui=room-start]").click(),
    ]);
    await room.waitForLoadState("domcontentloaded");
    const show = page.getByRole("button", {name: "Tafelfläche live zeigen"});
    if (!await show.isVisible()) await page.locator(".live-host-trigger.has-session").click();
    await show.click();
    await room.locator(".live-view-canvas.is-ready canvas.static").waitFor();
    // A decorative gradient must not let keyboard focus scroll the whole
    // teacher frame horizontally when the optional assistant is absent.
    assert.equal(await page.locator("#root").evaluate(el => el.scrollWidth - el.clientWidth), 0);
    const windows = [page, room];
    const both = fn => Promise.all(windows.map(fn));
    const layer = "canvas.excalidraw__canvas:not(.interactive):not(.static)";
    const remember = name => both(p => p.evaluate(key => window.remember(key), name));
    const differences = name => both(p => p.evaluate(key => window.difference(key), name));
    const paints = () => both(p => p.evaluate(() => window.paintCounts()));
    const ready = async state => {
      await both(p => p.locator(layer).waitFor({state}));
      await both(p => p.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
    };
    // Optional measurement on the same production host and Room fixture.
    // Keep timing out of the pass/fail criteria. Compare the same gesture
    // and browser on both builds, never frame rates across browser engines.
    if (process.argv.includes("--measure")) {
      const small = process.argv.includes("--writing");
      const control = trace ? await context.newPage() : null;
      if (control) await control.goto("data:text/html,<title>clock</title>");
      const twoMinutes = process.argv.includes("--two-minutes");
      const minute = twoMinutes || process.argv.includes("--minute");
      const circles = minute || process.argv.includes("--circles");
      const marker = (!process.argv.includes("--pen") && circles) || process.argv.includes("--marker");
      const tool = marker ? "Marker" : "Stift";
      await button(tool).click();
      await ready("detached");
      const canvas = page.locator(".canvas-engine canvas.interactive").first();
      const session = engine === chromium ? await context.newCDPSession(page) : null;
      await session?.send("Performance.enable");
      const tasks = async () => session
        ? (await session.send("Performance.getMetrics")).metrics.find(m => m.name === "TaskDuration").value * 1000
        : 0;
      await delay(450);
      for (let j = 0; j <= (minute ? 1 : circles ? 2 : 4); j++) {
        const follow = minute && j > 0 && process.argv.includes("--follow");
        const written = page.waitForResponse(r => r.url() === url && r.request().method() === "PUT"
          && r.request().postDataJSON().elements.length === background.length + j + 1 + Number(follow), {timeout: minute ? 180000 : 30000});
        const before = await paints();
        const cpu = await tasks();
        const timing = await canvas.evaluate(async (canvas, {n, j, small, marker, circles, minute, follow}) => {
          const {x, y, width, height} = canvas.getBoundingClientRect();
          const frame = () => new Promise(requestAnimationFrame);
          function dispatch(type, i) {
            const a = i / 120 * 2 * Math.PI;
            // A slightly wavering underline exercises normal marker use.
            const underline = marker && small;
            let dx, dy;
            if (minute) {
              const radius = 82 + 7 * Math.sin(a * 2.413);
              dx = width * .46 + Math.cos(a * 2) * radius + 750 * (.5 - Math.abs(2 * i / n - 1));
              dy = height * .45 + Math.sin(a * 2) * radius + 18 * Math.cos(a * .631) + 115 * Math.tanh((i - n / 2) / 22);
            } else if (circles) {
              // Six hand-sized loops with a shifting centre and varying radius.
              const radius = 145 + 14 * Math.sin(a * 2.4);
              dx = width * .46 + Math.cos(a * 2) * radius + 24 * Math.sin(a * .8);
              dy = height * .45 + Math.sin(a * 2) * radius + 18 * Math.cos(a * .6);
            } else if (underline) {
              dx = 140 + i * 5;
              dy = 230 + 30 * j + 1.3 * Math.sin(i * 1.77);
            } else {
              dx = width * .46 + (small ? 2 * i - 120 + 9 * Math.sin(6*a) : Math.min(290, width*.32) * Math.sin(2*a));
              dy = height * .45 + (small ? 16 * Math.cos(6*a) : Math.min(145, height*.22) * Math.sin(5*a+.28)) + j*3;
            }
            canvas.dispatchEvent(new PointerEvent(type, {
              pointerType: "mouse", pointerId: 72, isPrimary: true, button: type === "pointermove" ? -1 : 0,
              buttons: type === "pointerup" ? 0 : 1, clientX: x + dx, clientY: y + dy,
              bubbles: true, cancelable: true,
            }));
          }
          const gaps = [], updates = [];
          let last = await frame();
          const startedAt = Date.now();
          dispatch("pointerdown", 0);
          const start = last, initial = window.paintCounts().strokes;
          for (let i = 0; i < n;) {
            // Fixed 60 Hz input for circles. Deliver every intervening point
            // on a slow frame rather than slowing down the virtual hand.
            const target = circles ? Math.min(n, 1 + Math.round((last - start) * 0.06)) : i + 1;
            while (i < target) dispatch("pointermove", ++i);
            const next = await frame();
            gaps.push(next - last);
            if (minute) updates.push(window.paintCounts().strokes - initial);
            last = next;
          }
          const endedAt = Date.now();
          const release = performance.now();
          let nextTask, nextDown, followFrame;
          if (minute) setTimeout(() => {
            nextTask = performance.now() - release;
            if (!follow) return;
            dispatch("pointerdown", 10);
            nextDown = performance.now() - release;
            dispatch("pointermove", 13);
            requestAnimationFrame(() => {
              followFrame = performance.now() - release;
              dispatch("pointerup", 16);
            });
          }, 0);
          dispatch("pointerup", n);
          if (!minute) return {gaps};
          const upMs = performance.now() - release;
          const after = [];
          let previous = release;
          do {
            await frame();
            const now = performance.now();
            after.push(now - previous);
            previous = now;
          } while (previous - release < 600);
          return {startedAt, endedAt, gaps, updates, upMs, nextTask, nextDown, followFrame, after};
        }, {n: j === 0 ? 36 : twoMinutes ? 7200 : minute ? 3600 : circles ? 360 : 120, j, small, marker, circles, minute, follow});
        const taskMs = session ? (await tasks()) - cpu : null;
        assert.ok((await written).ok());
        await ready("detached");
        const stored = (await board()).elements;
        const stroke = stored.at(follow ? -2 : -1), after = await paints();
        if (follow) {
          assert.equal(stored.at(-1).customData.role, marker ? "marker-ribbon" : "ink-pen");
          assert.notEqual(stored.at(-1).id,stroke.id);
          assert.ok(stored.at(-1).width > 20 && stored.at(-1).width < 150);
          if (marker) assert.ok(stroke.width > 750);
          else assert.ok(stroke.points.length > 500);
        }
        if (marker) {
          assert.equal(stroke.type, "line");
          assert.equal(stroke.customData.role, "marker-ribbon");
          assert.equal(stroke.opacity, 32);
          assert.deepEqual(stroke.points[0], stroke.points.at(-1));
        } else {
          assert.equal(stroke.type, "freedraw");
          assert.equal(stroke.points.length, stroke.pressures.length);
          assert.ok(stroke.pressures.every(p => p === .5));
        }
        const draws = after.map((a, i) => a.strokes - before[i].strokes);
        assert.ok(draws.every(count => count > 0));
        if (j && control && minute) {
          const [teacher, projection, idle] = await Promise.all([...windows, control].map(p =>
            p.evaluate(([start, end]) => window.stallEvents(start, end), [timing.startedAt, timing.endedAt])));
          timing.stalls = {teacher, projection, idle};
        }
        if (j) console.log(JSON.stringify({engine: engine.name(), tool, small, circles, j, taskMs, ...timing, draws,
          profile: marker ? stroke.customData.markerGeometryVersion : stroke.customData.penGeometryVersion, points: stroke.points.length,
          bytes: Buffer.byteLength(JSON.stringify(stroke))}));
        await delay(190);
      }
      assert.deepEqual(errors, []);
      continue;
    }

    for (const [tool, cancel] of [["Stift", true], ["Stift", false], ["Marker", false]]) {
      await button(tool).click();
      await ready("detached");
      const box = await page.locator(".canvas-engine canvas.interactive").first().boundingBox();
      const move = i => page.mouse.move(box.x + 80 + i * 12,
        box.y + (tool === "Stift" ? 160 : 300) + Math.round(35 * Math.sin(i / 4)));
      await remember();
      await move(0);
      await page.mouse.down();
      for (let i = 1; i <= 5; i++) { await move(i); await delay(35); }
      await ready("attached");
      const before = await paints();
      for (let i = 6; i <= 44; i++) { await move(i); await delay(16); }
      await delay(120);
      const after = await paints();
      for (const [i, counts] of after.entries()) {
        assert.equal(counts.backdrop, before[i].backdrop, "Background redrawn during stable preview");
        assert.ok(counts.strokes > before[i].strokes, "Ink layer did not advance");
      }
      for (const delta of await differences()) assert.ok(delta.changed > 100, "Missing visible preview");
      if (cancel) await page.keyboard.press("Escape");
      else await remember();
      await page.mouse.up();
      await ready("detached");
      const final = await differences();
      for (const delta of final) {
        // Compositing over a transparent surface may round a colour channel.
        assert.ok(delta.maximum <= (cancel ? 0 : 2), JSON.stringify({tool, cancel, final}));
      }
      if (cancel) assert.equal((await board()).elements.length, background.length);
      await remember(cancel ? "empty" : tool);
      console.log(engine.name(), tool, {cancel, before, after, final});
    }
    for (let i = 0; i < 80 && (await board()).elements.length < background.length + 2; i++) await delay(50);
    const saved = (await board()).elements;
    assert.equal(saved.length, background.length + 2);
    assert.deepEqual(saved.slice(-2).map(e => e.type), ["freedraw", "line"]);
    assert.ok(saved.every(e => !("inkPreviewId" in e)));
    for (const [action, target] of [
      ["Rückgängig", "Stift"], ["Rückgängig", "empty"],
      ["Wiederholen", "Stift"], ["Wiederholen", "Marker"],
    ]) {
      await button(action).click();
      try {
        await both(p => p.waitForFunction(key => window.difference(key).changed === 0, target, {polling: 80}));
      } catch (error) {
        console.error(engine.name(), action, target, await differences(target));
        throw error;
      }
    }
    await ready("detached");

    // A pen can lift before its last scheduled preview. Commit the release
    // point, even when no pointermove or animation frame occurred in between.
    await button("Stift").click();
    const savedWhen = matches => page.waitForResponse(r => r.url() === url && r.request().method() === "PUT" &&
      matches(r.request().postDataJSON().elements));
    const released = savedWhen(elements => elements.length === saved.length + 1);
    await page.locator(".canvas-engine canvas.interactive").first().evaluate(canvas => {
      const {x, y} = canvas.getBoundingClientRect();
      for (const [type, dx, dy] of [["pointerdown", 0, 0], ["pointerup", 60, 25]]) {
        canvas.dispatchEvent(new PointerEvent(type, {
          pointerType: "pen", pointerId: 71, isPrimary: true, button: 0,
          buttons: type === "pointerdown" ? 1 : 0, clientX: x + 400 + dx, clientY: y + 320 + dy,
          bubbles: true, cancelable: true,
        }));
      }
    });
    assert.ok((await released).ok());
    const stroke = (await board()).elements.at(-1);
    assert.equal(stroke.type, "freedraw");
    assert.deepEqual(stroke.points.at(-1), [60, 25]);
    // Undo preserves a deleted element for replay. Check the exact ID.
    const undone = savedWhen(elements => elements.some(e => e.id === stroke.id && e.isDeleted));
    await button("Rückgängig").click();
    assert.ok((await undone).ok());
    assert.deepEqual((await board()).elements.filter(e => !e.isDeleted).map(e => e.id), saved.map(e => e.id));
    await both(p => p.waitForFunction(() => window.difference("Marker").changed === 0));

    // A clipped canvas may move without triggering the editor's size observer.
    await page.locator(".archive-toggle").click();
    await page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      await Promise.all(document.querySelector(".app-shell").getAnimations()
        .filter(a => a.transitionProperty === "--archive-progress").map(a => a.finished));
      await new Promise(requestAnimationFrame);
    });
    const drawAndVerifyOrigin = async count => {
      const canvas = await page.locator(".canvas-engine canvas.interactive").first().boundingBox();
      const write = page.waitForResponse(r => r.url() === url && r.request().method() === "PUT" &&
        r.request().postDataJSON().elements.length === saved.length + count);
      const x = Math.round(canvas.x) + 390, y = Math.round(canvas.y) + 310;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 50, y + 30, {steps: 5});
      await page.mouse.up();
      assert.ok((await write).ok());
      const stroke = (await board()).elements.at(-1);
      assert.equal(stroke.type, "freedraw");
      assert.ok(Math.abs(stroke.x + canvas.x - x) < 1 && Math.abs(stroke.y + canvas.y - y) < 1, JSON.stringify(stroke));
    };
    await drawAndVerifyOrigin(1);
    // Simulate an independently moving layer while layout is one frame behind.
    await page.evaluate(async () => {
      document.querySelector(".archive-edge").click();
      await new Promise(requestAnimationFrame);
      for (const a of document.getAnimations()) {
        if (!["--archive-progress", "translate"].includes(a.transitionProperty)) continue;
        a.pause();
        a.currentTime = a.effect.getTiming().duration / 2 - (a.transitionProperty === "translate" ? 0 : 16);
      }
      const left = selector => document.querySelector(selector).getBoundingClientRect().left;
      if (Math.abs(left(".canvas-engine") - left(".workspace")) < 4) throw Error("No simulated layout lag");
    });
    await drawAndVerifyOrigin(2);
    await page.evaluate(() => {
      for (const a of document.getAnimations()) {
        if (["--archive-progress", "translate"].includes(a.transitionProperty)) a.finish();
      }
    });

    // A slight arch straightens on hold. Shift must also straighten a
    // deliberate arc. Both paths should leave exactly the same ribbon.
    await button("Marker").click();
    await ready("detached");
    const box = await page.locator(".canvas-engine canvas.interactive").first().boundingBox();
    const ribbons = [];
    for (const shift of [false, true]) {
      const count = (await board()).elements.length;
      const write = savedWhen(elements => elements.length === count + 1);
      const x = Math.round(box.x + 150), y = Math.round(box.y + 240);
      await page.mouse.move(x, y);
      await page.mouse.down();
      if (shift) await page.keyboard.down("Shift");
      await page.mouse.move(x + 120, y + (shift ? 60 : 8), {steps: 8});
      await page.mouse.move(x + 240, y, {steps: 8});
      if (!shift) await delay(550);
      await page.mouse.up();
      if (shift) await page.keyboard.up("Shift");
      assert.ok((await write).ok());
      const ribbon = (await board()).elements.at(-1);
      assert.equal(ribbon.customData.markerGeometryVersion, 5);
      assert.equal(ribbon.opacity, 32);
      assert.equal(ribbon.height, 17);
      ribbons.push(ribbon.points);
    }
    assert.deepEqual(ribbons[0], ribbons[1]);
    // Cross the mask threshold, retrace an arc and verify that the
    // teacher and projected Room both advance after the switch.
    for (const cancel of [true, false]) {
      const count = (await board()).elements.length;
      await remember("beforeMask");
      const loop = i => page.mouse.move(box.x + 340 + 145 * Math.cos(i * Math.PI / 25),
        box.y + 280 + 115 * Math.sin(i * Math.PI / 25));
      await loop(0);
      await page.mouse.down();
      for (let i = 1; i <= 65; i++) await loop(i);
      const mask = page.locator("canvas.marker-preview");
      await mask.waitFor();
      const before = await paints();
      for (let i = 66; i <= 100; i++) await loop(i);
      await delay(180);
      const after = await paints();
      for (const [i, counts] of after.entries()) assert.ok(counts.strokes > before[i].strokes);
      assert.equal((await board()).elements.length, count);
      const coverage = await mask.evaluate(c => {
        const ctx = c.getContext("2d");
        const scale = c.width / c.clientWidth;
        const alpha = x => ctx.getImageData(Math.round(x * scale), Math.round(280 * scale), 1, 1).data[3] * Number(c.style.opacity);
        return [Math.round(alpha(340)), Math.round(alpha(485))];
      });
      assert.deepEqual(coverage, [0, 82], "Keep the loop hollow and apply 32% opacity once");
      await remember("onMask");
      if (cancel) await page.keyboard.press("Escape");
      const written = cancel ? null : savedWhen(elements => elements.length === count + 1);
      await page.mouse.up();
      await mask.waitFor({state:"detached"});
      if (written) assert.ok((await written).ok());
      await ready("detached");
      if (cancel) {
        await both(p => p.waitForFunction(() => window.difference("beforeMask").changed === 0));
      } else {
        const delta = await differences("onMask");
        console.log(engine.name(), "mask handoff", delta);
        // Room already displays the worker polygon. The local mask and
        // engine rasterize edges differently, so compare filled interiors.
        assert.ok(delta[1].maximum <= 2);
        const ribbon = (await board()).elements.at(-1);
        assert.ok(ribbon.width > 290 && ribbon.height > 230);
        assert.equal(ribbon.customData.role, "marker-ribbon");
        const removed = savedWhen(elements => !elements.some(e => e.id === ribbon.id && !e.isDeleted));
        await button("Rückgängig").click();
        assert.ok((await removed).ok());
        await both(p => p.waitForFunction(() => window.difference("beforeMask").changed === 0));
      }
    }
    await button("Stift").click();
    await ready("detached");
    const inkCanvas = page.locator(".canvas-engine canvas.interactive").first();
    for (const cancel of [true, false]) {
      // Starting a new gesture after undo can discard the redo tombstone.
      // Compare live IDs so a premature commit cannot replace it unnoticed.
      const activeIds = elements => elements.filter(e => !e.isDeleted).map(e => e.id);
      const initial = activeIds((await board()).elements);
      await remember("beforeLongPen");
      await inkCanvas.evaluate(async canvas => {
        const {x,y} = canvas.getBoundingClientRect();
        window.drawSample = (type, i) => canvas.dispatchEvent(new PointerEvent(type, {
          pointerType: "mouse", pointerId: 72, isPrimary: true,
          button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1,
          clientX: x + 340 + 145 * Math.cos(i / 18), clientY: y + 280 + 110 * Math.sin(i / 18),
          bubbles: true, cancelable: true,
        }));
        window.drawSample("pointerdown", 0);
        for (let i=1; i<=650; i++) {
          window.drawSample("pointermove", i);
          if (i%5===0) await new Promise(requestAnimationFrame);
        }
      });
      const before = await paints();
      await page.evaluate(async () => {
        for (let i=651; i<=670; i++) {
          window.drawSample("pointermove", i);
          await new Promise(requestAnimationFrame);
        }
      });
      await delay(180);
      const after = await paints();
      for (const [i, counts] of after.entries()) assert.ok(counts.strokes > before[i].strokes);
      assert.deepEqual(activeIds((await board()).elements), initial);
      for (const delta of await differences("beforeLongPen")) assert.ok(delta.changed > 100);
      if (cancel) await page.keyboard.press("Escape");
      const written = cancel ? null : savedWhen(elements => activeIds(elements).length === initial.length + 1);
      await page.evaluate(() => window.drawSample("pointerup", 675));
      if (written) {
        assert.ok((await written).ok());
        const current = (await board()).elements;
        assert.deepEqual(activeIds(current).slice(0, -1), initial);
        const pen = current.find(e => !e.isDeleted && !initial.includes(e.id));
        assert.equal(pen.customData.penGeometryVersion, 3);
        assert.ok(pen.points.length >= 512);
        assert.ok(Math.abs(pen.x + pen.points.at(-1)[0] - 340 - 145 * Math.cos(675/18)) < 1);
        await button("Rückgängig").click();
      }
      await both(p => p.waitForFunction(() => window.difference("beforeLongPen").changed === 0));
      if (cancel) assert.deepEqual(activeIds((await board()).elements), initial);
    }
    assert.deepEqual(errors, []);
    console.log(engine.name(), "teacher and Room undo/redo pixels, hold and Shift verified");
  } finally {
    await browser?.close();
    server?.closeAllConnections();
    server?.close();
    await rm(root, {recursive: true, force: true});
  }
}
