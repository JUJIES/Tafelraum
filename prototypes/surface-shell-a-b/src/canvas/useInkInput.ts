import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement, ExcalidrawLinearElement, ExcalidrawFreeDrawElement } from "@excalidraw/excalidraw/element/types";
import { attachNewAnnotationsToCanvasTargets, elementCenter } from "./image-annotation-groups";
import type { InteractiveHtmlScrollOffset } from "./interactive-html-embed";
import { canStraightenMarker, markerGeometry, markerOpacity, markerRole, type MarkerUnionCache } from "./marker-stroke";
import { createStrokeSampler, sampleStrokePoint, type StrokePoint, type StrokeSampler } from "./stroke-sampling";
import { penDiameter, penEngineWidth, penGeometry, penRole } from "./pen-stroke";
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
function followsMovingPanel(target: HTMLDivElement) {
  return [target.closest(".workspace"), target.closest(".app-shell")].some(node =>
    node?.getAnimations().some(animation => animation instanceof CSSTransition
      && (animation.transitionProperty.startsWith("--dock-")
        || animation.transitionProperty === "--archive-progress"
        || animation.transitionProperty === "--lesson-chat-progress")));
}

function inkViewport(api: ExcalidrawImperativeAPI, target: HTMLDivElement, moving: boolean) {
  const state = api.getAppState();
  if (!moving) return state;
  const { left, top } = target.getBoundingClientRect();
  return { zoom: state.zoom, scrollX: state.scrollX, scrollY: state.scrollY, offsetLeft: left, offsetTop: top };
}

type InkGesture = {
  movingPanel: boolean;
  bounds?: InkBounds;
  kind: "pen" | "marker";
  color: string;
  geometryCache: MarkerUnionCache;
  element: ExcalidrawLinearElement | ExcalidrawFreeDrawElement;
  pointerId: number;
  pointerType: string;
  sampler: StrokeSampler;
  renderedTip?: StrokePoint;
  target: HTMLDivElement;
  width: number;
  straight: boolean;
};

