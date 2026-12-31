import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

export type ZoomApi = Pick<ExcalidrawImperativeAPI, "updateScene" | "getAppState">;
const pendingZoomRefresh = new WeakMap<ZoomApi, number>();

export function cancelZoomRefresh(api: ZoomApi) {
  window.clearTimeout(pendingZoomRefresh.get(api));
  pendingZoomRefresh.delete(api);
}

// Teacher, preview and Room can zoom independently. Never replay a camera
// position after settling, since a newer pan or clip may already be active.
export function scheduleZoomRefresh(api: ZoomApi, surface: "primary" | "preview" = "primary", isEditing?: () => boolean) {
  cancelZoomRefresh(api);
  // The small preview shares the teacher thread. Finish its raster pass
  // during the quiet period before the full board needs that thread.
  const delay = surface === "preview" ? 200 : 300;
  // Give a follow-up edit a short head start. Keep one cancellable timer
  // per camera and still sharpen during a long stroke or text edit.
  let retries = 4;
  const refresh = () => {
    pendingZoomRefresh.delete(api);
    if (!api.getAppState().shouldCacheIgnoreZoom) return;
    if (retries > 0 && isEditing?.()) {
      retries--;
      pendingZoomRefresh.set(api, window.setTimeout(refresh, 80));
      return;
    }
    api.updateScene({ appState: { shouldCacheIgnoreZoom: false }, captureUpdate: CaptureUpdateAction.NEVER });
  };
  pendingZoomRefresh.set(api, window.setTimeout(refresh, delay));
}
