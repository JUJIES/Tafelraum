import type { Narrator } from './voice';
const rect = (el: HTMLElement) => el.getBoundingClientRect();
export const middle = (el: HTMLElement) => {
  const b = rect(el);
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
};

type Playback = {
  signal: AbortSignal;
  player: Narrator;
  pointer: HTMLElement;
  stopped: { current: boolean };
  lines: Record<string, string>;
  chapterOf: (cue: string) => number;
  from: number;
  mark: (beat: string) => void;
  setStep: (cue: string) => void;
  play: (cue: string) => void;
};
export type Timeline = ReturnType<typeof createTimeline>;
export function createTimeline({
  signal,
  player,
  pointer,
  stopped,
  lines,
  chapterOf,
  from,
  mark,
  setStep,
  play,
}: Playback) {
  const check = () => signal.throwIfAborted();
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
    throw Error('Tutorial target unavailable');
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
  async function present(name: string, motion?: () => Promise<void>, before?: () => Promise<void>) {
    check();
    const index = chapterOf(name);
    if (index < 0) throw Error('Unknown tutorial cue: ' + name);
    if (index < from) return;
    mark('');
    setStep(name);
    if (before) await before();
    check();
    silentTime = 0;
    play(name);
    const readingTime = Math.max(3000, lines[name].split(/\s+/).length * 350);
    await Promise.all([sleep(readingTime), motion?.()]);
    let line;
    do {
      line = player.finished();
      await line;
      await sleep(900);
    } while (line !== player.finished());
  }

  type Point = ReturnType<typeof middle>;
  const move = ({ x, y }: Point) => {
    pointer.style.transform = `translate3d(${x}px,${y}px,0)`;
  };
  // Place the hidden pointer first. Only the deliberate, target-bound stroke is visible.
  async function glide(to: () => Point, drag?: { origin: Point; move: number; arrive: number }) {
    const end = to();
    const center = middle(document.querySelector<HTMLElement>('.workspace') ?? document.body);
    const dx = center.x - end.x,
      dy = center.y - end.y;
    const fraction = Math.min(0.65, 260 / (Math.hypot(dx, dy) || 1));
    const origin = drag?.origin ?? { x: end.x + dx * fraction, y: end.y + dy * fraction };
    const distance = Math.hypot(end.x - origin.x, end.y - origin.y);
    const duration = drag ? drag.arrive - drag.move : 480 + distance * 1.6;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!drag) {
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
        const clock = drag ? player.elapsed() : null;
        elapsed =
          clock == null
            ? elapsed + Math.min(50, Math.max(0, now - previous))
            : Math.max(0, clock - drag!.move);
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

  return {
    from,
    chapterOf,
    mark,
    sleep,
    until,
    at,
    present,
    move,
    glide,
    press: () => pointer.classList.add('tap'),
    release: () => pointer.classList.remove('tap'),
    hide: () => {
      pointer.style.opacity = '0';
    },
  };
}
