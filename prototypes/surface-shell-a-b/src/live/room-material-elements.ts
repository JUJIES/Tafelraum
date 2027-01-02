import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { imageAnnotationGroupId } from "../canvas/image-annotation-selection.ts";
import { imageCoverBelongsTo } from "../canvas/image-cover.ts";

export const isFreeCover = (e: ExcalidrawElement) => e.customData?.role === "image-cover" && !!e.customData.freeFrame;

// Room projection and queued ink edits must agree about which mounted rollers
// belong to the presented material. Free covers are clipped separately.
export function roomMaterialElements(source: readonly ExcalidrawElement[], materialId?: string) {
  if (!materialId) return source;
  const groupId = imageAnnotationGroupId(materialId);
  return source.filter(e => e.id === materialId || isFreeCover(e)
    || e.groupIds.includes(groupId) || imageCoverBelongsTo(e, materialId));
}
