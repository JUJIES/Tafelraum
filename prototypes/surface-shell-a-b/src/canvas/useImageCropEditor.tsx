import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { CaptureUpdateAction, newElementWith, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement, ExcalidrawImageElement } from "@excalidraw/excalidraw/element/types";
import { Crop, Scan } from "lucide-react";
import { t } from "../i18n";
import type { ImageQuickActions } from "./canvas-quick-actions";
import { imagePointToNormalized } from "./image-cover";
import { getImageCropSelectionFrame, getImageCropTrimHandleStyle, sameImageCropSelectionFrame, type ImageCropSelectionFrame } from "./image-selection-geometry";
import { loadImageDimensions } from "./image-dimensions";
import {
  applyImageCropRect,
  imageCropRectFromPoints,
  imageCropRectFromTrimHandle,
  shouldExitImageCropUi,
  type ImageCropTrimHandle,
  type NormalizedImageCropRect,
} from "./image-crop";

type ImageCropSelectionDragBase = {
  image: ExcalidrawImageElement;
  naturalHeight: number;
  naturalWidth: number;
  pointerId: number;
  startClientX: number;
  startClientY: number;
};

type ImageCropSelectionDrag = ImageCropSelectionDragBase & ({
  mode: "select";
  startPoint: { x: number; y: number };
} | {
  handle: ImageCropTrimHandle;
  mode: "trim";
  grabOffset: { x: number; y: number };
  startRect: NormalizedImageCropRect;
});

const imageCropTrimHandles: readonly { handle: ImageCropTrimHandle; label: string }[] = [
  { handle: "north", label: "Oberen Bildrand trimmen" },
  { handle: "south", label: "Unteren Bildrand trimmen" },
  { handle: "west", label: "Linken Bildrand trimmen" },
  { handle: "east", label: "Rechten Bildrand trimmen" },
  { handle: "north-west", label: "Obere linke Ecke trimmen" },
  { handle: "north-east", label: "Obere rechte Ecke trimmen" },
  { handle: "south-west", label: "Untere linke Ecke trimmen" },
  { handle: "south-east", label: "Untere rechte Ecke trimmen" },
];
const fullImageCropRect: NormalizedImageCropRect = { height: 1, width: 1, x: 0, y: 0 };

