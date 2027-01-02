import { commitCanvasGesture } from "./commit-canvas-gesture";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { prepareBoundCover, prepareCoverReset, prepareFreeCover, prepareReveal, type CoverChange } from "./canvas-cover-changes";
import { JadeSweep, jadeAnchor } from "./Jade";
import "./cover-sweep.css";
import { isYouTubeMaterialElement } from "./youtube-embed";
import { prepareCanvasAnnotationGroups } from "./image-annotation-groups";
import {
  forgetImageCover,
  getImageCover,
  selectionAfterCoverChange,
  recallImageCover,
  type ImageCoverEdge,
} from "./image-cover";
import {
  type ImageCoverFrame,
  getImageCoverFrame,
  isCoverTarget,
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
      const changes: CoverChange[] = [];
      const feedbacks: ImageCoverFeedback[] = [],
        reveals: ImageCoverFeedback[] = [];
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      for (const imageId of new Set(batch ? request : [request])) {
        if (coverTimers.current.get(imageId)?.mode === "added") continue;
        const image = elements.find((element) => element.id === imageId);
        if (!image) continue;
        if (reset && image.customData?.role === "image-cover") {
          const change = prepareCoverReset(elements, image);
          if (change) changes.push(change);
          continue;
        }
        if (image.customData?.freeFrame) {
          if (batch && !discard && (image.customData.role === "free-tab") === reveal) continue;
          changes.push(prepareFreeCover(image, { discard, reset, snapStart }));
          continue;
        }
        if (!isCoverTarget(image)) continue;
        if (isYouTubeMaterialElement(image)) setActiveYouTubePlayerId(null);
        const existingCover = getImageCover(elements, image.id);
        if (reset && existingCover?.customData?.roller === 1) {
          const change = prepareCoverReset(elements, existingCover);
          if (change) changes.push(change);
          continue;
        }
        if (discard && !existingCover) {
          if (recallImageCover(image))
            changes.push((scene) =>
              scene.map((e) => (e.id === imageId ? newElementWith(e, { customData: forgetImageCover(e.customData) }) : e)),
            );
          continue;
        }
        if (batch && !discard && Boolean(existingCover) !== reveal) continue;

        const change = existingCover
          ? prepareReveal(image, existingCover, discard, snapStart)
          : prepareBoundCover(image, reset);
        changes.push(change.apply);
        if (reduceMotion || change.preview.customData?.roller === 1) continue;
        const frame = getImageCoverFrame(image, change.preview, api.getAppState(), rootRef.current, true);
        if (frame) {
          (existingCover ? reveals : feedbacks).push({
            cover: frame,
            anchor: jadeAnchor(change.preview, elements, image),
            direction: change.direction,
            key: ++imageCoverFeedbackKey.current,
            mode: existingCover ? "revealed" : "added",
          });
        }
      }
      if (!changes.length) return;
      const commit = () => {
        const initial = api.getSceneElements();
        const next = changes.reduce<readonly ExcalidrawElement[]>((scene, add) => add(scene), initial);
        if (snapStart) {
          commitCanvasGesture(api, [snapStart], prepareCanvasAnnotationGroups(next).elements, {
            selectedElementIds: {},
            selectedGroupIds: {},
          });
          return;
        }
        if (next !== initial)
          api.updateScene({
            appState: {
              selectedElementIds: selectionAfterCoverChange(next, api.getAppState().selectedElementIds, request, discard),
              selectedGroupIds: {},
            },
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
