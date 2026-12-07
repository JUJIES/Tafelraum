import {useLayoutEffect, useRef, useState, type FormEvent, type PointerEvent} from 'react';
import {ArrowUp, FileText, FolderOpen, Plus, Square, X} from 'lucide-react';
import {t} from './i18n';
import {chatAction, previewFile, type ChatDraft, type DraftFile, type ActiveChatTurn, type ChatExchange, type ChatReference, type ChatRequest, type ContextFile, type LessonChat, type PreviewFile} from './lesson-chat-client';
import {chatMarkdown} from './lesson-chat-markdown';
import './lesson-chat.css';

const fileTypes = '.txt,.md,.csv,.tsv,.json,.html,.css,.pdf,.png,.jpeg,.jpg,.webp';
export const lessonChatWidth = {min: 280, max: 520, default: 364};

function ChatReply({exchange, onOpen, recall}: {
  exchange: ChatExchange; onOpen(ref: ChatReference): void; recall?: {checked: boolean; disabled: boolean; toggle(): void};
}) {
  return <li className="lesson-chat-exchange">
    <div className="lesson-chat-question">
      {exchange.question}
      {!!exchange.attachments?.length && <small>{exchange.attachments.join(' · ')}</small>}
    </div>
    {!!exchange.progress?.length && <details className="lesson-chat-details">
      <summary>{t('Arbeitsfortschritt')}</summary>
      <ul>{exchange.progress.map((text, index) => <li key={index}>{text}</li>)}</ul>
    </details>}
    {exchange.answer && <div className="lesson-chat-answer" dangerouslySetInnerHTML={{__html: chatMarkdown(exchange.answer)}}/>}
    {(exchange.interrupted || exchange.status === 'interrupted') && <p className="lesson-chat-status">{t('Auftrag abgebrochen.')}</p>}
    {!!exchange.effects?.length && <ul className="lesson-chat-effects" aria-label={t('Teilergebnisse')}>
      {exchange.effects.map(effect => <li key={effect.id}>
        {effect.status === 'confirmed' && effect.lessonId && effect.path
          ? <button className="action-button" type="button" onClick={() => onOpen({
            kind: 'material', lessonId: effect.lessonId!, path: effect.path!, title: effect.title ?? effect.path!,
          })}>{t('Gespeichert: {0}', effect.title ?? effect.path)}</button>
          : <span>{t(effect.status === 'confirmed' ? 'Gespeichert: {0}'
              : effect.status === 'uncertain' ? 'Ausgang unklar: {0}' : 'In Arbeit: {0}',
            effect.title ?? effect.path ?? t('Archivaktion'))}</span>}
      </li>)}
    </ul>}
    {recall && <label className="lesson-chat-recall">
      <input type="checkbox" checked={recall.checked} disabled={recall.disabled} onChange={recall.toggle}/>
      {exchange.turnId ? t('Für die nächste Nachricht mitgeben')
        : t('Diesen alten Beitrag an das aktuell verbundene ChatGPT-Konto senden. Früherer Empfänger und Herkunft von Zitaten sind unbekannt.')}
    </label>}
    {!!exchange.references?.length && <ul className="lesson-chat-references">
      {exchange.references.map(reference => <li key={JSON.stringify(reference)}>
        <button type="button" className="action-button" onClick={() => onOpen(reference)}>
          {reference.kind === 'lesson' ? <FolderOpen size={18} aria-hidden="true"/> : <FileText size={18} aria-hidden="true"/>}
          {reference.title}
        </button>
      </li>)}
    </ul>}
    {!!exchange.sources?.length && <details className="lesson-chat-details">
      <summary>{t('Quellen anzeigen')}</summary>
      <ul>{exchange.sources.map(source => <li key={source.lessonId + '/' + source.path}>
        <button type="button" className="action-button" onClick={() => onOpen(source.path
          ? {kind: 'material', lessonId: source.lessonId, title: source.title, path: source.path}
          : {kind: 'lesson', lessonId: source.lessonId, title: source.lesson})}>{source.title} · {source.lesson}</button>
      </li>)}</ul>
    </details>}
  </li>;
}

