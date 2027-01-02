import { isShapeAnnotationGroupId, shapeAnnotationGroupPrefix } from "./image-annotation-selection.ts";
import { isMarkerRibbonElement } from "./marker-stroke.ts";

type Item = {
  id: string;
  type: string;
  index?: string | null;
  isDeleted?: boolean;
  groupIds: readonly string[];
  containerId?: string | null;
  customData?: Record<string, unknown> | null;
};

export function isShapeInkAnnotation(element: Item) {
  return element.type === "freedraw" || isMarkerRibbonElement(element);
}

// Native groups control selection, not paint order. Keep the shape at its
// scene position, its bound label next, then its strokes in drawing order.
// Only confirmed, live owners from reconciliation are eligible.
export function orderShapeAnnotations<T extends Item>(elements: readonly T[], owners: ReadonlySet<string>): readonly T[] {
  if (!owners.size) return elements;
  const children = new Map<string, T[]>();
  const attached = new Set<T>();
  let adjacentOwner: string | undefined;
  for (const element of elements) {
    if (element.isDeleted) {
      adjacentOwner = undefined;
      continue;
    }
    const label = element.type === "text";
    const owner = label ? element.containerId : isShapeInkAnnotation(element)
      ? element.groupIds.find(isShapeAnnotationGroupId)?.slice(shapeAnnotationGroupPrefix.length) : null;
    if (!owner || !owners.has(owner)) {
      adjacentOwner = owners.has(element.id) ? element.id : undefined;
      continue;
    }
    const group = children.get(owner) ?? [];
    // Let Excalidraw assign a fresh fractional index to displaced children
    // instead of renumbering unrelated shapes after an old appended stroke.
    const child = element.index && adjacentOwner !== owner ? { ...element, index: null } : element;
    if (label) group.unshift(child);
    else group.push(child);
    children.set(owner, group);
    attached.add(element);
  }
  const ordered: T[] = [];
  for (const element of elements) {
    if (attached.has(element)) continue;
    ordered.push(element);
    const group = children.get(element.id);
    if (group) for (const child of group) ordered.push(child);
  }
  return ordered.every((element, index) => elements[index] === element) ? elements : ordered;
}
