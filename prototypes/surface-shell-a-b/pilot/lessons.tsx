import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GraduationCap, ChevronRight, X, Clock3 } from 'lucide-react';
import { activeLesson, tutorials } from './registry';
import type { Tutorial } from './tutorial';
import { t, useUiLocale, type UiLocale } from '../src/i18n';
import './lessons.css';

const params = new URLSearchParams(location.search);
export const host = window.parent !== window && params.get('host');
export const initialAudio = params.get('audio') !== '0';
export const initialCaption = params.get('caption') !== '0';
export const initialStep = params.has('chapter')
  ? activeLesson.chapters.findIndex((c) => c.id === params.get('chapter'))
  : null;
if (initialStep === -1) throw Error('Unknown lesson chapter');

export function leaveLesson() {
  if (host) window.parent.postMessage('exit', host);
}
export function readyLesson() {
  if (host) window.parent.postMessage('ready', host);
}
export function restartLesson() {
  if (host) window.parent.postMessage('restart', host);
}
export function seekLesson(index: number, audio: boolean, caption: boolean) {
  if (host)
    window.parent.postMessage(
      { type: 'seek', chapter: activeLesson.chapters[index].id, audio, caption },
      host,
    );
}

type Entry = { chapter: string; audio: boolean; caption: boolean };
type Session = { id: string; lesson: Tutorial; locale: UiLocale; url: string };
function retire(id: string) {
  void fetch('/end-lesson?id=' + id, { method: 'POST', keepalive: true }).catch(() => {});
}

