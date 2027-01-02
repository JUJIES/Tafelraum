import test from "node:test";
import assert from "node:assert/strict";
import { cordTravel, rollerAxis } from "./roller-motion.ts";
import { rollerFinish } from "./roller-material.ts";

test("the cord must clear the eyelet before pulling from below or the side", () => {
  const up = rollerAxis("bottom", 0);
  assert.equal(cordTravel(up, 36, 0, -24, 0).travel, 0);
  assert.equal(cordTravel(up, 36, 0, -60, 0).travel, 23);
  const side = rollerAxis("left", 0);
  assert.equal(cordTravel(side, 36, 4, 36, 0).travel, 0);
  assert.equal(cordTravel(side, 36, 44, 0, 0).travel, 7);
  assert.equal(cordTravel(side, 36, 25, 0, 7).travel, 7);
  assert.equal(cordTravel(side, 36, -40, 0, 7).travel, -3);
});

test("rotated pulls and stored finishes use bounded local values", () => {
  const rotated = rollerAxis("right", Math.PI / 2);
  assert.ok(Math.abs(rotated.x) < 1e-8);
  assert.equal(rotated.y, -1);
  assert.deepEqual(rollerFinish({ color: 99, fabric: -1 }), { color: 0, fabric: 0 });
  assert.deepEqual(rollerFinish({ color: 3, fabric: 1 }), { color: 3, fabric: 1 });
});
