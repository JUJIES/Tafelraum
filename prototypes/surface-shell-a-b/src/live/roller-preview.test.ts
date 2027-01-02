import assert from "node:assert/strict";
import test from "node:test";
import { applyRollerPreview, onlyRollersMoved, type RollerPreview } from "./roller-preview.ts";

const scene = {
  generation: 1, revision: 3,
  elements: [{ id: "ink", type: "freedraw" },
    { id: "mask", type: "rectangle", x: 10, y: 20, width: 40, height: 20, angle: Math.PI / 2 }],
  rollerAnchors: { mask: { roller: true, direction: "bottom", width: 40, height: 80 } }
} as unknown as Parameters<typeof applyRollerPreview>[0];
const position = { id: "mask", x: 20, y: 10, width: 40, height: 40 };
const patch: RollerPreview = { type: "roller-preview", channel: "room", generation: 1, revision: 3, positions: [position] };

test("rotated bottom roller travels on its axis and preserves public ink by reference", () => {
  const extra = {...position, customData: {secret: true}};
  const next = applyRollerPreview(scene, {...patch, positions: [extra]});
  assert.ok(next);
  assert.equal(next.elements[0], scene.elements[0]);
  assert.deepEqual(next.elements[1], {...scene.elements[1], ...position});
  assert.equal(scene.elements[1].height, 20);
  assert.equal(onlyRollersMoved(scene.elements, next), true);
  assert.equal(onlyRollersMoved(structuredClone(scene.elements), next), false);
});

test("reject stale, clipped, foreign and off-axis roller previews as a unit", () => {
  for (const change of [{revision: 2}, {generation: 2}, {positions: [position,position]}, {positions: []}])
    assert.equal(applyRollerPreview(scene, {...patch, ...change}), null);
  for (const change of [{id: "ink"}, {id: "missing"}, {height: NaN}, {x: 21}, {width: 39}, {height: 81}])
    assert.equal(applyRollerPreview(scene, {...patch, positions: [{...position, ...change}]}), null);
  const clipped = structuredClone(scene);
  clipped.rollerAnchors!.mask.clippedLength = 12;
  assert.equal(applyRollerPreview(clipped, patch), null);
});
