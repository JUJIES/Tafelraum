import { takePreparedImage } from "./neighbor-images.ts";
import type { BinaryFileData } from "@excalidraw/excalidraw/types";

// A file ID can outlive an archive replacement. Only the exact objects
// passed to this opening scene qualify, once, without retaining their bytes.
const opening = new WeakSet<BinaryFileData>();

export function markOpeningImages(files: readonly BinaryFileData[]) {
  let remaining = 16 * 1024 * 1024;
  let count = 0;
  for (const file of files) {
    const size = file?.dataURL?.length;
    if (!size || size < 64 * 1024 || size > remaining
      || !/^data:image\/(png|jpeg|webp);base64,/i.test(file.dataURL)) continue;
    opening.add(file);
    remaining -= size;
    if (++count === 12) break;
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
  if (!opening.delete(file)) return load(file.dataURL);
  const prepared = takePreparedImage(file);
  if (prepared) return Promise.resolve(prepared);
  // Start decode at src assignment, while the other files are still loading.
  // onload remains authoritative if the browser cannot decode ahead of paint.
  const image = new Image();
  const loaded = new Promise<HTMLImageElement>((resolve, reject) => {
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = file.dataURL;
  });
  return Promise.all([loaded, decodeIfAvailable(image)]).then(([ready]) => ready);
}
