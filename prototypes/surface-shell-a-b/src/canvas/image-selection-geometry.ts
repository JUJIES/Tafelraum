import type { CSSProperties } from "react";

import { getCommonBounds, sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawImageElement } from "@excalidraw/excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import type { ImageCropTrimHandle, NormalizedImageCropRect } from "./image-crop";
import { nativeRotationHandleOffset, rotateAroundCenter } from "./image-rotation-handle";

export type ImageControls = {
  imageId: ExcalidrawImageElement["id"];
  rotate: { x: number; y: number };
};

export type ImageCropSelectionFrame = {
  angle: number;
  centerX: number;
  centerY: number;
  height: number;
  imageId: ExcalidrawImageElement["id"];
  mode: "select" | "trim";
  naturalHeight: number;
  naturalWidth: number;
  rect: NormalizedImageCropRect | null;
  width: number;
};

export function getImageControls(
  element: ExcalidrawImageElement,
  selectedElements: readonly ExcalidrawElement[],
  appState: AppState,
  root: HTMLDivElement | null,
): ImageControls | null {
  if (!root) return null;

  const hasMultipleSelectedElements = selectedElements.length > 1;
  const selectionBounds = hasMultipleSelectedElements ? getCommonBounds(selectedElements) : null;
  const center = hasMultipleSelectedElements
    ? {
        x: (selectionBounds![0] + selectionBounds![2]) / 2,
        y: (selectionBounds![1] + selectionBounds![3]) / 2,
      }
    : { x: element.x + element.width / 2, y: element.y + element.height / 2 };
  const topCenter = hasMultipleSelectedElements
    ? { x: center.x, y: selectionBounds![1] }
    : rotateAroundCenter({ x: center.x, y: element.y }, center, element.angle);
  const topCenterViewport = sceneCoordsToViewportCoords({ sceneX: topCenter.x, sceneY: topCenter.y }, appState);
  const rootBounds = root.getBoundingClientRect();
  const selectionAngle = hasMultipleSelectedElements ? 0 : element.angle;
  const outward = { x: Math.sin(selectionAngle), y: -Math.cos(selectionAngle) };
  const offset = nativeRotationHandleOffset(hasMultipleSelectedElements);

  return {
    imageId: element.id,
    rotate: {
      x: topCenterViewport.x - rootBounds.left + outward.x * offset,
      y: topCenterViewport.y - rootBounds.top + outward.y * offset,
    },
  };
}

export function sameImageControls(previous: ImageControls | null, next: ImageControls | null) {
  if (previous === next) return true;
  if (!previous || !next || previous.imageId !== next.imageId) return false;
  return Math.abs(previous.rotate.x - next.rotate.x) < 0.1
    && Math.abs(previous.rotate.y - next.rotate.y) < 0.1;
}

export function sameImageCropSelectionFrame(previous: ImageCropSelectionFrame | null, next: ImageCropSelectionFrame | null) {
  if (previous === next) return true;
  if (!previous || !next || previous.imageId !== next.imageId) return false;
  const sameRect = previous.rect === next.rect || Boolean(previous.rect && next.rect
    && Math.abs(previous.rect.x - next.rect.x) < 0.0001
    && Math.abs(previous.rect.y - next.rect.y) < 0.0001
    && Math.abs(previous.rect.width - next.rect.width) < 0.0001
    && Math.abs(previous.rect.height - next.rect.height) < 0.0001);
  return previous.mode === next.mode
    && sameRect
    && previous.naturalHeight === next.naturalHeight
    && previous.naturalWidth === next.naturalWidth
    && Math.abs(previous.angle - next.angle) < 0.001
    && Math.abs(previous.centerX - next.centerX) < 0.1
    && Math.abs(previous.centerY - next.centerY) < 0.1
    && Math.abs(previous.height - next.height) < 0.1
    && Math.abs(previous.width - next.width) < 0.1;
}

export function getImageCropSelectionFrame(
  image: ExcalidrawImageElement,
  natural: { height: number; width: number },
  mode: ImageCropSelectionFrame["mode"],
  rect: NormalizedImageCropRect | null,
  appState: AppState,
  root: HTMLDivElement | null,
): ImageCropSelectionFrame | null {
  if (!root) return null;
  const center = sceneCoordsToViewportCoords({
    sceneX: image.x + image.width / 2,
    sceneY: image.y + image.height / 2,
  }, appState);
  const rootBounds = root.getBoundingClientRect();
  return {
    angle: image.angle,
    centerX: center.x - rootBounds.left,
    centerY: center.y - rootBounds.top,
    height: Math.abs(image.height) * appState.zoom.value,
    imageId: image.id,
    mode,
    naturalHeight: natural.height,
    naturalWidth: natural.width,
    rect,
    width: Math.abs(image.width) * appState.zoom.value,
  };
}

export function getImageCropTrimHandleStyle(
  handle: ImageCropTrimHandle,
  rect: NormalizedImageCropRect,
): CSSProperties {
  const left = `${rect.x * 100}%`;
  const right = `${(rect.x + rect.width) * 100}%`;
  const top = `${rect.y * 100}%`;
  const bottom = `${(rect.y + rect.height) * 100}%`;
  const width = `${rect.width * 100}%`;
  const height = `${rect.height * 100}%`;

  if (handle === "north" || handle === "south") {
    return { left, top: handle === "north" ? top : bottom, width };
  }
  if (handle === "west" || handle === "east") {
    return { height, left: handle === "west" ? left : right, top };
  }
  return {
    left: handle.includes("west") ? left : right,
    top: handle.includes("north") ? top : bottom,
  };
}
