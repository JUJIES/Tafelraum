import { rollerGroups } from "./roller-groups";
import { CaptureUpdateAction as Capture, newElementWith, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement as Element } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { applyMaterialBundleMove } from "./apply-material-bundle-move";
import { extendMaterialDragSelection, getMaterialMoveSelection } from "./material-bundle-drag";
import { recallImageCover, rememberImageCover } from "./image-cover";
import { rollerColors, type RollerFinish } from "./roller-material";
import { movingRollers } from "./roller-motion";
import { rollerSurfaces } from "./roller-render";

const doubleTap = 450;
type Drag = {
  id: number;
  owner: Element;
  x: number;
  y: number;
  shift: boolean;
  moved: boolean;
  startPointer: { x: number; y: number };
  startElements: readonly Element[];
};

// Editing the fabric is local to the teacher. Promote IDs to a real canvas
// selection only for object operations, never by passing a click through HTML.
export function useRollerSelection(api: ExcalidrawImperativeAPI, active: boolean) {
  const [edited, edit] = useState<string[]>([]);
  const [scale, resize] = useState<string | null>(null);
  const [palette, show] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function closePalette() {
    clearTimeout(timer.current);
    if (palette) show(false);
  }
  const last = useRef<{ id: string; x: number; y: number; time: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const scene = api.getSceneElements();
  const native = api.getAppState().selectedElementIds;
  function cancel() {
    const g = drag.current;
    drag.current = null;
    if (g?.startElements.length) {
      movingRollers.delete(api);
      applyMaterialBundleMove(api, g, "cancel", { clientX: g.x, clientY: g.y });
    }
  }
  function clear() {
    last.current = null;
    edit((previous) => (previous.length ? [] : previous));
    resize(null);
  }
  function select(ids: string[], extend = false) {
    const state = api.getAppState(),
      elements = api.getSceneElements();
    const selectedElementIds = { ...(extend ? state.selectedElementIds : {}) };
    const selectedGroupIds = { ...(extend ? state.selectedGroupIds : {}) };
    for (const id of ids) {
      const target = elements.find((el) => el.id === id);
      if (!target || target.locked) continue;
      const bundle = getMaterialMoveSelection<Element>(elements, target);
      const group=rollerGroups(elements).get(id);
      if(group){
        bundle.members=[...new Set([...bundle.members,...group.members])];
        bundle.selectedGroupIds[group.id]=true;
      }
      const remove = extend && state.selectedElementIds[id];
      for (const member of bundle.members) {
        if (member.type === "text" && member.containerId) continue;
        if (remove) delete selectedElementIds[member.id];
        else selectedElementIds[member.id] = true;
      }
      for (const group of Object.keys(bundle.selectedGroupIds)) {
        if (remove) delete selectedGroupIds[group];
        else selectedGroupIds[group] = true;
      }
    }
    api.updateScene({
      appState: { selectedElementIds, selectedGroupIds, editingGroupId: null, selectedLinearElement: null },
      captureUpdate: Capture.NEVER,
    });
  }
  useLayoutEffect(() => {
    closePalette();
    if (edited.length !== 1) return;
    timer.current = setTimeout(() => {
      if (!drag.current) show(true);
    }, doubleTap);
    return () => clearTimeout(timer.current);
  }, [edited]);
  useLayoutEffect(() => {
    if (!active) {
      cancel();
      clear();
      return;
    }
    function outside(e: globalThis.PointerEvent) {
      if (e.target instanceof HTMLElement || e.target instanceof SVGElement) {
        if (e.target.closest(".roller-area,.roller-shaft,.roller-corners,.roller-options,.cover-tool")) return;
      }
      if (e.shiftKey && edited.length) flushSync(() => select(edited));
      clear();
    }
    window.addEventListener("pointerdown", outside, true);
    return () => window.removeEventListener("pointerdown", outside, true);
  }, [active, edited, api]);
  useLayoutEffect(() => {
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      if (drag.current?.startElements.length) movingRollers.delete(api);
    };
  }, [api]);
  useLayoutEffect(() => {
    if ((edited.length || scale) && !drag.current) {
      const ids = scale ? [scale] : edited;
      if (
        Object.values(native).some(Boolean) ||
        ids.some(
          (id) =>
            !scene.some(
              (e) =>
                (e.id === id && (e.customData?.roller === 1 || recallImageCover(e)?.roller)) ||
                (e.customData?.imageId === id && e.customData.roller === 1),
            ),
        )
      )
        clear();
    }
    const nodes = rollerSurfaces.get(api);
    if (!nodes) return;
    for (const [key, node] of nodes)
      if (key.startsWith("roller:")) {
        const id = key.slice(7);
        node.toggleAttribute(
          "data-roller-picked",
          active &&
            (edited.includes(id) ||
              scale === id ||
              (!!native[id] && !!scene.find((e) => e.id === id)?.customData?.freeFrame)),
        );
      }
  });
  function begin(e: PointerEvent, owner: Element) {
    if (!active || !e.isPrimary || e.button !== 0 || drag.current) return;
    e.preventDefault();
    e.stopPropagation();
    if(e.isTrusted)e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id: e.pointerId,
      owner,
      x: e.clientX,
      y: e.clientY,
      shift: e.shiftKey,
      moved: false,
      startPointer: viewportCoordsToSceneCoords(e, api.getAppState()),
      startElements: [],
    };
  }
  function move(e: PointerEvent) {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return false;
    if (!g.moved) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return true;
      g.moved = true;
      last.current = null;
      const owner = g.owner;
      const together = edited.length > 1 && edited.includes(owner.id);
      if (g.shift || owner.locked || (!native[owner.id] && !owner.customData?.freeFrame && !together)) return true;
      if (!native[owner.id] && !together) {
        // A free sheet can move without entering native transform mode.
        if (Object.values(native).some(Boolean)) select([]);
        resize(null);
        edit([owner.id]);
      } else {
        if (together) flushSync(() => select(edited));
        clear();
      }
      const bundle = getMaterialMoveSelection(scene, owner);
      const ids = new Set(bundle.members.map((m) => m.id));
      bundle.members = scene.filter(
        (el) => ids.has(el.id) || (el.type === "text" && el.containerId && ids.has(el.containerId)),
      );
      g.startElements = extendMaterialDragSelection(scene, owner, bundle, api.getAppState()).members;
      movingRollers.add(api);
    }
    if (g.startElements.length) applyMaterialBundleMove(api, g, "move", e);
    return true;
  }
  function end(e: PointerEvent, cancel = false) {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return false;
    if (!cancel && !g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) >= 5) move(e);
    drag.current = null;
    if (g.startElements.length) {
      closePalette();
      movingRollers.delete(api);
      applyMaterialBundleMove(api, g, cancel ? "cancel" : "end", e);
    } else if (!cancel && !g.moved) {
      const id = g.owner.id,
        prev = last.current;
      if (
        !g.shift &&
        prev?.id === id &&
        e.timeStamp - prev.time < doubleTap &&
        Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 14
      ) {
        clear();
        if (g.owner.customData?.freeFrame) {
          if (!g.owner.locked) resize(id);
        } else select([id]);
      } else {
        last.current = g.shift ? null : { id, x: e.clientX, y: e.clientY, time: e.timeStamp };
        choose(id, g.shift);
      }
    }
    return true;
  }
  function choose(id: string, shift: boolean) {
    resize(null);
    if (shift && Object.values(native).some(Boolean)) select([id], true);
    else {
      if (Object.values(native).some(Boolean)) select([]);
      edit(shift ? (edited.includes(id) ? edited.filter((k) => k !== id) : [...edited, id]) : [id]);
    }
  }
  function restyle(id: string, finish: RollerFinish) {
    const elements = api.getSceneElementsIncludingDeleted().map((el) => {
      if (el.isDeleted) return el;
      const data = el.customData;
      if (data?.roller === 1 && (el.id === id || data.imageId === id))
        return newElementWith(el, {
          customData: { ...data, finish },
          ...(data.role === "image-cover" ? { backgroundColor: rollerColors[finish.color] } : {}),
        });
      const memory = el.id === id && recallImageCover(el);
      return memory && memory.roller
        ? newElementWith(el, {
            customData: rememberImageCover(data, memory.rect, memory.edge, memory.closedRect, 1, finish),
          })
        : el;
    });
    api.updateScene({ elements, captureUpdate: Capture.IMMEDIATELY });
  }
  return { choose, edited, scale, palette, closePalette, clear, begin, move, end, restyle, cancel };
}
