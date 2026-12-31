import key1 from './effects/key1.mp3?no-inline';
import key2 from './effects/key2.mp3?no-inline';
import key3 from './effects/key3.mp3?no-inline';
import clickSound from './effects/click.mp3?no-inline';
import dropSound from './effects/drop.mp3?no-inline';
import type { Tutorial, TutorialSession } from '../../tutorial';
import { middle } from '../../timeline';
import { guideActions, materialGrip, setArchiveOpen } from '../../actions';
import { find, targets, toolbarIcons } from '../../targets';
import { getUiLocale, t } from '../../../src/i18n';
import englishChapters from './en/chapters.json';
import englishLines from './en/narration.json';
import speechTiming from './en/sync.json';
import englishSheet from './assets/en/sheet-preview.png';
import englishCover from './assets/en/observation.png';
import chapters from './chapters.json';
import timing from './timing.json';
import pauseAfterMs from './pauseAfterMs.json';
import { welcomeChat } from './welcome-chat';
import germanLines from './narration.json';
import germanSheet from './assets/glasbogen/blatt.png';
import cover from './assets/beobachtung.png';
import { board } from './board';
import { Overlay } from './overlay';

const english = getUiLocale() === 'en';
const lines = english ? englishLines : germanLines;
const sheetImage = english ? englishSheet : germanSheet;
const { side, picker, panel, material, marker, room, fit, canvas, archiveToggle } = targets;
const worksheet = targets.row(board.sheetPath);
const keySheet = targets.row(board.keyPath);
const keyExplanationMs = 5841;
const physics = targets.subject('subject-physics');
const heatSeries = targets.series('series-heat');
const waterLesson = targets.lesson('lesson-water');
const lesson = () => find(waterLesson);

// Spoken sentence boundaries, independent of pointer travel and clicks.
const phrases = {
  canvas: { image: timing.canvas.image },
  question: { wait: 2845, cubes: 6072, drops: 9609 },
  lead: { guiding: 4340 },
  video: { presentation: 1990, model: 4370 },
  lens: { arrangement: 3085, liquid: 6465, change: 8958, vapour: 10627 },
  compare: { explanation: 3086 },
};

