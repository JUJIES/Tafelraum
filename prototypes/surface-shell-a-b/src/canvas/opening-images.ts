import { takePreparedImage } from "./neighbor-images.ts";
import type { BinaryFileData } from "@excalidraw/excalidraw/types";

// A file ID can outlive an archive replacement. Hand off only the exact
// resolved object, once. Never attach a promise or DOM node to saved data.
const opening = new WeakMap<BinaryFileData, true | Promise<HTMLImageElement>>();
const batchBytes = 3 * 1024 * 1024;
const yieldTask = () => new Promise<void>(resolve => setTimeout(resolve, 0));

export function markOpeningImages(files: readonly BinaryFileData[], early = false) {
  let remaining = 16 * 1024 * 1024;
  const eligible: BinaryFileData[] = [];
  for (const file of files) {
    const size = file?.dataURL?.length;
    if (!size || size < 64 * 1024 || size > remaining
      || !/^data:image\/(png|jpeg|webp);base64,/i.test(file.dataURL)) continue;
    eligible.push(file);
    remaining -= size;
    if (eligible.length === 12) break;
  }

  // Large data URLs incur synchronous work at src assignment. Give the
  // renderer input opportunities without waiting for a whole batch to decode.
  const stagger = early && eligible.length > 1 && eligible.reduce((n, file) => n + file.dataURL.length, 0) > batchBytes;
  let scheduled: Promise<void> | undefined;
  let size = 0;
  for (const file of eligible) {
    const prepared = takePreparedImage(file);
    if (prepared || !stagger) {
      opening.set(file, prepared ? Promise.resolve(prepared) : true);
      continue;
    }
    const url = file.dataURL;
    if (size && size + url.length > batchBytes) {
      scheduled = scheduled ? scheduled.then(yieldTask) : yieldTask();
      size = 0;
    }
    size += url.length;
    const pending = scheduled ? scheduled.then(() => decodeImage(url)) : decodeImage(url);
    // An abandoned opening may have no consumer. Preserve the rejection
    // on the original promise for the editor's normal image error handling.
    void pending.catch(() => {});
    opening.set(file, pending);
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
  return pending === true ? decodeImage(file.dataURL) : pending;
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
