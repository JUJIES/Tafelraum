import assert from "node:assert/strict";
import test from "node:test";
import { toolbarOverflowState, toolbarScrollDistance, toolbarWindow } from "./toolbar-overflow.ts";

test("shows no controls when every toolbar item fits", () => {
  assert.deepEqual(toolbarOverflowState({ clientSize: 640, scrollOffset: 0, scrollSize: 640 }), {
    backward: false,
    forward: false,
  });
});

test("offers only directions that still contain hidden tools", () => {
  assert.deepEqual(toolbarOverflowState({ clientSize: 400, scrollOffset: 0, scrollSize: 900 }), {
    backward: false,
    forward: true,
  });
  assert.deepEqual(toolbarOverflowState({ clientSize: 400, scrollOffset: 250, scrollSize: 900 }), {
    backward: true,
    forward: true,
  });
  assert.deepEqual(toolbarOverflowState({ clientSize: 400, scrollOffset: 500, scrollSize: 900 }), {
    backward: true,
    forward: false,
  });
});

test("scrolls by a useful portion while retaining a full touch target minimum", () => {
  assert.equal(toolbarScrollDistance(400), 384);
  assert.equal(toolbarScrollDistance(50), 48);
});

test("removes both pagers when the dock recovers enough space for every icon", () => {
  assert.deepEqual(toolbarOverflowState({clientSize: 600, reserved: 96, scrollSize: 680, scrollOffset: 80}),
    {backward: false, forward: false});
});

test("paged strips end on a whole button in both orientations", () => {
  assert.equal(toolbarWindow(828, 15, false), 0);
  assert.equal(toolbarWindow(827, 15, false), 624);
  assert.equal(toolbarWindow(612, 15, false), 384);
  assert.equal(toolbarWindow(202, 16, true), 48);
});
