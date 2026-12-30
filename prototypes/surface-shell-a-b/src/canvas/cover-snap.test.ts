import test from "node:test";
import assert from "node:assert/strict";
import { snapCover } from "./cover-snap.ts";
const all = { x: 0, y: 0, width: 1, height: 1 };
test("short text opens only after crossing the last five percent, independently of grip width", () => {
  assert.equal(snapCover(all, "west", 0.94, 0, 0.4, 0.4).open, false);
  assert.equal(snapCover(all, "west", 0.96, 0, 0.4, 0.4).open, true);
});
test("restoring either edge snaps closed and moving stays independent", () => {
  const partial = { x: 0.4, y: 0, width: 0.6, height: 0.6 };
  assert.deepEqual(snapCover(partial, "south-west", -0.37, 0.38, 0.1, 0.1).rect, all);
  assert.equal(snapCover(partial, "move", 1, 0.5, 0.1, 0.1).open, false);
});
test("a small preconfigured region retains its position when opened", () => {
  const partial = { x: 0.3, y: 0.1, width: 0.4, height: 0.3 };
  assert.equal(snapCover(partial, "east", -0.39, 0, 0.1, 0.1).open, true);
  assert.equal(snapCover(partial, "south", 0, -0.27, 0.1, 0.1).open, false);
});
