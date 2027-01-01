import {ChatPreviewLoading, type PreviewKind} from './ChatPreviewLoading';
import {useChatTransfer, type ChatMaterialOffer} from './chat-material-transfer';
import {createContext, useContext, useLayoutEffect, type ComponentProps, useEffect, useRef, useState, type CSSProperties, type ReactNode} from 'react';
import {ArrowUpRight, Check, ExternalLink, FileText, FolderOpen, X} from 'lucide-react';
import {t} from './i18n';
import {chatAction, type ChatReference} from './lesson-chat-client';
import {ChatWorkspace, type WorkspaceMaterial} from './ChatWorkspace';
import {ChatAudio} from './ChatAudio';
import {lessonMaterialIdentities, type lessonMaterialUsageLookup, type MaterialIdentity, lessonInteractiveMaterialUrl, lessonMaterialFileUrl, loadLessonMaterials, type LessonMaterial} from './lesson-materials';
import {renderPdfMaterialPreview} from './material-import';
import {interactivePreviewSize, LessonMaterialThumbnail} from './LessonMaterialPreview';
import {openExternalWebUrl} from './canvas/external-link';

// A material refresh can wake every mounted preview. Resolve names and
// equivalent copies once per concurrent read, never across archive revisions.
function materialIndex(result: Awaited<ReturnType<typeof loadLessonMaterials>>) {
  const materials = new Map(result.materials.map(item => [item.path, item]));
  const identify = result.basis?.archivePath
    ? lessonMaterialIdentities(result.materials, result.basis.archivePath) : undefined;
  return {lessonId: result.lessonId, materials, identify};
}

export function chatMaterialLoader() {
  type Read = {controller: AbortController; readers: number; result: Promise<ReturnType<typeof materialIndex>>};
  const pending = new Map<string, Read>();
  return (lessonId: string, signal: AbortSignal) => {
    let read = pending.get(lessonId);
    if (!read) {
      const controller = new AbortController();
      const result = loadLessonMaterials(lessonId, controller.signal).then(materialIndex).finally(() => {
        if (pending.get(lessonId)?.controller === controller) pending.delete(lessonId);
      });
      read = {controller, readers: 0, result};
      pending.set(lessonId, read);
    }
    const current = read;
    current.readers++;
    const release = () => {
      if (--current.readers === 0 && pending.get(lessonId) === current) {
        pending.delete(lessonId);
        current.controller.abort();
      }
    };
    signal.addEventListener('abort', release, {once: true});
    return current.result.finally(() => signal.removeEventListener('abort', release));
  };
}

export const ChatCanvas = createContext<{
  active?: {lessonId: string; lookup: ReturnType<typeof lessonMaterialUsageLookup>};
  load: ReturnType<typeof chatMaterialLoader>;
  loadOther: ReturnType<typeof chatMaterialLoader>;
} | undefined>(undefined);

function CanvasCheck() {
  return <span className="chat-canvas-check" role="img" aria-label={t('Im Canvas')}>
    <Check aria-hidden="true" size={12} strokeWidth={3}/>
  </span>;
}

// Defer previews from older replies. For private PDFs, also track when they leave the viewport.
function useNearView({visibleOnly = false, available = true} = {}) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    // A card can gain a preview later. Wait for a fresh intersection then.
    if (!available) {
      setNear(false);
      return;
    }
    if (!ref.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      setNear(entry.isIntersecting);
      if (entry.isIntersecting && !visibleOnly) observer.disconnect();
    }, {rootMargin: visibleOnly ? '0px' : '240px'});
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [visibleOnly, available]);
  return {ref, near};
}

export const defaultPreviewRatio = 16 / 10;

export function previewLayout(ratio?: number) {
  return {
    style: ratio ? {'--page-ratio': ratio} as CSSProperties : undefined,
    'data-page': ratio ? true : undefined,
    'data-portrait': ratio && ratio <= 1 || undefined,
  };
}

