import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { finishMarker, markerOpacity, sweepMarker, type MarkerCheckpoint, type MarkerCursor,
  type MarkerPoint, type markerGeometry } from "./marker-stroke";

type Geometry = ReturnType<typeof markerGeometry>;
type Reply = {checkpoint: MarkerCheckpoint; geometry: Geometry};
type Camera = {scrollX: number; scrollY: number; zoom: {value: number}};

// A single opaque coverage mask, composited at marker opacity once. Keep
// the settled pixels separately so moving the last half-segment can also
// *remove* pixels. Only blit the changed rectangle around the nib.
function createMask(target: HTMLElement, color: string, width: number) {
  const canvas = document.createElement("canvas");
  const backing = document.createElement("canvas");
  const view = canvas.getContext("2d"), base = backing.getContext("2d");
  if (!view || !base) return;
  canvas.className = "marker-preview";
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;z-index:7;pointer-events:none";
  canvas.style.opacity = String(markerOpacity / 100);
  canvas.setAttribute("aria-hidden", "true");
  let cursor: MarkerCursor | undefined;
  let transform = "";
  let previous: number[] = [];
  return {
    remove() { canvas.remove(); },
    paint(points: readonly MarkerPoint[], tip: MarkerPoint, camera: Camera, straight: boolean) {
      const ratio = window.devicePixelRatio || 1, scale = ratio * camera.zoom.value;
      const w = Math.round(target.clientWidth * ratio), h = Math.round(target.clientHeight * ratio);
      const tx = camera.scrollX * scale, ty = camera.scrollY * scale;
      const key = [w,h,scale,tx,ty,straight].join("/");
      if (!cursor || transform !== key || straight) {
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = backing.width = w;
          canvas.height = backing.height = h;
        }
        base.resetTransform();
        base.clearRect(0, 0, w, h);
        cursor = {nextCenter: 1, stableLast: points[0], stableAngle: 0};
        previous = [0, 0, w, h];
        transform = key;
      }
      const {newFaces, tailFaces} = sweepMarker(cursor, straight ? [points[0], tip] : points, width, tip);
      const dirty = previous;
      const fill = (ctx: CanvasRenderingContext2D, faces: typeof newFaces, bounds: number[]) => {
        if (!faces.length) return;
        ctx.setTransform(scale, 0, 0, scale, tx, ty);
        ctx.fillStyle = color;
        ctx.beginPath();
        for (const [ring] of faces) {
          ctx.moveTo(...ring[0]);
          for (const [x,y] of ring) {
            ctx.lineTo(x,y);
            const px = x * scale + tx, py = y * scale + ty;
            bounds[0] = Math.min(bounds[0], Math.floor(px)-1);
            bounds[1] = Math.min(bounds[1], Math.floor(py)-1);
            bounds[2] = Math.max(bounds[2], Math.ceil(px)+1);
            bounds[3] = Math.max(bounds[3], Math.ceil(py)+1);
          }
          ctx.closePath();
        }
        ctx.fill();
      };
      fill(base, newFaces, dirty);
      view.resetTransform();
      const x = Math.max(0, dirty[0]), y = Math.max(0, dirty[1]);
      const dx = Math.min(w, dirty[2])-x, dy = Math.min(h, dirty[3])-y;
      if (dx > 0 && dy > 0) {
        view.clearRect(x,y,dx,dy);
        view.drawImage(backing,x,y,dx,dy,x,y,dx,dy);
      }
      previous = [w,h,0,0];
      fill(view, tailFaces, previous);
      if (!canvas.isConnected) target.append(canvas);
    },
  };
}

export function startMarkerPreview(api: ExcalidrawImperativeAPI, target: HTMLElement, color: string, width: number,
  points: readonly MarkerPoint[], publish: (geometry: Geometry) => void, onFailure: () => void) {
  const mask = createMask(target, color, width);
  if (!mask) return;
  let worker: Worker;
  try {
    worker = new Worker(new URL("./marker-preview.worker.ts", import.meta.url), {type: "module"});
  } catch { return; }
  let sent = 0, busy = false, stopped = false;
  let straight = false, active = false;
  let nextSend = 0, timer: number | undefined;
  const repaint = () => {
    if (active && !stopped) mask.paint(points, latest, api.getAppState(), straight);
  };
  const unsubscribe = api.onScrollChange(repaint);
  const resize = new ResizeObserver(repaint);
  resize.observe(target);
  let latest: MarkerPoint, sentTip: MarkerPoint | undefined, preparedTip: MarkerPoint | undefined;
  let prepared: Reply | undefined;
  // Bound the queue to one request. A slower worker skips intermediate
  // previews, never input samples. Release always uses the current tip.
  function send() {
    if (busy || stopped || timer !== undefined || sentTip === latest) return;
    // Match the Room ink cadence without throttling the local mask.
    const now = performance.now();
    if (now < nextSend) {
      timer = window.setTimeout(() => { timer = undefined; send(); }, Math.ceil(nextSend - now));
      return;
    }
    nextSend = now + 34;
    busy = true;
    sentTip = latest;
    worker.postMessage({added: points.slice(sent), width, tip: latest});
    sent = points.length;
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    worker.terminate();
    unsubscribe();
    resize.disconnect();
    mask!.remove();
  }
  function fail(event: Event) {
    event.preventDefault();
    if (stopped) return;
    stop();
    onFailure();
  }
  worker.addEventListener("error", fail);
  worker.addEventListener("messageerror", fail);
  worker.onmessage = ({data}: MessageEvent<Reply>) => {
    if (stopped) return;
    prepared = data;
    preparedTip = sentTip;
    busy = false;
    publish(data.geometry);
    send();
  };
  return {
    get ready() { return !!prepared && !stopped; },
    update(tip: MarkerPoint, isStraight: boolean) {
      straight = isStraight;
      latest = tip;
      send();
      active = !!prepared;
      repaint();
    },
    finish(tip: MarkerPoint) {
      if (!prepared) return;
      return preparedTip === tip ? prepared.geometry : finishMarker(prepared.checkpoint, points, width, tip);
    },
    stop,
  };
}
