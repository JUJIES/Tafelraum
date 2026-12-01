import { CaptureUpdateAction, newElementWith, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { annotationAfterIndependentMove, annotationScrollProjection, independentAnnotationMovePatch } from "./annotation-move";
import { getCanvasAnnotationEditingGroupId } from "./image-annotation-groups";
import type { InteractiveHtmlScrollOffset } from "./interactive-html-embed";

type AnnotationMoveDrag = {
  elementId: ExcalidrawElement["id"];
  moved: boolean;
  pointerId: number;
  preservesNativeClick?: boolean;
  startClientX: number;
  startClientY: number;
  startElement: ExcalidrawElement;
  startPointer: { x: number; y: number };
};

export function useAnnotationMove(
  api: ExcalidrawImperativeAPI | null,
  interactiveHtmlScrollOffsets: RefObject<Map<string, InteractiveHtmlScrollOffset>>,
  transformDragThreshold: number,
) {
  const annotationMoveDrag = useRef<AnnotationMoveDrag | null>(null);
  const [projectedAnnotationDragId, setProjectedAnnotationDragId] = useState<string | null>(null);
  const getMovingAnnotationId = useCallback(() => annotationMoveDrag.current?.elementId, []);
  const beginAnnotationMove = useCallback((
    event: Pick<PointerEvent, "pointerId" | "clientX" | "clientY">,
    element: ExcalidrawElement,
    startPointer: { x: number; y: number },
    options?: { preservesNativeClick?: boolean; projected?: boolean },
  ) => {
    annotationMoveDrag.current = {
      elementId: element.id, startElement: element, startPointer, moved: false,
      pointerId: event.pointerId, startClientX: event.clientX, startClientY: event.clientY,
      preservesNativeClick: options?.preservesNativeClick,
    };
    if (options?.projected) setProjectedAnnotationDragId(element.id);
  }, []);

  useEffect(() => {
    const translatedElement = (drag: AnnotationMoveDrag, event: PointerEvent) => {
      if (!api) return null;
      const point = viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, api.getAppState());
      const elements = api.getSceneElements();
      const current = elements.find(element => element.id === drag.elementId && !element.isDeleted);
      if (!current) return null;
      const projection = annotationScrollProjection(drag.startElement,elements,interactiveHtmlScrollOffsets.current);
      // Positions use the stable gesture origin, revisions use the latest
      // element. Reusing the origin's revision leaves the HTML cache key unchanged.
      return newElementWith(current, independentAnnotationMovePatch(drag.startElement,
        {x:point.x-drag.startPointer.x,y:point.y-drag.startPointer.y},
        projection.translation,projection.currentScrollAnchor));
    };

    const continueAnnotationMove = (event: PointerEvent) => {
      const drag = annotationMoveDrag.current;
      if (!api || !drag || drag.pointerId !== event.pointerId) return;
      const movedElement = translatedElement(drag, event);
      if (!movedElement) return;
      drag.moved ||= Math.hypot(
        event.clientX - drag.startClientX,
        event.clientY - drag.startClientY,
      ) >= transformDragThreshold;
      if (!drag.moved) {
        if (!drag.preservesNativeClick) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      flushSync(() => api.updateScene({
        elements: api.getSceneElements().map((element) => element.id === drag.elementId ? movedElement : element),
        // Binding remains until drop, but its engine group-edit rectangle must
        // not grow across the canvas while an annotation moves independently.
        appState:{editingGroupId:null,selectedGroupIds:{}},
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      }));
    };

    const finishAnnotationMove = (event: PointerEvent) => {
      const drag = annotationMoveDrag.current;
      if (!api || !drag || drag.pointerId !== event.pointerId) return;
      let movedElement = translatedElement(drag, event);
      if (drag.moved && movedElement) {
        const elements = api.getSceneElements();
        const {translation} = annotationScrollProjection(movedElement,elements,interactiveHtmlScrollOffsets.current);
        const settled = annotationAfterIndependentMove(movedElement,elements,translation,interactiveHtmlScrollOffsets.current);
        if (settled !== movedElement) movedElement = newElementWith(movedElement,{
          x:settled.x,y:settled.y,groupIds:[...settled.groupIds],customData:settled.customData,
        });
        annotationMoveDrag.current = null;
        // Record the entire independent gesture (position and binding) as one undo step.
        flushSync(() => api.updateScene({
          elements: api.getSceneElements().map(element => element.id === drag.elementId ? drag.startElement : element),
          captureUpdate: CaptureUpdateAction.EVENTUALLY,
        }));
        event.preventDefault();
        event.stopPropagation();
        api.updateScene({
          elements: api.getSceneElements().map((element) => element.id === drag.elementId ? movedElement! : element),
          appState: {editingGroupId: getCanvasAnnotationEditingGroupId(movedElement)},
          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
        });
      } else if (!drag.preservesNativeClick) {
        event.preventDefault();
        event.stopPropagation();
      }
      annotationMoveDrag.current = null;
      setProjectedAnnotationDragId(null);
      if (!drag.moved) api.updateScene({appState:{selectedElementIds:{...api.getAppState().selectedElementIds}},captureUpdate:CaptureUpdateAction.NEVER});
    };

    const cancelAnnotationMove = (event: PointerEvent) => {
      const drag = annotationMoveDrag.current;
      if (!api || !drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      annotationMoveDrag.current = null;
      setProjectedAnnotationDragId(null);
      api.updateScene({
        elements: api.getSceneElements().map((element) => drag.moved && element.id === drag.elementId ? drag.startElement : element),
        appState:{selectedElementIds:{...api.getAppState().selectedElementIds}},
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    };

    window.addEventListener("pointermove", continueAnnotationMove, true);
    window.addEventListener("pointerup", finishAnnotationMove, true);
    window.addEventListener("pointercancel", cancelAnnotationMove, true);
    return () => {
      window.removeEventListener("pointermove", continueAnnotationMove, true);
      window.removeEventListener("pointerup", finishAnnotationMove, true);
      window.removeEventListener("pointercancel", cancelAnnotationMove, true);
    };
  }, [api, interactiveHtmlScrollOffsets, transformDragThreshold]);

  return { beginAnnotationMove, getMovingAnnotationId, projectedAnnotationDragId };
}
