import { commitCanvasGesture } from "./commit-canvas-gesture";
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
import { JadeSweep, jadeAnchor } from "./Jade";
import "./cover-sweep.css";
import { isInteractiveHtmlMaterialElement } from "./interactive-html-embed";
import { isYouTubeMaterialElement } from "./youtube-embed";
import { imageAnnotationGroupId, prepareCanvasAnnotationGroups } from "./image-annotation-groups";
import {
  forgetImageCover,
  getImageCover,
  imageCoverRectToScene,
  imageCoverRole,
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
  getImageCoverFrame,
  isCoverTarget,
  shapedCoverElement,
} from "./canvas-cover-scene";

type CoverOptions = {
  discard?: boolean;
  reveal?: boolean;
  reset?: boolean;
  snapStart?: ExcalidrawElement;
};
export type ToggleCanvasCover = (request: string | string[], options?: CoverOptions) => void;

type ImageCoverFeedback = {
  cover: ImageCoverFrame;
  direction: ImageCoverEdge;
  key: number;
  anchor: ReturnType<typeof jadeAnchor>;
  mode: "added" | "revealed";
};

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

  const playCoverFeedback = useCallback((items: ImageCoverFeedback[], onFinish?: () => void) => {
    const ids = new Set(items.map((item) => item.cover.imageId));
    setCoverFeedbacks((current) => [...current.filter((item) => !ids.has(item.cover.imageId)), ...items]);
    const timer = window.setTimeout(() => {
      for (const id of ids) if (coverTimers.current.get(id)?.timer === timer) coverTimers.current.delete(id);
      onFinish?.();
      setCoverFeedbacks((current) => current.filter((item) => !items.includes(item)));
    }, 240);
    for (const item of items) coverTimers.current.set(item.cover.imageId, { timer, mode: item.mode });
  }, []);

  const toggleCanvasCover = useCallback<ToggleCanvasCover>(
    (request, { discard = false, reveal = false, snapStart, reset = false } = {}) => {
      if (!api) return;
      const elements = api.getSceneElements();
      const batch = Array.isArray(request);
      const additions: ((scene: readonly ExcalidrawElement[]) => readonly ExcalidrawElement[])[] = [];
      const feedbacks: ImageCoverFeedback[] = [],
        reveals: ImageCoverFeedback[] = [];
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      for (const imageId of new Set(batch ? request : [request])) {
        if (coverTimers.current.get(imageId)?.mode === "added") continue;
        const image = elements.find((element) => element.id === imageId);
        if (!image) continue;
        if (reset && image.customData?.role === "image-cover") {
          const data = image.customData,
            rect = data.freeFrame ? initialImageCoverRect : data.closedRect;
          const base = data.freeFrame ?? elements.find((e) => e.id === data.imageId);
          if (base && rect)
            additions.push((scene) =>
              scene.map((e) => {
                if (e.id !== imageId) return e;
                if (!data.freeFrame && isShapedCoverTarget(base)) return shapedCoverElement(base, rect, e);
                return newElementWith(e, { ...imageCoverRectToScene(base, rect), customData: { ...data, coverRect: rect } });
              }),
            );
          continue;
        }
        if (image.customData?.freeFrame) {
          const open = image.customData.role === "free-tab";
          if (batch && !discard && open === reveal) continue;
          additions.push((scene) =>
            scene.map((e) => {
              if (e.id !== imageId || !e.customData?.freeFrame) return e;
              if (discard) return newElementWith(e, { isDeleted: true });
              const d = reset
                ? { ...e.customData, coverRect: initialImageCoverRect }
                : (snapStart?.customData ?? e.customData);
              const geometry = open
                ? imageCoverRectToScene(d.freeFrame, d.coverRect)
                : { x: e.x + e.width - 2, y: e.y + e.height / 2 - 2, width: 4, height: 4, angle: 0 };
              const color = open ? "#255e54" : "transparent";
              return newElementWith(e, {
                ...geometry,
                backgroundColor: color,
                strokeColor: color,
                customData: { ...d, role: open ? "image-cover" : "free-tab" },
              });
            }),
          );
          continue;
        }
        if (!isCoverTarget(image)) continue;
        const groupId = coverBundleGroupId(image);
        const plainTargetMemberIds = isPlainCanvasCoverTarget(image)
          ? new Set(canvasCoverTargetMembers(elements, image.id).map((element) => element.id))
          : null;
        if (isYouTubeMaterialElement(image)) setActiveYouTubePlayerId(null);
        const existingCover = getImageCover(elements, image.id);
        if (discard && !existingCover) {
          if (recallImageCover(image))
            additions.push((scene) =>
              scene.map((e) => (e.id === imageId ? newElementWith(e, { customData: forgetImageCover(e.customData) }) : e)),
            );
          continue;
        }
        if (batch && !discard && Boolean(existingCover) !== reveal) continue;

        if (existingCover) {
          const coverFrame = getImageCoverFrame(image, existingCover, api.getAppState(), rootRef.current, true);
          const coverRect = coverRectForTarget(image, snapStart ?? existingCover);
          const coverEdge = getImageCoverEdge(existingCover, coverRect);
          if (coverFrame && !reduceMotion) {
            reveals.push({
              cover: coverFrame,
              anchor: jadeAnchor(existingCover, elements),
              direction: coverEdge,
              key: ++imageCoverFeedbackKey.current,
              mode: "revealed",
            });
          }
          additions.push((scene) =>
            scene.map((element) => {
              if (element.id === existingCover.id) return newElementWith(element, { isDeleted: true });
              if (plainTargetMemberIds?.has(element.id)) {
                const customData =
                  element.id === image.id
                    ? discard
                      ? forgetImageCover(element.customData)
                      : rememberImageCover(element.customData, coverRect, coverEdge, existingCover.customData?.closedRect)
                    : element.customData;
                return newElementWith(element, {
                  customData,
                  groupIds: element.groupIds.filter((candidate) => candidate !== groupId),
                });
              }
              if (element.id === image.id) {
                return newElementWith(element, {
                  customData: discard
                    ? forgetImageCover(element.customData)
                    : rememberImageCover(element.customData, coverRect, coverEdge, existingCover.customData?.closedRect),
                  groupIds:
                    isYouTubeMaterialElement(element) || isInteractiveHtmlMaterialElement(element)
                      ? element.groupIds.filter((groupId) => groupId !== imageAnnotationGroupId(element.id))
                      : element.groupIds,
                });
              }
              return element;
            }),
          );
          continue;
        }

        const rememberedCover = recallImageCover(image);
        const coverRect =
          (reset ? rememberedCover?.closedRect : undefined) ?? rememberedCover?.rect ?? initialImageCoverRect;
        const coverEdge = rememberedCover?.edge ?? initialImageCoverEdge;
        const sceneCover = imageCoverRectToScene(image, coverRect);
        const coverShape = isPlainCanvasCoverTarget(image)
          ? canvasCoverShapeForTarget(image)
          : { roundness: null, type: "rectangle" as const };
        const [convertedCover] = convertToExcalidrawElements([
          {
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
          },
        ]);
        const cover = isShapedCoverTarget(image)
          ? shapedCoverElement(image, coverRect)
          : newElementWith(convertedCover, { roundness: coverShape.roundness ?? null });
        const groupedCover = newElementWith(cover, {
          groupIds: [groupId],
          customData: {
            ...cover.customData,
            coverEdge,
            coverRect,
            closedRect: rememberedCover?.closedRect ?? coverRect,
          },
        });
        const addCover = (elements: readonly ExcalidrawElement[]) => {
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
                customData:
                  element.id === currentTarget.id && rememberedCover
                    ? forgetImageCover(element.customData)
                    : element.customData,
                groupIds: [...new Set([...element.groupIds, groupId])],
              });
            });
            return [...preparedElements, restoredCover];
          }
          return elements;
        };
        additions.push(addCover);
        const coverFrame = getImageCoverFrame(image, groupedCover, api.getAppState(), rootRef.current, true);
        if (coverFrame && !reduceMotion)
          feedbacks.push({
            cover: coverFrame,
            anchor: jadeAnchor(groupedCover, elements, image),
            direction: coverEdge,
            key: ++imageCoverFeedbackKey.current,
            mode: "added",
          });
      }
      if (!additions.length) return;
      const commit = () => {
        const initial = api.getSceneElements();
        const next = additions.reduce<readonly ExcalidrawElement[]>((scene, add) => add(scene), initial);
        const selected = api.getAppState().selectedElementIds;
        const keep = batch && !discard && request.some((id) => selected[id]);
        const ids: Record<string, true> = {};
        if (keep)
          for (const e of next) {
            if (!e.isDeleted && (selected[e.id] || (e.customData?.role === "image-cover" && selected[e.customData.imageId])))
              ids[e.id] = true;
          }
        if (snapStart) {
          commitCanvasGesture(api, [snapStart], prepareCanvasAnnotationGroups(next).elements, {
            selectedElementIds: {},
            selectedGroupIds: {},
          });
          return;
        }
        if (next !== initial)
          api.updateScene({
            appState: { selectedElementIds: ids, selectedGroupIds: {} },
            elements: prepareCanvasAnnotationGroups(next).elements,
            captureUpdate: CaptureUpdateAction.IMMEDIATELY,
          });
      };
      if (reveals.length) playCoverFeedback(reveals);
      if (!feedbacks.length) commit();
      else playCoverFeedback(feedbacks, commit);
    },
    [api, playCoverFeedback, rootRef, setActiveYouTubePlayerId],
  );

  const coverAnimations = coverFeedbacks.map((imageCoverFeedback) => (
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
      <JadeSweep
        anchor={imageCoverFeedback.anchor}
        scale={imageCoverFeedback.cover.width / imageCoverFeedback.cover.geometry.width}
        direction={imageCoverFeedback.direction}
        geometry={imageCoverFeedback.cover.geometry}
        mode={imageCoverFeedback.mode === "added" ? "cover" : "reveal"}
      />
    </div>
  ));
  return { toggleCanvasCover, coverAnimations };
}
