import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { HardDriveDownload, X } from 'lucide-react';
import { t, useUiLocale } from './i18n';
import { inputErrors, UnsavedInteractiveInput } from './useArchiveBackupFlush';
import './archive-backup.css';

type Action = 'create' | 'verify' | 'extract';
const actions: Record<Action, string> = {
  create: 'Sicherung erstellen',
  verify: 'Sicherung prüfen',
  extract: 'In neuen Ordner entpacken',
};
const instructions: Record<Action, string> = {
  create:
    'Sichert das gesamte gespeicherte Archiv mit Materialien, Notizen und vorhandenen Chats. Ohne Passwort lässt sich die Datei nicht mehr öffnen.',
  verify: 'Prüft Passwort und Dateiintegrität. Dein Archiv bleibt unverändert.',
  extract:
    'Erstellt im gewählten Ordner einen neuen Ordner „Unterrichtsarchiv“. Die Dateien darin sind unverschlüsselt. Dein aktives Archiv bleibt unverändert.',
};
const completed: Record<Action, string> = {
  create: 'Sicherung gespeichert und geprüft.',
  verify: 'Das Passwort stimmt und die Sicherungsdatei ist intakt.',
  extract: 'Die Dateien liegen im neuen Ordner „Unterrichtsarchiv“.',
};
const phases: Record<string, string> = {
  saving: 'Änderungen werden gespeichert …',
  picker: 'Datei auswählen …',
  snapshot: 'Archivstand wird erfasst …',
  packing: 'Sicherung wird verschlüsselt …',
  checking: 'Sicherung wird geprüft …',
  extracting: 'Dateien werden entpackt …',
};
export const backupErrors: Record<string, string> = {
  ...inputErrors,
  switchStopped: 'Archivwechsel abgebrochen. Das aktuelle Archiv bleibt geöffnet.',
  trash: 'Das Archiv konnte nicht gelöscht werden. Öffne die Archivverwaltung erneut.',
  duplicate: 'Diesen Archivnamen gibt es schon.',
  length: 'Bitte mindestens 12 Zeichen verwenden.',
  mismatch: 'Die Passwörter stimmen nicht überein.',
  busy: 'Es läuft bereits eine Sicherung.',
  password: 'Das Passwort stimmt nicht oder die Sicherung ist beschädigt.',
  space: 'Für diesen Vorgang ist zu wenig Speicherplatz frei.',
  images: 'Bilddaten im Archiv fehlen oder sind ungültig. Bitte prüfe die Tafelbilder vor dem Löschen.',
  invalid: 'Das Archiv ist unvollständig oder enthält ungültige Daten.',
  destination: 'Bitte einen Ordner außerhalb der Tafelraum-App-Daten wählen.',
  extension: 'Bitte die Endung .tafelraum-backup beibehalten.',
  exists: 'Dieses Ziel existiert bereits. Bitte einen anderen Namen oder Ordner wählen.',
  service: 'Der Archivdienst ist beschäftigt oder nicht erreichbar. Bitte erneut versuchen.',
  durability: 'Die Ausgabe wurde angelegt. Bitte vor dem Trennen des Laufwerks prüfen.',
  pending: 'Änderungen sind noch nicht gespeichert. Bitte zuerst die Bearbeitung abschließen.',
  failure: 'Der Vorgang ist fehlgeschlagen. Bitte Speicherort und Zugriffsrechte prüfen.',
};
const errors = backupErrors;
export function backupAvailable() {
  return (
    isTauri() &&
    window === window.top &&
    /Macintosh|Mac OS X/.test(navigator.userAgent) &&
    getCurrentWindow().label === 'main' &&
    location.port !== '5173'
  );
}

export type BackupRequest =
  | { action: 'create'; id: string; name: string; active: boolean; beforeTrash?: boolean }
  | { action: 'verify' | 'extract' };
