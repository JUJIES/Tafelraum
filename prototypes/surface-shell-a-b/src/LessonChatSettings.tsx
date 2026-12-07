import {useEffect, useRef, useState} from 'react';
import {ChevronDown} from 'lucide-react';
import {chatAction, lessonChatMode, lessonChatSettingsReturn, useLessonChat, type LessonChat} from './lesson-chat-client';
import {t} from './i18n';
import {openExternalWebUrl} from './canvas/external-link';

export function LessonChatSettings({chat, initialOpen = lessonChatSettingsReturn, focusRequest = 0}: {
  chat: LessonChat; initialOpen?: boolean; focusRequest?: number;
}) {
  const [open, setOpen] = useState(initialOpen || Boolean(focusRequest));
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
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
  const status = fixture ? t('Testmodell · Mit synthetischem Archiv verbunden') : t(chat.status?.detail || (
    phase === 'disconnecting' || (working && chat.connected) ? 'Verbindung wird getrennt …' : chat.connected ? 'ChatGPT ist verbunden.'
      : phase === 'verifying' ? 'ChatGPT-Plan wird geprüft …' : phase === 'authorizing' ? 'Warte auf Zustimmung …'
      : personal ? (chat.enabled ? 'Stundenchat-Vorschau ist eingeschaltet.' : 'Stundenchat-Vorschau ist ausgeschaltet.')
      : 'Synthetische Inhalte werden über deinen ChatGPT-Plan verarbeitet.'));
  const blocked = working || (chat.busy && !chat.connected) || phase === 'verifying' || phase === 'disconnecting';

  async function change(action: 'connect' | 'enable' | 'disable') {
    setWorking(true);
    setError('');
    try {
      if (action !== 'connect') await chatAction(action);
      else if (chat.connected) await chatAction('logout');
      else {
        const {authorizationUrl} = await chatAction<{authorizationUrl: string}>('login');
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
      <p role="status">{status}</p>
      {personal && <p>{t('Nach der Anmeldung kann ChatGPT Nachrichten, angehängte Dateien und für deinen Auftrag abgerufene Unterrichtsinhalte verarbeiten.')}</p>}
      {!fixture && canConnect && <button className="settings-option lesson-chat-provider-action" type="button"
        disabled={blocked} onClick={() => void change('connect')}>
        {chat.connected ? t('ChatGPT trennen') : t('Mit ChatGPT anmelden')}
      </button>}
      {personal && <button className="settings-option lesson-chat-provider-action" type="button"
        disabled={blocked || !phase} onClick={() => void change(chat.enabled ? 'disable' : 'enable')}>
        {chat.enabled ? t('Vorschau ausschalten') : t('Vorschau einschalten')}
      </button>}
      {error && <p role="alert">{t(error)}</p>}
    </div>
  </div>;
}

export function LessonChatLabSettings() {
  const chat = useLessonChat('');
  return <main className="lesson-chat-lab-settings">
    <h1>{t('Einstellungen')}</h1>
    <LessonChatSettings chat={chat} initialOpen/>
  </main>;
}
