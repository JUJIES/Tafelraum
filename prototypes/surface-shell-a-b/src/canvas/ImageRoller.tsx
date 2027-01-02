import { flushSync } from "react-dom";
import { useLayoutEffect, useRef, type CSSProperties, type PointerEvent } from "react";
import { CaptureUpdateAction as Capture, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement as Element } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { t } from "../i18n";
import { prepareBoundCover, prepareFreeCover, prepareReveal } from "./canvas-cover-changes";
import { commitCanvasGesture } from "./commit-canvas-gesture";
import { imageCoverRectToScene, freeCoverFrame, rollerRect, type ImageCoverEdge } from "./image-cover";
import { pattern, createRoller, rollerSurfaces } from "./roller-render";
import { rollerFinish, type RollerFinish } from "./roller-material";
import { rig, rollerProgress, cordTravel, rollerAnimations, movingRollers, rollerAxis } from "./roller-motion";
import { createCord } from "./roller-cord";
import type { ToggleCanvasCover } from "./useCanvasCovers";

type Pull = {
  id: number;
  image: Element;
  cover: Element | null;
  mask?: Element;
  start: number;
  length: number;
  x: number;
  y: number;
  time: number;
  grip: { x: number; y: number } | null;
  moved?: boolean;
  canTug: boolean;
  ready: boolean;
  loadStart: number;
  loadSide: number;
};

export function RollerPreview({
  image,
  edge,
  style,
  zoom,
  finish,
}: {
  image: Element;
  edge: ImageCoverEdge;
  style: CSSProperties;
  zoom: number;
  finish: RollerFinish;
}) {
  const node = useRef<HTMLDivElement>(null);
  const render = useRef<ReturnType<typeof createRoller> | null>(null);
  useLayoutEffect(() => {
    render.current ??= createRoller(node.current!);
    render.current(image.width, image.height, edge, 0, finish);
  }, [image.width, image.height, edge, finish.color, finish.fabric]);
  return (
    <div className="image-roller preview" data-edge={edge} style={style}>
      <div ref={node} style={{ position: "absolute", inset: 0, transform: "scale(" + zoom + ")" }} />
      <span>{t("Material bleibt sichtbar")}</span>
    </div>
  );
}