function create(): TutorialSession {
  let sheetPixels: ImageBitmap | undefined;
  let chatFocus: HTMLElement | null = null;
  let promptText = '';
  let showModels = false;
  const modelExample = {
    model: 'gpt-6.3-astra', effort: 'high',
    models: [
      { slug: 'gpt-6.3-astra', label: 'GPT-6.3-Astra', efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'] },
      { slug: 'gpt-6.1-sol', label: 'GPT-6.1 Sol' },
    ],
  };
  const listeners = new Set<() => void>();
  const displayModels = (visible: boolean) => {
    showModels = visible;
    listeners.forEach(notify => notify());
  };
  const prompt = english ? 'Plan a lesson on the three states of water.' : lines.create.slice(lines.create.indexOf(': ') + 2);

  return {
    practiceChat: {
      ...welcomeChat(english ? 'en' : 'de'),
      modelPreview: {
        subscribe(notify) {
          listeners.add(notify);
          return () => listeners.delete(notify);
        },
        getSnapshot: () => showModels ? modelExample : undefined,
      },
      prompt: {
        lessonId: 'lesson-start',
        getSnapshot: () => promptText,
        subscribe(notify) {
          listeners.add(notify);
          return () => listeners.delete(notify);
        },
      },
    },
    onPracticeCanvas: board.connect,
    pointerMaterial: ({ step, beat }) =>
      step === 'worksheet' && beat === 'drag'
        ? { source: find(worksheet), title: board.sheetPath, kind: 'interactive', pixels: sheetPixels }
        : step === 'keySheet' && beat === 'drag'
        ? { source: find(keySheet), title: board.keyPath, kind: 'pdf' }
        : undefined,
    Overlay,
    ready: () => !!find(fit + ':enabled') && !!find(picker) && board.startReady(),
    prepare() {
      setArchiveOpen(true);
    },
    pause(frozen) {
      board.command(frozen ? 'pause' : 'resume');
    },
    caption({ step, beat }) {
      if (step === 'goal') return lines[step].split(/(?<=[.!]) /)[beat ? 1 : 0];
      if (step === 'purpose') {
        const parts = lines.purpose.split(/(?<=\.) /);
        return parts[beat === 'together' ? 2 : beat === 'workflow' ? 1 : 0];
      }
      if (step === 'practice') {
        const parts = lines.practice.split(/(?<=\.) /);
        return parts[Math.max(0, ['', 'locked', 'safe'].indexOf(beat))];
      }
      if (step === 'worksheet') {
        const parts = lines.worksheet.split(/(?<=\.) /);
        return parts[beat === 'used' ? 1 : beat === 'exercise' ? 2 : 0];
      }
      if (step === 'answers') {
        const parts = lines.answers.split(/(?<=[.?]) /);
        return parts[Math.max(0, ['', 'text', 'askIce', 'ice', 'askWater', 'water', 'typed'].indexOf(beat))];
      }
      if (step === 'student') return lines.student.split(/(?<=\.) /)[beat === 'large' ? 1 : beat === 'back' || beat === 'closing' ? 2 : 0];
      if (step === 'canvas' || step === 'question' || step === 'lead' || step === 'video' || step === 'lens' || step === 'compare') {
        const parts = lines[step].split(/(?<=[.?]) /);
        return parts[Math.max(0, Object.keys(phrases[step]).indexOf(beat === 'uncover' && step === 'video' ? 'presentation' : beat) + 1)];
      }
      // Reveal each observation and result only as the teacher says it.
      if (step === 'play' || step === 'solution' || step === 'result') {
        const parts = lines[step].split(/(?<=[.?]) /);
        return parts[beat === 'droplets' ? 3 : beat === 'explain' ? 2 : beat === 'advance' ? 1 : 0];
      }
      // Speak each sentence with its subject. An approaching pointer does not advance the text.
      if (step === 'settings') {
        const parts = lines.settings.split(/(?<=[.?]) /);
        const sentence = ['', 'material', 'independent', 'connect', 'example', 'stay', 'assistant', 'models', 'quota', 'disabled'];
        const current = beat === 'gear' || beat === 'account' ? 'connect'
          : beat === 'film' || beat === 'worksheet' ? 'example'
          : beat === 'modelList' || beat === 'modelEffort' ? 'assistant' : beat;
        return parts[Math.max(0, sentence.indexOf(current))];
      }
      if (step === 'assistant') {
        const sentences = lines.assistant.split(/(?<=\.) /);
        if (beat === 'chatArrange') return sentences[5];
        if (beat === 'chatExercise') return sentences[4];
        if (beat === 'chatAnswer') return sentences[3];
        if (beat === 'chatRequest' || (beat === 'chatScroll' && chatFocus?.matches(targets.question))) return sentences[2];
        if (beat === 'chatQuestion' || (beat === 'chatScroll' && chatFocus)) return sentences[1];
        return sentences[0];
      }
      if (step === 'formats') {
        const sentences = lines.formats.split(/(?<=\.) /);
        if (beat === 'seriesSummary') return sentences[3];
        if (beat === 'worksheet') return sentences[2];
        if (beat === 'film') return sentences[1];
        return sentences[0];
      }
      if (step === 'bye') {
        const sentences = lines.bye.split(/(?<=[.!?]) /);
        return sentences[Math.max(0, ['', 'exit'].indexOf(beat))];
      }
    },
    highlight({ beat, step }) {
      if (beat === 'chatQuestion' || beat === 'chatRequest' || beat === 'chatAnswer')
        return { surface: chatFocus, dim: false };
      if (beat === 'private' || step === 'answers' || (step === 'student' && beat === 'back')) return {surface: find(canvas), region: board.region('key'), dim: false};
      if (beat === 'chatExercise' || beat === 'originImage') {
        const region = board.region(beat === 'originImage' ? 'intro' : 'sheet');
        return region ? { surface: find(canvas), region, dim: false } : {};
      }
      if (step === 'formats' || step === 'canvas' || step === 'settings') {
        const materials = { image: step === 'canvas' ? 'observation' : 'intro', film: 'video', worksheet: 'sheet' } as const;
        if (beat in materials) {
          const region = board.region(materials[beat as keyof typeof materials]);
          return region ? { surface: find(canvas), region, pulse: step === 'canvas' ? 'twice' : 'once' } : {};
        }
      }
      if (beat === 'toolbar') return { surface: find(targets.toolbar), panel: true, dim: false, icon: toolbarIcons() };
      if (beat === 'chatIntro') return { surface: find(targets.chat), panel: true, dim: false, pulse: 'once' };
      if (beat === 'assistant') {
        const edge = find(targets.assistant);
        return { surface: edge ?? find(targets.chat), panel: true, dim: false, icon: edge };
      }
      const recap = step === 'recap';
      if (beat === 'canvas') return { surface: find(canvas), canvas: true, dim: false, pulse: recap ? 'once' : 'twice' };
      const surfaces: Record<string, string> = {
        archive: side,
        classes: picker,
        eighth: targets.classOption('class-8b'),
        subject: targets.subject('subject-start'),
        series: targets.series('series-start'),
        lesson: targets.lesson('lesson-start'),
        steps: targets.steps,
        panel,
        worksheet,
        keySheet,
        account: targets.chatAccount,
        modelList: targets.modelList,
        modelEffort: targets.modelEffort,
        models: targets.modelList,
      };
      if (beat === 'alreadyUsed')
        return { icon: Array.from(document.querySelectorAll<HTMLElement>(panel + ' ' + targets.materialUsed)) };
      const icons: Record<string, string> = {
        used: worksheet + ' ' + targets.materialUsed,
        controls: targets.bar,
        pause: targets.pause,
        exit: targets.exit,
        room,
        material,
        marker,
        gear: targets.gear,
        clip: targets.clipTool,
      };
      if (beat in icons) return { icon: find(icons[beat]) };
      if (beat in surfaces) {
        const once = step === 'settings' || recap || step === 'organize' || ['eighth', 'steps', 'account'].includes(beat);
        return { surface: find(surfaces[beat]), panel: beat === 'archive' || beat === 'panel', dim: false, pulse: once ? 'once' : 'twice' };
      }
      return {};
    },
    async run(timeline) {
      const { present, from, chapterOf, mark, at, until, sleep, glide, press, release, hide } = timeline;
      const { click, activate, drag, tool, openMaterials } = guideActions(timeline);
      // Follow visible updates. A delayed frame can reveal several characters at once.
      let lastKey = -Infinity;
      const keyStroke = (character: string, index: number) => {
        const now = performance.now();
        if (now - lastKey < 45) return;
        lastKey = now;
        const keys = ['key1', 'key2', 'key3'] as const;
        timeline.effect(keys[(character.charCodeAt(0) + index) % keys.length], character === ' ' ? 0.45 : 0.65);
      };
      const speak = async (cue: keyof typeof phrases) => {
        for (const [beat, time] of Object.entries(phrases[cue])) {
          await at(time);
          mark(beat);
        }
      };
      const after = (cue: keyof typeof lines) => from > chapterOf(cue);
      const focus = async (id: Parameters<typeof board.focus>[0]) => {
        await board.focus(id);
        await sleep(520);
      };
      await present('goal', async () => {
        await at(1984);
        mark('overview');
      });
      await present('purpose', async () => {
        await at(2442);
        mark('workflow');
        await at(9004);
        mark('together');
      });
      await present('practice', async () => {
        await at(2101);
        mark('locked');
        await at(5954);
        mark('safe');
      });
      await present('bar', async () => {
        mark('controls');
        await at(2106);
        mark('pause');
        const steps = find(targets.steps);
        if (!steps) throw new Error('Schrittauswahl fehlt');
        const arrow = steps.querySelector<HTMLElement>('svg') ?? steps;
        await glide(() => middle(arrow));
        await at(2994);
        mark('steps');
        press();
        await sleep(115);
        timeline.previewSteps(true);
        release();
        await at(4760);
        if (steps.getAttribute('aria-expanded') === 'true') {
          press();
          await sleep(115);
          timeline.previewSteps(false);
          release();
        }
        hide();
        await at(5071);
        mark('exit');
      });
      await present('scenario');
      // Explain the hierarchy once. Let the pointer lead the later navigation.
      await present('organize', async () => {
        for (const [beat, time] of Object.entries(timing.organize)) {
          await at(time);
          mark(beat);
        }
      });
      await present('teach', async () => {
        await click(archiveToggle);
        await at(timing.teach.canvas);
        mark('canvas');
      });
      await present('create', async () => {
        displayModels(true);
        await at(timing.create.assistant);
        mark('assistant');
        const edge = await until(() => find(targets.assistant));
        await glide(() => middle(edge));
        await at(timing.create.open - 115);
        mark('chatIntro');
        await activate(edge);
        const field = await until(() => find(targets.composer));
        await sleep(400);
        await click(field);
        const { typing, finished } = timing.create;
        for (let i = 0; i < prompt.length; i++) {
          await at(typing + (finished - typing) * i / (prompt.length - 1));
          promptText = prompt.slice(0, i + 1);
          keyStroke(prompt[i], i);
          listeners.forEach((notify) => notify());
        }
      });
      await present('examples', async () => {
        mark('chatIntro');
        const close = await until(() => find(targets.chatClose));
        await at(3536);
        await click(close);
        await until(() => find(targets.assistant));
        displayModels(false);
        mark('');
        await sleep(350);
      });
      await present('tour', async () => {
        await at(390);
        if (!find(side)) await click(archiveToggle);
        await until(() => find(side));
      });
      const pointAt = async (selector: string) => {
        const node = await until(() => find(selector));
        await glide(() => middle(node));
        return node;
      };
      const eighth = targets.classOption('class-8b');
      await present('archive', async () => {
        const button = await pointAt(picker);
        await at(timing.archive.menu - 115);
        await activate(button);
        await until(() => find(eighth));
        await at(timing.archive.eighth);
        mark('eighth');
        const option = await pointAt(eighth);
        await at(timing.archive.select - 115);
        await activate(option);
        // Only the guided route starts with closed folders. Direct entries
        // keep the app's normal expanded tree and open the lesson immediately.
        const subject = await until(() => find(physics));
        for (const summary of [subject, find(heatSeries)]) {
          const folder = summary?.closest('details');
          if (folder) folder.open = false;
        }
        mark('');
        await at(timing.archive.expand - 1685);
        await pointAt(physics);
        await at(timing.archive.expand - 115);
        await activate(subject, 0.75);
        await until(() => subject.closest('details')?.open);
      });
      if (after('archive') && !lesson()) {
        (await until(() => find(picker))).click();
        (await until(() => find(eighth))).click();
        await until(lesson);
      }
      await present('lesson', async () => {
        const series = await pointAt(heatSeries);
        await at(timing.lesson.expand - 115);
        await activate(series, 0.75);
        await until(() => series.closest('details')?.open);
        await at(3230);
        const item = await pointAt(waterLesson);
        await at(timing.lesson.select - 115);
        mark('opening');
        await activate(item);
        await until(board.ready);
        // Keep the new scene behind the fade until the archive has folded.
        // The guided click already waits for the panel to finish moving.
        if (find(side)) await click(archiveToggle);
        board.focus('opening');
        await sleep(180);
        mark('');
      });
      if (after('lesson')) {
        lesson()?.click();
        await until(board.ready);
        if (find(side)) {
          find(archiveToggle)?.click();
          await sleep(340);
        }
        await focus('opening');
      }
      await present('canvas', () => speak('canvas'));
      await present('question', () => speak('question'));
      const uncover = async (id: 'intro' | 'video', animate: boolean) => {
        if (!board.covered(id)) return;
        const selection = await tool(targets.selection);
        if (animate) {
          await glide(() => middle(selection));
          await activate(selection);
        } else selection.click();
        await until(() => selection.getAttribute('aria-pressed') === 'true');
        if (animate && id === 'video') {
          await at(phrases.video.presentation);
          mark('presentation');
          await focus('video');
        }
        const face = await until(() => board.coverFace(id));
        if (animate) {
          mark('uncover');
          await glide(() => middle(face));
          await activate(face);
          hide();
        } else face.click();
        await until(() => !board.covered(id));
        (await tool(targets.hand)).click();
      };
      await present('lead', async () => {
        await uncover('intro', true);
        await speak('lead');
      });
      if (after('lead')) await uncover('intro', false);
      const underlineQuestion = async (animate: boolean) => {
        const pen = await tool(marker);
        if (animate) {
          mark('marker');
          await glide(() => middle(pen));
          await activate(pen);
        } else pen.click();
        await until(() => pen.getAttribute('aria-pressed') === 'true');
        const rows = board.markerTargets();
        if (animate) {
          await at(7274);
          mark('');
        }
        let origin = middle(pen);
        for (const [index, row] of rows.entries()) {
          const start = index === 0 ? 7274 : 8947;
          const down = index === 0 ? 8084 : 9411;
          const up = index === 0 ? 8863 : 10169;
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
          if (animate) release(null);
        }
        const target = await tool(targets.hand);
        if (animate) {
          await at(10274);
          await glide(() => middle(target), { origin, move: 10274, arrive: 11063 });
          await activate(target);
        } else target.click();
        hide();
      };
      await present('tools', async () => {
        await at(2181);
        mark('toolbar');
        await at(3279);
        await underlineQuestion(true);
      });
      if (after('tools')) {
        await underlineQuestion(false);
      }
      await present('video', async () => {
        await uncover('video', true);
        await at(phrases.video.model);
        mark('model');
        await glide(await board.controlTarget(until, 'lens'));
      });
      if (after('video')) await uncover('video', false);
      await present('lens', async () => {
        const explore = async () => {
          const ice = await board.controlTarget(until, 'ice');
          const pickup = await board.controlTarget(until, 'lens');
          await glide(ice, { origin: pickup(), move: 0, arrive: 2011 }, board.pointLens);
          let previous = ice;
          for (const state of ['water', 'air'] as const) {
            const target = await board.controlTarget(until, state);
            const arrive = state === 'water' ? 7753 : 12317;
            const move = arrive - (state === 'water' ? 1350 : 1640);
            await at(move);
            await glide(target, { origin: previous(), move, arrive }, board.pointLens);
            previous = target;
          }
        };
        await Promise.all([speak('lens'), explore()]);
      });
      await present('compare', async () => {
        await speak('compare');
        await at(4520);
        await glide(await board.controlTarget(until));
      });
      // Rest in the empty navigation strip, keeping the button label visible.
      const park = async () => {
        const next = await board.controlTarget(until);
        await glide(() => {
          const { x, y } = next();
          return { x: x + (board.region('video')?.rect.width ?? 0) * 0.09, y };
        });
      };
      const advance = async (when: number, approach = false) => {
        if (approach) {
          await at(when - 950);
          await glide(await board.controlTarget(until));
        }
        await at(when - 100);
        press();
        await sleep(100);
        board.command('next');
        release();
      };
      await present('play', async () => {
        await advance(timing.play.next);
        await at(1233);
        mark('advance');
        await park();
        await at(3788);
        mark('explain');
      });
      await present('solution', async () => {
        await Promise.all([
          at(2650).then(() => mark('advance')),
          advance(timing.solution.next, true),
        ]);
        await sleep(220);
        await park();
        await at(5401);
        mark('explain');
      });
      await present('result', async () => {
        await at(1535);
        mark('advance');
        await advance(timing.result.next, true);
        await sleep(300);
        hide();
        await at(3813);
        mark('explain');
        await at(6249);
        mark('droplets');
      });
      if (after('result')) await board.setFilmStep(3, until);
      await present('library', async () => {
        await focus('library');
        await at(4193);
        const trigger = await tool(material);
        mark('material');
        await openMaterials(trigger, true);
        const sheet = await until(() => find(worksheet));
        mark('panel');
        await focus('library');
        await at(7592);
        mark('alreadyUsed');
        await at(timing.library.worksheet);
        mark('worksheet');
        await glide(materialGrip(sheet));
      });
      await present('worksheet', async () => {
        const tile = await until(() => find(worksheet));
        const start = materialGrip(tile);
        // Keep the existing highlight through the change of narration.
        mark('worksheet');
        // The passive SVG thumbnail cannot load external images. Use the
        // actual page behind the HTML fields for the duration of the drag.
        const page = new Image();
        page.src = sheetImage;
        await page.decode();
        sheetPixels = await createImageBitmap(page);
        try {
          await at(timing.worksheet.drag);
          press();
          mark('drag');
          await drag(start(), board.sheetPoint, { move: timing.worksheet.drag, arrive: 3426 });
        } finally {
          sheetPixels.close();
          sheetPixels = undefined;
        }
        release('drop');
        hide();
        mark('');
        await board.placeSheet();
        await until(() => find(worksheet + ' ' + targets.materialUsed));
        await at(timing.worksheet.used);
        mark('used');
        await at(5427);
        mark('exercise');
        await click(targets.materialClose);
        await focus('sheet');
      });
      if (after('worksheet')) await board.placeSheet();
      await present('room', async () => {
        if (from === chapterOf('room')) await focus('sheet');
        await at(timing.room.room);
        mark('room');
        await click(room);
        await until(() => find(targets.roomMenu));
      });
      await present('keySheet', async () => {
        mark('material');
        await click(await tool(material), true);
        const tile = await until(() => find(keySheet));
        mark('keySheet');
        const start = materialGrip(tile);
        // The tray stays fixed while the board makes room for the second page.
        await Promise.all([focus('pair'), glide(start)]);
        await at(timing.keySheet.drag);
        press();
        mark('drag');
        await drag(start(), board.keyPoint, { move: timing.keySheet.drag, arrive: 4703 });
        release('drop');
        hide();
        mark('placed');
        await board.placeSheet(true);
        await click(targets.materialClose);
        await until(() => !find(panel));
        await focus('pair');
        await at(keyExplanationMs);
        mark('private');
      });
      await present('view', async () => {
        const clip = await tool(targets.clipTool);
        await at(1690);
        await glide(() => middle(clip));
        await at(timing.view.clip - 115);
        mark('clip');
        await activate(clip, 0.75);
        const layer = await until(() => find(targets.clipLayer));
        const grip = () => {
          const {rect} = board.region('sheet')!;
          return { x: rect.x + rect.width * 0.45, y: rect.y + rect.height * 0.4 };
        };
        const pointAt = (type: string, point = grip()) => layer.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerType: 'mouse', clientX: point.x, clientY: point.y,
        }));
        await at(4060);
        await glide(grip, undefined, point => pointAt('pointermove', point));
        await at(5480);
        press();
        pointAt('pointerdown');
        await sleep(115);
        pointAt('pointerup');
        release();
        const number = await until(() => find(targets.clipNumber));
        await at(timing.view.number);
        mark('number');
        await glide(() => middle(find('.clip-number-badge', number) ?? number));
        await at(8090);
        mark('show');
        await at(timing.view.projection - 115);
        await activate(number);
        await until(() => number.getAttribute('aria-pressed') === 'true' && number.classList.contains('is-live'));
        hide();
        mark('projection');
        await until(() => find(targets.roomPreview));
        await focus('pair');
        await at(11520);
        mark('preview');
        await at(14200);
        mark('frame');
        await at(16620);
        mark('private');
      });
      await present('answers', async () => {
        for (const [i, blank] of board.blanks.entries()) {
          await at(i ? 7320 : 1660);
          mark(i ? 'askWater' : 'text');
          const point = await board.field(blank, until);
          await glide(point);
          press();
          await sleep(115);
          release();
          hide();
          if (!i) {
            await at(4110);
            mark('askIce');
          }
          await at(i ? timing.answers.water : timing.answers.ice);
          mark(i ? 'water' : 'ice');
          for (let n = 1; n <= blank.word.length; n++) {
            await board.field(blank, until, blank.word.slice(0, n));
            keyStroke(blank.word[n - 1], n - 1);
            await sleep(84);
          }
        }
        await at(10000);
        mark('typed');
      });
      await present('student', async () => {
        await at(2480);
        mark('large');
        await at(timing.student.back);
        mark('back');
        await at(6500);
        mark('closing');
        await click(targets.roomMenu, true);
        await click(targets.roomEnd);
        await until(() => find(room));
      });
      if (after('student')) {
        await board.placeSheet(true);
        for (const blank of board.blanks) await board.field(blank, until, blank.word);
      }
      await present('origin', async () => {
        await until(() => !find(targets.roomPreview));
        await focus('all');
        await at(2331);
        mark('originImage');
        await at(3702);
        mark('');
      });
      await present('assistant', async () => {
        mark('assistant');
        await click(targets.assistant);
        mark('');
        const history = await until(() => find(targets.history));
        const [plan, answer] = document.querySelectorAll<HTMLElement>(targets.answer);
        const request = document.querySelectorAll<HTMLElement>(targets.question)[1];
        if (!plan || !request || !answer) throw Error('Beispielgespräch fehlt.');
        await focus('all');
        const reveal = async (element: HTMLElement, when: number, beat: string) => {
          await at(when - 1050);
          mark('chatScroll');
          const start = history.scrollTop;
          // Lazy material thumbnails can still change the history height mid-scroll.
          // Follow the live message and let the scroll container clamp at its end.
          const steps = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 35;
          for (let i = 1; i <= steps; i++) {
            await at(when - 820 + (i / steps) * 820);
            const end = history.scrollTop + element.getBoundingClientRect().top - history.getBoundingClientRect().top - 12;
            history.scrollTop = start + (end - start) * (1 - Math.cos((Math.PI * i) / steps)) / 2;
          }
          chatFocus = element;
          mark(beat);
        };
        await reveal(plan, timing.assistant.question, 'chatQuestion');
        await reveal(request, timing.assistant.request, 'chatRequest');
        await reveal(answer, timing.assistant.answer, 'chatAnswer');
        await at(timing.assistant.exercise);
        mark('chatExercise');
        // Approach the first card before the sentence, keeping the pointer visible.
        const start = timing.assistant.arrange;
        await at(start - 3050);
        await click(targets.chatClose, true);
        await until(() => !find(targets.chat));
        await focus('arranging');
        await Promise.all([
          at(start).then(() => mark('chatArrange')),
          board.arrange({ timeline, start }),
        ]);
        await focus('all');
      });
      if (after('assistant')) await board.arrange();
      if (from === chapterOf('settings')) await focus('all');
      await present('settings', async () => {
        // Keep the teacher's own materials visible until the optional connection.
        for (const [beat, time] of Object.entries(timing.settings)) {
          await at(time);
          mark(beat);
          if (beat === 'gear') {
            await click(targets.gear);
            const account = await until(() => find(targets.chatAccount));
            account.scrollIntoView({ block: 'nearest', behavior: 'instant' });
          } else if (beat === 'example') {
            await click(targets.gear);
            await until(() => !find(targets.settings));
          } else if (beat === 'stay') {
            displayModels(true);
            await at(timing.settings.assistant - 1650);
            const edge = await pointAt(targets.assistant);
            await at(timing.settings.assistant - 430);
            await activate(edge);
            await until(() => find(targets.modelTrigger));
          } else if (beat === 'assistant') {
            board.focus('all');
            const trigger = await pointAt(targets.modelTrigger);
            await at(timing.settings.modelList - 115);
            await activate(trigger);
            await until(() => find(targets.modelList));
            hide();
          } else if (beat === 'quota') {
            await click(targets.modelTrigger, true);
            await click(targets.chatClose);
            await until(() => !find(targets.chat));
            board.focus('all');
            displayModels(false);
          }
        }
      });
      await present('recap', async () => {
        await click(archiveToggle);
        await until(() => find(side));
        board.focus('all');
        // Approach the toggle during the enumeration, but keep the tree
        // open through the last spoken item.
        await at(timing.recap.archive);
        mark('archive');
        await at(4380);
        const toggle = await pointAt(archiveToggle);
        await at(6090);
        mark('toPanel');
        const origin = middle(toggle);
        await activate(toggle);
        await until(() => !find(side));
        const tray = await tool(material);
        await glide(() => middle(tray), { origin, move: 6240, arrive: timing.recap.panel - 115 });
        await activate(tray);
        hide();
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
        for (const id of ['image', 'film', 'worksheet'] as const) {
          await at(timing.formats[id]);
          mark(id);
        }
        await at(9784);
        mark('seriesSummary');
      });
      await present('bye', async () => {
        await at(timing.bye.exit);
        mark('exit');
      });
    },
  };
}

