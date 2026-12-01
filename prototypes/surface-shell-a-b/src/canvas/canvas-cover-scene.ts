import { coverPolygonBounds, coverSweepPath } from "./cover-sweep-geometry";
import { convertToExcalidrawElements, newElementWith, sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import type { AppState } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement, ExcalidrawImageElement } from "@excalidraw/excalidraw/element/types";
import { canvasCoverGroupId, canvasCoverStrokeWidth, isPlainCanvasCoverTarget } from "./canvas-cover-target";
import type { CoverSweepGeometry } from "./cover-sweep-geometry";
import { isLocalVideoMaterialElement } from "./video-embed";
import { isInteractiveHtmlMaterialElement } from "./interactive-html-embed";
import { isYouTubeMaterialElement } from "./youtube-embed";
import { imageAnnotationGroupId } from "./image-annotation-groups";
import { isEmbeddedAppElement } from "../embedded-apps";
import {
  imageCoverRectToScene,
  imageCoverRole,
  isImageCoverElement,
  isImageCoverFull,
  nearestImageCoverEdge,
  type ImageCoverEdge,
  type ImageCoverRect,
} from "./image-cover";
import { coverRectForTarget, isShapedCoverTarget, shapedCoverGeometry } from "./canvas-cover-geometry";

export type CoverTarget = ExcalidrawElement;

export type ImageCoverFrame = {
  angle: number;
  centerX: number;
  centerY: number;
  coverId: ExcalidrawElement["id"];
  height: number;
  imageId: ExcalidrawImageElement["id"];
  isFull: boolean;
  isProjectedMaterial: boolean;
  geometry: CoverSweepGeometry;
  width: number;
};

export function sameImageCoverFrame(previous: ImageCoverFrame | null, next: ImageCoverFrame | null) {
  if (previous === next) return true;
  if (!previous || !next || previous.coverId !== next.coverId || previous.imageId !== next.imageId) return false;
  return Math.abs(previous.angle - next.angle) < 0.001
    && Math.abs(previous.centerX - next.centerX) < 0.1
    && Math.abs(previous.centerY - next.centerY) < 0.1
    && Math.abs(previous.height - next.height) < 0.1
    && previous.isFull === next.isFull
    && previous.isProjectedMaterial === next.isProjectedMaterial
    && coverSweepPath(previous.geometry) === coverSweepPath(next.geometry)
    && Math.abs(previous.width - next.width) < 0.1;
}

export function sameImageCoverFrames(previous: readonly ImageCoverFrame[], next: readonly ImageCoverFrame[]) {
  return previous.length === next.length
    && previous.every((frame, index) => sameImageCoverFrame(frame, next[index] ?? null));
}

export function shapedCoverElement(target: ExcalidrawElement, rect: ImageCoverRect, previous?: ExcalidrawElement,
  prepared?: ReturnType<typeof shapedCoverGeometry>): ExcalidrawElement {
  const geometry = prepared ?? shapedCoverGeometry(target, rect, canvasCoverStrokeWidth(target, rect) / 2);
  const { empty, ...position } = geometry;
  const template = previous?.type === "line" ? previous : convertToExcalidrawElements([{
    type: "line", ...position, backgroundColor: "#3e4854", fillStyle: "solid",
    strokeColor: "transparent", strokeWidth: 0, opacity: empty ? 0 : 100,
    roughness: 0, roundness: null, startArrowhead: null, endArrowhead: null,
  }])[0];
  const baseline = previous && previous.type !== "line"
    ? { ...template, id: previous.id, version: previous.version, versionNonce: previous.versionNonce,
      index: previous.index, seed: previous.seed, groupIds: previous.groupIds, customData: previous.customData }
    : template;
  return newElementWith(baseline, {
    ...position,
    backgroundColor: "#3e4854", fillStyle: "solid", strokeColor: "transparent",
    strokeWidth: 0, roughness: 0, roundness: null,
    customData: { ...previous?.customData, imageId: target.id, role: imageCoverRole, coverRect: rect },
    groupIds: previous?.groupIds ?? [coverBundleGroupId(target)],
    opacity: empty ? 0 : 100,
  });
}

