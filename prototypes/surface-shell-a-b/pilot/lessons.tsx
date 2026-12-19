import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GraduationCap, ChevronRight, X, Clock3, ChevronLeft } from 'lucide-react';
import morning from './Morgen.png';
import night from './Nacht.png';
import './lessons.css';

export const host = window.parent !== window && new URLSearchParams(location.search).get('host');
export function leaveLesson() {
  if (host) window.parent.postMessage('exit', host);
}

export function LessonButton() {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState('');
  const request = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => {
    request.current?.abort();
    setOpen(false);
    setUrl('');
    setStatus('');
    dialog.current?.close();
    requestAnimationFrame(() => trigger.current?.focus());
  };
  const launch = async () => {
    request.current?.abort();
    const controller = (request.current = new AbortController());
    setStatus('Übung wird vorbereitet …');
    try {
      const reply = await fetch('/new-lesson', { method: 'POST', signal: controller.signal });
      if (!reply.ok) throw Error();
      const data = await reply.json();
      if (controller.signal.aborted) return;
      setUrl(data.url);
      setStatus('');
    } catch {
      if (!controller.signal.aborted) setStatus('Die Übung konnte nicht starten. Versuche es erneut.');
    }
  };
  useEffect(() => {
    if (!url) return;
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== new URL(url).origin) return;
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
        className="action-button icon-only lesson-picker"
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
        <span>Lektionen</span>
      </button>
      {createPortal(
        <dialog
          className={'lesson-dialog' + (url ? ' running' : '')}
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
          {url ? (
            <iframe
              title="Tag und Nacht"
              key={url}
              src={url}
              ref={frame}
              onLoad={() => frame.current?.focus()}
            />
          ) : (
            <div className="lesson-list">
              <header>
                <h2>Lektionen</h2>
                <button aria-label="Lektionen schließen" onClick={close}>
                  <X size={20} />
                </button>
              </header>
              <p>Übe mit Beispielen. Deine Tafel bleibt, wie sie ist.</p>
              <button className="lesson-choice" onClick={() => void launch()}>
                <span className="lesson-thumb">
                  <img src={morning} alt="" />
                  <img src={night} alt="" />
                </span>
                <span>
                  <small>Lektion 1</small>
                  <strong>Tag und Nacht</strong>
                  <span>Bilder auf die Tafel ziehen</span>
                  <small>
                    <Clock3 size={14} /> ca. 30 Sek.
                  </small>
                </span>
                <ChevronRight size={20} />
              </button>
            </div>
          )}
          {status && <div role="status">{status}</div>}
        </dialog>,
        document.body,
      )}
    </>
  );
}
