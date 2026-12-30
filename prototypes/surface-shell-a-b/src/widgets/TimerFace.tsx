import { t, useUiLocale } from "../i18n";
import { type CSSProperties, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTimerDialGesture } from './useTimerDialGesture';
import { useTimerDisplay } from './useTimerDisplay';
import { Bell, BellOff, Check, Pause, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import './widget-actions.css';
import { timerDisplayTime, timerRemainingMs, type TimerAction, type TimerWidget } from './timer';
import { parseTimerDuration, timerDialArc, timerDialFraction,
  timerDialLabels, timerDialPoint, timerDialStops, timerDurationLabel } from './timer-dial';

type Props = { widget: TimerWidget; onAction?(id: string, action: TimerAction, revision: number): void;
  disabled: boolean; configurationDisabled: boolean; readOnly?: boolean; jade?: boolean; scale?: number };

/** Shared teacher/Room surface: gestures preview locally and commit once. */
export function TimerFace({ widget, onAction, disabled, configurationDisabled, readOnly = false, jade = false, scale = 1 }: Props) {
  useUiLocale();
  const timeId = useId();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setEditing(false); setInvalid(false);
  }, [widget.id, widget.revision, disabled, configurationDisabled, readOnly]);
  const running = widget.status === 'running';
  const configLocked = disabled || configurationDisabled;
  const blocked = readOnly || configLocked || running || editing;
  const commit = (seconds: number, revision = widget.revision) => {
    if (readOnly || configLocked || running || widget.revision !== revision) return;
    if (seconds === widget.durationSeconds && widget.status === 'ready') return;
    onAction?.(widget.id, { type: 'duration', seconds }, revision);
  };
  const { draft, handlers } = useTimerDialGesture(widget, blocked, commit);
  const actionsLocked = disabled || editing || draft !== null;
  const alarmLabel = widget.soundEnabled ? t("Alarm ausschalten") : t("Alarm einschalten");
  const tickLabel = widget.tickEnabled ? t("Ticken ausschalten") : t("Ticken einschalten");
  const now = Date.now();
  const remaining = timerRemainingMs(widget, now);
  const typedDuration = editing ? parseTimerDuration(text) : null;
  const selection = draft ?? typedDuration ?? widget.durationSeconds;
  const startLabel = running ? t("Pausieren") : widget.status === 'paused' ? t("Fortsetzen") : t("Starten");
  const StartIcon = running ? Pause : Play;
  const fraction = timerDialFraction(selection);
  const { dial, surface, progress } = useTimerDisplay(widget, fraction, jade, scale);
  const caption = widget.status === 'finished' ? t("Zeit abgelaufen") : widget.status === 'paused' && draft === null ? t("Pausiert") : t("Minuten");
  const previousCaption = useRef(caption);
  useLayoutEffect(() => { if (!running) previousCaption.current = caption; }, [caption, running]);
  const knob = timerDialPoint(fraction);
  const circumference = 2 * Math.PI * 96;
  const display = draft === null ? timerDisplayTime(widget, now)
    : timerDisplayTime({ ...widget, status: 'ready', remainingMs: draft * 1000, deadline: null }, now);
  const previousDisplay = useRef(display);
  useLayoutEffect(() => { previousDisplay.current = display; }, [display]);
  const action = (value: TimerAction, revision = widget.revision) => onAction?.(widget.id, value, revision);
  return <>
    <div ref={dial} className={`timer-widget__dial${running ? ' is-running' : ''}${widget.status === 'finished' && !editing ? ' is-finished' : ''}`}
      {...handlers}>
      {jade && <canvas ref={surface} className="timer-widget__glass" width={600} height={584} aria-hidden="true"/>}
      <svg viewBox="0 0 300 292" aria-hidden="true">
        <circle className="timer-widget__face" cx="150" cy="146" r="91"/>
        {running || readOnly ? <>
          <circle className="timer-widget__trail" cx="150" cy="146" r="96"/>
          <circle ref={progress} className="timer-widget__progress" cx="150" cy="146" r="96" strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - Math.min(1, Math.max(0, remaining / (widget.durationSeconds * 1000))))}
            transform="rotate(-90 150 146)"/>
        </> : <>
          <path className="timer-widget__trail" d={timerDialArc(1)}/>
          <path className="timer-widget__progress" d={timerDialArc(fraction)} opacity={fraction > 0 ? 1 : 0}/>
          {timerDialStops.map((seconds, index) => {
            const a = timerDialPoint(index / 10, 81), b = timerDialPoint(index / 10, 86);
            return <line key={seconds} className="timer-widget__tick" x1={a.x} y1={a.y} x2={b.x} y2={b.y}/>;
          })}
          <circle className="timer-widget__knob" cx={knob.x} cy={knob.y} r="8"/>
        </>}
      </svg>
      {(!running || jade) && !readOnly && timerDialStops.map((seconds, index) => {
        const position = index / (timerDialStops.length - 1);
        const point = timerDialPoint(position, 122);
        const style = { left: point.x, top: point.y, '--stop-position': position } as CSSProperties;
        if (running) return <span key={seconds} aria-hidden="true" className="timer-widget__fading-stop"
          style={style}
          data-active={selection === seconds}>{timerDialLabels[index]}</span>;
        return <button key={seconds} type="button" className="timer-widget__stop" data-duration={seconds}
          style={style} disabled={blocked}
          aria-label={timerDurationLabel(seconds)} aria-pressed={selection === seconds}
          onClick={event => { if (event.detail === 0) commit(seconds); }}>
          <span>{timerDialLabels[index]}</span>
        </button>;
      })}
      {editing ? <form className="timer-widget__editor" onSubmit={event => {
        event.preventDefault();
        if (typedDuration === null) {
          setInvalid(true);
          event.currentTarget.querySelector('input')?.select();
          return;
        }
        setEditing(false); commit(typedDuration);
      }} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { setEditing(false); setInvalid(false); } }}>
        <input aria-label={t("Dauer in Minuten:Sekunden")} aria-invalid={invalid} aria-describedby={invalid ? `${timeId}-error` : undefined}
          className={text.length > 5 ? 'is-long' : undefined} autoFocus value={text} maxLength={7} onFocus={event => event.currentTarget.select()}
          disabled={configLocked} onChange={event => { setText(event.target.value); setInvalid(false); }}/>
        <div className="timer-widget__editor-actions">
          <button type="submit" aria-label={t("Übernehmen")} disabled={configLocked}><Check aria-hidden="true"/></button>
          <button type="button" aria-label={t("Abbrechen")} onClick={() => { setEditing(false); setInvalid(false); }}><X aria-hidden="true"/></button>
        </div>
        {invalid && <span id={`${timeId}-error`} className="timer-widget__validation" role="alert">{t("1 Sekunde bis 24 Stunden · Minuten:Sekunden")}</span>}
      </form> : <button type="button" className="timer-widget__time" role={readOnly?'timer':undefined} aria-label={readOnly?t("Verbleibende Zeit"):t("Dauer einstellen")} aria-describedby={timeId}
        disabled={readOnly || configLocked || running || draft !== null} onClick={() => {
          setText(`${Math.floor(widget.durationSeconds / 60)}:${String(widget.durationSeconds % 60).padStart(2, '0')}`); setEditing(true);
        }}>
        <span id={timeId} role={readOnly?undefined:'timer'} aria-live="off" className={display.length > 5 ? 'is-long' : undefined}>
          {jade && running ? [...display].map((digit, i) =>
            <span className={previousDisplay.current.at(i - display.length) !== digit ? 'timer-widget__digit is-changing' : 'timer-widget__digit'} key={`${display.length - i}-${digit}`}>{digit}</span>) : display}
        </span>
        <small>{jade && running ? previousCaption.current : caption}</small>
      </button>}
    </div>
    {!readOnly && <div className="timer-widget__actions widget-actions">
      <button className="timer-widget__secondary" type="button" aria-label={t("Zurücksetzen")} title={t("Zurücksetzen")}
        disabled={actionsLocked} onClick={() => action({ type: 'reset' })}><RotateCcw aria-hidden="true"/></button>
      <button className="timer-widget__start" type="button" disabled={actionsLocked}
        title={startLabel} aria-label={startLabel}
        onClick={() => action({ type: running ? 'pause' : 'start' })}>
        <StartIcon fill="currentColor" aria-hidden="true"/>
      </button>
      <button className="timer-widget__secondary" type="button" aria-label={alarmLabel}
        title={alarmLabel} aria-pressed={widget.soundEnabled}
        disabled={actionsLocked || configurationDisabled}
        onClick={() => action({ type: 'sound', enabled: !widget.soundEnabled })}>
        {widget.soundEnabled ? <Bell aria-hidden="true"/> : <BellOff aria-hidden="true"/>}
      </button>
      <button className="timer-widget__secondary" type="button" aria-label={tickLabel}
        title={tickLabel} aria-pressed={widget.tickEnabled}
        disabled={actionsLocked || configurationDisabled}
        onClick={() => action({ type: 'tick', enabled: !widget.tickEnabled })}>
        {widget.tickEnabled ? <Volume2 aria-hidden="true"/> : <VolumeX aria-hidden="true"/>}
      </button>
    </div>}
  </>;
}
