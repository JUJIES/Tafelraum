import {useChatTransfer, AttachmentPlacement} from './chat-material-transfer';
import {useEffect, useRef, useState} from 'react';
import {ChatDictation} from './ChatDictation';
import {useChatInput} from './useChatInput';
import {ArrowUp, ChevronDown, Paperclip, Square} from 'lucide-react';
import {t} from './i18n';
import {chatAction, type ActiveChatTurn, type ChatExchange, type ChatSteeringEntry, type LessonChat} from './lesson-chat-client';

export function ChatSteeringHistory({entries = [], attachments = [], uploads, complete}: {
  entries?: ChatSteeringEntry[]; attachments?: string[]; uploads?: ChatExchange['uploads']; complete: boolean;
}) {
  const transfer = useChatTransfer();
  const uploadAt = (index: number) => {
    const item = uploads?.find(upload => upload.index === index);
    return item && (item.status === 'ready' || item.status === 'confirmed') ? transfer({...item, title: attachments[index]}) : undefined;
  };
  const accepted = entries.filter(entry => entry.status === 'accepted');
  const fold = complete || accepted.length > 1 || attachments.length > 0
    || accepted.some(entry => entry.text.length > 80 || entry.text.includes('\n'));
  const visible = fold ? entries.filter(entry => entry.status !== 'accepted') : entries;
  const count = fold ? accepted.length : 0;
  return <>
    {!!(attachments.length || count) && <details className="lesson-chat-steering-history">
      <summary {...(attachments.length === 1 ? uploadAt(0)?.props : undefined)}>
        {!!attachments.length && <span><Paperclip size={13} aria-hidden="true"/>{attachments.length} {t(attachments.length === 1 ? 'Anhang' : 'Anhänge')}</span>}
        {!!count && <span>{count} {t(count === 1 ? 'Ergänzung' : 'Ergänzungen')}</span>}
        <ChevronDown size={14} aria-hidden="true"/>
      </summary>
      {!!attachments.length && <ul aria-label={t('Anhänge')}>
        {attachments.map((name, i) => {
          const drag = uploadAt(i);
          return <li key={i} {...drag?.props}><Paperclip size={12} aria-hidden="true"/> <bdi>{name}</bdi>
            {drag && <AttachmentPlacement offer={drag.offer} name={name}/>}
          </li>;
        })}
      </ul>}
      {!!count && <ul aria-label={t('Hinweise zum Auftrag')}>
        {accepted.map(entry => <li key={entry.id} dir="auto">{entry.text}</li>)}
      </ul>}
    </details>}
    {(!complete || !!visible.length) && <div aria-live="polite" aria-relevant="additions text">
      {!!visible.length && <ul className="chat-live-notes" aria-label={t('Hinweise zum Auftrag')}>
        {visible.map(entry => <li key={entry.id} dir="auto">{entry.text}
          {entry.status !== 'accepted' && <small>{t(entry.status === 'uncertain'
            ? 'Eingang des Hinweises unklar' : 'Hinweis wird gesendet …')}</small>}
        </li>)}
      </ul>}
    </div>}
  </>;
}

export const stoppingTask = 'Auftrag wird abgebrochen …';

type Hint = {turnId: string; conversationId: string; text: string; id?: string; error?: string};

export function ChatSteering({chat, active, stopping, rights, onStop, onReuse, fontSize}: {
  fontSize?: number; chat: LessonChat; active?: ActiveChatTurn; stopping: boolean; rights: React.ReactNode;
  onStop(turn: ActiveChatTurn): void; onReuse?(text: string): void;
}) {
  const [hint, setHint] = useState<Hint>();
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const {connectionId, running, conversation} = chat;
  const runningId = running?.id;
  const currentHint = hint && hint.conversationId === conversation?.id && (!runningId || runningId === hint.turnId) ? hint : undefined;
  const steering = active?.id === currentHint?.turnId ? active?.steering
    : chat.messages.find(message => message.turnId === currentHint?.turnId)?.steering;
  const accepted = Boolean(currentHint?.id && steering?.some(entry => entry.id === currentHint.id && entry.status === 'accepted'));
  useEffect(() => {
    if (hint && (accepted || (runningId && runningId !== hint.turnId))) {
      setHint(previous => previous === hint ? undefined : previous);
    }
  }, [accepted, hint, runningId]);

  const text = currentHint && !accepted ? currentHint.text : '';
  const error = currentHint?.error;
  const input = useChatInput(text, !!active && !!(active.steerable || text), fontSize);
  const canSend = Boolean(active?.steerable && !stopping && chat.connected && connectionId && text.trim() && !sending);

  async function send() {
    if (!active || !connectionId || !canSend || inFlight.current) return;
    const {id: turnId, conversationId} = active;
    if (!chat.isCurrent(conversationId, connectionId)) return;
    const clientMessageId = currentHint?.id ?? crypto.randomUUID();
    inFlight.current = true;
    setHint({turnId, conversationId, id: clientMessageId, text});
    setSending(true);
    try {
      const {ok} = await chatAction<{ok: true}>('steer', {conversationId, turnId, clientMessageId, text: text.trim()}, connectionId);
      if (!ok) throw Error('Der Eingang des Hinweises konnte nicht bestätigt werden.');
      setHint(previous => previous?.id === clientMessageId ? undefined : previous);
    } catch (reason) {
      setHint(previous => previous?.id === clientMessageId ? {...previous, error: (reason as Error).message} : previous);
    } finally {
      inFlight.current = false;
      setSending(false);
      chat.refresh();
    }
  }

  if (conversation?.status !== 'active' || (!active && !text)) return null;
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
      readOnly={!active.steerable || stopping || sending} aria-label={t('Hinweis an den laufenden Auftrag')}
      placeholder={t('Hinweis an den laufenden Auftrag …')} onChange={event => {
        setHint({turnId: active.id, conversationId: active.conversationId, text: event.target.value});
      }} onKeyDown={event => {
        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        if (canSend) event.currentTarget.form?.requestSubmit();
      }}/>}
    {error && <p className="lesson-chat-error" role="alert">{t(error)}</p>}
    <div className="lesson-chat-actions">
      {rights}
      <div className="chat-composer-end">
        {active.steerable && <ChatDictation input={input} disabled={stopping || sending}/>}
        <button className="action-button icon-only lesson-chat-stop" type="button" aria-disabled={stopping || undefined}
          aria-label={t('Auftrag abbrechen')} title={t('Auftrag abbrechen')}
          onClick={() => { if (!stopping) onStop(active); }}><Square size={17} fill="currentColor"/></button>
        {(active.steerable || text) && <button className="action-button icon-only lesson-chat-send" type="submit" disabled={!canSend}
          aria-label={t('Hinweis senden')} title={t('Hinweis senden')}><ArrowUp size={16}/></button>}
      </div>
    </div>
    {stopping && <p className="lesson-chat-status lesson-chat-stopping" role="status">{t(stoppingTask)}</p>}
  </form>;
}
