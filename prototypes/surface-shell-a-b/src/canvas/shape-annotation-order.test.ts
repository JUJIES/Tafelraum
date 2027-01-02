import assert from "node:assert/strict";
import test from "node:test";
import { shapeAnnotationGroupId } from "./image-annotation-selection.ts";
import { orderShapeAnnotations } from "./shape-annotation-order.ts";

const owners = new Set(["back", "front"]);
const shape = (id: string, index: string) => ({
  id, index, type: "rectangle", groupIds: [shapeAnnotationGroupId(id)],
});
const back = shape("back", "a0");
const front = { ...shape("front", "a1"), type: "ellipse" };
const stroke = { ...back, type: "freedraw", id: "ink", index: "a2" };
const marker = { ...stroke, type: "line", id: "marker", index: "a3", customData: { role: "marker-ribbon" } };
const label = { ...stroke, type: "text", id: "label", index: "a4", containerId: back.id };

test("appended strokes follow the owning shape and its label, below the next shape", () => {
  const other = { ...stroke, id: "other", groupIds: front.groupIds, index: "a5" };
  const ordered = orderShapeAnnotations([back, front, stroke, marker, label, other], owners);
  assert.deepEqual(ordered.map(e => e.id), ["back", "label", "ink", "marker", "front", "other"]);
  assert.equal(ordered[2].index, null);
  assert.equal(stroke.index, "a2");
  assert.equal(ordered[4], front);
  assert.equal(orderShapeAnnotations(ordered, owners), ordered);
});

test("reordered shapes keep their own ink and leave covers above it", () => {
  const cover = { ...back, id: "cover", customData: { role: "image-cover" } };
  const ordered = orderShapeAnnotations([front, stroke, back, cover, marker], owners);
  assert.deepEqual(ordered.map(e => e.id), ["front", "back", "ink", "marker", "cover"]);
});

test("free, orphaned, deleted and material ink never acquire a shape by position", () => {
  const elements = [back, front, { ...stroke, groupIds: [] }, { ...stroke, isDeleted: true },
    { ...stroke, groupIds: [shapeAnnotationGroupId("missing")] },
    { ...stroke, groupIds: ["tafelraum-image-annotations:sheet"] }];
  assert.equal(orderShapeAnnotations(elements, owners), elements);
  const local = [back, stroke, marker, front];
  assert.equal(orderShapeAnnotations(local, owners), local);
});
