import type { ShapeShadowFrame } from "./canvas-element-frames";

// Repeated small shapes (cards, grids) otherwise blur the same silhouette
// hundreds of times per zoom frame in WebKit. Bound both the amount of work
// and the number and size of scratch canvases. No rounding of the visible edge.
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

export type ShadowLayers = {
  batch?: ShadowBatch;
  occluders?: Map<ShapeShadowFrame, ShapeShadowFrame[]>;
};

type Bounds = { frame: ShapeShadowFrame; left: number; right: number; top: number; bottom: number };

// At high zoom a foreground shape can cover the screen without reaching
// any visible edge of a large rectangle. Its interior already has zero
// shadow alpha. Preserve tiled pan reuse in this case.
function insideClearInterior(back: Bounds, front: Bounds) {
  const box = back.frame;
  if (!box.mask || box.shapeType !== "rectangle" || box.angle) return false;
  const left = Math.max(0, front.left), right = Math.min(box.viewportWidth, front.right);
  const top = Math.max(0, front.top), bottom = Math.min(box.viewportHeight, front.bottom);
  // Native corners extend at most a quarter of the shorter scene edge.
  const inset = Math.min(box.width, box.height) / 4 + box.strokeWidth / 2;
  const dx = Math.min(left - back.left, back.right - right);
  const dy = Math.min(top - back.top, back.bottom - bottom);
  return Math.min(dx, dy) > 2 && Math.max(dx, dy) > inset + 2;
}

// Sweep projected boxes without changing scene order. A false positive
// (e.g. at the tip of a diamond) is harmless: the cutout uses the contour.
export function planShadowLayers(frames: readonly ShapeShadowFrame[], webkit: boolean): ShadowLayers | null {
  if (frames.length < 2) return null;
  const batch = planShadowBatch(frames);
  // Chromium can composite disjoint rectangular CSS shadows cheaply.
  if (batch && (webkit || frames.some(frame => frame.shapeType !== "rectangle"))) return { batch };

  const boxes = frames.map((frame, index) => {
    const c = Math.abs(Math.cos(frame.angle)), s = Math.abs(Math.sin(frame.angle));
    const dx = (frame.width * c + frame.height * s) / 2;
    const dy = (frame.width * s + frame.height * c) / 2;
    return { frame, index, left: frame.centerX - dx, right: frame.centerX + dx,
      top: frame.centerY - dy, bottom: frame.centerY + dy };
  }).sort((a, b) => a.left - b.left);
  const occluders = new Map<ShapeShadowFrame, ShapeShadowFrame[]>();
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    for (let j = i + 1; j < boxes.length && boxes[j].left < a.right; j++) {
      const b = boxes[j];
      if (a.bottom <= b.top || a.top >= b.bottom) continue;
      // A repeated grid only needs one ordered sheet, even in a dense stack.
      if (batch) return { batch };
      const back = a.index < b.index ? a : b;
      const front = a.index < b.index ? b : a;
      if (insideClearInterior(back, front)) continue;
      const above = occluders.get(back.frame);
      if (above) above.push(front.frame);
      else occluders.set(back.frame, [front.frame]);
    }
  }
  return occluders.size ? { occluders } : null;
}
