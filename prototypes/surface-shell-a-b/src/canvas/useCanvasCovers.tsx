import { flushSync } from "react-dom";
import { commitCanvasGesture } from "./commit-canvas-gesture";
import { useCallback, useLayoutEffect } from "react";
import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement as Element } from "@excalidraw/excalidraw/element/types";
import {
  prepareBoundCover,
  prepareCoverReset,
  prepareFreeCover,
  prepareReveal,
  type CoverChange,
} from "./canvas-cover-changes";
import { isYouTubeMaterialElement } from "./youtube-embed";
import { prepareCanvasAnnotationGroups } from "./image-annotation-groups";
import {
  forgetImageCover,
  freeCoverFrame,
  getImageCover,
  imageCoverRectToScene,
  rollerRect,
  selectionAfterCoverChange,
  recallImageCover,
} from "./image-cover";
import { isCoverTarget } from "./canvas-cover-scene";
import { rollerFrame, rollerGroups } from "./roller-groups";
import { rollerAnimations, movingRollers, rollerProgress } from "./roller-motion";
import type { RollerFinish } from "./roller-material";

type CoverOptions = { discard?: boolean; reveal?: boolean; reset?: boolean; finish?: RollerFinish };
export type ToggleCanvasCover = (request: string | string[], options?: CoverOptions) => void;

function maskKey(e: Element) {
  if (e.isDeleted || e.customData?.role !== "image-cover") return;
  return e.customData.freeFrame ? e.id : (e.customData.imageId as string);
}

// Use the same native moving rectangle as a grip drag. Room samples these
// frames normally. One history entry owns the entire selection.
function batchMotion(
  api: ExcalidrawImperativeAPI,
  initial: readonly Element[],
  final: readonly Element[],
  commit: (before: Element[], scene: readonly Element[]) => void,
) {
  const old = new Map(initial.map((e) => [e.id, e]));
  const next = new Map(final.map((e) => [e.id, e]));
  const groups = rollerGroups(initial);
  const before: Element[] = [];
  const motions = new Map<string, (p: number) => Element>();
  for (const id of new Set([...old.keys(), ...next.keys()])) {
    const a = old.get(id),
      b = next.get(id);
    if (a === b) continue;
    before.push(a ?? newElementWith(b!, { isDeleted: true }));
    const start = a && maskKey(a),
      end = b && maskKey(b);
    if (!start && !end) continue;
    const mask = end ? b! : a!;
    const owner = old.get((start || end)!);
    if (!owner) continue;
    const frame = freeCoverFrame(owner) ?? rollerFrame(owner, groups);
    const edge = mask.customData!.coverEdge;
    const axis = edge === "left" || edge === "right" ? "width" : "height";
    const from = start ? a!.customData!.coverRect[axis] : 0,
      to = end ? b!.customData!.coverRect[axis] : 0;
    if (from === to) continue;
    motions.set(id, (p) => {
      const coverRect = rollerRect(edge, Math.max(0.0001, from + (to - from) * p));
      return newElementWith(mask, {
        ...imageCoverRectToScene(frame, coverRect),
        customData: { ...mask.customData, coverRect },
      });
    });
  }
  if (!motions.size) return;
  // Only replace participating IDs. A Room or media update on another
  // object during the motion must survive both the preview and the commit.
  const changed = new Set(before.map((e) => e.id));
  const additions = final.filter((e) => !old.has(e.id));
  function overlay(live: readonly Element[], p?: number) {
    const present = new Set(live.map((e) => e.id));
    return [...live, ...additions.filter((e) => !present.has(e.id))].map((e) => {
      if (!changed.has(e.id)) return e;
      const end = next.get(e.id);
      if (p === undefined) return end ?? e;
      const move = motions.get(e.id);
      if (move) return move(p);
      return recallImageCover(end ?? e)?.roller ? (old.get(e.id) ?? e) : (end ?? e);
    });
  }
  const start = performance.now();
  let raf = 0;
  movingRollers.add(api);
  function stop() {
    cancelAnimationFrame(raf);
    movingRollers.delete(api);
  }
  function tick(now: number) {
    const p = rollerProgress(now - start);
    if (p === 1) {
      finish();
      return;
    }
    api.updateScene({ elements: overlay(api.getSceneElements(), p), captureUpdate: CaptureUpdateAction.EVENTUALLY });
    raf = requestAnimationFrame(tick);
  }
  let done = false;
  function finish() {
    if (done) return;
    done = true;
    stop();
    // A key or pointer can finish the animation in capture phase. Publish
    // the final selection before the same event reaches toolbar handlers.
    flushSync(() => commit(before, overlay(api.getSceneElements())));
  }
  raf = requestAnimationFrame(tick);
  return { finish, stop };
}