export type BackupControl = { open: (request: BackupRequest) => void; resume: () => boolean };
export function ArchiveBackup({
  flush,
  control,
  back,
  recovery,
}: {
  flush: () => Promise<void>;
  control: React.RefObject<BackupControl | null>;
  back: (saved?: { id: string; name: string }) => void;
  recovery: boolean;
}) {
  useUiLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const [background, setBackground] = useState(false);
  const [request, setRequest] = useState<BackupRequest>({ action: 'verify' });
  const { action } = request;
  const beforeTrash = request.action === 'create' && request.beforeTrash;
  const stayOpen = recovery || beforeTrash;
  const [phase, setPhase] = useState(''),
    [error, setError] = useState(''),
    [done, setDone] = useState(false);
  useEffect(() => {
    if (!background || !done) return;
    const timer = window.setTimeout(() => setBackground(false), 6500);
    return () => window.clearTimeout(timer);
  }, [background, done]);
  const running = useRef(false);
  const password = useRef<HTMLInputElement>(null),
    confirmation = useRef<HTMLInputElement>(null);
  function reset() {
    if (password.current) password.current.value = '';
    if (confirmation.current) confirmation.current.value = '';
    setError('');
    setDone(false);
  }
  function reveal() {
    const el = dialog.current;
    if (!el) return;
    setBackground(false);
    el.returnValue = '';
    el.showModal();
    if (password.current) password.current.focus();
    else el.querySelector('h2')?.focus();
  }
  function resume() {
    if (!running.current && !(background && error)) return false;
    reveal();
    return true;
  }
  useImperativeHandle(control, () => ({
    resume,
    open(next) {
      if (resume()) return;
      reset();
      setRequest(next);
      reveal();
    },
  }));
  async function start() {
    if (running.current) return;
    const value = password.current!.value;
    if (Array.from(value).length < 12) return setError('length');
    if (action === 'create' && value !== confirmation.current?.value) return setError('mismatch');
    running.current = true;
    reset();
    const progress = new Channel<string>();
    progress.onmessage = (message) => {
      if (running.current) setPhase(message);
    };
    try {
      if (request.action === 'create' && request.active) {
        setPhase('saving');
        try {
          await flush();
        } catch (reason) {
          setError(reason instanceof UnsavedInteractiveInput ? reason.code : 'pending');
          return;
        }
      }
      setPhase('picker');
      const result = await invoke<boolean>('archive_backup', {
        action,
        archiveId: request.action === 'create' ? request.id : null,
        password: value,
        progress,
      });
      setDone(result);
    } catch (reason) {
      setError(typeof reason === 'string' && Object.hasOwn(errors, reason) ? reason : 'failure');
    } finally {
      running.current = false;
      setPhase('');
    }
  }
  return (
    <>
      {background && (phase || error || done) && (
        <button type="button" className="archive-backup-notice" onClick={reveal}>
          <HardDriveDownload size={18} />
          <span role="status">{t(done ? completed[action] : error ? errors[error] : phases[phase])}</span>
        </button>
      )}
      <dialog
        ref={dialog}
        className="shortcut-help archive-backup"
        aria-labelledby="archive-backup-title"
        onCancel={(e) => {
          if (stayOpen && running.current) e.preventDefault();
        }}
        onClose={() => {
          setBackground(running.current);
          if (!running.current) reset();
          if (request.action === 'create' && request.beforeTrash) {
            back(
              done && dialog.current?.returnValue === 'continue'
                ? { id: request.id, name: request.name }
                : undefined,
            );
          } else if (recovery || dialog.current?.returnValue === 'back') back();
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header>
          <h2 tabIndex={-1} id="archive-backup-title">
            {t(actions[action])}
          </h2>
          <button
            type="button"
            className="action-button icon-only"
            disabled={Boolean(stayOpen && phase)}
            aria-label={t('Schließen')}
            onClick={() => dialog.current?.close()}
          >
            <X size={20} />
          </button>
        </header>
        <form
          onInput={() => setError('')}
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          {request.action === 'create' && <strong>{request.name}</strong>}
          {phase || done ? (
            <div role="status">
              <HardDriveDownload aria-hidden="true" />
              <strong>{t(done ? completed[action] : phases[phase])}</strong>
              {phase && (
                <>
                  <progress aria-label={t(phases[phase])} />
                  {!stayOpen && <p>{t('Du kannst diesen Dialog schließen. Lass Tafelraum geöffnet.')}</p>}
                </>
              )}
            </div>
          ) : (
            <>
              <p>{t(instructions[action])}</p>
              <label>
                {t(action === 'create' ? 'Passwort (mindestens 12 Zeichen)' : 'Passwort')}
                <input ref={password} type="password" autoComplete="off" maxLength={256} required />
              </label>
              {action === 'create' && (
                <label>
                  {t('Passwort wiederholen')}
                  <input ref={confirmation} type="password" autoComplete="off" maxLength={256} required />
                </label>
              )}
              {error && <p role="alert">{t(errors[error])}</p>}
            </>
          )}
          <footer>
            {phase || done ? (
              !(stayOpen && phase) && (
                <button type="button" onClick={() => dialog.current?.close(beforeTrash ? 'continue' : '')}>
                  {t(phase ? 'Im Hintergrund fortfahren' : beforeTrash ? 'Weiter' : 'Fertig')}
                </button>
              )
            ) : (
              <>
                <button type="button" onClick={() => dialog.current?.close('back')}>
                  {t('Zurück')}
                </button>
                <button type="submit">{t(action === 'create' ? actions.create : 'Datei auswählen …')}</button>
              </>
            )}
          </footer>
        </form>
      </dialog>
    </>
  );
}
