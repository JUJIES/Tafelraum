import { getUiLocale } from '../../../src/i18n/locale';
import { find, targets } from '../../targets';
import { interactiveCanvas } from '../../../src/canvas/projected-media-gestures';
import { getMaterialBorderRadius } from '../../../src/canvas/material-appearance';
import { getImageCover } from '../../../src/canvas/image-cover';
import { applyCanvasZoom } from '../../../src/canvas/canvas-camera-commands';
import { placeArchivedMaterial } from '../../../src/material-placement';
import type { Timeline } from '../../timeline';
import type { TutorialSession } from '../../tutorial';
import { loadLessonMaterials } from '../../../src/lesson-materials';
import { materialAnnotationGroupIds } from '../../../src/canvas/image-annotation-selection';
import { CaptureUpdateAction, newElementWith, sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';

// One locale per disposable frame, including after a chapter jump.
const english = getUiLocale() === 'en';
type Connect = NonNullable<TutorialSession['onPracticeCanvas']>;
let active: { id: string; port: Parameters<Connect>[1]; camera: Parameters<Connect>[2] } | undefined;
const connect: Connect = (id, port, camera) => {
  active = { id, port, camera };
  return () => {
    if (active?.port === port) active = undefined;
  };
};
function workspace() {
  if (active?.id !== 'lesson-water') throw Error('Die Physikstunde ist noch nicht bereit.');
  return active;
}
const slot = { x: 700, y: 608, width: 510, height: 720 };
const keySlot = { ...slot, x: slot.x + slot.width + 54 };
function sheetPoint(solution = false) {
  const box = solution ? keySlot : slot;
  return sceneCoordsToViewportCoords(
    {
      sceneX: box.x + box.width / 2,
      sceneY: box.y + box.height / 2,
    },
    workspace().camera.getAppState(),
  );
}
type Point = { x: number; y: number };

// Artwork coordinates on the original 1920 × 1080 PNG. Transform both ends
// through the current camera so the ink follows the actual placed image.
function markerTargets() {
  const { camera } = workspace();
  const image = camera.getSceneElements().find((el) => el.id === 'intro');
  if (!image) throw Error('Einstiegsbild fehlt.');
  const project = (x: number, y: number) =>
    sceneCoordsToViewportCoords(
      {
        sceneX: image.x + (image.width * x) / 1920,
        sceneY: image.y + (image.height * y) / 1080,
      },
      camera.getAppState(),
    );
  const strokes = english
    ? [[96, 750, 606], [96, 992, 802]]
    : [[100, 918, 606], [100, 826, 802]];
  return strokes.map(([left, right, y]) => ({
    start: () => project(left, y),
    end: () => project(right, y),
  }));
}

const film = () => find<HTMLIFrameElement>(targets.frame('video'));


async function requestFrame<T>(
  frame: HTMLIFrameElement,
  message: { welcomeDemo: 'measure'; target: string } | { welcomeDemo: 'field'; target: string; value?: string } | { welcomeDemo: 'restore'; step: number },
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

async function controlTarget(until: Timeline['until'], target: 'next' | 'lens' | 'ice' | 'water' | 'air' = 'next') {
  const frame = await until(film);
  const p = await requestFrame<Point>(frame, { welcomeDemo: 'measure', target }, data => {
    const point = data?.point;
    if (point?.x > 0 && point.x < 1 && point.y > 0 && point.y < 1) return point;
  }, until);
  return () => {
    const rect = frame.getBoundingClientRect();
    return { x: rect.left + rect.width * p.x, y: rect.top + rect.height * p.y };
  };
}

async function setFilmStep(step: number, until: Timeline['until']) {
  const frame = await until(film);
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

const sheetId = english ? 'cold-glass' : 'glasbogen';
const sheetPath = 'interaktiv/' + sheetId;
const keyPath = english ? 'answer-key.pdf' : 'loesungen.pdf';
const blanks = [
  { id: 'eis', word: english ? 'solid' : 'fest' },
  { id: 'wasser', word: english ? 'liquid' : 'flüssig' },
] as const;
type Blank = typeof blanks[number];
function sheetFrame() {
  const page = sceneTarget('sheet');
  return page && find<HTMLIFrameElement>(targets.frame(page.id));
}
async function field(blank: Blank, until: Timeline['until'], value?: string) {
  const frame = await until(sheetFrame);
  const result = await requestFrame<{point: Point; state: Record<string, string>}>(
    frame, {welcomeDemo: 'field', target: blank.id, value},
    data => data?.point && data?.state ? data : undefined, until,
  );
  const preview = find<HTMLIFrameElement>(targets.roomPreview + ' iframe');
  preview?.contentWindow?.postMessage({ welcomeDemo: 'project', value: result.state }, '*');
  return () => {
    const rect = frame.getBoundingClientRect();
    return { x: rect.left + result.point.x * rect.width, y: rect.top + result.point.y * rect.height };
  };
}

type Material = 'key' | 'observation' | 'intro' | 'video' | 'sheet';
type View = Material | 'opening' | 'all' | 'library' | 'pair' | 'arranging';
function sceneTarget(id: View) {
  if (id === 'opening') return;
  return workspace().camera.getSceneElements().find((el) =>
    id === 'key' ? el.customData?.sourceFileName === keyPath : id === 'sheet' ? el.customData?.interactiveHtmlId === sheetId : el.id === id,
  );
}

// Use the placed pages as anchors. Keep the whole sweep in frame while
// moving rightmost first so the cards never pass through each other.
function rowLayout() {
  const page = sceneTarget('sheet')!;
  const key = sceneTarget('key')!;
  const row = (['observation', 'intro', 'video'] as const).map(id => sceneTarget(id)!);
  const gap = key.x - page.x - page.width;
  const centre = (page.x + key.x + key.width) / 2;
  let left = centre - row.reduce((sum, item) => sum + item.width, 2 * gap) / 2;
  return row.map(item => {
    const x = left;
    left += item.width + gap;
    return { item, x };
  }).reverse();
}

async function arrange(playback?: { timeline: Timeline; start: number }) {
  const { camera } = workspace();
  let previous: Point | undefined;
  for (const [index, { item, x }] of rowLayout().entries()) {
    const groups = materialAnnotationGroupIds(item);
    const members = new Map(camera.getSceneElements()
      .filter(el => el.id === item.id || el.groupIds.some(id => groups.includes(id)))
      .map(el => [el.id, el.x]));
    const place = (left: number) => {
      if (active?.camera !== camera) return;
      camera.updateScene({
        elements: camera.getSceneElements().map(el => {
          const start = members.get(el.id);
          return start === undefined ? el : newElementWith(el, { x: start + (left - item.x) });
        }),
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    };
    if (!playback) {
      place(x);
      continue;
    }
    const grip = (left: number) => sceneCoordsToViewportCoords(
      { sceneX: left + item.width / 2, sceneY: item.y + item.height * 0.13 }, camera.getAppState(),
    );
    // Three 760 ms strokes with a short release and a smooth return between cards.
    const { timeline, start } = playback;
    const pickup = start + 120 + index * 1680;
    await timeline.glide(() => grip(item.x), previous
      ? { origin: previous, move: pickup - 750, arrive: pickup }
      : undefined);
    await timeline.at(pickup);
    timeline.press();
    await timeline.at(pickup + 90);
    await timeline.glide(() => grip(x), {
      origin: grip(item.x), move: pickup + 90, arrive: pickup + 850,
    }, point => {
      place(x + (point.x - grip(x).x) / camera.getAppState().zoom.value);
    });
    timeline.release('drop', 0.72);
    previous = grip(x);
    await timeline.at(pickup + 930);
  }
  playback?.timeline.hide();
}

export const board = {
  arrange,
  region(id: Material) {
    if (active?.id !== 'lesson-water') return;
    const element = sceneTarget(id);
    if (!element) return;
    const state = active.camera.getAppState();
    const { x, y } = sceneCoordsToViewportCoords({ sceneX: element.x, sceneY: element.y }, state);
    const scale = state.zoom.value;
    const radius = getMaterialBorderRadius(element, scale);
    return {
      id, rect: new DOMRect(x, y, element.width * scale, element.height * scale),
      borderRadius: typeof radius === 'number' ? radius + 'px' : radius,
    };
  },
  connect,
  startReady: () => active?.id === 'lesson-start' && active.port.initialScene.ready,
  ready: () => active?.id === 'lesson-water' && active.port.initialScene.ready && !!film(),
  covered(id: 'intro' | 'video') {
    return !!getImageCover(workspace().camera.getSceneElements(), id);
  },
  coverFace(id: 'intro' | 'video') {
    const cover = getImageCover(workspace().camera.getSceneElements(), id);
    return cover && find<HTMLButtonElement>(targets.coverFace(cover.id));
  },
  focus(id: View) {
    const { camera } = workspace();
    const elements = camera.getSceneElements();
    const target = sceneTarget(id);
    const sheet = sceneTarget('sheet');
    if (!target && id !== 'arranging' && id !== 'opening' && id !== 'pair' && id !== 'all' && id !== 'library') throw Error('Fehlendes Material: ' + id);
    const scene = id === 'opening' ? elements.filter(el => el.id === 'observation' || el.id === 'intro')
      : id === 'pair' && sheet ? [sheet, sceneTarget('key') ?? keySlot] : target ? [target] : [...elements];
    if (id === 'arranging') for (const { item, x } of rowLayout()) scene.push({ ...item, x });
    if (id === 'library') scene.push({ ...elements[0], ...slot });
    const left = Math.min(...scene.map((e) => e.x)),
      top = Math.min(...scene.map((e) => e.y));
    const w = Math.max(...scene.map((e) => e.x + e.width)) - left;
    const h = Math.max(...scene.map((e) => e.y + e.height)) - top;
    const state = camera.getAppState();
    const tray = find(targets.panel);
    const room = find(targets.roomPreview);
    const preview = room?.getBoundingClientRect();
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
  pointLens(point: Point) {
    const frame = film();
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    frame.contentWindow?.postMessage({
      welcomeDemo: 'pointer',
      x: (point.x - rect.left) / rect.width,
      y: (point.y - rect.top) / rect.height,
    }, '*');
  },
  setFilmStep,
  command(action: 'next' | 'pause' | 'resume') {
    film()?.contentWindow?.postMessage({ welcomeDemo: action }, '*');
  },
  ink,
  sheetPath, keyPath, blanks, field, sheetFrame,
  sheetPoint: () => sheetPoint(),
  keyPoint: () => sheetPoint(true),
  async placeSheet(solution = false) {
    const { port, camera } = workspace();
    const collection = await loadLessonMaterials('lesson-water');
    if (active?.port !== port) return;
    const material = collection.materials.find((m) => m.path === (solution ? keyPath : sheetPath));
    if (!material) throw Error('Das Arbeitsblatt fehlt.');
    const archiveMaterialPath = collection.basis.archivePath + '/' + material.path;
    const { x, y } = sheetPoint(solution);
    await placeArchivedMaterial(
      port,
      { sourceLessonId: 'lesson-water', material, archiveMaterialPath },
      { clientX: x, clientY: y },
    );
    const page = camera
      .getSceneElements()
      .find((e) => e.customData?.archiveMaterialPath === archiveMaterialPath);
    if (!page) throw Error('Das Arbeitsblatt wurde nicht platziert.');
    // Placement commits its selection on the next render. Release it before
    // presenting the fields, including direct entry from a later chapter.
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    if (active?.port === port) camera.updateScene({ appState: { selectedElementIds: {} } });
  },
};
