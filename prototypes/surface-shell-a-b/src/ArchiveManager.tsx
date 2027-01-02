import { Channel, invoke } from '@tauri-apps/api/core';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import {
  Pencil,
  Trash2,
  X,
  FolderPlus,
  HardDriveDownload,
  History,
  FileCheck2,
  FolderOpen,
} from 'lucide-react';
import { UnsavedInteractiveInput } from './useArchiveBackupFlush';
import { archiveId } from './archive-session';
import { t, useUiLocale } from './i18n';
import { ArchiveBackup, backupErrors, type BackupControl, type BackupRequest } from './ArchiveBackup';

type Entry = { id: string; name: string };
type Registry = { active: string; entries: Entry[]; undo?: Entry | null; conflicts?: string[] };
type Mode = 'list' | 'create' | 'rename' | 'restore' | 'open' | 'trash';
const labels = {
  trash: 'Archiv löschen',
  create: 'Archiv erstellen',
  rename: 'Umbenennen',
  restore: 'Aus Sicherung wiederherstellen',
  open: 'Öffnen und neu starten',
  list: 'Unterrichtsarchive',
};
function currentName(registry: Registry) {
  return registry.active === archiveId
    ? registry.entries.find((item) => item.id === archiveId)?.name
    : undefined;
}
export async function confirmArchive(id: string) {
  return currentName(await manage('ready', id));
}
function manage(action: Mode | 'ready', id = '', name = '') {
  return invoke<Registry>('manage_archives', { action, id, name });
}
export type ArchiveControl = { open: () => void };
export function ArchiveManager({
  control,
  onActiveName,
  recovery = false,
  flush,
}: {
  onActiveName?: (name: string) => void;
  control?: React.RefObject<ArchiveControl | null>;
  recovery?: boolean;
  flush: (intent?: 'backup' | 'switch') => Promise<void>;
}) {
  useUiLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const backup = useRef<BackupControl>(null);
  function openBackup(request: BackupRequest) {
    dialog.current?.close();
    backup.current?.open(request);
  }
  function open(afterBackup?: Entry) {
    if (backup.current?.resume()) return;
    if (dialog.current?.open) return;
    show('list');
    setRegistry(undefined);
    dialog.current?.showModal();
    dialog.current?.querySelector('h2')?.focus();
    void run('list', undefined, afterBackup);
  }
  useImperativeHandle(control, () => ({ open }));
  useEffect(() => {
    if (recovery) open();
  }, [recovery]);

  const [registry, setRegistry] = useState<Registry>();
  const [entry, setEntry] = useState<Entry>();
  const [mode, setMode] = useState<Mode>('list');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const [backupVerified, setBackupVerified] = useState(false);
  // Replacing a form can leave focus on the canvas after its submit button disappears.
  useLayoutEffect(() => {
    const el = dialog.current;
    if (el?.open && !busy && !el.contains(document.activeElement)) el.querySelector('h2')?.focus();
  }, [mode, busy]);
  function show(next: Mode, item?: Entry) {
    setBackupVerified(false);
    setMode(next);
    setEntry(item);
    setError('');
  }
  async function run(action: Mode, form?: HTMLFormElement, afterBackup?: Entry) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const fields = form && new FormData(form);
      const name = String(fields?.get('name') ?? '').trim();
      if (action === 'open') {
        try {
          await flush('switch');
        } catch (reason) {
          throw reason instanceof UnsavedInteractiveInput ? reason.code : 'pending';
        }
      }
      let result: Registry;
      if (action === 'restore') {
        const password = String(fields?.get('password'));
        const secret = form?.querySelector<HTMLInputElement>('input[type=password]');
        if (secret) secret.value = '';
        if (Array.from(password).length < 12) throw 'length';
        if (
          !(await invoke<boolean>('archive_backup', {
            action,
            name,
            password,
            progress: new Channel<string>(),
          }))
        )
          return;
        result = await manage('list');
      } else result = await manage(action, entry?.id, action === 'trash' ? entry?.name : name);
      setRegistry(result);
      const activeName = currentName(result);
      if (activeName) onActiveName?.(activeName);
      const added =
        (action === 'restore' || action === 'create') && result.entries.find((e) => e.name === name);
      const saved =
        afterBackup &&
        result.entries.find(
          (e) => e.id === afterBackup.id && e.name === afterBackup.name && e.id !== result.active,
        );
      if (saved) {
        show('trash', saved);
        setBackupVerified(true);
      } else if (added) show('open', added);
      else show('list');
    } catch (reason) {
      setError(
        typeof reason === 'string' && Object.hasOwn(backupErrors, reason)
          ? backupErrors[reason]
          : 'Archiv nicht verfügbar. Bitte prüfe, ob alle Änderungen gespeichert sind.',
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <dialog
        className="shortcut-help archive-manager"
        ref={dialog}
        onClose={() => {
          dialog.current?.querySelector('form')?.reset();
          show('list');
          setRegistry(undefined);
        }}
        aria-labelledby="archives-title"
        onKeyDown={(e) => e.stopPropagation()}
        onCancel={(e) => {
          if (busy || recovery) e.preventDefault();
        }}
      >
        <header>
          <h2 tabIndex={-1} id="archives-title">
            {t(labels[mode])}
          </h2>
          {!recovery && (
            <button
              className="action-button icon-only"
              disabled={busy}
              type="button"
              aria-label={t('Schließen')}
              onClick={() => dialog.current?.close()}
            >
              <X size={20} />
            </button>
          )}
        </header>
        <form
          key={mode}
          onClickCapture={(event) => {
            // A second click can land on a different action when the dialog changes height.
            if (event.detail > 1 && (event.target as Element).closest('button')) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            if (mode !== 'list' && mode !== 'trash') void run(mode, e.currentTarget);
          }}
        >
          <fieldset disabled={busy}>
            {mode === 'list' ? (
              registry && (
                <>
                  <p>
                    {t(
                      recovery
                        ? 'Das zuletzt verwendete Archiv konnte nicht geöffnet werden. Öffne ein anderes Archiv oder stelle eine Sicherung wieder her. Deine Dateien bleiben erhalten.'
                        : 'Stunden, Materialien und Chats bleiben im jeweiligen Archiv.',
                    )}
                  </p>
                  <div className="archive-list">
                    {registry.entries.map((item) => (
                      <div key={item.id}>
                        <strong>{item.name}</strong>
                        <button
                          type="button"
                          aria-label={t('Umbenennen') + ' · ' + item.name}
                          onClick={() => show('rename', item)}
                        >
                          <Pencil size={16} />
                        </button>
                        {recovery || item.id === registry.active ? (
                          <span aria-hidden="true" />
                        ) : (
                          <button
                            type="button"
                            className="archive-trash"
                            aria-label={t(labels.trash) + ' · ' + item.name}
                            title={t(labels.trash)}
                            onClick={() => show('trash', item)}
                          >
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        )}
                        {recovery && item.id === registry.active ? (
                          <span />
                        ) : (
                          <button
                            type="button"
                            aria-label={t('Sichern') + ' · ' + item.name}
                            onClick={() =>
                              openBackup({ action: 'create', ...item, active: item.id === registry.active })
                            }
                          >
                            <HardDriveDownload size={16} aria-hidden="true" />
                            {t('Sichern')}
                          </button>
                        )}
                        {item.id === registry.active ? (
                          <span>{t(recovery ? 'Fehler' : 'Aktiv')}</span>
                        ) : (
                          <button type="button" onClick={() => show('open', item)}>
                            {t('Öffnen')}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <button className="archive-create" type="button" onClick={() => show('create')}>
                    <FolderPlus size={18} aria-hidden="true" />
                    {t(labels.create)}
                  </button>
                  <section className="archive-files">
                    <h3>{t('Sicherungsdatei')}</h3>
                    <button type="button" aria-label={t(labels.restore)} onClick={() => show('restore')}>
                      <History size={17} aria-hidden="true" />
                      {t('Wiederherstellen')}
                    </button>
                    <button type="button" onClick={() => openBackup({ action: 'verify' })}>
                      <FileCheck2 size={17} aria-hidden="true" />
                      {t('Prüfen')}
                    </button>
                    <button type="button" onClick={() => openBackup({ action: 'extract' })}>
                      <FolderOpen size={17} aria-hidden="true" />
                      {t('Entpacken')}
                    </button>
                  </section>
                </>
              )
            ) : mode === 'trash' && entry ? (
              <>
                <strong>{t('Möchtest du das Archiv „{0}“ wirklich löschen?', entry.name)}</strong>
                <p>
                  {t(
                    'Alle Stunden, Materialien, Notizen und Chats dieses Archivs werden entfernt. In Tafelraum kannst du das Archiv nur aus einer Sicherung wiederherstellen.',
                  )}
                </p>
                {backupVerified && <p role="status">{t('Sicherung gespeichert und geprüft.')}</p>}
                <footer>
                  <button type="button" onClick={() => show('list')}>
                    {t('Abbrechen')}
                  </button>
                  {!backupVerified && (
                    <button
                      type="button"
                      onClick={() =>
                        openBackup({ action: 'create', ...entry, active: false, beforeTrash: true })
                      }
                    >
                      <HardDriveDownload size={16} aria-hidden="true" />
                      {t('Vorher sichern')}
                    </button>
                  )}
                  <button type="button" className="is-destructive" onClick={() => void run('trash')}>
                    <Trash2 size={16} aria-hidden="true" />
                    {t(labels.trash)}
                  </button>
                </footer>
              </>
            ) : (
              <>
                {mode === 'open' ? (
                  <>
                    <strong>{entry?.name}</strong>
                    <p>
                      {t(
                        recovery
                          ? 'Tafelraum startet mit diesem Archiv neu.'
                          : 'Tafelraum speichert deine Änderungen und startet mit diesem Archiv neu.',
                      )}
                    </p>
                  </>
                ) : (
                  <>
                    <label>
                      {t('Archivname')}
                      <input
                        autoFocus
                        name="name"
                        defaultValue={entry?.name}
                        required
                        maxLength={80}
                        pattern=".*\S.*"
                      />
                    </label>
                    {mode === 'restore' && (
                      <>
                        <p>
                          {t(
                            'Wähle anschließend die Sicherungsdatei. Es entsteht ein neues, unabhängiges Archiv.',
                          )}
                        </p>
                        <label>
                          {t('Passwort')}
                          <input
                            name="password"
                            type="password"
                            autoComplete="off"
                            required
                            maxLength={256}
                          />
                        </label>
                      </>
                    )}
                  </>
                )}
                <footer>
                  <button type="button" onClick={() => show('list')}>
                    {t('Zurück')}
                  </button>
                  <button type="submit">{t(mode === 'restore' ? 'Datei auswählen …' : labels[mode])}</button>
                </footer>
              </>
            )}
          </fieldset>
          {busy && <progress aria-label={t(labels[mode])} />}
          {error && <p role="alert">{t(error)}</p>}
          {error && !busy && mode === 'list' && !registry && (
            <button type="button" onClick={() => void run('list')}>
              {t('Erneut versuchen')}
            </button>
          )}
        </form>
      </dialog>
      <ArchiveBackup control={backup} flush={flush} back={open} recovery={recovery} />
    </>
  );
}

export function ArchiveRecovery() {
  return (
    <main className="app-shell">
      <ArchiveManager recovery flush={async () => {}} />
    </main>
  );
}
