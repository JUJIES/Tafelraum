import assert from "node:assert/strict";
import test from "node:test";
import { canGroupRectangles, rectangleShadowTransform, retainShadowGroup } from "./rectangle-shadow-transform.ts";
import type { ShapeShadowFrame } from "./canvas-element-frames";

const base: ShapeShadowFrame[] = Array.from({length: 240}, (_, i) => ({
  elementId: "box-" + i, fillColor: "#fff", shapeType: "rectangle", strokeWidth: 2, width: 21, height: 23, opacity: .8,
  origin: { x: 3980, y: -3017 }, angle: i * .013, centerX: i * 2.4, centerY: i + .72,
  cornerRadius: 2, viewportWidth: 1024, viewportHeight: 760,
}));
const zoomed = base.map(frame => ({
  ...frame, origin: { x: 26, y: -8 }, centerX: 1.24 * frame.centerX - 40,
  centerY: 1.24 * frame.centerY + 45, width: frame.width * 1.24, height: frame.height * 1.24,
  cornerRadius: frame.cornerRadius * 1.24,
}));

test("the joint shadow transform preserves every center across origin rebasing", () => {
  const projection = rectangleShadowTransform(base, zoomed);
  assert.ok(projection);
  const { x, y, scale } = projection;
  base.forEach((frame, i) => {
    assert.ok(Math.abs((frame.centerX - frame.origin.x) * scale + x - zoomed[i].centerX) < 1e-8);
    assert.ok(Math.abs((frame.centerY - frame.origin.y) * scale + y - zoomed[i].centerY) < 1e-8);
  });
});

test("rebuild instead of transforming changed, clipped, reordered or replaced shadows", () => {
  assert.equal(canGroupRectangles(base.slice(0, 10)), false);
  assert.equal(rectangleShadowTransform(base, zoomed.slice(1)), null);
  for (const change of [{ centerX: 51 }, { height: 60 }, { angle: 3 }, { opacity: .2 },
    { elementId: "new" }, { cornerRadius: 4 }, { shapeType: "ellipse" as const }]) {
    const next = zoomed.slice();
    next[75] = { ...next[75], ...change };
    assert.equal(rectangleShadowTransform(base, next), null);
  }
  assert.equal(rectangleShadowTransform(base, zoomed.slice().reverse()), null);
  assert.equal(rectangleShadowTransform(base, zoomed.map(frame => ({...frame,width:144}))), null);
});

test("a fractional pan translates the entire layer without scaling blur or accepting an edit", () => {
  const shifted = base.map(frame => ({
    ...frame, origin: { x: 0, y: 1 }, centerX: frame.centerX - 3.25, centerY: frame.centerY + 1.75,
  }));
  const move = rectangleShadowTransform(base, shifted, "pan");
  assert.ok(move);
  assert.equal(move.scale, 1);
  base.forEach((frame, i) => {
    assert.ok(Math.abs(frame.centerX - frame.origin.x + move.x - shifted[i].centerX) < 1e-8);
    assert.ok(Math.abs(frame.centerY - frame.origin.y + move.y - shifted[i].centerY) < 1e-8);
  });
  assert.equal(rectangleShadowTransform(base, zoomed, "pan"), null);
  shifted[100].centerY += 1;
  assert.equal(rectangleShadowTransform(base, shifted, "pan"), null);
});

test("only previously mounted rectangles can stay in the outer margin", () => {
  const edge = zoomed.map((frame, i) => ({ ...frame, retainOnly: i >= 200 }));
  const incoming = { ...edge[220], elementId: "outside" };
  const full = [...edge, incoming];
  assert.deepEqual(retainShadowGroup([], full), edge.slice(0, 200));
  assert.deepEqual(retainShadowGroup(base.slice(100), full), edge.slice(0, 200));
  const retained = retainShadowGroup(base, full);
  assert.deepEqual(retained, edge);
  assert.ok(rectangleShadowTransform(base, retained));
  assert.equal(retainShadowGroup(base, zoomed), zoomed);
  // A deleted box is absent from the outer projection too.
  assert.deepEqual(retainShadowGroup(base, full.slice(1)), edge.slice(1));
  assert.equal(rectangleShadowTransform(base, retainShadowGroup(base, full.slice(1))), null);
  const mixed = base.map((frame, i) => i ? frame : { ...frame, shapeType: "diamond" as const });
  assert.deepEqual(retainShadowGroup(mixed, full), edge.slice(0, 200));
});

test("a zoom may omit a distant projected box but never a visible one or a changed mask", () => {
  const distant = {...base[0], elementId:"gone", centerX: -450};
  const projected = rectangleShadowTransform([distant, ...base], zoomed);
  assert.deepEqual(projected, rectangleShadowTransform(base, zoomed));
  assert.equal(rectangleShadowTransform([{...distant,centerX:20}, ...base],zoomed), null);
  const next = zoomed.slice();
  next[50] = {...next[50],mask:{path:{} as Path2D,zoom:1.24,roundness:null}};
  assert.equal(rectangleShadowTransform(base,next), null);
  assert.equal(rectangleShadowTransform([distant, ...base], base,"pan"), null);
});
