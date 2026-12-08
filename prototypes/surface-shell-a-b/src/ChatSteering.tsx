import {useEffect, useRef, useState} from 'react';
import {ChatDictation} from './ChatDictation';
import {useChatInput} from './useChatInput';
import {ArrowUp, Square} from 'lucide-react';
import {t} from './i18n';
import {chatAction, type ActiveChatTurn, type ChatSteeringEntry, type LessonChat} from './lesson-chat-client';

export function ChatSteeringHistory({entries}: {entries?: ChatSteeringEntry[]}) {
  if (!entries?.length) return null;
  return <ul className="lesson-chat-steering-history" aria-label={t('Hinweise zum Auftrag')}>
    {entries.map(entry => <li key={entry.id}>
      <small>{t(entry.status === 'accepted' ? 'Hinweis angekommen'
        : entry.status === 'uncertain' ? 'Eingang des Hinweises unklar' : 'Hinweis wird gesendet …')}</small>
      <div dir="auto">{entry.text}</div>
    </li>)}
  </ul>;
}

type Hint = {turnId: string; text: string; id?: string};

export function ChatSteering({chat, active, rights, onStop, onReuse}: {
  chat: LessonChat; active?: ActiveChatTurn; rights: React.ReactNode; onStop(turn: ActiveChatTurn): void; onReuse?(text: string): void;
}) {
  const [hint, setHint] = useState<Hint>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const {connectionId} = chat;
  const steering = active?.id === hint?.turnId ? active?.steering
    : chat.messages.find(message => message.turnId === hint?.turnId)?.steering;
  const accepted = Boolean(hint?.id && steering?.some(entry => entry.id === hint.id && entry.status === 'accepted'));
  useEffect(() => {
    if (!accepted) return;
    setHint(undefined);
    setError('');
  }, [accepted]);

  const text = hint && !accepted && (!active || active.id === hint.turnId) ? hint.text : '';
  const input = useChatInput(text, !!active && !!(active.steerable || text));
  const canSend = Boolean(active?.steerable && chat.connected && connectionId && text.trim() && !sending);

  async function send() {
    if (!active || !connectionId || !canSend || inFlight.current) return;
    const {id: turnId, conversationId} = active;
    if (!chat.isCurrent(conversationId, connectionId)) return;
    const clientMessageId = hint?.id ?? crypto.randomUUID();
    inFlight.current = true;
    setHint({turnId, id: clientMessageId, text});
    setSending(true);
    setError('');
    try {
      const {ok} = await chatAction<{ok: true}>('steer', {conversationId, turnId, clientMessageId, text: text.trim()}, connectionId);
      if (!ok) throw Error('Der Eingang des Hinweises konnte nicht bestätigt werden.');
      setHint(undefined);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      inFlight.current = false;
      setSending(false);
      chat.refresh();
    }
  }

  if (!active && !text) return null;
  if (!active) return <div className="lesson-chat-composer lesson-chat-steering-retained">
    {error && <p role="alert">{t(error)}</p>}
    <p>{t('Hinweis zum beendeten Auftrag')}</p>
    <p dir="auto">{text}</p>
    {onReuse && <button type="button" className="action-button" disabled={sending} onClick={() => {
      onReuse(text);
      setHint(undefined);
    }}>{t('Als Folgenachricht verwenden')}</button>}
    <button type="button" className="action-button" disabled={sending} onClick={() => setHint(undefined)}>{t('Hinweis verwerfen')}</button>
  </div>;

  return <form className="lesson-chat-composer" onSubmit={event => {
    event.preventDefault();
    void send();
  }}>
    {(active.steerable || text) && <textarea ref={input} rows={1} maxLength={2000} value={text}
      readOnly={!active.steerable || sending} aria-label={t('Hinweis an den laufenden Auftrag')}
      placeholder={t('Hinweis an den laufenden Auftrag …')} onChange={event => {
        setHint({turnId: active.id, text: event.target.value});
        setError('');
      }} onKeyDown={event => {
        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        if (canSend) event.currentTarget.form?.requestSubmit();
      }}/>}
    {error && <p className="lesson-chat-error" role="alert">{t(error)}</p>}
    <div className="lesson-chat-actions">
      {rights}
      <div className="chat-composer-end">
        {active.steerable && <ChatDictation input={input} disabled={sending}/>}
        <button className="action-button icon-only" type="button" aria-label={t('Auftrag abbrechen')}
          title={t('Auftrag abbrechen')} onClick={() => onStop(active)}><Square size={17} fill="currentColor"/></button>
        {(active.steerable || text) && <button className="action-button icon-only lesson-chat-send" type="submit" disabled={!canSend}
          aria-label={t('Hinweis senden')} title={t('Hinweis senden')}><ArrowUp size={16}/></button>}
      </div>
    </div>
  </form>;
}
