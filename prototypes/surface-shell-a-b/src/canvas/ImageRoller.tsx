import { useRef, type CSSProperties, type PointerEvent } from "react";
import { CaptureUpdateAction as Capture, newElementWith, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement as Element } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { t } from "../i18n";
import { prepareBoundCover, prepareReveal } from "./canvas-cover-changes";
import { commitCanvasGesture } from "./commit-canvas-gesture";
import { imageCoverRectToScene, imagePointToNormalized, rollerRect, type ImageCoverEdge } from "./image-cover";
import type { ToggleCanvasCover } from "./useCanvasCovers";

type Pull = {
  id: number;
  start: number;
  image: Element;
  cover: Element | null;
  mask?: Element;
  length: number;
  moved?: boolean;
};

export function ImageRoller({ api, image, cover, edge, style, toggle }: {
  api: ExcalidrawImperativeAPI;
  image: Element;
  cover: Element | null;
  edge: ImageCoverEdge;
  style: CSSProperties;
  toggle: ToggleCanvasCover;
}) {
  const removing = useRef(false);
  const pull = useRef<Pull | null>(null);
  const vertical = edge === "top" || edge === "bottom";
  const reverse = edge === "right" || edge === "bottom";
  const zoom = api.getAppState().zoom.value;
  const length = cover ? (vertical ? cover.height / image.height : cover.width / image.width) : 0;
  const offset = (reverse ? 1 - length : length) * 100 + "%";
  function axis(e: PointerEvent) {
    const p = imagePointToNormalized(image, viewportCoordsToSceneCoords(e, api.getAppState()));
    return (vertical ? p.y : p.x) * (reverse ? -1 : 1);
  }
  function move(e: PointerEvent) {
    const g = pull.current;
    if (!g || g.id !== e.pointerId) return;
    const delta = axis(e) - g.start;
    const span = (vertical ? image.height : image.width) * zoom;
    if (!g.moved && Math.abs(delta) * span < 4) return;
    g.moved = true;
    const next = Math.min(1, Math.max(0, g.length + delta));
    if (next === length) return;
    let scene: readonly Element[] = api.getSceneElements();
    if (!g.mask && !g.cover) scene = prepareBoundCover(g.image, false).apply(scene);
    const mask = scene.find(el => el.customData?.imageId === image.id && el.customData.role === "image-cover");
    if (!mask) return;
    // Keep a nonempty native rectangle until release, including a reversal at the stop.
    const rect = rollerRect(edge, Math.max(next, Math.min(1, 1 / span)));
    const updated = newElementWith(mask, { ...imageCoverRectToScene(g.image, rect), customData: { ...mask.customData, coverRect: rect } });
    g.mask = updated;
    api.updateScene({ elements: scene.map(el => el.id === mask.id ? updated : el), captureUpdate: Capture.EVENTUALLY });
  }
  function finish(e: PointerEvent, cancel = false) {
    const g = pull.current;
    if (!g || g.id !== e.pointerId) return;
    if (!cancel) move(e);
    pull.current = null;
    const mask = g.mask;
    if (!mask) {
      if (!cancel && !g.moved) toggle(image.id);
      return;
    }
    const before = [g.image, g.cover ?? newElementWith(mask, { isDeleted: true })];
    const scene = api.getSceneElements();
    if (cancel) {
      api.updateScene({ elements: scene.map(el => before.find(old => old.id === el.id) ?? el), captureUpdate: Capture.EVENTUALLY });
      return;
    }
    const open = (vertical ? mask.height : mask.width) * zoom <= 2;
    commitCanvasGesture(api, before, open ? prepareReveal(g.image, mask, false).apply(scene) : scene,
      { selectedElementIds: {}, selectedGroupIds: {} });
  }
  return <div className="image-roller" style={{ ...style, "--zoom": zoom, "--gravity": -image.angle + "rad" } as CSSProperties}
    data-edge={edge} data-cover-id={cover?.id ?? image.id}>
    <div className="roller-shaft" tabIndex={-1}
      onPointerEnter={e => { if (e.pointerType === "mouse") e.currentTarget.dataset.hover = ""; }}
      onPointerLeave={e => { delete e.currentTarget.dataset.hover; }}
      onPointerDown={e => { if (e.target === e.currentTarget) e.currentTarget.focus({ preventScroll: true }); }}>
      <button aria-label={t("Abdeckung entfernen")} onPointerDown={() => { removing.current = true; }}
        onPointerCancel={() => { removing.current = false; }}
        onClick={e => {
          // A touch-generated click can land on the newly mounted shaft.
          if (!e.detail || removing.current) toggle(image.id, { discard: true });
          removing.current = false;
        }}>−</button>
    </div>
    <div className="roller-rail" style={vertical ? { top: offset } : { left: offset }}>
      <button className="roller-pull" aria-label={cover ? t("Aufdecken") : t("Abdecken")}
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0 || pull.current) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          pull.current = { id: e.pointerId, start: axis(e), image, cover, length };
        }}
        onPointerMove={move} onPointerUp={e => finish(e)} onPointerCancel={e => finish(e, true)}
        onLostPointerCapture={e => finish(e, true)} onClick={e => { if (!e.detail) toggle(image.id); }} />
    </div>
  </div>;
}
