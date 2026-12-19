import { applyCanvasZoom } from '../../../src/canvas/canvas-camera-commands';
import type { TutorialSession } from '../../tutorial';
import { loadLessonMaterials } from '../../../src/lesson-materials';
import { sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';

type Connect = NonNullable<TutorialSession['onPracticeCanvas']>;
let active: { port: Parameters<Connect>[1]; camera: Parameters<Connect>[2] } | undefined;
const connect: Connect = (id, port, camera) => {
  if (id === 'lesson-speed') active = { port, camera };
  return () => {
    if (active?.port === port) active = undefined;
  };
};
function workspace() {
  if (!active) throw Error('Die Physikstunde ist noch nicht bereit.');
  return active;
}
const slot = { x: -1110, y: 0, width: 1000, height: 562.5 };
function gamePoint() {
  return sceneCoordsToViewportCoords(
    {
      sceneX: slot.x + slot.width / 2,
      sceneY: slot.y + slot.height / 2,
    },
    workspace().camera.getAppState(),
  );
}
const signal = (id: string, command: string) => {
  const frame = document.querySelector<HTMLIFrameElement>('[data-canvas-element-id="' + id + '"] iframe');
  frame?.contentWindow?.postMessage({ welcomeDemo: command }, '*');
};
let gamePath = '';
export const board = {
  connect,
  ready: () =>
    !!active?.port.initialScene.ready && !!document.querySelector('[data-canvas-element-id="intro"]'),
  focus(id: 'intro' | 'video' | 'sheet' | 'answer' | 'game' | 'all') {
    const { camera } = workspace();
    const elements = camera.getSceneElements();
    const target = elements.find((el) =>
      id === 'game' ? el.customData?.archiveMaterialPath === gamePath : el.id === id,
    );
    if (!target && id !== 'all') throw Error('Fehlendes Material: ' + id);
    const scene = target ? [target] : [...elements];
    if (!target && document.querySelector('.pil.library')) scene.push({ ...elements[0], ...slot });
    const left = Math.min(...scene.map((e) => e.x)),
      top = Math.min(...scene.map((e) => e.y));
    const w = Math.max(...scene.map((e) => e.x + e.width)) - left;
    const h = Math.max(...scene.map((e) => e.y + e.height)) - top;
    const state = camera.getAppState();
    const tray = document.querySelector('.lesson-material-panel[data-state="open"]');
    const width = state.width - (tray?.clientWidth ?? 0);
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
  mark: () => signal('intro', 'mark'),
  play: (id: 'video' | 'answer', playing: boolean) => signal(id, playing ? 'play' : 'pause'),
  quiz(action: 'blue' | 'orange' | 'resolve') {
    const el = workspace()
      .camera.getSceneElements()
      .find((e) => e.customData?.archiveMaterialPath === gamePath);
    if (el) signal(el.id, action);
  },
  gamePoint,
  async placeGame() {
    const { port } = workspace();
    const collection = await loadLessonMaterials('lesson-speed');
    if (active?.port !== port) return;
    const game = collection.materials.find((m) => m.path === 'interaktiv/duell');
    if (!game || game.kind !== 'interactive') throw Error('Das Spiel fehlt.');
    gamePath = collection.basis.archivePath + '/' + game.path;
    const { x, y } = gamePoint();
    port.placeInteractiveHtml(
      { ...game, title: game.name, lessonId: 'lesson-speed', archiveMaterialPath: gamePath },
      { clientX: x, clientY: y },
    );
  },
};
