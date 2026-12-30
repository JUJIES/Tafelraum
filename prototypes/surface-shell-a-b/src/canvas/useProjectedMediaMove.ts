import { CaptureUpdateAction, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import { isEmbeddedAppElement } from "../embedded-apps";
import { applyMaterialBundleMove, type MaterialBundleMoveDrag, type MaterialMovePhase } from "./apply-material-bundle-move";
import { listenCanvasDrag } from "./canvas-drag-events";
import type { CanvasTool } from "./canvas-port";
import { isInteractiveHtmlMaterialElement, type InteractiveHtmlMaterialMoveMessage } from "./interactive-html-embed";
import { extendMaterialDragSelection, getMaterialMoveSelection, movesWithMaterialAnnotations } from "./material-bundle-drag";
import { isYouTubeMaterialElement } from "./youtube-embed";

type ProjectedMediaDrag = MaterialBundleMoveDrag & {
  awaitingRelease?: boolean;
  htmlSource?: { elementId: string; screenX: number; screenY: number };
  onMoved?: () => void;
};

function hostPointer(
  drag: ProjectedMediaDrag,
  start: NonNullable<ProjectedMediaDrag["htmlSource"]>,
  point: Pick<PointerEvent, "pointerId" | "screenX" | "screenY">,
) {
  // The frame itself moves during the gesture; screen coordinates stay stable.
  return {
    pointerId: point.pointerId,
    clientX: drag.startClientX + point.screenX - start.screenX,
    clientY: drag.startClientY + point.screenY - start.screenY,
  };
}

export function useProjectedMediaMove(
  api: ExcalidrawImperativeAPI | null,
  rootRef: RefObject<HTMLDivElement | null>,
  activeTool: CanvasTool,
  spacePanReadyRef: RefObject<boolean>,
  clearImageFocus: () => void,
  onToolChange: (tool: CanvasTool) => void,
  transformDragThreshold: number,
) {
  const projectedMediaMoveDrag = useRef<ProjectedMediaDrag | null>(null);
  const [projectedMediaMoveActive, setProjectedMediaMoveActive] = useState(false);
  const isProjectedMediaMoving = useCallback(() => projectedMediaMoveDrag.current !== null, []);

  const beginProjectedMediaMove = useCallback((event: {clientX: number; clientY: number; pointerId: number; button: number}, elementId: string, onMoved?: () => void) => {
    if (!api || event.button !== 0 || projectedMediaMoveDrag.current) return;
    const elements = api.getSceneElements();
    const element = elements.find((candidate) => candidate.id === elementId && !candidate.isDeleted);
    if (!element || element.locked) return;
    const bundle = movesWithMaterialAnnotations(element)
      ? getMaterialMoveSelection(elements, element)
      : {members: [element], selectedGroupIds: {}};
    const {members: startElements, selectedGroupIds} = extendMaterialDragSelection(elements, element, bundle, api.getAppState());
    const startPointer = viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, api.getAppState());
    clearImageFocus();
    api.setActiveTool({ type: "selection" });
    api.updateScene({
      appState: {
        editingGroupId: null,
        editingTextElement: null,
        selectedElementIds: Object.fromEntries(startElements.map((candidate) => [candidate.id, true])),
        selectedGroupIds,
        selectedLinearElement: null,
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    onToolChange("selection");
    const drag: ProjectedMediaDrag = {
      moved: false,
      onMoved,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startElements,
      startPointer,
    };
    projectedMediaMoveDrag.current = drag;
    flushSync(() => setProjectedMediaMoveActive(true));
    return drag;
  }, [api, clearImageFocus, onToolChange]);

  const startProjectedMediaMove = useCallback((event: ReactPointerEvent<HTMLElement | SVGElement>, elementId: string, onMoved?: () => void) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    if (beginProjectedMediaMove(event, elementId, onMoved)) {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }, [beginProjectedMediaMove]);

  const updateProjectedMediaMove = useCallback((phase: MaterialMovePhase, point: {pointerId: number; clientX: number; clientY: number}, source: "native" | "html" = "native") => {
    const drag = projectedMediaMoveDrag.current;
    if (!api || !drag || drag.pointerId !== point.pointerId || Boolean(drag.htmlSource) !== (source === "html")) return false;
    if (phase !== "cancel" && !drag.moved && Math.hypot(point.clientX - drag.startClientX, point.clientY - drag.startClientY) >= transformDragThreshold) {
      drag.moved = true;
      drag.onMoved?.();
    }
    if (drag.moved) applyMaterialBundleMove(api, drag, phase, point);
    if (phase !== "move") {
      projectedMediaMoveDrag.current = null;
      flushSync(() => setProjectedMediaMoveActive(false));
      if (drag.htmlSource) {
        // Reset the iframe's gesture, including on a tap, blur or host-side end.
        const selector = `.interactive-html-canvas-frame[data-canvas-element-id="${CSS.escape(drag.htmlSource.elementId)}"] iframe`;
        const frame = rootRef.current?.querySelector<HTMLIFrameElement>(selector)?.contentWindow;
        frame?.postMessage({ type: "tafelraum:interactive-material-move-mode", enabled: false }, "*");
        if (api.getAppState().activeTool.type === "selection" && !spacePanReadyRef.current) {
          frame?.postMessage({ type: "tafelraum:interactive-material-move-mode", enabled: true }, "*");
        }
      }
      const finishedPlayerDrag = phase === "end" && drag.moved && drag.startElements.some(isYouTubeMaterialElement);
      if (finishedPlayerDrag || drag.startElements.some(element => isInteractiveHtmlMaterialElement(element) || isEmbeddedAppElement(element))) {
        rootRef.current?.querySelector<HTMLElement>(".excalidraw")?.focus();
      }
    }
    return phase === "cancel" || drag.moved;
  }, [api, rootRef, spacePanReadyRef, transformDragThreshold]);

  useEffect(() => {
    const route = (phase: MaterialMovePhase, event: PointerEvent) => {
      const drag = projectedMediaMoveDrag.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      // The pointer can leave the moving frame and continue in the host window.
      const point = drag.htmlSource ? hostPointer(drag, drag.htmlSource, event) : event;
      if (!updateProjectedMediaMove(phase, point, drag.htmlSource ? "html" : "native")) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const move = (event: PointerEvent) => {
      const drag = projectedMediaMoveDrag.current;
      if (drag?.awaitingRelease) {
        // WebKit can report buttons=0 on capture loss even mid-drag.
        // A subsequent pressed move proves capture was lost before release.
        if (event.buttons !== 0) route("cancel", event);
        return;
      }
      route("move", event);
    };
    const end = (event: PointerEvent) => route("end", event);
    const cancel = (event: PointerEvent | FocusEvent) => {
      const drag = projectedMediaMoveDrag.current;
      if (!drag) return;
      if ("pointerId" in event) {
        if (event.pointerId !== drag.pointerId) return;
        // Some webviews report capture loss just before the mouse release.
        // Let pointerup commit its exact coordinates. A missing release still
        // cancels this gesture, never a later one reusing the mouse pointer ID.
        if (event.type === "lostpointercapture" && event.pointerType === "mouse" && event.buttons === 0 && !drag.htmlSource) {
          drag.awaitingRelease = true;
          window.setTimeout(() => {
            if (projectedMediaMoveDrag.current === drag) route("cancel", event);
          }, 100);
          return;
        }
        return route("cancel", event);
      }
      updateProjectedMediaMove("cancel", {pointerId:drag.pointerId,clientX:drag.startClientX,clientY:drag.startClientY}, drag.htmlSource ? "html" : "native");
    };
    return listenCanvasDrag(move, end, cancel);
  }, [updateProjectedMediaMove]);

  const routeInteractiveHtmlMaterialMove = useCallback((elementId: string, message: InteractiveHtmlMaterialMoveMessage, viewportPoint: {x: number; y: number}) => {
    if (!api || !rootRef.current) return;
    if (message.phase === "start") {
      if (activeTool !== "selection" || spacePanReadyRef.current || projectedMediaMoveDrag.current) return;
      const target = api.getSceneElements().find(element => element.id === elementId && !element.isDeleted);
      if (!target || (!isInteractiveHtmlMaterialElement(target) && !isEmbeddedAppElement(target))) return;
      if (target.locked) {
        clearImageFocus();
        api.updateScene({appState:{editingGroupId:null,selectedElementIds:{[target.id]:true},selectedGroupIds:{},selectedLinearElement:null},captureUpdate:CaptureUpdateAction.NEVER});
        return;
      }
      const bounds = rootRef.current.getBoundingClientRect();
      const drag = beginProjectedMediaMove({clientX:bounds.left+viewportPoint.x,clientY:bounds.top+viewportPoint.y,pointerId:message.pointerId,button:0}, elementId);
      if (drag) drag.htmlSource = {elementId, screenX:message.screenX, screenY:message.screenY};
      return;
    }
    const drag = projectedMediaMoveDrag.current;
    if (drag?.htmlSource?.elementId !== elementId) return;
    updateProjectedMediaMove(message.phase, hostPointer(drag, drag.htmlSource, message), "html");
    if (message.phase === "end") rootRef.current.querySelector<HTMLElement>(".excalidraw")?.focus();
  }, [activeTool, api, beginProjectedMediaMove, clearImageFocus, rootRef, spacePanReadyRef, updateProjectedMediaMove]);

  return { startProjectedMediaMove, routeInteractiveHtmlMaterialMove, projectedMediaMoveActive, isProjectedMediaMoving };
}
