import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { GripVertical } from "lucide-react";
import { waitForPanelMotion } from "./panel-motion";
import { writeBrowserCache } from "./browser-cache";
import { t } from "./i18n";
import { previewDock, type DockBounds, type ToolbarPosition } from "./toolbar-docking";
import "./toolbar-motion.css";

type Drag = {
  id: number;
  x: number;
  y: number;
  bounds: DockBounds;
  origin: ToolbarPosition;
  side: ToolbarPosition;
  scroll: [number, number];
  moving?: boolean;
  timer?: number;
};

const arrows: Partial<Record<string, ToolbarPosition>> = {
  ArrowUp: "top", ArrowRight: "right", ArrowDown: "bottom", ArrowLeft: "left",
};
const sides: ToolbarPosition[] = ["top", "right", "bottom", "left"];
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Retain only the painted glyphs. The live controls, pointer capture and focus
// stay on the original buttons throughout a transfer.
function leaveEdge(dock: HTMLElement, side: ToolbarPosition) {
  const box = dock.getBoundingClientRect();
  const layer = document.createElement("div");
  layer.className = "dock-departure";
  layer.inert = true;
  layer.setAttribute("aria-hidden", "true");
  layer.dataset.side = side;
  Object.assign(layer.style, { left: box.left + "px", top: box.top + "px",
    width: box.width + "px", height: box.height + "px" });
  const strip = dock.querySelector(".toolbar-items")!.getBoundingClientRect();
  for (const button of dock.querySelectorAll<HTMLButtonElement>(":scope > button, .toolbar-items button")) {
    const glyph = button.firstElementChild;
    const rect = button.getBoundingClientRect();
    if (!glyph || !rect.width || (button.parentElement !== dock &&
      (rect.left < strip.left - 1 || rect.top < strip.top - 1 ||
       rect.right > strip.right + 1 || rect.bottom > strip.bottom + 1))) continue;
    const paint = document.createElement("span");
    const style = getComputedStyle(button);
    Object.assign(paint.style, { left: rect.left - box.left + "px", top: rect.top - box.top + "px",
      color: style.color, backgroundColor: style.backgroundColor, opacity: style.opacity });
    const copy = glyph.cloneNode(true) as SVGElement | HTMLElement;
    const icon = getComputedStyle(glyph);
    Object.assign(copy.style, {width: icon.width, height: icon.height, transform: icon.transform});
    paint.append(copy);
    layer.append(paint);
  }
  // The marker is a sibling of the tools. Freeze its painted bounds before
  // the live marker changes axis, including during a selection animation.
  const marker = dock.querySelector(".tool-indicator")?.getBoundingClientRect();
  if (marker?.width && marker.left >= strip.left && marker.right <= strip.right &&
      marker.top >= strip.top && marker.bottom <= strip.bottom) {
    const paint = document.createElement("span");
    paint.className = "departing-indicator";
    Object.assign(paint.style, { left: marker.left - box.left + "px", top: marker.top - box.top + "px",
      width: marker.width + "px", height: marker.height + "px" });
    layer.append(paint);
  }
  dock.after(layer);
  const exit = layer.animate([{opacity: getComputedStyle(dock).opacity}, {opacity: 0, transform: "var(--depart)"}],
    {duration: 185, easing: "cubic-bezier(.32,.08,.2,1)", fill: "forwards"});
  exit.onfinish = exit.oncancel = () => layer.remove();
  return layer;
}

