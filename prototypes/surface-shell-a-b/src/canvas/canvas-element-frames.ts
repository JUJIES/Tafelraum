import { planShadowLayers, type ShadowLayers } from "./shape-shadow-batch";
import { isWebKitCanvas } from "./webkit";
import { rectangleShadowTransform, retainShadowGroup, type ShadowTransform } from "./rectangle-shadow-transform";
import { getBasicShapeCanvasPath, sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawImageElement } from "@excalidraw/excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import { getImageCornerRadius } from "./material-appearance";
import { needsExactRectangleShadow, rectangleShadowRadius } from "./shape-geometry";
import { getShapeFillMode, isBasicShapeElement } from "./shape-colors";
import { intersectsShadowViewport, usesFullShadowRegion } from "./shape-shadow-region";
import type { FocusFrameGeometry } from "./element-focus";

export type ElementFocusFrame = FocusFrameGeometry & {
  elementId: ExcalidrawElement["id"];
  viewportHeight: number;
  viewportWidth: number;
};

type ShadowFrame = ElementFocusFrame & {
  cornerRadius: number;
  opacity: number;
  origin: { x: number; y: number };
};

export type ShapeShadowFrame = ShadowFrame & {
  strokeWidth: number;
  fillColor: string;
  mask?: { path: Path2D; zoom: number; roundness: ExcalidrawElement["roundness"] };
  shapeType: "rectangle" | "ellipse" | "diamond";
  retainOnly?: boolean;
};

const elementFocusPadding = 10;

// .canvas-engine and its absolute Excalidraw child share the same inset.
// Keep decorations in the renderer’s coordinate space even during a resize.
// Pointer hit tests and floating controls still need live DOM bounds.
function canvasViewport({ offsetLeft: left, offsetTop: top, width, height }: AppState) {
  return { left, top, width, height };
}

export function getElementFocusFrame(element: ExcalidrawElement, appState: AppState, rootBounds: Pick<DOMRectReadOnly, "left" | "top" | "width" | "height">, paddingOverride?: number): ElementFocusFrame {
  const center = sceneCoordsToViewportCoords({
    sceneX: element.x + element.width / 2,
    sceneY: element.y + element.height / 2,
  }, appState);
  const padding = paddingOverride ?? (element.type === "image" ? 0 : elementFocusPadding);
  return {
    angle: element.angle,
    centerX: center.x - rootBounds.left,
    centerY: center.y - rootBounds.top,
    elementId: element.id,
    height: Math.abs(element.height) * appState.zoom.value + padding * 2,
    viewportHeight: rootBounds.height,
    viewportWidth: rootBounds.width,
    width: Math.abs(element.width) * appState.zoom.value + padding * 2,
  };
}

// Only camera motion translates the group. Rebase periodically so that a
// distant viewport never produces huge CSS offsets on its visible children.
function shadowOrigin({ scrollX, scrollY, zoom }: AppState) {
  const offset = (scroll: number) => Math.round(scroll * zoom.value) % 4096;
  return { x: offset(scrollX), y: offset(scrollY) };
}

export function getShapeShadowFrames(elements: readonly ExcalidrawElement[], appState: AppState, root: HTMLDivElement | null): ShapeShadowFrame[] {
  if (!root) return [];
  const bounds = canvasViewport(appState);
  const origin = shadowOrigin(appState);
  const frames: ShapeShadowFrame[] = [];
  for (const element of elements) {
    if (!isBasicShapeElement(element) || element.isDeleted || element.link || element.opacity <= 0
      || getShapeFillMode(element) === "empty") continue;
    if (!element.width || !element.height) continue;
    const zoom = appState.zoom.value;
    const strokeWidth = element.strokeColor === "transparent" ? 0 : element.strokeWidth * zoom;
    const frame = getElementFocusFrame(element, appState, bounds, strokeWidth / 2);
    if (frame.width <= 0 || frame.height <= 0) continue;
    const retainOnly = !intersectsShadowViewport(frame);
    if (retainOnly && (element.type !== "rectangle" || !intersectsShadowViewport(frame, true))) continue;
    const radius = element.type === "rectangle"
      ? rectangleShadowRadius(Math.abs(element.width), Math.abs(element.height), element.roundness) * zoom : 0;
    const exact = element.type !== "rectangle" || needsExactRectangleShadow(radius);
    frames.push({
      ...frame, origin, retainOnly, fillColor: element.backgroundColor,
      // Preserve the integer CSS pixels of clientWidth/clientHeight for shadow
      // clipping, without sampling a newer layout during React render.
      viewportWidth: Math.round(bounds.width),
      viewportHeight: Math.round(bounds.height),
      strokeWidth,
      mask: exact ? { path: getBasicShapeCanvasPath(element), zoom, roundness: element.roundness } : undefined,
      cornerRadius: radius + strokeWidth / 2,
      opacity: element.opacity / 100,
      shapeType: element.type,
    });
  }
  return frames;
}

