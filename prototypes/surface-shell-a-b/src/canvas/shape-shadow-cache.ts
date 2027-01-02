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

// Only skip an entire layer when the padded raster fits in the solid
// central strip of an opaque rectangle. Rounded corners stay conservative.
function covered(frame: ShapeShadowFrame, x: number, y: number, width: number, height: number, front: ShapeShadowFrame) {
  if (frame.angle || front.angle || front.shapeType !== "rectangle" || front.opacity !== 1
    || !/^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(front.fillColor)) return false;
  const dx = Math.abs(frame.centerX - frame.width / 2 + x + width / 2 - front.centerX);
  const dy = Math.abs(frame.centerY - frame.height / 2 + y + height / 2 - front.centerY);
  const insetX = (front.width - width) / 2 - dx;
  const insetY = (front.height - height) / 2 - dy;
  return Math.min(insetX, insetY) > front.strokeWidth / 2 + 2
    && Math.max(insetX, insetY) > Math.max(front.cornerRadius, Math.min(front.width, front.height) / 4 + front.strokeWidth / 2) + 2;
}

export function shadowPaint(frame: ShapeShadowFrame, above?: readonly ShapeShadowFrame[]): ShadowPaint | null {
  const region = shapeShadowRegion(frame, { width: frame.viewportWidth, height: frame.viewportHeight }, 192);
  if (!region.width || !region.height) return null;
  const raster = shadowRaster(Math.ceil(region.width), Math.ceil(region.height), "single");
  let { x, y } = region;
  // Keep the original sampling scale and pixel phase. In a close-up often
  // only one edge is visible. Trim the clear interior in whole raster pixels,
  // leaving the full blur support on both sides of any visible contour.
  if (frame.mask && Math.max(region.width, region.height) > 512) {
    const right = x + region.width, bottom = y + region.height;
    const tl = inside(frame, x, y), tr = inside(frame, right, y);
    const bl = inside(frame, x, bottom), br = inside(frame, right, bottom);
    if (tl && tr && bl && br) return null;
    const horizontal = (tl && bl) || (tr && br);
    if (horizontal || (tl && tr) || (bl && br)) {
      const axis = horizontal ? "width" : "height";
      const fromStart = horizontal ? tl && bl : tl && tr;
      const start = horizontal ? x : y;
      const step = 96;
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
  if (above?.some(front => covered(frame, x, y, raster.width / raster.scale, raster.height / raster.scale, front))) return null;
  return { frame, above, x, y, raster };
}
