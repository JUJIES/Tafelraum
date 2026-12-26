import { t } from "./i18n/translate.ts";
export type LessonNotes = { archiveKey: string; lessonId: string; text: string; revision: string | null };
export class NotesError extends Error { status: number; constructor(message: string, status: number) { super(message); this.status = status; } }
export async function notesRequest<T>(url: string, value?: unknown, revision?: string | null): Promise<T> {
  const response = await fetch(`/api/archive/${url}`, { method: value === undefined ? 'GET' : 'PUT',
    cache: 'no-store', signal: AbortSignal.timeout(15000), headers: {
      'X-Tafelraum-Lesson-Notes': '1', ...(value === undefined ? {} : { 'Content-Type': 'application/json',
        ...(revision === null ? { 'If-None-Match': '*' } : { 'If-Match': revision ?? '' }) }),
    }, ...(value === undefined ? {} : { body: JSON.stringify(value) }) });
  const result = await response.json();
  if (!response.ok) throw new NotesError(result.error ?? 'Speichern fehlgeschlagen.', response.status);
  return result as T;
}

type Draft = LessonNotes & { sequence: string };
type Pending = { draft: Draft; timer?: ReturnType<typeof setTimeout>; busy: boolean; error: string; conflict: boolean };
const prefix = 'tafelraum-private-note-outbox-v2:';
const pending = new Map<string, Pending>();
const listeners = new Set<() => void>();
const keyOf = (d: Pick<Draft, 'archiveKey' | 'lessonId'>) => `${prefix}${d.archiveKey}:${d.lessonId}`;
const emit = () => listeners.forEach(fn => fn());
export const subscribeNotes = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const notesStatus = () => [...pending.values()].some(p => p.error) ? 'error' : pending.size ? 'saving' : 'saved';
export function noteDraft(data: LessonNotes) { return pending.get(keyOf(data)); }
export function recoverNotes(data: LessonNotes) {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(`${prefix}${data.archiveKey}:`) || pending.has(key)) continue;
    try {
      const d: Draft = JSON.parse(localStorage.getItem(key)!);
      if (key !== keyOf(d) || d.archiveKey !== data.archiveKey || typeof d.text !== 'string'
        || !/^[\w.-]+$/.test(d.lessonId)) continue;
      pending.set(key, { draft: d, busy: false, error: '', conflict: false });
      void send(key);
    } catch { /* Preserve an unreadable recovery record; never silently overwrite it. */ }
  }
  emit();
}
async function send(key: string) {
  const item = pending.get(key);
  if (!item || item.busy || item.conflict) return;
  clearTimeout(item.timer); item.busy = true; item.error = ''; emit();
  const sent = { ...item.draft };
  let followUp = false;
  try {
    const result = await notesRequest<LessonNotes>(`lessons/${encodeURIComponent(sent.lessonId)}/lesson-notes`, { text: sent.text }, sent.revision);
    // An acknowledgement of an older input never removes a newer draft.
    if (item.draft.sequence !== sent.sequence) {
      item.draft.revision = result.revision;
      localStorage.setItem(key, JSON.stringify(item.draft));
      followUp = true; return;
    }
    localStorage.removeItem(key); pending.delete(key);
    window.dispatchEvent(new CustomEvent('tafelraum-note-saved', { detail: { ...sent, revision: result.revision } }));
  } catch (error) {
    item.error = error instanceof Error ? error.message : 'Speichern fehlgeschlagen.';
    item.conflict = error instanceof NotesError && error.status === 409;
  } finally { item.busy = false; emit(); if (followUp) void send(key); }
}
export function changeNote(data: LessonNotes, text: string) {
  const key = keyOf(data);
  const item = pending.get(key) ?? { draft: { ...data, sequence: '' }, busy: false, error: '', conflict: false };
  item.draft = { ...item.draft, text, sequence: crypto.randomUUID() };
  pending.set(key, item);
  try { localStorage.setItem(key, JSON.stringify(item.draft)); if (!item.conflict) item.error = '';  }
  catch { item.error = 'Entwurf konnte nicht zwischengespeichert werden. Bitte dieses Fenster offen lassen.'; }
  clearTimeout(item.timer); item.timer = setTimeout(() => { void send(key); }, 650); emit();
}
export async function flushNotes() {
  await Promise.all([...pending.keys()].map(send));
  while ([...pending.values()].some(item => item.busy)) {
    await new Promise<void>(resolve => {
      const stop = subscribeNotes(() => {
        if (![...pending.values()].some(item => item.busy)) { stop(); resolve(); }
      });
    });
  }
  if (pending.size) throw new Error("Stundennotizen sind noch nicht gespeichert.");
}
export async function retryNote(data: LessonNotes) {
  const item = noteDraft(data); if (!item) return;
  if (item.conflict) {
    const current = await notesRequest<LessonNotes>(`lessons/${encodeURIComponent(data.lessonId)}/lesson-notes`);
    if (!window.confirm(t("Inzwischen gespeicherter Text:\n{0}\n\nDiesen Text durch deinen angezeigten Entwurf ersetzen?", current.text || '(leer)'))) return;
    item.draft.revision = current.revision; item.conflict = false;
    localStorage.setItem(keyOf(item.draft), JSON.stringify(item.draft));
  }
  await send(keyOf(item.draft));
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { void flushNotes().catch(() => {}); });
  window.addEventListener('beforeunload', event => { if (pending.size) { event.preventDefault(); } });
}
