import { find, targets } from '../../targets';
import { interactiveCanvas } from '../../../src/canvas/projected-media-gestures';
import { applyCanvasZoom } from '../../../src/canvas/canvas-camera-commands';
import { placeArchivedMaterial } from '../../../src/material-placement';
import { loadCanvasFiles } from '../../../src/canvas/canvas-persistence';
import type { Timeline } from '../../timeline';
import type { TutorialSession } from '../../tutorial';
import { loadLessonMaterials } from '../../../src/lesson-materials';
import { sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';

type Connect = NonNullable<TutorialSession['onPracticeCanvas']>;
let active: { id: string; port: Parameters<Connect>[1]; camera: Parameters<Connect>[2] } | undefined;
const connect: Connect = (id, port, camera) => {
  active = { id, port, camera };
  return () => {
    if (active?.port === port) active = undefined;
  };
};
function workspace() {
  if (active?.id !== 'lesson-speed') throw Error('Die Physikstunde ist noch nicht bereit.');
  return active;
}
const slot = { x: -630, y: -106.875, width: 510, height: 720 };
function sheetPoint() {
  return sceneCoordsToViewportCoords(
    {
      sceneX: slot.x + slot.width / 2,
      sceneY: slot.y + slot.height / 2,
    },
    workspace().camera.getAppState(),
  );
}
type Point = { x: number; y: number };

// Artwork coordinates on the original 1280 × 720 PNG. Transform both ends
// through the current camera so the ink follows the actual placed image.
function markerTargets() {
  const { camera } = workspace();
  const image = camera.getSceneElements().find((el) => el.id === 'intro');
  if (!image) throw Error('Einstiegsbild fehlt.');
  const project = (x: number) =>
    sceneCoordsToViewportCoords(
      {
        sceneX: image.x + (image.width * x) / 1280,
        sceneY: image.y + (image.height * 311) / 720,
      },
      camera.getAppState(),
    );
  return [
    [148, 515],
    [742, 1150],
  ].map(([left, right]) => ({
    start: () => project(left),
    end: () => project(right),
  }));
}

const simulation = () => find<HTMLIFrameElement>(targets.frame('video'));
const calculation = () => find<HTMLIFrameElement>(targets.frame('calculation'));

async function requestFrame<T>(
  frame: HTMLIFrameElement,
  message: { welcomeDemo: 'measure' } | { welcomeDemo: 'restore'; step: number },
  read: (data: MessageEvent['data']) => T | undefined,
  until: Timeline['until'],
) {
  let reply: T | undefined;
  let channel: MessageChannel | undefined;
  const send = () => {
    channel?.port1.close();
    channel = new MessageChannel();
    channel.port1.onmessage = ({ data }) => { reply = read(data); };
    frame.contentWindow?.postMessage(message, '*', [channel.port2]);
  };
  frame.addEventListener('load', send);
  try {
    send();
    return await until(() => reply);
  } finally {
    frame.removeEventListener('load', send);
    channel?.port1.close();
  }
}

async function controlTarget(control: 'play' | 'next', until: Timeline['until']) {
  const frame = await until(control === 'next' ? calculation : simulation);
  const p = await requestFrame<Point>(frame, { welcomeDemo: 'measure' }, data => {
    const point = data?.[control];
    if (point?.x > 0 && point.x < 1 && point.y > 0 && point.y < 1) return point;
  }, until);
  return () => {
    const rect = frame.getBoundingClientRect();
    return { x: rect.left + rect.width * p.x, y: rect.top + rect.height * p.y };
  };
}

async function setCalculationStep(step: number, until: Timeline['until']) {
  const frame = await until(calculation);
  await requestFrame(frame, { welcomeDemo: 'restore', step }, data => data?.step === step, until);
}

function ink(type: 'pointerdown' | 'pointermove' | 'pointerup', point: Point) {
  const engine = find(targets.engine);
  const canvas = engine && interactiveCanvas(engine);
  if (!canvas) throw Error('Zeichenfläche fehlt.');
  canvas.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 71,
      pointerType: 'mouse',
      isPrimary: true,
      buttons: type === 'pointerup' ? 0 : 1,
      button: type === 'pointermove' ? -1 : 0,
      clientX: point.x,
      clientY: point.y,
    }),
  );
}

