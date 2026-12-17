import type { AppState } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { isEmbeddedAppElement } from "../embedded-apps.ts";
import { isInteractiveHtmlMaterialElement } from "./interactive-html-embed.ts";
import { isYouTubeMaterialElement } from "./youtube-embed.ts";
import { imageCoverTarget } from "./image-cover.ts";
import { materialAnnotationGroupIds } from "./image-annotation-selection.ts";

type BundleElement = {
  id: string;
  groupIds: readonly string[];
  isDeleted?: boolean;
  customData?: Record<string, unknown>;
};

// A covered note belongs to its sheet, but the cover references only the
// note. Resolve owners before filtering so native paint order is preserved.
function movesWithOwner(element: BundleElement, ids: ReadonlySet<string>) {
  const owner = imageCoverTarget(element);
  return ids.has(element.id) || (owner !== undefined && ids.has(owner));
}

export function getMaterialBundleElements<Element extends BundleElement>(
  elements: readonly Element[],
  materialId: string,
  groupId: string | readonly string[],
  coverId?: string,
) {
  const groups = typeof groupId === "string" ? [groupId] : groupId;
  const ids = new Set<string>();
  for (const element of elements) {
    if (element.isDeleted) continue;
    if (element.id === materialId || element.id === coverId || groups.some(id => element.groupIds.includes(id))) {
      ids.add(element.id);
    }
  }
  return elements.filter(element => !element.isDeleted && movesWithOwner(element, ids));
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

// DOM overlays own the pointer, so the engine cannot extend the drag to
// the current selection or carry the labels of selected shapes for us.
export function extendMaterialDragSelection(
  elements: readonly ExcalidrawElement[],
  target: ExcalidrawElement,
  bundle: { members: readonly ExcalidrawElement[]; selectedGroupIds: AppState["selectedGroupIds"] },
  state: Pick<AppState, "selectedElementIds" | "selectedGroupIds">,
) {
  if (!state.selectedElementIds[target.id]) return bundle;
  const ids = new Set(bundle.members.map(element => element.id));
  const others = elements.filter(element => !element.isDeleted && !element.locked
    && state.selectedElementIds[element.id] && !ids.has(element.id));
  if (!others.length) return bundle;

  const selectedGroupIds = { ...state.selectedGroupIds, ...bundle.selectedGroupIds };
  const groups = new Set<string>();
  for (const element of others) {
    ids.add(element.id);
    if (movesWithMaterialAnnotations(element)) {
      for (const group of materialAnnotationGroupIds(element)) groups.add(group);
    }
  }
  for (const element of elements) {
    if (element.isDeleted || ids.has(element.id)) continue;
    for (const group of element.groupIds) {
      if (groups.has(group)) {
        ids.add(element.id);
        selectedGroupIds[group] = true;
      }
    }
  }
  const members = elements.filter(element => !element.isDeleted && (movesWithOwner(element, ids)
    || (element.type === "text" && element.containerId && ids.has(element.containerId))));
  return { members, selectedGroupIds };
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
