import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { CaptureUpdateAction, newElementWith, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement, ExcalidrawLinearElement, ExcalidrawFreeDrawElement } from "@excalidraw/excalidraw/element/types";
import { attachNewAnnotationsToCanvasTargets, elementCenter } from "./image-annotation-groups";
import type { InteractiveHtmlScrollOffset } from "./interactive-html-embed";
import { startMarkerPreview } from "./marker-preview";
import { canStraightenMarker, markerContactWidth, markerGeometry, markerWidth, type MarkerUnionCache } from "./marker-stroke";
import { createPenSampler, createStrokeSampler, samplePenPoint, sampleStrokePoint, type PenSampler, type StrokePoint, type StrokeSampler } from "./stroke-sampling";
import { panelTransitions } from "../panel-motion";
import { penDiameter, penGeometry } from "./pen-stroke";
import { markerElement, penElement } from "./ink-elements";
import { rollerInkLimit, rollerShields, type Shield } from "./roller-ink";
import { inkExitFraction, materialContainsPoint, type InkBounds } from "./material-annotation-targets";
import type { CanvasTool } from "./canvas-port";

export type ExternalInkCommit = {
  id: string;
  kind: "pen" | "marker";
  color: string;
  width: number;
  points: readonly StrokePoint[];
};

// During a panel transition the browser may dispatch input before Excalidraw
// receives its resize. Read the actual origin once per pointer event in that
// case, never per coalesced sample or on the independent Room surface.
function inkViewport(api: ExcalidrawImperativeAPI, target: HTMLDivElement, moving: boolean) {
  const state = api.getAppState();
  if (!moving) return state;
  const { left, top } = target.getBoundingClientRect();
  return { zoom: state.zoom, scrollX: state.scrollX, scrollY: state.scrollY, offsetLeft: left, offsetTop: top };
}

type InkGesture = {
  contactWidth: number;
  shields: ReturnType<typeof rollerShields>;
  movingPanel: boolean;
  bounds?: InkBounds;
  kind: "pen" | "marker";
  color: string;
  mask?: ReturnType<typeof startMarkerPreview> | null;
  masked?: boolean;
  geometryCache: MarkerUnionCache;
  element: ExcalidrawLinearElement | ExcalidrawFreeDrawElement;
  pointerId: number;
  pointerType: string;
  sampler: StrokeSampler | PenSampler;
  renderedTip: StrokePoint;
  renderedStraight: boolean;
  target: HTMLDivElement;
  capture: HTMLCanvasElement;
  width: number;
  straight: boolean;
};

// A release may supply a last point before the scheduled preview frame.
// Reuse the exact shape when neither the tip nor the straightening changed.
function updateStroke(current: InkGesture) {
  const { points: sampled, tip } = current.sampler;
  if (current.renderedTip === tip && current.renderedStraight === current.straight) return false;
  if (current.element.type === "freedraw") {
    current.element = newElementWith(current.element, penGeometry(sampled, tip));
  } else {
    // A straight preview must not evict the freehand surface on Shift.
    const points = current.straight ? [sampled[0], tip] : sampled;
    const geometry = (!current.straight && current.mask?.ready ? current.mask.finish(tip) : undefined)
      ?? markerGeometry(points, current.width, current.straight ? undefined : current.geometryCache, tip);
    current.element = newElementWith(current.element, {
      ...geometry, points: geometry.points as ExcalidrawLinearElement["points"],
    });
  }
  current.renderedTip = tip;
  current.renderedStraight = current.straight;
  return true;
}

function withStroke(scene: readonly ExcalidrawElement[], stroke: InkGesture["element"]) {
  const index = scene.at(-1)?.id === stroke.id ? scene.length - 1 : scene.findIndex(element => element.id === stroke.id);
  if (scene[index] === stroke) return scene;
  const elements = scene.slice();
  if (index < 0) elements.push(stroke);
  else elements[index] = stroke;
  return elements;
}

