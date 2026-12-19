import type { CanvasPort, CanvasViewportPoint } from '../../../src/canvas/canvas-port';
import type { Tutorial, TutorialSession } from '../../tutorial';
import { middle } from '../../timeline';
import lines from './narration.json';
import timing from './timing.json';
import morning from '../../Morgen.png';
import night from '../../Nacht.png';
import { createElement, useEffect } from 'react';
import { DropTarget } from './drop-target';
import './materials.css';

type Point = ReturnType<typeof middle>;
const find = (selector: string) => document.querySelector<HTMLElement>(selector);
const panel = '.lesson-material-panel[data-state="open"]';
const row = (name: string) => find(panel + ' [data-material-path="' + name + '.png"]');
const button = () => document.querySelector<HTMLButtonElement>('button[data-chat-archive]');
const board = () => find('.workspace');
const closeSidebar = () =>
  document.querySelector<HTMLButtonElement>('.archive-toggle[aria-label="Unterricht schließen"]')?.click();
const used = (name: string) => row(name)?.dataset.used === 'true';
const rect = (el: HTMLElement) => el.getBoundingClientRect();
function targets() {
  const area = rect(board()!);
  const end = find(panel)?.getBoundingClientRect().left ?? area.right;
  const span = end - area.left;
  const y = area.top + area.height * 0.57;
  return {
    first: { x: area.left + Math.max(174, span * 0.265), y },
    second: { x: area.left + Math.min(span - 82, Math.max(406, span * 0.75)), y },
  };
}

