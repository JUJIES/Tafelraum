import type { Tutorial, TutorialSession } from '../../tutorial';
import { middle } from '../../timeline';
import { guideActions, materialGrip, setArchiveOpen } from '../../actions';
import { find, targets } from '../../targets';
import chapters from './chapters.json';
import timing from './timing.json';
import chat from './chat.json';
import lines from './narration.json';
import cover from './assets/einstieg.png';
import { board } from './board';
import { Overlay } from './overlay';

const { side, picker, panel, material, marker, room, fit, canvas, archiveToggle } = targets;
const worksheet = targets.row(board.sheetPath);
const physics = targets.subject('subject-physics');
const motion = targets.series('series-motion');
const speed = targets.lesson('lesson-speed');
const lesson = () => find(speed);

function create(): TutorialSession {
  let playing = false;
  return {
    practiceChat: {
      lessonId: 'lesson-speed',
      messages: chat.map(({ frage, antwort }) => ({ question: frage, answer: antwort })),
    },
    onPracticeCanvas: board.connect,
    pointerMaterial: ({ step, beat }) =>
      step === 'worksheet' && beat === 'drag'
        ? { source: find(worksheet), title: board.sheetPath, kind: 'pdf' }
        : undefined,
    Overlay,
    ready: () => !!find(fit + ':enabled') && !!find(picker) && board.startReady(),
    prepare() {
      setArchiveOpen(true);
    },
    pause(frozen) {
      if (playing) board.command(frozen ? 'pause' : 'resume');
    },
    caption({ step, beat }) {
      // Keep long closing takes clear of the material tray and board.
      if (step === 'recap') {
        const sentences = lines.recap.split(/(?<=\.) /);
        if (beat === 'toolbar') return sentences[4];
        if (beat === 'canvas' || beat === 'toCanvas') return sentences[3];
        if (beat === 'panel' || beat === 'toPanel') return sentences[2];
        return sentences.slice(0, 2).join(' ');
      }
      if (step === 'formats') {
        const sentences = lines.formats.split(/(?<=\.) /);
        if (beat === 'worksheet') return sentences[2];
        if (beat === 'simulation' || beat === 'calculation') return sentences[1];
        return sentences[0];
      }
    },
    highlight({ beat, step }) {
      if (step === 'formats') {
        const materials = { image: 'intro', simulation: 'video', calculation: 'calculation', worksheet: 'sheet' } as const;
        if (beat in materials) {
          const region = board.region(materials[beat as keyof typeof materials]);
          return region ? { surface: find(canvas), region } : {};
        }
      }
      if (beat === 'canvas') return { surface: find(canvas), canvas: true, dim: false };
      if (beat === 'lesson') return { surface: lesson(), dim: false };
      const surfaces: Record<string, string> = {
        archive: side,
        classes: picker,
        current: targets.classOption('class-start'),
        eighth: targets.classOption('class-8b'),
        subject: physics,
        series: motion,
        controls: targets.bar,
        steps: targets.steps,
        toolbar: targets.toolbar,
        panel,
        worksheet,
        settings: targets.settings,
      };
      const icons: Record<string, string> = {
        pause: targets.pause,
        exit: targets.exit,
        room,
        material,
        marker,
        assistant: targets.assistant,
        gear: targets.gear,
        cap: targets.lessons,
      };
      if (beat in icons) return { icon: find(icons[beat]) };
      if (beat in surfaces) return { surface: find(surfaces[beat]), dim: false };
      return {};
    },
    async run(timeline) {
      const { present, from, chapterOf, mark, at, until, sleep, glide, press, release, hide } = timeline;
      const { click, activate, drag, tool, openMaterials } = guideActions(timeline);
      const after = (cue: keyof typeof lines) => from > chapterOf(cue);
      const focus = async (id: Parameters<typeof board.focus>[0]) => {
        await board.focus(id);
        await sleep(520);
      };
      await present('goal', async () => {
        await at(timing.goal.archive);
        mark('archive');
        await at(6000);
        mark('');
        await click(archiveToggle);
        await at(timing.goal.canvas);
        mark('canvas');
        await at(timing.goal.assistant);
        mark('assistant');
        const edge = await until(() => find(targets.assistant));
        await glide(() => middle(edge));
        mark('');
        await at(timing.goal.open - 115);
        mark('chatIntro');
        await activate(edge);
        const close = await until(() => find(targets.chatClose));
        await at(17400);
        await click(close);
        await until(() => find(targets.assistant));
        mark('');
        await sleep(350);
      });
      await present('tour');
      await present('practice', async () => {
        if (!find(side)) await click(archiveToggle);
        await at(1900);
        mark('archive');
      });
      await present('bar', async () => {
        mark('controls');
        await at(2740);
        mark('pause');
        await at(3910);
        mark('steps');
        await at(6320);
        mark('exit');
      });
      const pointAt = async (selector: string) => {
        const node = await until(() => find(selector));
        await glide(() => middle(node));
        return node;
      };
      const eighth = targets.classOption('class-8b');
      await present('archive', async () => {
        mark('classes');
        const button = await pointAt(picker);
        await at(timing.archive.menu - 115);
        await activate(button);
        await until(() => find(eighth));
        await at(timing.archive.current);
        mark('current');
        await at(timing.archive.eighth);
        mark('eighth');
        const option = await pointAt(eighth);
        await at(timing.archive.select - 115);
        await activate(option);
        // Only the guided route starts with closed folders. Direct entries
        // keep the app's normal expanded tree and open the lesson immediately.
        const subject = await until(() => find(physics));
        for (const summary of [subject, find(motion)]) {
          const folder = summary?.closest('details');
          if (folder) folder.open = false;
        }
        mark('classes');
        await at(timing.archive.subject);
        mark('subject');
        await pointAt(physics);
        await at(timing.archive.expand - 115);
        await activate(subject);
        await until(() => subject.closest('details')?.open);
      });
      if (after('archive') && !lesson()) {
        (await until(() => find(picker))).click();
        (await until(() => find(eighth))).click();
        await until(lesson);
      }
      await present('lesson', async () => {
        mark('series');
        const series = await pointAt(motion);
        await at(timing.lesson.expand - 115);
        await activate(series);
        await until(() => series.closest('details')?.open);
        await at(4050);
        mark('lesson');
        const item = await pointAt(speed);
        await at(timing.lesson.select - 115);
        await activate(item);
        await until(board.ready);
        mark('');
        board.focus('all');
        await sleep(1550);
      });
      if (after('lesson')) {
        lesson()?.click();
        await until(board.ready);
      }
      if (find(side)) {
        if (after('lesson')) find(archiveToggle)?.click();
        else await click(archiveToggle);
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
      const highlightValues = async (animate: boolean) => {
        const pen = await tool(marker);
        if (animate) {
          mark('marker');
          await glide(() => middle(pen));
          await activate(pen);
        } else pen.click();
        await until(() => pen.getAttribute('aria-pressed') === 'true');
        const rows = board.markerTargets();
        if (animate) {
          await at(5350);
          mark('');
        }
        let origin = middle(pen);
        for (const [index, row] of rows.entries()) {
          const start = index === 0 ? 5350 : 6830;
          const down = index === 0 ? 6070 : 7330;
          const up = index === 0 ? 6730 : 8060;
          if (animate) {
            await at(start);
            await glide(row.start, { origin, move: start, arrive: down });
            await at(down);
            press();
          }
          board.ink('pointerdown', row.start());
          if (animate) {
            await glide(row.end, { origin: row.start(), move: down, arrive: up }, (point) =>
              board.ink('pointermove', point),
            );
          } else board.ink('pointermove', row.end());
          origin = row.end();
          board.ink('pointerup', origin);
          release();
        }
        const target = await tool(targets.hand);
        if (animate) {
          await at(8260);
          await glide(() => middle(target), { origin, move: 8260, arrive: 9180 });
          await activate(target);
        } else target.click();
        hide();
      };
      await present('tools', async () => {
        await at(2700);
        mark('toolbar');
        await at(3900);
        await highlightValues(true);
      });
      if (after('tools')) await highlightValues(false);
      await present('video', async () => {
        await at(4100);
        await focus('video');
      });
      const tapControl = async (control: 'play' | 'next') => {
        press();
        await sleep(100);
        board.command(control);
        playing = true;
        release();
      };
      await present(
        'play',
        async () => {
          await at(200);
          await tapControl('play');
          await sleep(220);
          hide();
          await at(6500);
          playing = false;
        },
        async () => {
          await glide(await board.controlTarget('play', until));
        },
      );
      // Keep the pointer over the real Next control between handwritten steps.
      const advance = async (when: number) => {
        await at(when - 100);
        await tapControl('next');
      };
      await present(
        'presentation',
        async () => {
          await at(timing.presentation.focus);
          mark('presentation');
          await focus('calculation');
          await at(4200);
          await glide(await board.controlTarget('next', until));
        },
        async () => {
          if (from === chapterOf('solution')) await focus('video');
        },
      );
      await present('solution', async () => {
        await advance(timing.solution.given);
        await advance(timing.solution.formula);
      });
      await present('result', async () => {
        await advance(timing.result.insert);
        await advance(timing.result.calculate);
        await advance(timing.result.compare);
        await sleep(260);
        hide();
        await sleep(5000);
        playing = false;
      });
      if (after('solution')) await board.setCalculationStep(5, until);
      await present('library', async () => {
        await focus('library');
        await at(2400);
        const trigger = await tool(material);
        mark('material');
        await openMaterials(trigger, true);
        await until(() => find(worksheet));
        mark('panel');
        await focus('library');
      });
      await present('worksheet', async () => {
        const tile = await until(() => find(worksheet));
        const start = materialGrip(tile);
        await glide(start);
        await at(timing.worksheet.worksheet);
        mark('worksheet');
        await at(timing.worksheet.drag);
        press();
        mark('drag');
        await drag(start(), board.sheetPoint, { move: timing.worksheet.drag, arrive: 4490 });
        release();
        hide();
        mark('');
        await board.placeSheet();
        await sleep(450);
        await click(targets.materialClose);
        await focus('sheet');
      });
      if (after('worksheet')) await board.placeSheet();
      await present('room', async () => {
        if (from === chapterOf('room')) await focus('sheet');
        await at(timing.room.room);
        mark('room');
      });
      await present('view', async () => {
        await at(timing.view.projection);
        mark('projection');
        await at(4800);
        await focus('calculation');
      });
      await present('origin', async () => {
        await focus('all');
      });
      await present('assistant', async () => {
        mark('assistant');
        await click(targets.assistant);
        mark('');
        const history = await until(() => find(targets.history));
        const answer = await until(() => find(targets.answer));
        await focus('all');
        await at(8500);
        // Keep the teacher's request visible until the narration names the result.
        const position = Math.min(
          history.scrollHeight - history.clientHeight,
          history.scrollTop + answer.getBoundingClientRect().top - history.getBoundingClientRect().top,
        );
        const steps = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 40;
        for (let i = 1; i <= steps; i++) {
          await at(8500 + (i / steps) * 950);
          history.scrollTop = (position * (1 - Math.cos((Math.PI * i) / steps))) / 2;
        }
        mark('chatAnswer');
      });
      if (find(targets.chat)) {
        await click(targets.chatClose);
        await focus('all');
      }
      if (from === chapterOf('settings')) await focus('all');
      await present('settings', async () => {
        mark('gear');
        await click(targets.gear);
        mark('settings');
        await at(4600);
        mark('');
        find(targets.gear)?.click();
      });
      await present('recap', async () => {
        await click(archiveToggle);
        await until(() => find(side));
        board.focus('all');
        await at(timing.recap.archive);
        mark('archive');
        await at(timing.recap.panel - 3600);
        mark('toPanel');
        await click(archiveToggle);
        await openMaterials(await tool(material), true);
        await until(() => find(panel));
        board.focus('all');
        await at(timing.recap.panel);
        mark('panel');
        await at(timing.recap.canvas - 1900);
        mark('toCanvas');
        await click(targets.materialClose);
        board.focus('all');
        await at(timing.recap.canvas);
        mark('canvas');
        await at(timing.recap.toolbar);
        mark('toolbar');
      }, async () => {
        if (from === chapterOf('recap')) await focus('all');
      });
      await present('formats', async () => {
        await at(timing.formats.assistant);
        mark('assistant');
        for (const id of ['image', 'simulation', 'calculation', 'worksheet'] as const) {
          await at(timing.formats[id]);
          mark(id);
        }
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
  initialLessonId: 'lesson-start',
  title: 'Willkommen bei Tafelraum',
  summary: 'Eine Physikstunde von der Vorbereitung bis zur Auswertung',
  intro:
    'Begleite die 8b durch eine Physikstunde. Du kannst in Ruhe zuschauen. Deine eigene Tafel bleibt unverändert.',
  duration: 'ca. 5 Min.',
  images: [{ src: cover, alt: 'Wer ist schneller? Mika läuft 60 m in 12 s, Lina 100 m in 25 s.' }],
  lines,
  audio: import.meta.glob<string>('./audio/*.mp3', { eager: true, query: '?url', import: 'default' }),
  chapters,
  create,
} satisfies Tutorial;
