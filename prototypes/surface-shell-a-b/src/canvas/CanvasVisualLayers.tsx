import { memo, useEffect, useMemo, useState } from "react";
import type { CanvasTheme } from "./canvas-port";
import type { ElementFocusFrame, ImageAppearanceFrame, ShapeShadowFrame, ShapeShadows } from "./canvas-element-frames";
import { getElementFocusDimPanels } from "./element-focus";
import { canGroupRectangles, minRectangleGroupSize, rectangleShadowTransform } from "./rectangle-shadow-transform";
import { isWebKitCanvas } from "./webkit";
import { shapeShadowRegion } from "./shape-shadow-region";

const ImageShadows = memo(function ImageShadows({ materialShadowFrames, materialShadows, originX, originY }: {
  originX: number;
  originY: number;
  materialShadowFrames: readonly ImageAppearanceFrame[];
  materialShadows: boolean;
}) {
  return materialShadowFrames.map((frame) => (
    <div
      className={`material-shadow-frame${materialShadows ? " has-material-shadow" : ""}${frame.cornerRadius > 0 ? " has-image-border" : ""}`}
      key={`material-shadow-${frame.elementId}`}
      style={{
        borderRadius: frame.cornerRadius,
        opacity: frame.opacity,
        height: frame.height,
        left: frame.centerX - originX,
        top: frame.centerY - originY,
        transform: `translate(-50%, -50%) rotate(${frame.angle}rad)`,
        width: frame.width,
      }}
    />
  ));
});

function rectangleShadow(frame: ShapeShadowFrame, originX: number, originY: number, theme: CanvasTheme) {
  return <div
    className="material-shadow-frame"
    key={frame.elementId}
    style={{
      left: frame.centerX - originX, top: frame.centerY - originY,
      width: frame.width, height: frame.height,
      borderRadius: frame.cornerRadius,
      opacity: frame.opacity * (theme === "dark" ? 1 : 0.48),
      transform: `translate(-50%, -50%) rotate(${frame.angle}rad)`,
      boxShadow: "0 8px 22px rgba(0,0,0,.34), 0 2px 5px rgba(0,0,0,.24)",
    }}
  />;
}

const RectangleBoxes = memo(function RectangleBoxes({ frames, theme, start = 0, size = frames.length }: {
  start?: number; size?: number;
  frames: readonly ShapeShadowFrame[]; theme: CanvasTheme;
}) {
  const { x, y } = frames[0].origin;
  const boxes = size === frames.length ? frames : frames.slice(start, start + size);
  return boxes.map(frame => rectangleShadow(frame, x, y, theme));
});

// A camera change can move the group at once. In WebKit, changing all
// blur radii and box sizes together can then block the following frame.
// Retain the checked projection for the boxes still waiting for exact CSS.
const SettlingRectangles = memo(function SettlingRectangles({ frames, theme, zooming }: {
  frames: readonly ShapeShadowFrame[]; theme: CanvasTheme; zooming: boolean;
}) {
  const [{ basis, completed }, setPaint] = useState({ basis: frames, completed: 0 });
  // At most four composited groups, in the original stacking order.
  const size = Math.max(minRectangleGroupSize, Math.ceil(frames.length / 4));
  const move = useMemo(() => basis !== frames ? rectangleShadowTransform(basis, frames) : null, [basis, frames]);
  const scaling = move && move.scale !== 1 ? move : null;
  useEffect(() => {
    if (basis === frames) return;
    if (!scaling) {
      setPaint({ basis: frames, completed: 0 });
      return;
    }
    if (zooming) return;
    const frame = requestAnimationFrame(() => {
      const end = completed + size;
      setPaint(end < frames.length ? { basis, completed: end } : { basis: frames, completed: 0 });
    });
    return () => cancelAnimationFrame(frame);
  }, [basis, frames, scaling, zooming, completed, size]);

  const { x, y } = frames[0].origin;
  const batches = [];
  for (let start = 0; start < frames.length; start += size) {
    const pending = scaling && start >= completed;
    batches.push(<div key={start} style={{
      position: "absolute", left: 0, top: 0, transformOrigin: "0 0",
      transform: pending
        ? `translate3d(${scaling.x - x}px, ${scaling.y - y}px, 0) scale(${scaling.scale})`
        : "translate3d(0,0,0)",
    }}>
      <RectangleBoxes frames={pending ? basis : frames} theme={theme} start={start} size={size}/>
    </div>);
  }
  return batches;
});

