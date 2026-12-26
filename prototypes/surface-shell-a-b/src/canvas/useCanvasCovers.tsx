import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import {
  canvasCoverShapeForTarget,
  canvasCoverStrokeWidth,
  canvasCoverTargetMembers,
  isPlainCanvasCoverTarget,
} from "./canvas-cover-target";
import { pigmentDuration } from "./pigment-renderer";
import { FrostedCover } from "./FrostedCover";
import { CoverSweep } from "./cover-sweep";
import { isInteractiveHtmlMaterialElement } from "./interactive-html-embed";
import { isYouTubeMaterialElement } from "./youtube-embed";
import { imageAnnotationGroupId, prepareCanvasAnnotationGroups } from "./image-annotation-groups";
import {
  forgetImageCover,
  getImageCover,
  imageCoverRectToScene,
  imageCoverRole,
  readCoverFinish, type CoverFinish, glassTintOpacity,
  initialImageCoverEdge,
  initialImageCoverRect,
  recallImageCover,
  rememberImageCover,
  type ImageCoverEdge,
} from "./image-cover";
import { coverRectForTarget, isShapedCoverTarget } from "./canvas-cover-geometry";
import {
  type ImageCoverFrame,
  coverBundleGroupId,
  getImageCoverEdge,
  getImageCoverFrame, pigmentSource,
  isCoverTarget,
  shapedCoverElement,
} from "./canvas-cover-scene";

type ImageCoverFeedback = {
  cover: ImageCoverFrame;
  direction: ImageCoverEdge;
  key: number;
  mode: "added" | "revealed";
};

const imageCoverAddedFeedbackDuration = 220;
const imageCoverRevealFeedbackDuration = 220;

