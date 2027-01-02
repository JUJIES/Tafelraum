import assert from "node:assert/strict";
import test from "node:test";
import { isPlainBasicShape } from "./canvas-double-click.ts";
import { rememberImageCover } from "./image-cover.ts";
import { getShapeBorder, getShapeColor, getShapeFillMode, shapeBackgroundColor, shapeBorderColors, shapeBorderPatch, shapeColorOptions, shapePaint, shapeStylePatch, shapeTextColor, shapeStrokeColor } from "./shape-colors.ts";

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

test("every independent outline survives a change of width, fill and native scene round-trip", () => {
  for (const {value: color} of shapeColorOptions) {
    for (const {value: stroke} of shapeBorderColors) {
      const first = shapePaint("solid", color, {width: 2, color: stroke});
      const wide = {...first, ...shapeStylePatch(first, {border:{width:7, color:stroke}})};
      assert.deepEqual(wide, {backgroundColor:color, strokeColor:stroke, strokeWidth:7});
      for (const fillMode of ["empty", "solid", "translucent"] as const) {
        const saved = JSON.parse(JSON.stringify({...wide, ...shapeStylePatch(wide, {fillMode})}));
        assert.equal(getShapeColor(saved), color);
        assert.equal(getShapeFillMode(saved), fillMode);
        assert.deepEqual(getShapeBorder(saved), {width:7, color:stroke});
        assert.equal(saved.strokeColor, stroke);
        assert.equal(saved.strokeWidth, 7);
        assert.ok(!("customData" in saved));
        const restored = {...saved, ...shapeStylePatch(saved, {fillMode:"solid"})};
        assert.equal(restored.backgroundColor, color);
        assert.equal(restored.strokeColor, stroke);
      }
    }
  }
});

test("automatic follows the base fill, removing the border restores the legacy edge", () => {
  const box = shapePaint("solid", "#5b9878", {width:4, color:"#903e4d"});
  const updated = {...box, ...shapeStylePatch(box, {color:"#5a9fc5"})};
  assert.equal(updated.strokeColor, "#903e4d");
  const auto = {...updated, ...shapeStylePatch(updated, {border:{width:4}})};
  assert.deepEqual(getShapeBorder(auto), {width:4});
  assert.equal(auto.strokeColor, shapeStrokeColor("solid", "#5a9fc5", 4));
  const none = {...auto, ...shapeStylePatch(auto, {border:{}})};
  assert.equal(none.strokeWidth, 2);
  assert.equal(none.strokeColor, none.backgroundColor);
  assert.deepEqual(getShapeBorder(none), {});
  assert.equal(shapeStylePatch(none, {color:"#c56f69"}).strokeColor, "#c56f69");
});

test("empty shapes stay selectable by the outline and retain the original fill through a colour override", () => {
  const empty = shapePaint("empty", "#5a9fc5");
  const frame = {...empty, ...shapeStylePatch(empty, {border:{width:2, color:"#244f80"}})};
  assert.equal(frame.backgroundColor, "#5a9fc500");
  const normal = {...frame, ...shapeStylePatch(frame, {border:{width:2}})};
  assert.deepEqual(normal, empty);
  const primary = {...frame, ...shapeStylePatch(frame, {color:"#5b9878"})};
  assert.equal(primary.strokeColor, "#5b9878");
  assert.equal(primary.backgroundColor, "transparent");
});

test("editing imported border colours preserves arbitrary native fill values", () => {
  const original = {strokeWidth:1,strokeColor:"#91808d",backgroundColor:"rgb(144, 18, 30)"};
  const frame = {...original, ...shapeStylePatch(original, {border:{width:1, color:"#ffffff"}})};
  assert.deepEqual(frame,{...original, strokeColor:"#ffffff"});
  assert.equal(getShapeColor({backgroundColor:"rgba(98, 177, 230, 0.24)", strokeColor:"#112233"}), "#5a9fc5");
});
