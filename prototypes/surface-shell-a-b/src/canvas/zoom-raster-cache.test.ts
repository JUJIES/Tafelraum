import assert from "node:assert/strict";
import { mock, test } from "node:test";

mock.module("@excalidraw/excalidraw", { namedExports: { CaptureUpdateAction: { NEVER: "NEVER" } } });
const { scheduleZoomRefresh, cancelZoomRefresh } = await import("./zoom-raster-cache.ts");

test("preview settles separately and a new gesture or unmount supersedes pending work", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(globalThis, { window: { setTimeout, clearTimeout } });
  t.after(() => Reflect.deleteProperty(globalThis, "window"));
  const events: string[] = [];
  function viewer(name: string) {
    return {
      getAppState: () => ({ shouldCacheIgnoreZoom: true }),
      updateScene(update: unknown) {
        assert.deepEqual(update, { appState: { shouldCacheIgnoreZoom: false }, captureUpdate: "NEVER" });
        events.push(name);
      },
    } as Parameters<typeof scheduleZoomRefresh>[0];
  }
  const teacher = viewer("teacher"), preview = viewer("preview"), room = viewer("room");
  scheduleZoomRefresh(teacher);
  scheduleZoomRefresh(preview, "preview");
  scheduleZoomRefresh(room);
  cancelZoomRefresh(room);
  t.mock.timers.tick(50);
  scheduleZoomRefresh(preview, "preview");
  t.mock.timers.tick(151);
  assert.deepEqual(events, []);
  t.mock.timers.tick(50);
  assert.deepEqual(events, ["preview"]);
  t.mock.timers.tick(100);
  assert.deepEqual(events, ["preview", "teacher"]);
});

test("only pending teacher work yields to edits and every deferral remains cancellable", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(globalThis, { window: { setTimeout, clearTimeout } });
  t.after(() => Reflect.deleteProperty(globalThis, "window"));
  let active = true;
  let cache = true;
  const updates: unknown[] = [];
  const teacher = {
    getAppState: () => ({ shouldCacheIgnoreZoom: cache }),
    updateScene(update: unknown) { updates.push(update); },
  } as Parameters<typeof scheduleZoomRefresh>[0];
  const zoom = () => scheduleZoomRefresh(teacher, "primary", () => active);
  zoom();
  t.mock.timers.tick(300);
  assert.equal(updates.length, 0);
  active = false;
  t.mock.timers.tick(80);
  assert.deepEqual(updates, [{ appState: { shouldCacheIgnoreZoom: false }, captureUpdate: "NEVER" }]);

  active = true;
  zoom();
  t.mock.timers.tick(300);
  zoom();
  t.mock.timers.tick(300);
  cancelZoomRefresh(teacher);
  t.mock.timers.tick(1000);
  assert.equal(updates.length, 1);

  zoom();
  t.mock.timers.tick(300);
  for (let i = 0; i < 4; i++) t.mock.timers.tick(80);
  assert.equal(updates.length, 2, "a held pointer cannot postpone final quality indefinitely");
  zoom();
  t.mock.timers.tick(300);
  cache = false;
  t.mock.timers.tick(80);
  assert.equal(updates.length, 2, "a completed native refresh needs no second pass");
});
