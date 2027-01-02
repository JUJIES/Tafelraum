import { session } from './archive-session.ts';
import { useEffect, useRef } from 'react';
import { t } from './i18n/translate';

// A new service never waits for a stale tab, including on A -> B -> A.
const prefix = 'tafelraum-archive-backup-window:' + (session ?? 'development') + ':';
type Registration = { id: string; channel: BroadcastChannel };
let local: Registration | undefined;
let held: { token: string; channel: BroadcastChannel } | undefined;
let draftsSaved: (() => Promise<boolean>) | undefined;

export const inputErrors = {
  interactiveInput:
    'Im interaktiven Material gibt es ungespeicherte Eingaben. Aktiviere dort „Inhalte beim Wiederöffnen behalten“ oder setze die Eingaben zurück.',
  peerInput:
    'In einem anderen Fenster gibt es ungespeicherte Eingaben. Aktiviere dort im interaktiven Material „Inhalte beim Wiederöffnen behalten“ oder setze die Eingaben zurück.',
};
export class UnsavedInteractiveInput extends Error {
  constructor(readonly code: keyof typeof inputErrors = 'interactiveInput') {
    super(t(inputErrors[code]));
  }
}

export function registerDraftWriter(writer?: () => Promise<boolean>) {
  draftsSaved = writer;
  return () => {
    if (draftsSaved === writer) draftsSaved = undefined;
  };
}
export async function confirmDrafts() {
  if (draftsSaved ? !(await draftsSaved()) : document.querySelector('meta[name="tafelraum-lesson-chat"]')) {
    throw Error(t('Chatänderungen konnten nicht bestätigt werden.'));
  }
}

export function releasePeers() {
  held?.channel.postMessage({ kind: 'release', token: held.token });
  held = undefined;
}
async function coordinate(freeze: boolean) {
  if (!local || !navigator.locks.query) return;
  const { id, channel } = local;
  const locks = await navigator.locks.query();
  const peers = new Set(
    locks.held?.flatMap((lock) => (lock.name?.startsWith(prefix) && lock.name !== id ? [lock.name] : [])),
  );
  if (!peers.size) return;
  const token = crypto.randomUUID();
  if (freeze) held = { channel, token };
  await new Promise<void>((resolve, reject) => {
    const finish = (ok: boolean, interactive = false) => {
      clearTimeout(timer);
      channel.removeEventListener('message', onMessage);
      if (ok) resolve();
      else if (interactive) reject(new UnsavedInteractiveInput('peerInput'));
      else reject(Error(t('Ein anderes Fenster wird noch gespeichert.')));
    };
    const timer = setTimeout(() => finish(false), 15000);
    function onMessage({ data }: MessageEvent) {
      if (data?.kind !== 'ack' || data.token !== token || !peers.delete(data.id)) return;
      if (!data.ok || !peers.size) finish(data.ok === true, data.interactive === true);
    }
    channel.addEventListener('message', onMessage);
    channel.postMessage({ kind: 'flush', token, peers: [...peers], freeze });
  });
}

// Used by the native exit, update and archive-switch paths alike.
export async function freezeAndSavePeers() {
  try {
    await coordinate(true);
    await confirmDrafts();
  } catch (error) {
    releasePeers();
    throw error;
  }
}

export function useArchiveBackupFlush(flush: (intent: 'backup' | 'switch') => Promise<void>) {
  const current = useRef(flush);
  current.current = flush;
  useEffect(() => {
    if (!navigator.locks || typeof BroadcastChannel === 'undefined') return;
    const id = prefix + crypto.randomUUID();
    const channel = new BroadcastChannel(prefix);
    local = { id, channel };
    let closed = false;
    let release = () => {};
    const lifetime = new Promise<void>((resolve) => {
      release = resolve;
    });
    void navigator.locks.request(id, () => lifetime).catch(() => {});
    let pause: { token: string; dialog: HTMLDialogElement; timer: number } | undefined;
    function resume() {
      if (!pause) return;
      clearTimeout(pause.timer);
      pause.dialog.close();
      pause.dialog.remove();
      pause = undefined;
    }
    function freeze(token: string) {
      const dialog = document.createElement('dialog');
      dialog.className = 'shortcut-help canvas-recovery-dialog';
      const text = document.createElement('p');
      text.textContent = t('Wird gespeichert …');
      dialog.append(text);
      dialog.oncancel = (e) => e.preventDefault();
      document.body.append(dialog);
      dialog.showModal();
      const timer = window.setTimeout(async () => {
        if (pause?.token !== token) return;
        // The native process may have exited without sending a release.
        try {
          if (
            (await fetch('/api/desktop/health', { cache: 'no-store', signal: AbortSignal.timeout(3000) })).ok
          ) {
            if (pause?.token === token) resume();
            return;
          }
        } catch {
          /* disconnected */
        }
        text.textContent = t('Das Archiv wurde gewechselt. Bitte lade das Fenster neu.');
      }, 45000);
      pause = { token, dialog, timer };
    }
    channel.onmessage = async ({ data }) => {
      if (data?.kind === 'release' && pause?.token === data.token) {
        resume();
        return;
      }
      if (data?.kind !== 'flush' || !Array.isArray(data.peers) || !data.peers.includes(id)) return;
      let ok = false;
      let interactive = false;
      try {
        if (pause) throw Error('busy');
        if (data.freeze) freeze(data.token);
        await confirmDrafts();
        await current.current('backup');
        ok = true;
      } catch (error) {
        interactive = error instanceof UnsavedInteractiveInput;
      }
      if (!closed) channel.postMessage({ kind: 'ack', id, token: data.token, ok, interactive });
    };
    return () => {
      closed = true;
      resume();
      releasePeers();
      local = undefined;
      release();
      channel.close();
    };
  }, []);
  return async (intent: 'backup' | 'switch' = 'backup') => {
    await coordinate(false);
    await confirmDrafts();
    await current.current(intent);
  };
}
