import type { ShapeShadowFrame } from "./canvas-element-frames";

export type ShadowTransform = { x: number; y: number; scale: number };

export const minRectangleGroupSize = 160;

export function canGroupRectangles(frames: readonly ShapeShadowFrame[]) {
  return frames.length >= minRectangleGroupSize && frames.every(frame => frame.shapeType === "rectangle");
}

// Keep a mounted group stable at the culling edge without adding new
// boxes in the outer margin. Outside both margins the caller drops them.
export function retainShadowGroup(previous: readonly ShapeShadowFrame[], next: ShapeShadowFrame[]) {
  if (!next.some(frame => frame.retainOnly)) return next;
  const mounted = canGroupRectangles(previous)
    ? new Set(previous.map(frame => frame.elementId)) : null;
  return next.filter(frame => !frame.retainOnly || mounted?.has(frame.elementId));
}

/** Derive motion from the old rendered boxes. A single CSS transform must
 * still put every box on its live geometry, including after camera rebasing.
 * Keep the individual clipping regions for ellipses and diamonds. */
export function rectangleShadowTransform(
  base: readonly ShapeShadowFrame[], next: readonly ShapeShadowFrame[],
  motion: "zoom" | "pan" = "zoom",
): ShadowTransform | null {
  if (base.length !== next.length || !canGroupRectangles(base)) return null;
  const first = base[0], target = next[0];
  const scale = target.width / first.width;
  // A pan can stay on the translated layer until an edit or visibility
  // change. Only a temporary zoom may also scale the CSS shadow radius.
  if (motion === "pan" && scale !== 1) return null;
  if (!(scale > 0.65 && scale < 1.6)) return null;
  const x = target.centerX - (first.centerX - first.origin.x) * scale;
  const y = target.centerY - (first.centerY - first.origin.y) * scale;
  const matches = next.every((frame, i) => {
    const prior = base[i];
    return frame.elementId === prior.elementId && frame.shapeType === "rectangle"
      && frame.opacity === prior.opacity && frame.angle === prior.angle
      && Math.abs(frame.width - prior.width * scale) < 0.01
      && Math.abs(frame.height - prior.height * scale) < 0.01
      && Math.abs(frame.cornerRadius - prior.cornerRadius * scale) < 0.01
      && Math.abs(frame.centerX - (prior.centerX - first.origin.x) * scale - x) < 0.01
      && Math.abs(frame.centerY - (prior.centerY - first.origin.y) * scale - y) < 0.01;
  });
  return matches ? { x, y, scale } : null;
}
