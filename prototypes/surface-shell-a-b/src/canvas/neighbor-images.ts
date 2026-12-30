import type { BinaryFileData } from "@excalidraw/excalidraw/types";
import type { LessonClass, TestLesson } from "../lesson-catalog";

type Prepared = Pick<BinaryFileData, "id" | "dataURL"> & { version: string };
type NeighborImage = Prepared & { image?: HTMLImageElement };

// One teacher window, at most the active lesson and its two neighbors.
const sets = new Map<string, Map<string, NeighborImage>>();
// Only IDs and expiry times. Blank outer neighbors alternate when bouncing
// between two lessons. A miss can delay speculation, never a real open.
const skipUntil = new Map<string, number>();
function skipRecentlyChecked(id: string) {
  skipUntil.delete(id);
  skipUntil.set(id, Date.now() + 60_000);
  if (skipUntil.size > 8) skipUntil.delete(skipUntil.keys().next().value!);
}
const opening = new WeakMap<BinaryFileData, HTMLImageElement>();

export function neighborIds(classes: LessonClass[], lesson: TestLesson) {
  const list = classes.find(c => c.id === lesson.classId)?.subjects.find(s => s.id === lesson.subjectId)
    ?.series.find(s => s.id === lesson.seriesId)?.lessons ?? [];
  const i = list.findIndex(item => item.id === lesson.id);
  return i < 0 ? [] : [list[i + 1], list[i - 1]].filter(Boolean).map(item => item.id);
}

// Hold the exact objects offered for validation across an asynchronous request,
// even if navigation evicts them. Metadata always comes from the current manifest.
export function preparedAssets(lessonId: string, ids: readonly string[]) {
  const set = sets.get(lessonId);
  if (!set?.size) return;
  const offered = new Map([...set].filter(([id]) => ids.includes(id)));
  if (!offered.size) return;
  return {
    versions: Array.from(offered.values(), ({id, version}) => ({id, version})),
    restore(file: BinaryFileData) {
      const match = offered.get(file.id);
      if (match && file.dataURL === undefined) file.dataURL = match.dataURL;
    },
  };
}

export function matchOpeningImages(id: string, files: readonly BinaryFileData[]) {
  const set = sets.get(id);
  if (!set) return;
  for (const file of files) {
    const prepared = set.get(file.id);
    if (!prepared) continue;
    if (prepared.dataURL !== file.dataURL) set.delete(file.id);
    else if (prepared.image) opening.set(file, prepared.image);
  }
}

export function takePreparedImage(file: BinaryFileData) {
  const image = opening.get(file);
  opening.delete(file);
  return image;
}

type WaitForMotion = (signal: AbortSignal) => Promise<void>;

async function prepare(id: string, signal: AbortSignal, busy: () => boolean, waitForMotion?: WaitForMotion) {
  if (waitForMotion) await waitForMotion(signal);
  if (signal.aborted || busy()) return;
  const response = await fetch(`/api/archive/lessons/${encodeURIComponent(id)}/assets`, {
    signal, method: "POST", headers: {"Content-Type": "application/json"},
    body: JSON.stringify({prepareImages: true}),
  });
  if (!response.ok || signal.aborted) return;
  // A slide can start while the response or an earlier image is in flight.
  // Never gate a real lesson open, save, or Room update behind this check.
  if (waitForMotion) await waitForMotion(signal);
  if (signal.aborted || busy()) return;
  const {files}: {files: Prepared[]} = await response.json();
  if (signal.aborted) return;
  const images = new Map<string, NeighborImage>();
  for (const {id, dataURL, version} of files) {
    if (/^data:image\/(png|jpeg);base64,/i.test(dataURL)) images.set(id, {id, dataURL, version});
  }
  if (!images.size) return skipRecentlyChecked(id);
  // A click can interrupt decoding halfway through the batch. All received
  // bytes can already be offered for validation, only finished images for paint.
  sets.set(id, images);
  for (const entry of images.values()) {
    if (waitForMotion) await waitForMotion(signal);
    if (signal.aborted || busy()) return;
    const image = new Image();
    image.src = entry.dataURL;
    try { await image.decode(); } catch { continue; }
    if (!signal.aborted) entry.image = image;
  }
}

export function clearNeighborImages() {
  sets.clear();
  skipUntil.clear();
}

export function prepareNeighbors(active: string, ids: string[], busy: () => boolean, waitForMotion?: WaitForMotion) {
  const controller = new AbortController();
  for (const key of sets.keys()) if (key !== active && !ids.includes(key)) sets.delete(key);
  // Never fetch the lesson we just left solely to reconstruct its cache.
  if (!sets.has(active)) skipRecentlyChecked(active);
  const timeout = setTimeout(() => controller.abort(), 8000);
  const timer = setTimeout(async () => {
    for (const id of ids) {
      if (controller.signal.aborted || busy()) break;
      if (sets.has(id) || (skipUntil.get(id) ?? 0) > Date.now()) continue;
      try { await prepare(id, controller.signal, busy, waitForMotion); }
      catch { /* Optional work must not change foreground archive status. */ }
    }
    clearTimeout(timeout);
  }, 350);
  return () => { clearTimeout(timer); clearTimeout(timeout); controller.abort(); };
}
