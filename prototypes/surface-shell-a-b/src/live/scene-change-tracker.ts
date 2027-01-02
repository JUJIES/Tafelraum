import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

type Sample = Pick<ExcalidrawElement, "id" | "version" | "versionNonce" | "isDeleted"
  | "x" | "y" | "width" | "height" | "angle"> & {
  imageKey?: string;
  points?: readonly (readonly number[])[];
  pressures?: readonly number[];
};

function sameNumbers(a: readonly number[] | undefined, b: readonly number[] | undefined) {
  if (!a || !b) return a === b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function samePoints(a: Sample["points"], b: Sample["points"]) {
  if (!a || !b) return a === b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!sameNumbers(a[i], b[i])) return false;
  return true;
}

// Native gestures can mutate point arrays before a version changes. Keep exact
// numeric copies, not object references or a lossy hash. Stable inspections do
// not serialize/copy all ink; only changed elements replace their sample.
export class SceneChangeTracker {
  private samples: Sample[] = [];
  private background: string | undefined;

  changed(elements: readonly ExcalidrawElement[], background: string, changes?: ExcalidrawElement[]) {
    let changed = this.background !== background || this.samples.length !== elements.length;
    let stableLayout = !changed;
    this.background = background;
    for (let i = 0; i < elements.length; i++) {
      const element = elements[i];
      const { id, version, versionNonce, isDeleted, x, y, width, height, angle } = element;
      const imageKey = element.type === "image"
        ? `${element.status}:${JSON.stringify(element.crop)}:${element.scale}` : undefined;
      const points = "points" in element ? element.points : undefined;
      const pressures = "pressures" in element ? element.pressures : undefined;
      const previous = this.samples[i];
      if (previous && previous.id === id && previous.version === version && previous.versionNonce === versionNonce
        && previous.isDeleted === isDeleted && previous.x === x && previous.y === y
        && previous.width === width && previous.height === height && previous.angle === angle
        && previous.imageKey === imageKey && sameNumbers(previous.pressures, pressures)
        && samePoints(previous.points, points)) continue;
      if (previous?.id !== id || previous.isDeleted !== isDeleted || previous.angle !== angle) stableLayout = false;
      if (stableLayout && changes) changes.push(element);
      this.samples[i] = { id, version, versionNonce, isDeleted, x, y, width, height, angle, imageKey,
        points: points?.map(point => [...point]), pressures: pressures && [...pressures] };
      changed = true;
    }
    if (changes && !stableLayout) changes.length = 0;
    this.samples.length = elements.length;
    return changed;
  }
}
