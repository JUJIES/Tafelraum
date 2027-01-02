import { isCanvasAnnotationGroupId } from "./image-annotation-selection.ts";

/** Both canvases erase ink only. Marker ribbons use native line geometry. */
export const eraserLockStateKey = "tafelraumEraserLockState";
export const eraserAnnotationGroupIdsKey = "tafelraumEraserImageGroupIds";
const eraserOriginalGroupOrderKey = "tafelraumEraserOriginalGroupOrder";
const eraserOriginalCustomDataKey = "tafelraumEraserOriginalCustomData";

type EraserElement = {
  groupIds: readonly string[];
  locked?: boolean;
  customData?: Record<string, unknown> | null;
};

export function getStoredEraserAnnotationGroupIds(element: EraserElement) {
  const groups = element.customData?.[eraserAnnotationGroupIdsKey];
  const original = element.customData?.[eraserOriginalGroupOrderKey];
  return Array.isArray(groups)
    ? groups.filter((id): id is string => typeof id === "string" &&
      (isCanvasAnnotationGroupId(id) || (Array.isArray(original) && original.includes(id))))
    : null;
}

/** Read-only canonical view of the engine's temporary eraser adaptation.
 * Keep real locks and exact bindings; never infer either from overlap. */
export function withoutTemporaryEraserState<T extends EraserElement>(elements: readonly T[]): readonly T[] {
  let changed = false;
  const restored = elements.map(element => {
    const groups = getStoredEraserAnnotationGroupIds(element);
    const lock = element.customData?.[eraserLockStateKey];
    if (groups === null && typeof lock !== "boolean") return element;
    const customData = {...element.customData};
    const originalCustomData = customData[eraserOriginalCustomDataKey];
    const originalGroupOrder = customData[eraserOriginalGroupOrderKey];
    delete customData[eraserAnnotationGroupIdsKey];
    delete customData[eraserLockStateKey];
    delete customData[eraserOriginalCustomDataKey];
    delete customData[eraserOriginalGroupOrderKey];
    let groupIds = element.groupIds;
    if (groups !== null) {
      const remaining = new Set([...groupIds, ...groups]);
      const inOriginalOrder = Array.isArray(originalGroupOrder)
        ? originalGroupOrder.filter((id): id is string => typeof id === "string" && remaining.delete(id))
        : [];
      groupIds = [...inOriginalOrder, ...remaining];
    }
    const restoredCustomData = Object.keys(customData).length ? customData
      : originalCustomData === "missing" ? undefined
      : originalCustomData === "null" ? null : customData;
    changed = true;
    return {...element, customData:restoredCustomData,
      groupIds,
      locked: typeof lock === "boolean" ? lock : element.locked,
    };
  });
  return changed ? restored : elements;
}

/** Engine-only view. Pure so canonical Room edits/history retain their exact
 * native revision when the teacher happens to have the eraser selected. */
export function withTemporaryEraserState<T extends EraserElement & {type:string;id?:string;isDeleted?:boolean}>(elements:readonly T[], protectedInk?:ReadonlySet<string>):readonly T[] {
  let changed = false;
  const adapted = elements.map(element=>{
    // Native deletion expands a hit to the whole group, even locked members.
    // Isolate every erasable stroke, including nested and cover bindings.
    const ink=isErasableInk(element);
    const groups=ink ? element.groupIds : element.groupIds.filter(isCanvasAnnotationGroupId);
    const shielded=!!element.id && !!protectedInk?.has(element.id);
    if(protectedInk && ink && element.customData?.role!=="marker-ribbon"
      && element.customData?.[eraserLockStateKey]===false && element.locked!==shielded){
      changed=true;
      return {...element,locked:shielded};
    }
    const storesGroups=groups.length>0&&getStoredEraserAnnotationGroupIds(element)===null;
    const storesLock=(shielded||!ink||element.customData?.role==='marker-ribbon')
      &&!element.isDeleted&&element.customData?.[eraserLockStateKey]===undefined;
    if(!storesGroups&&!storesLock)return element;
    changed = true;
    return {...element,customData:{...element.customData,
      ...(element.customData == null
        ? {[eraserOriginalCustomDataKey]:element.customData === null ? "null" : "missing"}
        : {}),
      ...(storesGroups?{[eraserAnnotationGroupIdsKey]:groups,
        [eraserOriginalGroupOrderKey]:element.groupIds}:{}),
      ...(storesLock?{[eraserLockStateKey]:Boolean(element.locked)}:{})},
      groupIds:storesGroups&&ink?[]:storesGroups?element.groupIds.filter(id=>!isCanvasAnnotationGroupId(id)):element.groupIds,
      locked:storesLock?true:element.locked};
  });
  return changed ? adapted : elements;
}

export function isErasableInk(element: {
  type: string;
  locked?: boolean;
  isDeleted?: boolean;
  customData?: Record<string, unknown> | null;
}) {
  const originalLock = element.customData?.[eraserLockStateKey];
  return !(typeof originalLock === "boolean" ? originalLock : element.locked) && !element.isDeleted
    && !element.customData?.materialKind && !element.customData?.surfaceKind
    && (element.type === "freedraw"
      || (element.type === "line" && (element.customData?.role === "marker-ribbon"
        || element.customData?.role === "ink-pen")));
}

/** Excalidraw may deliver the scene after the eraser was both entered and
 * left. Even then, distinct objects with the same canonical data are not an edit. */
type RevisionedElement = EraserElement & { id: string; version: number; versionNonce: number };
export function sameCanvasElementOutsideEraser(a: RevisionedElement, b: RevisionedElement) {
  if (a === b) return true;
  if (a.id !== b.id || a.version !== b.version || a.versionNonce !== b.versionNonce) return false;
  const [first, second] = withoutTemporaryEraserState([a, b]);
  return JSON.stringify(first) === JSON.stringify(second);
}
