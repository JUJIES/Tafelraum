import assert from "node:assert/strict";
import test from "node:test";
import { isPlainBasicShape } from "./canvas-double-click.ts";
import { rememberImageCover } from "./image-cover.ts";
import { shapeBackgroundColor, shapeBorderPatch, shapeTextColor, shapeStrokeColor } from "./shape-colors.ts";

test("keeps empty shapes transparent", () => {
  assert.equal(shapeBackgroundColor("empty", "#5a9fc5"), "transparent");
});

test("uses a real alpha tint for translucent shapes", () => {
  assert.equal(shapeBackgroundColor("translucent", "#5a9fc5"), "rgba(90, 159, 197, 0.24)");
});

test("uses the selected color directly for solid shapes", () => {
  assert.equal(shapeBackgroundColor("solid", "#5a9fc5"), "#5a9fc5");
});

test("uses dark text on the light canvas and on the standard solid shape colors", () => {
  assert.equal(shapeTextColor("empty", "#5a9fc5", "#f4f3ef"), "#111111");
  assert.equal(shapeTextColor("solid", "#5a9fc5", "#f4f3ef"), "#111111");
});

test("uses light text on dark canvas or a dark solid shape", () => {
  assert.equal(shapeTextColor("translucent", "#5a9fc5", "#1c222b"), "#fffdf8");
  assert.equal(shapeTextColor("solid", "#111111", "#f4f3ef"), "#fffdf8");
});

test("only explicit solid borders darken the base colour", () => {
  assert.equal(shapeStrokeColor("empty", "#5b9878", 7), "#5b9878");
  assert.equal(shapeStrokeColor("translucent", "#5b9878", 7), "#5b9878");
  assert.equal(shapeStrokeColor("solid", "#5b9878"), "#5b9878");
  assert.equal(shapeStrokeColor("solid", "#5b9878", 7), "#385e4a");
});

test("remembering a cover keeps ordinary shapes editable without admitting special materials", () => {
  for (const type of ["rectangle", "diamond", "ellipse"]) {
    const customData = rememberImageCover(undefined, { x: 0, y: 0, width: 1, height: 1 }, "left");
    assert.ok(isPlainBasicShape({ type, customData }));
    assert.ok(!isPlainBasicShape({ type, customData: { ...customData, role: "image-cover" } }));
  }
});

test("width changes preserve custom colours and removing a border restores the fill tone", () => {
  const shape = { strokeColor: "#223344", backgroundColor: "#fefefe" };
  assert.deepEqual(shapeBorderPatch(shape, "solid", 4), { strokeColor: "#223344", strokeWidth: 4 });
  assert.deepEqual(shapeBorderPatch(shape, "solid", undefined), { strokeColor: "#fefefe", strokeWidth: 2 });
  assert.deepEqual(shapeBorderPatch({ ...shape, strokeColor: "#fefefe" }, "solid", 1),
    { strokeColor: "#9d9d9d", strokeWidth: 1 });
});
