import type { ToggleCanvasCover } from "./useCanvasCovers";
import { snapCover } from "./cover-snap";
import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { CaptureUpdateAction, newElementWith, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { coverRectForTarget, isShapedCoverTarget } from "./canvas-cover-geometry";
import {
  getImageCoverEdge,
  isCoverTarget,
  shapedCoverElement,
  type CoverTarget,
  type ImageCoverFrame,
} from "./canvas-cover-scene";
import { canvasCoverStrokeWidth } from "./canvas-cover-target";
import { imageCoverRectToScene, imagePointToNormalized, type ImageCoverHandle, type ImageCoverRect } from "./image-cover";
import { commitCanvasGesture } from "./commit-canvas-gesture";

type ImageCoverDrag = {
  coverId: ExcalidrawElement["id"];
  handle: ImageCoverHandle;
  image: CoverTarget;
  moved: boolean;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startCover: ExcalidrawElement;
  startPointer: { x: number; y: number };
  startRect: ImageCoverRect;
};

const imageCoverMinimumCssSize = 20;
export const imageCoverHandles: readonly { handle: Exclude<ImageCoverHandle, "move">; label: string }[] = [
  { handle: "north-west", label: "Obere linke Ecke der Abdeckung ziehen" },
  { handle: "north", label: "Obere Kante der Abdeckung ziehen" },
  { handle: "north-east", label: "Obere rechte Ecke der Abdeckung ziehen" },
  { handle: "east", label: "Rechte Kante der Abdeckung ziehen" },
  { handle: "south-east", label: "Untere rechte Ecke der Abdeckung ziehen" },
  { handle: "south", label: "Untere Kante der Abdeckung ziehen" },
  { handle: "south-west", label: "Untere linke Ecke der Abdeckung ziehen" },
  { handle: "west", label: "Linke Kante der Abdeckung ziehen" },
];

export function useImageCoverGrips(
  api: ExcalidrawImperativeAPI | null,
  transformDragThreshold: number,
  toggleCanvasCover: ToggleCanvasCover,
) {
  const imageCoverDrag = useRef<ImageCoverDrag | null>(null);
  const isCoverDragging = useCallback(() => imageCoverDrag.current !== null, []);

  const updateImageCoverDrag = useCallback(
    (drag: ImageCoverDrag, clientX: number, clientY: number, phase: "preview" | "commit") => {
      if (!api) return;
      const appState = api.getAppState();
      const point = viewportCoordsToSceneCoords({ clientX, clientY }, appState);
      const normalizedPoint = imagePointToNormalized(drag.image, point);
      const minimumWidth = Math.min(1, imageCoverMinimumCssSize / (Math.abs(drag.image.width) * appState.zoom.value));
      const minimumHeight = Math.min(1, imageCoverMinimumCssSize / (Math.abs(drag.image.height) * appState.zoom.value));
      const { rect, open } = snapCover(
        drag.startRect,
        drag.handle,
        normalizedPoint.x - drag.startPointer.x,
        normalizedPoint.y - drag.startPointer.y,
        minimumWidth,
        minimumHeight,
      );
      if (open && phase === "commit") {
        toggleCanvasCover(drag.image.id, { reveal: true, snapStart: drag.startCover });
        return;
      }
      const nextCover = isShapedCoverTarget(drag.image)
        ? shapedCoverElement(drag.image, rect, drag.startCover)
        : newElementWith(drag.startCover, {
            ...imageCoverRectToScene(drag.image, rect),
            strokeWidth: canvasCoverStrokeWidth(drag.image, rect),
            customData: { ...drag.startCover.customData, coverRect: rect },
          });
      const coverWithEdge = newElementWith(nextCover, {
        customData: {
          ...nextCover.customData,
          closedRect: drag.handle === "move" ? rect : (drag.startCover.customData?.closedRect ?? drag.startRect),
          coverEdge: getImageCoverEdge(drag.startCover, rect),
        },
      });
      const elements = api.getSceneElements().map((element) => (element.id === drag.coverId ? coverWithEdge : element));
      if (phase === "commit") {
        commitCanvasGesture(api, [drag.startCover], elements);
      } else {
        api.updateScene({ elements, captureUpdate: CaptureUpdateAction.EVENTUALLY });
      }
    },
    [api, toggleCanvasCover],
  );

  const startImageCoverDrag = useCallback(
    (
      event: Pick<
        ReactPointerEvent,
        "clientX" | "clientY" | "pointerId" | "button" | "pointerType" | "preventDefault" | "stopPropagation"
      >,
      handle: ImageCoverHandle,
      frame: ImageCoverFrame | null,
      firstMove?: { clientX: number; clientY: number },
    ) => {
      if (!api || !frame || (event.pointerType === "mouse" && event.button !== 0)) return;
      const elements = api.getSceneElements();
      const image = elements.find((element) => element.id === frame.imageId);
      const cover = elements.find((element) => element.id === frame.coverId && !element.isDeleted);
      if (!image || !isCoverTarget(image) || !cover) return;

      event.preventDefault();
      event.stopPropagation();
      const point = viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, api.getAppState());
      imageCoverDrag.current = {
        coverId: cover.id,
        handle,
        image,
        moved: Boolean(firstMove),
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startCover: cover,
        startPointer: imagePointToNormalized(image, point),
        startRect: coverRectForTarget(image, cover),
      };
      if (firstMove) updateImageCoverDrag(imageCoverDrag.current, firstMove.clientX, firstMove.clientY, "preview");
    },
    [api, updateImageCoverDrag],
  );

  useEffect(() => {
    const continueImageCoverDrag = (event: PointerEvent) => {
      const drag = imageCoverDrag.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      drag.moved ||=
        Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY) >= transformDragThreshold;
      if (!drag.moved) return;
      updateImageCoverDrag(drag, event.clientX, event.clientY, "preview");
    };

    const finishImageCoverDrag = (event: PointerEvent) => {
      const drag = imageCoverDrag.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      if (drag.moved) updateImageCoverDrag(drag, event.clientX, event.clientY, "commit");
      imageCoverDrag.current = null;
    };

    const cancelImageCoverDrag = (event: PointerEvent) => {
      const drag = imageCoverDrag.current;
      if (!api || !drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      if (drag.moved) {
        api.updateScene({
          elements: api.getSceneElements().map((element) => (element.id === drag.coverId ? drag.startCover : element)),
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      }
      imageCoverDrag.current = null;
    };

    window.addEventListener("pointermove", continueImageCoverDrag, true);
    window.addEventListener("pointerup", finishImageCoverDrag, true);
    window.addEventListener("pointercancel", cancelImageCoverDrag, true);
    return () => {
      window.removeEventListener("pointermove", continueImageCoverDrag, true);
      window.removeEventListener("pointerup", finishImageCoverDrag, true);
      window.removeEventListener("pointercancel", cancelImageCoverDrag, true);
    };
  }, [api, updateImageCoverDrag, transformDragThreshold]);

  return { startImageCoverDrag, isCoverDragging };
}
