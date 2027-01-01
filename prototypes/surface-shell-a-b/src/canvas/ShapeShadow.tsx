import { memo, useLayoutEffect, useRef, type RefObject } from "react";
import type { ShapeShadowFrame } from "./canvas-element-frames";
import type { CanvasTheme } from "./canvas-port";
import { shadowRaster, shapeShadowRegion } from "./shape-shadow-region";

// Reuse a single alpha mask across sequential paints. Filtering a viewport-sized
// SVG at display density can block WebKit for over 100 ms per camera update.
function paintShadow(
  canvas: HTMLCanvasElement, mask: HTMLCanvasElement, x: number, y: number, scale: number,
  width: number, height: number, strokeWidth: number, diamondPath?: string,
) {
  const path = new Path2D(diamondPath);
  if (diamondPath === undefined) {
    const rx = (width - strokeWidth) / 2, ry = (height - strokeWidth) / 2;
    path.ellipse(rx, ry, rx, ry, 0, 0, Math.PI * 2);
  }
  if (mask.width !== canvas.width) mask.width = canvas.width;
  if (mask.height !== canvas.height) mask.height = canvas.height;
  const source = mask.getContext("2d")!;
  source.resetTransform();
  source.clearRect(0, 0, mask.width, mask.height);
  source.scale(scale, scale);
  source.translate(strokeWidth / 2 - x, strokeWidth / 2 - y);
  source.fill(path);
  if (strokeWidth > 0) {
    source.lineJoin = "round";
    source.lineWidth = strokeWidth;
    source.stroke(path);
  }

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

export const ShapeShadow = memo(function ShapeShadow({ frame, originX, originY, theme, maskRef }: {
  maskRef: RefObject<HTMLCanvasElement | null>;
  frame: ShapeShadowFrame; originX: number; originY: number; theme: CanvasTheme;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const region = shapeShadowRegion(frame, { width: frame.viewportWidth, height: frame.viewportHeight });
  const { x, y } = region;
  const width = Math.ceil(region.width), height = Math.ceil(region.height);
  const { width: shapeWidth, height: shapeHeight, strokeWidth, diamondPath } = frame;
  const raster = shadowRaster(width, height);
  useLayoutEffect(() => {
    if (!canvas.current) return;
    maskRef.current ??= document.createElement("canvas");
    paintShadow(canvas.current, maskRef.current, x, y, raster.scale, shapeWidth, shapeHeight, strokeWidth, diamondPath);
  }, [maskRef, x, y, width, height, raster.scale, shapeWidth, shapeHeight, strokeWidth, diamondPath]);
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
