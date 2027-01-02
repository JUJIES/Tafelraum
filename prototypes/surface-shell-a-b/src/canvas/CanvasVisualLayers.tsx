import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { CanvasTheme } from "./canvas-port";
import type { ElementFocusFrame, ImageAppearanceFrame, ShapeShadowFrame, ShapeShadows } from "./canvas-element-frames";
import { getElementFocusDimPanels } from "./element-focus";
import { canGroupRectangles, minRectangleGroupSize, rectangleShadowTransform } from "./rectangle-shadow-transform";
import { isWebKitCanvas } from "./webkit";
import { ShapeShadow, ShapeShadowSheet } from "./ShapeShadow";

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
  const move = useMemo(() => basis !== frames && basis.length === frames.length ? rectangleShadowTransform(basis, frames) : null, [basis, frames]);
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
  // positions on the boxes and compute clipped shadows in viewport coordinates.
  const { frames: shapeShadowFrames, transform, occluders, batch } = shapeShadows;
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

  const shadowMask = useRef<HTMLCanvasElement | null>(null);
  const first = materialShadowFrames[0] ?? shapeShadowFrames[0];
  if (!first) return null;
  const { x: originX, y: originY } = first.origin;
  const zooming = !!transform && transform.scale !== 1;
  const shadows = (
    <div style={{ position: "absolute", inset: 0, transform: `translate3d(${originX}px, ${originY}px, 0)` }}>
      <ImageShadows materialShadowFrames={materialShadowFrames} materialShadows={materialShadows} originX={originX} originY={originY}/>
      {batch
        ? <ShapeShadowSheet frames={shapeShadowFrames} groups={batch} originX={originX} originY={originY} theme={theme}/>
        : !occluders && canGroupRectangles(shapeShadowFrames) ? <div style={{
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
        const above = occluders?.get(frame);
        if (!frame.mask && !above) return rectangleShadow(frame, originX, originY, theme);
        return <ShapeShadow zooming={!!shapeShadows.zooming} above={above} maskRef={shadowMask} key={frame.elementId} frame={frame} originX={originX} originY={originY} theme={theme}/>;
      })}
    </div>
  );
  return <div className="material-shadow-layer" aria-hidden="true">{shadows}</div>;
});

export function CanvasFocusLayer({ elementFocusFrames }: {
  elementFocusFrames: readonly ElementFocusFrame[];
}) {
  const [pixelRatio, setPixelRatio] = useState(() => window.devicePixelRatio || 1);
  useEffect(() => {
    const density = window.matchMedia(`(resolution: ${pixelRatio}dppx)`);
    const update = () => setPixelRatio(window.devicePixelRatio || 1);
    density.addEventListener("change", update);
    update();
    return () => density.removeEventListener("change", update);
  }, [pixelRatio]);
  const elementFocusDimPanels = useMemo(() => {
    const viewport = elementFocusFrames[0];
    if (!viewport) return null;
    return getElementFocusDimPanels(
      elementFocusFrames,
      viewport.viewportWidth,
      viewport.viewportHeight,
      pixelRatio,
    );
  }, [elementFocusFrames, pixelRatio]);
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
