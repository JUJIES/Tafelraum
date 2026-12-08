import {useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import {ChevronRight, Shield, ShieldAlert, X} from 'lucide-react';
import {AgentRightRow} from './AgentRightRow';
import {ChatAutomation} from './ChatAutomation';
import {t} from './i18n';
import {chatAction, type LessonChat, type WorkMode} from './lesson-chat-client';
import './lesson-chat.css';
import './agent-rights-popover.css';

const workModeLabels = {
  draft: 'Nur entwerfen',
  confirm: 'Vor Änderungen fragen',
  prepare: 'Selbstständig vorbereiten',
} satisfies Record<WorkMode, string>;

const shortModeLabels = {
  draft: 'Entwerfen',
  confirm: 'Nachfragen',
  prepare: 'Selbstständig',
} satisfies Record<WorkMode, string>;

const workModes = Object.entries(workModeLabels) as [WorkMode, string][];

export function chatRecipient(chat: LessonChat) {
  const account = chat.status?.accounts?.find(candidate => candidate.id === chat.status?.activeAccountId);
  return account?.email ?? (account ? t('Konto {0}', account.number) : t('Verbundenes ChatGPT-Konto'));
}

export function AgentRightsEntry({chat, settings, onOpen}: {
  chat: LessonChat; settings?: boolean; onOpen(trigger: HTMLButtonElement): void;
}) {
  const state = chat.workModeError ? 'locked' : chat.workMode ?? (chat.connected || chat.status?.phase === 'unavailable' ? 'locked' : 'offline');
  const status = state === 'locked' ? t('Schreibrechte nicht verfügbar')
    : state === 'offline' ? t('ChatGPT nicht verbunden') : chat.manualRights ? t('Manuell') : t(workModeLabels[state]);
  const label = `${t('Agentenrechte')} · ${status}`;
  if (settings) return <button className="settings-option agent-rights-entry" type="button" data-mode={state}
    aria-label={label} title={label} aria-haspopup="dialog" onClick={event => onOpen(event.currentTarget)}>
    <span>{t('Agentenrechte')}<small>{status}</small></span><ChevronRight size={20} aria-hidden="true"/>
  </button>;
  const shortStatus = state === 'locked' || state === 'offline' || chat.manualRights ? status : t(shortModeLabels[state]);
  return <AgentRightsQuickEntry key={`${chat.connected}/${chat.connectionId ?? ''}`} chat={chat} state={state}
    label={label} shortStatus={shortStatus} onOpen={onOpen}/>;
}

function AgentRightsQuickEntry({chat, label, shortStatus, state, onOpen}: {
  chat: LessonChat; label: string; shortStatus: string; state: WorkMode | 'locked' | 'offline';
  onOpen(trigger: HTMLButtonElement): void;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const Icon = state === 'locked' ? ShieldAlert : Shield;

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismissOutside, true);
    return () => document.removeEventListener('pointerdown', dismissOutside, true);
  }, [open]);

  function closeAndRestoreFocus() {
    setOpen(false);
    trigger.current?.focus({preventScroll: true});
  }

  return <div ref={container} className="agent-rights-quick" onBlur={event => {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event => {
    if (!open || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeAndRestoreFocus();
  }}>
    <button ref={trigger} className="action-button agent-rights-shield" type="button" data-mode={state} aria-label={label}
      title={label} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => open ? closeAndRestoreFocus() : setOpen(true)}>
      <Icon size={19} aria-hidden="true"/><span className="agent-rights-current">{shortStatus}</span>
    </button>
    {open && <QuickRights chat={chat} id={id} onChoose={closeAndRestoreFocus} onOpen={() => {
      if (!trigger.current) return;
      setOpen(false);
      onOpen(trigger.current);
    }}/>}
  </div>;
}

