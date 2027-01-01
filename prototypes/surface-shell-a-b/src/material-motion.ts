import { materialPreviewScale, materialRaster } from "./material-preview";
import type {CanvasViewportPoint, MaterialLanding} from './canvas/canvas-port';
import type {ImportPixels} from './material-import';
import type {DragEvent as ReactDragEvent} from 'react';
import './material-motion.css';

type Point = {clientX: number; clientY: number};
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const position = ({clientX, clientY}: Point) => `translate3d(${clientX}px,${clientY}px,0)`;
function center(element: Element) {
  const box = element.getBoundingClientRect();
  return {clientX: box.left + box.width / 2, clientY: box.top + box.height / 2};
}

// Capture the visible player state once. No media elements or controls travel with the pointer.
function audioCard(face: HTMLElement, source: Element | null, title: string) {
  const player = source?.closest('.chat-audio') ?? source?.querySelector('.chat-audio');
  const range = player?.querySelector<HTMLInputElement>('.chat-audio-track input');
  const icon = player?.querySelector('.chat-audio-icon svg') ?? source?.querySelector('.lesson-material-thumb svg');
  const toggle = player?.querySelector('.chat-audio-toggle svg');
  face.classList.add('material-audio');
  if (icon) face.append(icon.cloneNode(true));
  const name = document.createElement('bdi');
  name.textContent = title;
  const play = document.createElement('div');
  play.className = 'material-audio-toggle';
  if (toggle) play.append(toggle.cloneNode(true));
  const track = document.createElement('div');
  track.className = 'material-audio-track';
  const position = range ? range.valueAsNumber / Number(range.max) : 0;
  track.style.setProperty('--played', (position * 100) + '%');
  face.append(name, play, track);
}

// Snapshot only decoded pixels. Never clone a live document, player or chat row.
export function mountMaterialCard(source: Element | null, title: string, kind: string, parent: HTMLElement = document.body, pixels?: ImportPixels) {
  const layer = document.createElement('div');
  layer.className = 'material-flight';
  layer.setAttribute('aria-hidden', 'true');
  const face = document.createElement('div');
  face.className = 'material-lift';
  const image = source?.querySelector('img');
  const video = source?.querySelector<HTMLVideoElement>('.lesson-material-thumbnail video');
  const raster = source && materialRaster(source);
  const snapshot = pixels ?? raster ?? (image?.complete ? image : video && video.readyState >= 2 ? video : undefined);
  const width = pixels?.width ?? raster?.width ?? image?.naturalWidth ?? video?.videoWidth;
  const height = pixels?.height ?? raster?.height ?? image?.naturalHeight ?? video?.videoHeight;
  if (kind === 'audio') audioCard(face, source, title);
  else if (kind === 'link') {
    face.classList.add('material-link');
    const name = document.createElement('bdi');
    name.textContent = title.trim() || 'Link';
    face.append(name);
  }
  else if (snapshot && width && height) {
    const maxWidth = 'min(100%, ' + Math.round(Math.min(420, 380 * width / height)) + 'px)';
    // Reuse the decoded chat thumbnail. Drawing it into a canvas can force
    // a full software decode on the first frame. Never copy a URL or markup
    // from an embedded document, a live player or an external resource.
    if (image && snapshot === image && image.closest('.lesson-chat-panel')
      && /^data:image\/(png|jpeg|webp);base64,/i.test(image.currentSrc)) {
      const preview = new Image();
      preview.alt = '';
      preview.draggable = false;
      preview.style.maxWidth = maxWidth;
      preview.src = image.currentSrc;
      face.append(preview);
    } else {
      const canvas = document.createElement('canvas');
      // Keep a small CSS footprint but enough pixels for the final board size.
      // Bound the backing store even for high-resolution PDF pages.
      const scale = materialPreviewScale(width, height);
      canvas.style.maxWidth = maxWidth;
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      if (context) {
        context.drawImage(snapshot, 0, 0, canvas.width, canvas.height);
        face.append(canvas);
      }
    }
  }
  if (!face.childElementCount) {
    const badge = document.createElement('b');
    badge.textContent = ({interactive: 'HTML', worksheet: '▤', files: '▤', image: 'IMG'} as Record<string,string>)[kind] ?? kind.toUpperCase();
    const label = document.createElement('span');
    label.textContent = title;
    face.append(badge, label);
  }
  layer.append(face);
  parent.append(layer);
  return layer;
}