// One guide per isolated lesson frame. Keep the scene anchor across panel close/reopen.
function create(): TutorialSession {
  let anchorDrop: CanvasPort['anchorMaterialDrop'] | undefined;
  let dragging = false;
  let nightCenter: (() => CanvasViewportPoint) | undefined;
  const dropGuide = {
    connect(anchor: CanvasPort['anchorMaterialDrop']) {
      anchorDrop = anchor;
      return () => {
        anchorDrop = undefined;
      };
    },
    snap(path: string, point: CanvasViewportPoint) {
      if (path !== 'Nacht.png') return;
      const target = find('.guide-target');
      if (!target || !target.offsetWidth) return;
      const b = rect(target);
      if (
        point.clientX >= b.left &&
        point.clientX <= b.right &&
        point.clientY >= b.top &&
        point.clientY <= b.bottom
      )
        return nightCenter?.();
    },
  };

  function Overlay({ step, showHint }: { step: string; showHint: boolean }) {
    useEffect(() => {
      if (step !== 'try') return;
      let frame = 0;
      const update = () => {
        const area = board();
        const target = find('.guide-target');
        const center = nightCenter?.();
        if (area && target && center) {
          const bounds = rect(area);
          const end = find(panel)?.getBoundingClientRect().left ?? bounds.right;
          Object.assign(target.style, { left: center.clientX + 'px', top: center.clientY + 'px' });
          target.parentElement!.style.clipPath = `inset(${bounds.top}px ${innerWidth - end}px ${innerHeight - bounds.bottom}px ${bounds.left}px)`;
        }
        frame = requestAnimationFrame(update);
      };
      update();
      const target = find('.guide-target')!;
      dragging = false;
      const clear = () => target.classList.remove('ready');
      const start = (e: DragEvent) => {
        dragging = e.target instanceof Node && !!row('Nacht')?.contains(e.target);
      };
      const over = (e: DragEvent) => {
        if (!dragging) return;
        const onBoard =
          e.target instanceof Element && e.target.closest('.workspace') && !e.target.closest(panel);
        target.classList.toggle('ready', Boolean(onBoard && dropGuide.snap('Nacht.png', e)));
      };
      const leave = (e: DragEvent) => {
        if (!e.relatedTarget) clear();
      };
      const end = () => {
        dragging = false;
        clear();
      };
      document.addEventListener('dragstart', start, true);
      document.addEventListener('dragover', over, true);
      document.addEventListener('dragleave', leave, true);
      document.addEventListener('drop', end, true);
      document.addEventListener('dragend', end, true);
      return () => {
        cancelAnimationFrame(frame);
        document.removeEventListener('dragstart', start, true);
        document.removeEventListener('dragover', over, true);
        document.removeEventListener('dragleave', leave, true);
        document.removeEventListener('drop', end, true);
        document.removeEventListener('dragend', end, true);
      };
    }, [step]);
    return step === 'try' ? createElement(DropTarget, { showHint }) : null;
  }
  return {
    ready: () => !!anchorDrop && button()?.disabled === false,
    prepare: closeSidebar,
    materialDropGuide: dropGuide,
    Overlay,
    pointerImage: ({ step, beat }) =>
      beat === 'held' || step === 'drag' || (step === 'drop' && beat !== 'released') ? morning : undefined,
    async run({ from, chapterOf, sleep, until, present, at, mark, glide, move, press, release, hide }) {
      const trigger = await until(() => (button()?.disabled === false ? button() : null));
      closeSidebar();
      await until(() => anchorDrop);
      if (from > 0) await sleep(250);
      await present('goal');
      await present('canvas');
      await present('tools');
      trigger.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const openPanel = () => {
        if (!find(panel)) trigger.click();
      };
      await present('open', async () => {
        await at(timing.open.approach);
        await Promise.all([glide(() => middle(trigger)), at(timing.open.button).then(() => mark('button'))]);
        await at(timing.open.tap);
        move(middle(trigger));
        press();
        await at(timing.open.expand);
        openPanel();
        mark('expanded');
        await sleep(280);
        release();
        hide();
      });
      if (from > chapterOf('open')) openPanel();
      const image = await until(() => (row('Morgen')?.draggable ? row('Morgen') : null));
      await until(() => row('Nacht'));
      if (from >= chapterOf('pick')) await sleep(300);
      await present('library');
      await present('panel', async () => {
        await at(timing.panel.morning);
        mark('morning');
        await at(timing.panel.night);
        mark('night');
      });
      await present('compare', async () => {
        await at(timing.compare.canvas);
        mark('canvas');
      });
      await present('purpose');
      const thumbnail = image.querySelector<HTMLElement>('.lesson-material-thumb') ?? image;
      const pickup = () => middle(thumbnail);
      const dataTransfer = new DataTransfer();
      const drag = (type: string, el: HTMLElement, at: { x: number; y: number }) =>
        el.dispatchEvent(
          new DragEvent(type, {
            bubbles: true,
            cancelable: true,
            dataTransfer,
            clientX: at.x,
            clientY: at.y,
          }),
        );
      let startPoint: Point | undefined;
      const hold = () => {
        const point = pickup();
        if (!drag('dragstart', image, point)) throw Error('Drag unavailable');
        startPoint = point;
      };
      try {
        await present(
          'pick',
          async () => {
            await at(timing.pick.press);
            press();
            await at(timing.pick.hold);
            hold();
            mark('held');
            release();
          },
          () => glide(pickup),
        );
        if (from > chapterOf('pick')) hold();
        await present('drag', async () => {
          await at(timing.drag.move);
          if (!startPoint) throw Error('Missing pickup');
          await glide(() => targets().first, { origin: startPoint, ...timing.drag });
        });
        const placeMorning = async () => {
          if (from <= chapterOf('pick')) await at(timing.drop.release);
          const { first, second } = targets();
          if (!anchorDrop) throw Error('Canvas unavailable');
          nightCenter = anchorDrop({ clientX: second.x, clientY: second.y });
          move(first);
          drag('drop', board()!, first);
          drag('dragend', image, first);
          startPoint = undefined;
          hide();
          mark('released');
          await until(() => used('Morgen'));
        };
        if (from > chapterOf('pick')) await placeMorning();
        else await present('drop', placeMorning);
      } finally {
        if (startPoint) drag('dragend', image, startPoint);
      }
      await present('placed', async () => {
        await at(timing.placed.check);
        mark('check');
      });
      mark('');
    },
    highlight({ step, beat }) {
      const iconHost =
        step === 'placed' && beat === 'check'
          ? row('Morgen')?.querySelector<HTMLElement>('.lesson-material-used')
          : (step === 'open' && beat === 'button') || step === 'reopen'
            ? button()
            : null;
      const anchor = (() => {
        switch (step) {
          case 'canvas':
            return board();
          case 'tools':
            return find('nav.toolbar');
          case 'open':
            return beat === 'expanded' ? find(panel) : null;
          case 'library':
            return find(panel);
          case 'panel':
            if (beat === 'morning') return row('Morgen');
            if (beat === 'night') return row('Nacht');
            return find(panel);
          case 'compare':
            return beat === 'canvas' ? board() : find(panel);
          case 'purpose':
          case 'pick':
          case 'missing':
            return row('Morgen');
          case 'try':
            return row('Nacht');
          default:
            return null;
        }
      })();

      return {
        surface: anchor,
        icon: iconHost,
        canvas: !!anchor && anchor === board(),
        dim: step !== 'purpose',
      };
    },
    practice: {
      attributes: ['data-state', 'data-used'],
      allow(event, step) {
        const target = event.target;
        if (!(target instanceof Element)) return false;
        if (
          event instanceof KeyboardEvent &&
          (event.altKey || event.ctrlKey || event.metaKey || !['Enter', ' '].includes(event.key))
        )
          return false;
        if (['paste', 'cut', 'beforeinput', 'contextmenu', 'dblclick'].includes(event.type)) return false;
        if (event.type === 'drop')
          return dragging && !!target.closest('.workspace') && !target.closest(panel);
        if (step === 'reopen') return !!target.closest('button[data-chat-archive]');
        if (target.closest(panel)) {
          if (target.closest('button[aria-label="Material schließen"]')) return true;
          if (!row(step === 'missing' ? 'Morgen' : 'Nacht')?.contains(target)) return false;
          return !target.closest('button') || !!target.closest('.lesson-material-insert');
        }
        // Keep panning and zooming available; disable tool and navigation changes.
        return (
          !!target.closest('.canvas-engine') &&
          !target.closest('button, input, [contenteditable]') &&
          event.type !== 'dragstart'
        );
      },
      evaluate() {
        if (!find(panel)) return { cue: 'reopen' };
        if (!row('Nacht') || !row('Morgen')) return null;
        if (used('Morgen') && used('Nacht')) return { cue: 'done', complete: true };
        return { cue: used('Morgen') ? 'try' : 'missing' };
      },
      finish() {
        find(panel)?.querySelector<HTMLButtonElement>('button[aria-label="Material schließen"]')?.click();
      },
    },
  };
}
export default {
  id: 'materials',
  order: 1,
  title: 'Materialien platzieren',
  summary: 'Bilder aus der Ablage auf die Tafel ziehen',
  intro:
    'Ich zeige dir, wie du ein Bild aus der Materialablage auf die Tafel ziehst. Beim zweiten Bild bist du dran.',
  duration: 'ca. 2 Min.',
  images: [
    { src: morning, alt: 'Sonnenaufgang am See' },
    { src: night, alt: 'Mondnacht am See' },
  ],
  lines,
  audio: import.meta.glob<string>('./audio/*.mp3', { eager: true, query: '?url', import: 'default' }),
  chapters: [
    { id: 'goal', title: 'Einführung', cues: ['goal'] },
    { id: 'canvas', title: 'Die Arbeitsfläche', cues: ['canvas', 'tools'] },
    { id: 'open', title: 'Materialablage öffnen', cues: ['open'] },
    { id: 'library', title: 'Material kennenlernen', cues: ['library', 'panel', 'compare', 'purpose'] },
    { id: 'pick', title: 'Ein Bild platzieren', cues: ['pick', 'drag', 'drop'] },
    { id: 'placed', title: 'Das Häkchen entdecken', cues: ['placed'] },
    { id: 'try', title: 'Selbst ausprobieren', cues: ['try', 'reopen', 'missing', 'done'] },
  ],
  create,
} satisfies Tutorial;
