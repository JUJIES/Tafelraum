import { measurePhase } from "../desktop-performance.ts";
import { takePreparedImage } from "./neighbor-images.ts";
import type { BinaryFileData } from "@excalidraw/excalidraw/types";

// A file ID can outlive an archive replacement. Hand off only the exact
// resolved object, once. Never attach a promise or DOM node to saved data.
type Load = () => Promise<HTMLImageElement>;
const opening = new WeakMap<BinaryFileData, Load>();
const batchBytes = 3 * 1024 * 1024;
const maxBytes = 16 * 1024 * 1024;
const maxCount = 12;
const yieldTask = () => new Promise<void>(resolve => setTimeout(resolve, 0));

// Assigning a large data URL to src can block input. Space out the starts,
// but never wait for the preceding images to finish decoding.
function batchLoader() {
  let scheduled: Promise<void> | undefined;
  let size = 0, count = 0;
  return (url: BinaryFileData["dataURL"]) => {
    if (count === maxCount || (size && size + url.length > batchBytes)) {
      scheduled = scheduled ? scheduled.then(yieldTask) : yieldTask();
      size = count = 0;
    }
    count++;
    size += url.length;
    return scheduled ? scheduled.then(() => decodeImage(url)) : decodeImage(url);
  };
}

export function markOpeningImages(files: readonly BinaryFileData[], early = false) {
  // WKWebView can spend several milliseconds per original in drawImage
  // after a warm return. Chromium already draws these cheaply and waiting
  // for another decode delays its first paint. Keep unknown engines unchanged.
  const agent = globalThis.navigator?.userAgent ?? "";
  const webkit = /AppleWebKit\//.test(agent) && !/(?:Chrome|Chromium|Edg)\//.test(agent);
  const demand = webkit ? batchLoader() : decodeImage;
  const candidates: BinaryFileData[] = [];
  let size = 0, count = 0;
  for (const file of files) {
    const length = file?.dataURL?.length;
    if (!length || length < 64 * 1024 || length > maxBytes
      || !/^data:image\/(png|jpeg|webp);base64,/i.test(file.dataURL)) continue;

    const initial = count < maxCount && size + length <= maxBytes;
    if (!initial && !webkit) continue;
    if (initial) {
      count++;
      size += length;
    }
    const prepared = takePreparedImage(file);
    if (prepared) {
      // A previous decode doesn't guarantee cheap drawing after a pause.
      // Refresh when the editor asks, without assigning src again.
      opening.set(file, webkit
        ? () => decodeIfAvailable(prepared).then(() => prepared)
        : () => Promise.resolve(prepared));
      continue;
    }

    // Only the renderer can request work beyond the bounded cold batch.
    // Avoid a synchronous tail even on boards larger than that batch.
    opening.set(file, () => demand(file.dataURL));
    if (early && initial) candidates.push(file);
  }

  if (!candidates.length || count < 2 || size <= batchBytes) return;
  const start = batchLoader();
  for (const file of candidates) {
    const pending = start(file.dataURL);
    // An abandoned opening may have no consumer. Preserve the rejection
    // on the original promise for the editor's normal image error handling.
    void pending.catch(() => {});
    opening.set(file, () => pending);
  }
}

async function decodeIfAvailable(image: HTMLImageElement) {
  try {
    await image.decode?.();
  } catch {
    // Keep onload/onerror semantics even if decode is unsupported for this file.
  }
}

export function loadOpeningImage(
  file: BinaryFileData,
  load: (url: BinaryFileData["dataURL"]) => Promise<HTMLImageElement>,
) {
  const pending = opening.get(file);
  if (!pending) return load(file.dataURL);
  opening.delete(file);
  const waited = measurePhase("imageWait");
  const image = pending();
  if (waited) void image.then(waited, waited);
  return image;
}

function decodeImage(url: BinaryFileData["dataURL"]) {
  // Start decode at src assignment, while the other files are still loading.
  // onload remains authoritative if the browser cannot decode ahead of paint.
  const image = new Image();
  const loaded = new Promise<HTMLImageElement>((resolve, reject) => {
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = url;
  });
  return Promise.all([loaded, decodeIfAvailable(image)]).then(([ready]) => ready);
}