function land(layer: HTMLElement) {
  if (reduced()) return layer.remove();
  // Scale after translation. The individual CSS scale property also scales the
  // translation vector, pulling the card back toward the viewport origin.
  const at = layer.style.transform;
  const end = layer.animate([
    {opacity: 1, transform: at + ' scale(1)'},
    {opacity: .8, offset: .4},
    {opacity: 0, transform: at + ' scale(.62)'},
  ], {duration: 155, easing: 'cubic-bezier(.3,.2,.3,1)', fill: 'forwards'});
  end.onfinish = end.oncancel = () => {
    end.oncancel = null;
    end.cancel();
    layer.remove();
  };
}

// The pointer tracks the native drag exactly. Only the angle has inertia.
// Use elapsed time so a missing dragover or a slow frame can't amplify a swing.
function swing(face: HTMLElement) {
  let angle = 0, speed = 0, velocity = 0, cruise = 0;
  let moved = performance.now(), last = moved, frame = 0, distance = 0;
  function tick(now: number) {
    const dt = Math.max(0, Math.min(40, now - last)) / 1000;
    last = now;
    if (now - moved > 50) velocity = 0;
    // The difference between current and sustained speed supplies the impulse
    // on pickup, reversal and braking. Keep a little lean while cruising.
    const steps = Math.ceil(dt * 120);
    for (let i = 0; i < steps; i++) {
      const h = dt / steps;
      cruise += (velocity - cruise) * (1 - Math.exp(-h / .15));
      const target = Math.max(-5, Math.min(5, -2.3 * velocity - 3.5 * (velocity - cruise)));
      speed += (340 * (target - angle) - 30 * speed) * h;
      angle += speed * h;
    }
    const resting = !velocity && Math.abs(cruise) < .008 && Math.abs(angle) < .06 && Math.abs(speed) < 1;
    if (resting) angle = speed = cruise = 0;
    face.style.setProperty('--swing', angle + 'deg');
    frame = resting ? 0 : requestAnimationFrame(tick);
  }
  return {
    move(dx: number) {
      const now = performance.now();
      distance += dx;
      const elapsed = now - moved;
      if (elapsed < 5) return;
      velocity = Math.max(-1.7, Math.min(1.7, distance / elapsed));
      distance = 0;
      moved = now;
      if (!frame) { last = now; frame = requestAnimationFrame(tick); }
    },
    stop() {
      cancelAnimationFrame(frame);
      return Math.max(-2, Math.min(2, speed * .026));
    },
  };
}

function returnCard(layer: HTMLElement, origin: Point) {
  if (reduced() || layer.hidden) return layer.remove();
  const back = layer.animate([
    {transform: layer.style.transform},
    {transform: position(origin) + ' scale(.28)', opacity: 0},
  ], {duration: 245, easing: 'cubic-bezier(.27,.65,.25,1)'});
  back.onfinish = back.oncancel = () => layer.remove();
}

type Pickup = {layer: HTMLElement; origin: Point; momentum: number; bounds?: DOMRect};
const drops = new WeakMap<DragEvent, Pickup>();

// Capture records the native gesture. Only a handler accepting this very drop
// can extend it through the asynchronous archive/scene operation.
export function canvasDrop(event: DragEvent, point: Point, place: (point: CanvasViewportPoint) => Promise<void>) {
  const pickup = drops.get(event);
  if (!pickup || reduced()) return place(point);
  drops.delete(event);
  const landing = materialLanding(pickup.layer, pickup.origin, pickup.bounds, pickup.momentum);
  return place({...point, onPlaced: landing.placed}).finally(landing.finish);
}

// Consume only this native pickup. The draft updates immediately, then the
// next frame can measure the actual reference even in a scrolled composer.
export function referenceDrop(event: DragEvent, findReference?: () => HTMLElement | null) {
  const pickup = drops.get(event);
  if (!pickup) return;
  drops.delete(event);
  const {layer, origin} = pickup;
  if (!findReference) return returnCard(layer, origin);
  requestAnimationFrame(() => {
    const row = findReference();
    const list = row?.parentElement;
    if (!row?.isConnected || !list) return returnCard(layer, origin);
    const bounds = list.getBoundingClientRect();
    const item = row.getBoundingClientRect();
    if (item.bottom > bounds.bottom) list.scrollTop += item.bottom - bounds.bottom;
    else if (item.top < bounds.top) list.scrollTop -= bounds.top - item.top;
    if (reduced() || layer.hidden) return layer.remove();
    const to = position(center(row.querySelector('svg') ?? row));
    // Keep the card legible until it is close to the reference.
    const flight = layer.animate([
      {transform: layer.style.transform, opacity: 1},
      {opacity: .88, offset: .65},
      {transform: to + ' scale(.15)', opacity: 0},
    ], {duration: 250, easing: 'cubic-bezier(.28,.18,.25,1)'});
    flight.onfinish = flight.oncancel = () => layer.remove();
    row.animate([{backgroundColor: 'color-mix(in srgb, var(--accent) 18%, var(--surface))'},
      {backgroundColor: 'var(--surface)'}], {delay: 120, duration: 300, easing: 'ease-out'});
  });
}

