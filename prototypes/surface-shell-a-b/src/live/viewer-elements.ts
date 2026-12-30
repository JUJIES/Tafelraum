import type { PublicElement } from "../../../../shared/live-canvas/protocol";

type RenderedElement = { id: string };

/** The canonical Room scene supersedes matching previews even if the
 * final ink command was missed. Unrelated active previews remain visible. */
export function discardCommittedInkPreviews<T>(
  previews: Map<string,T>,
  elements: readonly Pick<PublicElement,"id">[],
) {
  for (const element of elements) previews.delete(element.id);
}

/** Room previews retain object identity for unchanged elements.
 * If exactly one unbound ink/line element changed, the viewer can restore only
 * that element and retain every decoded image and native element identity. */
export function incrementalLinearElementIndex(
  previous: readonly PublicElement[] | null,
  next: readonly PublicElement[],
  rendered: readonly RenderedElement[] | null,
) {
  if (!previous || !rendered || previous.length !== next.length || rendered.length !== next.length) return null;
  let changed = -1;
  for (let index = 0; index < next.length; index++) {
    if (previous[index].id !== next[index].id || rendered[index].id !== next[index].id) return null;
    if (previous[index] === next[index]) continue;
    if (changed !== -1) return null;
    changed = index;
  }
  if (changed === -1) return null;
  const element = next[changed];
  const before = previous[changed];
  if ((element.type !== "freedraw" && element.type !== "line") || before.type !== element.type
    || before.penGeometryVersion !== element.penGeometryVersion
    || before.boundElements?.length || element.boundElements?.length) return null;
  // A glass finish changes native opacity and local metadata, not just points.
  if ("roomGlass" in before || "roomGlass" in element) return null;
  if(element.type==='line'&&[before,element].some(value=>value.points?.[0]?.[0]!==0||value.points?.[0]?.[1]!==0))return null;
  return changed;
}

// Restored viewer elements are plain data. Compare the actual result of
// binding repair and glass restoration, including points and local metadata.
// A version alone cannot detect an in-place change or a new projection.
function sameViewerData(a: unknown, b: unknown, element = false): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameViewerData(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(b, key)) return false;
    // Import can regenerate these two fields even on an unchanged page.
    if (element && (key === "updated" || key === "versionNonce")) continue;
    if (!sameViewerData(Reflect.get(a, key), Reflect.get(b, key))) return false;
  }
  return true;
}

/** Preserve native raster identities only within one viewer generation.
 * Work on the freshly restored array, never the canonical wire scene. */
export function reuseViewerElements<T extends RenderedElement>(
  previous: readonly T[] | null, restored: T[],
) {
  if (previous) {
    for (let i = 0; i < restored.length; i++) {
      const before = previous[i];
      if (before?.id === restored[i].id && sameViewerData(before, restored[i], true)) restored[i] = before;
    }
  }
  return restored;
}
