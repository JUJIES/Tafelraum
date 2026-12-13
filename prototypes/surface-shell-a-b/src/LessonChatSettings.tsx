import {AgentRightsEntry, chatRecipient} from './AgentRightsDialog';
import {useState} from 'react';
import {chatAction, lessonChatMode, useLessonChat, type LessonChat} from './lesson-chat-client';
import {t} from './i18n';
import {openExternalWebUrl} from './canvas/external-link';

export function LessonChatSettings({chat, onAgentRights}: {
  chat: LessonChat; onAgentRights?(trigger: HTMLButtonElement): void;
}) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  if (!lessonChatMode) return null;
  const fixture = lessonChatMode === 'fixture';
  const personal = lessonChatMode === 'personal';
  const phase = chat.status?.phase;
  const status = fixture ? t('Testmodell · Mit synthetischem Archiv verbunden')
    : phase === 'disconnecting' || (working && chat.connected) ? t('Verbindung wird getrennt …')
    : chat.connected ? chatRecipient(chat)
    : phase === 'verifying' ? t('ChatGPT-Plan wird geprüft …')
    : phase === 'authorizing' ? t('Warte auf Zustimmung …')
    : phase === 'unavailable' ? t('Der Assistent ist gerade nicht erreichbar.')
    : chat.status?.detail ? t(chat.status.detail) : '';
  const blocked = working || !phase || phase === 'unavailable' || (chat.busy && !chat.connected)
    || phase === 'verifying' || phase === 'disconnecting';
  const actionLabel = chat.connected ? t('ChatGPT trennen') : t('ChatGPT verbinden');

  async function change(action: 'connect' | 'disconnect') {
    setWorking(true);
    setError('');
    try {
      if (action === 'disconnect') {
        await chatAction('logout', {}, chat.connected ? chat.connectionId : undefined);
      } else {
        if (personal && phase === 'disabled') await chatAction('enable');
        const {authorizationUrl} = await chatAction<{authorizationUrl?: string}>('login', {});
        if (!authorizationUrl) return;
        if ('__TAURI_INTERNALS__' in window) await openExternalWebUrl(authorizationUrl);
        else location.assign(authorizationUrl);
      }
    } catch (reason) { setError((reason as Error).message); }
    finally { setWorking(false); chat.refresh(); }
  }

  return <div className="lesson-chat-settings">
    <button className="settings-option lesson-chat-account" type="button" role="switch"
      aria-checked={chat.connected} aria-label={actionLabel} aria-describedby={status ? 'chat-account-status' : undefined}
      title={actionLabel} disabled={fixture || blocked} onClick={() => void change(chat.connected ? 'disconnect' : 'connect')}>
      <span>ChatGPT{status && <small id="chat-account-status" role="status">{status}</small>}</span>
      <span className="settings-option-switch" aria-hidden="true"><span/></span>
    </button>
    {!chat.connected && !fixture && chat.status?.canDisconnect && <button className="settings-option"
      type="button" disabled={blocked} onClick={() => void change('disconnect')}>{t('ChatGPT trennen')}</button>}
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
