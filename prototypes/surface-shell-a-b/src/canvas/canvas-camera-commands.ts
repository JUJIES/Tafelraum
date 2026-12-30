import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { CanvasPort } from "./canvas-port";
import { canvasZoomAtPoint, nextToolbarZoomPercent } from "./canvas-zoom";
import { materialFocusCanvasOffsets } from "./element-focus";
import { cancelZoomRefresh, scheduleZoomRefresh } from "./zoom-raster-cache";

// The tutorial supplies absolute positions for its animation. Interactive
// wheel input goes through the editor, including across embedded materials.
export function applyCanvasZoom(api: ExcalidrawImperativeAPI, next: ReturnType<typeof canvasZoomAtPoint>) {
  updateCamera(api, next, true);
  scheduleZoomRefresh(api);
}

function updateCamera(api: ExcalidrawImperativeAPI, next: ReturnType<typeof canvasZoomAtPoint>, reuseRaster: boolean) {
  api.updateScene({
    appState: {
      shouldCacheIgnoreZoom: reuseRaster,
      scrollX: next.scrollX,
      scrollY: next.scrollY,
      zoom: { value: next.zoom.value as AppState["zoom"]["value"] },
    },
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}

export function canvasCameraCommands(
  api: ExcalidrawImperativeAPI,
  root: { readonly current: HTMLElement | null },
): Pick<CanvasPort, "zoomIn" | "zoomOut" | "resetZoom" | "fitToContent"> {
  function zoomAtCenter(step: -1 | 1 | "reset") {
    const state = api.getAppState();
    const bounds = root.current?.getBoundingClientRect();
    const point = {
      clientX: bounds ? bounds.left + bounds.width / 2 : state.offsetLeft + state.width / 2,
      clientY: bounds ? bounds.top + bounds.height / 2 : state.offsetTop + state.height / 2,
    };
    const percent = step === "reset" ? 100 : nextToolbarZoomPercent(state.zoom.value, step);
    cancelZoomRefresh(api);
    updateCamera(api, canvasZoomAtPoint(state, point, percent / 100), false);
  }

  return {
    zoomIn: () => zoomAtCenter(1),
    zoomOut: () => zoomAtCenter(-1),
    resetZoom: () => zoomAtCenter("reset"),
    fitToContent: () => api.scrollToContent(undefined, { fitToContent: true, animate: true, duration: 260 }),
  };
}

export function centerCameraOnMaterial(
  api: ExcalidrawImperativeAPI,
  target: ExcalidrawElement,
  viewport: Pick<DOMRect, "left" | "top" | "width" | "height"> | undefined,
) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  api.scrollToContent(target, {
    fitToViewport: true,
    viewportZoomFactor: 0.68,
    maxZoom: 1.6,
    canvasOffsets: viewport ? materialFocusCanvasOffsets(viewport, api.getAppState()) : undefined,
    animate: !reduceMotion,
    duration: reduceMotion ? 0 : 440,
  });
}