const sheetPath = 'uebung.pdf';
let worksheetImage = '';
type Material = 'intro' | 'video' | 'calculation' | 'sheet';
function sceneTarget(id: Material | 'all' | 'library') {
  return workspace().camera.getSceneElements().find((el) =>
    id === 'sheet' ? el.customData?.sourceFileName === sheetPath : el.id === id,
  );
}

export const board = {
  region(id: Material) {
    if (active?.id !== 'lesson-speed') return;
    const element = sceneTarget(id);
    if (!element) return;
    const state = active.camera.getAppState();
    const { x, y } = sceneCoordsToViewportCoords({ sceneX: element.x, sceneY: element.y }, state);
    const scale = state.zoom.value;
    return { id, rect: new DOMRect(x, y, element.width * scale, element.height * scale) };
  },
  connect,
  startReady: () => active?.id === 'lesson-start' && active.port.initialScene.ready,
  ready: () => active?.id === 'lesson-speed' && active.port.initialScene.ready && !!simulation(),
  focus(id: Material | 'all' | 'library') {
    const { camera } = workspace();
    const elements = camera.getSceneElements();
    const target = sceneTarget(id);
    if (!target && id !== 'all' && id !== 'library') throw Error('Fehlendes Material: ' + id);
    const scene = target ? [target] : [...elements];
    if (id === 'library') scene.push({ ...elements[0], ...slot });
    const left = Math.min(...scene.map((e) => e.x)),
      top = Math.min(...scene.map((e) => e.y));
    const w = Math.max(...scene.map((e) => e.x + e.width)) - left;
    const h = Math.max(...scene.map((e) => e.y + e.height)) - top;
    const state = camera.getAppState();
    const tray = find(targets.panel);
    const preview = find(targets.roomPreview)?.getBoundingClientRect();
    const width = preview ? preview.left - state.offsetLeft : state.width - (tray?.clientWidth ?? 0);
    const reserved = Math.min(154, state.height * 0.32);
    const height = state.height - reserved - 20;
    const zoom = Math.min(1.6, (width - 56) / w, height / h) * 0.93;
    const x = width / 2 - (left + w / 2) * zoom;
    const y = reserved + height / 2 - (top + h / 2) * zoom;
    const start = performance.now();
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 430;
    const move = (time: number) => {
      if (active?.camera !== camera) return;
      const t = duration ? Math.min(1, Math.max(0, (time - start) / duration)) : 1;
      const k = t * t * (3 - 2 * t);
      const value = (1 - k) * state.zoom.value + k * zoom;
      applyCanvasZoom(camera, {
        scrollX: ((1 - k) * state.scrollX * state.zoom.value + k * x) / value,
        scrollY: ((1 - k) * state.scrollY * state.zoom.value + k * y) / value,
        zoom: { value },
      });
      if (t < 1) requestAnimationFrame(move);
    };
    move(start);
  },
  markerTargets,
  controlTarget,
  setCalculationStep,
  command(welcomeDemo: 'play' | 'pause' | 'resume' | 'next') {
    if (welcomeDemo !== 'next') simulation()?.contentWindow?.postMessage({ welcomeDemo }, '*');
    if (welcomeDemo === 'next' || welcomeDemo === 'pause' || welcomeDemo === 'resume')
      calculation()?.contentWindow?.postMessage({ welcomeDemo }, '*');
  },
  ink,
  sheetPath,
  sheetPoint,
  worksheetImage: () => worksheetImage,
  async placeSheet() {
    const { port, camera } = workspace();
    const collection = await loadLessonMaterials('lesson-speed');
    if (active?.port !== port) return;
    const material = collection.materials.find((m) => m.path === sheetPath);
    if (!material) throw Error('Das Arbeitsblatt fehlt.');
    const archiveMaterialPath = collection.basis.archivePath + '/' + material.path;
    const { x, y } = sheetPoint();
    await placeArchivedMaterial(
      port,
      { sourceLessonId: 'lesson-speed', material, archiveMaterialPath },
      { clientX: x, clientY: y },
    );
    const page = camera
      .getSceneElements()
      .find((e) => e.customData?.archiveMaterialPath === archiveMaterialPath);
    if (page?.type !== 'image' || !page.fileId) throw Error('Das Arbeitsblatt wurde nicht platziert.');
    const files = await loadCanvasFiles('lesson-speed', [page.fileId]);
    worksheetImage = files[page.fileId].dataURL;
  },
};
