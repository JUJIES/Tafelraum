import { CaptureUpdateAction, newElementWith, sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawImageElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { getImageAnnotationBundle } from "./image-annotation-groups";
import { rotateAroundCenter } from "./image-rotation-handle";
import { snapImageRotation } from "./rotation-snap";

type ImageTransformDrag = {
  imageId: ExcalidrawImageElement["id"];
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startElement: ExcalidrawImageElement;
  startElements: readonly ExcalidrawElement[];
  centerScene: { x: number; y: number };
  centerViewport: { x: number; y: number };
  startPointerAngle: number;
};

type ImageTransformPreview = {
  angle: number;
  centerX: number;
  centerY: number;
  height: number;
  width: number;
};

function rotationAtPointer(drag: ImageTransformDrag, clientX: number, clientY: number, snapRotation: boolean, threshold: number) {
  if (Math.hypot(clientX - drag.startClientX, clientY - drag.startClientY) < threshold) return null;
  const pointerAngle = Math.atan2(clientY - drag.centerViewport.y, clientX - drag.centerViewport.x);
  const angle = drag.startElement.angle + pointerAngle - drag.startPointerAngle;
  const nextAngle = snapImageRotation(angle, snapRotation);
  return { angle: nextAngle, deltaAngle: nextAngle - drag.startElement.angle };
}

export function useImageRotation(
  api: ExcalidrawImperativeAPI | null,
  rootRef: RefObject<HTMLDivElement | null>,
  imageId: string | undefined,
  threshold: number,
) {
  const imageTransformDrag = useRef<ImageTransformDrag | null>(null);
  const [imageTransformPreview, setImageTransformPreview] = useState<ImageTransformPreview | null>(null);
  const isImageRotating = useCallback(() => imageTransformDrag.current !== null, []);

  const startImageRotation = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (!api || !imageId || (event.pointerType === "mouse" && event.button !== 0)) return;
    const image = api.getSceneElements().find((element) => element.id === imageId);
    const rootBounds = rootRef.current?.getBoundingClientRect();
    if (!image || image.type !== "image" || !rootBounds) return;

    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const appState = api.getAppState();
    const centerViewport = sceneCoordsToViewportCoords({
      sceneX: image.x + image.width / 2,
      sceneY: image.y + image.height / 2,
    }, appState);
    const centerScene = {
      x: image.x + image.width / 2,
      y: image.y + image.height / 2,
    };
    imageTransformDrag.current = {
      imageId: image.id,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startElement: image,
      startElements: getImageAnnotationBundle(api.getSceneElements(), image),
      centerScene,
      centerViewport,
      startPointerAngle: Math.atan2(event.clientY - centerViewport.y, event.clientX - centerViewport.x),
    };
    setImageTransformPreview({
      angle: image.angle,
      centerX: centerViewport.x - rootBounds.left,
      centerY: centerViewport.y - rootBounds.top,
      height: image.height * appState.zoom.value,
      width: image.width * appState.zoom.value,
    });
  }, [api, imageId, rootRef]);

  const updateImagePreview = useCallback((drag: ImageTransformDrag, clientX: number, clientY: number, snapRotation: boolean) => {
    if (!api || !rootRef.current) return;
    const zoom = api.getAppState().zoom.value;
    const rootBounds = rootRef.current.getBoundingClientRect();
    const updates = rotationAtPointer(drag, clientX, clientY, snapRotation, threshold);

    setImageTransformPreview({
      angle: updates?.angle ?? drag.startElement.angle,
      centerX: drag.centerViewport.x - rootBounds.left,
      centerY: drag.centerViewport.y - rootBounds.top,
      height: drag.startElement.height * zoom,
      width: drag.startElement.width * zoom,
    });
  }, [api, rootRef, threshold]);

  const commitImageTransform = useCallback((drag: ImageTransformDrag, clientX: number, clientY: number, snapRotation: boolean) => {
    if (!api) return;
    const elements = api.getSceneElements();
    const image = elements.find((element) => element.id === drag.imageId);
    const updates = rotationAtPointer(drag, clientX, clientY, snapRotation, threshold);
    if (!image || image.type !== "image" || !updates) return;

    const startElements = new Map(drag.startElements.map((element) => [element.id, element]));
    api.updateScene({
      elements: elements.map((element) => {
        const startElement = startElements.get(element.id);
        if (!startElement) return element;
        const startCenter = {
          x: startElement.x + startElement.width / 2,
          y: startElement.y + startElement.height / 2,
        };
        const rotatedCenter = rotateAroundCenter(startCenter, drag.centerScene, updates.deltaAngle);
        return newElementWith(startElement, {
          angle: startElement.angle + updates.deltaAngle,
          x: startElement.x + rotatedCenter.x - startCenter.x,
          y: startElement.y + rotatedCenter.y - startCenter.y,
        });
      }),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }, [api, threshold]);

  useEffect(() => {
    const continueImageTransform = (event: PointerEvent) => {
      const drag = imageTransformDrag.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      updateImagePreview(drag, event.clientX, event.clientY, event.shiftKey);
    };

    const finishImageTransform = (event: PointerEvent) => {
      const drag = imageTransformDrag.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      commitImageTransform(drag, event.clientX, event.clientY, event.shiftKey);
      imageTransformDrag.current = null;
      setImageTransformPreview(null);
    };

    const cancelImageTransform = (event: PointerEvent) => {
      const drag = imageTransformDrag.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      imageTransformDrag.current = null;
      setImageTransformPreview(null);
    };

    window.addEventListener("pointermove", continueImageTransform, true);
    window.addEventListener("pointerup", finishImageTransform, true);
    window.addEventListener("pointercancel", cancelImageTransform, true);
    return () => {
      window.removeEventListener("pointermove", continueImageTransform, true);
      window.removeEventListener("pointerup", finishImageTransform, true);
      window.removeEventListener("pointercancel", cancelImageTransform, true);
    };
  }, [commitImageTransform, updateImagePreview]);

  useEffect(() => {
    if (imageId) return;
    imageTransformDrag.current = null;
    setImageTransformPreview(null);
  }, [imageId]);

  const rotationPreview = imageTransformPreview && (
    <div
      className="image-transform-preview"
      aria-hidden="true"
      style={{
        height: imageTransformPreview.height,
        left: imageTransformPreview.centerX,
        top: imageTransformPreview.centerY,
        transform: `translate(-50%, -50%) rotate(${imageTransformPreview.angle}rad)`,
        width: imageTransformPreview.width,
      }}
    />
  );
  return { startImageRotation, isImageRotating, rotationPreview };
}