function Preview({title, src, open, follow, children, pdf, onCanvas, material, ratio, placeholder, near}: {
  placeholder?: PreviewKind; near?: boolean;
  ratio?: number;
  material?: WorkspaceMaterial;
  onCanvas?: boolean;
  title: string; pdf?: boolean; src?: string; open?: (signal: AbortSignal) => Promise<string>;
  follow?: () => void; children?: ReactNode | ((setRatio: (ratio: number) => void) => ReactNode);
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [measuredRatio, setPageRatio] = useState<number>();
  const pageRatio = measuredRatio ?? ratio;
  const waitingForImage = placeholder === 'image' && !src;
  const opening = useRef<AbortController>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const select = useContext(ChatWorkspace);
  const button = useRef<HTMLButtonElement>(null);
  const target = material ?? (src && !open && !follow && !pdf
    ? {kind: 'image' as const, load: async () => ({path: src})} : undefined);
  // A revoked result loses its trigger even if the conversation remains open.
  useLayoutEffect(() => {
    const trigger = button.current;
    if (select && trigger) return () => select(current => current?.trigger === trigger ? undefined : current);
  }, [select, title, target?.kind]);
  const label = waitingForImage ? t('Vorschau wird geladen…') : select && target ? t('„{0}“ neben dem Chat öffnen', title) : follow ? t('{0} in der Stunde zeigen', title)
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
    <button ref={button} className={pdf ? 'chat-preview chat-preview-pdf' : 'chat-preview'}
      {...previewLayout(pageRatio)}
      data-reserved={placeholder} aria-busy={waitingForImage || undefined}
      onLoadCapture={!placeholder && (pdf || src) ? event => {
        const image = event.target;
        if (image instanceof HTMLImageElement && image.naturalHeight) {
          setPageRatio(image.naturalWidth / image.naturalHeight);
        }
      } : undefined}
      type="button" aria-label={label} aria-description={onCanvas ? t('Im Canvas') : undefined} title={label} disabled={busy || waitingForImage}
      onClick={event => {
        if (!select || !target) return void activate();
        select({...target, title, trigger: event.currentTarget,
          alternative: target.kind === 'video' ? undefined : {
            label: open ? t('Im Browser öffnen') : t('Vergrößern'), run: activate,
          }});
      }}>
      {onCanvas && <CanvasCheck/>}
      {placeholder && <ChatPreviewLoading kind={placeholder} animate={near} ready={!!src}/>}
      {typeof children === 'function' ? children(setPageRatio) : children ?? (src ? <img src={src} alt="" draggable={false}/> : placeholder ? null : label)}
    </button>
    {failed && <small role="alert">{t(pdf ? 'PDF konnte nicht geöffnet werden.' : 'Link konnte nicht geöffnet werden.')}</small>}
    {!waitingForImage && !open && !follow && target?.kind !== 'video' && <dialog className="chat-image-dialog" ref={dialog} aria-label={title}
      onKeyDown={event => event.stopPropagation()} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <button type="button" className="action-button icon-only dialog-close" aria-label={t('Schließen')} onClick={() => dialog.current?.close()}><X size={20}/></button>
      <img src={src} alt={title}/>
    </dialog>}
  </>;
}

export function MaterialReference({reference, onOpen, pdf: expectedPdf, audio, artifact}: {
  artifact?: {id: string; kind: ChatMaterialOffer['kind']; referenceIndex: number};
  audio?: ComponentProps<typeof ChatAudio>;
  reference: ChatReference; onOpen(ref: ChatReference): void; pdf?: boolean;
}) {
  const {ref, near} = useNearView();
  const reads = useContext(ChatCanvas);
  const canvas = reads?.active;
  const workspace = useContext(ChatWorkspace);
  const [resolved, setResolved] = useState<{lessonId: string; material?: LessonMaterial;
    identity?: MaterialIdentity}>();
  const {lessonId, title} = reference;
  const load = canvas?.lessonId === lessonId ? reads?.load : reads?.loadOther;
  const path = reference.kind === 'material' ? reference.path : undefined;
  const material = resolved?.lessonId === lessonId && resolved?.material?.path === path ? resolved.material : undefined;
  useEffect(() => {
    if (!near || !path) return;
    const controller = new AbortController();
    void (load ? load(lessonId, controller.signal) : loadLessonMaterials(lessonId, controller.signal).then(materialIndex)).then(result => {
      if (controller.signal.aborted) return;
      const material = result.materials.get(path);
      const identity = material && result.lessonId === lessonId ? result.identify?.(material) : undefined;
      setResolved({lessonId, material, identity});
    }).catch(() => {}); // The normal reference action still handles removed items.
    return () => controller.abort();
  }, [near, lessonId, path, load]);
  const transfer = useChatTransfer();
  // An archived result can have been deleted or replaced. Resolve its private
  // source again on drop, preserving which half of a worksheet pair was dragged.
  const drag = artifact && path && canvas?.lessonId === lessonId ? transfer({...artifact, title, material, pdf: expectedPdf})
    : material && path && canvas?.lessonId === lessonId ? transfer({
    title, material, source: {path}, kind: material.kind === 'pdf' ? 'file' : material.kind, pdf: material.kind === 'pdf',
  }) : undefined;
  const match = material && resolved?.identity && canvas?.lessonId === lessonId ? canvas.lookup(resolved.identity) : undefined;
  const onCanvas = !!match;
  const locate = () => onOpen(match && reference.kind === 'material' && match.path !== path
    ? {...reference, path: match.path} : reference);
  if (audio) return <div ref={ref} className="chat-audio-reference">
    <ChatAudio {...audio} onLocate={locate}/>
    {onCanvas && <CanvasCheck/>}
  </div>;
  const pdf = material?.kind === 'pdf' || (expectedPdf && !material);
  const size = interactivePreviewSize(material);
  const pageRatio = size && (size.width < size.height || (material?.kind === 'interactive' && material.print))
    ? size.width / size.height : undefined;
  const visual = material?.kind === 'image' || material?.kind === 'interactive' || (workspace && material?.kind === 'video') || pdf;
  return <div ref={ref} {...drag?.props} className={visual ? 'chat-visual-reference' : 'chat-file-reference'}
    data-page={pageRatio ? true : undefined}
    style={pageRatio ? {'--page-ratio': pageRatio} as CSSProperties : undefined}>
    {material?.kind === 'image' && <Preview onCanvas={onCanvas} title={title} src={lessonMaterialFileUrl(lessonId, material.path)}/>}
    {workspace && material?.kind === 'video' && <Preview onCanvas={onCanvas} title={title}
      material={{kind: 'video', load: async () => ({path: lessonMaterialFileUrl(lessonId, material.path)})}}>
      <LessonMaterialThumbnail lessonId={lessonId} material={material}/>
    </Preview>}
    {material?.kind === 'interactive' && <Preview onCanvas={onCanvas} title={title}
      material={{kind: 'interactive', load: async () => ({
        path: lessonInteractiveMaterialUrl(lessonId, material.id, material.entry) + '?chat-preview=workspace',
        defaultViewport: material.defaultViewport,
      })}}
      open={async () => lessonInteractiveMaterialUrl(lessonId, material.id, material.entry) + '?chat-preview=1'}>
      <LessonMaterialThumbnail lessonId={lessonId} material={material}/>
    </Preview>}
    {pdf && <Preview onCanvas={onCanvas} pdf title={title} follow={locate}>
      {material?.kind === 'pdf' ? setRatio => <LessonMaterialThumbnail lessonId={lessonId} material={material} onPdfRatio={setRatio}/>
        : <FileText size={24} aria-hidden="true"/>}
    </Preview>}
    {!visual && onCanvas && <CanvasCheck/>}
    {!pdf && <button type="button" className={visual ? 'action-button icon-only chat-locate' : 'action-button'}
      onClick={locate} title={visual ? t('{0} in der Stunde zeigen', title) : undefined}
      aria-label={visual ? t('{0} in der Stunde zeigen', title) : undefined}>
      {visual ? <ArrowUpRight size={16} aria-hidden="true"/> : <>
        {reference.kind === 'lesson' ? <FolderOpen size={18} aria-hidden="true"/> : <FileText size={18} aria-hidden="true"/>}
        {title}
      </>}
    </button>}
  </div>;
}

export function ChatImage({title, id, connectionId, conversationId, media, interactive, video, posterOnly, pdf = false, available = true, ratio, worksheet}: {
  worksheet?: boolean;
  ratio?: number;
  title: string; id: string; connectionId?: string; conversationId: string; media?: boolean; interactive?: boolean; video?: boolean; posterOnly?: boolean; pdf?: boolean; available?: boolean;
}) {
  const {ref, near} = useNearView({visibleOnly: pdf, available});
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
      const url = imageSource(type, data);
      if (video || posterOnly) return url;
      const image = new Image();
      image.src = url;
      await image.decode();
      return image.src;
    }
    void load().then(next => { if (!signal.aborted) setSrc(next); })
      .catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [shouldLoad, media, conversationId, id, connectionId, pdf, video, posterOnly]);
  const open = interactive || pdf ? (signal: AbortSignal) => openArtifact(conversationId, id, connectionId, signal).then(result => result.path) : undefined;
  const workspace = useContext(ChatWorkspace);
  const material: WorkspaceMaterial | undefined = interactive || video ? {
    kind: video ? 'video' : 'interactive',
    load: signal => openArtifact(conversationId, id, connectionId, signal, true),
  } : undefined;
  if (posterOnly) return <div ref={ref} className="chat-video-poster" aria-hidden="true">
    {src && <img src={src} alt="" draggable={false}/>}
  </div>;
  const previewUnavailable = failed || !available;
  // A late decode must not change row wrapping, even for older offers without dimensions.
  const reservedRatio = !pdf && !video && available ? ratio ?? defaultPreviewRatio : undefined;
  const kind = worksheet ? 'worksheet' : interactive ? 'interactive' : 'image';
  const placeholder = reservedRatio && !failed ? kind : undefined;
  return <div ref={ref}>
    {src || pdf || material || placeholder
      ? <Preview title={title} placeholder={placeholder} near={near} ratio={reservedRatio} src={src} open={open} pdf={pdf} material={material}>
        {pdf && !src ? <FileText size={24} aria-hidden="true"/>
          : !src && !previewUnavailable && video ? <span className="chat-preview-loading" aria-hidden="true"/>
          : placeholder ? undefined
          : material && !src && workspace ? <span className="chat-preview-fallback">{t(video ? 'Video' : 'Interaktives Material')}</span>
          : interactive && !src ? <ExternalLink size={20} aria-hidden="true"/> : undefined}
      </Preview>
      : <small>{t('Vorschau nicht verfügbar')}</small>}
    {pdf && !src && <small className="chat-pdf-thumbnail-status" role="status">
      {t(previewUnavailable ? 'Vorschau nicht verfügbar' : 'Vorschau wird geladen…')}
    </small>}
  </div>;
}

function imageSource(type: string, data: string) {
  if (!/^image\/(png|webp|jpeg)$/.test(type)) throw Error();
  return 'data:' + type + ';base64,' + data;
}

async function openArtifact(conversationId: string, artifactId: string, connectionId: string | undefined, signal: AbortSignal, embedded = false) {
  const result = await chatAction<{path: string; defaultViewport?: {width: number; height: number}}>(
    'artifact-open', {conversationId, artifactId, embedded}, connectionId, signal);
  const url = new URL(result.path, location.origin);
  if (url.origin !== location.origin || !url.pathname.startsWith('/__chat_material/')) throw Error();
  return result;
}
