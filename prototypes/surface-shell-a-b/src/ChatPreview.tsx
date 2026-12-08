import {useEffect, useRef, useState, type ReactNode} from 'react';
import {ArrowUpRight, FileText, FolderOpen, X} from 'lucide-react';
import {t} from './i18n';
import {chatAction, type ChatReference} from './lesson-chat-client';
import {lessonInteractiveMaterialUrl, lessonMaterialFileUrl, loadLessonMaterials, type LessonMaterial} from './lesson-materials';
import {renderPdfMaterialPreview} from './material-import';
import {LessonMaterialThumbnail} from './LessonMaterialPreview';
import {openExternalWebUrl} from './canvas/external-link';

// Defer previews from older replies. For private PDFs, also track when they leave the viewport.
function useNearView(visibleOnly = false) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      setNear(entry.isIntersecting);
      if (entry.isIntersecting && !visibleOnly) observer.disconnect();
    }, {rootMargin: visibleOnly ? '0px' : '240px'});
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [visibleOnly]);
  return {ref, near};
}

function Preview({title, src, open, follow, children, action, pdf}: {
  title: string; action?: boolean; pdf?: boolean; src?: string; open?: (signal: AbortSignal) => Promise<string>;
  follow?: () => void; children?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opening = useRef<AbortController>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const label = follow ? t('{0} in der Stunde zeigen', title)
    : open ? t('{0} im Browser öffnen', title) : t('{0} vergrößern', title);
  useEffect(() => () => opening.current?.abort(), []);
  async function activate() {
    if (follow) return follow();
    if (!open) return dialog.current?.showModal();
    const controller = new AbortController();
    opening.current = controller;
    setBusy(true);
    setFailed(false);
    let tab: Window | null = null;
    try {
      const desktop = '__TAURI_INTERNALS__' in window;
      // Keep the PDF navigation tied to the click, even when authorization takes time.
      if (pdf && !desktop) {
        tab = window.open('about:blank', '_blank');
        if (!tab) throw Error();
        tab.opener = null;
        controller.signal.addEventListener('abort', () => tab?.close(), {once: true});
      }
      const url = new URL(await open(controller.signal), location.origin);
      controller.signal.throwIfAborted();
      if (url.origin !== location.origin) throw Error();
      if (desktop) await openExternalWebUrl(url.href);
      else if (tab) tab.location.replace(url.href);
      else window.open(url.href, '_blank', 'noopener,noreferrer');
    } catch {
      tab?.close();
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      opening.current = null;
    }
  }
  return <>
    <button className={action ? 'action-button chat-answer-key' : pdf ? 'chat-preview chat-preview-pdf' : 'chat-preview'}
      type="button" aria-label={label} title={label} disabled={busy} onClick={() => void activate()}>
      {children ?? (src ? <img src={src} alt=""/> : label)}
    </button>
    {failed && <small role="alert">{t(pdf ? 'PDF konnte nicht geöffnet werden.' : 'Link konnte nicht geöffnet werden.')}</small>}
    {!open && !follow && <dialog className="chat-image-dialog" ref={dialog} aria-label={title}
      onKeyDown={event => event.stopPropagation()} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <button type="button" className="action-button icon-only" aria-label={t('Schließen')} onClick={() => dialog.current?.close()}><X size={20}/></button>
      <img src={src} alt={title}/>
    </dialog>}
  </>;
}

export function MaterialReference({reference, onOpen, label, pdf: expectedPdf}: {
  reference: ChatReference; onOpen(ref: ChatReference): void; label?: string; pdf?: boolean;
}) {
  const {ref, near} = useNearView();
  const [resolved, setResolved] = useState<{lessonId: string; material?: LessonMaterial}>();
  const {lessonId, title} = reference;
  const path = reference.kind === 'material' ? reference.path : undefined;
  const material = resolved?.lessonId === lessonId && resolved?.material?.path === path ? resolved.material : undefined;
  useEffect(() => {
    if (!near || !path) return;
    const controller = new AbortController();
    void loadLessonMaterials(lessonId, controller.signal).then(result => {
      if (!controller.signal.aborted) setResolved({lessonId, material: result.materials.find(item => item.path === path)});
    }).catch(() => {}); // The normal reference action still handles removed items.
    return () => controller.abort();
  }, [near, lessonId, path]);
  const pdf = material?.kind === 'pdf' || (expectedPdf && !material);
  const visual = material?.kind === 'image' || material?.kind === 'interactive' || pdf;
  return <div ref={ref} className={visual ? 'chat-visual-reference' : undefined}
    data-print={material?.kind === 'interactive' ? material.print?.orientation : undefined}>
    {material?.kind === 'image' && <Preview title={title} src={lessonMaterialFileUrl(lessonId, material.path)}/>}
    {material?.kind === 'interactive' && <Preview title={title}
      open={async () => lessonInteractiveMaterialUrl(lessonId, material.id, material.entry) + '?chat-preview=1'}>
      <LessonMaterialThumbnail lessonId={lessonId} material={material}/>
    </Preview>}
    {pdf && <Preview pdf title={title} follow={() => onOpen(reference)}>
      {material?.kind === 'pdf' ? <LessonMaterialThumbnail lessonId={lessonId} material={material}/>
        : <FileText size={24} aria-hidden="true"/>}
    </Preview>}
    {!pdf && <button type="button" className={visual ? 'action-button icon-only chat-locate' : 'action-button'}
      onClick={() => onOpen(reference)} title={visual ? t('{0} in der Stunde zeigen', title) : undefined}
      aria-label={visual ? t('{0} in der Stunde zeigen', title) : undefined}>
      {visual ? <ArrowUpRight size={16} aria-hidden="true"/> : <>
        {reference.kind === 'lesson' ? <FolderOpen size={18} aria-hidden="true"/> : <FileText size={18} aria-hidden="true"/>}
        {label ?? title}
      </>}
    </button>}
  </div>;
}

export function ChatImage({title, id, connectionId, conversationId, media, interactive, pdf = false, available = true}: {
  title: string; id: string; connectionId?: string; conversationId: string; media?: boolean; interactive?: boolean; pdf?: boolean; available?: boolean;
}) {
  const {ref, near} = useNearView(pdf);
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  const shouldLoad = near && available && !src && !failed;
  useEffect(() => {
    if (!shouldLoad) return;
    const controller = new AbortController();
    const {signal} = controller;
    async function load() {
      const {type, data} = await chatAction<{type: string; data: string}>(media ? 'media-preview' : 'artifact-preview',
        media ? {conversationId, id} : {conversationId, artifactId: id}, connectionId, signal);
      signal.throwIfAborted();
      if (pdf) {
        if (type !== 'application/pdf') throw Error();
        const binary = atob(data);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
        return (await renderPdfMaterialPreview(bytes.buffer, signal)).src;
      }
      if (!/^image\/(png|webp|jpeg)$/.test(type)) throw Error();
      return 'data:' + type + ';base64,' + data;
    }
    void load().then(next => { if (!signal.aborted) setSrc(next); })
      .catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [shouldLoad, media, conversationId, id, connectionId, pdf]);
  const open = interactive || pdf ? (signal: AbortSignal) => artifactPath(conversationId, id, connectionId, signal) : undefined;
  const previewUnavailable = failed || !available;
  return <div ref={ref}>
    {src || pdf || (interactive && previewUnavailable)
      ? <Preview title={title} src={src} open={open} pdf={pdf}>
        {pdf && !src ? <FileText size={24} aria-hidden="true"/> : undefined}
      </Preview>
      : <small>{t(previewUnavailable ? 'Vorschau nicht verfügbar' : 'Vorschau wird geladen…')}</small>}
    {pdf && !src && <small className="chat-pdf-thumbnail-status" role="status">
      {t(previewUnavailable ? 'Vorschau nicht verfügbar' : 'Vorschau wird geladen…')}
    </small>}
  </div>;
}

async function artifactPath(conversationId: string, artifactId: string, connectionId: string | undefined, signal: AbortSignal, role?: 'solution') {
  const {path} = await chatAction<{path: string}>('artifact-open', {conversationId, artifactId, role}, connectionId, signal);
  if (!path.startsWith('/__chat_material/')) throw Error();
  return path;
}

export function AnswerKey({title, id, connectionId, conversationId}: {
  title: string; id: string; connectionId?: string; conversationId: string;
}) {
  return <Preview action title={t('Lösung zu „{0}“', title)}
    open={signal => artifactPath(conversationId, id, connectionId, signal, 'solution')}>{t('Lösung')}</Preview>;
}
