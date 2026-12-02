import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { isEmbeddedAppElement } from "../embedded-apps.ts";
import { isInteractiveHtmlMaterialElement } from "./interactive-html-embed.ts";
import { isYouTubeMaterialElement } from "./youtube-embed.ts";
import { materialAnnotationGroupIds } from "./image-annotation-selection.ts";

type BundleElement = {
  id: string;
  groupIds: readonly string[];
  isDeleted?: boolean;
  customData?: Record<string, unknown>;
};

export function getMaterialBundleElements<Element extends BundleElement>(
  elements: readonly Element[],
  materialId: string,
  groupId: string | readonly string[],
) {
  const groups = typeof groupId === "string" ? [groupId] : groupId;
  return elements.filter((element) => (
    !element.isDeleted
    && (element.id === materialId || groups.some(id => element.groupIds.includes(id)))
  ));
}

export function movesWithMaterialAnnotations(element: ExcalidrawElement) {
  return isInteractiveHtmlMaterialElement(element) || isEmbeddedAppElement(element) || isYouTubeMaterialElement(element);
}

export function getMaterialMoveSelection<Element extends BundleElement>(
  elements: readonly Element[],
  material: Element,
) {
  const groups = materialAnnotationGroupIds(material);
  const members = getMaterialBundleElements(elements, material.id, groups);
  const selectedGroupIds = Object.fromEntries(groups
    .filter(id => members.some(member => member.id !== material.id && member.groupIds.includes(id)))
    .map(id => [id, true as const]));
  return {members, selectedGroupIds};
}

export function translateMaterialBundleElements<Element extends { id: string; x: number; y: number }>(
  elements: readonly Element[],
  startElements: readonly Element[],
  deltaX: number,
  deltaY: number,
  translate: (startElement: Element, x: number, y: number) => Element,
) {
  const startElementsById = new Map(startElements.map((element) => [element.id, element]));
  return elements.map((element) => {
    const startElement = startElementsById.get(element.id);
    return startElement
      ? translate(startElement, startElement.x + deltaX, startElement.y + deltaY)
      : element;
  });
}
