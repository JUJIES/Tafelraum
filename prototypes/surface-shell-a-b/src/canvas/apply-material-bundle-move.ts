import { CaptureUpdateAction, newElementWith, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { commitCanvasGesture } from "./commit-canvas-gesture";
import { translateMaterialBundleElements } from "./material-bundle-drag";

type ScenePoint = { x: number; y: number };

export type MaterialBundleMoveDrag = {
  moved: boolean;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startElements: readonly ExcalidrawElement[];
  startPointer: { x: number; y: number };
};

export type MaterialMovePhase = "move" | "end" | "cancel";

export function applyMaterialBundleMove(
  api: ExcalidrawImperativeAPI,
  drag: { startElements: readonly ExcalidrawElement[]; startPointer: ScenePoint },
  phase: MaterialMovePhase,
  pointer: { clientX: number; clientY: number },
) {
  const elements = api.getSceneElements();
  const point = phase === "cancel" ? drag.startPointer : viewportCoordsToSceneCoords(pointer, api.getAppState());
  const translated = translateMaterialBundleElements(
    elements,
    drag.startElements,
    point.x - drag.startPointer.x,
    point.y - drag.startPointer.y,
    (element, x, y) => {
      const frame = element.customData?.freeFrame;
      if (!frame) return newElementWith<ExcalidrawElement>(element, { x, y });
      return newElementWith<ExcalidrawElement>(element, {
        x,
        y,
        customData: {
          ...element.customData,
          freeFrame: { ...frame, x: frame.x + x - element.x, y: frame.y + y - element.y },
        },
      });
    },
  );

  if (phase === "end") {
    commitCanvasGesture(api, drag.startElements, translated);
  } else {
    api.updateScene({
      elements: translated,
      captureUpdate: phase === "cancel" ? CaptureUpdateAction.NEVER : CaptureUpdateAction.EVENTUALLY,
    });
  }
}
