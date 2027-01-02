import { type ImageGeometry, freeTabGeometry, forgetImageCover, recallImageCover, imageCoverMemoryKey } from "./image-cover.ts";
import { canvasCoverGroupId } from "./canvas-cover-target.ts";

function validFrame(value: unknown): value is ImageGeometry {
  if (!value || typeof value !== "object") return false;
  const frame = value as Partial<ImageGeometry>;
  return [frame.x, frame.y, frame.width, frame.height, frame.angle].every(Number.isFinite);
}

// Discard the old sheet, never its owner or its annotation bindings.
// Run after undoing transient eraser state and before rebuilding groups.
export function withoutRetiredCovers<
  T extends { groupIds: readonly string[]; customData?: Record<string, unknown> | null },
>(scene: readonly T[]): readonly T[] {
  const obsolete = new Set<string>();
  const live = new Set<string>();
  const retained = scene.filter((e) => {
    const d = e.customData;
    if (d?.role !== "image-cover" && d?.role !== "free-tab") return true;
    if (typeof d.imageId === "string") (d.roller === 1 ? live : obsolete).add(canvasCoverGroupId(d.imageId));
    return d.roller === 1;
  });
  for (const id of live) obsolete.delete(id);
  return retained.map((e) => {
    // Older tabs kept the last cloth rectangle and its arbitrary endpoint.
    // Normalize once using the last visible mount, before native moves begin.
    const d = e.customData;
    if (d?.role === "free-tab" && d.roller === 1 && validFrame(d.freeFrame) && d.coverRect) {
      const {coverRect, ...customData} = d;
      return {...e, ...freeTabGeometry(d.freeFrame), customData};
    }
    const groupIds = (e.groupIds ?? []).filter((id) => !obsolete.has(id));
    const memory = e.customData?.[imageCoverMemoryKey];
    const remove = memory && !recallImageCover({ customData: e.customData ?? undefined })?.roller;
    return remove || groupIds.length !== (e.groupIds?.length ?? 0)
      ? { ...e, groupIds, customData: remove ? forgetImageCover(e.customData) : e.customData }
      : e;
  });
}
