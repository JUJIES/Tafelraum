// One lookup per change. Most camera updates need no ID lookups. Native edits
// may mutate a scene array in place, so never reuse this index across changes.
export function createCanvasElementLookup<T extends { id: string }>(elements: readonly T[]) {
  let elementsById: Map<string, T> | undefined;
  return (): ReadonlyMap<string, T> => {
    if (!elementsById) {
      elementsById = new Map<string, T>();
      for (const element of elements) elementsById.set(element.id, element);
    }
    return elementsById;
  };
}
