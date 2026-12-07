import {useState} from 'react';
import {ChevronDown, Bot} from 'lucide-react';
import {chatAction, lessonChatMode, lessonChatSettingsReturn, useLessonChat, type LessonChat} from './lesson-chat-client';
import {t} from './i18n';
import {openExternalWebUrl} from './canvas/external-link';

export function LessonChatSettings({chat, initialOpen = lessonChatSettingsReturn}: {chat: LessonChat; initialOpen?: boolean}) {
  const [open, setOpen] = useState(initialOpen);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  if (!lessonChatMode) return null;
  const phase = chat.status?.phase;
  async function connect() {
    setWorking(true);
    setError('');
    try {
      if (chat.connected) await chatAction('logout');
      else {
        const {authorizationUrl} = await chatAction<{authorizationUrl: string}>('login');
        if ('__TAURI_INTERNALS__' in window) await openExternalWebUrl(authorizationUrl);
        else location.assign(authorizationUrl);
        return;
      }
    } catch (reason) { setError((reason as Error).message); }
    finally { setWorking(false); chat.refresh(); }
  }
  return <div className="lesson-chat-settings">
    <button className="settings-option" type="button" aria-expanded={open} aria-controls="lesson-chat-providers" onClick={() => setOpen(!open)}>
      <span>{t('Mit KI verbinden')}</span><ChevronDown size={20} aria-hidden="true"/>
    </button>
    {open && <div id="lesson-chat-providers" className="lesson-chat-provider">
      <div><Bot size={19} aria-hidden="true"/> <strong>{lessonChatMode === 'fixture' ? t('Testmodell') : 'ChatGPT'}</strong></div>
      <p role="status">{lessonChatMode === 'fixture' ? t('Mit synthetischem Archiv verbunden') : chat.connected
        ? t('Verbunden · {0}', chat.status?.model ?? 'ChatGPT') : t(chat.status?.detail || (phase === 'verifying'
          ? 'ChatGPT-Plan wird geprüft …' : phase === 'authorizing' ? 'Warte auf Zustimmung …' : 'Synthetische Inhalte werden über deinen ChatGPT-Plan verarbeitet.'))}</p>
      {lessonChatMode === 'chatgpt' && <button className="action-button" type="button"
        disabled={working || chat.busy || phase === 'verifying' || phase === 'disconnecting'} onClick={() => void connect()}>
        {chat.connected ? t('ChatGPT trennen') : t('Mit ChatGPT anmelden')}
      </button>}
      {error && <p role="alert">{t(error)}</p>}
    </div>}
  </div>;
}

export function LessonChatLabSettings() {
  const chat = useLessonChat('');
  return <main className="lesson-chat-lab-settings">
    <h1>{t('Einstellungen')}</h1>
    <LessonChatSettings chat={chat} initialOpen/>
  </main>;
}