export function useInkInput(
  api: ExcalidrawImperativeAPI | null,
  tool: "pen" | "marker" | null,
  color: string,
  strokeWidth: number,
  previewId: RefObject<string | null>,
  onLivePreviewChange?: (elementId: string | null) => void,
  interactiveHtmlScrollOffsets?: RefObject<ReadonlyMap<string, InteractiveHtmlScrollOffset>>,
  external?: {
    commit(stroke: ExternalInkCommit, center: { x: number; y: number }): void;
    preview(element: InkGesture["element"] | null): void;
  },
  resolveStartColor?: (event: ReactPointerEvent<HTMLDivElement>, color: string) => string,
  bounds?: InkBounds,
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
    const { points: sampled, tip } = current.sampler;
    const points = current.straight ? [sampled[0], tip] : sampled;
    // Room draws directly on its input canvas. The editor only needs the
    // finished element while waiting for the teacher's authoritative frame.
    const scene = onTransientElement ? null : api.getSceneElements();
    const index = scene?.findIndex(element => element.id === current.element.id) ?? -1;
    if (current.kind === "pen" && current.renderedTip === tip && (!scene || scene[index] === current.element)) return;
    // Straight preview is a separate transient view. It must not evict the
    // incrementally built freehand surface when Shift is released again.
    if (current.element.type === "freedraw") {
      current.element = newElementWith(current.element, penGeometry(points, tip));
      current.renderedTip = tip;
    } else {
      const geometry = markerGeometry(points, current.width, current.straight ? undefined : current.geometryCache, tip);
      current.element = newElementWith(current.element, {
        ...geometry, points: geometry.points as ExcalidrawLinearElement["points"],
      });
    }
    if (!scene) {
      onTransientElement?.(current.element);
      return;
    }
    const elements: ExcalidrawElement[] = scene.slice();
    if (index < 0) elements.push(current.element);
    else elements[index] = current.element;
    api.updateScene({
      elements,
      inkPreviewId: current.element.id,
      captureUpdate: CaptureUpdateAction.EVENTUALLY,
    });
  }, [api, onTransientElement]);

  const finish = useCallback((cancel = false) => {
    const current = gesture.current;
    if (!api || !current) return;
    clearTimers();
    // The last preview is the final shape: never snap or restyle on pointerup.
    if (!cancel) render();
    gesture.current = null;
    previewId.current = null;
    if (current.target.hasPointerCapture(current.pointerId)) current.target.releasePointerCapture(current.pointerId);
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
    if (cancel && onTransientElement) {
      onTransientElement(null);
      onLivePreviewChange?.(null);
      return;
    }
    const elements = !cancel ? attachNewAnnotationsToCanvasTargets(
      api.getSceneElements(),
      new Set([current.element.id]),
      interactiveHtmlScrollOffsets?.current,
    ).elements : [];
    // Excalidraw's external updateScene excludes already-present uncommitted
    // elements from IMMEDIATELY. Withdraw the transient preview and insert the
    // same native element as one committed addition, synchronously before paint.
    api.updateScene({
      elements: api.getSceneElements().filter((element) => element.id !== current.element.id),
      captureUpdate: CaptureUpdateAction.EVENTUALLY,
    });
    if (!cancel) {
      api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      commitRevision.current += 1;
    }
    onLivePreviewChange?.(null);
  }, [api, clearTimers, interactiveHtmlScrollOffsets, onExternalCommit, onLivePreviewChange, previewId, onTransientElement, render]);

  useEffect(() => {
    if (!api || !enabled) return;
    const sampleEvent = (current: InkGesture, event: PointerEvent, viewport: ReturnType<typeof inkViewport>) => {
      const point = viewportCoordsToSceneCoords(event, viewport);
      const from = current.sampler.tip;
      const fraction = current.bounds ? inkExitFraction(current.bounds, from, point) : 1;
      const changed = sampleStrokePoint(current.sampler, fraction === 1 ? [point.x, point.y] : [
        from[0] + (point.x - from[0]) * fraction, from[1] + (point.y - from[1]) * fraction,
      ]);
      return {changed, exited: fraction < 1};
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
      current.straight = current.kind === "marker" && event.shiftKey;
      if (hold.current !== null) clearTimeout(hold.current);
      if (current.kind === "marker") hold.current = setTimeout(() => {
        if (gesture.current === current && canStraightenMarker([...current.sampler.points, current.sampler.tip], current.width)) {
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
    const movingPanel = !onExternalCommit && followsMovingPanel(event.currentTarget);
    const point = viewportCoordsToSceneCoords(event, inkViewport(api, event.currentTarget, movingPanel));
    if (bounds && !materialContainsPoint(bounds, point)) return true;
    const startColor = tool === "pen" ? resolveStartColor?.(event, color) ?? color : color;
    const width = tool === "pen" ? penDiameter(strokeWidth) : strokeWidth * 4.25;
    const sampler = createStrokeSampler([point.x, point.y], api.getAppState().zoom.value, width, tool === "pen" ? 1 : 2.5);
    const element: InkGesture["element"] = tool === "pen" ? {
      // The skeleton converter doesn't initialize freedraw base fields. Use
      // its public base constructor, then supply the native freedraw contract.
      ...convertToExcalidrawElements([{ type: "rectangle", x: point.x, y: point.y,
        width: 0, height: 0, strokeColor: startColor, strokeWidth: penEngineWidth(width),
        backgroundColor: "transparent", roughness: 0, roundness: null, opacity: 100,
        customData: { role: penRole, penGeometryVersion: 2 },
      }])[0],
      type: "freedraw", ...penGeometry(sampler.points),
    } : convertToExcalidrawElements([{
      type: "line", ...markerGeometry(sampler.points, width),
      backgroundColor: color, fillStyle: "solid", strokeColor: "transparent", strokeWidth: 0,
      roughness: 0, roundness: null, opacity: markerOpacity,
      startArrowhead: null, endArrowhead: null, customData: { role: markerRole, markerGeometryVersion: 4 },
    }])[0] as ExcalidrawLinearElement;
    gesture.current = { movingPanel, bounds, kind: tool!, color: startColor, element, geometryCache: new Map(), pointerId: event.pointerId, pointerType: event.pointerType, sampler, target: event.currentTarget,
      width, straight: false };
    previewId.current = element.id;
    onLivePreviewChange?.(element.id);
    // A scripted stroke has no OS pointer to capture. Its moves are dispatched directly.
    if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.querySelector<HTMLElement>(".excalidraw")?.focus();
    if (!onExternalCommit) api.updateScene({ appState: { selectedElementIds: {}, selectedGroupIds: {}, editingGroupId: null }, captureUpdate: CaptureUpdateAction.EVENTUALLY });
    render();
    return true;
  }, [api, color, enabled, finish, tool, onExternalCommit, onLivePreviewChange, previewId, render, strokeWidth, resolveStartColor, bounds]);

  const finishInkBeforeToolChange = useCallback((nextTool: CanvasTool) => {
    if (gesture.current && gesture.current.kind !== nextTool) finish();
  }, [finish]);

  const getInkInputState = useCallback(() => ({
    active: gesture.current !== null,
    commitRevision: commitRevision.current,
  }), []);

  return { startInkStroke, finishInkBeforeToolChange, getInkInputState };
}
