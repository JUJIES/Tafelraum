import type { ShapeShadowFrame } from "./canvas-element-frames";

export type ShadowTransform = { x: number; y: number; scale: number };

export function canGroupRectangles(frames: readonly ShapeShadowFrame[]) {
  return frames.length >= 160 && frames.every(frame => frame.shapeType === "rectangle");
}

/** Derive motion from the old rendered boxes. A single CSS transform must
 * still put every box on its live geometry, including after camera rebasing.
 * Keep the original SVG clipping path for ellipses and diamonds. */
export function rectangleShadowTransform(
  base: readonly ShapeShadowFrame[], next: readonly ShapeShadowFrame[],
): ShadowTransform | null {
  if (base.length !== next.length || !canGroupRectangles(base)) return null;
  const first = base[0], target = next[0];
  const scale = target.width / first.width;
  // Bound the temporary change to the blur radius as the layer scales.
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
