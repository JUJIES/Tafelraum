// WebKit may rasterize an animated or video-backed layer before applying
// transforms. Enlarge its layout instead, keeping the original design grid.
export function surfaceScale(scale: number) {
  return { zoom: Math.max(1, scale), transformScale: Math.min(1, scale) };
}

let rectsIncludeZoom: boolean | undefined;
function measuresZoom() {
  if (rectsIncludeZoom === undefined) {
    // The native Mac web view can report pre-zoom bounds even though pointer
    // events use viewport pixels. Check actual geometry once per window.
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;width:10px;height:0;zoom:2';
    document.body.appendChild(probe);
    rectsIncludeZoom = probe.getBoundingClientRect().width > 15;
    probe.remove();
  }
  return rectsIncludeZoom;
}

/** One zoomed surface, with unzoomed ancestors in the editor viewport. */
export function surfaceClientRect(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  if (measuresZoom()) return rect;
  const surface = element.closest<HTMLElement>('[data-surface-zoom]');
  const zoom = Number(surface?.dataset.surfaceZoom ?? 1);
  return zoom === 1 ? rect : new DOMRect(rect.x * zoom, rect.y * zoom, rect.width * zoom, rect.height * zoom);
}
