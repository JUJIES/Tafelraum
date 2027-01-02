import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { imageAnnotationGroupId } from "../canvas/image-annotation-selection.ts";
import { imageCoverTarget } from "../canvas/image-cover.ts";

export const isFreeCover = (e: ExcalidrawElement) => e.customData?.role === "image-cover" && !!e.customData.freeFrame;

// Room projection and queued ink edits must agree about which mounted rollers
// belong to the presented material. Free covers are clipped separately.
export function roomMaterialElements(source: readonly ExcalidrawElement[], materialId?: string) {
  if (!materialId) return source;
  const groupId = imageAnnotationGroupId(materialId);
  // A note owns its roller even when the note itself belongs to a page.
  const owners = new Set([materialId]);
  for (const e of source) if (!e.isDeleted && e.groupIds.includes(groupId)) owners.add(e.id);
  return source.filter(e => {
    const target = imageCoverTarget(e);
    return owners.has(e.id) || isFreeCover(e) || (target !== undefined && owners.has(target));
  });
}