export const CanvasShadowLayer = memo(function CanvasShadowLayer({
  materialShadowFrames, shapeShadows, materialShadows, theme,
}: {
  materialShadowFrames: readonly ImageAppearanceFrame[];
  shapeShadows: ShapeShadows;
  materialShadows: boolean;
  theme: CanvasTheme;
}) {
  // Every frame in a group has the same camera offset. Leave fractional
  // positions on the boxes and compute clipped SVGs in viewport coordinates.
  const { frames: shapeShadowFrames, transform } = shapeShadows;
  // Chromium is faster with a single repaint. Only WebKit benefits from
  // splitting dense groups. Keep the same groups mounted throughout motion.
  const large = shapeShadowFrames.length >= 2 * minRectangleGroupSize;
  const split = large && isWebKitCanvas();
  // A pan can retain its final translation indefinitely. Drop the
  // compositing hint at rest without rebuilding or moving any boxes.
  const pan = large && !split && transform?.scale === 1 ? transform : null;
  const [resting, setResting] = useState<typeof pan>(null);
  useEffect(() => {
    if (!pan) return;
    const timer = window.setTimeout(() => setResting(pan), 160);
    return () => window.clearTimeout(timer);
  }, [pan]);

  const first = materialShadowFrames[0] ?? shapeShadowFrames[0];
  if (!first) return null;
  const { x: originX, y: originY } = first.origin;
  const zooming = !!transform && transform.scale !== 1;
  const shadows = (
    <div style={{ position: "absolute", inset: 0, transform: `translate3d(${originX}px, ${originY}px, 0)` }}>
      <ImageShadows materialShadowFrames={materialShadowFrames} materialShadows={materialShadows} originX={originX} originY={originY}/>
      {canGroupRectangles(shapeShadowFrames) ? <div style={{
        position: "absolute", inset: 0, transformOrigin: "0 0",
        // Avoid rerasterising the blurred layer at every intermediate scale.
        willChange: zooming || (pan && pan !== resting) ? "transform" : undefined,
        transform: transform
          ? `translate3d(${transform.x - originX}px, ${transform.y - originY}px, 0) scale(${transform.scale})`
          : `translate3d(${shapeShadowFrames[0].origin.x - originX}px, ${shapeShadowFrames[0].origin.y - originY}px, 0)`,
      }}>
        {split
          ? <SettlingRectangles frames={shapeShadowFrames} theme={theme} zooming={zooming}/>
          : <RectangleBoxes frames={shapeShadowFrames} theme={theme}/>}
      </div> : shapeShadowFrames.map(frame => {
        // Use the same native box-shadow path as image materials for boxes.
        // WebKit rasterises large SVG SourceAlpha shapes before filter clipping.
        if (frame.shapeType === "rectangle") return rectangleShadow(frame, originX, originY, theme);
        const region = shapeShadowRegion(frame, {
          width: frame.viewportWidth,
          height: frame.viewportHeight,
        });
        if (!region.width || !region.height) return null;
        const dx = region.x + region.width / 2 - frame.width / 2;
        const dy = region.y + region.height / 2 - frame.height / 2;
        const c = Math.cos(frame.angle), sn = Math.sin(frame.angle);
        const filterId = `shape-shadow-filter-${frame.elementId}`;
        return <svg
          className="shape-shadow-frame"
          height={region.height}
          key={`shape-shadow-${frame.elementId}`}
          style={{
            left: frame.centerX - originX + dx * c - dy * sn,
            opacity: frame.opacity * (theme === "dark" ? 1 : 0.48),
            top: frame.centerY - originY + dx * sn + dy * c,
            overflow: "hidden",
            transform: `translate(-50%, -50%) rotate(${frame.angle}rad)`,
          }}
          viewBox={`${region.x} ${region.y} ${region.width} ${region.height}`}
          width={region.width}
        >
          <defs>
            <filter id={filterId} filterUnits="userSpaceOnUse" x={region.x} y={region.y} width={region.width} height={region.height} colorInterpolationFilters="sRGB">
              <feGaussianBlur in="SourceAlpha" stdDeviation="11" result="wide" />
              <feOffset in="wide" dy="8" result="wideOffset" />
              <feComponentTransfer in="wideOffset" result="wideAlpha"><feFuncA type="linear" slope="0.34" /></feComponentTransfer>
              <feGaussianBlur in="SourceAlpha" stdDeviation="2.5" result="close" />
              <feOffset in="close" dy="2" result="closeOffset" />
              <feComponentTransfer in="closeOffset" result="closeAlpha"><feFuncA type="linear" slope="0.24" /></feComponentTransfer>
              <feMerge result="shadows"><feMergeNode in="wideAlpha" /><feMergeNode in="closeAlpha" /></feMerge>
              <feComposite in="shadows" in2="SourceAlpha" operator="out" />
            </filter>
          </defs>
          <g fill="black" filter={`url(#${filterId})`}>
            {frame.shapeType === "ellipse"
              ? <ellipse cx={frame.width / 2} cy={frame.height / 2} rx={frame.width / 2} ry={frame.height / 2} />
              : frame.shapeType === "diamond"
                ? <polygon points={`${frame.width / 2},0 ${frame.width},${frame.height / 2} ${frame.width / 2},${frame.height} 0,${frame.height / 2}`} />
                : <rect width={frame.width} height={frame.height} rx={frame.cornerRadius} ry={frame.cornerRadius} />}
          </g>
        </svg>;
      })}
    </div>
  );
  return <div className="material-shadow-layer" aria-hidden="true">{shadows}</div>;
});

