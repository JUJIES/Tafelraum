import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { CaptureUpdateAction, newElementWith, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { Blend, Square, ScatterChart } from "lucide-react";
import { t } from "../i18n";
import { coverRectForTarget, isShapedCoverTarget } from "./canvas-cover-geometry";
import { getImageCoverEdge, isCoverTarget, shapedCoverElement, type CoverTarget, type ImageCoverFrame } from "./canvas-cover-scene";
import { canvasCoverStrokeWidth } from "./canvas-cover-target";
import { imageCoverRectToScene, imagePointToNormalized, transformImageCoverRect, type CoverFinish, type ImageCoverHandle, type ImageCoverRect } from "./image-cover";
import { acceptCanvasDragEvent, listenCanvasDrag } from "./canvas-drag-events";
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

const imageCoverMinimumCssSize = 40;
const imageCoverHandles: readonly { handle: Exclude<ImageCoverHandle, "move">; label: string }[] = [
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
  imageCoverFrame: ImageCoverFrame | null,
  transformDragThreshold: number,
) {
  const imageCoverDrag = useRef<ImageCoverDrag | null>(null);
  const isCoverDragging = useCallback(() => imageCoverDrag.current !== null, []);

  const updateImageCoverDrag = useCallback((
    drag: ImageCoverDrag,
    clientX: number,
    clientY: number,
    phase: "preview" | "commit",
  ) => {
    if (!api) return;
    const appState = api.getAppState();
    const point = viewportCoordsToSceneCoords({ clientX, clientY }, appState);
    const normalizedPoint = imagePointToNormalized(drag.image, point);
    const minimumWidth = Math.min(1, imageCoverMinimumCssSize / (Math.abs(drag.image.width) * appState.zoom.value));
    const minimumHeight = Math.min(1, imageCoverMinimumCssSize / (Math.abs(drag.image.height) * appState.zoom.value));
    const rect = transformImageCoverRect(
      drag.startRect,
      drag.handle,
      normalizedPoint.x - drag.startPointer.x,
      normalizedPoint.y - drag.startPointer.y,
      minimumWidth,
      minimumHeight,
    );
    const nextCover = isShapedCoverTarget(drag.image)
      ? shapedCoverElement(drag.image, rect, drag.startCover)
      : newElementWith(drag.startCover, {
          ...imageCoverRectToScene(drag.image, rect),
          strokeWidth: canvasCoverStrokeWidth(drag.image, rect),
          customData: { ...drag.startCover.customData, coverRect: rect },
        });
    const coverWithEdge = newElementWith(nextCover, { customData: {
      ...nextCover.customData, coverEdge: getImageCoverEdge(drag.startCover, rect),
    } });
    const elements = api.getSceneElements().map(element => element.id === drag.coverId ? coverWithEdge : element);
    if (phase === "commit") {
      commitCanvasGesture(api, [drag.startCover], elements);
    } else {
      api.updateScene({ elements, captureUpdate: CaptureUpdateAction.EVENTUALLY });
    }
  }, [api]);

  const startImageCoverDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>, handle: ImageCoverHandle) => {
    if (!api || imageCoverDrag.current || !imageCoverFrame || (event.pointerType === "mouse" && event.button !== 0)) return;
    const elements = api.getSceneElements();
    const image = elements.find((element) => element.id === imageCoverFrame.imageId);
    const cover = elements.find((element) => element.id === imageCoverFrame.coverId && !element.isDeleted);
    if (!image || !isCoverTarget(image) || !cover) return;

    event.preventDefault();
    event.stopPropagation();
    const point = viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, api.getAppState());
    imageCoverDrag.current = {
      coverId: cover.id,
      handle,
      image,
      moved: false,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startCover: cover,
      startPointer: imagePointToNormalized(image, point),
      startRect: coverRectForTarget(image, cover),
    };
  }, [api, imageCoverFrame]);

  useEffect(() => {
    const continueImageCoverDrag = (event: PointerEvent) => {
      const drag = imageCoverDrag.current;
      if (!drag || !acceptCanvasDragEvent(event, drag.pointerId)) return;
      drag.moved ||= Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY) >= transformDragThreshold;
      if (!drag.moved) return;
      updateImageCoverDrag(drag, event.clientX, event.clientY, "preview");
    };

    const finishImageCoverDrag = (event: PointerEvent) => {
      const drag = imageCoverDrag.current;
      if (!drag || !acceptCanvasDragEvent(event, drag.pointerId)) return;
      if (drag.moved) updateImageCoverDrag(drag, event.clientX, event.clientY, "commit");
      imageCoverDrag.current = null;
    };

    const cancelImageCoverDrag = (event: PointerEvent | FocusEvent) => {
      const drag = imageCoverDrag.current;
      if (!api || !drag || !acceptCanvasDragEvent(event, drag.pointerId)) return;
      if (drag.moved) {
        api.updateScene({
          elements: api.getSceneElements().map((element) => element.id === drag.coverId ? drag.startCover : element),
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      }
      imageCoverDrag.current = null;
    };

    return listenCanvasDrag(continueImageCoverDrag, finishImageCoverDrag, cancelImageCoverDrag);
  }, [api, updateImageCoverDrag, transformDragThreshold]);

  return { startImageCoverDrag, isCoverDragging };
}