function useRightsActions(chat: LessonChat, onChoose?: () => void) {
  const [disclosure, setDisclosure] = useState<{from: WorkMode; manual: boolean}>();
  const [saving, setSaving] = useState<'mode' | 'collection'>();
  const [error, setError] = useState('');
  const {workMode, workModeError, connected, connectionId, collection} = chat;
  const choice = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  // The pending confirmation belongs to the exact mode shown when it opened.
  const pending = connected && !workModeError && disclosure?.from === workMode ? disclosure : undefined;
  useLayoutEffect(() => {
    if (pending) choice.current?.focus();
    else if (disclosure) setDisclosure(undefined);
  }, [disclosure, pending]);

  useLayoutEffect(() => {
    if (saving || disclosure) return;
    returnFocus.current?.focus();
    returnFocus.current = null;
  }, [disclosure, saving]);

  function cancelChoice() {
    setDisclosure(undefined);
  }

  async function changeMode(mode: WorkMode, manual: boolean, trigger?: HTMLButtonElement) {
    if (!connected || !workMode || workModeError || !connectionId || saving) return;
    if (mode === workMode) {
      setDisclosure(undefined);
      chat.setManualRights(manual);
      onChoose?.();
      return;
    }
    const confirmed = !trigger && mode === 'prepare' && !!pending;
    if (trigger) returnFocus.current = trigger;
    if (mode === 'prepare' && !confirmed) {
      setDisclosure({from: workMode, manual});
      setError('');
      return;
    }
    setSaving('mode');
    setError('');
    try {
      await chatAction('work-mode', {mode, expectedMode: workMode, ...(confirmed && {confirmed: true})}, connectionId);
      setDisclosure(undefined);
      chat.setManualRights(manual);
      onChoose?.();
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
      chat.setManualRights(true);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      chat.refresh();
      setSaving(undefined);
    }
  }

  return {disclosure: pending, saving, error, choice,
    cancelChoice, changeMode, changeCollection};
}

type RightsActions = ReturnType<typeof useRightsActions>;

function ModeChoices({chat, actions, quick}: {chat: LessonChat; actions: RightsActions; quick?: boolean}) {
  return <fieldset className="agent-rights-modes" aria-label={t('Arbeitsweise')} disabled={!!actions.saving}>
    {chat.connected && chat.workMode && !chat.workModeError ? workModes.map(([mode, label]) =>
      <button key={mode} className="action-button" data-mode={mode} type="button" aria-label={t(label)}
        aria-pressed={!chat.manualRights && mode === chat.workMode}
        onClick={event => void actions.changeMode(mode, false, event.currentTarget)}>
        <Shield size={17} aria-hidden="true"/>{t(quick ? label : shortModeLabels[mode])}
      </button>) : <p role="alert">{t('Schreibrechte nicht verfügbar')}</p>}
  </fieldset>;
}

function PrepareDisclosure({actions}: {actions: RightsActions}) {
  const {disclosure, choice, saving, changeMode, cancelChoice} = actions;
  if (!disclosure) return null;
  return <div className="agent-rights-confirm">
    <p>{t('Der Assistent darf Stunden anlegen, Materialien archivieren, neu mitgeschickte Anhänge als Material übernehmen sowie Tafel und Präsentationsausschnitte bearbeiten. Mit Archivzugriff darf er auch andere eindeutig beauftragte Stunden selbst auswählen und bearbeiten. Für bereits gespeicherten privaten Kontext ist eine gesonderte Freigabe nötig. Diese Arbeitsweise gilt für dieses Archiv und Konto bis zur Änderung.')}</p>
    <div className="lesson-chat-access-actions">
      <button ref={choice} type="button" className="action-button" onClick={cancelChoice}>{t('Abbrechen')}</button>
      <button type="button" className="action-button" disabled={!!saving} onClick={() => void changeMode('prepare', disclosure.manual)}>{t('Selbstständig vorbereiten erlauben')}</button>
    </div>
  </div>;
}