export function ImageRoller({
  api,
  image,
  frame,
  cover,
  edge,
  style,
  toggle,
  finish,
  interactive,
}: {
  interactive: boolean;
  api: ExcalidrawImperativeAPI;
  image: Element;
  frame: import("./image-cover").ImageGeometry;
  cover: Element | null;
  edge: ImageCoverEdge;
  style: CSSProperties;
  toggle: ToggleCanvasCover;
  finish?: RollerFinish;
}) {
  const removing = useRef(false);
  const pull = useRef<Pull | null>(null);
  const animation = useRef(0);
  const activeMotion = useRef<ReturnType<typeof rollerAnimations.get>>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const cord = useRef<ReturnType<typeof createCord> | null>(null);
  const free = freeCoverFrame(image);

  const { hardware, turn, axle, span, across, horizontal } = rig(frame.width, frame.height, edge);
  const zoom = api.getAppState().zoom.value;
  const length = cover ? (horizontal ? cover.width : cover.height) : 0;
  const previous = useRef({ length, angle: frame.angle });
  function elastic(extra: number) {
    const value = extra + "px";
    root.current?.style.setProperty("--extra", value);
    rollerSurfaces
      .get(api)
      ?.get("roller:" + image.id)
      ?.style.setProperty("--extra", value);
  }
  const axis = rollerAxis(edge, frame.angle);
  const material = pattern(rollerFinish(finish));
  useLayoutEffect(() => {
    const instance = createCord(root.current!);
    cord.current = instance;
    return () => {
      elastic(0);
      instance.stop();
      cancelAnimationFrame(animation.current);
      if (activeMotion.current && rollerAnimations.get(api) === activeMotion.current) rollerAnimations.delete(api);
      if (pull.current) movingRollers.delete(api);
    };
  }, [api]);
  useLayoutEffect(() => {
    const old = previous.current;
    const along = length - span / 2;
    const x = horizontal ? (edge === "left" ? along : -along) : 0;
    const y = horizontal ? across / 2 : edge === "top" ? along : -along;
    const dx = x * (Math.cos(frame.angle) - Math.cos(old.angle)) - y * (Math.sin(frame.angle) - Math.sin(old.angle));
    cord.current?.update(axis, hardware, length - old.length, dx);
    previous.current = { length, angle: frame.angle };
  }, [length, axis.x, axis.y, hardware, frame.angle, span, across, edge, horizontal]);

  function show(g: Pull, next: number) {
    next = Math.min(span, Math.max(0, next));
    if (g.length === next) return;
    let scene: readonly Element[] = api.getSceneElements();
    if (!g.mask && !g.cover) {
      scene = free
        ? prepareFreeCover(g.image, { discard: false })(scene)
        : prepareBoundCover(g.image, false)(scene);
    }
    const mask = scene.find((el) =>
      free ? el.id === image.id : el.customData?.imageId === image.id && el.customData.role === "image-cover",
    );
    if (!mask) return;
    const rect = rollerRect(edge, Math.max(next / span, Math.min(1, 1 / (span * zoom))));
    const updated = newElementWith(mask, {
      ...imageCoverRectToScene(frame, rect),
      customData: { ...mask.customData, coverRect: rect },
    });
    g.mask = updated;
    g.length = next;
    movingRollers.add(api);
    api.updateScene({
      elements: scene.map((el) => (el.id === mask.id ? updated : el)),
      captureUpdate: Capture.EVENTUALLY,
    });
  }

  function commit(g: Pull, cancel = false) {
    pull.current = null;
    animation.current = 0;
    movingRollers.delete(api);
    const mask = g.mask;
    if (!mask) return;
    const before = free ? [g.image] : [g.image, g.cover ?? newElementWith(mask, { isDeleted: true })];
    const scene = api.getSceneElements();
    const open = g.length * zoom <= 2;
    if (cancel || (open && !g.cover)) {
      api.updateScene({
        elements: scene.map((el) => before.find((old) => old.id === el.id) ?? el),
        captureUpdate: Capture.EVENTUALLY,
      });
      return;
    }
    const finalScene = !open
      ? scene
      : free
        ? prepareFreeCover(mask, { discard: false })(scene)
        : prepareReveal(g.image, mask, false)(scene);
    const selected = api.getAppState().selectedElementIds;
    const movedOn = Object.keys(selected).some(id => selected[id] && id !== image.id && id !== mask.id);
    commitCanvasGesture(api, before, finalScene, movedOn ? undefined : {
      selectedElementIds: {},
      selectedGroupIds: {},
    });
  }

  useLayoutEffect(() => {
    function cancel() {
      const g = pull.current;
      if (g && !animation.current) {
        root.current?.classList.remove("ready");
        elastic(0);
        cord.current?.release(0);
        commit(g, true);
      }
    }
    window.addEventListener("blur", cancel);
    return () => window.removeEventListener("blur", cancel);
  });
  function animate(g: Pull, to: number) {
    const from = g.length,
      start = performance.now();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => {
      cancelAnimationFrame(animation.current);
      if (rollerAnimations.get(api) === activeMotion.current) rollerAnimations.delete(api);
      activeMotion.current = undefined;
    };
    const finish = () => {
      if (pull.current !== g) return;
      stop();
      flushSync(() => {
        show(g, to);
        commit(g);
      });
    };
    activeMotion.current = { finish, stop };
    rollerAnimations.set(api, activeMotion.current);
    const step = (now: number) => {
      if (pull.current !== g) return;
      const p = reduced.matches ? 1 : rollerProgress(now - start);
      if (p === 1) return finish();
      show(g, from + (to - from) * p);
      animation.current = requestAnimationFrame(step);
    };
    animation.current = requestAnimationFrame(step);
  }

  function begin(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0 || (pull.current && !animation.current)) return;
    e.preventDefault();
    e.stopPropagation();
    activeMotion.current?.finish();
    const grip = (e.target as HTMLElement).closest(".roller-cord") ? cord.current!.grab() : null;
    e.currentTarget.setPointerCapture(e.pointerId);
    pull.current = {
      id: e.pointerId,
      image,
      cover,
      start: length,
      length,
      x: e.clientX,
      y: e.clientY,
      time: e.timeStamp,
      grip,
      canTug: !!grip && length > 0,
      ready: false,
      loadStart: 0,
      loadSide: 0,
    };
  }

  function move(e: PointerEvent) {
    const g = pull.current;
    if (!g || g.id !== e.pointerId || animation.current) return;
    const dx = (e.clientX - g.x) / zoom,
      dy = (e.clientY - g.y) / zoom;
    const down = axis.x * dx + axis.y * dy,
      side = axis.y * dx - axis.x * dy;
    if (!g.moved && Math.hypot(g.grip ? side : 0, down) * zoom < 3) return;
    g.moved = true;
    if (!g.grip) {
      elastic(26 * Math.tanh(Math.max(0, g.start + down - span) / 30));
      show(g, g.start + down);
      return;
    }
    const hx = g.grip.x + dx,
      hy = g.grip.y + dy;
    const { travel, taut } = cordTravel(axis, 36 * hardware, hx, hy, g.length - g.start);
    if (!taut) {
      g.loadStart = down;
      g.loadSide = side;
    }
    if (travel < -5 || (g.start < span && (travel > 48 || g.start + travel >= span))) g.canTug = false;
    if (!g.canTug || !taut || travel <= 3) g.ready = false;
    else if (travel >= 9 && down - g.loadStart > Math.abs(side - g.loadSide)) g.ready = true;
    const extra =
      g.start === span && g.canTug && taut
        ? 6 * (1 - Math.exp(-Math.max(0, travel) / 5)) +
          (g.ready ? 5 + 15 * Math.tanh(Math.max(0, travel - 9) / 33) : 0)
        : 26 * Math.tanh(Math.max(0, g.start + travel - span) / 30);
    root.current!.classList.toggle("ready", g.ready);
    elastic(extra);
    show(g, g.start + travel);
    const rail = g.length - g.start + extra;
    cord.current!.pull(hx - axis.x * rail, hy - axis.y * rail, Math.max(0.004, (e.timeStamp - g.time) / 1000));
    g.time = e.timeStamp;
  }
  function finishPull(e: PointerEvent, cancel = false) {
    const g = pull.current;
    if (!g || g.id !== e.pointerId || animation.current) return;
    if (!cancel && e.type === "pointerup") move(e);
    root.current!.classList.remove("ready");
    elastic(0);
    if (g.grip) {
      cord.current!.release(Math.max(0, e.timeStamp - g.time));
      if (!cancel && (!g.moved || g.ready)) return animate(g, g.start > 0 ? 0 : span);
    }
    commit(g, cancel);
  }
  return (
    <div
      className="image-roller"
      inert={!interactive}
      style={style}
      data-edge={edge}
      data-roller-owner={image.id}
      data-cover-id={cover?.id ?? image.id}
    >
      <div
        className="roller-body"
        style={
          {
            width: across,
            height: span,
            transform: "translate(-50%,-50%) rotate(" + turn + "rad) scale(" + zoom + ")",
            "--trim": material.trim,
            "--hardware": hardware,
            "--zoom": zoom,
            "--angle": turn + frame.angle + "rad",
          } as CSSProperties
        }
      >
        <div
          className="roller-shaft"
          style={{ bottom: "calc(100% + " + axle + "px)", height: 2 * axle }}
          tabIndex={-1}
          onPointerEnter={(e) => {
            const shaft = e.currentTarget;
            const button = shaft.querySelector("button")!;
            const board = shaft.closest(".cover-input")!.getBoundingClientRect();
            delete shaft.dataset.inset;
            const rect = button.getBoundingClientRect();
            if (
              rect.top < board.top ||
              rect.left < board.left ||
              rect.bottom > board.bottom ||
              rect.right > board.right
            )
              shaft.dataset.inset = "";
            if (e.pointerType === "mouse") shaft.dataset.hover = "";
          }}
          onPointerLeave={(e) => {
            delete e.currentTarget.dataset.hover;
          }}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) e.currentTarget.focus({ preventScroll: true });
          }}
        >
          <button
            aria-label={t("Abdeckung entfernen")}
            onPointerDown={() => {
              removing.current = true;
            }}
            onPointerCancel={() => {
              removing.current = false;
            }}
            onClick={(e) => {
              if (!e.detail || removing.current) toggle(image.id, { discard: true });
              removing.current = false;
            }}
          >
            −
          </button>
        </div>
        <div
          className="roller-rail"
          style={{ top: length }}
          onPointerDown={begin}
          onPointerMove={move}
          onPointerUp={(e) => finishPull(e)}
          onPointerCancel={(e) => finishPull(e, true)}
          onLostPointerCapture={(e) => finishPull(e, true)}
        >
          <div
            className="roller-cord"
            ref={root}
            style={{ left: horizontal ? (edge === "left" ? "0" : "100%") : "50%" }}
          >
            <svg width="1" height="1" aria-hidden="true">
              <g fill="none" strokeLinecap="round">
                <path stroke="#896337" strokeWidth={4.3 * hardware} />
                <path stroke="#c6a575" strokeWidth={3.3 * hardware} />
                <path stroke="#f4deb2" strokeWidth={2.8 * hardware} strokeDasharray="0.9 3.2" />
              </g>
              <circle r={3.7 * hardware} fill="var(--trim)" stroke="#bea16e" strokeWidth="1.5" />
            </svg>
            <button
              className="roller-pull"
              aria-label={cover ? t("Rollo einrollen") : t("Rollo ausrollen")}
              onClick={(e) => {
                if (!e.detail) toggle(image.id);
              }}
            >
              <span />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
