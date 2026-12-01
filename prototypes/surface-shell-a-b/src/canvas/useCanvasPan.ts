import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { shouldPrepareTemporaryPan } from "../tool-shortcuts";
import type { CanvasTool } from "./canvas-port";
import { getInteractiveHtmlCanvasPan, type InteractiveHtmlPanMessage } from "./interactive-html-embed";

type InteractiveHtmlPanDrag = {
  elementId: ExcalidrawElement["id"];
  lastViewportPoint: { x: number; y: number };
  pointerId: number;
};

export function useCanvasPan(
  api: ExcalidrawImperativeAPI | null, rootRef: RefObject<HTMLDivElement | null>,
  activeTool: CanvasTool, activeYouTubePlayerId: string | null, onTemporaryPanChange: (ready: boolean) => void,
) {
  const spacePanReadyRef = useRef(false);
  const interactiveHtmlPanDrag = useRef<InteractiveHtmlPanDrag | null>(null);
  const [spacePanReady, setSpacePanReady] = useState(false);
  const [panCursorDragging, setPanCursorDragging] = useState(false);

  useEffect(() => {
    const targetsInteractiveControl = (target: EventTarget | null) => (
      target instanceof Element
      && Boolean(target.closest([
        "a[href]",
        "button",
        "iframe",
        "input",
        "select",
        "textarea",
        "[contenteditable='true']",
        "[role='button']",
        "[role='combobox']",
        "[role='slider']",
      ].join(", ")))
    );
    const setSpaceReady = (ready: boolean) => {
      spacePanReadyRef.current = ready;
      setSpacePanReady(ready);
      onTemporaryPanChange(ready);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      const embedOwnsFocus = Boolean(
        activeYouTubePlayerId
        || rootRef.current?.querySelector(".youtube-canvas-player:hover"),
      );
      const interactiveControlOwnsFocus = targetsInteractiveControl(event.target)
        || targetsInteractiveControl(document.activeElement);
      if (!shouldPrepareTemporaryPan({
        code: event.code,
        embedOwnsFocus,
        interactiveControlOwnsFocus,
        key: event.key,
      })) {
        if (event.code === "Space" || event.key === " ") {
          setSpaceReady(false);
          setPanCursorDragging(false);
        }
        return;
      }
      setSpaceReady(true);
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space" || event.key === " ") setSpaceReady(false);
    };
    const resetPanCursor = () => {
      setSpaceReady(false);
      setPanCursorDragging(false);
    };
    const resetPanCursorForInteractiveFocus = (event: FocusEvent) => {
      if (targetsInteractiveControl(event.target)) resetPanCursor();
    };
    const finishPanCursorDrag = () => setPanCursorDragging(false);

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);
    window.addEventListener("focusin", resetPanCursorForInteractiveFocus, true);
    window.addEventListener("pointerup", finishPanCursorDrag, true);
    window.addEventListener("pointercancel", finishPanCursorDrag, true);
    window.addEventListener("blur", resetPanCursor);
    return () => {
      onTemporaryPanChange(false);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
      window.removeEventListener("focusin", resetPanCursorForInteractiveFocus, true);
      window.removeEventListener("pointerup", finishPanCursorDrag, true);
      window.removeEventListener("pointercancel", finishPanCursorDrag, true);
      window.removeEventListener("blur", resetPanCursor);
    };
  }, [activeYouTubePlayerId, onTemporaryPanChange, rootRef]);

  const routeInteractiveHtmlBackgroundPan = useCallback((
    elementId: ExcalidrawElement["id"],
    message: InteractiveHtmlPanMessage,
    viewportPoint: { x: number; y: number },
  ) => {
    if (!api) return;
    if (message.phase === "start") {
      if (activeTool !== "hand" && !spacePanReadyRef.current) return;
      interactiveHtmlPanDrag.current = {
        elementId,
        lastViewportPoint: viewportPoint,
        pointerId: message.pointerId,
      };
      setPanCursorDragging(true);
      return;
    }

    const drag = interactiveHtmlPanDrag.current;
    if (!drag || drag.elementId !== elementId || drag.pointerId !== message.pointerId) return;
    if (message.phase === "move" || message.phase === "end") {
      const appState = api.getAppState();
      const nextPan = getInteractiveHtmlCanvasPan({
        x: viewportPoint.x - drag.lastViewportPoint.x,
        y: viewportPoint.y - drag.lastViewportPoint.y,
      }, appState);
      drag.lastViewportPoint = viewportPoint;
      api.updateScene({
        appState: nextPan,
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    }
    if (message.phase === "end" || message.phase === "cancel") {
      interactiveHtmlPanDrag.current = null;
      setPanCursorDragging(false);
    }
  }, [activeTool, api]);

  return { spacePanReadyRef, spacePanReady, panCursorDragging, setPanCursorDragging, routeInteractiveHtmlBackgroundPan };
}