export function useToolbarDock(initial: () => ToolbarPosition, visible: boolean, closeOptions: () => void,
    workspace: RefObject<HTMLElement | null>, dock: RefObject<HTMLElement | null>,
    grip: RefObject<HTMLButtonElement | null>, strip: RefObject<HTMLDivElement | null>) {
  const [toolbar, setToolbar] = useState(initial);
  const initialSide = useRef(toolbar);
  useLayoutEffect(() => { writeBrowserCache("surface-lab-toolbar", initialSide.current); }, []);
  const [dragPoint, setDragPoint] = useState<ToolbarPosition | null>(null);
  const [menu, setMenu] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const hint = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const displayed = useRef(toolbar);
  const restore = useRef<[number, number] | null>(null);
  const arrival = useRef<Animation | null>(null);
  const departing = useRef<HTMLElement | null>(null);
  const ignoreClick = useRef(false);
  const labels = {top: t("Oben"), right: t("Rechts"), bottom: t("Unten"), left: t("Links")};

  function move(side: ToolbarPosition, commit = false) {
    if (displayed.current !== side) {
      departing.current?.remove();
      if (dock.current && !reduced()) {
        const board = workspace.current;
        // The departure measurement also establishes the current edge on
        // the expanded bitmap. A reversal keeps the live translations.
        // An archive slide already owns the engine's translate property.
        if (board && !board.hasAttribute("data-docking") && !board.closest("[data-sliding-archive]")
            && CSS.supports("width", "round(nearest, 9.5px, 1px)")) {
          board.dataset.docking = "prepare";
        }
        departing.current = leaveEdge(dock.current, displayed.current);
        if (board?.hasAttribute("data-docking")) board.dataset.docking = side;
      }
      displayed.current = side;
      setToolbar(side);
    }
    if (commit) writeBrowserCache("surface-lab-toolbar", side);
  }

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.toolbar = toolbar;
    const node = dock.current;
    if (!node || reduced() || !departing.current) return;
    const entry = node.animate([{opacity: 0, transform: "var(--arrive)"}, {opacity: 1, transform: "none"}],
      {duration: 280, easing: "cubic-bezier(.32,.08,.2,1)"});
    arrival.current = entry;
    return () => {
      entry.cancel();
      arrival.current = null;
    };
  }, [toolbar, dock]);

  useLayoutEffect(() => {
    const entry = arrival.current;
    if (entry?.playState !== "running") return;
    // The arrival still owns opacity. Reverse from the displayed frame
    // within the normal 100 ms fold fade, or resume on immediate recall.
    entry.updatePlaybackRate(visible ? 1 : -Math.max(1, Number(entry.currentTime) / 100));
  }, [visible]);

  useLayoutEffect(() => {
    const board = workspace.current;
    if (!board?.hasAttribute("data-docking")) return;
    const controller = new AbortController();
    const frame = requestAnimationFrame(async () => {
      await waitForPanelMotion(board, controller.signal);
      // A preview can already be queued while React is committing the previous side.
      if (!controller.signal.aborted && board.dataset.docking === toolbar) delete board.dataset.docking;
    });
    return () => {
      cancelAnimationFrame(frame);
      controller.abort();
    };
  }, [toolbar, workspace]);

  useLayoutEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e.target instanceof Node && !grip.current?.contains(e.target) && !panel.current?.contains(e.target)) setMenu(false);
    };
    panel.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({preventScroll: true});
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("focusin", close);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("focusin", close);
    };
  }, [menu, grip]);

  function finish(commit: boolean) {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    clearTimeout(current.timer);
    if (current.moving) {
      if (!commit && current.origin !== displayed.current) restore.current = current.scroll;
      move(commit ? current.side : current.origin, commit);
      setDragPoint(null);
    }
    if (grip.current?.hasPointerCapture(current.id)) grip.current.releasePointerCapture(current.id);
  }

  function preview(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || event.pointerId !== current.id) return;
    const {clientX: x, clientY: y} = event;
    if (!current.moving && Math.hypot(x - current.x, y - current.y) < 4) return;
    current.moving = ignoreClick.current = true;
    setMenu(false);
    const side = previewDock(x, y, current.bounds, displayed.current, current.side);
    if (current.side !== side) {
      clearTimeout(current.timer);
      current.side = side;
      if (side !== displayed.current) current.timer = window.setTimeout(() => move(side), 90);
    }
    setDragPoint(side);
    const {left, top, right, bottom} = current.bounds;
    if (hint.current) {
      hint.current.style.left = Math.max(left + 66, Math.min(right - 166, x + (side === "right" ? -118 : 18))) + "px";
      hint.current.style.top = Math.max(top + 66, Math.min(bottom - 110, y + (side === "top" ? 18 : -54))) + "px";
    }
  }

  useLayoutEffect(() => {
    const cancel = () => { finish(false); setMenu(false); };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || (!drag.current && !panel.current)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
      grip.current?.focus({preventScroll: true});
    };
    window.addEventListener("blur", cancel);
    window.addEventListener("resize", cancel);
    window.addEventListener("keydown", escape, true);
    return () => {
      clearTimeout(drag.current?.timer);
      departing.current?.remove();
      window.removeEventListener("blur", cancel);
      window.removeEventListener("resize", cancel);
      window.removeEventListener("keydown", escape, true);
    };
  }, [grip]);

  function choose(side: ToolbarPosition) {
    closeOptions();
    setMenu(false);
    move(side, true);
    grip.current?.focus({preventScroll: true});
  }
  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || drag.current || !workspace.current || !strip.current) return;
    event.preventDefault();
    closeOptions();
    const rect = workspace.current.getBoundingClientRect();
    const bounds = {left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom};
    if (dock.current) bounds[toolbar] = dock.current.getBoundingClientRect()[toolbar];
    ignoreClick.current = false;
    drag.current = {id: event.pointerId, x: event.clientX, y: event.clientY, bounds, origin: toolbar, side: toolbar,
      scroll: [strip.current.scrollLeft, strip.current.scrollTop]};
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const side = arrows[event.key];
    if (!side || drag.current) return;
    event.preventDefault();
    choose(side);
  }
  function cancelPointer(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerId === drag.current?.id) finish(false);
  }
  const gripHandlers = {
    onPointerDown, onKeyDown, onPointerMove: preview, onPointerCancel: cancelPointer, onLostPointerCapture: cancelPointer,
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      if (drag.current?.id !== event.pointerId) return;
      preview(event);
      finish(true);
    },
    onClick(event: {detail: number}) {
      if (!ignoreClick.current || !event.detail) setMenu(open => !open);
      ignoreClick.current = false;
    },
  };
  const chooser = menu && <div className="dock-menu" ref={panel} role="group" aria-label={t("Position")}
    onKeyDown={event => {
      if (!arrows[event.key]) return;
      event.preventDefault();
      const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
      const direction = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
      buttons[(buttons.indexOf(event.target as HTMLButtonElement) + direction + buttons.length) % buttons.length].focus();
    }}>
    {sides.map(side => <button key={side} type="button" aria-pressed={toolbar === side}
      onClick={() => choose(side)}>{labels[side]}</button>)}
  </div>;
  const previewLabel = <div ref={hint} className="dock-hint" hidden={!dragPoint} aria-hidden="true">
    <GripVertical size={17}/>{dragPoint && labels[dragPoint]}
  </div>;
  return { toolbar, dragPoint, gripHandlers, chooser, menu, closeMenu: () => setMenu(false), previewLabel, restore };
}