export default {
  id: 'welcome',
  format: 'demo',
  aiNarration: true,
  order: 0,
  initialLessonId: 'lesson-start',
  get title() { return t('Willkommen im Tafelraum'); },
  get summary() { return t('Die Grundfunktionen von Tafelraum im Überblick'); },
  get intro() { return t('Hol dir einen kurzen Überblick über Tafelraum. An einer Beispielstunde siehst du, wie du Unterricht organisierst, Materialien erstellst und auf der digitalen Tafel präsentierst. Deine eigene Tafel bleibt unverändert.'); },
  get duration() { return getUiLocale() === 'en' ? 'About 7 minutes' : 'ca. 8 Min.'; },
  get images() {
    return [{ src: getUiLocale() === 'en' ? englishCover : cover, alt: t('Ein Glas mit Eiswürfeln und Tropfen an der Außenseite.') }];
  },
  lines,
  // Sentence starts after the first, measured in the approved German takes.
  sentenceStarts: {
    organize: [2830, 6740, 11030],
    teach: [4950],
    create: [2300, 4850, 7670],
    examples: [1370],
    archive: [2470, 4910, 7310, 8910],
    lesson: [3570],
    tools: [4620, 7300],
    library: [1770, 4450, 7670, timing.library.worksheet],
    room: [timing.room.room],
    keySheet: [timing.keySheet.drag, keyExplanationMs],
    view: [2780, timing.view.number, 8090, 11520, 14200, 16620],
    recap: [2220, timing.recap.panel, timing.recap.canvas, timing.recap.toolbar],
  },
  pauseAfterMs,
  effects: { click: clickSound, drop: dropSound, key1, key2, key3 },
  audio: english
    ? Object.fromEntries(Object.entries(import.meta.glob<string>('./en/audio/*.mp3', { eager: true, query: '?url', import: 'default' }))
        .map(([path, url]) => [path.replace('./en/', './'), url]))
    : import.meta.glob<string>('./audio/*.mp3', { eager: true, query: '?url', import: 'default' }),
  chapters: english ? englishChapters : chapters,
  ...(english && {
    wordMs: 215,
    speechTiming,
  }),
  create,
} satisfies Tutorial;