function QuickRights({chat, id, onChoose, onOpen}: {chat: LessonChat; id: string; onChoose(): void; onOpen(): void}) {
  const popover = useRef<HTMLDivElement>(null);
  const actions = useRightsActions(chat, () => { if (popover.current) onChoose(); });
  useLayoutEffect(() => {
    const target = popover.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
      ?? popover.current?.querySelector<HTMLButtonElement>('button');
    target?.focus({preventScroll: true});
  }, []);
  return <div ref={popover} className="agent-rights-popover" id={id} role="dialog" aria-label={t('Agentenrechte')}>
    <ModeChoices chat={chat} actions={actions} quick/>
    <PrepareDisclosure actions={actions}/>
    {actions.error && <p role="alert">{t(actions.error)}</p>}
    <button type="button" className="action-button agent-rights-all" onClick={onOpen}>
      {t('Alle Agentenrechte')}<ChevronRight size={16} aria-hidden="true"/>
    </button>
  </div>;
}

function Rights({chat}: {chat: LessonChat}) {
  const actions = useRightsActions(chat);
  const {workMode, collection} = chat;
  const {disclosure, saving, error, changeMode, changeCollection} = actions;
  return <>
    {chat.connected ? <>
      <div className="agent-rights-scope"><span>{chatRecipient(chat)}</span>
        {chat.manualRights && workMode && <strong role="status">{t('Manuell')}</strong>}
      </div>
      <ModeChoices chat={chat} actions={actions}/>
      {workMode && !chat.workModeError && <>
        <p className="agent-mode-note">{workMode === 'draft' ? t('Erstellt Entwürfe. Du entscheidest, was du übernimmst.')
          : workMode === 'confirm' ? t('Fragt vor Änderungen an Unterricht und Tafel.')
          : t('Erstellt Stunden, legt Material ab und gestaltet die Tafel selbstständig.')}</p>
        <PrepareDisclosure actions={actions}/>
        <AgentRightRow label={t('Unterricht ändern')} checked={workMode !== 'draft'} disabled={!!saving || !!disclosure}
          help={t('Erlaubt Änderungen an Stunden, Materialien und Tafel. Ausgeschaltet bleiben Ergebnisse als Entwürfe im Chat.')}
          onChange={event => void changeMode(workMode === 'draft' ? 'confirm' : 'draft', true, event.currentTarget)}/>
        <AgentRightRow label={t('Ohne Rückfrage ändern')} checked={workMode === 'prepare'}
          disabled={!!saving || !!disclosure || workMode === 'draft'}
          help={t('Gilt für beauftragte Änderungen. Archivzugriff, Websuche und Medien bleiben separat einstellbar.')}
          onChange={event => void changeMode(workMode === 'prepare' ? 'confirm' : 'prepare', true, event.currentTarget)}/>
      </>}
      <div className="agent-rights-services">
        {collection !== undefined && <AgentRightRow label={t('Archiv durchsuchen')} checked={collection}
          disabled={!!saving || !!disclosure} onChange={() => void changeCollection()}
          help={[
            t('Der Assistent darf das gesamte lokale Archiv einschließlich früherer freigegebener Gespräche und gespeicherter Kontextdateien durchsuchen und relevante Inhalte an ChatGPT übermitteln. Die Freigabe gilt bis zum Widerruf.'),
            t('Zum Archiv gehören Fächer, Reihen, Stunden, Materialien und Tafelbilder. Die Freigabe gilt für dieses Archiv und Konto, auch nach einem Neustart.'),
            t('Alte importierte Beiträge, der Papierkorb und private Schülernotizen sind ausgenommen.'),
            t('Archivkopien übernehmen die Freigabe nicht.'),
            t('Widerruf stoppt den Zugriff auch während eines Auftrags. Bereits übermittelte Inhalte bleiben beim Empfänger.'),
            ...(workMode === 'prepare' ? [t('Mit Archivzugriff darf der Assistent auch andere eindeutig beauftragte Stunden selbst auswählen und bearbeiten.')] : []),
          ].join(' ')}>
          {t('Passende Inhalte an ChatGPT · bis zum Widerruf')}
        </AgentRightRow>}
        {chat.automation && <ChatAutomation chat={chat}/>}
      </div>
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
