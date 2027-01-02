import { rollerFrame, rollerGroups } from "./roller-groups";
import { newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { canvasCoverGroupId, canvasCoverStrokeWidth, isPlainCanvasCoverTarget } from "./canvas-cover-target";

import { isLocalVideoMaterialElement } from "./video-embed";
import { isInteractiveHtmlMaterialElement } from "./interactive-html-embed";
import { isYouTubeMaterialElement } from "./youtube-embed";
import { imageAnnotationGroupId } from "./image-annotation-groups";
import { isEmbeddedAppElement } from "../embedded-apps";
import { imageCoverRectToScene, isImageCoverElement, type ImageCoverEdge } from "./image-cover";
import { coverRectForTarget } from "./canvas-cover-geometry";
export type CoverTarget = ExcalidrawElement;

export function reconcileCanvasCoverContours(elements: readonly ExcalidrawElement[]) {
  const groups = rollerGroups(elements);
  const targets = new Map(elements.filter((element) => isCoverTarget(element)).map((element) => [element.id, element]));
  let changed = false;
  const repaired = elements.map((element) => {
    if (element.isDeleted || !isImageCoverElement(element)) return element;
    const targetId = element.customData?.imageId;
    const target = typeof targetId === "string" ? targets.get(targetId) : null;
    if (!target) return element;
    if (element.customData?.roller === 1 && groups.has(target.id)) {
      const geometry = imageCoverRectToScene(rollerFrame(target, groups), element.customData.coverRect);
      if (
        Math.abs(element.x - geometry.x) +
          Math.abs(element.y - geometry.y) +
          Math.abs(element.width - geometry.width) +
          Math.abs(element.height - geometry.height) +
          Math.abs(element.angle - geometry.angle) <
        0.001
      )
        return element;
      changed = true;
      return newElementWith(element, geometry);
    }
    const rect = coverRectForTarget(target, element);
    const width = canvasCoverStrokeWidth(target, rect);
    if (element.strokeWidth === width) return element;
    changed = true;
    return newElementWith(element, { strokeWidth: width });
  });
  return { changed, elements: repaired };
}

export function isCoverTarget(element: ExcalidrawElement): element is CoverTarget {
  return (
    (!element.isDeleted &&
      (element.type === "image" ||
        element.customData?.materialKind === "audio" ||
        element.customData?.materialKind === "link")) ||
    isVideoMaterialElement(element) ||
    isInteractiveHtmlMaterialElement(element) ||
    isEmbeddedAppElement(element) ||
    isPlainCanvasCoverTarget(element)
  );
}

export function coverBundleGroupId(target: ExcalidrawElement) {
  return isPlainCanvasCoverTarget(target) ? canvasCoverGroupId(target.id) : imageAnnotationGroupId(target.id);
}

export function getImageCoverEdge(element: ExcalidrawElement): ImageCoverEdge {
  const storedEdge = element.customData?.coverEdge;
  const fallback =
    storedEdge === "left" || storedEdge === "right" || storedEdge === "top" || storedEdge === "bottom"
      ? storedEdge
      : "right";
  return fallback;
}

export function isVideoMaterialElement(element: ExcalidrawElement | null | undefined): element is ExcalidrawElement {
  return Boolean(element && (isYouTubeMaterialElement(element) || isLocalVideoMaterialElement(element)));
}
