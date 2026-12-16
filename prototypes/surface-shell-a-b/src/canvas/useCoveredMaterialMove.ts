import { materialAnnotationGroupIds } from "./image-annotation-selection";
import { extendMaterialDragSelection, getMaterialBundleElements, movesWithMaterialAnnotations } from "./material-bundle-drag";
import { CaptureUpdateAction, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { coverBundleGroupId, isCoverTarget, type CoverTarget, type ImageCoverFrame } from "./canvas-cover-scene";
import { applyMaterialBundleMove, type MaterialBundleMoveDrag, type MaterialMovePhase } from "./apply-material-bundle-move";

export function useCoveredMaterialMove(
  api: ExcalidrawImperativeAPI | null,
  imageCoverFrame: ImageCoverFrame | null,
  transformDragThreshold: number,
) {
  const materialBundleMoveDrag = useRef<MaterialBundleMoveDrag | null>(null);
  const isCoveredMaterialMoving = useCallback(() => materialBundleMoveDrag.current !== null, []);

  const startCoveredMaterialDrag = useCallback((
    event: {
      clientX: number;
      clientY: number;
      pointerId: number;
      preventDefault(): void;
      stopPropagation(): void;
    },
    image: CoverTarget,
    cover: ExcalidrawElement,
    elements: readonly ExcalidrawElement[],
  ) => {
    if (!api) return;
    if (materialBundleMoveDrag.current) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const groups = movesWithMaterialAnnotations(image) ? materialAnnotationGroupIds(image) : [coverBundleGroupId(image)];
    const members = getMaterialBundleElements(elements, image.id, groups, cover.id);
    if (members.length < 2 || image.locked) return;
    const {members: startElements, selectedGroupIds} = extendMaterialDragSelection(
      elements, image, {members, selectedGroupIds: Object.fromEntries(groups.map(id => [id, true]))}, api.getAppState(),
    );

    event.preventDefault();
    event.stopPropagation();
    materialBundleMoveDrag.current = {
      moved: false,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startElements,
      startPointer: viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, api.getAppState()),
    };
    api.updateScene({
      appState: {
        editingGroupId: null,
        selectedElementIds: Object.fromEntries(startElements.map((element) => [element.id, true])),
        selectedGroupIds,
        selectedLinearElement: null,
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, [api]);

  const startCoveredMaterialDragFromFrame = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!api || !imageCoverFrame || !imageCoverFrame.isFull || (event.pointerType === "mouse" && event.button !== 0)) return;
    const elements = api.getSceneElements();
    const image = elements.find((element) => element.id === imageCoverFrame.imageId);
    const cover = elements.find((element) => element.id === imageCoverFrame.coverId && !element.isDeleted);
    if (!image || !isCoverTarget(image) || !cover) return;
    startCoveredMaterialDrag(event, image, cover, elements);
  }, [api, imageCoverFrame, startCoveredMaterialDrag]);

  useEffect(() => {
    const route = (phase: MaterialMovePhase, event: PointerEvent) => {
      const drag = materialBundleMoveDrag.current;
      if (!api || !drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      if (phase === "move") {
        drag.moved ||= Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY) >= transformDragThreshold;
      }
      if (drag.moved) applyMaterialBundleMove(api, drag, phase, event);
      if (phase !== "move") materialBundleMoveDrag.current = null;
    };
    const continueMaterialBundleMove = (event: PointerEvent) => route("move", event);
    const finishMaterialBundleMove = (event: PointerEvent) => route("end", event);
    const cancelMaterialBundleMove = (event: PointerEvent) => route("cancel", event);
    window.addEventListener("pointermove", continueMaterialBundleMove, true);
    window.addEventListener("pointerup", finishMaterialBundleMove, true);
    window.addEventListener("pointercancel", cancelMaterialBundleMove, true);
    return () => {
      window.removeEventListener("pointermove", continueMaterialBundleMove, true);
      window.removeEventListener("pointerup", finishMaterialBundleMove, true);
      window.removeEventListener("pointercancel", cancelMaterialBundleMove, true);
    };
  }, [api, transformDragThreshold]);

  return { startCoveredMaterialDrag, startCoveredMaterialDragFromFrame, isCoveredMaterialMoving };
}
