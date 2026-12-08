import {useLayoutEffect, useRef, useState} from 'react';
import {Check, ChevronRight, Shield, ShieldAlert, X} from 'lucide-react';
import {ChatAutomation} from './ChatAutomation';
import {t} from './i18n';
import {chatAction, type LessonChat, type WorkMode} from './lesson-chat-client';
import './lesson-chat.css';

const workModeLabels = {
  draft: 'Nur entwerfen',
  confirm: 'Vor Änderungen fragen',
  prepare: 'Selbstständig vorbereiten',
} satisfies Record<WorkMode, string>;

export function chatRecipient(chat: LessonChat) {
  const account = chat.status?.accounts?.find(candidate => candidate.id === chat.status?.activeAccountId);
  return account?.email ?? (account ? t('Konto {0}', account.number) : t('Verbundenes ChatGPT-Konto'));
}

export function AgentRightsEntry({chat, settings, onOpen}: {
  chat: LessonChat; settings?: boolean; onOpen(trigger: HTMLButtonElement): void;
}) {
  const state = chat.workModeError ? 'locked' : chat.workMode ?? (chat.connected || chat.status?.phase === 'unavailable' ? 'locked' : 'offline');
  const status = state === 'locked' ? t('Schreibrechte nicht verfügbar')
    : state === 'offline' ? t('ChatGPT nicht verbunden') : t(workModeLabels[state]);
  const label = `${t('Agentenrechte')} · ${status}`;
  const Icon = state === 'locked' ? ShieldAlert : Shield;
  return <button className={settings ? 'settings-option agent-rights-entry' : 'action-button agent-rights-shield'}
    type="button" data-mode={state} aria-label={label} title={label} aria-haspopup="dialog"
    onClick={event => onOpen(event.currentTarget)}>
    {settings ? <><span>{t('Agentenrechte')}<small>{status}</small></span><ChevronRight size={20} aria-hidden="true"/></>
      : <><Icon size={19} aria-hidden="true"/><span>{status}</span></>}
  </button>;
}