export function useCanvasCovers(
  api: ExcalidrawImperativeAPI | null,
  rootRef: RefObject<HTMLDivElement | null>,
  setActiveYouTubePlayerId: (id: null) => void,
) {
  const imageCoverFeedbackKey = useRef(0);
  const coverTimers = useRef(new Map<string, { timer: number; mode: ImageCoverFeedback["mode"] }>());
  const [coverFeedbacks, setCoverFeedbacks] = useState<ImageCoverFeedback[]>([]);

  useEffect(() => {
    const timers = coverTimers.current;
    setCoverFeedbacks([]);
    return () => {
      for (const { timer } of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, [api]);

  const playCoverFeedback = useCallback((feedback: ImageCoverFeedback, onFinish?: () => void) => {
    const imageId = feedback.cover.imageId;
    const previous = coverTimers.current.get(imageId);
    if (previous) window.clearTimeout(previous.timer);
    setCoverFeedbacks(current => [...current.filter(item => item.cover.imageId !== imageId), feedback]);
    const duration = feedback.cover.finish === "pigment"
      ? (feedback.mode === "added" ? pigmentDuration.cover : pigmentDuration.reveal) : feedback.cover.finish === "glass"
      ? (feedback.mode === "added" ? 340 : 510)
      : feedback.mode === "added" ? imageCoverAddedFeedbackDuration : imageCoverRevealFeedbackDuration;
    const timer = window.setTimeout(() => {
      coverTimers.current.delete(imageId);
      onFinish?.();
      setCoverFeedbacks(current => current.filter(item => item.key !== feedback.key));
    }, duration);
    coverTimers.current.set(imageId, { timer, mode: feedback.mode });
  }, []);

  const toggleCanvasCover = useCallback((imageId: ExcalidrawElement["id"]) => {
    if (!api) return;
    if (coverTimers.current.get(imageId)?.mode === "added") return;
    const elements = api.getSceneElements();
    const image = elements.find((element) => element.id === imageId);
    if (!image || !isCoverTarget(image)) return;
    const groupId = coverBundleGroupId(image);
    const plainTargetMemberIds = isPlainCanvasCoverTarget(image)
      ? new Set(canvasCoverTargetMembers(elements, image.id).map((element) => element.id))
      : null;
    if (isYouTubeMaterialElement(image)) setActiveYouTubePlayerId(null);
    const existingCover = getImageCover(elements, image.id);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (existingCover) {
      const coverFrame = getImageCoverFrame(image, existingCover, api.getAppState(), rootRef.current, true);
      const coverRect = coverRectForTarget(image, existingCover);
      const coverEdge = getImageCoverEdge(existingCover, coverRect);
      if (coverFrame && !reduceMotion) {
        playCoverFeedback({
          cover: coverFrame,
          direction: coverEdge,
          key: ++imageCoverFeedbackKey.current,
          mode: "revealed",
        });
      }
      api.updateScene({
        elements: prepareCanvasAnnotationGroups(elements.map((element) => {
          if (element.id === existingCover.id) return newElementWith(element, { isDeleted: true });
          if (plainTargetMemberIds?.has(element.id)) {
            return newElementWith(element, {
              groupIds: element.groupIds.filter((candidate) => candidate !== groupId),
            });
          }
          if (element.id === image.id) {
            return newElementWith(element, {
              customData: rememberImageCover(element.customData, coverRect, coverEdge, readCoverFinish(existingCover)),
              groupIds: isYouTubeMaterialElement(element) || isInteractiveHtmlMaterialElement(element)
                ? element.groupIds.filter((groupId) => groupId !== imageAnnotationGroupId(element.id))
                : element.groupIds,
            });
          }
          return element;
        })).elements,
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      return;
    }

    const rememberedCover = isPlainCanvasCoverTarget(image) ? null : recallImageCover(image);
    const finish = rememberedCover?.finish ?? "glass";
    const coverRect = rememberedCover?.rect ?? initialImageCoverRect;
    const coverEdge = rememberedCover?.edge ?? initialImageCoverEdge;
    const sceneCover = imageCoverRectToScene(image, coverRect);
    const coverShape = isPlainCanvasCoverTarget(image)
      ? canvasCoverShapeForTarget(image)
      : { roundness: null, type: "rectangle" as const };
    const [convertedCover] = convertToExcalidrawElements([{
      type: coverShape.type,
      ...sceneCover,
      backgroundColor: "#3e4854",
      fillStyle: "solid",
      opacity: 100,
      roughness: 0,
      strokeColor: "#3e4854",
      strokeWidth: canvasCoverStrokeWidth(image, coverRect),
      customData: {
        coverEdge,
        imageId: image.id,
        role: imageCoverRole,
      },
    }]);
    const cover = isShapedCoverTarget(image)
      ? shapedCoverElement(image, coverRect)
      : newElementWith(convertedCover, { roundness: coverShape.roundness ?? null });
    const groupedCover = newElementWith(cover, { opacity: finish === "opaque" ? 100 : glassTintOpacity, groupIds: [groupId], customData: {
      ...cover.customData, coverEdge, coverRect, coverFinish: finish,
    } });
    const addCover = () => {
      const elements = api.getSceneElements();
      const currentTarget = elements.find((element) => element.id === imageId);
      const alreadyCovered = getImageCover(elements, imageId);
      if (currentTarget && isCoverTarget(currentTarget) && !alreadyCovered) {
        const groupId = coverBundleGroupId(currentTarget);
        const plainTargetMemberIds = isPlainCanvasCoverTarget(currentTarget)
          ? new Set(canvasCoverTargetMembers(elements, currentTarget.id).map((element) => element.id))
          : null;
        const restoredCover = isShapedCoverTarget(currentTarget)
          ? shapedCoverElement(currentTarget, coverRect, groupedCover)
          : newElementWith(groupedCover, {
              ...imageCoverRectToScene(currentTarget, coverRect),
              strokeWidth: canvasCoverStrokeWidth(currentTarget, coverRect),
              groupIds: [groupId],
            });
        const preparedElements = elements.map((element) => {
          const joinsCoverGroup = plainTargetMemberIds?.has(element.id) ?? element.id === currentTarget.id;
          if (!joinsCoverGroup) return element;
          return newElementWith(element, {
            customData: element.id === currentTarget.id && rememberedCover
              ? forgetImageCover(element.customData)
              : element.customData,
            groupIds: [...new Set([...element.groupIds, groupId])],
          });
        });
        api.updateScene({
          elements: prepareCanvasAnnotationGroups([...preparedElements, restoredCover]).elements,
          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
        });
      }
    };
    const coverFrame = getImageCoverFrame(image, groupedCover, api.getAppState(), rootRef.current, true);
    if (coverFrame && !reduceMotion) {
      playCoverFeedback({
        cover: coverFrame,
        direction: coverEdge,
        key: ++imageCoverFeedbackKey.current,
        mode: "added",
      }, addCover);
    } else {
      addCover();
    }
  }, [api, playCoverFeedback, rootRef, setActiveYouTubePlayerId]);

  const coverAnimations = coverFeedbacks.map(imageCoverFeedback => (
    <div
      className={`image-cover-feedback-frame is-${imageCoverFeedback.mode} from-${imageCoverFeedback.direction}`}
      aria-hidden="true"
      key={`cover-feedback-${imageCoverFeedback.key}`}
      style={{
        height: imageCoverFeedback.cover.height,
        left: imageCoverFeedback.cover.centerX,
        top: imageCoverFeedback.cover.centerY,
        transform: `translate(-50%, -50%) rotate(${imageCoverFeedback.cover.angle}rad)`,
        width: imageCoverFeedback.cover.width,
      }}
    >
      {imageCoverFeedback.cover.finish !== "opaque" ?
        <FrostedCover pigment={pigmentSource(imageCoverFeedback.cover)} transition={imageCoverFeedback.mode === "added" ? "cover" : "reveal"} width={imageCoverFeedback.cover.width} height={imageCoverFeedback.cover.height}
          geometry={imageCoverFeedback.cover.geometry}/> : <CoverSweep
        direction={imageCoverFeedback.direction}
        geometry={imageCoverFeedback.cover.geometry}
        mode={imageCoverFeedback.mode === "added" ? "cover" : "reveal"}
      />}
    </div>
  ));
  function setCoverFinish(frame: ImageCoverFrame, coverFinish: CoverFinish) {
    if (!api) return;
    const elements = api.getSceneElements();
    const cover = elements.find(item => item.id === frame.coverId);
    if (!cover || readCoverFinish(cover) === coverFinish) return;
    const opaque = coverFinish === "opaque";
    api.updateScene({
      elements: elements.map(item => {
        if (item.id !== cover.id) return item;
        return newElementWith(item, {
          opacity: opaque ? 100 : glassTintOpacity,
          customData: { ...item.customData, coverFinish },
        });
      }),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }
  return { toggleCanvasCover, setCoverFinish, coverAnimations };
}
