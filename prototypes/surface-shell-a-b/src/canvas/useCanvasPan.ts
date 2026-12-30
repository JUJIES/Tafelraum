import { invoke } from "@tauri-apps/api/core";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { shouldPrepareTemporaryPan } from "../tool-shortcuts";
import type { CanvasTool } from "./canvas-port";
import type { InteractiveHtmlPanMessage } from "./interactive-html-embed";

type InteractiveHtmlPanDrag = {
  elementId: ExcalidrawElement["id"];
  lastPoint: { x: number; y: number };
  lastMessage: InteractiveHtmlPanMessage;
  pointerId: number;
};

export function useCanvasPan(
  api: ExcalidrawImperativeAPI | null, rootRef: RefObject<HTMLDivElement | null>,
  activeTool: CanvasTool, activeYouTubePlayerId: string | null, onTemporaryPanChange: (ready: boolean) => void,
) {
  const spacePanReadyRef = useRef(false);
  const interactiveHtmlPanDrag = useRef<InteractiveHtmlPanDrag | null>(null);
  const [spacePanReady, setSpacePanReady] = useState(false);
  const [canvasPointer, setCanvasPointer] = useState<number | null>(null);
  const [htmlDragging, setHtmlDragging] = useState(false);
  const startPanCursorDrag = useCallback((pointerId: number) => {
    setCanvasPointer(owner => owner ?? pointerId);
  }, []);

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
    let cursorFrame: number | undefined;
    const cancelCursorRestore = () => {
      if (cursorFrame !== undefined) cancelAnimationFrame(cursorFrame);
      cursorFrame = undefined;
    };
    const clearPanDrag = () => {
      setCanvasPointer(null);
      interactiveHtmlPanDrag.current = null;
      setHtmlDragging(false);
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
          cancelCursorRestore();
          setSpaceReady(false);
          clearPanDrag();
        }
        return;
      }
      setSpaceReady(true);
      // WKWebView hides the pointer after dispatching each handled keydown,
      // including repeats. Wait for the next frame, even on a quick Space tap.
      if (cursorFrame === undefined && "__TAURI_INTERNALS__" in window && navigator.userAgent.includes("Mac")) {
        cursorFrame = requestAnimationFrame(() => {
          cursorFrame = undefined;
          void invoke("restore_pan_cursor").catch(() => {
            // Older desktop hosts still use the standard CSS hand cursor.
          });
        });
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space" || event.key === " ") setSpaceReady(false);
    };
    const resetPanCursor = () => {
      cancelCursorRestore();
      setSpaceReady(false);
      clearPanDrag();
    };
    const resetPanCursorForInteractiveFocus = (event: FocusEvent) => {
      if (targetsInteractiveControl(event.target)) resetPanCursor();
    };
    const finishPanCursorDrag = (event: PointerEvent) => {
      setCanvasPointer(owner => owner === event.pointerId ? null : owner);
    };

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);
    window.addEventListener("focusin", resetPanCursorForInteractiveFocus, true);
    window.addEventListener("pointerup", finishPanCursorDrag, true);
    window.addEventListener("pointercancel", finishPanCursorDrag, true);
    window.addEventListener("blur", resetPanCursor);
    return () => {
      cancelCursorRestore();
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
      if (interactiveHtmlPanDrag.current || (activeTool !== "hand" && !spacePanReadyRef.current)) return;
      interactiveHtmlPanDrag.current = {
        elementId,
        lastPoint: viewportPoint,
        lastMessage: message,
        pointerId: message.pointerId,
      };
      setHtmlDragging(true);
      return;
    }

    const drag = interactiveHtmlPanDrag.current;
    if (!drag || drag.elementId !== elementId || drag.pointerId !== message.pointerId) return;
    // A stationary release can arrive after a camera reset. Its local
    // coordinates belong to the old frame. Compare screen points only for
    // equality, since the vertical screen axis differs across platforms.
    const stationaryRelease = message.phase === "end"
      && message.screenX !== undefined && message.screenY !== undefined
      && message.screenX === drag.lastMessage.screenX && message.screenY === drag.lastMessage.screenY;
    if (message.phase === "move" || (message.phase === "end" && !stationaryRelease)) {
      api.panBy(viewportPoint.x - drag.lastPoint.x, viewportPoint.y - drag.lastPoint.y);
      drag.lastPoint = viewportPoint;
      drag.lastMessage = message;
    }
    if (message.phase === "end" || message.phase === "cancel") {
      interactiveHtmlPanDrag.current = null;
      setHtmlDragging(false);
    }
  }, [activeTool, api]);

  return { spacePanReadyRef, spacePanReady, panCursorDragging: canvasPointer !== null || htmlDragging, startPanCursorDrag, routeInteractiveHtmlBackgroundPan };
}
