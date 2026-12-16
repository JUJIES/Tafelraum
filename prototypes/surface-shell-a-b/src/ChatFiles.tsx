import {useLayoutEffect, useRef, useState} from 'react';
import {ChevronDown, Paperclip, X} from 'lucide-react';
import {t} from './i18n';
import {chatAction, previewFile, type DraftFile, type LessonChat, type PreviewFile} from './lesson-chat-client';
import {fileOffer, useChatTransfer, TransferButtons, type ChatMaterialActions} from './chat-material-transfer';

export function useChatFiles(chat: LessonChat, lessonId: string | undefined, editing: boolean,
  clearError: () => void, fail: (reason: unknown) => void) {
  const {draft, context} = chat;
  const conversationId = chat.conversation?.id;
  const [readingIds, setReadingIds] = useState(new Set<string>());
  const fileReads = useRef(new Map<string, Promise<boolean | undefined>>());
  const reading = !!conversationId && readingIds.has(conversationId);
  const request = useRef<{id: string; controller: AbortController}>(undefined);
  const [preview, setPreview] = useState<DraftFile>();

  function close() {
    request.current?.controller.abort();
    request.current = undefined;
    setPreview(undefined);
  }

  function removed(id: string) {
    if (request.current?.id === id) close();
  }

  // A context read belongs to one selection. Also invalidate it when another
  // teacher view removes the source, even if its response is still in flight.
  useLayoutEffect(() => {
    close();
    return () => request.current?.controller.abort();
  }, [conversationId, chat.connectionId, lessonId]);
  useLayoutEffect(() => {
    const current = request.current;
    if (current ? !context.some(file => file.id === current.id) : preview && !draft.attachments.includes(preview)) close();
  }, [context, preview, draft.attachments]);

  async function viewContext(id: string) {
    if (!conversationId || !lessonId || !context.some(file => file.id === id)) return;
    clearError();
    close();
    const controller = new AbortController();
    request.current = {id, controller};
    try {
      const file = await chatAction<PreviewFile>('context-read', {lessonId, id}, chat.connectionId, controller.signal);
      if (!controller.signal.aborted && chat.isCurrent(conversationId, chat.connectionId, lessonId)) setPreview(file);
    } catch (reason) {
      if (!controller.signal.aborted) fail(reason);
    }
  }

  async function addFiles(files: FileList | File[]) {
    if (!editing || !conversationId) return;
    clearError();
    // Snapshot the FileList before the input resets. Keep insertion order within
    // this draft while other conversations can read their own files independently.
    const selected = [...files];
    const previous = fileReads.current.get(conversationId);
    const batch = Promise.resolve(previous).then(async () => {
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
      return true;
    }).catch(reason => { fail(reason); return undefined; });
    fileReads.current.set(conversationId, batch);
    setReadingIds(new Set(fileReads.current.keys()));
    try { return await batch; }
    finally {
      if (fileReads.current.get(conversationId) === batch) {
        fileReads.current.delete(conversationId);
        setReadingIds(new Set(fileReads.current.keys()));
      }
    }
  }

  function detachSaved(id: string, sourceLesson = draft.contextLessonId) {
    if (!conversationId) return;
    chat.editDraft(conversationId, latest => {
      if (latest.contextLessonId !== sourceLesson || !latest.saved.includes(id)) return {};
      const next = latest.saved.filter(item => item !== id);
      return {saved: next, contextLessonId: next.length ? latest.contextLessonId : undefined};
    });
  }

  return {reading, isReading: () => !!conversationId && fileReads.current.has(conversationId),
    addFiles, detachSaved, viewContext, preview, close, removed,
    showAttachment(file: DraftFile) { close(); setPreview(file); }};
}

