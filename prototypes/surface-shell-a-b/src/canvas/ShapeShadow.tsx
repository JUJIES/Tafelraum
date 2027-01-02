import { memo, useLayoutEffect, useRef, type RefObject } from "react";
import type { ShapeShadowFrame } from "./canvas-element-frames";
import type { CanvasTheme } from "./canvas-port";
import { shadowPad, type ShadowBatch } from "./shape-shadow-batch";
import { shadowRaster, shapeShadowRegion } from "./shape-shadow-region";

// Local origin is the top left of the outer stroke. The same geometry
// supplies the blur mask and hides earlier shadows under a later shape.
function paintSilhouette(source: CanvasRenderingContext2D, frame: ShapeShadowFrame, cutout = false) {
  // A plain CSS box already includes the stroke. All other masks borrow
  // the exact scene-space contour used to fill and stroke the shape.
  const path = frame.mask?.path ?? new Path2D();
  const zoom = frame.mask?.zoom ?? 1;
  const strokeWidth = frame.mask || cutout ? frame.strokeWidth : 0;
  if (!frame.mask) path.roundRect(0, 0, frame.width - strokeWidth, frame.height - strokeWidth, Math.max(0, frame.cornerRadius - strokeWidth / 2));
  source.translate(strokeWidth / 2, strokeWidth / 2);
  source.scale(zoom, zoom);
  source.fillStyle = cutout ? frame.fillColor : "#000";
  source.fill(path);
  if (strokeWidth > 0) {
    source.lineJoin = "round";
    source.lineWidth = strokeWidth / zoom;
    source.stroke(path);
  }
}

// Reuse a single alpha mask across sequential paints. Filtering a viewport-sized
// SVG at display density can block WebKit for over 100 ms per camera update.
function paintShadow(
  canvas: HTMLCanvasElement, mask: HTMLCanvasElement, x: number, y: number, scale: number,
  frame: ShapeShadowFrame,
) {
  if (mask.width !== canvas.width) mask.width = canvas.width;
  if (mask.height !== canvas.height) mask.height = canvas.height;
  const source = mask.getContext("2d")!;
  source.resetTransform();
  source.clearRect(0, 0, mask.width, mask.height);
  source.scale(scale, scale);
  source.translate(-x, -y);
  paintSilhouette(source, frame);

  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  // Place the source outside the canvas so only its shadows land inside.
  ctx.shadowOffsetX = -canvas.width;
  ctx.shadowOffsetY = 8 * scale;
  ctx.shadowColor = "rgba(0,0,0,.34)";
  ctx.shadowBlur = 22 * scale;
  ctx.drawImage(mask, canvas.width, 0);
  ctx.shadowOffsetY = 2 * scale;
  ctx.shadowColor = "rgba(0,0,0,.24)";
  ctx.shadowBlur = 5 * scale;
  ctx.drawImage(mask, canvas.width, 0);
  ctx.restore();
  ctx.globalCompositeOperation = "destination-out";
  ctx.drawImage(mask, 0, 0);
  ctx.globalCompositeOperation = "source-over";
}

