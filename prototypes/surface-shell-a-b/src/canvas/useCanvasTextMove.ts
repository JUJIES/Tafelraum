import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawTextElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { commitCanvasGesture } from "./commit-canvas-gesture";

type TextMoveDrag = {
  moved: boolean;
  elementId: ExcalidrawTextElement["id"];
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startElement: ExcalidrawTextElement;
  zoom: number;
};

export function useCanvasTextMove(
  api: ExcalidrawImperativeAPI | null,
  activeTextId: string | undefined,
  transformDragThreshold: number,
  keepTextEditorFocused: () => void,
) {
  const textMoveDrag = useRef<TextMoveDrag | null>(null);
  const [movingTextId, setMovingTextId] = useState<ExcalidrawTextElement["id"] | null>(null);
  const isTextMoving = useCallback(() => textMoveDrag.current !== null, []);

  const moveActiveText = useCallback((
    drag: TextMoveDrag,
    clientX: number,
    clientY: number,
    phase: "preview" | "cancel" | "commit",
  ) => {
    if (!api) return;
    const next = phase === "cancel" ? drag.startElement : newElementWith(drag.startElement, {
      x: drag.startElement.x + (clientX - drag.startClientX) / drag.zoom,
      y: drag.startElement.y + (clientY - drag.startClientY) / drag.zoom,
    });
    const elements = api.getSceneElements().map(element => element.id === drag.elementId ? next : element);
    const appState = api.getAppState().editingTextElement?.id === drag.elementId
      ? { editingTextElement: next } : undefined;
    if (phase === "commit") {
      commitCanvasGesture(api, [drag.startElement], elements, appState);
    } else {
      api.updateScene({
        elements, appState,
        captureUpdate: phase === "cancel" ? CaptureUpdateAction.NEVER : CaptureUpdateAction.EVENTUALLY,
      });
    }
  }, [api]);

  const startActiveTextMove = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!api || !activeTextId || (event.pointerType === "mouse" && event.button !== 0)) return false;
    const textElement = api.getSceneElements().find((element) => (
      element.id === activeTextId && element.type === "text"
    ));
    if (!textElement || textElement.type !== "text") return false;

    event.preventDefault();
    event.stopPropagation();
    if (textMoveDrag.current) return false;
    textMoveDrag.current = {
      moved: false,
      elementId: textElement.id,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startElement: textElement,
      zoom: api.getAppState().zoom.value,
    };
    setMovingTextId(textElement.id);
    return true;
  }, [api, activeTextId]);

  useEffect(() => {
    const handleDrag = (event: PointerEvent, phase: "preview" | "cancel" | "commit") => {
      const drag = textMoveDrag.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      const distance = Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY);
      if (phase === "preview") {
        drag.moved ||= distance >= transformDragThreshold;
        if (drag.moved) moveActiveText(drag, event.clientX, event.clientY, phase);
        return;
      }
      if (phase === "commit" && distance >= transformDragThreshold) {
        moveActiveText(drag, event.clientX, event.clientY, phase);
      } else if (drag.moved) {
        moveActiveText(drag, event.clientX, event.clientY, "cancel");
      }
      textMoveDrag.current = null;
      setMovingTextId(null);
      keepTextEditorFocused();
    };
    const continueTextMove = (event: PointerEvent) => handleDrag(event, "preview");
    const finishTextMove = (event: PointerEvent) => handleDrag(event, "commit");
    const cancelTextMove = (event: PointerEvent) => handleDrag(event, "cancel");

    window.addEventListener("pointermove", continueTextMove, true);
    window.addEventListener("pointerup", finishTextMove, true);
    window.addEventListener("pointercancel", cancelTextMove, true);
    return () => {
      window.removeEventListener("pointermove", continueTextMove, true);
      window.removeEventListener("pointerup", finishTextMove, true);
      window.removeEventListener("pointercancel", cancelTextMove, true);
    };
  }, [keepTextEditorFocused, moveActiveText, transformDragThreshold]);

  useEffect(() => {
    if (activeTextId) return;
    textMoveDrag.current = null;
    setMovingTextId(null);
  }, [activeTextId]);

  return { movingTextId, startActiveTextMove, isTextMoving };
}
