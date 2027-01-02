import assert from "node:assert/strict";
import test from "node:test";
import type { ShapeShadowFrame } from "./canvas-element-frames";
import { sameShadowPaint, shadowPaint } from "./shape-shadow-cache.ts";

const back: ShapeShadowFrame = {
  elementId: "back", shapeType: "rectangle", width: 140, height: 100, angle: 0,
  centerX: 400, centerY: 300, viewportWidth: 1200, viewportHeight: 800, origin: { x: 0, y: 0 },
  opacity: 1, fillColor: "#aabbcc", strokeWidth: 4, cornerRadius: 16,
};
const front = { ...back, elementId: "front", centerX: 490 };
const move = (f: ShapeShadowFrame) => ({ ...f, centerX: f.centerX + 4.7, centerY: f.centerY - 0.32 });

test("a shared translation reuses the painted mask only within the same raster", () => {
  const painted = shadowPaint(back, [front])!;
  const next = shadowPaint(move(back), [move(front)])!;
  assert.ok(sameShadowPaint(painted, next));
  assert.ok(!sameShadowPaint(null, next));
  assert.ok(!sameShadowPaint(painted, { ...next, x: next.x + 192 }));
  assert.ok(!sameShadowPaint(painted, { ...next, raster: { ...next.raster, scale: .75 } }));
  assert.ok(!sameShadowPaint(painted, shadowPaint({ ...back, angle: .3 }, [front])!));
  assert.ok(!sameShadowPaint(painted, shadowPaint(back)!));
});

test("changes to an occluder invalidate a painted cutout", () => {
  const painted = shadowPaint(back, [front])!;
  for (const change of [
    { centerX: 490.01 }, { centerY: 301 }, { angle: .1 }, { fillColor: "#aabbcc44" },
    { opacity: .7 }, { width: 141 }, { cornerRadius: 17 }, { strokeWidth: 5 }, { elementId: "other" },
  ]) assert.ok(!sameShadowPaint(painted, shadowPaint(back, [{ ...front, ...change }])!));
  const mask = { path: {} as Path2D, zoom: 1, roundness: null };
  const exact = shadowPaint(back, [{ ...front, mask }])!;
  for (const change of [{ zoom: 2 }, { path: {} as Path2D }]) {
    assert.ok(!sameShadowPaint(exact, shadowPaint(back, [{ ...front, mask: { ...mask, ...change } }])!));
  }
});

test("only a solid interior covering the complete padded shadow can suppress it", () => {
  const cover = { ...back, elementId: "cover", width: 600, height: 400 };
  assert.equal(shadowPaint(back, [cover]), null);
  for (const change of [
    { fillColor: "#aabbcc88" }, { opacity: .9 }, { width: 220 }, { angle: .7 },
    { shapeType: "ellipse" as const }, { centerX: 565, centerY: 390 },
  ]) assert.ok(shadowPaint(back, [{ ...cover, ...change }]));
});

test("zoom clips only behind a solid spanning edge and keeps the original sampling grid", () => {
  const box = { ...back, viewportWidth: 1450, centerX: 950, centerY: 400, width: 1800, height: 1400 };
  const wall = { ...front, centerX: 1200, centerY: 400, width: 1600, height: 2000 };
  const hidden = { ...front, centerX: 620 };
  const pan = shadowPaint(box, [wall, hidden])!;
  const zoom = shadowPaint(box, [wall, hidden], true)!;
  assert.ok(zoom.raster.width < pan.raster.width);
  assert.equal(zoom.raster.scale, pan.raster.scale);
  assert.ok(Number.isInteger((zoom.y - pan.y) * zoom.raster.scale));
  assert.deepEqual(zoom.above, [wall]);
  assert.ok(!sameShadowPaint(zoom, pan));
  for (const change of [
    { opacity: .8 }, { fillColor: "#ffffff66" }, { angle: .01 },
    { height: 810 }, { shapeType: "ellipse" as const },
  ]) {
    const partial = shadowPaint(box, [{ ...wall, ...change }, hidden], true)!;
    assert.equal(partial.above?.length, 2);
    assert.ok(partial.raster.width > zoom.raster.width);
  }
});

test("clipping works from all four sides without cutting through corners", () => {
  const box = { ...back, viewportWidth: 1450, centerX: 600, centerY: 400, width: 1500, height: 1200 };
  const full = shadowPaint(box, [front], true)!;
  for (const sign of [-1, 1]) {
    const wall = { ...front, width: 3600, height: 3600 };
    const vertical = shadowPaint(box, [{ ...wall, centerX: 600 + sign * 1800, centerY: 400 }], true)!;
    const horizontal = shadowPaint(box, [{ ...wall, centerY: 400 + sign * 1800, centerX: 600 }], true)!;
    assert.ok(vertical.raster.width < full.raster.width);
    assert.ok(horizontal.raster.height < full.raster.height);
    assert.equal(vertical.x > full.x, sign < 0);
    assert.equal(horizontal.y > full.y, sign < 0);
  }
});

test("fractional CSS sampling preserves the exact pan grid throughout zoom", () => {
  const box = { ...back, centerX: 550, centerY: 400, width: 1050, height: 700 };
  const wall = { ...front, centerX: 1200, centerY: 400, width: 1600, height: 2000 };
  const pan = shadowPaint(box, [wall])!;
  assert.ok(!Number.isInteger(32 / pan.raster.scale));
  assert.deepEqual(shadowPaint(box, [wall], true), pan);
});

test("an aligned 32-pixel block can be trimmed even at fractional density", () => {
  const box = { ...back, centerX: 950, centerY: 400, width: 1800, height: 1400 };
  const wall = { ...front, centerX: 1200, centerY: 400, width: 1600, height: 2000 };
  const pan = shadowPaint(box, [wall])!;
  const zoom = shadowPaint(box, [wall], true)!;
  assert.ok(!Number.isInteger(1 / pan.raster.scale));
  assert.ok(zoom.raster.width < pan.raster.width);
  assert.ok(Number.isInteger((pan.raster.width - zoom.raster.width) / zoom.raster.scale));
});