export function CanvasFocusLayer({ elementFocusFrames }: {
  elementFocusFrames: readonly ElementFocusFrame[];
}) {
  const elementFocusDimPanels = useMemo(() => {
    const viewport = elementFocusFrames[0];
    if (!viewport) return null;
    return getElementFocusDimPanels(
      elementFocusFrames,
      viewport.viewportWidth,
      viewport.viewportHeight,
    );
  }, [elementFocusFrames]);
  return (
    <>
      {elementFocusFrames.length > 0 && elementFocusDimPanels !== null && (
        <div className="element-focus-layer element-focus-panel-layer" aria-hidden="true">
          {elementFocusDimPanels.map((panel, index) => (
            <div
              className="element-focus-panel"
              key={`focus-panel-${index}`}
              style={{
                height: panel.height,
                transform: `translate3d(${panel.x}px, ${panel.y}px, 0)`,
                width: panel.width,
              }}
            />
          ))}
        </div>
      )}
      {elementFocusFrames.length > 0 && elementFocusDimPanels === null && (
        <svg className="element-focus-layer" aria-hidden="true">
          <defs>
            <mask id="tafelraum-element-focus-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
              <rect className="element-focus-mask-base" width="100%" height="100%"/>
              {elementFocusFrames.map((frame) => (
                <rect
                  className="element-focus-cutout"
                  key={`focus-cutout-${frame.elementId}`}
                  x={frame.centerX - frame.width / 2}
                  y={frame.centerY - frame.height / 2}
                  width={frame.width}
                  height={frame.height}
                  rx={Math.min(10, frame.width / 24, frame.height / 24)}
                  transform={frame.angle === 0
                    ? undefined
                    : `rotate(${frame.angle * 180 / Math.PI} ${frame.centerX} ${frame.centerY})`}
                />
              ))}
            </mask>
          </defs>
          <rect className="element-focus-dim" width="100%" height="100%" mask="url(#tafelraum-element-focus-mask)"/>
        </svg>
      )}
    </>
  );
}
