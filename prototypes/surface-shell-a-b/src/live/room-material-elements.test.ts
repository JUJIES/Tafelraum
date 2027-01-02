import test from "node:test";
import assert from "node:assert/strict";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { roomMaterialElements } from "./room-material-elements.ts";
import { imageAnnotationGroupId } from "../canvas/image-annotation-selection.ts";

test("material view ignores unrelated bound rollers but retains free masks and annotations", () => {
  const elements = [
    { id: "page", groupIds: [] },
    { id: "note-roller", groupIds: [], customData: { role: "image-cover", imageId: "note", roller: 1 } },
    { id: "note", groupIds: [imageAnnotationGroupId("page")] },
    { id: "bound", groupIds: [], customData: { role: "image-cover", imageId: "page" } },
    { id: "free", groupIds: [], customData: { role: "image-cover", freeFrame: {} } },
    { id: "other", groupIds: [], customData: { role: "image-cover", imageId: "adjacent" } },
  ] as unknown as ExcalidrawElement[];
  assert.deepEqual(roomMaterialElements(elements, "page"), elements.slice(0, 5));
  assert.equal(roomMaterialElements(elements), elements);
});
