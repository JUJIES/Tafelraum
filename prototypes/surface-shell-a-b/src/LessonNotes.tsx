import { t, useUiLocale } from "./i18n";
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { changeNote, flushNotes, noteDraft, notesRequest, recoverNotes, retryNote, subscribeNotes, type LessonNotes as NotesData } from './lesson-notes';
import './lesson-notes.css';

export type NotesAnchor = { trigger: HTMLButtonElement; dock: "left"|"right"|"top"|"bottom" };
function Popup({ anchor, title, onClose, children }: { anchor: NotesAnchor; title: string; onClose(): void; children: React.ReactNode }) {
  useUiLocale();
  const root = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const [position, setPosition] = useState<React.CSSProperties>({ left: 0, top: 0, maxHeight: 500 });
  useLayoutEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const { trigger, dock } = anchor;
    const strip = trigger.closest(".toolbar-items");
    const place = () => {
      const button = trigger.getBoundingClientRect();
      const side = dock === "left" || dock === "right";
      // CSS viewport units keep the popup inside the window even between
      // native page zoom and the next toolbar layout.
      const rightEdge = dock === "right" ? button.left - 8 : button.right;
      const left = dock === "left" ? `${button.right + 8}px` : `${rightEdge}px - var(--notes-width)`;
      const inset = dock === "bottom" ? window.innerHeight - button.top + 8 : button.bottom + 8;
      setPosition({
        left: `clamp(12px, ${left}, 100vw - var(--notes-width) - 12px)`,
        ...(side
          ? { top: `clamp(12px, ${button.top}px, 100vh - 512px)` }
          : { [dock]: inset, maxHeight: `min(500px, 100vh - ${inset + 12}px)` }),
      });
    };
    // Paging can move the trigger after the window resize event.
    const observer = new ResizeObserver(place);
    if (strip) observer.observe(strip);
    strip?.addEventListener("scroll", place);
    window.addEventListener("resize", place);
    place();
    const outside = (e: PointerEvent) => {
      // The trigger toggles on click. Closing on pointerdown would reopen it.
      if (e.target instanceof Element && e.target.closest('.lesson-notes-trigger[aria-expanded="true"]')) return;
      if (!root.current?.contains(e.target as Node)) closeRef.current();
    };
    // Opening pointer must finish before installing the outside-click handler.
    const timer = setTimeout(() => document.addEventListener('pointerdown', outside), 0);
    root.current?.querySelector<HTMLButtonElement>('.dialog-close')?.focus();
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", place);
      strip?.removeEventListener("scroll", place);
      observer.disconnect();
      previous?.focus();
    };
  }, [anchor]);
  return createPortal(<div ref={root} className="lesson-notes-popup" role="dialog" aria-label={title} tabIndex={-1}
    style={position} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') onClose(); }}>
    <header><strong>{title}</strong><button type="button" className="dialog-close" aria-label={t("Schließen")} onClick={onClose}><X size={18}/></button></header>{children}
  </div>, document.querySelector(".app-shell") ?? document.querySelector("#root") ?? document.body);
}

export function LessonNotes({ lessonId, anchor, onClose }: { lessonId: string; anchor: NotesAnchor; onClose(): void; }) {
  useUiLocale();
  const [data, setData] = useState<NotesData | null>(null), [error, setError] = useState('');
  const [, update] = useState(0);
  useEffect(() => subscribeNotes(() => update(n => n + 1)), []);
  useEffect(() => { let cancelled = false;
    void notesRequest<NotesData>(`lessons/${encodeURIComponent(lessonId)}/lesson-notes`).then(result => {
      if (!cancelled) { setData(result); recoverNotes(result); }
    }).catch(e => { if (!cancelled) setError(e.message); });
    const saved = (event: Event) => { const d = (event as CustomEvent).detail;
      if (d.lessonId === lessonId) setData(current => current?.archiveKey === d.archiveKey ? d : current);
    };
    window.addEventListener('tafelraum-note-saved', saved);
    return () => { cancelled = true; window.removeEventListener('tafelraum-note-saved', saved); void flushNotes().catch(() => {}); };
  }, [lessonId]);
  const draft = data && noteDraft(data);
  return <Popup title={t("Stundennotizen")} anchor={anchor} onClose={onClose}>
    {!data && !error && <p role="status">{t("Wird geladen…")}</p>}
    {error && <p className="lesson-notes-error" role="alert">{t(error)}</p>}
    {data && <>
      <textarea rows={6} aria-label={t("Stundennotizen")} placeholder={t("Notiz…")}
        value={draft?.draft.text ?? data.text} maxLength={Math.max(10000, data.text.length)}
        onChange={e => changeNote(data, e.target.value)} onBlur={() => { void flushNotes().catch(() => {}); }}/>
      {draft?.error && <div className="lesson-notes-error" role="alert">{t(draft.error)} <button type="button" onClick={() => {
        void retryNote(data).catch(e => window.alert(e.message));
      }}>{draft.conflict ? t("Konflikt prüfen") : t("Erneut versuchen")}</button></div>}
    </>}
  </Popup>;
}
