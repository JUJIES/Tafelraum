export type CanvasZoomState = {
  offsetLeft: number;
  offsetTop: number;
  scrollX: number;
  scrollY: number;
  zoom: { value: number };
};

export const minToolbarZoomPercent = 10;
export const maxToolbarZoomPercent = 300;
const toolbarZoomStepPercent = 10;

export function nextToolbarZoomPercent(zoom: number, direction: -1 | 1) {
  const percent = Math.round(zoom * 100);
  const step = direction === 1
    ? Math.floor(percent / toolbarZoomStepPercent) + 1
    : Math.ceil(percent / toolbarZoomStepPercent) - 1;
  return Math.min(maxToolbarZoomPercent, Math.max(minToolbarZoomPercent, step * toolbarZoomStepPercent));
}

/** Keep the scene point under these browser client coordinates fixed. */
export function canvasZoomAtPoint(
  state: CanvasZoomState,
  point: { clientX: number; clientY: number },
  nextZoom: number,
) {
  const x = point.clientX - state.offsetLeft;
  const y = point.clientY - state.offsetTop;
  return {
    scrollX: state.scrollX - x / state.zoom.value + x / nextZoom,
    scrollY: state.scrollY - y / state.zoom.value + y / nextZoom,
    zoom: { value: nextZoom },
  };
}
