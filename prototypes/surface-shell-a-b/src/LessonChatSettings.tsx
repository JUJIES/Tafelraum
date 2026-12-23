import {AgentRightsEntry, chatRecipient} from './AgentRightsDialog';
import {ChevronDown, ChevronRight, Trash2} from 'lucide-react';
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
  const pending = phase === 'authorizing';
  const device = pending ? chat.status?.device : undefined;
  const status = fixture ? t('Testmodell · Mit synthetischem Archiv verbunden')
    : phase === 'disconnecting' || (working && chat.connected) ? t('Verbindung wird getrennt …')
    : chat.connected ? chatRecipient(chat)
    : phase === 'verifying' ? t('ChatGPT-Plan wird geprüft …')
    : phase === 'authorizing' ? t('Warte auf Zustimmung …')
    : phase === 'unavailable' ? t('Der Assistent ist gerade nicht erreichbar.')
    : chat.status?.detail ? t(chat.status.detail) : '';
  const blocked = lessonChatMode === 'practice' || working || !phase || phase === 'unavailable' || (chat.busy && !chat.connected)
    || phase === 'verifying' || phase === 'disconnecting';
  const actionLabel = chat.connected ? t('ChatGPT trennen') : t('ChatGPT verbinden');

  async function change(action: 'connect' | 'device' | 'cancel' | 'disconnect') {
    setWorking(true);
    setError('');
    try {
      if (action === 'cancel') {
        await chatAction('login-cancel', {attemptId: chat.status?.attemptId});
      } else if (action === 'disconnect') {
        await chatAction('logout', {}, chat.connected ? chat.connectionId : undefined);
      } else {
        if (personal && phase === 'disabled') await chatAction('enable');
        const {authorizationUrl} = await chatAction<{authorizationUrl?: string}>('login',
          action === 'device' ? {type: 'chatgptDeviceCode'} : {});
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
      title={actionLabel} disabled={fixture || blocked || pending} onClick={() => void change(chat.connected ? 'disconnect' : 'connect')}>
      <span>ChatGPT{status && <small id="chat-account-status" role="status">{status}</small>}</span>
      <span className="settings-option-switch" aria-hidden="true"><span/></span>
    </button>
    {(personal || lessonChatMode === 'practice') && !chat.status?.canDisconnect && ['disabled', 'disconnected', 'error'].includes(phase ?? '') &&
      <button className="settings-option" disabled={blocked} onClick={() => void change('device')}>
        {t('Mit Gerätecode anmelden')}
      </button>}
    {device && <div className="lesson-chat-device" role="status">
      <span>{t('Öffne diese Adresse auf deinem Smartphone und gib den Code ein.')}</span>
      <strong>{device.verificationUrl}</strong>
      <code>{device.userCode}</code>
      <span>{t('Teile den Code mit niemandem.')}</span>
    </div>}
    {pending && chat.status?.attemptId && <button className="settings-option" disabled={working}
      onClick={() => void change('cancel')}>{t('Anmeldung abbrechen')}</button>}
    {!chat.connected && !fixture && chat.status?.canDisconnect && <button className="settings-option"
      type="button" disabled={blocked} onClick={() => void change('disconnect')}>{t('ChatGPT trennen')}</button>}
    {error && t(error) !== status && <p className="lesson-chat-error" role="alert">{t(error)}</p>}
    {chat.connected && onAgentRights && (personal || chat.collection !== undefined) &&
      <AgentRightsEntry chat={chat} settings onOpen={onAgentRights}/>}
    {chat.connected && personal && chat.connectionId &&
      <WebsiteAccess key={chat.connectionId} connectionId={chat.connectionId} busy={chat.busy}/>}
  </div>;
}

export function LessonChatLabSettings() {
  const chat = useLessonChat('');
  return <main className="lesson-chat-lab-settings">
    <h1>{t('Einstellungen')}</h1>
    <LessonChatSettings chat={chat}/>
  </main>;
}

function WebsiteAccess({connectionId, busy}: {connectionId: string; busy: boolean}) {
  const [origins, setOrigins] = useState<string[]>();
  const [working, setWorking] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [failed, setFailed] = useState(false);

  async function load(forget?: string) {
    setFailed(false);
    setWorking(true);
    try {
      const result = await chatAction<{origins: string[]}>('website-access', {forget}, connectionId);
      setOrigins(result.origins);
      setConfirm('');
    } catch { setFailed(true); }
    finally { setWorking(false); }
  }
  return <>
    <button className="settings-option" type="button" aria-expanded={Boolean(origins)} disabled={working || busy}
      onClick={() => {setConfirm(''); setFailed(false); if (origins) setOrigins(undefined); else void load();}}>
      <span>{t('Website-Zugänge')}</span>{origins ? <ChevronDown size={20}/> : <ChevronRight size={20}/>}
    </button>
    {origins && <div className="lesson-chat-websites">
      {!origins.length && <p>{t('Keine Website-Zugänge gespeichert.')}</p>}
      {origins.map(origin => <div key={origin}>
        <button type="button" className="settings-option" disabled={working || busy}
          aria-label={t('Zugang entfernen') + ' · ' + origin} onClick={() => setConfirm(origin)}>
          <bdi dir="ltr">{origin.slice(8)}</bdi><Trash2 size={16} aria-hidden="true"/>
        </button>
        {confirm === origin && <>
          <p>{t('Gespeicherte Sitzung und Passwort für diese Website auf diesem Mac entfernen?')}</p>
          <div className="lesson-chat-approval-actions">
            <button type="button" className="action-button" onClick={() => setConfirm('')}>{t('Abbrechen')}</button>
            <button type="button" className="action-button" disabled={working || busy} onClick={() => void load(origin)}>{t('Entfernen')}</button>
          </div>
        </>}
      </div>)}
    </div>}
    {failed && <p className="lesson-chat-error" role="alert">{t('Website-Zugänge sind gerade nicht verfügbar.')}</p>}
  </>;
}
