import { freeRollerEdge, movingRollers } from "./roller-motion";
import { useRollerSelection } from "./useRollerSelection";
import { rollerColors, rollerFinish, type RollerFinish } from "./roller-material";
import { createRoller } from "./roller-render";
import { ImageRoller, RollerPreview } from "./ImageRoller";
import type { ToggleCanvasCover } from "./useCanvasCovers";
import { createCanvasElementLookup } from "./canvas-element-lookup";
import { coverRectForTarget } from "./canvas-cover-geometry";
import type { CoverControls } from "./CoverButton";
import type { ImageCoverFrame } from "./canvas-cover-scene";
import { t, useUiLocale } from "../i18n";
import { snapCover } from "./cover-snap";
import {
  memo,
  useEffectEvent,
  useLayoutEffect,
  Fragment,
  useRef,
  useState,
  type PointerEvent as Pointer,
  type MouseEvent as Mouse,
  type CSSProperties,
} from "react";
import {
  CaptureUpdateAction as Capture,
  convertToExcalidrawElements,
  newElementWith,
  viewportCoordsToSceneCoords,
  sceneCoordsToViewportCoords,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement as Element } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { imageCoverHandles } from "./ImageCoverControls";
import { topmostElementAtPoint } from "./canvas-hit-test";
import { commitCanvasGesture } from "./commit-canvas-gesture";
import {
  getImageCover, freeCoverFrame,
  imageCoverRectToScene,
  recallImageCover,
  initialImageCoverRect,
  nearestImageCoverEdge,
  rollerEdge, rememberImageCover, type ImageCoverEdge,
  type ImageCoverHandle,
  type ImageGeometry,
} from "./image-cover";
import { getImageCoverFrame, isCoverTarget } from "./canvas-cover-scene";
import { decorate } from "./Jade";
import "./cover-tool.css";

type Point = { x: number; y: number };
type DragStart = Pick<
  Pointer,
  "clientX" | "clientY" | "pointerId" | "button" | "pointerType" | "preventDefault" | "stopPropagation"
>;
type Board = {
  api: ExcalidrawImperativeAPI;
  active: boolean;
  controls: CoverControls;
  toggleCanvasCover: ToggleCanvasCover;
  coverMenu(event: Mouse<HTMLElement>, id: string): void;
  startImageCoverDrag(event: DragStart, handle: ImageCoverHandle, frame: ImageCoverFrame | null, move?: Pointer): void;
  startCoveredMaterialDrag(event: DragStart, target: Element, cover: Element, all: readonly Element[], move?: Pointer): void;
};
type Gesture = {
  id: number;
  start: Point;
  original?: Element;
  target?: Element;
  handle?: ImageCoverHandle;
  moved: boolean;
  clientX: number;
  clientY: number;
  last?: Element;
  snap?: boolean;
};
function Grips({ cornersOnly = false }: { cornersOnly?: boolean }) {
  useUiLocale();
  return imageCoverHandles.filter(({ handle }) => !cornersOnly || handle.includes("-")).map(({ handle, label }) => (
    <button
      type="button"
      key={handle}
      className={"image-cover-resize-handle is-" + handle}
      data-grip={handle}
      aria-label={t(label)}
    />
  ));
}
const empty = { selectedElementIds: {}, selectedGroupIds: {} };
const box = (a: Point, b: Point) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
  angle: 0,
});

const CoverHit = memo(function CoverHit({
  e,
  kind,
  width,
  height,
  transform,
  hot,
  marked,
}: {
  e: Element;
  kind: string;
  width: number;
  height: number;
  transform: string;
  hot: boolean;
  marked: boolean;
}) {
  useUiLocale();
  const d = e.customData!;
  const rect = d.coverRect ?? initialImageCoverRect;
  const x = (value: number) => (100 * (value - rect.x)) / rect.width + "%";
  const y = (value: number) => (100 * (value - rect.y)) / rect.height + "%";
  const clipPath =
    kind === "ellipse"
      ? `ellipse(${50 / rect.width}% ${50 / rect.height}% at ${x(0.5)} ${y(0.5)})`
      : kind === "diamond"
        ? `polygon(${x(0.5)} ${y(0)},${x(1)} ${y(0.5)},${x(0.5)} ${y(1)},${x(0)} ${y(0.5)})`
        : undefined;
  return (
    <div
      className={
        "cover-hit " + kind + (hot ? " hot" : "") + (marked ? " marked" : "") + (height < 70 || width < 76 ? " small" : "")
      }
      style={{ left: 0, top: 0, width, height, transform }}
      data-cover-id={e.id}
    >
      <button
        className="cover-face"
        style={{ clipPath }}
        aria-label={kind === "free" ? t("Bereich aufdecken") : t("Objekt aufdecken")}
      />
      <Grips />
    </div>
  );
});

