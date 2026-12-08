import {AgentRightsEntry} from './AgentRightsDialog';
import {useEffect, useRef, useState} from 'react';
import {ChevronDown} from 'lucide-react';
import {chatAction, lessonChatMode, lessonChatSettingsReturn, useLessonChat, type ChatAccount, type LessonChat} from './lesson-chat-client';
import {t} from './i18n';
import {openExternalWebUrl} from './canvas/external-link';

function accountLabel(account: ChatAccount) {
  const label = t('Konto {0}', account.number);
  return account.email ? label + ' · ' + account.email : label;
}

export function LessonChatSettings({chat, initialOpen = lessonChatSettingsReturn, focusRequest = 0, onAgentRights}: {
  chat: LessonChat; initialOpen?: boolean; focusRequest?: number; onAgentRights?(trigger: HTMLButtonElement): void;
}) {
  const [open, setOpen] = useState(initialOpen || Boolean(focusRequest));
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [accountId, setAccountId] = useState<string>();
  const entry = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!focusRequest) return;
    setOpen(true);
    entry.current?.focus();
  }, [focusRequest]);
  if (!lessonChatMode) return null;
  const fixture = lessonChatMode === 'fixture';
  const personal = lessonChatMode === 'personal';
  const canConnect = !personal || chat.enabled;
  const phase = chat.status?.phase;
  const accounts = chat.status?.accounts ?? [];
  const active = accounts.find(account => account.id === chat.status?.activeAccountId);
  const selected = accounts.find(account => account.id === (accountId ?? accounts[0]?.id));
  const retryId = chat.status?.retryId;
  const status = fixture ? t('Testmodell · Mit synthetischem Archiv verbunden') : t(chat.status?.detail || (
    phase === 'disconnecting' || (working && chat.connected) ? 'Verbindung wird getrennt …' : chat.connected ? 'ChatGPT ist verbunden.'
      : phase === 'verifying' ? 'ChatGPT-Plan wird geprüft …' : phase === 'authorizing' ? 'Warte auf Zustimmung …'
      : personal ? (chat.enabled ? 'Stundenchat-Vorschau ist eingeschaltet.' : 'Stundenchat-Vorschau ist ausgeschaltet.')
      : 'Synthetische Inhalte werden über deinen ChatGPT-Plan verarbeitet.'));
  const blocked = working || (chat.busy && !chat.connected) || phase === 'verifying' || phase === 'disconnecting';

  async function change(action: 'connect' | 'retry' | 'cancel' | 'enable' | 'disable') {
    setWorking(true);
    setError('');
    try {
      if (action === 'enable' || action === 'disable') await chatAction(action);
      else if (action === 'cancel') await chatAction('login', {retryId, cancel: true});
      else if (chat.connected) {
        await chatAction('logout', {}, chat.connectionId);
        setAccountId(active?.id);
      }
      else {
        const {authorizationUrl} = await chatAction<{authorizationUrl: string}>('login',
          action === 'retry' ? {retryId} : {accountId: selected?.id});
        if ('__TAURI_INTERNALS__' in window) await openExternalWebUrl(authorizationUrl);
        else location.assign(authorizationUrl);
      }
    } catch (reason) { setError((reason as Error).message); }
    finally { setWorking(false); chat.refresh(); }
  }
  return <div className="lesson-chat-settings">
    <button ref={entry} className="settings-option" type="button" aria-expanded={open} aria-controls="lesson-chat-providers"
      onClick={() => setOpen(value => !value)}>
      <span>{chat.connected && !fixture ? 'ChatGPT' : t('ChatGPT verbinden')}{chat.connected && !fixture && !open && <small>{t('Verbunden')}</small>}</span>
      <ChevronDown size={20} aria-hidden="true"/>
    </button>
    <div id="lesson-chat-providers" className="lesson-chat-provider" hidden={!open}>
      <p role="status">{active && chat.connected && !working ? t('ChatGPT verbunden mit {0}', accountLabel(active)) : status}</p>
      {personal && <p>{t('Nach der Anmeldung kann ChatGPT Nachrichten, angehängte Dateien und für deinen Auftrag abgerufene Unterrichtsinhalte verarbeiten.')}</p>}
      {canConnect && retryId && <>
        <button className="settings-option lesson-chat-provider-action" type="button" disabled={blocked}
          onClick={() => void change('retry')}>{t('Anmeldeversuch wiederholen')}</button>
        <button className="settings-option lesson-chat-provider-action" type="button" disabled={blocked}
          onClick={() => void change('cancel')}>{t('Anmeldeversuch abbrechen')}</button>
      </>}
      {!chat.connected && canConnect && accounts.length > 0 && <label className="settings-select-row lesson-chat-account-select">
        <span>{t('ChatGPT-Konto')}</span>
        <span className="settings-select-control">
          <select value={selected?.id ?? ''} disabled={blocked} onChange={event => setAccountId(event.target.value)}>
            {accounts.map(account => <option key={account.id} value={account.id}>{accountLabel(account)}</option>)}
            <option value="">{t('Anderes ChatGPT-Konto')}</option>
          </select>
          <ChevronDown aria-hidden="true"/>
        </span>
      </label>}
      {!fixture && canConnect && <button className="settings-option lesson-chat-provider-action" type="button"
        disabled={blocked} onClick={() => void change('connect')}>
        {chat.connected ? t('ChatGPT trennen') : t(retryId ? 'Neue Anmeldung starten' : selected ? 'Erneut anmelden' : 'Mit ChatGPT anmelden')}
      </button>}
      {personal && <button className="settings-option lesson-chat-provider-action" type="button"
        disabled={blocked || !phase} onClick={() => void change(chat.enabled ? 'disable' : 'enable')}>
        {chat.enabled ? t('Vorschau ausschalten') : t('Vorschau einschalten')}
      </button>}
      {error && <p role="alert">{t(error)}</p>}
    </div>
    {chat.enabled && onAgentRights && (personal || chat.collection !== undefined) &&
      <AgentRightsEntry chat={chat} settings onOpen={onAgentRights}/>}
  </div>;
}

export function LessonChatLabSettings() {
  const chat = useLessonChat('');
  return <main className="lesson-chat-lab-settings">
    <h1>{t('Einstellungen')}</h1>
    <LessonChatSettings chat={chat} initialOpen/>
  </main>;
}