type GripEvent = ReactPointerEvent<HTMLButtonElement>;

export function ImageCoverControls({ frame, onFinishChange, selectionActive, onGripDown, onMoveMaterial }: {
  frame: ImageCoverFrame;
  onFinishChange(finish: CoverFinish): void;
  selectionActive: boolean;
  onGripDown: (event: GripEvent, handle: ImageCoverHandle) => void;
  onMoveMaterial: (event: GripEvent) => void;
}) {
  return (
    <div
      className={`image-cover-controls${frame.isFull ? " is-full" : ""}${frame.width < 160 || frame.height < 95 ? " is-compact" : ""}`}
      aria-label={t("Abdeckung bearbeiten")}
      style={{
        height: frame.height,
        left: frame.centerX,
        top: frame.centerY,
        transform: `translate(-50%, -50%) rotate(${frame.angle}rad)`,
        width: frame.width,
      }}
    >
      {(!frame.isFull || selectionActive) && (
        <button
          className="image-cover-move-surface"
          type="button"
          aria-label={frame.isFull ? t("Inhalt verschieben") : t("Abdeckung verschieben")}
          title={frame.isFull ? t("Inhalt verschieben") : t("Abdeckung verschieben")}
          onPointerDown={frame.isFull
            ? onMoveMaterial
            : (event) => onGripDown(event, "move")}
        />
      )}
      <div className="image-cover-finish" role="group" aria-label={t("Abdeckung bearbeiten")}>
        {([["glass",t("Mattglas"),Blend],["pigment",t("Pigment"),ScatterChart],["opaque",t("Blickdicht"),Square]] as const)
          .map(([finish,label,Icon]) => {
            const disabled = finish === "pigment" && frame.source === "embedded";
            return <button type="button" key={finish} aria-label={label} aria-pressed={frame.finish === finish}
              title={disabled ? t("Pigment ist für eingebettete Inhalte nicht verfügbar") : label}
              disabled={disabled}
              onPointerDown={event => {event.stopPropagation(); event.preventDefault();}}
              onClick={event => {event.stopPropagation(); onFinishChange(finish);}}>
              <Icon aria-hidden="true" size={16} fill={finish === "opaque" ? "currentColor" : "none"}/>
            </button>;
          })}
      </div>
      {imageCoverHandles.map(({ handle, label }) => (
        <button
          className={`image-cover-resize-handle is-${handle}`}
          type="button"
          aria-label={t(label)}
          title={t(label)}
          key={handle}
          onPointerDown={(event) => onGripDown(event, handle)}
        />
      ))}
    </div>
  );
}
