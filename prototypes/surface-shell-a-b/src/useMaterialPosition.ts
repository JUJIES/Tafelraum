import {useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject} from "react";
import {readBrowserCache, writeBrowserCache} from "./browser-cache";

const key = "tafelraum.material-panel.position.v1";
export type MaterialPosition = {x: number; y: number};
const dragThreshold = 4;

function readPosition(): MaterialPosition | undefined {
  try {
    const value = JSON.parse(readBrowserCache(key) ?? "null");
    if (Number.isFinite(value?.x) && Number.isFinite(value?.y)) return {x: value.x, y: value.y};
  } catch { /* Use the automatic layout for invalid preferences. */ }
}

export function useMaterialPosition(panel: RefObject<HTMLElement | null>, openLessonId?: string) {
  const [position, setPosition] = useState(readPosition);
  const drag = useRef<{
    id: number;
    pointer: MaterialPosition;
    origin: MaterialPosition;
    before?: MaterialPosition;
    moved: boolean;
  } | null>(null);

  useLayoutEffect(() => {
    // Switching lessons or closing can remove the pointer-capture target.
    const canceled = drag.current;
    if (!canceled) return;
    drag.current = null;
    setPosition(canceled.before);
  }, [openLessonId]);

  function move(x: number, y: number, save: boolean) {
    const point = {x: Math.max(8, Math.round(x)), y: Math.max(8, Math.round(y))};
    setPosition(point);
    if (save) writeBrowserCache(key, JSON.stringify(point));
  }

  function pointer(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const dx = event.clientX - current.pointer.x;
    const dy = event.clientY - current.pointer.y;
    const end = event.type === "pointerup";
    if (end) drag.current = null;
    if (!current.moved && Math.hypot(dx, dy) < dragThreshold) return;
    current.moved = true;
    if (end && !dx && !dy) {
      setPosition(current.before);
      return;
    }
    move(current.origin.x + dx, current.origin.y + dy, end);
  }

  return {
    position,
    handle: {
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        const node = panel.current;
        if (!node || drag.current || event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          id: event.pointerId,
          pointer: {x: event.clientX, y: event.clientY},
          origin: {x: node.offsetLeft, y: node.offsetTop},
          before: position,
          moved: false,
        };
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
        move(dx ? node.offsetLeft + dx : position?.x ?? node.offsetLeft,
          dy ? node.offsetTop + dy : position?.y ?? node.offsetTop, true);
      },
      onDoubleClick() {
        setPosition(undefined);
        writeBrowserCache(key, null);
      },
    },
  };
}
