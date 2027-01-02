import { getImageControls } from "./image-selection-geometry";
import { rollerFrame, rollerGroups } from "./roller-groups";
import { freeRollerEdge, movingRollers } from "./roller-motion";
import { useRollerSelection } from "./useRollerSelection";
import { rollerColors, rollerFinish, type RollerFinish } from "./roller-material";
import { createRoller } from "./roller-render";
import { ImageRoller, RollerPreview } from "./ImageRoller";
import type { ToggleCanvasCover } from "./useCanvasCovers";
import { createCanvasElementLookup } from "./canvas-element-lookup";

import type { CoverControls } from "./CoverButton";

import { t, useUiLocale } from "../i18n";

import {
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

import { topmostElementAtPoint } from "./canvas-hit-test";
import { commitCanvasGesture } from "./commit-canvas-gesture";
import {
  getImageCover,
  freeCoverFrame, freeTabGeometry,
  imageCoverRectToScene,
  recallImageCover,
  initialImageCoverRect,
  rollerEdge,
  rememberImageCover,
  type ImageCoverEdge,
  type ImageCoverHandle,
  type ImageGeometry,
} from "./image-cover";
import { isCoverTarget } from "./canvas-cover-scene";

import "./cover-tool.css";

type Point = { x: number; y: number };
type Board = {
  api: ExcalidrawImperativeAPI;
  active: boolean;
  controls: CoverControls;
  toggleCanvasCover: ToggleCanvasCover;
  coverMenu(event: Mouse<HTMLElement>, id: string): void;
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
  side?: ImageCoverEdge;
};
const imageCoverHandles: readonly { handle: Exclude<ImageCoverHandle, "move">; label: string }[] = [
  { handle: "north-west", label: "Obere linke Ecke der Abdeckung ziehen" },
  { handle: "north-east", label: "Obere rechte Ecke der Abdeckung ziehen" },
  { handle: "south-east", label: "Untere rechte Ecke der Abdeckung ziehen" },
  { handle: "south-west", label: "Untere linke Ecke der Abdeckung ziehen" },
];
function Grips() {
  useUiLocale();
  return imageCoverHandles.map(({ handle, label }) => (
    <button
      type="button"
      key={handle}
      className={"image-cover-resize-handle is-" + handle}
      data-grip={handle}
      aria-label={t(label)}
    />
  ));
}
const minimumObjectSide = 40;
const minimumFreePixels = 32;
const empty = { selectedElementIds: {}, selectedGroupIds: {} };
const box = (a: Point, b: Point) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
  angle: 0,
});

