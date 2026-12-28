import { surfaceClientRect } from '../canvas/surface-scale';
import { useLayoutEffect, useRef, useState } from 'react';
import { timerRemainingMs, type TimerWidget } from './timer';
import { timerDialLocalPoint } from './timer-dial';
import { balance, paintJade } from './timer-jade';

const ease = (x: number) => x * x * (3 - 2 * x);
const clamp = (x: number) => Math.min(1, Math.max(0, x));

// Render the arc at display cadence. React only needs a tick when the printed
// second changes. Neither renderer advances the clock or emits timer actions.
export function useTimerDisplay(widget: TimerWidget, fraction: number, jade: boolean, scale: number) {
  const dial = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLCanvasElement>(null);
  const progress = useRef<SVGCircleElement>(null);
  // Bucket the visible resolution to avoid reallocating on each wheel event.
  const density = Math.min(4, Math.max(2, Math.ceil(scale * window.devicePixelRatio)));
  const live = useRef({ widget, fraction, density });
  const request = useRef<() => void>(() => {});
  const [, refresh] = useState(0);

  useLayoutEffect(() => {
    live.current = { widget, fraction, density };
    request.current();
  }, [widget.status, widget.durationSeconds, widget.deadline, widget.remainingMs, widget.angle, fraction, density]);

  useLayoutEffect(() => {
    const root = dial.current!;
    const ctx = surface.current?.getContext('2d');
    const theme = root.closest('[data-theme]') ?? document.documentElement;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false, frame = 0, timeout = 0, last = 0;
    let light = theme.getAttribute('data-theme') !== 'dark';
    let status = live.current.widget.status;
    let phase = Number(status === 'running'), remaining = 1, selection = live.current.fraction;
    let printed = Math.ceil(timerRemainingMs(live.current.widget) / 1000);
    let time = 0, drift = 0, velocity = 0, intensity = 0, aim = 0, x = 0, y = 0;
    let locked = -Infinity, ended = -Infinity;
    const born = performance.now();

    function wake() {
      if (!visible || document.hidden || frame) return;
      clearTimeout(timeout);
      frame = requestAnimationFrame(draw);
    }
    function draw(now: number) {
      frame = 0;
      if (!visible || document.hidden) return;
      const { widget: state, fraction: target } = live.current;
      const running = state.status === 'running';
      const ms = timerRemainingMs(state);
      const seconds = ms / 1000;
      if (Math.ceil(seconds) !== printed) {
        printed = Math.ceil(seconds);
        refresh(n => n + 1);
      }
      const reduced = reduce.matches;
      const dt = last && status === state.status ? Math.min(34, now - last) : 0;
      last = now;
      if (status === 'running' && state.status === 'finished') ended = now;
      if (state.status !== 'finished') ended = -Infinity;
      status = state.status;
      if (running) remaining = clamp(seconds / state.durationSeconds);

      let moving = false;
      if (ctx) {
        // The same reversible phase drives the dial, labels and upright digits.
        const oldPhase = phase, oldSelection = selection;
        phase = reduced ? Number(running) : clamp(phase + (running ? dt : -dt) / balance.duration);
        const motion = ease(phase);
        if (!running) locked = -Infinity;
        else if (oldPhase < 1 && phase === 1) locked = now;
        if (phase !== oldPhase || !root.style.getPropertyValue('--centre')) {
          root.style.setProperty('--centre', String(motion));
          root.style.setProperty('--scale-ink', String(1 - ease(clamp(phase / .57))));
        }
        if (!running) selection = reduced || Math.abs(target - selection) < .0005
          ? target : selection + (target - selection) * (1 - Math.exp(-dt / 70));

        // Damped displacement of the liquid relative to its glass rim.
        if (reduced) drift = velocity = intensity = 0;
        else {
          const turn = (motion - ease(oldPhase)) * .75 * Math.PI + (selection - oldSelection) * 1.8;
          drift -= turn * balance.inertia * .42;
          for (let left = dt; left > 0; left -= 8) {
            const step = Math.min(left, 8) / 1000;
            velocity += (-108 * drift - (22 - 13 * balance.inertia) * velocity) * step;
            drift += velocity * step;
          }
          intensity += (aim - intensity) * (1 - Math.exp(-dt * .013));
          time += dt / 1000 * (.29 * motion + Math.sin(phase * Math.PI) * 2.8 + Math.abs(velocity) * .47 + intensity * .48);
        }
        const flash = reduced ? 0 : clamp(1 - (now - ended) / 1050);
        const intro = reduced ? 0 : clamp(1 - (now - born) / 700);
        const warmth = running ? clamp((30 - seconds) / 20) * motion : 0;
        const beat = seconds <= 5 && !reduced ? warmth * Math.pow(.5 + .5 * Math.cos(seconds * Math.PI * 2), 4) : 0;
        const glint = reduced ? 0 : clamp(1 - (now - locked) / 480);
        const painted = paintJade(ctx, live.current.density, { light, phase, motion, selection, remaining, time, drift,
          flash, intro, glint, x, y, intensity, warmth, beat });
        root.toggleAttribute('data-painted', painted);
        moving = painted && (phase !== Number(running) || selection !== target || flash > 0 || intro > 0 ||
          Math.abs(drift) + Math.abs(velocity) > .002 || Math.abs(aim - intensity) > .005);
      }
      if (running && progress.current && !root.hasAttribute('data-painted')) {
        progress.current.setAttribute('stroke-dashoffset', String(192 * Math.PI * (1 - remaining)));
      }
      if (!reduced && (moving || running && ms > 0)) wake();
      else if (running && ms > 0) timeout = window.setTimeout(wake, (ms - 1) % 1000 + 1);
    }
    function shine(event: PointerEvent) {
      if (reduce.matches) return;
      const point = timerDialLocalPoint({x:event.clientX, y:event.clientY}, surfaceClientRect(root), live.current.widget.angle);
      x = point.x - 150;
      y = point.y - 146;
      aim = clamp(1 - Math.abs(Math.hypot(x, y) - 96) / 58);
      wake();
    }
    function release() { aim = 0; wake(); }
    const events = new AbortController();
    const options = { signal: events.signal };
    const appearance = new MutationObserver(() => {
      light = theme.getAttribute('data-theme') !== 'dark';
      wake();
    });
    if (jade) {
      appearance.observe(theme, { attributes:true, attributeFilter:['data-theme'] });
      root.addEventListener('pointermove', shine, options);
      root.addEventListener('pointerdown', shine, options);
      for (const type of ['pointerleave','pointerup','pointercancel']) root.addEventListener(type, release, options);
    }
    document.addEventListener('visibilitychange', wake, options);
    reduce.addEventListener('change', wake, options);
    const visibility = new IntersectionObserver(entries => {
      visible = entries[entries.length - 1].isIntersecting;
      wake();
    });
    visibility.observe(root);
    request.current = wake;
    return () => {
      events.abort();
      visibility.disconnect();
      appearance.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      root.removeAttribute('data-painted');
    };
  }, [jade, widget.id]);
  return { dial, surface, progress };
}