export function useInkInput(
  api: ExcalidrawImperativeAPI | null,
  tool: "pen" | "marker" | null,
  color: string,
  strokeWidth: number,
  previewId: RefObject<string | null>,
  onLivePreviewChange?: (elementId: string | null, draft?: ExcalidrawElement) => void,
  interactiveHtmlScrollOffsets?: RefObject<ReadonlyMap<string, InteractiveHtmlScrollOffset>>,
  external?: {
    commit(stroke: ExternalInkCommit, center: { x: number; y: number }): void;
    preview(element: InkGesture["element"] | null): void;
  },
  resolveStartColor?: (event: ReactPointerEvent<HTMLDivElement>, color: string) => string,
  bounds?: InkBounds,
  roomShields?: () => Shield[],
) {
  const enabled = tool !== null;
  const onExternalCommit = external?.commit;
  const onTransientElement = external?.preview;
  const gesture = useRef<InkGesture | null>(null);
  const commitRevision = useRef(0);
  const animation = useRef<number | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (animation.current !== null) cancelAnimationFrame(animation.current);
    if (hold.current !== null) clearTimeout(hold.current);
    animation.current = null;
    hold.current = null;
  }, []);

  const render = useCallback(() => {
    animation.current = null;
    const current = gesture.current;
    if (!api || !current) return;
    // Short marks stay native. Once a worker has caught up, withdraw
    // the native draft once and paint only the moving nib locally.
    if (current.kind === "marker" && current.sampler.points.length >= 192) {
      if (current.mask === undefined && !current.straight) {
        const schedulePreview = () => {
          if (animation.current === null) animation.current = requestAnimationFrame(render);
        };
        current.mask = startMarkerPreview(api, current.target, current.color, current.width, current.sampler.points, geometry => {
          if (gesture.current !== current) return;
          // A fast sweep may have paused while the worker was starting.
          if (!current.masked) return schedulePreview();
          if (current.straight || onTransientElement) return;
          const element = current.element as ExcalidrawLinearElement;
          onLivePreviewChange?.(element.id, newElementWith(element, {
            ...geometry, points: geometry.points as ExcalidrawLinearElement["points"],
          }));
        }, () => {
          if (gesture.current !== current) return;
          current.mask = null;
          // Restore a withdrawn draft even when the pointer is stationary.
          if (current.masked) schedulePreview();
        }) ?? null;
      }
      current.mask?.update(current.sampler.tip, current.straight);
      if (current.mask?.ready) {
        if (!current.masked) {
          current.masked = true;
          if (onTransientElement) onTransientElement(null);
          else api.updateScene({
            elements: api.getSceneElements().filter(e => e.id !== current.element.id),
            captureUpdate: CaptureUpdateAction.EVENTUALLY,
          });
        }
        if (current.straight && !onTransientElement) {
          updateStroke(current);
          onLivePreviewChange?.(current.element.id, current.element);
        }
        return;
      }
      if (current.masked) {
        current.masked = false;
        onLivePreviewChange?.(current.element.id);
      }
    }
    updateStroke(current);
    // Room draws directly on its input canvas until release.
    if (onTransientElement) {
      onTransientElement(current.element);
      return;
    }
    const scene = api.getSceneElements();
    const elements = withStroke(scene, current.element);
    if (elements === scene) return;
    api.updateScene({
      elements,
      inkPreviewId: current.element.id,
      captureUpdate: CaptureUpdateAction.EVENTUALLY,
    });
  }, [api, onTransientElement, onLivePreviewChange]);

  const finish = useCallback((cancel = false) => {
    const current = gesture.current;
    if (!api || !current) return;
    clearTimers();
    if (!cancel) {
      const changed = updateStroke(current);
      if (changed || current.masked) onTransientElement?.(current.element);
    }
    current.mask?.stop();
    gesture.current = null;
    previewId.current = null;
    if (current.capture.hasPointerCapture(current.pointerId)) current.capture.releasePointerCapture(current.pointerId);
    if (!cancel && onExternalCommit) {
      const points = current.straight
        ? [current.sampler.points[0], current.sampler.tip]
        : [...current.sampler.points, current.sampler.tip];
      api.updateScene({
        elements: [...api.getSceneElements(), current.element],
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      });
      onLivePreviewChange?.(null);
      onExternalCommit({
        id: current.element.id, kind: current.kind,
        color: current.color, width: current.width, points,
      }, elementCenter(current.element));
      return;
    }
    if (cancel) {
      if (onTransientElement) onTransientElement(null);
      else api.updateScene({
        elements: api.getSceneElements().filter(element => element.id !== current.element.id),
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      });
    } else {
      const { elements } = attachNewAnnotationsToCanvasTargets(
        withStroke(api.getSceneElements(), current.element),
        new Set([current.element.id]),
        interactiveHtmlScrollOffsets?.current,
      );
      api.updateScene({ elements, inkPreviewId: current.element.id, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      commitRevision.current += 1;
    }
    onLivePreviewChange?.(null);
  }, [api, clearTimers, interactiveHtmlScrollOffsets, onExternalCommit, onLivePreviewChange, previewId, onTransientElement]);

  useEffect(() => {
    if (!api || !enabled) return;
    const sampleEvent = (current: InkGesture, event: PointerEvent, viewport: ReturnType<typeof inkViewport>) => {
      const point = viewportCoordsToSceneCoords(event, viewport);
      const from = current.sampler.tip;
      const fraction = Math.min(
        current.bounds ? inkExitFraction(current.bounds, from, point) : 1,
        rollerInkLimit(current.shields, from, point, current.contactWidth),
      );
      const next: StrokePoint = fraction === 1 ? [point.x, point.y] : [
        from[0] + (point.x - from[0]) * fraction, from[1] + (point.y - from[1]) * fraction,
      ];
      const changed = "filtered" in current.sampler
        ? samplePenPoint(current.sampler, next, event.timeStamp)
        : sampleStrokePoint(current.sampler, next);
      if (current.straight && !clearChord(current)) current.straight = false;
      return {changed, exited: fraction < 1};
    };
    const clearChord = (current: InkGesture) => {
      const [x,y]=current.sampler.tip;
      return rollerInkLimit(current.shields, current.sampler.points[0], {x,y}, current.contactWidth) === 1;
    };
    const move = (event: PointerEvent) => {
      const current = gesture.current;
      if (!current || event.pointerId !== current.pointerId) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const viewport = inkViewport(api, current.target, current.movingPanel);
      const samples = event.getCoalescedEvents?.() ?? [];
      let changed = false;
      for (const sample of samples.length ? samples : [event]) {
        const result = sampleEvent(current, sample, viewport);
        if (result.exited) { finish(); return; }
        changed = result.changed || changed;
      }
      // With another button held, releasing the tip or left button emits
      // pointermove. The eventual pointerup belongs to the other button.
      if (event.button === 0 && !(event.buttons & 1)) { finish(); return; }
      if (!changed) return;
      current.straight = current.kind === "marker" && event.shiftKey && clearChord(current);
      if (hold.current !== null) clearTimeout(hold.current);
      if (current.kind === "marker") hold.current = setTimeout(() => {
        if (gesture.current === current && clearChord(current) && canStraightenMarker([...current.sampler.points, current.sampler.tip], current.width)) {
          current.straight = true;
          render();
        }
      }, 420);
      if (animation.current === null) animation.current = requestAnimationFrame(render);
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== gesture.current?.pointerId) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === "pointerup" && gesture.current) {
        sampleEvent(gesture.current, event, inkViewport(api, gesture.current.target, gesture.current.movingPanel));
      }
      finish(event.type === "pointercancel");
    };
    const key = (event: KeyboardEvent) => {
      if (!gesture.current) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        finish();
        return;
      }
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      finish(true);
    };
    const blur = () => finish();
    const boardDisconnected = () => {
      if (gesture.current?.pointerType === "mouse") finish(true);
    };
    if (onExternalCommit) window.addEventListener("tafelraum-board-disconnect", boardDisconnected);
    window.addEventListener("pointermove", move, { capture: true, passive: false });
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", blur);
    return () => {
      finish(Boolean(onExternalCommit));
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", blur);
      window.removeEventListener("tafelraum-board-disconnect", boardDisconnected);
    };
  }, [api, enabled, tool, finish, onExternalCommit, render]);

  const startInkStroke = useCallback((event: ReactPointerEvent<HTMLDivElement>, temporaryPan: boolean) => {
    if (!api || !enabled || temporaryPan || !(event.target instanceof HTMLCanvasElement)
      || !event.target.classList.contains("interactive")) return false;
    const canStart = event.isPrimary && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (gesture.current) {
      event.preventDefault();
      event.stopPropagation();
      if (!canStart || event.pointerType !== "pen" || gesture.current.pointerType !== "touch") return true;
      // A palm may reach the screen before the nib. Withdraw only that live touch preview.
      finish(true);
    }
    if (!canStart) return false;
    event.preventDefault();
    event.stopPropagation();
    const movingPanel = !onExternalCommit && panelTransitions(event.currentTarget).length > 0;
    const point = viewportCoordsToSceneCoords(event, inkViewport(api, event.currentTarget, movingPanel));
    if (bounds && !materialContainsPoint(bounds, point)) return true;
    const startColor = tool === "pen" ? resolveStartColor?.(event, color) ?? color : color;
    const width = tool === "pen" ? penDiameter(strokeWidth) : markerWidth(strokeWidth);
    const zoom = api.getAppState().zoom.value;
    const shields = roomShields?.() ?? rollerShields(api.getSceneElements(), undefined, true, interactiveHtmlScrollOffsets?.current);
    const contactWidth = tool === "marker" ? markerContactWidth(width) : width;
    if (rollerInkLimit(shields, [point.x,point.y], point, contactWidth) === 0) return true;
    const sampler = tool === "pen"
      ? createPenSampler([point.x, point.y], zoom, width, event.timeStamp)
      : createStrokeSampler([point.x, point.y], zoom, width);
    const element = tool === "pen"
      ? penElement(startColor, width, penGeometry(sampler.points))
      : markerElement(startColor, markerGeometry(sampler.points, width));
    gesture.current = {
      movingPanel, bounds, shields, contactWidth, kind: tool!, color: startColor, width, element, geometryCache: new Map(),
      pointerId: event.pointerId, pointerType: event.pointerType, target: event.currentTarget, capture: event.target,
      sampler, renderedTip: sampler.tip, straight: false, renderedStraight: false,
    };
    previewId.current = element.id;
    onLivePreviewChange?.(element.id);
    // A scripted stroke has no OS pointer to capture. Its moves are dispatched directly.
    if (event.isTrusted) event.target.setPointerCapture(event.pointerId);
    event.currentTarget.querySelector<HTMLElement>(".excalidraw")?.focus();
    if (!onExternalCommit) api.updateScene({ appState: { selectedElementIds: {}, selectedGroupIds: {}, editingGroupId: null }, captureUpdate: CaptureUpdateAction.EVENTUALLY });
    render();
    return true;
  }, [api, color, enabled, finish, tool, onExternalCommit, onLivePreviewChange, previewId, render, strokeWidth, resolveStartColor, bounds, roomShields, interactiveHtmlScrollOffsets]);

  const finishInkBeforeToolChange = useCallback((nextTool: CanvasTool) => {
    if (gesture.current && gesture.current.kind !== nextTool) finish();
  }, [finish]);

  const getInkInputState = useCallback(() => ({
    active: gesture.current !== null,
    commitRevision: commitRevision.current,
  }), []);

  return { startInkStroke, finishInkBeforeToolChange, getInkInputState };
}