export function sameElementFocusFrames(previous: readonly ElementFocusFrame[], next: readonly ElementFocusFrame[]) {
  return sameFrameGeometry(previous, next, true);
}

function sameFrameGeometry(previous: readonly ElementFocusFrame[], next: readonly ElementFocusFrame[], includeViewport: boolean) {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  return previous.every((frame, index) => {
    const nextFrame = next[index];
    return frame.elementId === nextFrame.elementId
      && Math.abs(frame.angle - nextFrame.angle) < 0.001
      && Math.abs(frame.centerX - nextFrame.centerX) < 0.1
      && Math.abs(frame.centerY - nextFrame.centerY) < 0.1
      && Math.abs(frame.height - nextFrame.height) < 0.1
      && (!includeViewport || (Math.abs(frame.viewportHeight - nextFrame.viewportHeight) < 0.1
        && Math.abs(frame.viewportWidth - nextFrame.viewportWidth) < 0.1))
      && Math.abs(frame.width - nextFrame.width) < 0.1;
  });
}

export type ImageAppearanceFrame = ShadowFrame;

export function getImageAppearanceFrames(
  images: readonly ExcalidrawImageElement[], appState: AppState, root: HTMLDivElement | null, shadows: boolean,
): ImageAppearanceFrame[] {
  if (!root) return [];
  const bounds = canvasViewport(appState);
  const origin = shadowOrigin(appState);
  const frames: ImageAppearanceFrame[] = [];
  for (const image of images) {
    if (!shadows && !image.roundness) continue;
    const frame = getElementFocusFrame(image, appState, bounds);
    if (!intersectsShadowViewport(frame)) continue;
    frames.push({ ...frame, origin, cornerRadius: getImageCornerRadius(image) * appState.zoom.value, opacity: image.opacity / 100 });
  }
  return frames;
}

export function sameImageAppearanceFrames(previous: readonly ImageAppearanceFrame[], next: readonly ImageAppearanceFrame[]) {
  // Image boxes use local geometry only. Focus masks and clipped shadows need the viewport.
  return sameFrameGeometry(previous, next, false) && previous.every((frame, index) => (
    Math.abs(frame.cornerRadius - next[index].cornerRadius) < 0.1 && frame.opacity === next[index].opacity
  ));
}

export function sameShapeShadowFrames(previous: readonly ShapeShadowFrame[], next: readonly ShapeShadowFrame[]) {
  return sameFrameGeometry(previous, next, false) && previous.every((frame, index) =>
    frame.shapeType === next[index].shapeType
    && frame.fillColor === next[index].fillColor
    && frame.strokeWidth === next[index].strokeWidth
    && frame.mask?.path === next[index].mask?.path && frame.mask?.zoom === next[index].mask?.zoom
    && Math.abs(frame.cornerRadius - next[index].cornerRadius) < 0.1
    && frame.opacity === next[index].opacity
    && (!frame.mask
      || (frame.viewportWidth === next[index].viewportWidth && frame.viewportHeight === next[index].viewportHeight)
      || (usesFullShadowRegion(frame) && usesFullShadowRegion(next[index]))));
}

export type ShapeShadows = ShadowLayers & { zooming?: boolean; frames: ShapeShadowFrame[]; transform: ShadowTransform | null };

export function updateShapeShadows(
  previous: ShapeShadows, frames: ShapeShadowFrame[], motion: "zoom" | "pan" | null,
): ShapeShadows {
  frames = retainShadowGroup(previous.frames, frames);
  const sameViewport = (!previous.batch && !previous.occluders) || (previous.frames[0].viewportWidth === frames[0]?.viewportWidth
    && previous.frames[0].viewportHeight === frames[0]?.viewportHeight);
  const zooming = motion === "zoom";
  const sameClip = !previous.occluders || previous.zooming === zooming;
  if (!previous.transform && sameClip && sameViewport && sameShapeShadowFrames(previous.frames, frames)) return previous;
  const layers = planShadowLayers(frames, isWebKitCanvas());
  if (layers) return { frames, zooming: !!layers.occluders && zooming, transform: null, ...layers };
  const transform = motion && !previous.batch && !previous.occluders && rectangleShadowTransform(previous.frames, frames, motion);
  if (transform) return { frames: previous.frames, transform };
  return { frames, transform: null };
}
