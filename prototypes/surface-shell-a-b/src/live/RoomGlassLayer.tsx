import { useLayoutEffect, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { PublicElement } from "../../../../shared/live-canvas/protocol";
import { coverSurface, pigmentSceneKey } from "../canvas/canvas-cover-scene";
import { pigmentDuration } from "../canvas/pigment-renderer";
import { glassTintOpacity, type ImageCoverRect } from "../canvas/image-cover";
import { FrostedCover } from "../canvas/FrostedCover";

export function restoreRoomGlass(
  wire: readonly (PublicElement & { roomGlass?: boolean; roomPigment?: ImageCoverRect })[],
  elements: ExcalidrawElement[],
) {
  const ids = new Map(wire.filter(e => e.roomGlass).map(e => [e.id, e.roomPigment]));
  if (!ids.size) return elements;
  return elements.map(e => ids.has(e.id)
    ? { ...e, opacity: glassTintOpacity, customData: { roomGlass: true, roomPigment: ids.get(e.id) } } : e);
}

function glassFrame(element: ExcalidrawElement, api: ExcalidrawImperativeAPI, reveal = false) {
  const { zoom, scrollX, scrollY } = api.getAppState();
  const surface = coverSurface(element);
  return {
    pigment: element.customData?.roomPigment ? {sceneKey:pigmentSceneKey(surface),angle:element.angle,rect:element.customData.roomPigment as ImageCoverRect} : undefined,
    id: element.id, geometry: surface.geometry, angle: element.angle, reveal,
    left: (surface.x + scrollX) * zoom.value, top: (surface.y + scrollY) * zoom.value,
    width: surface.width * zoom.value, height: surface.height * zoom.value,
  };
}

export function RoomGlassLayer({ api }: { api: ExcalidrawImperativeAPI }) {
  const [frames, setFrames] = useState<ReturnType<typeof glassFrame>[]>([]);
  useLayoutEffect(() => {
    let previous: readonly ExcalidrawElement[] = [];
    let glass: readonly ExcalidrawElement[] = [];
    let leaving: ExcalidrawElement | undefined;
    let timer: number | undefined;
    const sync = () => {
      const current = api.getSceneElements();
      if (current !== previous) {
        // Only dissolve a removed cover. A finish switch, new clip or deleted
        // material must never leave a ghost over the replacement content.
        if (glass.length && previous.length === current.length + 1) {
          const ids = new Set(current.map(e => e.id));
          const removed = glass.find(e => !ids.has(e.id));
          if (removed && previous.every(e => e === removed || ids.has(e.id))
            && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            leaving = removed;
            window.clearTimeout(timer);
            timer = window.setTimeout(() => { leaving = undefined; sync(); }, removed.customData?.roomPigment ? pigmentDuration.reveal : 510);
          }
        }
        if (leaving && current.some(e => e.id === leaving?.id)) leaving = undefined;
        previous = current;
        glass = current.filter(e => e.customData?.roomGlass);
      }
      const next = glass.map(e => glassFrame(e, api));
      if (leaving) next.push(glassFrame(leaving, api, true));
      setFrames(old => old.length || next.length ? next : old);
    };
    sync();
    const unsubscribe = api.onChange(sync);
    return () => { unsubscribe(); window.clearTimeout(timer); };
  }, [api]);
  return <>{frames.map(frame => <FrostedCover pigment={frame.pigment} key={frame.id} geometry={frame.geometry}
    transition={frame.reveal ? "reveal" : undefined} width={frame.width} height={frame.height}
    style={{ left: frame.left, top: frame.top, zIndex: 4, transform: `rotate(${frame.angle}rad)` }} />)}</>;
}
