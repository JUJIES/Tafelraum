import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { flushSync } from "react-dom";

export function commitCanvasGesture<K extends keyof AppState>(
  api: ExcalidrawImperativeAPI,
  startElements: readonly ExcalidrawElement[],
  finalScene: readonly ExcalidrawElement[],
  appState?: Pick<AppState, K>,
) {
  // Undo must compare the final scene with the gesture start, even when
  // the latest pointer preview has already painted the final geometry.
  // A mask created during the drag was absent at the start. Even a deleted
  // preview ID in the engine scene would exclude that addition from history.
  const originals = new Map(startElements.map(element => [element.id, element]));
  flushSync(() => api.updateScene({
    elements: api.getSceneElements().map(element => originals.get(element.id) ?? element).filter(element => !element.isDeleted),
    captureUpdate: CaptureUpdateAction.EVENTUALLY,
  }));
  api.updateScene({ elements: finalScene, appState, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}