export function externalLanding(point: Point, title: string, kind: string, pixels?: ImportPixels) {
  if (reduced()) return;
  const layer = mountMaterialCard(null, title, kind, document.body, pixels);
  layer.style.transform = position(point);
  return materialLanding(layer);
}

function materialLanding(layer: HTMLElement, origin?: Point, outline?: DOMRect, momentum = 0) {
  const face = layer.firstElementChild as HTMLElement;
  let inserted: MaterialLanding | undefined;
  let releaseFrame: (() => void) | undefined;
  let disposed = false;
  const controller = new AbortController();
  const options = {signal: controller.signal, capture: true};
  function clear() {
    disposed = true;
    releaseFrame?.();
    controller.abort();
    layer.remove();
  }
  // Don't cover a later action, another lesson or a changed viewport.
  window.addEventListener('pointerdown', clear, options);
  window.addEventListener('wheel', clear, options);
  window.addEventListener('keydown', clear, options);
  window.addEventListener('pagehide', clear, options);
  let targetScale = 0;
  function expand(width: number, height: number) {
    const scale = Math.min(width / baseWidth, height / baseHeight);
    // Subpixel rounding in the outline must not restart a nearly finished landing.
    if (!Number.isFinite(scale) || scale <= 0 || Math.abs(scale - targetScale) < .003) return;
    targetScale = scale;
    face.style.transform = 'translate(-50%, -50%) rotate(0deg) scale(' + scale + ')';
  }
  const workspace = document.querySelector('.lesson-chat-teacher-shell .workspace');
  const box = workspace?.getBoundingClientRect();
  const current = getComputedStyle(face).transform;
  face.style.animation = 'none';
  face.style.transform = current;
  // The held card can cross panels. After release it belongs under the tray,
  // clipped to the board, with its viewport-space transform unchanged.
  if (workspace && box) {
    workspace.append(layer);
    layer.style.left = -box.left + 'px';
    layer.style.top = -box.top + 'px';
  }
  // Commit the held pose and measure the unscaled face in one layout pass.
  const css = getComputedStyle(face.querySelector('canvas, img') ?? face);
  const baseWidth = parseFloat(css.width), baseHeight = parseFloat(css.height);
  face.classList.add('is-landing');
  if (outline) expand(outline.width, outline.height);
  else face.style.transform = 'translate(-50%, -50%) rotate(0deg)';
  if (Math.abs(momentum) > .1) {
    face.animate([{rotate: '0deg'}, {rotate: momentum + 'deg', offset: .28}, {rotate: '0deg'}],
      {duration: 160, easing: 'ease-out'});
  }
  function placed(info: MaterialLanding) {
    if (disposed) return;
    inserted = info;
    expand(info.width, info.height);
    // A live frame can mount at full size behind a still expanding thumbnail.
    // Mark only the new overlay before paint. Loading continues in place.
    if (info.waitFor && workspace && face.querySelector('canvas, img')) {
      const selector = `[data-canvas-element-id="${CSS.escape(info.id)}"]`;
      let frame: Element | null;
      const observer = new MutationObserver(hold);
      function hold() {
        frame = workspace!.querySelector(selector);
        if (!frame) return;
        observer.disconnect();
        frame.setAttribute('data-material-arriving', '');
      }
      observer.observe(workspace, {childList: true, subtree: true});
      hold();
      releaseFrame = () => {
        observer.disconnect();
        frame?.removeAttribute('data-material-arriving');
        releaseFrame = undefined;
      };
    }
  }
  function finish() {
    if (disposed) return;
    if (!inserted) {
      controller.abort();
      if (origin) {
        document.body.append(layer);
        layer.style.removeProperty('left');
        layer.style.removeProperty('top');
        face.style.transform = 'translate(-50%, -50%) rotate(-4deg)';
        returnCard(layer, origin);
      }
      else layer.remove();
      return;
    }
    const info = inserted;
    const deadline = performance.now() + 4500;
    function reveal() {
      if (disposed) return;
      const now = performance.now();
      if (info.waitFor && now < deadline) {
        const node = document.querySelector('[data-canvas-element-id="' + CSS.escape(info.id) + '"]');
        const ready = info.waitFor === 'html' ? node?.querySelector('iframe[data-loaded]')
          : (node?.querySelector('video')?.readyState ?? 0) >= 2;
        if (!ready) { window.setTimeout(reveal, 40); return; }
      }

      const flash = document.createElement('div');
      flash.className = 'material-arrived';
      flash.style.width = info.width + 'px';
      flash.style.height = info.height + 'px';
      layer.append(flash);
      const fade = layer.animate([{opacity: 1}, {opacity: 0}], {duration: 115, easing: 'ease-in-out'});
      fade.onfinish = fade.oncancel = clear;
    }
    // Wait for the actual transform, including a late geometry correction.
    // This gates only the crossfade, never a scene write.
    const transitions = face.getAnimations().map(animation => animation.finished);
    void Promise.allSettled(transitions).then(() => {
      releaseFrame?.();
      requestAnimationFrame(reveal);
    });
  }
  return {placed, finish};
}

