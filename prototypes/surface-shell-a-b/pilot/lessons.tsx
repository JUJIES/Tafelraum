import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GraduationCap, ChevronRight, X, Clock3, ChevronLeft } from 'lucide-react';
import morning from './Morgen.png';
import night from './Nacht.png';
import './lessons.css';

export const lessonTitle = 'Materialien platzieren';
export const host = window.parent !== window && new URLSearchParams(location.search).get('host');
export function leaveLesson() {
  if (host) window.parent.postMessage('exit', host);
}

export function LessonButton() {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<'loading' | 'error' | null>(null);
  const request = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => {
    request.current?.abort();
    setOpen(false);
    setReady(false);
    setUrl('');
    setStatus(null);
    dialog.current?.close();
    requestAnimationFrame(() => trigger.current?.focus());
  };
  const launch = async () => {
    request.current?.abort();
    const controller = (request.current = new AbortController());
    setStatus('loading');
    try {
      const reply = await fetch('/new-lesson', { method: 'POST', signal: controller.signal });
      if (!reply.ok) throw Error();
      const data = await reply.json();
      if (controller.signal.aborted) return;
      setReady(false);
      setUrl(data.url);
    } catch {
      if (!controller.signal.aborted) setStatus('error');
    }
  };
  useEffect(() => {
    if (ready) frame.current?.focus();
    if (!url || ready) return;
    const timeout = window.setTimeout(() => {
      setUrl('');
      setStatus('error');
    }, 15000);
    return () => clearTimeout(timeout);
  }, [url, ready]);
  useLayoutEffect(() => {
    if (!url) return;
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== new URL(url).origin) return;
      if (e.data === 'ready') {
        setReady(true);
        setStatus(null);
      }
      if (e.data === 'exit') close();
      if (e.data === 'restart') void launch();
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [url]);
  if (host)
    return (
      <button
        className="action-button icon-only lesson-picker"
        aria-label="Zurück zur Tafel"
        title="Zurück zur Tafel"
        onClick={leaveLesson}
      >
        <ChevronLeft />
        <span>Zurück</span>
      </button>
    );
  return (
    <>
      <button
        className="action-button icon-only"
        aria-label="Lektionen"
        title="Lektionen"
        aria-haspopup="dialog"
        aria-expanded={open}
        ref={trigger}
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        <GraduationCap size={22} />
      </button>
      {createPortal(
        <dialog
          className={'lesson-dialog' + (ready ? ' running' : '')}
          aria-label="Lektionen"
          data-owns-escape={open || undefined}
          ref={dialog}
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          {url && <iframe aria-label={lessonTitle} key={url} src={url} ref={frame} inert={!ready} />}
          <div className="lesson-picker-card" inert={ready}>
            <header>
              <h2>Lektionen</h2>
              <button aria-label="Lektionen schließen" onClick={close}>
                <X size={20} />
              </button>
            </header>
            <p role="status">
              {status === 'loading'
                ? 'Übung wird vorbereitet …'
                : status === 'error'
                  ? 'Die Übung konnte nicht starten. Versuche es erneut.'
                  : 'Übe mit Beispielen. Deine Tafel bleibt, wie sie ist.'}
            </p>
            <button className="lesson-choice" disabled={status === 'loading'} onClick={() => void launch()}>
              <span className="lesson-thumb">
                <img src={morning} alt="" />
                <img src={night} alt="" />
              </span>
              <span>
                <small>Lektion 1</small>
                <strong>{lessonTitle}</strong>
                <span>Bilder aus der Ablage auf die Tafel ziehen</span>
                <small>
                  <Clock3 size={14} /> ca. 2 Min.
                </small>
              </span>
              <ChevronRight size={20} />
            </button>
          </div>
        </dialog>,
        document.body,
      )}
    </>
  );
}
