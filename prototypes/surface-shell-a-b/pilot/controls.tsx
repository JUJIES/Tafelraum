import { useEffect, useRef } from 'react';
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
import './controls.css';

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
  const playback = paused ? 'Fortsetzen' : 'Pause';
  const bar = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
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
    <section className="lesson-controls" aria-label="Übungssteuerung" ref={bar}
      onPointerDown={(event) => event.stopPropagation()}>
      {open && (
        <nav aria-label="Schritte" className="lesson-controls-list">
          <header>
            {title} <button onClick={reset}>Von vorne</button>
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
      {caption && !open && !ended && (
        <p key={text} aria-live="polite">
          {text}
        </p>
      )}
      <div className="lesson-controls-bar" data-guide-control="bar" aria-busy={busy}>
        <div className="lesson-controls-id" data-guide-control="identity">
          <GraduationCap aria-hidden="true" />
          <span>
            Lektion: <strong>{title}</strong>
          </span>
        </div>
        {ended ? <strong role="status">Vorführung beendet</strong> : (
          <>
            <button
              disabled={busy}
              ref={trigger}
              className="lesson-controls-switch" data-guide-control="steps"
              aria-expanded={!!open}
              onClick={() => show(!open)}
              title="Schritte anzeigen"
            >
              <strong>{steps[step]}</strong>
              <span>
                ({step + 1} von {steps.length})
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
                title={muted ? 'Ton einschalten' : 'Ton ausschalten'}
                aria-label={muted ? 'Ton einschalten' : 'Ton ausschalten'}
                onClick={toggleMute}
              >
                {muted ? <VolumeX /> : <Volume2 />}
              </button>
            )}
            <button
              className="icon-hover-button"
              title="Erklärtext"
              aria-label="Erklärtext"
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
          <span>{ended ? endTitle : 'Beenden'}</span>
        </button>
      </div>
    </section>
  );
}
