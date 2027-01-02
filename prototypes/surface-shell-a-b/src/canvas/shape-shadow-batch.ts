import type { ShapeShadowFrame } from "./canvas-element-frames";

// Repeated small shapes (cards, grids) otherwise blur the same silhouette
// hundreds of times per zoom frame in WebKit. Bound both the amount of work
// and the size of the two scratch canvases. No rounding of the visible edge.
export const shadowPad = 48;
export type ShadowBatch = ShapeShadowFrame[][];

export function planShadowBatch(frames: readonly ShapeShadowFrame[]): ShadowBatch | null {
  if (frames.length < 32) return null;
  const groups = new Map<string, ShapeShadowFrame[]>();
  const limit = Math.min(8, Math.floor(frames.length / 12));
  for (const frame of frames) {
    // Rotated shadows use the existing local coordinate system for blur
    // direction and clipping. Never resample a rotated raster twice.
    if (frame.angle || frame.width > 512 || frame.height > 512) return null;
    const key = [frame.shapeType, frame.width, frame.height,
      frame.strokeWidth, frame.cornerRadius, frame.mask?.zoom, frame.mask?.roundness?.type, frame.mask?.roundness?.value].join("/");
    const group = groups.get(key);
    if (group) group.push(frame);
    else {
      if (groups.size === limit) return null;
      groups.set(key, [frame]);
    }
  }
  return [...groups.values()];
}