function TurnQuestion({request, onAnswer}: {request: ChatRequest; onAnswer(value: object | boolean): Promise<void>}) {
  const [submitted, setSubmitted] = useState(false);
  async function answer(value: object | boolean) {
    setSubmitted(true);
    try { await onAnswer(value); }
    catch { setSubmitted(false); }
  }
  if (request.kind === 'approval') return <fieldset className="lesson-chat-request" disabled={submitted}>
    <legend>{request.text}</legend>
    <button className="action-button" type="button" onClick={() => void answer(false)}>{t('Ablehnen')}</button>
    <button className="action-button" type="button" onClick={() => void answer(true)}>{t('Zustimmen')}</button>
  </fieldset>;
  return <form className="lesson-chat-request" onSubmit={event => {
    event.preventDefault();
    void answer(Object.fromEntries(new FormData(event.currentTarget)));
  }}>
    <fieldset disabled={submitted}>
      {request.questions.map((question, index) => <label key={question.id}>
        {question.question}
        {question.options?.length && !question.isOther ? <select name={question.id} required defaultValue="">
          <option value="" disabled>{t('Antwort wählen')}</option>
          {question.options.map(option => <option key={option.label} value={option.label}>{option.label} · {option.description}</option>)}
        </select> : <>
          <input name={question.id} required maxLength={2000} list={'lesson-chat-question-' + index}/>
          <datalist id={'lesson-chat-question-' + index}>
            {question.options?.map(option => <option key={option.label} value={option.label}>{option.description}</option>)}
          </datalist>
        </>}
      </label>)}
      <button type="submit" className="action-button">{t('Antwort senden')}</button>
    </fieldset>
  </form>;
}

function FilePreview({file}: {file: DraftFile}) {
  const extension = file.name.split('.').at(-1)?.toLowerCase();
  const imageTypes: Record<string, string> = {png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp'};
  const imageType = extension && imageTypes[extension];
  if (imageType) {
    return <img src={`data:${imageType};base64,${file.data}`} alt={file.name}/>;
  }
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    return <a className="action-button" download={file.name} href={`data:application/pdf;base64,${file.data}`}>{t('PDF herunterladen')}</a>;
  }
  const bytes = Uint8Array.from(atob(file.data.slice(0, 8000)), character => character.charCodeAt(0));
  return <pre>{new TextDecoder().decode(bytes)}{file.data.length > 8000 && '…'}</pre>;
}

