import { freeCoverFrame } from "./image-cover.ts";
import { rollerFinish } from "./roller-material.ts";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { coverPolygonBounds } from "./cover-sweep-geometry.ts";
export function jadeAnchor(
  e: ExcalidrawElement,
  scene: readonly ExcalidrawElement[],
  knownTarget?: ExcalidrawElement,
  materialView = false,
) {
  const target = (materialView ? e.customData!.freeFrame : freeCoverFrame(e)) ?? knownTarget ?? scene.find((t) => t.id === e.customData!.imageId);
  const poly = e.type === "line" ? coverPolygonBounds(e.points) : null;
  const dx = target ? target.x + target.width / 2 - e.x - (poly?.x ?? 0) - e.width / 2 : 0;
  const dy = target ? target.y + target.height / 2 - e.y - (poly?.y ?? 0) - e.height / 2 : 0;
  const width = Math.max(e.width, target?.width ?? 0),
    height = Math.max(e.height, target?.height ?? 0);
  const r = e.customData!.coverRect,
    full = !r || (r.width === 1 && r.height === 1);
  const shape =
    target?.type === "ellipse" ? ("ellipse" as const) : target?.type === "diamond" ? ("diamond" as const) : null;
  const outset =
    shape === "diamond" && full
      ? (width - target.width) * 0.5 * (Math.hypot(width, height) / Math.min(width, height) - 1)
      : 0;
  const value = Math.sin((target?.seed ?? e.seed ?? 1) * 1.324718) * 43758.5453;
  const variant = Math.floor((value - Math.floor(value)) * 65536);
  return {
    variant,
    ...(e.customData!.roller === 1 ? { roller: true, finish: rollerFinish(e.customData!.finish) } : {}),
    ...(materialView && e.customData!.freeFrame && e.customData!.roller === 1 && r
      ? {
          clippedLength:
            e.customData!.coverEdge === "left" || e.customData!.coverEdge === "right"
              ? width * r.width
              : height * r.height,
        }
      : {}),
    free: !!e.customData!.freeFrame,
    shape,
    full,
    outset,
    width,
    height,
    left: (e.width - width) / 2 + dx * Math.cos(e.angle) + dy * Math.sin(e.angle),
    top: (e.height - height) / 2 + dy * Math.cos(e.angle) - dx * Math.sin(e.angle),
    direction: e.customData!.coverEdge,
  };
}
