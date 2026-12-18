import { getCommonBounds, newElementWith, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { t } from "../i18n/translate";
import type { ImageClipboardScene } from "./archive-image-paste";
import type { CanvasViewportPoint } from "./canvas-port";

type PasteData = {elements?: readonly ExcalidrawElement[]; files?: ImageClipboardScene["files"]};
type Accept = (api: ExcalidrawImperativeAPI, data: PasteData) => Promise<boolean>;
const pending = new WeakMap<ClipboardEvent, Accept>();
type Insertion = { anchor?: {x: number; y: number}; imageIds?: string[] };
const insertions = new WeakMap<ExcalidrawImperativeAPI, Insertion>();

export function acceptImagePaste(event: ClipboardEvent | null, api: ExcalidrawImperativeAPI | null, data: PasteData) {
  const accept = event && pending.get(event);
  if (accept) return api ? accept(api, data) : false;
}

// The native paste uses the latest pointer, which may now be over the lesson list.
export function anchorImagePaste(api: ExcalidrawImperativeAPI | null, next: readonly ExcalidrawElement[],
  previous: readonly ExcalidrawElement[]) {
  if (!api) return;
  const insertion = insertions.get(api);
  if (!insertion) return;
  insertions.delete(api);
  const added = next.slice(previous.length);
  insertion.imageIds = added.filter(element => element.type === "image" && !element.isDeleted).map(element => element.id);
  const {anchor} = insertion;
  if (!anchor || !added.length) return;
  const [left, top, right, bottom] = getCommonBounds(added);
  const dx = anchor.x - (left + right) / 2;
  const dy = anchor.y - (top + bottom) / 2;
  return [...previous, ...added.map(element => newElementWith(element, {x: element.x + dx, y: element.y + dy}))];
}

// Enter native paste while the canvas still has focus. Supply only verified files
// in onPaste, preserving the engine's group remapping, selection and undo.
export async function pasteEditableScene(target: Element, prepared: Promise<ImageClipboardScene | null>,
  point: CanvasViewportPoint | undefined, signal: AbortSignal) {
  const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: new DataTransfer() });
  let stop: (() => void) | undefined;
  let timer: number | undefined;
  let finish!: () => void;
  let fail!: (error: Error) => void;
  const placed = new Promise<void>((resolve, reject) => { finish = resolve; fail = reject; });
  const abort = () => fail(signal.reason);
  let active = true;
  pending.set(event, async (api, data) => {
    const anchor = point && viewportCoordsToSceneCoords(point, api.getAppState());
    // Excalidraw continues after a rejected onPaste. Explicitly veto failed writes.
    const scene = await prepared.catch(() => null);
    if (!active || !scene || signal.aborted || !target.isConnected) return false;
    data.elements = scene.elements;
    data.files = scene.files;
    // A concurrent edit or another instance of the same file cannot acknowledge this paste.
    const insertion: Insertion = {anchor};
    insertions.set(api, insertion);
    const unsubscribe = api.onChange(elements => {
      if (!insertion.imageIds?.length) return;
      const liveIds = new Set(elements.filter(element => !element.isDeleted).map(element => element.id));
      if (insertion.imageIds.every(id => liveIds.has(id))) finish();
    });
    stop = () => { unsubscribe(); insertions.delete(api); };
    return true;
  });
  try {
    target.dispatchEvent(event);
    if (!await prepared) return false;
    signal.throwIfAborted();
    signal.addEventListener("abort", abort, {once: true});
    timer = window.setTimeout(() => fail(new Error(t("Material konnte nicht importiert werden."))), 5000);
    await placed;
    return true;
  } finally {
    active = false;
    window.clearTimeout(timer);
    signal.removeEventListener("abort", abort);
    stop?.();
  }
}
