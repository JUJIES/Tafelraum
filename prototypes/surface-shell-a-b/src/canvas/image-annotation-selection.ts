const imageAnnotationGroupPrefix = "tafelraum-image-annotations:";
export const shapeAnnotationGroupPrefix = "tafelraum-shape-annotations:";

type GroupedCanvasElement = {
  containerId?: string | null;
  customData?: Record<string, unknown>;
  groupIds: readonly string[];
  id?: string;
  isDeleted?: boolean;
  type: string;
};

export function readCanvasSelection<T extends {id: string; isDeleted?: boolean}>(
  elements: readonly T[],
  state: {selectedElementIds: Readonly<Record<string, boolean>>; selectedGroupIds: Readonly<Record<string, boolean>>},
) {
  return {
    selectedElements: elements.filter(element => !element.isDeleted && state.selectedElementIds[element.id]),
    selectedGroupIds: Object.keys(state.selectedGroupIds).filter(id => state.selectedGroupIds[id]),
  };
}

// Quick actions belong to a selected material, never to an old group left in the editor state.
export function selectedMaterialTarget<T extends Pick<GroupedCanvasElement, "groupIds" | "isDeleted">>(
  selected: readonly T[],
  groupIds: readonly string[],
  matches: (element: T) => boolean,
): T | null {
  if (selected.length === 1) return !selected[0].isDeleted && matches(selected[0]) ? selected[0] : null;
  for (const id of groupIds) {
    const target = selected.find(element => !element.isDeleted && element.groupIds.includes(id) && matches(element));
    if (target) return target;
  }
  return null;
}

// Resolve each in-progress annotation once, even when several worksheets overlap.
export function pendingAnnotationsByTarget(
  liveElements: ReadonlyMap<string, {x: number; y: number; width: number; height: number}>,
  pendingIds: ReadonlySet<string>,
  targetAt: (center: {x: number; y: number}) => {id: string} | null,
) {
  const targets = new Map<string, Set<string>>();
  for (const id of pendingIds) {
    const candidate = liveElements.get(id);
    if (!candidate) continue;
    const target = targetAt({
      x: candidate.x + candidate.width / 2, y: candidate.y + candidate.height / 2,
    });
    if (!target) continue;
    const ids = targets.get(target.id) ?? new Set<string>();
    ids.add(id);
    targets.set(target.id, ids);
  }
  return targets;
}

const independentShapeTypes = new Set(["diamond", "ellipse", "rectangle"]);

export function isIndependentMaterialAnnotation(element:Pick<GroupedCanvasElement,'type'|'customData'|'containerId'>) {
  return (element.type==='text'&&!element.containerId)||element.type==='freedraw'
    ||(element.type==='line'&&['ink-pen','marker-ribbon'].includes(String(element.customData?.role)));
}

export function imageAnnotationGroupId(imageId: string) {
  return `${imageAnnotationGroupPrefix}${imageId}`;
}

// Native paste renames the innermost material group. Later annotations
// can already use the ID-based group on that same pasted sheet.
export function materialAnnotationGroupIds(material: {
  id: string;
  groupIds?: readonly string[];
  customData?: Record<string, unknown>;
}) {
  const canonical = imageAnnotationGroupId(material.id);
  const kind = material.customData?.materialKind;
  const inner = material.groupIds?.[0];
  return (kind === "interactive-html" || kind === "youtube") && inner && inner !== canonical
    ? [inner, canonical] : [canonical];
}

export function isImageAnnotationGroupId(groupId: string) {
  return groupId.startsWith(imageAnnotationGroupPrefix);
}

export function shapeAnnotationGroupId(shapeId: string) {
  return `${shapeAnnotationGroupPrefix}${shapeId}`;
}

export function isShapeAnnotationGroupId(groupId: string) {
  return groupId.startsWith(shapeAnnotationGroupPrefix);
}

export function isCanvasAnnotationGroupId(groupId: string) {
  return isImageAnnotationGroupId(groupId) || isShapeAnnotationGroupId(groupId);
}

export function isIndependentCanvasShape(element: Pick<GroupedCanvasElement, "customData" | "type">) {
  return independentShapeTypes.has(element.type)
    && element.customData?.role !== "image-cover"
    && typeof element.customData?.materialKind !== "string"
    && element.customData?.surfaceKind !== "embedded-app";
}

export function independentShapeIds(elements: readonly GroupedCanvasElement[]) {
  return new Set(elements.flatMap((element) => (
    !element.isDeleted && element.id && isIndependentCanvasShape(element) ? [element.id] : []
  )));
}

export function imageGroupIdsAfterIndependentShapeDetach(
  element: GroupedCanvasElement,
  shapeIds: ReadonlySet<string>,
) {
  const belongsToIndependentShape = Boolean(element.id && shapeIds.has(element.id))
    || (element.type === "text" && typeof element.containerId === "string" && shapeIds.has(element.containerId));
  return belongsToIndependentShape
    ? element.groupIds.filter((groupId) => !isImageAnnotationGroupId(groupId))
    : element.groupIds;
}

export function getCanvasAnnotationSelectionIntent(element: GroupedCanvasElement) {
  const groupId = element.groupIds.find(isCanvasAnnotationGroupId);
  if (!groupId) return null;

  if (isShapeAnnotationGroupId(groupId)) {
    const shapeId = groupId.slice(shapeAnnotationGroupPrefix.length);
    return {
      groupId,
      mode: element.id === shapeId || element.containerId === shapeId || element.customData?.role === "image-cover"
        ? "bundle" as const : "annotation" as const,
    };
  }

  const isProjectedMaterial = element.customData?.materialKind === "youtube"
    || element.customData?.materialKind === "video"
    || element.customData?.materialKind === "interactive-html"
    || element.customData?.surfaceKind === "embedded-app";

  return {
    groupId,
    mode: element.type === "image" || element.customData?.role === "image-cover" || isProjectedMaterial
      ? "bundle" as const
      : "annotation" as const,
  };
}

/** A standalone text is selected directly. Its material group still owns the
 * binding, but entering engine group-edit mode would outline the whole sheet. */
export function getCanvasAnnotationEditingGroupId(element: GroupedCanvasElement) {
  const intent = getCanvasAnnotationSelectionIntent(element);
  return intent?.mode === "annotation" && !(isIndependentMaterialAnnotation(element)&&!isShapeAnnotationGroupId(intent.groupId))
    ? intent.groupId : null;
}

export function preservesIndependentImageAnnotationMultiSelection(
  elementId: string,
  groupId: string,
  editingGroupId: string | null,
  selectedElementIds: Readonly<Record<string, boolean>>,
  selectedGroupIds: Readonly<Record<string, boolean>>,
  elements: readonly GroupedCanvasElement[] = [],
) {
  if (!selectedElementIds[elementId] || editingGroupId === groupId) return false;
  // A single selected sheet can contain many selected annotations. Keep
  // their individual gesture unless the selection extends beyond the sheet.
  if (selectedGroupIds[groupId]) {
    return elements.some(element => element.id && !element.isDeleted
      && selectedElementIds[element.id] && !element.groupIds.includes(groupId));
  }
  return Object.values(selectedElementIds).filter(Boolean).length > 1;
}
