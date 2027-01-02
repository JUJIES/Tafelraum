import assert from "node:assert/strict";
import test from "node:test";
import { needsExactRectangleShadow, rectangleShadowRadius, shapeRadius } from "./shape-geometry.ts";

test("native corner rules respect old shapes, explicit radii and small edges", () => {
  assert.equal(shapeRadius(300, null), 0);
  assert.equal(shapeRadius(300, { type: 1 }), 75);
  assert.equal(shapeRadius(300, { type: 2 }), 75);
  assert.equal(shapeRadius(300, { type: 3 }), 32);
  assert.equal(shapeRadius(300, { type: 3, value: 48 }), 48);
  assert.equal(shapeRadius(90, { type: 3, value: 48 }), 22.5);
});

test("CSS shadow and quadratic corner meet on the diagonal", () => {
  const radius = rectangleShadowRadius(120, 90, { type: 3 });
  assert.ok(Math.abs(radius * (1 - Math.SQRT1_2) - 22.5 / 4) < 1e-10);
});

test("switches to the engine mask before the arc approximation can leave a visible gap", () => {
  const ratio = rectangleShadowRadius(400, 400, { type: 3, value: 1 });
  for (let step = 0; step <= 1000; step++) {
    const t = step / 1000;
    const dx = Math.max(0, ratio - t * t);
    const dy = Math.max(0, ratio - (1 - t) ** 2);
    assert.ok((ratio - Math.hypot(dx, dy)) * 32 / ratio < 0.5);
  }
  assert.equal(needsExactRectangleShadow(32), false);
  assert.equal(needsExactRectangleShadow(33), true);
  assert.equal(needsExactRectangleShadow(rectangleShadowRadius(300, 240, {type:3, value:48}) * 12), true);
});