function AttachmentName({name}: {name: string}) {
  const end = name.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? '';
  return <bdi className="chat-file-name" title={name}><span>{name.slice(0, name.length - end.length)}</span>{end}</bdi>;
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
  if (/\.(wav|mp3|m4a|mp4|flac|ogg|opus|oga|webm|aac)$/i.test(file.name)) {
    const type = extension === 'mp3' ? 'mpeg' : extension === 'm4a' ? 'mp4' : extension;
    return <audio controls preload="metadata" style={{maxWidth: '100%'}} aria-label={file.name} src={`data:audio/${type};base64,${file.data}`}/>;
  }
  const bytes = Uint8Array.from(atob(file.data.slice(0, 8000)), character => character.charCodeAt(0));
  return <pre>{new TextDecoder().decode(bytes)}{file.data.length > 8000 && '…'}</pre>;
}

export function ChatFilePreview({file, close}: {file: DraftFile; close(): void}) {
  return <div className="lesson-chat-preview">
    <div><strong>{file.name}</strong><button className="action-button icon-only" type="button" aria-label={t('Dateivorschau schließen')}
      onClick={close}><X size={18}/></button></div>
    <FilePreview file={file}/>
  </div>;
}

export function DraftFiles({chat, lessonId, actions, editing, files, focusInput}: {
  chat: LessonChat; lessonId?: string; actions: ChatMaterialActions; editing: boolean;
  files: ReturnType<typeof useChatFiles>; focusInput(): void;
}) {
  const transfer = useChatTransfer({actions, chat, lessonId});
  const attachmentSummary = useRef<HTMLElement>(null);
  const {draft, context: saved} = chat;
  const conversationId = chat.conversation?.id;
  if (!conversationId) return null;
  const fileCount = draft.attachments.length + draft.saved.length;
  function afterDetach() {
    files.close();
    if (fileCount === 1) focusInput();
    else attachmentSummary.current?.focus();
  }
  return <div className="chat-draft-files">
    <details>
      <summary ref={attachmentSummary} {...(editing && fileCount === 1 && draft.attachments[0]
        ? transfer(fileOffer(draft.attachments[0].name, {file: draft.attachments[0]}))?.props : undefined)}>
        <Paperclip size={14} aria-hidden="true"/>
        {fileCount === 1 && draft.attachments[0]
          ? <AttachmentName name={draft.attachments[0].name}/>
          : <span>{fileCount} {t(fileCount === 1 ? 'Anhang' : 'Anhänge')}</span>}
        <ChevronDown size={14} aria-hidden="true"/>
      </summary>
      <ul aria-label={t('Anhänge')} className="lesson-chat-attachments">
        {draft.attachments.map((file, index) => {
          const drag = editing ? transfer(fileOffer(file.name, {file})) : undefined;
          return <li key={index} {...drag?.props}>
            <button type="button" className="action-button" onClick={() => files.showAttachment(file)}><AttachmentName name={file.name}/></button>
            <button type="button" className="action-button icon-only" disabled={!editing} aria-label={t('Anhang {0} entfernen', file.name)}
              onClick={() => { const attachments = draft.attachments.filter((_, n) => n !== index);
                chat.editDraft(conversationId, () => ({attachments})); afterDetach(); }}><X size={16}/></button>
            {drag && <TransferButtons name={file.name} offer={drag.offer}/>}
          </li>;
        })}
        {draft.saved.map(id => {
          const source = lessonId === draft.contextLessonId ? saved.find(file => file.id === id) : undefined;
          const name = source?.name ?? t('Gespeicherte Kontextdatei');
          const drag = editing && source ? transfer(fileOffer(name, {savedId: id})) : undefined;
          return <li key={id} {...drag?.props}>
            <button type="button" className="action-button" disabled={!chat.connected || !source}
              onClick={() => void files.viewContext(id)}><AttachmentName name={name}/></button>
            <button type="button" className="action-button icon-only" disabled={!editing} aria-label={t('Anhang {0} entfernen', name)}
              onClick={() => { files.detachSaved(id); afterDetach(); }}><X size={16}/></button>
            {drag && <TransferButtons name={name} offer={drag.offer}/>}
          </li>;
        })}
      </ul>
    </details>
  </div>;
}
