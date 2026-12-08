import {useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject} from "react";
import {readBrowserCache, writeBrowserCache} from "./browser-cache";

const key = "tafelraum.material-panel.position.v1";
type Point = {x: number; y: number};

function readPosition(): Point | undefined {
  try {
    const value = JSON.parse(readBrowserCache(key) ?? "null");
    if (Number.isFinite(value?.x) && Number.isFinite(value?.y)) return {x: value.x, y: value.y};
  } catch { /* Use the automatic layout for invalid preferences. */ }
}

export function useMaterialPosition(panel: RefObject<HTMLElement | null>) {
  const [position, setPosition] = useState(readPosition);
  const drag = useRef<{id: number; dx: number; dy: number; before?: Point} | null>(null);

  function move(x: number, y: number, save: boolean) {
    const node = panel.current;
    const board = node?.offsetParent;
    if (!node || !board) return;
    const point = {
      x: Math.max(8, Math.min(Math.round(x), board.clientWidth - node.offsetWidth - 8)),
      y: Math.max(8, Math.min(Math.round(y), board.clientHeight - node.offsetHeight - 8)),
    };
    setPosition(point);
    if (save) writeBrowserCache(key, JSON.stringify(point));
  }

  function pointer(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const end = event.type === "pointerup";
    if (end) drag.current = null;
    move(event.clientX - current.dx, event.clientY - current.dy, end);
  }

  return {
    style: position && {
      left: `clamp(8px, ${position.x}px, 100% - var(--material-width) - 8px)`,
      top: `clamp(8px, ${position.y}px, 100% - var(--material-height) - 8px)`,
      zIndex: 32, right: "auto", height: "var(--material-height)", transitionProperty: "opacity, transform",
    },
    handle: {
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        const node = panel.current;
        if (!node || drag.current || event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {id: event.pointerId, dx: event.clientX - node.offsetLeft, dy: event.clientY - node.offsetTop, before: position};
      },
      onPointerMove: pointer,
      onPointerUp: pointer,
      onLostPointerCapture(event: PointerEvent<HTMLButtonElement>) {
        if (drag.current?.id !== event.pointerId) return;
        setPosition(drag.current.before);
        drag.current = null;
      },
      onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
        const node = panel.current;
        if (!node || drag.current) return;
        const step = event.shiftKey ? 40 : 10;
        const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
        const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
        if (!dx && !dy) return;
        event.preventDefault();
        event.stopPropagation();
        move(node.offsetLeft + dx, node.offsetTop + dy, true);
      },
      onDoubleClick() {
        setPosition(undefined);
        writeBrowserCache(key, null);
      },
    },
  };
}
