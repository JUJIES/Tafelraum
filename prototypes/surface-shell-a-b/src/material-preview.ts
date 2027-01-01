// Bound the backing store shared by tray previews and their drag cards.
export function materialPreviewScale(width: number, height: number) {
  return Math.min(1, 1280 / width, 1100 / height);
}

// Only the application's static preview may supply pixels or drop geometry.
export function materialRaster(source: Element) {
  return source.querySelector<HTMLCanvasElement>('.lesson-material-thumbnail .lesson-material-raster canvas');
}
