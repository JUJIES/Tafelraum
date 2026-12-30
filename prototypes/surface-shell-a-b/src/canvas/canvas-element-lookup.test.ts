import assert from "node:assert/strict";
import test from "node:test";
import { createCanvasElementLookup } from "./canvas-element-lookup.ts";
import { readCanvasSelection } from "./image-annotation-selection.ts";

test("empty selection preserves group state without reading scene IDs", () => {
  const elements = [{ get id(): string { throw new Error("unnecessary scene access"); } }];
  const selection = readCanvasSelection(elements, {
    selectedElementIds: {},
    selectedGroupIds: { active: true, stale: false },
  });
  assert.deepEqual(selection, { selectedElements: [], selectedGroupIds: ["active"] });
});

test("nonempty selection respects scene order, false keys and deletions", () => {
  const first = { id: "first" }, second = { id: "second" };
  const selection = readCanvasSelection([first, { id: "stale" }, { id: "removed", isDeleted: true }, second], {
    selectedElementIds: { second: true, first: true, stale: false, removed: true },
    selectedGroupIds: {},
  });
  assert.deepEqual(selection.selectedElements, [first, second]);
});

test("a change indexes only on demand and a later change sees in-place replacement", () => {
  let reads = 0;
  const original = { get id() { reads++; return "sheet"; } };
  const elements = [original, { id: "note" }];
  const getElementsById = createCanvasElementLookup(elements);
  assert.equal(reads, 0);
  assert.equal(getElementsById().get("sheet"), original);
  assert.equal(getElementsById().get("note"), elements[1]);
  assert.equal(reads, 1);

  const replacement = { id: "sheet" };
  elements.splice(0, elements.length, replacement);
  const updated = createCanvasElementLookup(elements);
  assert.equal(updated().get("sheet"), replacement);
  assert.equal(updated().has("note"), false);
});
