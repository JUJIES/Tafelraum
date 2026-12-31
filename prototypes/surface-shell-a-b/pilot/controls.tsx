import { t } from '../src/i18n';
import { useEffect, useLayoutEffect, useRef } from 'react';
import {
  Captions,
  ChevronDown,
  ChevronUp,
  GraduationCap,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
type Props = {
  title: string;
  endTitle: string;
  hasAudio: boolean;
  busy: boolean;
  caption: boolean;
  read: (value: boolean) => void;
  step: number;
  setStep: (index: number) => void;
  steps: readonly string[];
  muted: boolean;
  toggleMute: () => void;
  exit: () => void;
  ended: boolean;
  paused: boolean;
  togglePause: () => void;
  text: string;
  open: boolean | 'preview';
  show: (value: boolean) => void;
  reset: () => void;
};
import { targets } from './targets';
import './controls.css';

// Follow the visible board during sidebar motion. Floating panels only affect the fade.
// Measure the actual panels, including their translated position during entry.
const panels = [targets.side, targets.chat, targets.settings, targets.panel, targets.roomPanel, targets.roomPreview].join(',');
function followPanels(root: HTMLElement) {
  const strip = root.querySelector<HTMLElement>(targets.bar)!;
  let previous = '';
  function measure() {
    const box = strip.getBoundingClientRect();
    const area = root.getBoundingClientRect();
    let left = 0, right = 0, barLeft = 0, barRight = 0;
    for (const panel of document.querySelectorAll<HTMLElement>(panels)) {
      const r = panel.getBoundingClientRect();
      if (!r.width || r.bottom <= box.top || r.top >= area.bottom) continue;
      if (r.left + r.right < innerWidth) {
        left = Math.max(left, r.right + 12);
        if (r.top < box.bottom && r.right > box.left) barLeft = Math.max(barLeft, r.right - box.left + 12);
      } else if (r.left + r.right > innerWidth) {
        right = Math.max(right, innerWidth - r.left + 12);
        if (r.top < box.bottom && r.left < box.right) barRight = Math.max(barRight, box.right - r.left + 12);
      }
    }
    const key = [left, right, barLeft, barRight, area.left].join('/');
    if (previous === key) return;
    previous = key;
    root.style.setProperty('--overlap-left', barLeft + 'px');
    root.style.setProperty('--overlap-right', barRight + 'px');
    root.style.setProperty('--caption-left', Math.max(0, left - area.left) + 'px');
    root.style.setProperty('--caption-right', Math.max(0, right - (innerWidth - area.right)) + 'px');
  }
  const workspace = document.querySelector<HTMLElement>(targets.canvas);
  function position() {
    const rect = workspace?.getBoundingClientRect();
    if (!rect?.width) return;
    root.style.left = rect.left + rect.width / 2 + 'px';
    measure();
  }
  position();
  const observer = new ResizeObserver(position);
  if (workspace) observer.observe(workspace);
  const timer = window.setInterval(measure, 100);
  return () => {
    observer.disconnect();
    window.clearInterval(timer);
  };
}

export default function Controls({
  title,
  endTitle,
  hasAudio,
  busy,
  caption,
  read,
  open,
  show,
  text,
  reset,
  step,
  setStep,
  steps,
  muted,
  toggleMute,
  exit,
  ended,
  paused,
  togglePause,
}: Props) {
  const playback = paused ? t('Fortsetzen') : 'Pause';
  const bar = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!ended && !busy) return followPanels(bar.current!);
  }, [ended, busy]);
  function close() {
    show(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!open) return;
    const active = bar.current?.querySelector<HTMLButtonElement>('[aria-current=step]');
    if (open === true) active?.focus({ preventScroll: true });
    active?.scrollIntoView({ block: 'nearest' });
    function outside(e: PointerEvent) {
      if (!bar.current?.contains(e.target as Node)) show(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        close();
      }
    }
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', escape, true);
    };
  }, [open]);
  return (
    // Playback controls are separate from the teacher UI. A volume or pause
    // press must not dismiss the class picker during the guided selection.
    <section className="lesson-controls" data-active={paused || !!open || ended || busy} aria-label={t('Übungssteuerung')} ref={bar}
      onPointerDown={(event) => event.stopPropagation()}>
      {open && (
        <nav aria-label={t('Schritte')} className="lesson-controls-list">
          <header>
            {title} <button onClick={reset}>{t('Von vorne')}</button>
          </header>
          <div>
            {steps.map((title, i) => (
              <button
                key={i}
                aria-current={i === step ? 'step' : undefined}
                onClick={() => {
                  setStep(i);
                  close();
                }}
              >
                <span>{i + 1}</span>
                {title}
              </button>
            ))}
          </div>
        </nav>
      )}
      {caption && open !== true && !ended && (
        <p key={text} aria-live="polite">
          {text}
        </p>
      )}
      <div className="lesson-controls-bar" data-guide-control="bar" aria-busy={busy}>
        <div className="lesson-controls-id" data-guide-control="identity">
          <GraduationCap aria-hidden="true" />
          <span>
            <strong>{title}</strong>
          </span>
        </div>
        {ended ? <strong role="status">{t('Vorführung beendet')}</strong> : (
          <>
            <button
              disabled={busy}
              ref={trigger}
              className="lesson-controls-switch" data-guide-control="steps"
              aria-expanded={!!open}
              onClick={() => show(!open)}
              title={t('Schritte anzeigen')}
            >
              <strong>{steps[step]}</strong>
              <span>
                ({t('{0} von {1}', step + 1, steps.length)})
              </span>
              {open ? <ChevronUp /> : <ChevronDown />}
            </button>
            <button
              disabled={busy}
              className="icon-hover-button" data-guide-control="pause"
              title={playback}
              aria-label={playback}
              onClick={togglePause}
            >
              {paused ? <Play /> : <Pause />}
            </button>
            {hasAudio && (
              <button
                disabled={busy}
                className="icon-hover-button"
                title={muted ? t('Ton einschalten') : t('Ton ausschalten')}
                aria-label={muted ? t('Ton einschalten') : t('Ton ausschalten')}
                onClick={toggleMute}
              >
                {muted ? <VolumeX /> : <Volume2 />}
              </button>
            )}
            <button
              className="icon-hover-button"
              title={t('Erklärtext')}
              aria-label={t('Erklärtext')}
              aria-pressed={caption}
              onClick={() => {
                show(false);
                read(!caption);
              }}
            >
              <Captions />
            </button>
          </>
        )}
        <button
          className="lesson-controls-exit" data-guide-control="exit"
          data-lesson-ready={ended ? '' : undefined}
          title={endTitle}
          aria-label={endTitle}
          onClick={() => {
            show(false);
            exit();
          }}
        >
          <X />
          <span>{ended ? endTitle : t('Beenden')}</span>
        </button>
      </div>
    </section>
  );
}