export function useImageCropEditor(
  api: ExcalidrawImperativeAPI | null,
  rootRef: RefObject<HTMLDivElement | null>,
  imageQuickActions: ImageQuickActions | null,
  setCanvasActionError: (message: string) => void,
  transformDragThreshold: number,
) {
  const imageCropSelectionDrag = useRef<ImageCropSelectionDrag | null>(null);
  const imageCropSelectionRef = useRef<ImageCropSelectionFrame | null>(null);
  const [imageCropMenuImageId, setImageCropMenuImageId] = useState<ExcalidrawImageElement["id"] | null>(null);
  const [imageCropSelection, setImageCropSelection] = useState<ImageCropSelectionFrame | null>(null);

  const pendingCropMeasurement = useRef<symbol | null>(null);
  const closeImageCropMenu = useCallback(() => {
    pendingCropMeasurement.current = null;
    setImageCropMenuImageId(null);
  }, []);

  const clearImageCropSelection = useCallback(() => {
    imageCropSelectionDrag.current = null;
    imageCropSelectionRef.current = null;
    setImageCropSelection(null);
  }, []);

  useEffect(() => {
    const visibleQuickActionImageId = imageQuickActions?.imageId ?? null;
    const cropSelectionImageId = imageCropSelectionRef.current?.imageId ?? null;
    if (shouldExitImageCropUi(cropSelectionImageId, visibleQuickActionImageId)) {
      clearImageCropSelection();
    }
    if (shouldExitImageCropUi(imageCropMenuImageId, visibleQuickActionImageId)) {
      closeImageCropMenu();
    }
  }, [clearImageCropSelection, closeImageCropMenu, imageCropMenuImageId, imageQuickActions]);

  const toggleImageCropMenu = useCallback((imageId: ExcalidrawImageElement["id"]) => {
    if (!api) return;
    const appState = api.getAppState();
    if (appState.croppingElementId === imageId) {
      api.updateScene({ appState: { croppingElementId: null }, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      return;
    }
    if (imageCropSelectionRef.current?.imageId === imageId) {
      clearImageCropSelection();
      return;
    }
    pendingCropMeasurement.current = null;
    setImageCropMenuImageId((current) => current === imageId ? null : imageId);
  }, [api, clearImageCropSelection]);

  const startImageCropEditor = useCallback(async (
    imageId: ExcalidrawImageElement["id"],
    mode: ImageCropSelectionFrame["mode"],
  ) => {
    if (!api) return;
    const image = api.getSceneElements().find((element) => element.id === imageId && element.type === "image");
    if (!image || image.type !== "image" || image.isDeleted || !image.fileId) return;
    const file = api.getFiles()[image.fileId];
    if (!file) {
      setCanvasActionError("Bild konnte nicht zum Zuschneiden vorbereitet werden.");
      return;
    }
    const request = Symbol();
    pendingCropMeasurement.current = request;
    try {
      const natural = image.crop
        ? { height: image.crop.naturalHeight, width: image.crop.naturalWidth }
        : await loadImageDimensions(file.dataURL);
      if (pendingCropMeasurement.current !== request || !rootRef.current) return;
      const current = api.getSceneElements().find(element => element.id === imageId);
      if (current?.type !== "image" || current.isDeleted || current.fileId !== image.fileId || current.crop !== image.crop) return;
      const frame = getImageCropSelectionFrame(
        current,
        natural,
        mode,
        mode === "trim" ? fullImageCropRect : null,
        api.getAppState(),
        rootRef.current,
      );
      if (!frame) return;
      if (api.getAppState().croppingElementId) {
        api.updateScene({ appState: { croppingElementId: null }, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      }
      closeImageCropMenu();
      imageCropSelectionRef.current = frame;
      setImageCropSelection(frame);
    } catch (error: unknown) {
      if (pendingCropMeasurement.current !== request || !rootRef.current) return;
      console.error(t("Bild konnte nicht zum Zuschneiden vorbereitet werden."), error);
      setCanvasActionError("Bild konnte nicht zum Zuschneiden vorbereitet werden.");
    } finally {
      if (pendingCropMeasurement.current === request) pendingCropMeasurement.current = null;
    }
  }, [api, closeImageCropMenu, rootRef, setCanvasActionError]);

  const startImageCropSelectionDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!api || !imageCropSelection) return;
    const image = api.getSceneElements().find((element) => (
      element.id === imageCropSelection.imageId && element.type === "image" && !element.isDeleted
    ));
    if (!image || image.type !== "image") return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, api.getAppState());
    imageCropSelectionDrag.current = {
      image,
      mode: "select",
      naturalHeight: imageCropSelection.naturalHeight,
      naturalWidth: imageCropSelection.naturalWidth,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startPoint: imagePointToNormalized(image, point),
    };
  }, [api, imageCropSelection]);

  const startImageTrimDrag = useCallback((
    event: ReactPointerEvent<HTMLButtonElement>,
    handle: ImageCropTrimHandle,
  ) => {
    if (!api || imageCropSelection?.mode !== "trim" || !imageCropSelection.rect) return;
    const image = api.getSceneElements().find((element) => (
      element.id === imageCropSelection.imageId && element.type === "image" && !element.isDeleted
    ));
    if (!image || image.type !== "image") return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = viewportCoordsToSceneCoords(event, api.getAppState());
    const pointer = imagePointToNormalized(image, point);
    const rect = imageCropSelection.rect;
    const edgeX = handle.includes("east") ? rect.x + rect.width : rect.x;
    const edgeY = handle.includes("south") ? rect.y + rect.height : rect.y;
    imageCropSelectionDrag.current = {
      grabOffset: { x: pointer.x - edgeX, y: pointer.y - edgeY },
      handle,
      image,
      mode: "trim",
      naturalHeight: imageCropSelection.naturalHeight,
      naturalWidth: imageCropSelection.naturalWidth,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startRect: imageCropSelection.rect,
    };
  }, [api, imageCropSelection]);

  useEffect(() => {
    const updateSelection = (drag: ImageCropSelectionDrag, clientX: number, clientY: number) => {
      if (!api) return null;
      const point = viewportCoordsToSceneCoords({ clientX, clientY }, api.getAppState());
      const normalizedPoint = imagePointToNormalized(drag.image, point);
      const rect = drag.mode === "select"
        ? imageCropRectFromPoints(drag.startPoint, normalizedPoint)
        : imageCropRectFromTrimHandle(drag.startRect, drag.handle, {
          x: normalizedPoint.x - drag.grabOffset.x,
          y: normalizedPoint.y - drag.grabOffset.y,
        });
      const current = imageCropSelectionRef.current;
      if (!current || current.imageId !== drag.image.id) return rect;
      const next = { ...current, rect };
      imageCropSelectionRef.current = next;
      setImageCropSelection(next);
      return rect;
    };

    const continueSelection = (event: PointerEvent) => {
      const drag = imageCropSelectionDrag.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      updateSelection(drag, event.clientX, event.clientY);
    };

    const restorePreview = (drag: ImageCropSelectionDrag) => {
      const current = imageCropSelectionRef.current;
      if (current?.imageId !== drag.image.id) return;
      const next = { ...current, rect: drag.mode === "trim" ? drag.startRect : null };
      imageCropSelectionRef.current = next;
      setImageCropSelection(next);
    };

    const cancelSelection = (event: PointerEvent) => {
      const drag = imageCropSelectionDrag.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      imageCropSelectionDrag.current = null;
      restorePreview(drag);
    };

    const finishSelection = (event: PointerEvent) => {
      const drag = imageCropSelectionDrag.current;
      if (!api || !drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      const rect = updateSelection(drag, event.clientX, event.clientY);
      imageCropSelectionDrag.current = null;
      const moved = Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY);
      if (!rect || moved < transformDragThreshold || rect.width < 0.02 || rect.height < 0.02) {
        restorePreview(drag);
        return;
      }
      const crop = applyImageCropRect(
        drag.image,
        rect,
        { height: drag.naturalHeight, width: drag.naturalWidth },
      );
      api.updateScene({
        elements: api.getSceneElements().map((element) => element.id === drag.image.id
          ? newElementWith(element, crop)
          : element),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      if (drag.mode === "select") {
        clearImageCropSelection();
      } else {
        const current = imageCropSelectionRef.current;
        if (!current) return;
        const next = { ...current, rect: fullImageCropRect };
        imageCropSelectionRef.current = next;
        setImageCropSelection(next);
      }
    };

    window.addEventListener("pointermove", continueSelection, true);
    window.addEventListener("pointerup", finishSelection, true);
    window.addEventListener("pointercancel", cancelSelection, true);
    return () => {
      window.removeEventListener("pointermove", continueSelection, true);
      window.removeEventListener("pointerup", finishSelection, true);
      window.removeEventListener("pointercancel", cancelSelection, true);
    };
  }, [api, clearImageCropSelection, transformDragThreshold]);

  useEffect(() => {
    const closeCropUi = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      closeImageCropMenu();
      if (imageCropSelectionRef.current) clearImageCropSelection();
    };
    window.addEventListener("keydown", closeCropUi, true);
    return () => window.removeEventListener("keydown", closeCropUi, true);
  }, [clearImageCropSelection, closeImageCropMenu]);

  const syncCropFrame = useCallback((elementsById: ReadonlyMap<string, ExcalidrawElement>, appState: AppState) => {
    const cropSelection = imageCropSelectionRef.current;
    if (cropSelection) {
      const cropImage = elementsById.get(cropSelection.imageId);
      const nextCropSelection = cropImage?.type === "image" && !cropImage.isDeleted
        ? getImageCropSelectionFrame(
          cropImage,
          { height: cropSelection.naturalHeight, width: cropSelection.naturalWidth },
          cropSelection.mode,
          cropSelection.rect,
          appState,
          rootRef.current,
        )
        : null;
      if (!sameImageCropSelectionFrame(cropSelection, nextCropSelection)) {
        imageCropSelectionRef.current = nextCropSelection;
        setImageCropSelection(nextCropSelection);
      }
    }
  }, [rootRef]);

  const isCropDragging = useCallback(() => imageCropSelectionDrag.current !== null, []);
  const getCropImageId = useCallback(() => imageCropSelectionRef.current?.imageId ?? null, []);

  const cropFrame = imageCropSelection && (
    <div
      className={`image-crop-selection-frame is-${imageCropSelection.mode}`}
      aria-label={imageCropSelection.mode === "trim" ? t("Bildränder trimmen") : t("Bildausschnitt auswählen")}
      style={{
        height: imageCropSelection.height,
        left: imageCropSelection.centerX,
        top: imageCropSelection.centerY,
        transform: `translate(-50%, -50%) rotate(${imageCropSelection.angle}rad)`,
        width: imageCropSelection.width,
      }}
    >
      {imageCropSelection.mode === "select" ? (
        <button
          className="image-crop-selection-surface"
          type="button"
          aria-label={t("Ausschnitt aufziehen")}
          onPointerDown={startImageCropSelectionDrag}
        />
      ) : (
        <div
          className="image-crop-trim-shield"
          aria-hidden="true"
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
        />
      )}
      {imageCropSelection.rect && (
        <span
          className="image-crop-selection-window"
          aria-hidden="true"
          style={{
            height: `${imageCropSelection.rect.height * 100}%`,
            left: `${imageCropSelection.rect.x * 100}%`,
            top: `${imageCropSelection.rect.y * 100}%`,
            width: `${imageCropSelection.rect.width * 100}%`,
          }}
        />
      )}
      {imageCropSelection.mode === "trim" && imageCropSelection.rect && imageCropTrimHandles.map(({ handle, label }) => (
        <button
          className={`image-crop-trim-handle is-${handle}`}
          type="button"
          key={handle}
          aria-label={t(label)}
          title={t(label)}
          style={getImageCropTrimHandleStyle(handle, imageCropSelection.rect!)}
          onPointerDown={(event) => startImageTrimDrag(event, handle)}
        />
      ))}
    </div>
  );
  const cropMenu = imageQuickActions && imageCropMenuImageId === imageQuickActions.imageId && (
    <div
      className="image-crop-mode-menu"
      role="menu"
      aria-label={t("Zuschneideart")}
      style={{
        left: Math.min(
          Math.max(150, imageQuickActions.crop.x),
          Math.max(150, (rootRef.current?.clientWidth ?? window.innerWidth) - 150),
        ),
        top: imageQuickActions.crop.y,
      }}
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <button type="button" role="menuitem" onClick={() => void startImageCropEditor(imageQuickActions.imageId, "select")}>
        <Scan aria-hidden="true" strokeWidth={1.9}/>
        <span>{t("Ausschnitt wählen")}</span>
      </button>
      <button type="button" role="menuitem" onClick={() => void startImageCropEditor(imageQuickActions.imageId, "trim")}>
        <Crop aria-hidden="true" strokeWidth={1.9}/>
        <span>{t("Ränder trimmen")}</span>
      </button>
    </div>
  );

  return {
    cropFrame,
    cropMenu,
    imageCropMenuImageId,
    activeCropImageId: imageCropSelection?.imageId,
    closeImageCropMenu,
    toggleImageCropMenu,
    syncCropFrame,
    getCropImageId,
    isCropDragging,
  };
}
