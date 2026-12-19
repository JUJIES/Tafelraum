import type { Tutorial, TutorialSession } from '../../tutorial';
import { middle } from '../../timeline';
import lines from './narration.json';
import cover from './cover.png';
import { board } from './board';
import { Overlay } from './overlay';

const find = (selector: string) => document.querySelector<HTMLElement>(selector);
const byName = (selector: string, text: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(selector)).find((el) => el.innerText.trim() === text);
const side = '.archive-panel[aria-hidden="false"]';
const picker = '.class-picker-trigger';
const panel = '.lesson-material-panel[data-state="open"]';
const duell = panel + ' [data-material-path="interaktiv/duell"]';
const lesson = () => byName('.lesson-link-title', 'Wie schnell bist du eigentlich?')?.closest('button');
const material = 'button[data-chat-archive]';
const marker = 'button[data-color-tool="marker"]';
const room = '[aria-label="Raumansicht starten"]';
const fit = '[aria-label="Inhalt finden"]';
const canvas = '.workspace';

function create(): TutorialSession {
  let playing: 'video' | 'answer' | undefined;
  const show = (id: typeof playing) => {
    if (playing) board.play(playing, false);
    playing = id;
    if (playing) board.play(playing, true);
  };
  return {
    onPracticeCanvas: board.connect,
    Overlay,
    ready: () => !!find(fit + ':enabled') && !!find(picker) && board.ready(),
    prepare() {
      board.focus('all');
      if (!find(side)) find('.archive-toggle')?.click();
    },
    pause(frozen) {
      if (playing) board.play(playing, !frozen);
    },
    highlight({ beat }) {
      if (beat === 'canvas') return { surface: find(canvas), canvas: true, dim: false };
      if (beat === 'lesson') return { surface: lesson(), dim: false };
      const surfaces: Record<string, string> = {
        archive: side,
        classes: picker,
        subject: '.archive-subject > summary',
        series: '.archive-series > summary',
        controls: '.lesson-controls-bar',
        steps: '.lesson-controls-switch',
        toolbar: '.toolbar',
        panel,
        game: duell,
        settings: '.settings-popover',
      };
      const icons: Record<string, string> = {
        pause: '.lesson-controls-bar button[title="Pause"]',
        exit: '.lesson-controls-exit',
        room,
        material,
        marker,
        gear: '.settings-trigger',
        cap: '.lesson-controls-id',
      };
      if (beat in icons) return { icon: find(icons[beat]) };
      if (beat in surfaces) return { surface: find(surfaces[beat]), dim: false };
      return {};
    },
    async run({ present, from, chapterOf, mark, at, until, sleep, glide, press, release, hide }) {
      const after = (cue: keyof typeof lines) => from > chapterOf(cue);
      const tap = async (target: HTMLElement, action = () => target.click()) => {
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        await glide(() => middle(target));
        press();
        await sleep(115);
        action();
        release();
        await sleep(220);
        hide();
        await sleep(230);
      };
      const click = async (selector: string) => tap(await until(() => find(selector)));
      const focus = async (id: Parameters<typeof board.focus>[0]) => {
        await board.focus(id);
        await sleep(520);
      };
      await present('goal', async () => {
        await at(4150);
        mark('archive');
        await at(5400);
        mark('canvas');
        await at(6800);
        mark('room');
      });
      await present('tour');
      await present('practice', async () => {
        await at(1900);
        mark('archive');
      });
      await present('bar', async () => {
        mark('controls');
        await at(3000);
        mark('pause');
        await at(4300);
        mark('steps');
        await at(6600);
        mark('exit');
      });
      const chooseClass = async (animate: boolean) => {
        const button = await until(() => find(picker));
        if (animate) await tap(button);
        else button.click();
        const option = await until(() => byName('.class-picker-option', '8b'));
        if (animate) await tap(option);
        else option.click();
        await until(lesson);
      };
      await present('archive', async () => {
        mark('classes');
        await chooseClass(true);
        mark('archive');
        await at(5600);
        mark('subject');
      });
      if (after('archive') && !lesson()) await chooseClass(false);
      await present('lesson', async () => {
        mark('series');
        await at(4450);
        mark('lesson');
        await tap(await until(lesson));
      });
      if (after('lesson') && !lesson()?.hasAttribute('aria-current')) lesson()?.click();
      await until(() => board.ready());
      if (find(side)) {
        if (after('canvas')) find('.archive-toggle')?.click();
        else await click('.archive-toggle');
        await sleep(340);
      }
      if (!after('canvas')) await focus('all');
      await present('canvas', async () => {
        mark('canvas');
        await at(4400);
        mark('');
      });
      await present('zoom', async () => {
        mark('pan');
        await at(1850);
        mark('zoom');
        await focus('intro');
      });
      if (from === chapterOf('question')) await focus('intro');
      await present('question');
      await present('tools', async () => {
        await at(2700);
        mark('toolbar');
        await at(3900);
        mark('marker');
        await click(marker);
        await at(5450);
        mark('');
        window.dispatchEvent(new PointerEvent('pointerdown'));
        await board.mark();
        await sleep(1600);
        await click('.tool-button[aria-keyshortcuts="Space"]');
      });
      if (after('tools')) await board.mark();
      await present('video', async () => {
        await at(5550);
        await focus('video');
      });
      await present(
        'play',
        async () => {
          show('video');
          await at(6600);
          show(undefined);
        },
        async () => {
          const video = await until(() => find('[data-canvas-element-id="video"] iframe'));
          await glide(() => {
            const r = video.getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height * 0.863 };
          });
          press();
          await sleep(100);
          release();
          hide();
        },
      );
      await present('library', async () => {
        await focus('all');
        await at(2400);
        mark('material');
        await click(material);
        await until(() => find(duell));
        mark('panel');
      });
      await present('game', async () => {
        const tile = await until(() => find(duell));
        tile.scrollIntoView({ block: 'nearest' });
        mark('game');
        await at(3500);
        const start = () => middle(tile.querySelector<HTMLElement>('[draggable="true"]') ?? tile);
        await glide(start);
        await at(4850);
        press();
        mark('drag');
        await glide(() => board.gamePoint(), { origin: start(), move: 4850, arrive: 6860 });
        release();
        hide();
        mark('');
        await board.placeGame();
        await sleep(450);
        await click(panel + ' [aria-label="Material schließen"]');
        await focus('game');
        const quiz = await until(() => find('.interactive-html-canvas-frame iframe[src*="duell"]'));
        // Normalised hit points of this fixed 16:9 sandbox. The material itself
        // resolves actions by label. The pointer follows its current screen rect.
        const choose = async (choice: 'blue' | 'orange' | 'resolve', x: number, y: number) => {
          await glide(() => {
            const r = quiz.getBoundingClientRect();
            return { x: r.left + r.width * x, y: r.top + r.height * y };
          });
          press();
          await sleep(90);
          board.quiz(choice);
          release();
          hide();
          await sleep(280);
        };
        await choose('blue', 0.7, 0.58);
        await choose('orange', 0.516, 0.746);
        await choose('resolve', 0.881, 0.891);
        await sleep(1900);
      });
      if (after('game')) await board.placeGame();
      await present('room', async () => {
        await focus('sheet');
        await at(7050);
        mark('room');
      });
      await present('view', async () => {
        mark('projection');
        await at(5000);
        await focus('answer');
      });
      await present(
        'solution',
        async () => {
          await at(450);
          show('answer');
        },
        async () => {
          if (from === chapterOf('solution')) await focus('answer');
        },
      );
      await present('result', async () => {
        await at(9450);
        show(undefined);
      });
      await present('origin', async () => {
        await focus('all');
      });
      await present('assistant');
      if (from === chapterOf('settings')) await focus('all');
      await present('settings', async () => {
        mark('gear');
        await click('.settings-trigger');
        mark('settings');
        await at(4600);
        mark('');
        find('.settings-trigger')?.click();
      });
      await present('bye', async () => {
        await at(3650);
        mark('cap');
        await at(5300);
        mark('');
      });
    },
  };
}

