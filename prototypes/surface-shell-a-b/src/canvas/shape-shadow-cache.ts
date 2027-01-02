import type { ShapeShadowFrame } from "./canvas-element-frames";
import { shapeShadowRegion, shadowRaster } from "./shape-shadow-region.ts";
import { shadowPad } from "./shape-shadow-batch.ts";

// One entry per mounted canvas. Keep the last actually painted coordinates
// so subpixel changes cannot accumulate across successive cache hits.
export type ShadowPaint = {
  frame: ShapeShadowFrame;
  above?: readonly ShapeShadowFrame[];
  x: number;
  y: number;
  raster: ReturnType<typeof shadowRaster>;
};

function sameContour(a: ShapeShadowFrame, b: ShapeShadowFrame) {
  return a.width === b.width && a.height === b.height && a.cornerRadius === b.cornerRadius
    && a.strokeWidth === b.strokeWidth && a.mask?.path === b.mask?.path && a.mask?.zoom === b.mask?.zoom;
}

export function sameShadowPaint(previous: ShadowPaint | null, next: ShadowPaint) {
  if (!previous || previous.x !== next.x || previous.y !== next.y
    || previous.raster.width !== next.raster.width || previous.raster.height !== next.raster.height
    || previous.raster.scale !== next.raster.scale || !sameContour(previous.frame, next.frame)
    || previous.above?.length !== next.above?.length) return false;
  if (!previous.above) return true;
  const from = previous.frame, to = next.frame;
  const dx = to.centerX - from.centerX, dy = to.centerY - from.centerY;
  return from.angle === to.angle && previous.above.every((old, i) => {
    const front = next.above![i];
    return old.elementId === front.elementId && old.angle === front.angle
      && old.opacity === front.opacity && old.fillColor === front.fillColor && sameContour(old, front)
      && Math.abs(front.centerX - old.centerX - dx) < 1e-6
      && Math.abs(front.centerY - old.centerY - dy) < 1e-6;
  });
}

// Native basic shapes are convex. Four interior corners prove that the
// whole box lies inside the fill. Use the fork's actual path, never pixels.
let probe: CanvasRenderingContext2D | undefined;
function inside(frame: ShapeShadowFrame, x: number, y: number) {
  if (!frame.mask) return false;
  probe ??= document.createElement("canvas").getContext("2d")!;
  const half = frame.strokeWidth / 2;
  return probe.isPointInPath(frame.mask.path, (x - half) / frame.mask.zoom, (y - half) / frame.mask.zoom);
}

// Crop only where a solid foreground rectangle spans the remaining
// viewport. Stay inside its straight sides and leave room for sampling.
function visibleBox(above: readonly ShapeShadowFrame[], left: number, top: number, right: number, bottom: number) {
  const cuts: ShapeShadowFrame[] = [];
  for (const front of above) {
    // A previous cutout can make a later one redundant. Keep the cutout
    // responsible for shrinking the box, including its antialiased edge.
    if (!front.angle && (front.centerX + front.width / 2 < left - 3 || front.centerX - front.width / 2 > right + 3
      || front.centerY + front.height / 2 < top - 3 || front.centerY - front.height / 2 > bottom + 3)) continue;
    cuts.push(front);
    if (front.angle || front.shapeType !== "rectangle" || front.opacity !== 1
      || !/^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(front.fillColor)) continue;
    const inset = front.strokeWidth / 2 + 3;
    const l = front.centerX - front.width / 2 + inset, r = front.centerX + front.width / 2 - inset;
    const t = front.centerY - front.height / 2 + inset, b = front.centerY + front.height / 2 - inset;
    const radius = Math.max(front.cornerRadius, Math.min(front.width, front.height) / 4);
    if (t <= top && b >= bottom) {
      const pad = t + radius <= top && b - radius >= bottom ? 0 : radius;
      if (r - pad >= right) right = Math.min(right, l + pad);
      if (l + pad <= left) left = Math.max(left, r - pad);
    }
    if (l <= left && r >= right) {
      const pad = l + radius <= left && r - radius >= right ? 0 : radius;
      if (b - pad >= bottom) bottom = Math.min(bottom, t + pad);
      if (t + pad <= top) top = Math.max(top, b - pad);
    }
  }
  return { left, top, right, bottom, cuts };
}

export function shadowPaint(frame: ShapeShadowFrame, above?: readonly ShapeShadowFrame[], zooming = false): ShadowPaint | null {
  const region = shapeShadowRegion(frame, { width: frame.viewportWidth, height: frame.viewportHeight }, 192);
  if (!region.width || !region.height) return null;
  const raster = shadowRaster(Math.ceil(region.width), Math.ceil(region.height), "single");
  let { x, y } = region;
  // Zoom invalidates pan overscan. Trim in aligned blocks only if moving
  // a block also moves a whole number of CSS pixels. Fractional
  // placement can resample the antialiased edge differently on settle.
  const block = 32;
  const tight = zooming && !frame.angle && Number.isInteger(block / raster.scale);
  const step = tight ? block : 96;
  if (above && !frame.angle) {
    const ox = frame.centerX - frame.width / 2 + x, oy = frame.centerY - frame.height / 2 + y;
    const scale = raster.scale;
    const endX = ox + raster.width / scale, endY = oy + raster.height / scale;
    const box = tight
      ? visibleBox(above, Math.max(0, ox), Math.max(0, oy), Math.min(frame.viewportWidth, endX), Math.min(frame.viewportHeight, endY))
      : visibleBox(above, ox, oy, endX, endY);
    if (box.left >= box.right || box.top >= box.bottom) return null;
    above = box.cuts.length ? box.cuts : undefined;
    if (tight) {
      const trim = (d: number) => Math.max(0, Math.floor((d - shadowPad) * scale / step) * step);
      const dx = trim(box.left - ox), dy = trim(box.top - oy);
      raster.width -= dx + trim(endX - box.right);
      raster.height -= dy + trim(endY - box.bottom);
      x += dx / scale;
      y += dy / scale;
    }
  }
  // Keep the original sampling scale and pixel phase. In a close-up often
  // only one edge is visible. Trim the clear interior in whole raster pixels,
  // leaving the full blur support on both sides of any visible contour.
  if (frame.mask && Math.max(region.width, region.height) > 512) {
    const right = x + raster.width / raster.scale, bottom = y + raster.height / raster.scale;
    const tl = inside(frame, x, y), tr = inside(frame, right, y);
    const bl = inside(frame, x, bottom), br = inside(frame, right, bottom);
    if (tl && tr && bl && br) return null;
    const horizontal = (tl && bl) || (tr && br);
    if (horizontal || (tl && tr) || (bl && br)) {
      const axis = horizontal ? "width" : "height";
      const fromStart = horizontal ? tl && bl : tl && tr;
      const start = horizontal ? x : y;
      let low = 0, high = Math.ceil(raster[axis] / step);
      while (low + 1 < high) {
        const mid = Math.floor((low + high) / 2);
        const edge = start + (fromStart ? mid * step : raster[axis] - mid * step) / raster.scale;
        const test = edge + (fromStart ? shadowPad : -shadowPad);
        const clear = horizontal
          ? inside(frame, test, y) && inside(frame, test, bottom)
          : inside(frame, x, test) && inside(frame, right, test);
        if (clear) low = mid;
        else high = mid;
      }
      raster[axis] -= low * step;
      if (fromStart && horizontal) x += low * step / raster.scale;
      if (fromStart && !horizontal) y += low * step / raster.scale;
    }
  }
  return { frame, above, x, y, raster };
}
