import type { CanvasPort, CanvasViewportPoint } from '../src/canvas/canvas-port';
import { writeBrowserCache } from '../src/browser-cache';
import { App } from '../src/App';
import '@excalidraw/excalidraw/index.css';
import '../src/styles.css';
import { LessonButton, host, leaveLesson, lessonTitle } from './lessons';
import lines from './narration.json';
import timing from './timing.json';
import Controls from './controls';
import { Narrator } from './voice';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, Check, GraduationCap, MousePointer2, Play, X } from 'lucide-react';
import morning from './Morgen.png';
import night from './Nacht.png';
import './guide.css';

const find = (selector: string) => document.querySelector<HTMLElement>(selector);
const panel = '.lesson-material-panel[data-state="open"]';
const row = (name: string) => find(panel + ' [data-material-path="' + name + '.png"]');
const button = () => document.querySelector<HTMLButtonElement>('button[data-chat-archive]');
const board = () => find('.workspace');
const closeSidebar = () =>
  document.querySelector<HTMLButtonElement>('.archive-toggle[aria-label="Unterricht schließen"]')?.click();
const used = (name: string) => row(name)?.dataset.used === 'true';
const rect = (el: HTMLElement) => el.getBoundingClientRect();
const middle = (el: HTMLElement) => {
  const b = rect(el);
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
};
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
let anchorDrop: CanvasPort['anchorMaterialDrop'] | undefined;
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

const cues = {
  welcome: [
    lessonTitle,
    'Ich zeige dir, wie du ein Bild aus der Materialablage auf die Tafel ziehst. Beim zweiten Bild bist du dran.',
  ],
  error: [
    'Die Vorführung hat angehalten',
    'Die Materialablage war noch nicht bereit. Starte die Übung erneut.',
  ],
};
type Step = keyof typeof cues | keyof typeof lines | 'preparing';
const chapters: [string, ...Step[]][] = [
  ['Einführung', 'goal'],
  ['Die Arbeitsfläche', 'canvas', 'tools'],
  ['Materialablage öffnen', 'open'],
  ['Material kennenlernen', 'library', 'panel', 'compare', 'purpose'],
  ['Ein Bild platzieren', 'pick', 'drag', 'drop'],
  ['Das Häkchen entdecken', 'placed'],
  ['Selbst ausprobieren', 'try', 'reopen', 'missing', 'done'],
];
const chapterOf = (cue: Step) => chapters.findIndex(([, ...names]) => names.includes(cue));
const titles = chapters.map(([title]) => title);
const shell = document.getElementById('root')!;
const mountBoard = () => {
  const root = createRoot(shell);
  root.render(<App materialDropGuide={host ? dropGuide : undefined} topbarExtra={<LessonButton />} />);
  return root;
};
let app = mountBoard();