function Rights({chat}: {chat: LessonChat}) {
  const [disclosure, setDisclosure] = useState<WorkMode>();
  const [saving, setSaving] = useState<'mode' | 'collection'>();
  const [error, setError] = useState('');
  const {workMode, connectionId, collection} = chat;
  const choice = useRef<HTMLButtonElement>(null);
  const prepare = useRef<HTMLButtonElement>(null);
  const focusMode = useRef<WorkMode>(undefined);
  const modesField = useRef<HTMLFieldSetElement>(null);
  useLayoutEffect(() => {
    if (disclosure !== undefined && disclosure === workMode) choice.current?.focus();
    else if (disclosure !== undefined) setDisclosure(undefined);
  }, [disclosure, workMode]);

  useLayoutEffect(() => {
    if (saving || !focusMode.current) return;
    modesField.current?.querySelector<HTMLButtonElement>(`button[data-mode="${focusMode.current}"]`)?.focus();
    focusMode.current = undefined;
  }, [saving]);

  function cancelChoice() {
    setDisclosure(undefined);
    prepare.current?.focus();
  }

  async function changeMode(mode: WorkMode, confirmed = false) {
    if (!workMode || !connectionId || saving || mode === workMode) return;
    if (mode === 'prepare' && !confirmed) {
      setDisclosure(workMode);
      setError('');
      return;
    }
    setSaving('mode');
    setError('');
    try {
      await chatAction('work-mode', {mode, expectedMode: workMode, ...(confirmed && {confirmed: true})}, connectionId);
      setDisclosure(undefined);
      focusMode.current = mode;
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      chat.refresh();
      setSaving(undefined);
    }
  }

  async function changeCollection() {
    if (collection === undefined || !connectionId || saving) return;
    setSaving('collection');
    setError('');
    try {
      await chatAction('collection', {granted: !collection}, connectionId);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      chat.refresh();
      setSaving(undefined);
    }
  }

  // The pending confirmation belongs to the exact mode shown when it opened.
  const confirming = disclosure !== undefined && disclosure === workMode;
  const modes = Object.entries(workModeLabels) as [WorkMode, string][];
  return <>
    {chat.connected ? <>
      <p className="agent-rights-scope">{t('Aktuelles Unterrichtsarchiv')} · {chatRecipient(chat)}</p>
      <fieldset ref={modesField} className="agent-rights-modes" disabled={!!saving}>
        <legend>{t('Arbeitsweise')}</legend>
        {chat.workModeError && <p role="alert">{t('Schreibrechte nicht verfügbar')}</p>}
        {workMode ? <>
          {modes.map(([mode, label]) => <button key={mode} ref={mode === 'prepare' ? prepare : undefined}
            className="action-button" data-mode={mode} type="button" aria-pressed={mode === workMode}
            onClick={() => {
              if (disclosure && mode !== 'prepare') setDisclosure(undefined);
              void changeMode(mode);
            }}>{t(label)}{mode === workMode && <Check size={18} aria-hidden="true"/>}</button>)}
          {confirming && <div className="agent-rights-confirm">
            <p>{t('Der Assistent darf Stunden anlegen, Materialien archivieren, neu mitgeschickte Anhänge als Material übernehmen sowie Tafel und Präsentationsausschnitte bearbeiten. Mit Archivzugriff darf er auch andere eindeutig beauftragte Stunden selbst auswählen und bearbeiten. Für bereits gespeicherten privaten Kontext ist eine gesonderte Freigabe nötig. Diese Arbeitsweise gilt für dieses Archiv und Konto bis zur Änderung.')}</p>
            <div className="lesson-chat-access-actions">
              <button ref={choice} type="button" className="action-button" onClick={cancelChoice}>{t('Abbrechen')}</button>
              <button type="button" className="action-button" onClick={() => void changeMode('prepare', true)}>{t('Selbstständig vorbereiten erlauben')}</button>
            </div>
          </div>}
        </> : !chat.workModeError && <p role="status">{t('Schreibrechte nicht verfügbar')}</p>}
      </fieldset>
      <section className="agent-rights-knowledge">
        <h3>{t('Wissensraum')}</h3>
        <p>{t(collection ? 'Freigegebenes Unterrichtsarchiv' : 'Aktuelle Stunde und mitgegebene Inhalte')}</p>
        <p>{t('Der Assistent darf das gesamte lokale Archiv einschließlich früherer freigegebener Gespräche und gespeicherter Kontextdateien durchsuchen und relevante Inhalte an ChatGPT übermitteln. Die Freigabe gilt bis zum Widerruf.')}</p>
        {workMode === 'prepare' && <p>{t('Mit Archivzugriff darf der Assistent auch andere eindeutig beauftragte Stunden selbst auswählen und bearbeiten.')}</p>}
        <details>
          <summary>{t('Umfang des Archivzugriffs')}</summary>
          <p>{t('Zum Archiv gehören Fächer, Reihen, Stunden, Materialien und Tafelbilder. Die Freigabe gilt für dieses Archiv und Konto, auch nach einem Neustart.')}</p>
          <p>{t('Alte importierte Beiträge, der Papierkorb und private Schülernotizen sind ausgenommen.')}</p>
          <p>{t('Archivkopien übernehmen die Freigabe nicht.')}</p>
          {collection && <p>{t('Widerruf stoppt den Zugriff auch während eines Auftrags. Bereits übermittelte Inhalte bleiben beim Empfänger.')}</p>}
        </details>
        {collection !== undefined && <button type="button" className="action-button" aria-disabled={!!saving}
          onClick={() => void changeCollection()}>{t(collection ? 'Zugriff widerrufen' : 'Lesezugriff erlauben')}</button>}
      </section>
      {chat.automation && <ChatAutomation chat={chat}/>}
    </> : <p role="status">{t(chat.status?.phase === 'unavailable' ? 'Agentenrechte sind gerade nicht verfügbar.'
      : 'Verbinde ChatGPT in den Einstellungen, um die Agentenrechte zu verwalten.')}</p>}
    {error && <p role="alert">{t(error)}</p>}
  </>;
}

export function AgentRightsDialog({chat, trigger, onClose}: {
  chat: LessonChat; trigger: HTMLButtonElement; onClose(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    trigger.focus({preventScroll: true});
    dialog.current?.showModal();
  }, [trigger]);
  return <dialog ref={dialog} className="lesson-chat-access agent-rights-dialog" aria-labelledby="agent-rights-title"
    onClose={onClose} onKeyDown={event => event.stopPropagation()}>
    <header className="agent-rights-header">
      <h2 id="agent-rights-title">{t('Agentenrechte')}</h2>
      <button type="button" className="action-button icon-only" aria-label={t('Schließen')} title={t('Schließen')} autoFocus
        onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true"/></button>
    </header>
    <Rights key={`${chat.connected}/${chat.connectionId ?? ''}`} chat={chat}/>
  </dialog>;
}
