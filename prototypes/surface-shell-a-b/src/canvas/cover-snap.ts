import { transformImageCoverRect, type ImageCoverHandle, type ImageCoverRect } from "./image-cover.ts";

// Test the pointer before the minimum grip size clamps a short word.
export function snapCover(
  start: ImageCoverRect,
  handle: ImageCoverHandle,
  x: number,
  y: number,
  minW: number,
  minH: number,
) {
  const raw = transformImageCoverRect(start, handle, x, y, 0, 0);
  const open =
    handle !== "move" &&
    ((raw.width < start.width && raw.width <= 0.05 * start.width) ||
      (raw.height < start.height && raw.height <= 0.05 * start.height));
  const rect = transformImageCoverRect(start, handle, x, y, minW, minH);
  if (!open) {
    if (handle.includes("west") && x < 0 && rect.x <= 0.05) {
      rect.width += rect.x;
      rect.x = 0;
    }
    if (handle.includes("east") && x > 0 && rect.x + rect.width >= 0.95) rect.width = 1 - rect.x;
    if (handle.includes("north") && y < 0 && rect.y <= 0.05) {
      rect.height += rect.y;
      rect.y = 0;
    }
    if (handle.includes("south") && y > 0 && rect.y + rect.height >= 0.95) rect.height = 1 - rect.y;
  }
  return { rect, open };
}
