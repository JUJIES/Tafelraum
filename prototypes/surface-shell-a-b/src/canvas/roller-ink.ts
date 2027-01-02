import {rollerFrame,rollerGroups} from "./roller-groups.ts";
import { penRenderedDiameter } from "./pen-stroke.ts";
import type { ExcalidrawElement as Element } from "@excalidraw/excalidraw/element/types";
import { recallImageCover } from "./image-cover.ts";
import { rig, rollerAxis } from "./roller-motion.ts";
import { rollerFabrics, rollerFinish } from "./roller-material.ts";
import { markerContainsPoint } from "./marker-stroke.ts";
import type { rollerAnchor } from "./roller-anchor.ts";
import { coverPolygonBounds } from "./cover-polygon.ts";

type Point = { x: number; y: number };
type Shield = Point & { axis: Point; halfWidth: number; halfHeight: number };
export type ProjectedRollers = Record<string, ReturnType<typeof rollerAnchor>>;

// Capture once per contact. The teacher uses native rectangles, Room only its
// public anchors. A retracted shaft is visible on the teacher canvas alone.
export function rollerShields(scene: readonly Element[], projected?: ProjectedRollers, includeOpen = true) {
  const shields: Shield[] = [];
  const groups=projected?null:rollerGroups(scene);
  for (const e of scene) {
    if (e.isDeleted || e.opacity === 0) continue;
    const d = e.customData,
      a = projected?.[e.id];
    const memory = projected || !includeOpen ? null : recallImageCover(e);
    const open = memory?.roller || (includeOpen && !projected && d?.role === "free-tab" && d.roller === 1);
    if (!open && !(projected ? a?.roller : d?.role === "image-cover" && d.roller === 1)) continue;
    const edge = memory?.edge ?? a?.direction ?? d?.coverEdge;
    if (!edge) continue;
    const base = open && d?.freeFrame ? d.freeFrame : open && groups ? rollerFrame(e,groups) : e;
    const width = a?.width ?? (open ? base.width : e.width / (d?.coverRect?.width || 1));
    const height = a?.height ?? (open ? base.height : e.height / (d?.coverRect?.height || 1));
    const { across, span, horizontal, hardware, axle, radius } = rig(width, height, edge);
    const axis = rollerAxis(edge, base.angle);
    const length = open ? 0 : (a?.clippedLength ?? (horizontal ? e.width : e.height));
    const fabric = rollerFinish(memory?.finish ?? a?.finish ?? d?.finish).fabric;
    const start = -axle - radius(Math.max(0, span - length), rollerFabrics[fabric].thickness);
    const end = length + 5 * hardware;
    let x = base.x + base.width / 2,
      y = base.y + base.height / 2;
    if (a?.clippedLength !== undefined) {
      // Material view trims the native projection. Recover the real mount;
      // the material boundary itself is already enforced by inkExitFraction.
      const polygon = e.type === "line" ? coverPolygonBounds(e.points) : null;
      const dx = a.left + (width - e.width) / 2,
        dy = a.top + (height - e.height) / 2;
      x += (polygon?.x ?? 0) + dx * Math.cos(e.angle) - dy * Math.sin(e.angle);
      y += (polygon?.y ?? 0) + dx * Math.sin(e.angle) + dy * Math.cos(e.angle);
    }
    const offset = (start + end - (open || a?.clippedLength !== undefined ? span : length)) / 2;
    shields.push({
      x: x + axis.x * offset,
      y: y + axis.y * offset,
      axis,
      halfWidth: across / 2 + 3,
      halfHeight: (end - start) / 2,
    });
  }
  return shields;
}

// Segment vs. oriented rectangle, inflated by the brush radius. Testing
// endpoints alone would let a fast pointer jump across a narrow sheet.
export function rollerInkLimit(shields: readonly Shield[], from: readonly number[], to: Point, width: number) {
  let limit = 1;
  for (const s of shields) {
    const x = from[0] - s.x,
      y = from[1] - s.y,
      dx = to.x - from[0],
      dy = to.y - from[1];
    const { x: c, y: t } = s.axis;
    const u = x * t - y * c,
      v = x * c + y * t,
      du = dx * t - dy * c,
      dv = dx * c + dy * t;
    const w = s.halfWidth + width / 2,
      h = s.halfHeight + width / 2;
    if ((!du && Math.abs(u) > w) || (!dv && Math.abs(v) > h)) continue;
    const enter = Math.max(0, du ? (-Math.sign(du) * w - u) / du : 0, dv ? (-Math.sign(dv) * h - v) / dv : 0);
    const exit = Math.min(limit, du ? (Math.sign(du) * w - u) / du : 1, dv ? (Math.sign(dv) * h - v) / dv : 1);
    if (enter <= exit) limit = enter;
  }
  return limit;
}

// The native eraser removes a whole stroke. Keep the whole stroke if even
// one segment is hidden. A stroke stopped exactly on the edge stays erasable.
export function coveredInk(shields: readonly Shield[], e: Element) {
  if (!shields.length || (e.type !== "freedraw" && e.type !== "line") || !e.points.length) return false;
  return coveredPath(shields, e, e.points, e.customData?.role === "marker-ribbon");
}

export function coveredPath(
  shields: readonly Shield[],
  e: Point & { type: string; width: number; height: number; angle: number; strokeWidth?: number },
  points: readonly (readonly [number, number])[],
  marker = false,
) {
  if (!shields.length || !points.length) return false;
  const strokeWidth = e.strokeWidth ?? 1;
  const diameter = e.type === "freedraw" ? penRenderedDiameter(strokeWidth) : marker ? 0 : strokeWidth;
  const c = Math.cos(e.angle),
    s = Math.sin(e.angle),
    w = e.width / 2,
    h = e.height / 2;
  const from = [0, 0],
    to = { x: 0, y: 0 };
  for (let i = 0; i < points.length; i++) {
    const x = points[i][0] - w,
      y = points[i][1] - h;
    to.x = e.x + w + x * c - y * s;
    to.y = e.y + h + x * s + y * c;
    if (!i) {
      from[0] = to.x;
      from[1] = to.y;
    }
    if (rollerInkLimit(shields, from, to, diameter - 0.02) < 1) return true;
    from[0] = to.x;
    from[1] = to.y;
  }
  return (
    marker &&
    shields.some((shield) => {
      const dx = shield.x - e.x - w,
        dy = shield.y - e.y - h;
      return markerContainsPoint(points, { x: w + dx * c + dy * s, y: h - dx * s + dy * c });
    })
  );
}