export function useCanvasCovers(api: ExcalidrawImperativeAPI | null, setActiveYouTubePlayerId: (id: null) => void) {
  const settle = useCallback(() => { if (api) rollerAnimations.get(api)?.finish(); }, [api]);
  const isCoverDragging = useCallback(() => !!api && movingRollers.has(api), [api]);
  useLayoutEffect(() => {
    window.addEventListener("pointerdown", settle, true);
    window.addEventListener("keydown", settle, true);
    window.addEventListener("blur", settle);
    return () => {
      if (api) {
        rollerAnimations.get(api)?.stop();
        rollerAnimations.delete(api);
      }
      window.removeEventListener("pointerdown", settle, true);
      window.removeEventListener("keydown", settle, true);
      window.removeEventListener("blur", settle);
    };
  }, [api, settle]);
  const toggleCanvasCover = useCallback<ToggleCanvasCover>(
    (request, { discard = false, reveal = false, reset = false, finish } = {}) => {
      if (!api) return;
      settle();
      const elements = api.getSceneElements();
      const batch = Array.isArray(request);
      const changes: CoverChange[] = [];
      for (const id of new Set(batch ? request : [request])) {
        const image = elements.find((e) => e.id === id);
        if (!image) continue;
        const existing = image.customData?.role === "image-cover" ? image : getImageCover(elements, id);
        if (reset && existing) {
          const change = prepareCoverReset(elements, existing);
          if (change) changes.push(change);
          continue;
        }
        if (image.customData?.freeFrame) {
          if (!batch || discard || !!existing === reveal) changes.push(prepareFreeCover(image, { discard }));
          continue;
        }
        if (!isCoverTarget(image)) continue;
        if (discard && !existing) {
          if (recallImageCover(image))
            changes.push((scene) =>
              scene.map((e) => (e.id === id ? newElementWith(e, { customData: forgetImageCover(e.customData) }) : e)),
            );
          continue;
        }
        if (batch && !discard && !!existing !== reveal) continue;
        if (isYouTubeMaterialElement(image)) setActiveYouTubePlayerId(null);
        changes.push(existing ? prepareReveal(image, existing, discard) : prepareBoundCover(image, reset, finish));
      }
      if (!changes.length) return;
      const next = prepareCanvasAnnotationGroups(
        changes.reduce<readonly Element[]>((scene, apply) => apply(scene), elements),
      ).elements;
      const commit = (before: Element[] = [], scene: readonly Element[] = next) => {
        rollerAnimations.delete(api);
        const selected = api.getAppState().selectedElementIds;
        const selectionMoved = batch && !request.some((id) => selected[id]) && Object.values(selected).some(Boolean);
        const appState = selectionMoved
          ? undefined
          : { selectedElementIds: selectionAfterCoverChange(scene, selected, request, discard), selectedGroupIds: {} };
        if (before.length) commitCanvasGesture(api, before, scene, appState);
        else api.updateScene({ appState, elements: next, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      };
      const motion = batch && !discard && !matchMedia("(prefers-reduced-motion: reduce)").matches
        ? batchMotion(api, elements, next, commit) : undefined;
      if (motion) rollerAnimations.set(api, motion);
      else commit();
    },
    [api, settle, setActiveYouTubePlayerId],
  );
  return { toggleCanvasCover, isCoverDragging, finishRollerMotion: settle };
}