export const ShapeShadow = memo(function ShapeShadow({ frame, above, originX, originY, theme, maskRef }: {
  above?: ShapeShadowFrame[];
  maskRef: RefObject<HTMLCanvasElement | null>;
  frame: ShapeShadowFrame; originX: number; originY: number; theme: CanvasTheme;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const region = shapeShadowRegion(frame, { width: frame.viewportWidth, height: frame.viewportHeight }, 192);
  const { x, y } = region;
  const { width: shapeWidth, height: shapeHeight, strokeWidth, mask } = frame;
  const raster = shadowRaster(Math.ceil(region.width), Math.ceil(region.height), "single");
  // Convert the rounded backing store back to CSS units. Otherwise the
  // browser stretches the mask by a fraction of a pixel along each axis.
  const width = raster.width / raster.scale, height = raster.height / raster.scale;
  useLayoutEffect(() => {
    if (!canvas.current) return;
    maskRef.current ??= document.createElement("canvas");
    paintShadow(canvas.current, maskRef.current, x, y, raster.scale, frame);
    if (!above) return;
    // The bitmap is in the caster’s local axes. Move back into viewport
    // coordinates before cutting each higher shape out of this shadow.
    const ctx = canvas.current.getContext("2d")!;
    ctx.save();
    ctx.scale(raster.scale, raster.scale);
    ctx.translate(shapeWidth / 2 - x, shapeHeight / 2 - y);
    ctx.rotate(-frame.angle);
    ctx.translate(-frame.centerX, -frame.centerY);
    for (const front of above) cutShadow(ctx, front);
    ctx.restore();
  }, [maskRef, x, y, width, height, raster.scale, shapeWidth, shapeHeight, strokeWidth, mask?.path, mask?.zoom, above, frame.cornerRadius]);
  if (!width || !height) return null;
  const dx = x + width / 2 - shapeWidth / 2;
  const dy = y + height / 2 - shapeHeight / 2;
  const c = Math.cos(frame.angle), sn = Math.sin(frame.angle);
  return <canvas ref={canvas} className="shape-shadow-frame" width={raster.width} height={raster.height}
    style={{
      width, height,
      left: frame.centerX - originX + dx * c - dy * sn,
      opacity: frame.opacity * (theme === "dark" ? 1 : 0.48),
      top: frame.centerY - originY + dx * sn + dy * c,
      transform: `translate(-50%, -50%) rotate(${frame.angle}rad)`,
    }}
  />;
});

function cutShadow(ctx: CanvasRenderingContext2D, frame: ShapeShadowFrame) {
  ctx.save();
  ctx.translate(frame.centerX, frame.centerY);
  if (frame.angle) ctx.rotate(frame.angle);
  ctx.translate(-frame.width / 2, -frame.height / 2);
  ctx.globalCompositeOperation = "destination-out";
  ctx.globalAlpha = frame.opacity;
  paintSilhouette(ctx, frame, true);
  ctx.restore();
}

// A stamp may be reused, but the compositing order always follows the
// scene. Remove the covered part of earlier shadows before adding this one.
export const ShapeShadowSheet = memo(function ShapeShadowSheet({ frames, groups, originX, originY, theme }: {
  frames: ShapeShadowFrame[]; groups: ShadowBatch; originX: number; originY: number; theme: CanvasTheme;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const mask = useRef<HTMLCanvasElement | null>(null);
  const stamps = useRef<HTMLCanvasElement[]>([]);
  const {viewportWidth: width, viewportHeight: height} = frames[0];
  const raster = shadowRaster(width, height);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || !width || !height) return;
    const ctx = canvas.getContext("2d")!;
    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale(canvas.width / width, canvas.height / height);
    const scratch = mask.current ??= document.createElement("canvas");
    // Each group shares one bounded stamp, including when two types
    // alternate in z-order. No bitmap is retained per element.
    stamps.current.length = groups.length;
    const repeated = new Map<ShapeShadowFrame, HTMLCanvasElement>();
    groups.forEach((group, index) => {
      const first = group[0];
      const image = stamps.current[index] ??= document.createElement("canvas");
      const w = Math.ceil(first.width) + shadowPad * 2;
      const h = Math.ceil(first.height) + shadowPad * 2;
      if (image.width !== w) image.width = w;
      if (image.height !== h) image.height = h;
      paintShadow(image, scratch, -shadowPad, -shadowPad, 1, first);
      for (const frame of group) repeated.set(frame, image);
    });
    for (const frame of frames) {
      cutShadow(ctx, frame);
      ctx.globalAlpha = frame.opacity * (theme === "dark" ? 1 : .48);
      ctx.drawImage(repeated.get(frame)!, frame.centerX - frame.width / 2 - shadowPad, frame.centerY - frame.height / 2 - shadowPad);
    }
  }, [width, height, groups, frames, theme]);
  return <canvas ref={ref} className="shape-shadow-frame" width={raster.width} height={raster.height}
    style={{width, height, left:-originX, top:-originY}}/>;
});