let cancelDrag: (() => void) | undefined;

export function liftMaterial(event: ReactDragEvent<HTMLElement>, title: string, kind: string) {
  // Scripted demonstrations own their cursor and its timing.
  if (!event.isTrusted || event.defaultPrevented) return;
  cancelDrag?.();
  const source = event.currentTarget;
  const origin = center(source.querySelector('.lesson-material-thumb') ?? source);
  // WebKit cancels a drag from non-image sources if the drag image
  // has no renderer. Keep the transparent pixel mounted through dragend.
  const blank = document.createElement('canvas');
  blank.width = blank.height = 1;
  blank.setAttribute('aria-hidden', 'true');
  blank.style.cssText = 'position:fixed;top:0;left:0;pointer-events:none';
  document.body.append(blank);
  event.dataTransfer.setDragImage(blank, 0, 0);
  const layer = mountMaterialCard(event.currentTarget, title, kind);
  const motion = reduced() ? undefined : swing(layer.firstElementChild as HTMLElement);
  let x = event.clientX;
  const controller = new AbortController();
  const options = {capture: true, passive: true, signal: controller.signal};
  let y = event.clientY;
  layer.style.transform = position(event);
  function move(e: DragEvent) {
    if (layer.hidden) layer.hidden = false;
    if (x === e.clientX && y === e.clientY) return;
    motion?.move(e.clientX - x);
    x = e.clientX;
    y = e.clientY;
    layer.style.transform = position(e);
  }
  function finish(e?: DragEvent) {
    controller.abort();
    const momentum = motion?.stop() ?? 0;
    cancelDrag = undefined;
    if (e?.type === 'drop') {
      // Read the target before DOM changes invalidate its layout.
      const bounds = document.querySelector('.chat-material-drop-outline:not([hidden])')?.getBoundingClientRect();
      if (x !== e.clientX || y !== e.clientY) layer.style.transform = position(e);
      const returned = e.target instanceof Node && source.contains(e.target);
      drops.set(e, {layer, origin, bounds, momentum});
      requestAnimationFrame(() => {
        blank.remove();
        if (!drops.delete(e)) return;
        if (!returned && e.defaultPrevented) land(layer);
        else returnCard(layer, origin);
      });
    } else {
      blank.remove();
      if (e) returnCard(layer, origin);
      else layer.remove();
    }
  }
  cancelDrag = finish;
  // Crossing a child can deliver only dragenter before the next paint or release.
  document.addEventListener('dragenter', move, options);
  document.addEventListener('dragover', move, options);
  document.addEventListener('dragleave', e => {
    if (!e.relatedTarget && (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth || e.clientY >= innerHeight)) layer.hidden = true;
  }, options);
  document.addEventListener('drop', finish, options);
  document.addEventListener('dragend', finish, options);
  window.addEventListener('pagehide', () => finish(), options);
  document.addEventListener('pointerdown', () => finish(), options);
}

// Button transfers and external imports have no in-app drag gesture.
// Motion acknowledges the request; only the existing transfer reports success.
export function flyMaterial(source: Element | null, title: string, kind: string, archive = false, point?: Point, pixels?: ImportPixels) {
  if (reduced()) return;
  const target = archive
    ? document.querySelector('.lesson-material-panel[data-state="open"]') ?? document.querySelector('[data-chat-archive]')
    : document.querySelector('.canvas-engine');
  if (!point && !target) return;
  const to = point ?? center(target!);
  const from = source ? center(source) : to;
  const layer = mountMaterialCard(source, title, kind, document.body, pixels);
  layer.style.transform = position(to);
  const flight = layer.animate([{transform: position(from)}, {transform: position(to)}],
    {duration: source ? 340 : 210, easing: 'cubic-bezier(.22,.7,.25,1)'});
  flight.onfinish = () => land(layer);
  flight.oncancel = () => layer.remove();
}
