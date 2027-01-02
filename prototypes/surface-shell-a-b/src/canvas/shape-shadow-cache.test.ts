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
