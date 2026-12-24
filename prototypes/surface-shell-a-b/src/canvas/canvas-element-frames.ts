import { sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawImageElement } from "@excalidraw/excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import { getImageCornerRadius } from "./material-appearance";
import { getShapeFillMode, isBasicShapeElement } from "./shape-colors";
import type { FocusFrameGeometry } from "./element-focus";

export type ElementFocusFrame = FocusFrameGeometry & {
  elementId: ExcalidrawElement["id"];
  viewportHeight: number;
  viewportWidth: number;
};

export type ShapeShadowFrame = ElementFocusFrame & {
  cornerRadius: number;
  opacity: number;
  shapeType: "rectangle" | "ellipse" | "diamond";
};

const elementFocusPadding = 10;

export function getElementFocusFrame(element: ExcalidrawElement, appState: AppState, rootBounds: DOMRectReadOnly, paddingOverride?: number): ElementFocusFrame {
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

export function getShapeShadowFrames(elements: readonly ExcalidrawElement[], appState: AppState, root: HTMLDivElement | null): ShapeShadowFrame[] {
  if (!root) return [];
  let bounds: DOMRectReadOnly | undefined;
  return elements.flatMap(element => {
    if (!isBasicShapeElement(element) || element.isDeleted || element.link || element.opacity <= 0
      || getShapeFillMode(element) === "empty") return [];
    const frame = getElementFocusFrame(element, appState, bounds ??= root.getBoundingClientRect(), 0);
    if (frame.width <= 0 || frame.height <= 0) return [];
    return [{
      ...frame,
      cornerRadius: element.roundness ? Math.min(24 * appState.zoom.value, frame.width / 8, frame.height / 8) : 0,
      opacity: element.opacity / 100,
      shapeType: element.type as ShapeShadowFrame["shapeType"],
    }];
  });
}

export function sameElementFocusFrames(previous: readonly ElementFocusFrame[], next: readonly ElementFocusFrame[]) {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  return previous.every((frame, index) => {
    const nextFrame = next[index];
    return frame.elementId === nextFrame.elementId
      && Math.abs(frame.angle - nextFrame.angle) < 0.001
      && Math.abs(frame.centerX - nextFrame.centerX) < 0.1
      && Math.abs(frame.centerY - nextFrame.centerY) < 0.1
      && Math.abs(frame.height - nextFrame.height) < 0.1
      && Math.abs(frame.viewportHeight - nextFrame.viewportHeight) < 0.1
      && Math.abs(frame.viewportWidth - nextFrame.viewportWidth) < 0.1
      && Math.abs(frame.width - nextFrame.width) < 0.1;
  });
}

export type ImageAppearanceFrame = ElementFocusFrame & { cornerRadius: number; opacity: number };

export function getImageAppearanceFrames(
  images: readonly ExcalidrawImageElement[], appState: AppState, root: HTMLDivElement | null, shadows: boolean,
): ImageAppearanceFrame[] {
  if (!root) return [];
  // Read layout only for the first visible frame. Never reuse bounds across scene changes.
  let bounds: DOMRectReadOnly | undefined;
  const frames: ImageAppearanceFrame[] = [];
  for (const image of images) {
    if (!shadows && !image.roundness) continue;
    const frame = getElementFocusFrame(image, appState, bounds ??= root.getBoundingClientRect());
    frames.push({ ...frame, cornerRadius: getImageCornerRadius(image) * appState.zoom.value, opacity: image.opacity / 100 });
  }
  return frames;
}

export function sameImageAppearanceFrames(previous: readonly ImageAppearanceFrame[], next: readonly ImageAppearanceFrame[]) {
  return sameElementFocusFrames(previous, next) && previous.every((frame, index) => (
    Math.abs(frame.cornerRadius - next[index].cornerRadius) < 0.1 && frame.opacity === next[index].opacity
  ));
}

export function sameShapeShadowFrames(previous: readonly ShapeShadowFrame[], next: readonly ShapeShadowFrame[]) {
  return sameElementFocusFrames(previous, next) && previous.every((frame, index) =>
    frame.shapeType === next[index].shapeType
    && Math.abs(frame.cornerRadius - next[index].cornerRadius) < 0.1
    && frame.opacity === next[index].opacity);
}
