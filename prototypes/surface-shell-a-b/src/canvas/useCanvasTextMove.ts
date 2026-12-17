import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawTextElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { acceptCanvasDragEvent, listenCanvasDrag } from "./canvas-drag-events";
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
    const handleDrag = (event: PointerEvent | FocusEvent, phase: "preview" | "cancel" | "commit") => {
      const drag = textMoveDrag.current;
      if (!drag || !acceptCanvasDragEvent(event, drag.pointerId)) return;
      const pointer = "pointerId" in event ? event : { clientX: drag.startClientX, clientY: drag.startClientY };
      const distance = Math.hypot(pointer.clientX - drag.startClientX, pointer.clientY - drag.startClientY);
      if (phase === "preview") {
        drag.moved ||= distance >= transformDragThreshold;
        if (drag.moved) moveActiveText(drag, pointer.clientX, pointer.clientY, phase);
        return;
      }
      if (phase === "commit" && distance >= transformDragThreshold) {
        moveActiveText(drag, pointer.clientX, pointer.clientY, phase);
      } else if (drag.moved) {
        moveActiveText(drag, pointer.clientX, pointer.clientY, "cancel");
      }
      textMoveDrag.current = null;
      setMovingTextId(null);
      if ("pointerId" in event) keepTextEditorFocused();
    };
    const continueTextMove = (event: PointerEvent) => handleDrag(event, "preview");
    const finishTextMove = (event: PointerEvent) => handleDrag(event, "commit");
    const cancelTextMove = (event: PointerEvent | FocusEvent) => handleDrag(event, "cancel");

    return listenCanvasDrag(continueTextMove, finishTextMove, cancelTextMove);
  }, [keepTextEditorFocused, moveActiveText, transformDragThreshold]);

  useEffect(() => {
    if (activeTextId) return;
    textMoveDrag.current = null;
    setMovingTextId(null);
  }, [activeTextId]);

  return { movingTextId, startActiveTextMove, isTextMoving };
}
