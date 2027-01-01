import assert from "node:assert/strict";
import test from "node:test";
import { diamondShadowPath, rectangleShadowRadius, shapeRadius } from "./shape-geometry.ts";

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

test("diamond corners use both snapped axes before zoom", () => {
  const sharp = diamondShadowPath(120, 90, null, 2);
  assert.match(sharp, /^M 122 0 L 240 92/);
  assert.ok(!sharp.includes("C"));
  const rounded = diamondShadowPath(120, 90, { type: 2 }, 2);
  assert.match(rounded, /^M 152.5 23 L 209.5 69 C 240 92 240 92 209.5 115/);
  assert.equal(rounded.match(/C/g)?.length, 4);
});
