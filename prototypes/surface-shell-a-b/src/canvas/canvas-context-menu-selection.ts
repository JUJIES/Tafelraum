import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import { getCanvasAnnotationEditingGroupId } from "./image-annotation-selection";
import { resolveAnnotationSelectionIntent } from "./annotation-move";
import { getMaterialMoveSelection } from "./material-bundle-drag";
import { isInteractiveHtmlMaterialElement } from "./interactive-html-embed";

type ContextSelection = Pick<AppState, "selectedElementIds" | "selectedGroupIds" | "editingGroupId">;

function activeIds(ids: Readonly<Record<string, boolean>>): Record<string, true> {
  return Object.fromEntries(Object.keys(ids).filter(id => ids[id]).map(id => [id, true as const]));
}

export function resolveContextMenuSelection(
  target: ExcalidrawElement,
  elements: readonly ExcalidrawElement[],
  selection: ContextSelection,
): ContextSelection {
  const isHtmlSheet = isInteractiveHtmlMaterialElement(target);
  const selectedIds = activeIds(selection.selectedElementIds);
  if (selectedIds[target.id] && (!isHtmlSheet || Object.keys(selectedIds).length > 1)) {
    return {
      selectedElementIds: selectedIds,
      selectedGroupIds: activeIds(selection.selectedGroupIds),
      editingGroupId: selection.editingGroupId,
    };
  }

  if (isHtmlSheet) {
    const {members, selectedGroupIds} = getMaterialMoveSelection(elements, target);
    return {
      selectedElementIds: Object.fromEntries(members.map(element => [element.id, true])),
      selectedGroupIds,
      editingGroupId: null,
    };
  }

  const intent = resolveAnnotationSelectionIntent(target, elements);
  if (intent?.mode === "annotation") {
    return {
      selectedElementIds: { [target.id]: true },
      selectedGroupIds: {},
      editingGroupId: getCanvasAnnotationEditingGroupId(target),
    };
  }

  const groupId = intent?.groupId ?? target.groupIds.at(-1);
  const members = groupId
    ? elements.filter(element => !element.isDeleted && element.groupIds.includes(groupId))
    : [target];
  return {
    selectedElementIds: Object.fromEntries(members.map(element => [element.id, true])),
    selectedGroupIds: groupId && members.length > 1 ? { [groupId]: true } : {},
    editingGroupId: null,
  };
}