export default {
  id: 'welcome',
  format: 'demo',
  order: 0,
  initialLessonId: 'lesson-speed',
  title: 'Willkommen bei Tafelraum',
  summary: 'Eine Physikstunde von der Vorbereitung bis zur Auswertung',
  intro:
    'Begleite die 8b durch eine Physikstunde. Du kannst in Ruhe zuschauen. Deine eigene Tafel bleibt unverändert.',
  duration: 'ca. 4 Min.',
  images: [{ src: cover, alt: 'Mika und Lina auf der Laufbahn' }],
  lines,
  audio: import.meta.glob<string>('./audio/*.mp3', { eager: true, query: '?url', import: 'default' }),
  chapters: [
    { id: 'start', title: 'Willkommen', cues: ['goal', 'tour'] },
    { id: 'practice', title: 'Übungsumgebung', cues: ['practice', 'bar'] },
    { id: 'archive', title: 'Unterrichtsarchiv', cues: ['archive', 'lesson'] },
    { id: 'canvas', title: 'Digitale Tafel', cues: ['canvas', 'zoom'] },
    { id: 'tools', title: 'Werkzeuge', cues: ['question', 'tools'] },
    { id: 'video', title: 'Erklärvideo', cues: ['video', 'play'] },
    { id: 'library', title: 'Materialablage', cues: ['library', 'game'] },
    { id: 'room', title: 'Raumansicht', cues: ['room', 'view'] },
    { id: 'solution', title: 'Auswertung', cues: ['solution', 'result'] },
    { id: 'assistant', title: 'Unterrichtsassistent', cues: ['origin', 'assistant'] },
    { id: 'settings', title: 'Weiterlernen', cues: ['settings', 'bye'] },
  ],
  create,
} satisfies Tutorial;
