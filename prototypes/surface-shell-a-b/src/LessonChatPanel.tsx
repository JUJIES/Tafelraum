import {useLayoutEffect, useRef, useState, type FormEvent, type PointerEvent} from 'react';
import {ArrowUp, FileText, FolderOpen, Plus, Square, X} from 'lucide-react';
import {t} from './i18n';
import {chatAction, previewFile, type ActiveChatTurn, type ChatExchange, type ChatReference, type ChatRequest, type ContextFile, type LessonChat, type PreviewFile} from './lesson-chat-client';
import {chatMarkdown} from './lesson-chat-markdown';
import './lesson-chat.css';

const emptyDraft = {text: '', attachments: [] as PreviewFile[], saved: [] as ContextFile[], keep: false};
const fileTypes = '.txt,.md,.csv,.tsv,.json,.html,.css,.pdf,.png,.jpeg,.jpg,.webp';
export const lessonChatWidth = {min: 280, max: 520, default: 364};

function ChatReply({exchange, onOpen}: {exchange: ChatExchange; onOpen(ref: ChatReference): void}) {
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
    {exchange.interrupted && <p className="lesson-chat-status">{t('Auftrag abgebrochen.')}</p>}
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

function FilePreview({file}: {file: PreviewFile}) {
  if (['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    return <img src={`data:${file.type};base64,${file.data}`} alt={file.name}/>;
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

export function LessonChatPanel({chat, lessonId, title, open, ready, width, onResize, onOpenChange, onSettings, onFollow}: {
  chat: LessonChat; lessonId: string; title: string; open: boolean; ready: boolean; width: number;
  onOpenChange(open: boolean): void; onSettings(): void; onResize(value: number): void; onFollow(reference: ChatReference): Promise<void>;
}) {
  const [drafts, setDrafts] = useState<Record<string, typeof emptyDraft>>({});
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<{lessonId: string; message: string}>();
  const [preview, setPreview] = useState<{lessonId: string; file: PreviewFile}>();
  const [dragging, setDragging] = useState(false);
  const draft = drafts[lessonId] ?? emptyDraft;
  const update = (patch: Partial<typeof emptyDraft>) => setDrafts(current => ({...current, [lessonId]: {...(current[lessonId] ?? emptyDraft), ...patch}}));
  const fileInput = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const stuckToEnd = useRef(true);
  const mounted = useRef(false);
  const editing = pending !== lessonId;
  const canSend = chat.connected && ready && !chat.busy && !pending && !!draft.text.trim();
  const active = chat.running?.lessonId === lessonId ? chat.running : undefined;
  const request = chat.running?.pending;
  const approvalId = chat.running?.pendingApprovalId;
  const saved = chat.context;
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useLayoutEffect(() => { stuckToEnd.current = true; }, [lessonId, open]);
  useLayoutEffect(() => {
    if (open && stuckToEnd.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [open, chat.messages, active?.answer, request]);

  function fail(reason: unknown) { setError({lessonId, message: (reason as Error).message}); }
  async function addFiles(files: FileList | File[]) {
    setError(undefined);
    if (!editing) return;
    const selected = [...files];
    try {
      if (selected.length + draft.attachments.length + draft.saved.length > 4) throw Error(t('Wähle bis zu vier Kontextdateien pro Nachricht.'));
      if (selected.some(file => !file.size || file.size > 3 * 1024 * 1024)) throw Error(t('Anhänge dürfen jeweils höchstens 3 MB groß sein.'));
      update({attachments: [...draft.attachments, ...await Promise.all(selected.map(previewFile))]});
    } catch (reason) { fail(reason); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSend) return;
    setError(undefined);
    setPreview(undefined);
    setPending(lessonId);
    stuckToEnd.current = true;
    try {
      const request = chatAction('turn', {text: draft.text.trim(), lessonId, clientTurnId: crypto.randomUUID(),
        attachments: draft.attachments, saved: draft.saved.map(file => file.id), keep: draft.keep}, chat.connectionId);
      chat.refresh();
      await request;
      update(emptyDraft);
    } catch (reason) { fail(reason); }
    finally { setPending(undefined); chat.refresh(); }
  }

  async function action(name: string, value: object) {
    setError(undefined);
    try { await chatAction(name, value, chat.connectionId); chat.refresh(); }
    catch (reason) { fail(reason); throw reason; }
  }

  async function openReference(reference: ChatReference) {
    setError(undefined);
    try {
      const current = await chatAction<ChatReference>('reference', reference, chat.connectionId);
      if (mounted.current) await onFollow(current);
    }
    catch (reason) { fail(reason); }
  }

  async function viewContext(file: ContextFile) {
    setError(undefined);
    try { setPreview({lessonId, file: await chatAction<PreviewFile>('context-read', {lessonId, id: file.id}, chat.connectionId)}); }
    catch (reason) { fail(reason); }
  }

  function attachSaved(file: ContextFile) {
    if (draft.attachments.length + draft.saved.length >= 4) return fail(Error(t('Wähle bis zu vier Kontextdateien pro Nachricht.')));
    update({saved: [...draft.saved, file]});
  }

  function stop(turn: ActiveChatTurn) { void action('interrupt', {turnId: turn.id}).catch(() => undefined); }

  return <aside className="lesson-chat-panel" aria-label={t('Stundenchat')} data-open={open}
    data-dragging={dragging || undefined} onDragOver={event => {
      if (open && chat.connected && event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(true); }
    }} onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
    }} onDrop={event => {
      if (!open || !chat.connected || !event.dataTransfer.files.length) return;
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
      aria-label={t(open ? 'Stundenchat einklappen' : 'Stundenchat öffnen')}
      title={t(open ? 'Stundenchat einklappen' : 'Stundenchat öffnen')}
      aria-expanded={open} aria-controls="lesson-chat-panel" onClick={() => onOpenChange(!open)}>
      <span>{t('Stundenchat')}</span>
      {chat.running && <small role="status">{t(request || approvalId ? 'Antwort nötig' : 'Auftrag läuft …')}</small>}
      {open && <small className="lesson-chat-collapse" aria-hidden="true">{t('Einklappen')}</small>}
    </button>
    <div id="lesson-chat-panel" className="lesson-chat-content" hidden={!open}>
      <h2 className="lesson-chat-title" title={title}>{title}</h2>
      {!chat.connected && <div className="lesson-chat-connection">
        <p>{t('Verbinde ChatGPT, um den Stundenchat zu nutzen.')}</p>
        <button type="button" className="action-button" onClick={onSettings}>{t('Zu den KI-Einstellungen')}</button>
      </div>}
      <div className="lesson-chat-conversation" hidden={!chat.connected}>
        <div className="lesson-chat-scroll" ref={scroll} onScroll={event => {
          const node = event.currentTarget;
          stuckToEnd.current = node.scrollHeight - node.clientHeight - node.scrollTop < 36;
        }}>
          {!chat.messages.length && !active && <p className="lesson-chat-status">{t('Was möchtest du für diese Stunde vorbereiten?')}</p>}
          <ol className="lesson-chat-messages" role="log" aria-live="off" aria-label={t('Gespräch')}>
            {chat.messages.map((exchange, index) => <ChatReply key={index} exchange={exchange} onOpen={reference => void openReference(reference)}/>)}
            {active && <ChatReply exchange={{question: active.question, answer: active.answer, attachments: active.attachments}} onOpen={reference => void openReference(reference)}/>}
          </ol>
          {request && <TurnQuestion key={request.id} request={request}
            onAnswer={value => action('answer', {turnId: chat.running?.id, requestId: request.id, value})}/>}
          {active && <p className="lesson-chat-status" role="status">{active.progress}</p>}
        </div>
        {chat.running && !active && !request && <div className="lesson-chat-other-turn" role="status">
          {approvalId
            ? <button className="action-button" type="button" onClick={() => chat.requestApproval(approvalId)}>
                {t('Freigabe prüfen')}
              </button>
            : <button className="action-button" type="button" onClick={() => void openReference({kind: 'lesson', lessonId: chat.running!.lessonId, title: ''})}>
                {t('Zum laufenden Auftrag')}
              </button>}
        </div>}
        {!!saved.length && <details className="lesson-chat-context">
          <summary>{t('Gespeicherte Kontextdateien')} ({saved.length})</summary>
          <ul>{saved.map(file => <li key={file.id}>
            <button className="action-button" type="button" onClick={() => void viewContext(file)}>{file.name}</button>
            <button className="action-button icon-only" type="button" disabled={!editing || draft.saved.some(item => item.id === file.id)}
              aria-label={t('{0} anhängen', file.name)} title={t('{0} anhängen', file.name)} onClick={() => attachSaved(file)}><Plus size={18}/></button>
            <button className="action-button icon-only" type="button" aria-label={t('{0} aus dem Stundenkontext entfernen', file.name)}
              title={t('Aus dem Stundenkontext entfernen')} onClick={() => {
                if (!window.confirm(t('„{0}“ aus dem Stundenkontext entfernen?', file.name)
                  + (chat.busy ? '\n' + t('Der laufende Auftrag kann dadurch abgebrochen werden.') : ''))) return;
                void action('context-remove', {lessonId, id: file.id}).then(() => {
                  update({saved: draft.saved.filter(item => item.id !== file.id)});
                  setPreview(undefined);
                }).catch(() => undefined);
              }}><X size={18}/></button>
          </li>)}</ul>
        </details>}
        {preview?.lessonId === lessonId && <div className="lesson-chat-preview">
          <div><strong>{preview.file.name}</strong><button className="action-button icon-only" type="button" aria-label={t('Dateivorschau schließen')}
            onClick={() => setPreview(undefined)}><X size={18}/></button></div>
          <FilePreview file={preview.file}/>
        </div>}
        {error?.lessonId === lessonId && <p className="lesson-chat-error" role="alert">{t(error.message)}</p>}
        <form className="lesson-chat-composer" onSubmit={submit}>
          {!!(draft.attachments.length + draft.saved.length) && <ul aria-label={t('Anhänge')} className="lesson-chat-attachments">
            {draft.attachments.map((file, index) => <li key={index}>
              <button type="button" className="action-button" onClick={() => setPreview({lessonId, file})}>{file.name}</button>
              <button type="button" className="action-button icon-only" disabled={!editing} aria-label={t('Anhang {0} entfernen', file.name)}
                onClick={() => { update({attachments: draft.attachments.filter((_, n) => n !== index)}); setPreview(undefined); }}><X size={16}/></button>
            </li>)}
            {draft.saved.map(file => <li key={file.id}>
              <button type="button" className="action-button" onClick={() => void viewContext(file)}>{file.name}</button>
              <button type="button" className="action-button icon-only" disabled={!editing} aria-label={t('Anhang {0} entfernen', file.name)}
                onClick={() => { update({saved: draft.saved.filter(item => item.id !== file.id)}); setPreview(undefined); }}><X size={16}/></button>
            </li>)}
          </ul>}
          <textarea rows={2} maxLength={2000} value={draft.text} readOnly={pending === lessonId}
            aria-label={t('Nachricht zur Stunde')} placeholder={t('Nachricht zur Stunde …')} onChange={event => update({text: event.target.value})}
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
            {!!draft.attachments.length && <label><input type="checkbox" disabled={!editing} checked={draft.keep} onChange={event => update({keep: event.target.checked})}/>
              {t('Zur Stunde speichern')}</label>}
            {chat.running ? <button className="action-button icon-only lesson-chat-send" type="button" title={t('Auftrag abbrechen')}
              aria-label={t('Auftrag abbrechen')} onClick={() => chat.running && stop(chat.running)}><Square size={17} fill="currentColor"/></button>
              : <button className="action-button icon-only lesson-chat-send" type="submit" disabled={!canSend} aria-label={t('Senden')}
                title={t('Senden')}><ArrowUp size={21}/></button>}
          </div>
        </form>
      </div>
    </div>
  </aside>;
}