function ResizeChat({width, onResize}: {width: number; onResize(value: number): void}) {
  const start = useRef<{x: number; width: number} | null>(null);
  const resize = (event: PointerEvent<HTMLDivElement>) => {
    if (start.current) onResize(start.current.width + start.current.x - event.clientX);
  };
  return <div className="lesson-chat-resize" role="separator" tabIndex={0} aria-orientation="vertical"
    aria-controls="lesson-chat-panel" aria-label={t('Chatbreite ändern')}
    aria-valuemin={lessonChatWidth.min} aria-valuemax={lessonChatWidth.max} aria-valuenow={width}
    onPointerDown={event => {
      if (event.button !== 0) return;
      start.current = {x: event.clientX, width: event.currentTarget.parentElement?.offsetWidth ?? width};
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={resize}
    onLostPointerCapture={() => { start.current = null; }}
    onKeyDown={event => {
      const next = {ArrowLeft: width + 24, ArrowRight: width - 24, Home: lessonChatWidth.min, End: lessonChatWidth.max}[event.key];
      if (next === undefined) return;
      event.preventDefault();
      onResize(next);
    }}/>;
}

export function LessonChatPanel({chat, lessonId, lessonName, open, width, onResize, onOpenChange, onSettings, onFollow}: {
  chat: LessonChat; lessonId?: string; lessonName(id: string): string | undefined; open: boolean; width: number;
  onOpenChange(open: boolean): void; onSettings(): void; onResize(value: number): void; onFollow(reference: ChatReference): Promise<void>;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{conversationId: string; lessonId?: string; file: DraftFile}>();
  const [rename, setRename] = useState<{id: string; revision: number; title: string}>();
  const [reading, setReading] = useState<string>();
  const readingRef = useRef<string>(undefined);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const stuckToEnd = useRef(true);
  const {conversation, draft, activeTurn: active} = chat;
  const conversationId = conversation?.id;
  const errorKey = conversationId ?? '';
  const draftReady = conversation?.status === 'active' && chat.pending !== conversationId && !chat.changing;
  const editing = draftReady && !draft.clientTurnId;
  const contextBound = draft.saved.length > 0 || draft.keep;
  const recallSize = chat.recall.reduce((length, index) => {
    const exchange = chat.messages[index];
    return length + (exchange ? exchange.question.length + exchange.answer.length : 0);
  }, 0);
  const canSend = draftReady && chat.connected && !chat.busy && !chat.pending && !chat.draftError
    && reading !== conversationId && !!draft.text.trim() && recallSize <= 16000
    && (!contextBound || (!!lessonId && draft.contextLessonId === lessonId));
  const request = active?.pending;
  const saved = chat.context;
  const canManage = Boolean(!draft.clientTurnId && conversation && !chat.changing && chat.running?.conversationId !== conversationId && chat.pending !== conversationId
    && reading !== conversationId && !chat.draftError);
  const edit = (patch: Partial<ChatDraft>) => {
    if (conversationId) chat.editDraft(conversationId, () => patch);
  };

  useLayoutEffect(() => {
    setPreview(undefined);
  }, [conversationId, chat.connectionId]);
  useLayoutEffect(() => { stuckToEnd.current = true; }, [conversationId, open]);
  useLayoutEffect(() => {
    if (open && stuckToEnd.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [open, chat.messages, active?.answer, request]);

  function clearError() { setErrors(current => ({...current, [errorKey]: ''})); }
  function fail(reason: unknown) { setErrors(current => ({...current, [errorKey]: (reason as Error).message})); }
  async function addFiles(files: FileList | File[]) {
    if (!editing || !conversationId || readingRef.current) return;
    clearError();
    const selected = [...files];
    readingRef.current = conversationId;
    setReading(conversationId);
    try {
      if (selected.length + draft.attachments.length + draft.saved.length > 4) throw Error(t('Wähle bis zu vier Kontextdateien pro Nachricht.'));
      if (selected.some(file => !file.size || file.size > 3 * 1024 * 1024)) throw Error(t('Anhänge dürfen jeweils höchstens 3 MB groß sein.'));
      const attachments = await Promise.all(selected.map(previewFile));
      chat.editDraft(conversationId, latest => {
        if (latest.attachments.length + latest.saved.length + attachments.length > 4) throw Error(t('Wähle bis zu vier Kontextdateien pro Nachricht.'));
        const combined = [...latest.attachments, ...attachments];
        if (combined.reduce((size, file) => size + atob(file.data).length, 0) > 8 * 1024 * 1024) {
          throw Error(t('Wähle insgesamt höchstens 8 MB an Anhängen.'));
        }
        return {attachments: combined};
      });
    } catch (reason) { fail(reason); }
    finally { readingRef.current = undefined; setReading(undefined); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSend || readingRef.current === conversationId) return;
    clearError();
    setPreview(undefined);
    stuckToEnd.current = true;
    try { await chat.send(); }
    catch (reason) { fail(reason); }
  }

  async function action(name: string, value: object) {
    clearError();
    try { await chatAction(name, value, chat.connectionId); chat.refresh(); }
    catch (reason) { fail(reason); throw reason; }
  }

  async function openReference(reference: ChatReference) {
    clearError();
    try {
      const current = await chatAction<ChatReference>('reference', reference, chat.connectionId);
      if (chat.isCurrent(conversationId, chat.connectionId)) await onFollow(current);
    }
    catch (reason) { fail(reason); }
  }

  async function viewContext(id: string, sourceLesson?: string) {
    if (!conversationId || !sourceLesson) return;
    clearError();
    try {
      const file = await chatAction<PreviewFile>('context-read', {lessonId: sourceLesson, id}, chat.connectionId);
      if (chat.isCurrent(conversationId, chat.connectionId, sourceLesson)) setPreview({conversationId, lessonId: sourceLesson, file});
    }
    catch (reason) { fail(reason); }
  }

  function attachSaved(file: ContextFile) {
    if (draft.attachments.length + draft.saved.length >= 4) return fail(Error(t('Wähle bis zu vier Kontextdateien pro Nachricht.')));
    edit({saved: [...draft.saved, file.id], contextLessonId: lessonId});
  }

  function detachSaved(id: string, sourceLesson = draft.contextLessonId) {
    if (!conversationId) return;
    chat.editDraft(conversationId, latest => {
      if (latest.contextLessonId !== sourceLesson || !latest.saved.includes(id)) return {};
      const next = latest.saved.filter(item => item !== id);
      return {saved: next, contextLessonId: next.length || latest.keep ? latest.contextLessonId : undefined};
    });
  }

  function stop(turn: ActiveChatTurn) {
    void action('interrupt', {conversationId: turn.conversationId, turnId: turn.id}).catch(() => undefined);
  }

  function change(change: Parameters<LessonChat['changeConversation']>[0]) {
    clearError();
    void chat.changeConversation(change).catch(fail);
  }

  function manage(op: 'archive' | 'restore' | 'trash' | 'purge') {
    if (!conversation) return;
    const confirmed = op === 'purge' && window.confirm(t('„{0}“ endgültig löschen?', conversation.title));
    if (op === 'purge' && !confirmed) return;
    change({op, conversationId: conversation.id, revision: conversation.revision, confirmed});
  }

  return <aside className="lesson-chat-panel" aria-label={t('Unterrichtsassistent')} data-open={open}
    data-dragging={dragging || undefined} onDragOver={event => {
      if (open && editing && event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(true); }
    }} onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
    }} onDrop={event => {
      if (!open || !editing || !event.dataTransfer.files.length) return;
      event.preventDefault();
      setDragging(false);
      void addFiles(event.dataTransfer.files);
    }} onKeyDown={event => {
      if (open && event.key === 'Escape' && !event.defaultPrevented) {
        event.stopPropagation();
        onOpenChange(false);
        toggle.current?.focus();
      }
    }}>
    {open && <ResizeChat width={width} onResize={onResize}/>}
    <button className="lesson-chat-edge" ref={toggle} type="button"
      aria-label={t(open ? 'Assistent einklappen' : 'Assistent öffnen')}
      title={t(open ? 'Assistent einklappen' : 'Assistent öffnen')}
      aria-expanded={open} aria-controls="lesson-chat-panel" onClick={() => onOpenChange(!open)}>
      <span>{t('Unterrichtsassistent')}</span>
      {chat.running && <small role="status">{t(request || chat.running.pendingRequestId || chat.running.pendingApprovalId ? 'Antwort nötig' : 'Auftrag läuft …')}</small>}
      {open && <small className="lesson-chat-collapse" aria-hidden="true">{t('Einklappen')}</small>}
    </button>
    <div id="lesson-chat-panel" className="lesson-chat-content" hidden={!open}>
      <div className="lesson-chat-switch">
        <select aria-label={t('Gespräch wählen')} value={conversationId ?? ''} disabled={chat.changing || !chat.conversations.length}
          onChange={event => change({op: 'select', conversationId: event.target.value})}>
          {!conversationId && <option value="" disabled>{t('Gespräch wählen')}</option>}
          {(['active', 'archived', 'trash'] as const).map((status, index) => {
            const group = chat.conversations.filter(item => item.status === status);
            return group.length > 0 && <optgroup key={status} label={t(['Aktive Gespräche', 'Archivierte Gespräche', 'Papierkorb'][index])}>
              {group.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
            </optgroup>;
          })}
        </select>
        <button type="button" className="action-button icon-only" aria-label={t('Neues Gespräch')} title={t('Neues Gespräch')}
          disabled={chat.changing || !chat.status || chat.status.phase === 'unavailable'} onClick={() => change({op: 'create'})}>
          <Plus size={22} aria-hidden="true"/>
        </button>
      </div>
      {chat.skippedLegacy > 0 && <p className="lesson-chat-error" role="status">
        {t('Übersprungene alte Gespräche: {0}', chat.skippedLegacy)}
      </p>}
      {conversation && <details className="lesson-chat-context">
        <summary>{t('Gespräch verwalten')}</summary>
        <div className="lesson-chat-management">
          {conversation.status !== 'trash' && <button className="action-button" type="button" disabled={!canManage}
            onClick={() => setRename({id: conversation.id, revision: conversation.revision, title: conversation.title})}>{t('Umbenennen')}</button>}
          {conversation.status === 'active'
            ? <button className="action-button" type="button" disabled={!canManage} onClick={() => manage('archive')}>{t('Archivieren')}</button>
            : <button className="action-button" type="button" disabled={!canManage} onClick={() => manage('restore')}>{t('Wiederherstellen')}</button>}
          {conversation.status === 'trash'
            ? <button className="action-button" type="button" disabled={!canManage} onClick={() => manage('purge')}>{t('Endgültig löschen')}</button>
            : <button className="action-button" type="button" disabled={!canManage} onClick={() => manage('trash')}>{t('In den Papierkorb')}</button>}
        </div>
        {rename?.id === conversation.id && <form className="lesson-chat-rename" onSubmit={event => {
          event.preventDefault();
          clearError();
          void chat.changeConversation({op: 'rename', conversationId: conversation.id, revision: rename.revision, title: rename.title.trim()})
            .then(() => setRename(undefined), fail);
        }}>
          <input aria-label={t('Gesprächstitel')} value={rename.title} required
            onChange={event => setRename({...rename, title: event.target.value})}/>
          <button type="submit" className="action-button" disabled={!canManage || !rename.title.trim()}>{t('Speichern')}</button>
        </form>}
      </details>}
      {!chat.connected && <div className="lesson-chat-connection">
        <p>{t(chat.status?.phase === 'unavailable' ? 'Der Assistent ist gerade nicht erreichbar.' : 'Verbinde ChatGPT, um Nachrichten zu senden.')}</p>
        <button type="button" className="action-button" onClick={onSettings}>{t('Zu den KI-Einstellungen')}</button>
      </div>}
      <div className="lesson-chat-conversation">
        <div className="lesson-chat-scroll" ref={scroll} onScroll={event => {
          const node = event.currentTarget;
          stuckToEnd.current = node.scrollHeight - node.clientHeight - node.scrollTop < 36;
        }}>
          <ol className="lesson-chat-messages" role="log" aria-live="off" aria-label={t('Gespräch')}>
            {chat.messages.map((exchange, index) => <ChatReply key={exchange.turnId ?? index}
              exchange={exchange.turnId === active?.id && active ? {...exchange, answer: active.answer} : exchange}
              onOpen={reference => void openReference(reference)}
              recall={editing && chat.connected && exchange.question && exchange.answer && !exchange.interrupted
                && (!exchange.status || exchange.status === 'completed') ? {
                  checked: chat.recall.includes(index), disabled: !chat.recall.includes(index) &&
                    (chat.recall.length >= 4 || recallSize + exchange.question.length + exchange.answer.length > 16000),
                  toggle: () => chat.toggleRecall(index),
                } : undefined}/>)}
            {active && !chat.messages.some(message => message.turnId === active.id) &&
              <ChatReply exchange={{question: active.question, answer: active.answer, attachments: active.attachments}} onOpen={reference => void openReference(reference)}/>}
          </ol>
          {request && active && <TurnQuestion key={active.id + request.id} request={request}
            onAnswer={value => action('answer', {conversationId: active.conversationId, turnId: active.id, requestId: request.id, value})}/>}
          {active && <p className="lesson-chat-status" role="status">{t(active.progress)}</p>}
        </div>
        {chat.running && chat.running.conversationId !== conversationId && <div className="lesson-chat-other-turn">
          <button className="action-button" type="button" disabled={chat.changing} onClick={() => {
            if (chat.running) change({op: 'select', conversationId: chat.running.conversationId});
          }}>{t('Zum laufenden Auftrag')}</button>
        </div>}
        {!!saved.length && lessonId && <details className="lesson-chat-context">
          <summary>{t('Gespeicherte Kontextdateien')} ({saved.length})</summary>
          <ul>{saved.map(file => <li key={file.id}>
            <button className="action-button" type="button" onClick={() => void viewContext(file.id, lessonId)}>{file.name}</button>
            <button className="action-button icon-only" type="button" disabled={!editing || draft.saved.includes(file.id) || (contextBound && draft.contextLessonId !== lessonId)}
              aria-label={t('{0} anhängen', file.name)} title={t('{0} anhängen', file.name)} onClick={() => attachSaved(file)}><Plus size={18}/></button>
            <button className="action-button icon-only" type="button" aria-label={t('{0} aus dem Stundenkontext entfernen', file.name)}
              title={t('Aus dem Stundenkontext entfernen')} onClick={() => {
                if (!window.confirm(t('„{0}“ aus dem Stundenkontext entfernen?', file.name)
                  + (chat.busy ? '\n' + t('Der laufende Auftrag kann dadurch abgebrochen werden.') : ''))) return;
                void action('context-remove', {lessonId, id: file.id}).then(() => {
                  detachSaved(file.id, lessonId);
                  if (chat.isCurrent(conversationId, chat.connectionId, lessonId)) setPreview(undefined);
                }).catch(() => undefined);
              }}><X size={18}/></button>
          </li>)}</ul>
        </details>}
        {preview && preview.conversationId === conversationId && (preview.lessonId === undefined || preview.lessonId === lessonId) && <div className="lesson-chat-preview">
          <div><strong>{preview.file.name}</strong><button className="action-button icon-only" type="button" aria-label={t('Dateivorschau schließen')}
            onClick={() => setPreview(undefined)}><X size={18}/></button></div>
          <FilePreview file={preview.file}/>
        </div>}
        {errors[errorKey] && <p className="lesson-chat-error" role="alert">{t(errors[errorKey])}</p>}
        {conversation?.status === 'active' && <form className="lesson-chat-composer" onSubmit={submit}>
          {draft.clientTurnId && draftReady && <button type="button" className="action-button" disabled={chat.busy}
            onClick={() => {
              clearError();
              void chat.resetSend().catch(fail);
            }}>{t('Sendeversuch zurücksetzen')}</button>}
          {chat.savingDraft && <span className="lesson-chat-status" role="status">{t('Entwurf wird gespeichert …')}</span>}
          {chat.draftError && <div className="lesson-chat-error" role="alert">
            <p>{t('Entwurf konnte nicht gespeichert werden.')}</p>
            <button type="button" className="action-button" onClick={() => void chat.retryDraft(conversation.id).catch(fail)}>
              {t('Entwurf erneut speichern')}
            </button>
          </div>}
          {contextBound && draft.contextLessonId && <p className="lesson-chat-status">
            {lessonName(draft.contextLessonId) ?? t('Gebundener Stundenkontext')}
            {draft.contextLessonId !== lessonId && <><br/>{t('Öffne diese Stunde oder entferne ihren Kontext aus dem Entwurf.')}</>}
          </p>}
          {!!(draft.attachments.length + draft.saved.length) && <ul aria-label={t('Anhänge')} className="lesson-chat-attachments">
            {draft.attachments.map((file, index) => <li key={index}>
              <button type="button" className="action-button" onClick={() => conversationId && setPreview({conversationId, file})}>{file.name}</button>
              <button type="button" className="action-button icon-only" disabled={!editing} aria-label={t('Anhang {0} entfernen', file.name)}
                onClick={() => { const attachments = draft.attachments.filter((_, n) => n !== index);
                  edit({attachments, keep: attachments.length > 0 && draft.keep, contextLessonId: attachments.length || draft.saved.length ? draft.contextLessonId : undefined}); setPreview(undefined); }}><X size={16}/></button>
            </li>)}
            {draft.saved.map(id => {
              const name = (lessonId === draft.contextLessonId ? saved.find(file => file.id === id)?.name : undefined) ?? t('Gespeicherte Kontextdatei');
              return <li key={id}>
                <button type="button" className="action-button" disabled={!chat.connected || lessonId !== draft.contextLessonId}
                  onClick={() => void viewContext(id, draft.contextLessonId)}>{name}</button>
                <button type="button" className="action-button icon-only" disabled={!editing} aria-label={t('Anhang {0} entfernen', name)}
                  onClick={() => { detachSaved(id); setPreview(undefined); }}><X size={16}/></button>
              </li>;
            })}
          </ul>}
          <textarea rows={2} maxLength={2000} value={draft.text} readOnly={!editing}
            aria-label={t('Nachricht')} placeholder={t('Nachricht …')} onChange={event => edit({text: event.target.value})}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (canSend) event.currentTarget.form?.requestSubmit();
            }}/>
          <div className="lesson-chat-actions">
            <input ref={fileInput} type="file" accept={fileTypes} multiple hidden onChange={event => {
              if (event.currentTarget.files) void addFiles(event.currentTarget.files);
              event.currentTarget.value = '';
            }}/>
            <button className="action-button icon-only" type="button" title={t('Kontextdatei anhängen')} aria-label={t('Kontextdatei anhängen')}
              disabled={!editing} onClick={() => fileInput.current?.click()}><Plus size={22} aria-hidden="true"/></button>
            {!!draft.attachments.length && (lessonId || draft.keep) && <label>
              <input type="checkbox" disabled={!editing || (!draft.keep && (!lessonId || (contextBound && draft.contextLessonId !== lessonId)))}
                checked={draft.keep} onChange={event => edit({keep: event.target.checked,
                  contextLessonId: draft.saved.length ? draft.contextLessonId : event.target.checked ? lessonId : undefined})}/>
              {t('Zur Stunde speichern')}
            </label>}
            {active ? <button className="action-button icon-only lesson-chat-send" type="button" title={t('Auftrag abbrechen')}
              aria-label={t('Auftrag abbrechen')} onClick={() => stop(active)}><Square size={17} fill="currentColor"/></button>
              : <button className="action-button icon-only lesson-chat-send" type="submit" disabled={!canSend} aria-label={t('Senden')}
                title={t('Senden')}><ArrowUp size={21}/></button>}
          </div>
        </form>}
      </div>
    </div>
  </aside>;
}