export type CoverAction = { edit?:{finish:RollerFinish; set:(value:RollerFinish)=>void}; mixed: boolean; count: number; reveal: boolean; run: () => void };
function canClose(el: Element) {
  const d = el.customData;
  if (recallImageCover(el) || d?.role === "free-tab") return true;
  if (d?.role !== "image-cover" || !d.coverRect) return false;
  const rect = d.coverRect,
    base = d.freeFrame ? initialImageCoverRect : d.closedRect;
  return !!base && rect.width * rect.height < base.width * base.height - 0.0001;
}
export function CoverTool({
  api,
  active,
  controls,
  toggleCanvasCover,
  coverMenu,
  startImageCoverDrag,
  startCoveredMaterialDrag,
}: Board) {
  useUiLocale();
  const { armed, finish: done, report, reset } = controls;
  useLayoutEffect(() => {
    if (api.getSceneElements().some(canClose))
      reset.current = () =>
        toggleCanvasCover(
          api
            .getSceneElements()
            .filter(canClose)
            .map((e) => e.id),
          { reset: true },
        );
    return () => {
      reset.current = null;
    };
  });
  const root = useRef<HTMLDivElement>(null),
    preview = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [, refresh] = useState(0);
  const [picked, pick] = useState<string | null>(null);
  const [edge, setEdge] = useState<ImageCoverEdge>("top");
  const [candidate, focus] = useState<Element | null>(null);
  useLayoutEffect(() => {
    if (!armed) focus(null);
  }, [armed]);
  useLayoutEffect(() => {
    let previous: string | undefined;
    let covers: string | undefined;
    // The editor emits one onChange per commit, including scroll and zoom.
    // Motion changes handle positions, but cannot change the cover inventory.
    return api.onChange((_, state, __, hint) => {
      if (hint !== "camera" || covers === undefined) {
        const all = api.getSceneElements();
        const ids = new Set<string>();
        for (const e of all) if (e.customData?.role === "image-cover") ids.add(String(e.customData.imageId));
        covers = "";
        for (const e of all)
          if (e.customData?.freeFrame || e.customData?.role === "image-cover" || ids.has(e.id) || recallImageCover(e))
            covers += "|" + e.id + ":" + e.version + ":" + e.versionNonce;
      }
      const view = armed || covers ? [state.scrollX, state.scrollY, state.zoom.value].join("/") : "";
      const key = view + "/" + Object.keys(state.selectedElementIds).join(",") + covers;
      if (key === previous) return;
      previous = key;
      refresh((n) => n + 1);
    });
  }, [api, armed]);
  const draftRoller = useRef<ReturnType<typeof createRoller> | null>(null);
  useLayoutEffect(() => {
    draftRoller.current = preview.current ? createRoller(preview.current) : null;
  }, [armed]);
  const targetPreview = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = targetPreview.current;
    if (el && !el.childElementCount) decorate(el);
  }, [armed, candidate]);
  const state = api.getAppState(),
    z = state.zoom.value,
    all = api.getSceneElements();
  const byId = createCanvasElementLookup(all);
  function coverFor(e?: Element) {
    if (!e) return null;
    if (e.customData?.freeFrame || e.customData?.role === "image-cover" || recallImageCover(e)) return e;
    return getImageCover(all, e.id);
  }
  const tabs = new Map<string, Point>();
  useLayoutEffect(() => {
    if (!active || armed || !tabs.size) return;
    let near: HTMLElement | null = null;
    function approach(e: PointerEvent) {
      if (e.pointerType !== "mouse" || e.buttons) return;
      const pt = viewportCoordsToSceneCoords(e, api.getAppState());
      let id = "",
        distance = 39 / z;
      for (const [key, c] of tabs) {
        const d = Math.hypot(pt.x - c.x, pt.y - c.y);
        if (d < distance) {
          distance = d;
          id = key;
        }
      }
      if (id && near?.dataset.tab === id) return;
      near?.classList.remove("near");
      near = id ? (root.current?.querySelector<HTMLElement>('[data-tab="' + CSS.escape(id) + '"]') ?? null) : null;
      near?.classList.add("near");
    }
    window.addEventListener("pointermove", approach);
    return () => {
      window.removeEventListener("pointermove", approach);
      near?.classList.remove("near");
    };
  });
  const masks = all.filter((e) => e.customData?.role === "image-cover");
  const rollerMasks = new Map(masks.filter(m => m.customData?.roller === 1).map(m => [m.customData!.imageId, m]));
  function hidden(id: string, r: ImageGeometry, edge: string, text: boolean) {
    const offset = text ? (matchMedia("(pointer:coarse)").matches ? 20 : 14) / z : 0;
    const dx = edge === "right" ? r.width / 2 : edge === "left" ? -r.width / 2 : 0;
    const dy = edge === "top" ? -r.height / 2 : edge === "bottom" ? r.height / 2 + offset : 0;
    const x = r.x + r.width / 2 + dx * Math.cos(r.angle) - dy * Math.sin(r.angle);
    const y = r.y + r.height / 2 + dx * Math.sin(r.angle) + dy * Math.cos(r.angle);
    const blocked = masks.some((m) => {
      const a = x - m.x - m.width / 2,
        b = y - m.y - m.height / 2;
      const u = Math.abs(a * Math.cos(m.angle) + b * Math.sin(m.angle)),
        v = Math.abs(b * Math.cos(m.angle) - a * Math.sin(m.angle));
      const horizontal = edge === "top" || edge === "bottom";
      const q = (Math.max(0, u - (horizontal ? 16 : 4) / z) * 2) / m.width,
        t = (Math.max(0, v - (horizontal ? 4 : 16) / z) * 2) / m.height;
      return m.type === "ellipse" ? q * q + t * t <= 1 : m.type === "diamond" ? q + t <= 1 : q <= 1 && t <= 1;
    });
    if (!blocked) tabs.set(id, { x, y });
    return blocked;
  }
  const selected = Object.keys(state.selectedElementIds).length ? all.filter((el) => state.selectedElementIds[el.id]) : [];
  const rollers = useRollerSelection(api, active && !armed);
  const current = active && !armed && picked ? coverFor(byId().get(picked)) : null;
  const show = new Set<string>(),
    hide = new Set<string>();
  const editing = rollers.edited.length ? rollers.edited : rollers.scale ? [rollers.scale] : [];
  const selection = editing.length ? all.filter((e) => editing.includes(e.id)) : current ? [current] : selected;
  const mounted = selection.filter(
    (e) => e.customData?.roller === 1 || rollerMasks.has(e.id) || recallImageCover(e)?.roller,
  );
  const single = rollers.palette && editing.length === 1 ? mounted[0] : undefined;
  const finish = single
    ? rollerFinish(
        recallImageCover(single)?.finish ?? single.customData?.finish ?? rollerMasks.get(single.id)?.customData?.finish,
      )
    : undefined;
  if (active && !armed)
    for (const el of mounted.length ? mounted : selection) {
      const d = el.customData;
      const target =
        d?.imageId && d.role === "image-cover"
          ? byId().get(d.imageId)
          : el.type === "text" && el.containerId
            ? byId().get(el.containerId)
            : el;
      if (!target || (!target.customData?.freeFrame && !isCoverTarget(target))) continue;
      const closed = target.customData?.role === "image-cover" || getImageCover(all, target.id);
      (closed ? show : hide).add(target.id);
    }
  const partial = [...show].filter((id) => {
    const mask = rollerMasks.get(id) ?? byId().get(id);
    return mask?.customData?.roller === 1 && canClose(mask);
  });
  const selectionKey = JSON.stringify([[...show], [...hide], partial, current?.id, single?.id, finish]);
  // The scene is external to React. Compare the toolbar with the committed
  // selection even when an intermediate render was discarded.
  const reported = useRef<{ api: typeof api; key: string; toggle: ToggleCanvasCover } | null>(null);
  useLayoutEffect(() => {
    const previous = reported.current;
    if (previous?.api === api && previous.key === selectionKey && previous.toggle === toggleCanvasCover) return;
    reported.current = { api, key: selectionKey, toggle: toggleCanvasCover };
    if (!show.size && !hide.size) {
      report(null);
      return;
    }
    const reveal = hide.size === 0 && (show.size === 1 || !partial.length);
    const ids = [...(reveal ? show : hide)];
    report({
      edit: single && finish ? { finish, set: (value) => rollers.restyle(single.id, value) } : undefined,
      mixed: !!show.size && !!hide.size,
      count: show.size + hide.size,
      reveal,
      run: () => {
        if (current) pick(null);
        rollers.closePalette();
        toggleCanvasCover([...ids, ...(!reveal ? partial : [])], { reveal, reset: !reveal && partial.length > 0 });
      },
    });
  });
  useLayoutEffect(() => {
    function clear(e: PointerEvent) {
      if (
        !(e.target instanceof HTMLElement || e.target instanceof SVGElement) ||
        !e.target.closest(".cover-tool,.cover-hit,.cover-tab")
      )
        pick(null);
    }
    window.addEventListener("pointerdown", clear, true);
    return () => window.removeEventListener("pointerdown", clear, true);
  }, []);
  function position(r: ImageGeometry): CSSProperties {
    // The overlay shares the canvas inset. Use the same viewport for both
    // coordinates during a dock transition. Pointer gestures still use the
    // live API and hit target at pointer-down.
    const c = sceneCoordsToViewportCoords({ sceneX: r.x + r.width / 2, sceneY: r.y + r.height / 2 }, state);
    return {
      left: 0,
      top: 0,
      width: r.width * z,
      height: r.height * z,
      transform:
        "translate(" +
        (c.x - state.offsetLeft) +
        "px," +
        (c.y - state.offsetTop) +
        "px) translate(-50%,-50%) rotate(" +
        r.angle +
        "rad)",
    };
  }
  function targetAt(pt: Point) {
    let e = topmostElementAtPoint(all, pt, 0);
    if (e?.type === "text" && e.containerId) e = byId().get(e.containerId) ?? null;
    if (e?.customData?.role === "image-cover") return e;
    return e && isCoverTarget(e) ? e : null;
  }
  function change(e: Element, next: Element, preview = false) {
    api.updateScene({
      elements: api.getSceneElementsIncludingDeleted().map((a) => (a.id === e.id ? next : a)),
      appState: empty,
      captureUpdate: preview ? Capture.EVENTUALLY : Capture.IMMEDIATELY,
    });
  }
  function toggle(e: Element, discard = false) {
    const d = e.customData ?? {};
    pick(!discard && d.freeFrame && d.role === "image-cover" ? e.id : null);
    toggleCanvasCover(d.role === "image-cover" && !d.freeFrame ? d.imageId : e.id, { discard });
  }
  function begin(e: Pointer, original?: Element, handle?: ImageCoverHandle) {
    if (e.button !== 0 || !e.isPrimary || gesture.current) return;
    e.preventDefault();
    e.stopPropagation();
    if (original && e.shiftKey && !armed) {
      pick(null);
      const id = original.customData?.imageId ?? original.id;
      const ids = { ...state.selectedElementIds };
      const removing = ids[id] || ids[original.id];
      for (const key of [id, original.id])
        if (removing) delete ids[key];
        else ids[key] = true;
      api.updateScene({ appState: { selectedElementIds: ids, selectedGroupIds: {} }, captureUpdate: Capture.NEVER });
      return;
    }
    const start = viewportCoordsToSceneCoords(e, state);
    gesture.current = {
      id: e.pointerId,
      start,
      original,
      target: armed ? (targetAt(start) ?? undefined) : undefined,
      handle,
      moved: false,
      clientX: e.clientX,
      clientY: e.clientY,
    };
    if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
    if (original) {
      pick(original.customData?.freeFrame && original.customData.roller!==1 ? original.id : null);
    }
  }
  function move(e: Pointer) {
    const g = gesture.current,
      pt = viewportCoordsToSceneCoords(e, api.getAppState());
    if (!g) {
      if (armed) {
        const hit = targetAt(pt);
        if (hit) setEdge(rollerEdge(hit, pt));
        // A second texture over a closed mask would change its pattern on hover.
        focus(hit?.customData?.role === "image-cover" || (hit && getImageCover(all, hit.id)) ? null : hit);
      }
      return;
    }
    if (g.id !== e.pointerId) return;
    if (!g.moved && Math.hypot(e.clientX - g.clientX, e.clientY - g.clientY) < 5) return;
    g.moved = true;
    if (armed) {
      focus(null);
      const r = box(g.start, pt),
        el = preview.current!;
      el.hidden = false;
      const side = freeRollerEdge(pt.x-g.start.x,pt.y-g.start.y);
      draftRoller.current?.(r.width,r.height,side,side==="left"||side==="right"?r.width:r.height,controls.finishStyle);
      Object.assign(el.style, {
        left: (r.x + state.scrollX) * z + "px",
        top: (r.y + state.scrollY) * z + "px",
        width: r.width + "px",
        height: r.height + "px",
        transform: "scale("+z+")",
      });
      return;
    }
    const cover = g.original;
    if (!cover) return;
    const d = cover.customData!;
    if (!d.freeFrame) {
      const target = byId().get(d.imageId);
      if (!target || g.last) return;
      const frame = getImageCoverFrame(target, cover, state, root.current);
      const down: DragStart = {
        clientX: g.clientX,
        clientY: g.clientY,
        pointerId: g.id,
        button: 0,
        pointerType: e.pointerType,
        preventDefault: () => e.preventDefault(),
        stopPropagation: () => e.stopPropagation(),
      };
      if (frame?.isFull) startCoveredMaterialDrag(down, target, cover, all, e);
      else startImageCoverDrag(down, "move", frame, e);
      gesture.current = null;
      return;
    }
    const f = freeCoverFrame(cover)!,
      dx = pt.x - g.start.x,
      dy = pt.y - g.start.y;
    if (d.roller === 1) {
      const resized = { ...f };
      if (!g.handle) return;
      const west = g.handle.includes("west"),
        north = g.handle.includes("north");
      resized.width = Math.max(20 / z, f.width + (west ? -dx : dx));
      resized.height = Math.max(20 / z, f.height + (north ? -dy : dy));
      if (west) resized.x += f.width - resized.width;
      if (north) resized.y += f.height - resized.height;
      g.last = newElementWith(cover, {
        ...(d.role === "free-tab"
          ? { x: resized.x + resized.width - 2, y: resized.y + resized.height / 2 - 2 }
          : imageCoverRectToScene(resized, d.coverRect)),
        customData: { ...d, freeFrame: resized },
      });
      movingRollers.add(api);
      change(cover, g.last, true);
      return;
    }
    const frame = g.handle ? f : { ...f, x: f.x + dx, y: f.y + dy };
    const { rect, open } = g.handle
      ? snapCover(d.coverRect, g.handle, dx / f.width, dy / f.height, 20 / z / f.width, 20 / z / f.height)
      : { rect: d.coverRect, open: false };
    g.snap = open;
    g.last = newElementWith(cover, {
      ...imageCoverRectToScene(frame, rect),
      customData: { ...d, freeFrame: frame, coverRect: rect, coverEdge: nearestImageCoverEdge(rect, d.coverEdge) },
    });
    change(cover, g.last, true);
  }
  function end(e: Pointer) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    if (armed) {
      if (preview.current) preview.current.hidden = true;
      if (g.moved) {
        const point = viewportCoordsToSceneCoords(e, state);
        const r = box(g.start, point);
        const side = freeRollerEdge(point.x - g.start.x, point.y - g.start.y);
        if (r.width * z < 20 || r.height * z < 20) return;
        const [region] = convertToExcalidrawElements([
          {
            type: "rectangle",
            ...r,
            roughness: 0,
            roundness: null,
            strokeWidth: 0,
            strokeColor: "transparent",
            backgroundColor: rollerColors[controls.finishStyle.color],
            fillStyle: "solid",
            customData: {
              role: "image-cover",
              freeFrame: r,
              coverRect: initialImageCoverRect,
              coverEdge: side,
              roller: 1,
              finish: controls.finishStyle,
            },
          },
        ]);
        pick(region.id);
        api.updateScene({
          elements: [...api.getSceneElementsIncludingDeleted(), region],
          appState: empty,
          captureUpdate: Capture.IMMEDIATELY,
        });
      } else if (g.target) {
        const existing = coverFor(g.target);
        if (existing) toggle(existing);
        else {
          const customData = rememberImageCover(g.target.customData, initialImageCoverRect,
            rollerEdge(g.target, g.start), initialImageCoverRect, 1, controls.finishStyle);
          change(g.target, newElementWith(g.target, { customData }));
        }
      } else return;
      focus(null);
      done(true, true);
    } else if (g.original) {
      if (g.original.customData?.roller === 1) movingRollers.delete(api);
      if (!g.moved && !g.handle && g.original.customData?.roller !== 1) toggle(g.original);
      else if (g.snap) toggleCanvasCover(g.original.id, { reveal: true, snapStart: g.original });
      else if (g.last && g.original.customData?.freeFrame)
        commitCanvasGesture(api, [g.original], api.getSceneElements(), empty);
    }
  }
  function cancel() {
    const g = gesture.current;
    gesture.current = null;
    if (g?.original?.customData?.roller === 1) movingRollers.delete(api);
    if (g?.original?.customData?.freeFrame && g.last) change(g.last, g.original, true);
    if (preview.current) preview.current.hidden = true;
    focus(null);
  }
  const handleCoverKey = useEffectEvent((e: KeyboardEvent) => {
    if (!active || (e.target instanceof HTMLElement && e.target.closest("input,textarea,[contenteditable=true]")))
      return;
    if (e.key === "Escape") {
      cancel();
      rollers.cancel();
      rollers.clear();
      done();
      pick(null);
      return;
    }
    if (!gesture.current && ["Delete", "Backspace"].includes(e.key) && !armed) {
      const hover = root.current?.querySelector<HTMLElement>("[data-cover-id]:hover")?.dataset.coverId;
      if (editing.length > 1) return;
      const el =
        (editing.length === 1 ? byId().get(editing[0]) : null) ??
        current ??
        (!selected.length && hover ? byId().get(hover) : null);
      if (el?.customData?.freeFrame) {
        e.preventDefault();
        e.stopImmediatePropagation();
        toggle(el, true);
      }
    }
  });
  useLayoutEffect(() => {
    window.addEventListener("keydown", handleCoverKey, true);
    return () => window.removeEventListener("keydown", handleCoverKey, true);
  }, []);
  return (
    <div
      ref={root}
      className={"cover-input" + (armed ? " armed" : "")}
      onPointerMove={(e) => {
        if (!rollers.move(e)) move(e);
      }}
      onPointerUp={(e) => {
        if (!rollers.end(e)) end(e);
      }}
      onPointerCancel={(e) => {
        if (!rollers.end(e, true)) cancel();
      }}
      onLostPointerCapture={(e) => {
        if (!rollers.end(e, true) && gesture.current?.id === e.pointerId) cancel();
      }}
      onPointerDown={(event) => {
        if (armed) {
          begin(event);
          return;
        }
        const node = event.target as HTMLElement;
        const owner = node.closest<HTMLElement>("[data-roller-owner]")?.dataset.rollerOwner;
        if (owner && (node.closest(".cover-face") || node.matches(".roller-shaft"))) {
          const target = byId().get(owner);
          if (target) {
            pick(null);
            rollers.begin(event, target);
          }
          return;
        }
        const e = byId().get(node.closest<HTMLElement>(".cover-hit")?.dataset.coverId ?? "");
        if (!e) return;
        const handle = node.closest<HTMLElement>("[data-grip]")?.dataset.grip as ImageCoverHandle | undefined;
        if (!handle || e.customData?.freeFrame) {
          begin(event, e, handle);
          return;
        }
        const target = byId().get(e.customData?.imageId);
        if (target) startImageCoverDrag(event, handle, getImageCoverFrame(target, e, api.getAppState(), root.current));
      }}
      onClick={(event) => {
        if (event.detail !== 0) return;
        const node = event.target as HTMLElement;
        const e = byId().get(node.closest<HTMLElement>(".cover-hit")?.dataset.coverId ?? "");
        if (!e || !node.matches(".cover-face")) return;
        if (e.customData?.roller === 1) rollers.choose(e.customData.imageId ?? e.id, event.shiftKey);
        else toggle(e);
      }}
      onContextMenu={(event) => {
        const e = byId().get((event.target as HTMLElement).closest<HTMLElement>(".cover-hit")?.dataset.coverId ?? "");
        if (e) coverMenu(event, e.customData?.imageId ?? e.id);
      }}
      onPointerLeave={() => focus(null)}
    >
      {armed && candidate && !recallImageCover(candidate) && !candidate.customData?.freeFrame ? (
        <RollerPreview image={candidate} edge={edge} style={position(candidate)} zoom={z} finish={controls.finishStyle}/>
      ) : armed && candidate && (
        <div
          ref={targetPreview}
          className={"cover-target " + candidate.type}
          style={position(
            recallImageCover(candidate) ? imageCoverRectToScene(candidate, recallImageCover(candidate)!.rect) : candidate,
          )}
        />
      )}
      {armed && <div className="cover-draft" ref={preview} hidden />}
      {all.map((e) => {
          const d = e.customData;
          const mem = recallImageCover(e);
          const free = d?.freeFrame && d.roller === 1;
          const mask = free ? (d.role === "free-tab" ? null : e) : rollerMasks.get(e.id);
          if (free || mem?.roller || mask) {
            const frame = free ? freeCoverFrame(e)! : e;
            const kind = free ? " free" : state.selectedElementIds[e.id] ? " movable" : "";
            return (
              <Fragment key={e.id}>
                {active && !armed && mask && (
                  <div
                    className={"cover-hit roller-area" + kind}
                    data-roller-owner={e.id}
                    data-cover-id={mask.id}
                    style={position(mask)}
                  >
                    <button className="cover-face" aria-label={t("Rollo auswählen")} />
                  </div>
                )}
                <ImageRoller
                  interactive={active && !armed}
                  api={api}
                  image={e}
                  cover={mask ?? null}
                  edge={free ? d.coverEdge : mem?.edge ?? mask!.customData!.coverEdge}
                  style={position(frame)}
                  finish={free ? d.finish : mem?.finish ?? mask?.customData?.finish}
                  toggle={toggleCanvasCover}
                />
                {free && rollers.scale === e.id && (
                  <div className="cover-hit hot roller-corners" data-cover-id={e.id} style={position(frame)}>
                    <Grips cornersOnly />
                  </div>
                )}
              </Fragment>
            );
          }
          if (!active || armed || d?.roller === 1) return null;
          if (mem || d?.role === "free-tab") {
            const textTab = mem && e.type === "text";
            const r = textTab
              ? e
              : mem
                ? imageCoverRectToScene(e, mem.rect)
                : imageCoverRectToScene(d!.freeFrame, d!.coverRect);
            const side = textTab ? "bottom" : (mem?.edge ?? d!.coverEdge);
            if (hidden(e.id, r, side, !!textTab)) return null;
            const edge = textTab ? "bottom text-tab" : side;
            return (
              <div
                className={"tab-frame" + (current?.id === e.id && d?.freeFrame ? " picked" : "")}
                data-tab={e.id}
                key={"tab-" + e.id}
                style={position(r)}
              >
                <button
                  type="button"
                  className={"cover-tab " + edge}
                  aria-label={t("Wieder abdecken")}
                  title={t("Wieder abdecken")}
                  data-cover-id={e.id}
                  onContextMenu={(event) => coverMenu(event, e.id)}
                  onClick={(event) => {
                    if (!event.shiftKey) {
                      toggle(e);
                      return;
                    }
                    pick(null);
                    const ids = { ...state.selectedElementIds };
                    if (ids[e.id]) delete ids[e.id];
                    else ids[e.id] = true;
                    api.updateScene({
                      appState: { selectedElementIds: ids, selectedGroupIds: {} },
                      captureUpdate: Capture.NEVER,
                    });
                  }}
                />
              </div>
            );
          }
          if (d?.role !== "image-cover") return null;
          const target = byId().get(d.imageId);
          if (!target && !d.freeFrame) return null;
          const r = target ? imageCoverRectToScene(target, coverRectForTarget(target, e)) : e;
          const style = position(r);
          return (
            <CoverHit
              key={e.id}
              e={e}
              kind={target?.type ?? "free"}
              width={r.width * z}
              height={r.height * z}
              transform={style.transform!}
              hot={current?.id === e.id}
              marked={show.has(d.imageId ?? e.id)}
            />
          );
        })}
    </div>
  );
}
