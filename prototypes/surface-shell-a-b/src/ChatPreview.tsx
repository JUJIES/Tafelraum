import {useEffect, useRef, useState, type ReactNode} from 'react';
import {ArrowUpRight, FileText, FolderOpen, X} from 'lucide-react';
import {t} from './i18n';
import {chatAction, type ChatReference} from './lesson-chat-client';
import {lessonInteractiveMaterialUrl, lessonMaterialFileUrl, loadLessonMaterials, type LessonMaterial} from './lesson-materials';
import {LessonMaterialThumbnail} from './LessonMaterialPreview';
import {openExternalWebUrl} from './canvas/external-link';

// Old replies may contain many large previews. Fetch only as they approach the viewport.
function useNearView() {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setNear(true); observer.disconnect(); }
    }, {rootMargin: '240px'});
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return {ref, near};
}

function Preview({title, src, open, children, action}: {title: string; action?: boolean; src?: string; open?: () => Promise<string>; children?: ReactNode}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const label = open ? t('{0} im Browser öffnen', title) : t('{0} vergrößern', title);
  async function activate() {
    if (!open) return dialog.current?.showModal();
    setBusy(true);
    setFailed(false);
    try {
      const url = new URL(await open(), location.origin);
      if (url.origin !== location.origin) throw Error();
      if ('__TAURI_INTERNALS__' in window) await openExternalWebUrl(url.href);
      else window.open(url.href, '_blank', 'noopener,noreferrer');
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }
  return <>
    <button className={action ? 'action-button chat-answer-key' : 'chat-preview'} type="button" aria-label={label} title={label} disabled={busy} onClick={() => void activate()}>
      {children ?? (src ? <img src={src} alt=""/> : label)}
    </button>
    {failed && <small role="alert">{t('Link konnte nicht geöffnet werden.')}</small>}
    {!open && <dialog className="chat-image-dialog" ref={dialog} aria-label={title}
      onKeyDown={event => event.stopPropagation()} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <button type="button" className="action-button icon-only" aria-label={t('Schließen')} onClick={() => dialog.current?.close()}><X size={20}/></button>
      <img src={src} alt={title}/>
    </dialog>}
  </>;
}

export function MaterialReference({reference, onOpen, label}: {reference: ChatReference; onOpen(ref: ChatReference): void; label?: string}) {
  const {ref, near} = useNearView();
  const [material, setMaterial] = useState<LessonMaterial>();
  const {lessonId, title} = reference;
  const path = reference.kind === 'material' ? reference.path : undefined;
  useEffect(() => {
    if (!near || !path) return;
    const controller = new AbortController();
    void loadLessonMaterials(lessonId, controller.signal).then(result => {
      if (!controller.signal.aborted) setMaterial(result.materials.find(item => item.path === path));
    }).catch(() => {}); // The normal reference action still handles removed items.
    return () => controller.abort();
  }, [near, lessonId, path]);
  const visual = material?.kind === 'image' || material?.kind === 'interactive';
  return <div ref={ref} className={visual ? 'chat-visual-reference' : undefined}
    data-print={material?.kind === 'interactive' ? material.print?.orientation : undefined}>
    {material?.kind === 'image' && <Preview title={title} src={lessonMaterialFileUrl(lessonId, material.path)}/>}
    {material?.kind === 'interactive' && <Preview title={title}
      open={async () => lessonInteractiveMaterialUrl(lessonId, material.id, material.entry) + '?chat-preview=1'}>
      <LessonMaterialThumbnail lessonId={lessonId} material={material}/>
    </Preview>}
    {visual ? <button type="button" className="action-button icon-only chat-locate" onClick={() => onOpen(reference)}
      title={t('{0} in der Stunde zeigen', title)} aria-label={t('{0} in der Stunde zeigen', title)}><ArrowUpRight size={16}/></button>
      : <button type="button" className="action-button" onClick={() => onOpen(reference)}>
      {reference.kind === 'lesson' ? <FolderOpen size={18} aria-hidden="true"/> : <FileText size={18} aria-hidden="true"/>}
      {label ?? title}
    </button>}
  </div>;
}

export function ChatImage({title, id, connectionId, conversationId, media, interactive, available = true}: {
  title: string; id: string; connectionId?: string; conversationId: string; media?: boolean; interactive?: boolean; available?: boolean;
}) {
  const {ref, near} = useNearView();
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!near || !available) return;
    let active = true;
    void chatAction<{type: string; data: string}>(media ? 'media-preview' : 'artifact-preview',
      media ? {conversationId, id} : {conversationId, artifactId: id}, connectionId).then(({type, data}) => {
      if (!/^image\/(png|webp|jpeg)$/.test(type)) throw Error();
      if (active) setSrc('data:' + type + ';base64,' + data);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [near, available, media, conversationId, id, connectionId]);
  return <div ref={ref}>
    {src || (interactive && (failed || !available))
      ? <Preview title={title} src={src} open={interactive ? () => artifactPath(conversationId, id, connectionId) : undefined}/>
      : <small>{t(failed ? 'Vorschau nicht verfügbar' : 'Vorschau wird geladen…')}</small>}
  </div>;
}

async function artifactPath(conversationId: string, artifactId: string, connectionId?: string, role?: 'solution') {
  const {path} = await chatAction<{path: string}>('artifact-open', {conversationId, artifactId, role}, connectionId);
  if (!path.startsWith('/__chat_material/')) throw Error();
  return path;
}

export function AnswerKey({title, id, connectionId, conversationId}: {
  title: string; id: string; connectionId?: string; conversationId: string;
}) {
  return <Preview action title={t('Lösung zu „{0}“', title)}
    open={() => artifactPath(conversationId, id, connectionId, 'solution')}>{t('Lösung')}</Preview>;
}
