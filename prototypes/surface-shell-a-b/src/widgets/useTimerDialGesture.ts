import { surfaceClientRect } from '../canvas/surface-scale';
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { timerDialAngleAtPoint, timerDialDuration, timerDialFraction, timerDialFractionAtPoint, timerDialLocalPoint } from './timer-dial';
import type { TimerWidget } from './timer';

type DialEvent = PointerEvent<HTMLDivElement>;
type Gesture = { pointerId: number; revision: number; seconds: number; angle: number };

/** A single pointer owns the preview. Only its release may submit the original revision. */
export function useTimerDialGesture(widget: TimerWidget, blocked: boolean, commit: (seconds: number, revision: number) => void) {
  const [draft, setDraft] = useState<number | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const cancel = () => { gesture.current = null; setDraft(null); };
  useLayoutEffect(() => {
    cancel();
    if (blocked) return;
    window.addEventListener('blur', cancel);
    return () => window.removeEventListener('blur', cancel);
  }, [widget.id, widget.revision, blocked]);

  function pointerDuration(event: DialEvent, previousAngle?: number) {
    const point = timerDialLocalPoint({ x: event.clientX, y: event.clientY }, surfaceClientRect(event.currentTarget), widget.angle);
    return { seconds: timerDialDuration(timerDialFractionAtPoint(point, previousAngle)), angle: timerDialAngleAtPoint(point, previousAngle) };
  }
  function onPointerDown(event: DialEvent) {
    const target = event.target as Element;
    if (blocked || gesture.current || !event.isPrimary || event.button !== 0
      || target.closest('.timer-widget__time, .timer-widget__editor')) return;
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const stop = target.closest<HTMLButtonElement>('[data-duration]');
    const selected = stop ? { seconds: Number(stop.dataset.duration), angle: -225 + timerDialFraction(Number(stop.dataset.duration)) * 270 } : pointerDuration(event);
    gesture.current = { pointerId: event.pointerId, revision: widget.revision, ...selected };
    setDraft(selected.seconds);
  }
  function onPointerMove(event: DialEvent) {
    const current = gesture.current;
    if (current?.pointerId !== event.pointerId) return;
    const next = pointerDuration(event, current.angle);
    gesture.current = { ...current, ...next };
    setDraft(next.seconds);
  }
  function onPointerUp(event: DialEvent) {
    const current = gesture.current;
    if (current?.pointerId !== event.pointerId) return;
    cancel();
    event.currentTarget.releasePointerCapture(event.pointerId);
    commit(current.seconds, current.revision);
  }
  function onPointerCancel(event: DialEvent) {
    if (gesture.current?.pointerId === event.pointerId) cancel();
  }
  return { draft, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture: onPointerCancel } };
}