export type CoverAction = {
  edit?: { finish: RollerFinish; set: (value: RollerFinish) => void };
  mixed: boolean;
  count: number;
  reveal: boolean;
  run: () => void;
};
function canClose(el: Element) {
  const d = el.customData;
  if (recallImageCover(el) || d?.role === "free-tab") return true;
  if (d?.role !== "image-cover" || !d.coverRect) return false;
  const rect = d.coverRect,
    base = d.freeFrame ? initialImageCoverRect : d.closedRect;
  return !!base && rect.width * rect.height < base.width * base.height - 0.0001;
}
export function CoverTool({ api, active, controls, toggleCanvasCover, coverMenu }: Board) {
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
  const [notice, setNotice] = useState("");
  const timeout = useRef(0);
  const warn = (message: string) => {
    clearTimeout(timeout.current);
    setNotice(message);
    timeout.current = window.setTimeout(() => setNotice(""), 2600);
  };
  useLayoutEffect(() => () => clearTimeout(timeout.current), []);
  const tooSmall = () => warn(t("Objekt zu klein für ein Rollo. Ziehe einen freien Bereich auf."));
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
        const grouped = rollerGroups(all);
        const ids = new Set<string>();
        for (const e of all) if (e.customData?.role === "image-cover") ids.add(String(e.customData.imageId));
        covers = "";
        for (const e of all)
          if (
            grouped.has(e.id) ||
            e.customData?.freeFrame ||
            e.customData?.role === "image-cover" ||
            ids.has(e.id) ||
            recallImageCover(e)
          )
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
  const state = api.getAppState(),
    z = state.zoom.value,
    all = api.getSceneElements();
  const byId = createCanvasElementLookup(all);
  function coverFor(e?: Element) {
    if (!e) return null;
    if (e.customData?.freeFrame || e.customData?.role === "image-cover" || recallImageCover(e)) return e;
    return getImageCover(all, e.id);
  }
  const groups = rollerGroups(all);
  const masks = all.filter((e) => e.customData?.role === "image-cover");
  const rollerMasks = new Map(masks.filter((m) => m.customData?.roller === 1).map((m) => [m.customData!.imageId, m]));
  const selected = Object.keys(state.selectedElementIds).length
    ? all.filter((el) => state.selectedElementIds[el.id])
    : [];
  // Expose the native handle through both the fabric and the input layer.
  // This keeps the original engine drag, even for rotated multi-selections.
  useLayoutEffect(() => {
    const board = root.current?.parentElement;
    if (
      !board ||
      !active ||
      armed ||
      !selected.length ||
      selected[0].locked ||
      !all.some((e) => e.customData?.roller || recallImageCover(e)?.roller)
    )
      return;
    const point = getImageControls(selected[0], selected, state, root.current)?.rotate;
    if (!point) return;
    const { x, y } = point;
    const path =
      'path(evenodd, "M0 0 H' +
      state.width +
      " V" +
      state.height +
      " H0 Z M" +
      (x - 6) +
      " " +
      y +
      'a6 6 0 1 0 12 0a6 6 0 1 0 -12 0Z")';
    board.style.setProperty("--roller-handle", path);
    return () => {
      board.style.removeProperty("--roller-handle");
    };
  });
  const rollers = useRollerSelection(api, active && !armed);
  const show = new Set<string>(),
    hide = new Set<string>();
  const editing = rollers.edited.length ? rollers.edited : rollers.scale ? [rollers.scale] : [];
  const selection = editing.length ? all.filter((e) => editing.includes(e.id)) : selected;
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
      const member =
        d?.imageId && d.role === "image-cover"
          ? byId().get(d.imageId)
          : el.type === "text" && el.containerId
            ? byId().get(el.containerId)
            : el;
      const target = member && (groups.get(member.id)?.owner ?? member);
      if (!target || (!target.customData?.freeFrame && !isCoverTarget(target))) continue;
      const closed = target.customData?.role === "image-cover" || getImageCover(all, target.id);
      (closed ? show : hide).add(target.id);
    }
  const partial = [...show].filter((id) => {
    const mask = rollerMasks.get(id) ?? byId().get(id);
    return mask?.customData?.roller === 1 && canClose(mask);
  });
  const selectionKey = JSON.stringify([[...show], [...hide], partial, controls.finishStyle, single?.id, finish]);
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
        rollers.closePalette();
        const scene = api.getSceneElements();
        const currentGroups = rollerGroups(scene);
        const eligible = mounted.length
          ? ids
          : ids.filter((id) => {
              const owner = scene.find((e) => e.id === id);
              if (!owner) return false;
              const frame = rollerFrame(owner, currentGroups);
              return Math.min(frame.width, frame.height) >= minimumObjectSide;
            });
        if (eligible.length < ids.length) tooSmall();
        toggleCanvasCover([...eligible, ...(!reveal ? partial : [])], {
          reveal,
          reset: !reveal && partial.length > 0,
          finish: controls.finishStyle,
        });
      },
    });
  });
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
    const group = e && groups.get(e.id);
    if (group) return rollerFrame(group.owner, groups);
    if (e?.customData?.role === "image-cover") return e;
    if (e && isCoverTarget(e)) return e;
    // The empty space between members is part of the outer group frame.
    for (const g of new Set(groups.values())) {
      const r = rollerFrame(g.owner, groups);
      if (pt.x >= r.x && pt.x <= r.x + r.width && pt.y >= r.y && pt.y <= r.y + r.height) return r;
    }
    return null;
  }
  function direction(g: Gesture, pt: Point) {
    const dx = pt.x - g.start.x,
      dy = pt.y - g.start.y;
    if (!g.side || Math.abs(Math.abs(dx) - Math.abs(dy)) * z > 8) g.side = freeRollerEdge(dx, dy);
    else g.side = g.side === "left" || g.side === "right" ? (dx > 0 ? "left" : "right") : dy > 0 ? "top" : "bottom";
    return g.side;
  }
  function nearest(hit: Element, pt: Point) {
    const next = rollerEdge(hit, pt);
    if (hit.id !== candidate?.id || edge === next) return next;
    const x = pt.x - hit.x - hit.width / 2,
      y = pt.y - hit.y - hit.height / 2;
    const u = x * Math.cos(hit.angle) + y * Math.sin(hit.angle),
      v = y * Math.cos(hit.angle) - x * Math.sin(hit.angle);
    const gap = {
      left: hit.width / 2 + u,
      right: hit.width / 2 - u,
      top: hit.height / 2 + v,
      bottom: hit.height / 2 - v,
    };
    return (gap[edge] - gap[next]) * z < 5 ? edge : next;
  }
  function change(e: Element, next: Element, preview = false) {
    api.updateScene({
      elements: api.getSceneElementsIncludingDeleted().map((a) => (a.id === e.id ? next : a)),
      appState: empty,
      captureUpdate: preview ? Capture.EVENTUALLY : Capture.IMMEDIATELY,
    });
  }

  function begin(e: Pointer, original?: Element, handle?: ImageCoverHandle) {
    if (e.button !== 0 || !e.isPrimary || gesture.current) return;
    e.preventDefault();
    e.stopPropagation();
    setNotice("");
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
  }
  function move(e: Pointer) {
    const g = gesture.current,
      pt = viewportCoordsToSceneCoords(e, api.getAppState());
    if (!g) {
      if (armed) {
        const hit = targetAt(pt);
        if (hit) setEdge(nearest(hit, pt));
        const next = hit && !coverFor(hit) && Math.min(hit.width, hit.height) >= minimumObjectSide ? hit : null;
        if (!next || !candidate || next.id !== candidate.id || next.x !== candidate.x || next.y !== candidate.y ||
            next.angle !== candidate.angle || next.width !== candidate.width || next.height !== candidate.height)
          focus(next);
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
      const side = direction(g, pt);
      draftRoller.current?.(
        r.width,
        r.height,
        side,
        side === "left" || side === "right" ? r.width : r.height,
        controls.finishStyle,
      );
      Object.assign(el.style, {
        left: (r.x + state.scrollX) * z + "px",
        top: (r.y + state.scrollY) * z + "px",
        width: r.width + "px",
        height: r.height + "px",
        transform: "scale(" + z + ")",
      });
      return;
    }
    const cover = g.original;
    if (!cover) return;
    const d = cover.customData!;
    if (!d.freeFrame) return;
    const f = freeCoverFrame(cover)!,
      dx = pt.x - g.start.x,
      dy = pt.y - g.start.y;
    const resized = { ...f };
    if (!g.handle) return;
    const west = g.handle.includes("west"),
      north = g.handle.includes("north");
    resized.width = Math.max(minimumFreePixels / z, f.width + (west ? -dx : dx));
    resized.height = Math.max(minimumFreePixels / z, f.height + (north ? -dy : dy));
    if (west) resized.x += f.width - resized.width;
    if (north) resized.y += f.height - resized.height;
    g.last = newElementWith(cover, {
      ...(d.role === "free-tab"
        ? freeTabGeometry(resized)
        : imageCoverRectToScene(resized, d.coverRect)),
      customData: { ...d, freeFrame: resized },
    });
    movingRollers.add(api);
    change(cover, g.last, true);
  }
  function end(e: Pointer) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    if (armed) {
      if (preview.current) preview.current.hidden = true;
      if (g.moved || Math.hypot(e.clientX - g.clientX, e.clientY - g.clientY) >= 5) {
        const point = viewportCoordsToSceneCoords(e, state);
        const r = box(g.start, point);
        const side = direction(g, point);
        if (Math.min(r.width, r.height) * z < minimumFreePixels)
          return warn(t("Ziehe einen Bereich von mindestens 32 × 32 Pixeln auf."));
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

        api.updateScene({
          elements: [...api.getSceneElementsIncludingDeleted(), region],

          appState: empty,
          captureUpdate: Capture.IMMEDIATELY,
        });
        rollers.choose(region.id, false);
      } else if (g.target) {
        const existing = coverFor(g.target);
        if (existing) return warn(t("Dieses Objekt hat schon ein Rollo."));
        if (Math.min(g.target.width, g.target.height) < minimumObjectSide) return tooSmall();
        const customData = rememberImageCover(
          g.target.customData,
          initialImageCoverRect,
          nearest(g.target, g.start),
          initialImageCoverRect,
          1,
          controls.finishStyle,
        );
        const owner = byId().get(g.target.id);
        if (owner) change(owner, newElementWith(owner, { customData }));
      } else return;
      focus(null);
      done(true, true);
    } else if (g.original) {
      if (g.original.customData?.roller === 1) movingRollers.delete(api);
      if (g.last && g.original.customData?.freeFrame)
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

      return;
    }
    if (!gesture.current && ["Delete", "Backspace"].includes(e.key) && !armed) {
      const hover = root.current?.querySelector<HTMLElement>("[data-cover-id]:hover")?.dataset.coverId;
      if (editing.length > 1) return;
      const el =
        (editing.length === 1 ? byId().get(editing[0]) : null) ??
        (!selected.length && hover ? byId().get(hover) : null);
      if (el?.customData?.freeFrame) {
        e.preventDefault();
        e.stopImmediatePropagation();
        toggleCanvasCover(el.id, { discard: true });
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
            rollers.begin(event, target);
          }
          return;
        }
        const e = byId().get(node.closest<HTMLElement>(".cover-hit")?.dataset.coverId ?? "");
        if (!e) return;
        const handle = node.closest<HTMLElement>("[data-grip]")?.dataset.grip as ImageCoverHandle | undefined;
        if (handle && e.customData?.freeFrame) begin(event, e, handle);
      }}
      onClick={(event) => {
        if (event.detail !== 0) return;
        const node = event.target as HTMLElement;
        const e = byId().get(node.closest<HTMLElement>(".cover-hit")?.dataset.coverId ?? "");
        if (!e || !node.matches(".cover-face")) return;
        if (e.customData?.roller === 1) rollers.choose(e.customData.imageId ?? e.id, event.shiftKey);
      }}
      onContextMenu={(event) => {
        const e = byId().get((event.target as HTMLElement).closest<HTMLElement>(".cover-hit")?.dataset.coverId ?? "");
        if (e) coverMenu(event, e.customData?.imageId ?? e.id);
      }}
      onPointerLeave={() => focus(null)}
    >
      {notice && (
        <div className="roller-notice" role="status">
          {notice}
        </div>
      )}
      {armed && candidate && (
        <RollerPreview
          image={candidate}
          edge={edge}
          style={position(candidate)}
          zoom={z}
          finish={controls.finishStyle}
        />
      )}
      {armed && <div className="cover-draft" ref={preview} hidden />}
      {all.map((e) => {
        const d = e.customData;
        const mem = recallImageCover(e);
        const free = d?.freeFrame && d.roller === 1;
        const mask = free ? (d.role === "free-tab" ? null : e) : rollerMasks.get(e.id);
        if (free || mem?.roller || mask) {
          const frame = free ? freeCoverFrame(e)! : rollerFrame(e, groups);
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
                frame={frame}
                cover={mask ?? null}
                edge={free ? d.coverEdge : (mem?.edge ?? mask!.customData!.coverEdge)}
                style={position(frame)}
                finish={free ? d.finish : (mem?.finish ?? mask?.customData?.finish)}
                toggle={toggleCanvasCover}
              />
              {free && rollers.scale === e.id && (
                <div className="cover-hit hot roller-corners" data-cover-id={e.id} style={position(frame)}>
                  <Grips />
                </div>
              )}
            </Fragment>
          );
        }
        return null;
      })}
    </div>
  );
}