export function LessonButton({ prepare, disabled }: { prepare: () => Promise<boolean>; disabled: boolean }) {
  const locale = useUiLocale();
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<'loading' | 'switching' | 'overview' | 'blocked' | 'unavailable' | 'error' | null>(null);
  const request = useRef<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const ready = !!session && !status;
  const dispose = () => {
    if (request.current) retire(request.current);
    request.current = null;
    setSession(null);
  };
  const close = () => {
    dispose();
    setOpen(false);
    setStatus(null);
    dialog.current?.close();
    requestAnimationFrame(() => trigger.current?.focus());
  };
  const dismissPicker = () => {
    if (status === 'overview') setStatus(null);
    else close();
  };
  const fail = () => {
    dispose();
    setStatus('error');
  };
  const launch = async (lesson: Tutorial, entry?: Entry, language = locale) => {
    dispose();
    const id = (request.current = crypto.randomUUID());
    setStatus(session ? 'switching' : 'loading');
    try {
      if (!session) {
        const ready = await prepare().catch(() => false);
        if (request.current !== id) return;
        if (!ready) {
          request.current = null;
          setStatus('blocked');
          return;
        }
      }
      const params = new URLSearchParams({ id, lesson: lesson.id, locale: language });
      const reply = await fetch('/new-lesson?' + params, { method: 'POST' });
      if (reply.status === 422) {
        if (request.current === id) {
          request.current = null;
          setStatus('unavailable');
        }
        return;
      }
      if (!reply.ok) throw Error();
      const data = await reply.json();
      if (request.current !== id) return retire(id);
      const url = new URL(data.url);
      if (
        data.id !== id ||
        (url.searchParams.get('locale') ?? 'de') !== language ||
        url.searchParams.get('lesson') !== lesson.id ||
        url.searchParams.get('host') !== location.origin ||
        url.hostname !== location.hostname ||
        url.protocol !== location.protocol ||
        url.origin === location.origin
      )
        throw Error('Invalid exercise');
      // Snapshot the rendered palette on every new frame, including chapter jumps.
      const { theme } = document.documentElement.dataset;
      if (theme) url.searchParams.set('theme', theme);
      if (entry) {
        url.searchParams.set('chapter', entry.chapter);
        url.searchParams.set('audio', entry.audio ? '1' : '0');
        url.searchParams.set('caption', entry.caption ? '1' : '0');
      }
      setSession({ id, url: url.href, lesson, locale: language });
    } catch {
      if (request.current === id) fail();
    }
  };
  useEffect(() => {
    if (host) return;
    const shutdown = () => {
      if (document.querySelector('meta[name="tafelraum-practice"]')) {
        if (request.current) retire(request.current);
      } else navigator.sendBeacon('/end-preview');
    };
    window.addEventListener('pagehide', shutdown);
    return () => {
      window.removeEventListener('pagehide', shutdown);
      if (request.current) retire(request.current);
      request.current = null;
    };
  }, []);
  useEffect(() => {
    if (ready) frame.current?.focus();
    if (status !== 'loading' && status !== 'switching') return;
    const id = request.current;
    let timeout: number | undefined;
    const watch = () => {
      clearTimeout(timeout);
      if (!document.hidden)
        timeout = window.setTimeout(() => {
          if (request.current === id) fail();
        }, 15000);
    };
    watch();
    document.addEventListener('visibilitychange', watch);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener('visibilitychange', watch);
    };
  }, [session, status, ready]);
  useLayoutEffect(() => {
    if (!session) return;
    const listen = (e: MessageEvent) => {
      if (
        request.current !== session.id ||
        e.source !== frame.current?.contentWindow ||
        e.origin !== new URL(session.url).origin
      )
        return;
      if (e.data === 'ready') setStatus(null);
      if (e.data === 'failed') fail();
      if (e.data === 'exit') close();
      if (e.data === 'picker' && session.lesson.format === 'demo') {
        setStatus('overview');
      }
      if (e.data === 'restart') void launch(session.lesson, undefined, session.locale);
      if (e.data?.type === 'seek' && session.lesson.chapters.some((c) => c.id === e.data.chapter)) {
        void launch(session.lesson, e.data, session.locale);
      }
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [session]);
  useLayoutEffect(() => {
    if (session && (status === 'overview' || ready)) {
      frame.current?.contentWindow?.postMessage({ type: 'lesson-picker', open: status === 'overview' }, new URL(session.url).origin);
    }
    if (status === 'overview') dialog.current?.querySelector<HTMLButtonElement>('.lesson-picker-card button')?.focus();
  }, [status, ready, session]);
  const overview = host && activeLesson.format === 'demo';
  const label = host && !overview ? t('Zurück zur Tafel') : t('Lektionen');
  const button = (
    <button
      className="action-button icon-only"
      data-ui="lessons"
      aria-label={label}
      disabled={!host && disabled}
      title={label}
      aria-pressed={host ? true : undefined}
      aria-haspopup={host ? undefined : 'dialog'}
      aria-expanded={host ? undefined : open}
      ref={trigger}
      onClick={host ? () => window.parent.postMessage(overview ? 'picker' : 'exit', host) : () => {
        setOpen(true);
        dialog.current?.showModal();
      }}
    >
      <GraduationCap size={22} />
    </button>
  );
  if (host) return button;
  return (
    <>
      {button}
      {createPortal(
        <dialog
          className={'lesson-dialog' + (ready ? ' running' : status === 'overview' ? ' overview' : status === 'switching' ? ' switching' : '')}
          aria-label={t('Lektionen')}
          data-owns-escape={open || undefined}
          ref={dialog}
          onKeyDownCapture={(e) => {
            if (e.key !== 'Escape' || ready) return;
            e.preventDefault();
            e.stopPropagation();
            dismissPicker();
          }}
          onCancel={(e) => {
            e.preventDefault();
            dismissPicker();
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) dismissPicker();
          }}
        >
          {session && (
            <iframe
              allow="autoplay"
              aria-label={session.lesson.title}
              key={session.id}
              src={session.url}
              ref={frame}
              inert={!ready}
            />
          )}
          <div className="lesson-picker-card" inert={ready || status === 'switching'}>
            <header>
              <h2>{t('Lektionen')}</h2>
              <button className="icon-hover-button" aria-label={t('Lektionen schließen')} onClick={dismissPicker}>
                <X size={20} />
              </button>
            </header>
            <p role="status">
              {status === 'loading'
                ? t('Lektion wird vorbereitet …')
                : status === 'blocked'
                  ? t('Beende laufende Aktionen oder die Raumansicht und prüfe, ob alles gespeichert ist.')
                  : status === 'unavailable'
                    ? t('Für diese Lektion fehlen Beispieldaten.')
                    : status === 'error'
                      ? t('Die Lektion konnte nicht starten. Versuche es erneut.')
                      : t('Entdecke Tafelraum mit Beispielen. Deine eigene Tafel bleibt unverändert.')}
            </p>
            {tutorials.map((lesson, index) => (
              <button
                key={lesson.id}
                className="lesson-choice"
                data-tutorial={lesson.id}
                disabled={status === 'loading'}
                onClick={() => void launch(lesson)}
              >
                {lesson.images.length > 0 && (
                  <span className="lesson-thumb">
                    {lesson.images.map(({ src }) => (
                      <img key={src} src={src} alt="" />
                    ))}
                  </span>
                )}
                <span>
                  <small>
                    {t('Lektion {0}', index + 1)}
                    {lesson.format === 'demo' ? ' · ' + t('Vorführung') : ''}
                  </small>
                  <strong>{lesson.title}</strong>
                  <span>{lesson.summary}</span>
                  <small>
                    <Clock3 size={14} /> {lesson.duration}
                    {lesson.aiNarration && <> · {t('KI-generierte Stimme')}</>}
                  </small>
                </span>
                <ChevronRight size={20} />
              </button>
            ))}
            {tutorials.length === 1 && (
              <div className="lesson-outlook">
                {[2, 3].map(number => (
                  <div className="lesson-preview" key={number} aria-hidden="true">
                    <span className="lesson-thumb" />
                    <small>{t('Lektion {0}', number)}</small>
                  </div>
                ))}
                <p>{t('Weitere Lektionen folgen bald.')}</p>
              </div>
            )}
          </div>
          {status === 'switching' && (
            <div role="status" className="lesson-transition">
              {t('Schritt wird vorbereitet …')} <button onClick={close}>{t('Abbrechen')}</button>
            </div>
          )}
        </dialog>,
        document.body,
      )}
    </>
  );
}
