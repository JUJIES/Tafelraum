import { find, targets } from './targets.ts';
import type { Tutorial } from './tutorial';
import type { Narrator } from './voice';
const rect = (el: HTMLElement) => el.getBoundingClientRect();
export const middle = (el: HTMLElement): { x: number; y: number; button?: HTMLButtonElement } => {
  const b = rect(el);
  return { x: b.left + b.width / 2, y: b.top + b.height / 2, button: el.closest('button') ?? undefined };
};

type Playback = {
  signal: AbortSignal;
  player: Narrator;
  pointer: HTMLElement;
  lines: Tutorial['lines'];
  wordMs?: number;
  sentenceStarts?: Tutorial['sentenceStarts'];
  setSentence?: (sentence?: string) => void;
  pauseAfterMs?: Tutorial['pauseAfterMs'];
  chapterOf: (cue: string) => number;
  from: number;
  previewSteps: (open: boolean) => void;
  mark: (beat: string) => void;
  setStep: (cue: string) => void;
  play: (cue: string) => void;
};
export type Timeline = ReturnType<typeof createTimeline>;
export function createTimeline({
  signal,
  player,
  pointer,
  lines,
  wordMs: spokenWordMs,
  sentenceStarts = {},
  setSentence,
  pauseAfterMs = {},
  chapterOf,
  from,
  mark,
  previewSteps,
  setStep,
  play,
}: Playback) {
  const check = () => signal.throwIfAborted();
  const sleep = async (ms: number) => {
    while (ms > 0 || player.paused) {
      check();
      const delay = Math.min(60, Math.max(1, ms || 60));
      await new Promise((r) => setTimeout(r, delay));
      if (!player.paused) ms -= delay;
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
    throw Error('Tutorial target unavailable');
  }
  // Marks are relative to decoded speech, never to the start of a fetch.
  async function at(ms: number) {
    while (true) {
      check();
      if (!player.paused && (player.elapsed() ?? -1) >= ms) return;
      await sleep(16);
    }
  }
  async function present(name: string, motion?: () => Promise<void>, before?: () => Promise<void>) {
    check();
    const index = chapterOf(name);
    if (index < 0) throw Error('Unknown tutorial cue: ' + name);
    if (index < from) return;
    mark('');
    const starts = sentenceStarts[name];
    const parts = starts && lines[name].split(/(?<=[.!?]) /);
    setSentence?.(parts?.[0]);
    setStep(name);
    if (before) await before();
    check();
    play(name);
    // A spoken sentence follows the audio clock independently of the pointer.
    const captions = async () => {
      if (!starts || !parts) return;
      for (const [i, time] of starts.entries()) {
        await at(time);
        setSentence?.(parts[i + 1]);
      }
    };
    // Retain the longer reading allowance for silent playback. The recording
    // and all scheduled actions must still finish before advancing.
    const wordMs = player.usingFallback ? 350 : spokenWordMs ?? (starts ? 290 : 350);
    const readingTime = Math.max(3000, lines[name].split(/\s+/).length * wordMs);
    await Promise.all([sleep(readingTime), motion?.(), captions()]);
    let line;
    do {
      line = player.finished();
      await line;
      await sleep(Object.hasOwn(pauseAfterMs, name) ? pauseAfterMs[name]! : 900);
    } while (line !== player.finished());
  }

  type Point = ReturnType<typeof middle>;
  let last: Point | undefined;
  // The real controls are inert during playback. Only mirror the visual state.
  let hovered: HTMLButtonElement | undefined;
  const clearHover = () => {
    hovered?.removeAttribute('data-guide-hover');
    hovered = undefined;
  };
  signal.addEventListener('abort', clearHover, { once: true });
  const move = ({ x, y }: Point) => {
    clearHover();
    last = { x, y };
    pointer.style.transform = `translate3d(${x}px,${y}px,0)`;
  };
  // Place the hidden pointer first. Only the deliberate, target-bound stroke is visible.
  async function glide(
    to: () => Point,
    drag?: { origin: Point; move: number; arrive: number },
    onFrame?: (point: Point) => void,
  ) {
    check();
    const draw = (point: Point) => {
      move(point);
      onFrame?.(point);
    };
    const end = to();
    const center = middle(find(targets.canvas) ?? document.body);
    const dx = center.x - end.x,
      dy = center.y - end.y;
    const fraction = Math.min(0.65, 260 / (Math.hypot(dx, dy) || 1));
    const continuing = pointer.style.opacity === '1' ? last : undefined;
    const origin = drag?.origin ?? continuing ?? { x: end.x + dx * fraction, y: end.y + dy * fraction };
    const distance = Math.hypot(end.x - origin.x, end.y - origin.y);
    const duration = drag ? drag.arrive - drag.move : Math.min(1150, 480 + distance * 1.6);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!drag && !continuing) {
      // Finish the old fade before moving the tip to a new scene.
      if (last && Number(getComputedStyle(pointer).opacity) > 0) await sleep(250);
      move(reduced ? end : origin);
      pointer.classList.add('arrive');
      pointer.style.opacity = '1';
      await sleep(220);
    }
    let elapsed = 0,
      previous = performance.now();
    while (!reduced && elapsed < duration) {
      const now = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
      check();
      if (!player.paused) {
        const clock = drag ? player.elapsed() : null;
        elapsed =
          clock == null
            ? elapsed + Math.min(50, Math.max(0, now - previous))
            : Math.max(0, clock - drag!.move);
      }
      previous = now;
      if (player.paused) continue;
      // Minimum-jerk easing starts and ends with zero speed and acceleration.
      const t = Math.min(elapsed / duration, 1);
      const progress = t ** 3 * (10 + t * (-15 + 6 * t));
      const target = to();
      draw({
        x: origin.x + (target.x - origin.x) * progress,
        y: origin.y + (target.y - origin.y) * progress,
      });
    }
    const arrival = to();
    draw(arrival);
    hovered = arrival.button;
    hovered?.setAttribute('data-guide-hover', '');
  }

  return {
    from,
    chapterOf,
    mark,
    previewSteps,
    sleep,
    until,
    at,
    present,
    move,
    glide,
    effect: (name: Parameters<Narrator['effect']>[0], level = 1) => {
      check();
      player.effect(name, level);
    },
    press: () => pointer.classList.add('tap'),
    release: (sound: 'click' | 'drop' | null = 'click', level = 1) => {
      check();
      pointer.classList.remove('tap');
      if (sound) player.effect(sound, level);
    },
    hide: () => {
      clearHover();
      pointer.classList.remove('arrive');
      pointer.style.opacity = '0';
    },
  };
}