function Guide() {
  const [step, setStep] = useState<Step>('welcome');
  const [beat, mark] = useState('');
  const [visible, setVisible] = useState(true);
  const [audio, setAudio] = useState(true);
  const [player] = useState(() => new Narrator());
  const [problem, setProblem] = useState(false);
  const play = (name: Step) => player.play(name, setProblem);
  const [runFrom, start] = useState<{ index: number } | null>(null);
  const [paused, pause] = useState(false);
  const [caption, read] = useState(true);
  const [menu, show] = useState(false);
  const [asking, ask] = useState(false);
  const confirmExit = useRef<HTMLDialogElement>(null);
  const frozen = paused || menu || asking;
  const stopped = useRef(false);
  const [destination, seek] = useState(0);
  const chapter = step === 'preparing' ? destination : chapterOf(step);
  const jump = async (index: number) => {
    show(false);
    pause(false);
    player.stop();
    start(null);
    seek(index);
    mark('');
    setStep('preparing');
    app.unmount();
    nightCenter = undefined;
    try {
      const result = await fetch('/seek', { method: 'POST' });
      if (!result.ok) throw Error('Could not reset the exercise');
      // This frame has its own loopback origin. Otherwise the normal startup
      // reconciliation would merge the prior exercise back into the fresh one.
      for (const key of [
        'surface-lab-local-lesson-catalog-v1',
        'surface-lab-active-lesson',
        'surface-lab-local-archive-dirty-v1',
      ])
        writeBrowserCache(key, null);
      app = mountBoard();
      start({ index });
    } catch {
      setStep('error');
    }
  };
  const focus = useRef<HTMLDivElement>(null),
    cursor = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const origin = host;
    if (!origin) return;
    let frame = 0;
    const ready = () => {
      if (!anchorDrop || button()?.disabled !== false) {
        frame = requestAnimationFrame(ready);
        return;
      }
      closeSidebar();
      frame = requestAnimationFrame(() => window.parent.postMessage('ready', origin));
    };
    const images = Array.from(card.current?.querySelectorAll('img') ?? []);
    void Promise.allSettled(images.map((image) => image.decode())).then(() => {
      frame = requestAnimationFrame(ready);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const practice = ['try', 'reopen', 'missing'].includes(step);
  const intro = step === 'welcome';
  const reset = () => {
    player.stop();
    if (host) window.parent.postMessage('restart', host);
  };
  const exit = () => {
    if (intro) return leaveLesson();
    show(false);
    ask(true);
    confirmExit.current?.showModal();
  };
  const leave = () => {
    player.stop();
    leaveLesson();
  };
  useEffect(() => {
    if (visible && (practice || step === 'done')) play(step);
  }, [step, visible]);
  useEffect(() => () => player.stop(), [player]);
  useEffect(() => {
    stopped.current = frozen;
    player.pause(frozen);
    const animations = cursor.current?.getAnimations({ subtree: true }) ?? [];
    if (frozen) for (const animation of animations) animation.pause();
    return () => {
      if (frozen) for (const animation of animations) if (animation.playState === 'paused') animation.play();
    };
  }, [frozen, player]);
  const toggleAudio = () => {
    const enabled = !audio || problem;
    player.mute(!enabled);
    setAudio(enabled);
    if (problem) play(step);
  };
  useEffect(() => {
    if (!visible) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !menu && !document.querySelector('dialog[open],[data-owns-escape="true"]')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        exit();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [visible, menu, intro]);
  useEffect(() => {
    if (!visible || (practice && !frozen)) return;
    shell.inert = true;
    card.current?.querySelector<HTMLButtonElement>('.guide-main')?.focus();
    return () => {
      shell.inert = false;
    };
  }, [intro, practice, frozen, visible]);
  useEffect(() => {
    if (!runFrom) return;
    const from = runFrom.index;
    const control = new AbortController();
    const check = () => control.signal.throwIfAborted();
    const sleep = async (ms: number) => {
      while (ms > 0 || stopped.current) {
        check();
        const delay = Math.min(60, Math.max(1, ms || 60));
        await new Promise((r) => setTimeout(r, delay));
        if (!stopped.current) ms -= delay;
      }
      check();
    };
    async function until<T>(read: () => T) {
      for (let i = 0; i < 140; i++) {
        check();
        const value = read();
        if (value) return value;
        await sleep(60);
      }
      throw Error('Material unavailable');
    }
    // Marks are relative to decoded speech, never to the start of a fetch.
    // If playback fails, continue on a pausable silent timeline.
    let silentTime = 0;
    async function at(ms: number) {
      while (true) {
        check();
        const elapsed = player.elapsed();
        if (!stopped.current && (elapsed === null ? silentTime : (elapsed ?? -1)) >= ms) return;
        await sleep(16);
        if (elapsed === null) silentTime += 16;
      }
    }
    async function present(
      name: keyof typeof lines,
      motion?: () => Promise<void>,
      before?: () => Promise<void>,
    ) {
      check();
      if (chapterOf(name) < from) return;
      mark('');
      setStep(name);
      if (before) await before();
      check();
      silentTime = 0;
      if (name !== 'goal' || step === 'preparing') play(name);
      const readingTime = Math.max(3000, lines[name].split(/\s+/).length * 350);
      await Promise.all([sleep(readingTime), motion?.()]);
      let line;
      do {
        line = player.finished();
        await line;
        await sleep(900);
      } while (line !== player.finished());
    }
    const pointer = cursor.current!;
    type Point = ReturnType<typeof middle>;
    const move = ({ x, y }: Point) => {
      pointer.style.transform = `translate3d(${x}px,${y}px,0)`;
    };
    // Place the hidden pointer first. Only the deliberate, target-bound stroke is visible.
    async function glide(to: () => Point, pickup?: Point) {
      const end = to();
      const center = middle(board()!);
      const dx = center.x - end.x,
        dy = center.y - end.y;
      const fraction = Math.min(0.65, 260 / (Math.hypot(dx, dy) || 1));
      const origin = pickup ?? { x: end.x + dx * fraction, y: end.y + dy * fraction };
      const distance = Math.hypot(end.x - origin.x, end.y - origin.y);
      const duration = pickup ? timing.drag.arrive - timing.drag.move : 480 + distance * 1.6;
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!pickup) {
        move(reduced ? end : origin);
        pointer.style.opacity = '1';
        await sleep(220);
      }
      let elapsed = 0,
        previous = performance.now();
      while (!reduced && elapsed < duration) {
        const now = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
        check();
        if (!stopped.current) {
          const clock = pickup ? player.elapsed() : null;
          elapsed =
            clock == null
              ? elapsed + Math.min(50, Math.max(0, now - previous))
              : Math.max(0, clock - timing.drag.move);
        }
        previous = now;
        if (stopped.current) continue;
        // Minimum-jerk easing starts and ends with zero speed and acceleration.
        const t = Math.min(elapsed / duration, 1);
        const progress = t ** 3 * (10 + t * (-15 + 6 * t));
        const target = to();
        move({
          x: origin.x + (target.x - origin.x) * progress,
          y: origin.y + (target.y - origin.y) * progress,
        });
      }
      move(to());
    }
    async function run() {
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
        pointer.classList.add('tap');
        await at(timing.open.expand);
        openPanel();
        mark('expanded');
        await sleep(280);
        pointer.classList.remove('tap');
        pointer.style.opacity = '0';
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
            pointer.classList.add('tap');
            await at(timing.pick.hold);
            hold();
            mark('held');
            pointer.classList.remove('tap');
          },
          () => glide(pickup),
        );
        if (from > chapterOf('pick')) hold();
        await present('drag', async () => {
          await at(timing.drag.move);
          await glide(() => targets().first, startPoint);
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
          pointer.style.opacity = '0';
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
      setStep('try');
      await sleep(100);
      if (card.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    }
    run().catch((e) => {
      if (!control.signal.aborted) {
        console.warn(e);
        setStep('error');
      }
    });
    return () => {
      control.abort();
      pointer.classList.remove('tap');
      pointer.style.opacity = '0';
    };
  }, [runFrom]);
  useEffect(() => {
    if (!visible || !practice) return;
    const watch = () => {
      if (!find(panel)) {
        setStep('reopen');
        return;
      }
      if (!row('Nacht') || !row('Morgen')) return;
      if (used('Morgen') && used('Nacht')) {
        observer.disconnect();
        find(panel)?.querySelector<HTMLButtonElement>('button[aria-label="Material schließen"]')?.click();
        setStep('done');
      } else setStep(used('Morgen') ? 'try' : 'missing');
    };
    const observer = new MutationObserver(watch);
    observer.observe(document.getElementById('root')!, {
      subtree: true,
      attributes: true,
      childList: true,
      attributeFilter: ['data-state', 'data-used'],
    });
    watch();
    return () => observer.disconnect();
  }, [practice, visible]);
  useEffect(() => {
    if (!visible || intro) return;
    let frame = 0,
      previous = '';
    let highlighted: HTMLElement | null = null;
    const update = () => {
      const iconHost =
        step === 'placed' && beat === 'check'
          ? row('Morgen')?.querySelector<HTMLElement>('.lesson-material-used')
          : (step === 'open' && beat === 'button') || step === 'reopen'
            ? button()
            : null;
      if (highlighted !== iconHost) {
        highlighted?.removeAttribute('data-guide-icon');
        highlighted = iconHost ?? null;
        highlighted?.setAttribute('data-guide-icon', '');
      }
      const spot = focus.current;
      if (!spot) return;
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
      const r = anchor?.getBoundingClientRect();
      const bounds = board() && targets();
      if (bounds) {
        const center = step === 'try' && nightCenter ? nightCenter() : null;
        const x = center?.clientX ?? bounds.second.x;
        const y = center?.clientY ?? bounds.second.y;
        const pos = [r?.x, r?.y, r?.width, r?.height, x, y, innerWidth, innerHeight].join('/');
        if (pos !== previous) {
          previous = pos;
          if (anchor && r) {
            Object.assign(spot.style, {
              left: r.left + 'px',
              top: r.top + 'px',
              width: r.width + 'px',
              height: r.height + 'px',
              borderRadius: getComputedStyle(anchor).borderRadius,
            });
          }
          const end = find(panel)?.getBoundingClientRect().left ?? innerWidth;
          const target = find('.guide-target');
          if (target) {
            const area = rect(board()!);
            Object.assign(target.style, { left: x + 'px', top: y + 'px' });
            target.parentElement!.style.clipPath = `inset(${area.top}px ${innerWidth - end}px ${innerHeight - area.bottom}px ${area.left}px)`;
          }
        }
      }
      if (spot.style.opacity !== (r ? '1' : '0')) spot.style.opacity = r ? '1' : '0';
      frame = requestAnimationFrame(update);
    };
    update();
    return () => {
      cancelAnimationFrame(frame);
      highlighted?.removeAttribute('data-guide-icon');
    };
  }, [step, visible, intro, beat]);
  useEffect(() => {
    if (!visible || step !== 'try') return;
    const target = find('.guide-target')!;
    let dragging = false;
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
      document.removeEventListener('dragstart', start, true);
      document.removeEventListener('dragover', over, true);
      document.removeEventListener('dragleave', leave, true);
      document.removeEventListener('drop', end, true);
      document.removeEventListener('dragend', end, true);
    };
  }, [visible, step]);
  if (!visible) return null;
  return (
    <>
      {chapter >= 0 && (
        <Controls
          caption={caption}
          read={read}
          step={chapter}
          steps={titles}
          busy={step === 'preparing'}
          text={
            step === 'preparing'
              ? 'Schritt wird vorbereitet …'
              : step === 'welcome' || step === 'error'
                ? ''
                : lines[step]
          }
          open={menu}
          show={show}
          setStep={jump}
          reset={reset}
          paused={paused}
          togglePause={() => pause(!paused)}
          muted={!audio || problem}
          toggleMute={toggleAudio}
          exit={exit}
        />
      )}
      <dialog
        className="interactive-reset-dialog lesson-confirm"
        ref={confirmExit}
        onClose={() => ask(false)}
        aria-labelledby="lesson-exit-title"
        aria-describedby="lesson-exit-description"
      >
        <GraduationCap className="lesson-confirm-icon" size={22} aria-hidden="true" />
        <div className="interactive-reset-dialog__copy">
          <h2 id="lesson-exit-title">Übung beenden?</h2>
          <p id="lesson-exit-description">
            Du kehrst zu deiner Tafel zurück. Änderungen aus der Übung werden verworfen.
          </p>
        </div>
        <div className="interactive-reset-dialog__actions">
          <button onClick={() => confirmExit.current?.close()}>Weiter üben</button>
          <button onClick={leave}>Übung beenden</button>
        </div>
      </dialog>
      <div className={'pil ' + step} data-practice={practice} data-beat={beat} data-paused={frozen}>
        {(intro || step === 'goal') && <div className="veil" />}
        <div ref={focus} className="guide-spot" />
        {step === 'try' && (
          <div className="guide-board">
            <div className="guide-target">
              <span>Hier ablegen</span>
              <strong>
                <Check size={20} /> Loslassen
              </strong>
            </div>
          </div>
        )}
        <div className="guide-pointer" ref={cursor}>
          {(beat === 'held' || step === 'drag' || (step === 'drop' && beat !== 'released')) && (
            <img src={morning} alt="" />
          )}
          <MousePointer2 size={37} fill="#143a39" color="white" strokeWidth={1.6} />
        </div>

        {problem && !intro && (
          <div role="status" className="guide-message">
            Ton pausiert. Tippe auf den Lautsprecher.
          </div>
        )}
        {step === 'try' && caption && !menu && (
          <small className="guide-message">Alternativ geht’s mit dem Plus neben dem Bild.</small>
        )}
        {step === 'done' && !menu && (
          <button
            className="guide-main guide-free"
            onClick={() => {
              setVisible(false);
              start(null);
              player.stop();
            }}
          >
            <Check /> Frei ausprobieren <ArrowRight />
          </button>
        )}
        {(intro || step === 'error') && (
          <div className="guide-card" ref={card} role="region" aria-labelledby="guide-card-title">
            {intro && (
              <div className="duo">
                <img src={morning} alt="Sonnenaufgang am See" />
                <img src={night} alt="Mondnacht am See" />
              </div>
            )}
            <div className="guide-content">
              <div className="guide-row">
                <span>Lektion 1 · ca. 2 Min.</span>
                <button title="Zurück zur Tafel" aria-label="Zurück zur Tafel" onClick={exit}>
                  <X />
                </button>
              </div>
              <div aria-live="polite">
                <h2 id="guide-card-title">{cues[step][0]}</h2>
                <p>{cues[step][1]}</p>
              </div>
              {intro && (
                <button
                  className="guide-main"
                  onClick={() => {
                    if (audio) play('goal');
                    setStep('goal');
                    start({ index: 0 });
                  }}
                >
                  <Play size={18} fill="currentColor" />
                  Übung starten
                </button>
              )}
              {step === 'error' && (
                <button className="guide-main" onClick={reset}>
                  Neu starten
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
if (host) createRoot(document.getElementById('guide')!).render(<Guide />);