export function reconcileCanvasCoverContours(elements: readonly ExcalidrawElement[]) {
  const targets = new Map(elements.filter(element => isPlainCanvasCoverTarget(element) || isShapedCoverTarget(element)).map(element => [element.id, element]));
  let changed = false;
  const repaired = elements.map(element => {
    if (element.isDeleted || !isImageCoverElement(element)) return element;
    const targetId = element.customData?.imageId;
    const target = typeof targetId === "string" ? targets.get(targetId) : null;
    if (!target) return element;
    const rect = coverRectForTarget(target, element);
    if (isShapedCoverTarget(target)) {
      const geometry = shapedCoverGeometry(target, rect, canvasCoverStrokeWidth(target, rect) / 2);
      if (element.type === "line"
        && Math.abs(element.x - geometry.x) < 0.000001 && Math.abs(element.y - geometry.y) < 0.000001
        && Math.abs(element.width - geometry.width) < 0.000001 && Math.abs(element.height - geometry.height) < 0.000001
        && Math.abs(element.angle - geometry.angle) < 0.000001 && element.opacity === (geometry.empty ? 0 : 100)
        && element.strokeWidth === 0 && element.strokeColor === "transparent"
        && element.backgroundColor === "#3e4854" && element.fillStyle === "solid"
        && element.roughness === 0 && element.roundness === null
        && element.points.length === geometry.points.length
        && element.points.every((point, index) => Math.abs(point[0] - geometry.points[index][0]) < 0.000001
          && Math.abs(point[1] - geometry.points[index][1]) < 0.000001)
        && rect.x === (element.customData?.coverRect as ImageCoverRect | undefined)?.x
        && rect.y === (element.customData?.coverRect as ImageCoverRect | undefined)?.y
        && rect.width === (element.customData?.coverRect as ImageCoverRect | undefined)?.width
        && rect.height === (element.customData?.coverRect as ImageCoverRect | undefined)?.height) return element;
      changed = true;
      return shapedCoverElement(target, rect, element, geometry);
    }
    const width = canvasCoverStrokeWidth(target, rect);
    if (element.strokeWidth === width) return element;
    changed = true;
    return newElementWith(element, { strokeWidth: width });
  });
  return { changed, elements: repaired };
}

export function isCoverTarget(element: ExcalidrawElement): element is CoverTarget {
  return (element.type === "image" && !element.isDeleted)
    || isVideoMaterialElement(element)
    || isInteractiveHtmlMaterialElement(element)
    || isEmbeddedAppElement(element)
    || isPlainCanvasCoverTarget(element);
}

export function coverBundleGroupId(target: ExcalidrawElement) {
  return isPlainCanvasCoverTarget(target)
    ? canvasCoverGroupId(target.id)
    : imageAnnotationGroupId(target.id);
}

export function getImageCoverEdge(element: ExcalidrawElement, rect: ImageCoverRect): ImageCoverEdge {
  const storedEdge = element.customData?.coverEdge;
  const fallback = storedEdge === "left" || storedEdge === "right" || storedEdge === "top" || storedEdge === "bottom"
    ? storedEdge
    : "right";
  return nearestImageCoverEdge(rect, fallback);
}

export function isVideoMaterialElement(element: ExcalidrawElement | null | undefined): element is ExcalidrawElement {
  return Boolean(element && (isYouTubeMaterialElement(element) || isLocalVideoMaterialElement(element)));
}

export function getImageCoverFrame(
  image: CoverTarget,
  cover: ExcalidrawElement,
  appState: AppState,
  root: HTMLDivElement | null,
  forSweep = false,
): ImageCoverFrame | null {
  if (!root) return null;
  const rect = coverRectForTarget(image, cover);
  const aperture = imageCoverRectToScene(image, rect);
  const polygon = cover.type === "line" ? coverPolygonBounds(cover.points) : null;
  const bounds = forSweep ? { ...cover, x: cover.x + (polygon?.x ?? 0), y: cover.y + (polygon?.y ?? 0) } : aperture;
  const center = sceneCoordsToViewportCoords({
    sceneX: bounds.x + bounds.width / 2,
    sceneY: bounds.y + bounds.height / 2,
  }, appState);
  const rootBounds = root.getBoundingClientRect();
  return {
    angle: bounds.angle,
    centerX: center.x - rootBounds.left,
    centerY: center.y - rootBounds.top,
    coverId: cover.id,
    height: Math.abs(bounds.height) * appState.zoom.value,
    imageId: image.id,
    isFull: isImageCoverFull(rect),
    isProjectedMaterial: isVideoMaterialElement(image) || isInteractiveHtmlMaterialElement(image) || isEmbeddedAppElement(image),
    geometry: cover.type === "line"
      ? { type: "polygon", roundness: null, points: polygon!.points, strokeWidth: 0,
          width: Math.abs(bounds.width), height: Math.abs(bounds.height) }
      : { type: cover.type === "ellipse" || cover.type === "diamond" ? cover.type : "rectangle",
          roundness: cover.roundness, strokeWidth: cover.strokeWidth,
          width: Math.abs(bounds.width), height: Math.abs(bounds.height) },
    width: Math.abs(bounds.width) * appState.zoom.value,
  };
}
