import test from "node:test";
import assert from "node:assert/strict";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { freeTabGeometry } from "./image-cover.ts";
import { overlapsRoller, coveredPath, rollerInkLimit, rollerShields } from "./roller-ink.ts";
import { withTemporaryEraserState, withoutTemporaryEraserState } from "./eraser-policy.ts";

const frame = { x: -100, y: -70, width: 200, height: 140, angle: Math.PI / 5 };
function mask(edge: string, open = false) {
  return {
    ...(open ? freeTabGeometry(frame) : frame),
    customData: { role: open ? "free-tab" : "image-cover", roller: 1, freeFrame: frame, coverEdge: edge },
  } as unknown as ExcalidrawElement;
}

test("a single fast sample hits a rotated roller from every direction", () => {
  for (const edge of ["left", "right", "top", "bottom"]) {
    const shields = rollerShields([mask(edge)]);
    assert.equal(shields.length, 1);
    const t = rollerInkLimit(shields, [-400, 0], { x: 400, y: 0 }, 4);
    assert.ok(t > 0 && t < 0.5);
    assert.ok(rollerInkLimit(shields, [-400, 0], { x: 400, y: 0 }, 30) < t);
    assert.equal(rollerInkLimit(shields, [-400, 300], { x: 400, y: 300 }, 4), 1);
    const line = { type: "line", x: -400, y: 0, width: 800, height: 0, angle: 0, strokeWidth: 4 };
    assert.equal(
      coveredPath(shields, line, [
        [0, 0],
        [800, 0],
      ]),
      true,
    );
    assert.equal(
      coveredPath(shields, { ...line, width: 800 * t }, [
        [0, 0],
        [800 * t, 0],
      ]),
      false,
    );
  }
});

test("a retracted free roller protects only its visible shaft", () => {
  const shields = rollerShields([mask("top", true)]);
  const x = Math.sin(frame.angle) * 70,
    y = -Math.cos(frame.angle) * 70;
  assert.equal(rollerInkLimit(shields, [x, y], { x, y }, 2), 0);
  assert.equal(rollerInkLimit(shields, [0, 0], { x: 0, y: 0 }, 2), 1);
  assert.deepEqual(rollerShields([mask("top", true)], {}), []);
});

test("eraser never propagates to nested groups and canonical ink survives a protection change", () => {
  const ink = {
    id: "ink",
    type: "freedraw",
    locked: false,
    groupIds: ["inner", "tafelraum-canvas-cover:a", "outer"],
    customData: null,
  };
  const guarded = withTemporaryEraserState([ink], new Set(["ink"]));
  assert.deepEqual(guarded[0].groupIds, []);
  assert.equal(guarded[0].locked, true);
  assert.deepEqual(withoutTemporaryEraserState(guarded), [ink]);
  const revealed = withTemporaryEraserState(guarded, new Set());
  assert.equal(revealed[0].locked, false);
  assert.deepEqual(revealed[0].groupIds, []);
  assert.deepEqual(withoutTemporaryEraserState(revealed), [ink]);
});

test("broad phase preserves rotated hits, negative points and brush width", () => {
  const shields = rollerShields([mask("top")]);
  const path = {type:"line", x:350, y:0, width:0, height:0, angle:Math.PI/2, strokeWidth:6};
  assert.ok(coveredPath(shields,path,[[0,0],[0,20],[0,350],[0,550]]));
  assert.ok(coveredPath(shields,{...path,x:-350},[[0,0],[0,-20],[0,-350],[0,-550]]));
  assert.ok(!coveredPath(shields,path,[[0,0],[0,20],[0,30],[0,55]]));
});

test("a partially hidden note cannot disclose its full text, including rotated cloth", () => {
  const shields = rollerShields([mask("bottom")]);
  assert.ok(overlapsRoller(shields, {x: 60,y: 0,width: 400,height: 40,angle:0}));
  assert.ok(!overlapsRoller(shields, {x: 300,y: 200,width: 400,height: 40,angle:0}));
});
