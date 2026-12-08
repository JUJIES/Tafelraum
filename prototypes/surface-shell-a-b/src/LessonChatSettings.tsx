import {AgentRightsEntry} from './AgentRightsDialog';
import {useState} from 'react';
import {ChevronDown} from 'lucide-react';
import {chatAction, lessonChatMode, useLessonChat, type ChatAccount, type LessonChat} from './lesson-chat-client';
import {t} from './i18n';
import {openExternalWebUrl} from './canvas/external-link';

function accountLabel(account: ChatAccount) {
  return account.email || t('Konto {0}', account.number);
}

export function LessonChatSettings({chat, onAgentRights}: {
  chat: LessonChat; onAgentRights?(trigger: HTMLButtonElement): void;
}) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [accountId, setAccountId] = useState<string>();
  if (!lessonChatMode) return null;
  const fixture = lessonChatMode === 'fixture';
  const personal = lessonChatMode === 'personal';
  const phase = chat.status?.phase;
  const accounts = chat.status?.accounts ?? [];
  const active = accounts.find(account => account.id === chat.status?.activeAccountId);
  const selected = accounts.find(account => account.id === (accountId ?? accounts[0]?.id));
  const retryId = chat.status?.retryId;
  const status = fixture ? t('Testmodell · Mit synthetischem Archiv verbunden')
    : phase === 'disconnecting' || (working && chat.connected) ? t('Verbindung wird getrennt …')
    : chat.connected ? (active ? accountLabel(active) : t('Verbunden'))
    : phase === 'verifying' ? t('ChatGPT-Plan wird geprüft …')
    : phase === 'authorizing' ? t('Warte auf Zustimmung …')
    : phase === 'unavailable' ? t('Der Assistent ist gerade nicht erreichbar.')
    : chat.status?.detail ? t(chat.status.detail) : '';
  const blocked = working || !phase || phase === 'unavailable' || (chat.busy && !chat.connected)
    || phase === 'verifying' || phase === 'disconnecting';
  const actionLabel = chat.connected ? t('ChatGPT trennen') : t('ChatGPT verbinden');

  async function change(action: 'connect' | 'retry' | 'cancel') {
    setWorking(true);
    setError('');
    try {
      if (action === 'cancel') await chatAction('login', {retryId, cancel: true});
      else if (chat.connected) {
        await chatAction('logout', {}, chat.connectionId);
        setAccountId(active?.id);
      } else {
        // Dormant personal profiles open their local store only on explicit sign-in.
        if (personal && phase === 'disabled') await chatAction('enable');
        const {authorizationUrl} = await chatAction<{authorizationUrl: string}>('login',
          action === 'retry' ? {retryId} : {accountId: selected?.id});
        if ('__TAURI_INTERNALS__' in window) await openExternalWebUrl(authorizationUrl);
        else location.assign(authorizationUrl);
      }
    } catch (reason) { setError((reason as Error).message); }
    finally { setWorking(false); chat.refresh(); }
  }

  return <div className="lesson-chat-settings">
    <button className="settings-option lesson-chat-account" type="button" role="switch"
      aria-checked={chat.connected} aria-label={actionLabel} aria-describedby={status ? 'chat-account-status' : undefined}
      title={actionLabel} disabled={fixture || blocked} onClick={() => void change('connect')}>
      <span>ChatGPT{status && <small id="chat-account-status" role="status">{status}</small>}</span>
      <span className="settings-option-switch" aria-hidden="true"><span/></span>
    </button>
    {!chat.connected && !fixture && <div className="lesson-chat-provider">
      {accounts.length > 0 && <label className="settings-select-row lesson-chat-account-select">
        <span>{t('ChatGPT-Konto')}</span>
        <span className="settings-select-control">
          <select value={selected?.id ?? ''} disabled={blocked} onChange={event => setAccountId(event.target.value)}>
            {accounts.map(account => <option key={account.id} value={account.id}>{accountLabel(account)}</option>)}
            <option value="">{t('Anderes ChatGPT-Konto')}</option>
          </select>
          <ChevronDown aria-hidden="true"/>
        </span>
      </label>}
      {retryId && <>
        <button className="settings-option lesson-chat-provider-action" type="button" disabled={blocked}
          onClick={() => void change('retry')}>{t('Anmeldeversuch wiederholen')}</button>
        <button className="settings-option lesson-chat-provider-action" type="button" disabled={blocked}
          onClick={() => void change('cancel')}>{t('Anmeldeversuch abbrechen')}</button>
      </>}
    </div>}
    {error && <p className="lesson-chat-error" role="alert">{t(error)}</p>}
    {chat.connected && onAgentRights && (personal || chat.collection !== undefined) &&
      <AgentRightsEntry chat={chat} settings onOpen={onAgentRights}/>}
  </div>;
}

export function LessonChatLabSettings() {
  const chat = useLessonChat('');
  return <main className="lesson-chat-lab-settings">
    <h1>{t('Einstellungen')}</h1>
    <LessonChatSettings chat={chat}/>
  </main>;
}
