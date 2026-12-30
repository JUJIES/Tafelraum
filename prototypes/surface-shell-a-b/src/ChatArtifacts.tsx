import {htmlPageSize} from './canvas/interactive-html-pages';
import {flyMaterial} from './material-motion';
import {startChatDrag, type ChatMaterialActions, type ChatResultSession} from './chat-material-transfer';
import {useContext, useEffect, useRef, useState, type ReactNode, type DragEvent} from 'react';
import {Check, AudioLines, FileText, Image, ArrowUpRight, PanelsTopLeft, Video} from 'lucide-react';
import {ChatAudio} from './ChatAudio';
import type {ChatReference} from './lesson-chat-client';
import {ChatWorkspace} from './ChatWorkspace';
import {ChatPreviewLoading, type PreviewKind} from './ChatPreviewLoading';
import {ChatImage, MaterialReference, defaultPreviewRatio, previewLayout} from './ChatPreview';
import {t} from './i18n';
import './chat-results.css';

const kinds = {
  worksheet: {label: 'Arbeitsblatt und Lösung', Icon: FileText},
  interactive: {label: 'Interaktives Material', Icon: PanelsTopLeft},
  image: {label: 'Bild', Icon: Image},
  audio: {label: 'Audio', Icon: AudioLines},
  video: {label: 'Video', Icon: Video},
  file: {label: 'Datei', Icon: FileText},
  link: {label: 'Link', Icon: ArrowUpRight},
};
function PendingTile({ratio, kind}: {ratio?: number; kind?: PreviewKind}) {
  return <div className="chat-result-tile" aria-hidden="true">
    <div className="chat-preview chat-preview-pending" {...previewLayout(ratio)}>
      {kind ? <ChatPreviewLoading kind={kind}/> : <span className="chat-preview-loading"/>}
    </div>
  </div>;
}

export function GeneratingMaterial({previews}: {previews: PreviewKind[]}) {
  const page = htmlPageSize('portrait');
  return <div className="chat-artifacts" data-generating={previews[0]} aria-hidden="true">
    <div className="chat-results">
      {previews.map((kind, index) => <div key={index} className="chat-result" data-visual>
        <PendingTile kind={kind} ratio={kind === 'worksheet' ? page.width / page.height : defaultPreviewRatio}/>
      </div>)}
    </div>
  </div>;
}

export type ChatArtifact = import('./canvas/material-drop-size').MaterialSizeHint & {
  id: string; title: string; kind: keyof typeof kinds; withoutSolution?: boolean; preview?: boolean; pdf?: boolean; hasAudio?: boolean; recoverable?: boolean; mediaEffectId?: string;
  status: 'ready' | 'unavailable' | 'pending' | 'uncertain' | 'confirmed';
  revisionOf?: string; lessonId?: string; references?: ChatReference[];
};
type Props = ChatMaterialActions & {sourceLinks?: Map<string, ReactNode>; warningFor?(item: ChatArtifact): string | undefined; chat: ChatResultSession; lessonId?: string; lessonName(id: string): string | undefined; onOpen(ref: ChatReference): void};

function Result({item, sourceLinks, warningFor, chat, lessonId, lessonName, adoptionTarget, onOpen, onDrag, onPlace}: Props & {item: ChatArtifact; adoptionTarget?: string}) {
  const card = useRef<HTMLDivElement>(null);
  const placement = useRef<HTMLButtonElement>(null);
  const adopting = useRef(false);
  useEffect(() => {
    if (!adopting.current || item.status === 'ready' || item.status === 'pending') return;
    adopting.current = false;
    // WebKit can retain focus on the placement button when adoption skips pending.
    if (document.activeElement === document.body || document.activeElement === placement.current) {
      const result = card.current;
      (result?.querySelector<HTMLButtonElement>('.chat-adopted-references button') ?? result)?.focus();
    }
  }, [item.status]);
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<{lessonId: string; action: 'place' | 'recover'}>();
  const failedAction = failure && failure.lessonId === lessonId ? failure.action : undefined;
  const conversationId = chat.conversation?.id;
  const previousLesson = item.lessonId && item.lessonId !== lessonId ? item.lessonId : undefined;
  const previousTarget = previousLesson ? lessonName(previousLesson) : undefined;
  const uncertainTarget = previousLesson ? previousTarget : adoptionTarget;
  const adoptLabel = adoptionTarget && t('„{0}“ in die Stunde „{1}“ übernehmen', item.title, adoptionTarget);
  const ready = item.status === 'ready' && chat.connected && !!conversationId;
  const canRetryPlacement = item.status === 'confirmed' && item.lessonId === lessonId && !!item.references?.length;
  const recoverMaterial = item.recoverable === true && item.status === 'uncertain' && !!lessonId && item.lessonId === lessonId;
  const canPlace = ready || canRetryPlacement || recoverMaterial;
  const interactive = item.kind === 'interactive' || item.kind === 'worksheet';
  const video = !!useContext(ChatWorkspace) && item.kind === 'video';
  const offer = canPlace && chat.connected && conversationId && adoptionTarget && lessonId && chat.connectionId && !chat.busy && !working
    ? {conversationId, artifactId: item.id, connectionId: chat.connectionId, lessonId, kind: item.kind, pdf: item.pdf, recoverMaterial} : undefined;
  function startDrag(event: DragEvent<HTMLElement>) {
    startChatDrag(event, {onDrag, onPlace}, item.title, offer, item);
  }
  async function place() {
    if (!offer || !chat.isCurrent(conversationId, chat.connectionId, lessonId)) return;
    flyMaterial(card.current, item.title, item.pdf ? 'pdf' : item.kind);
    setWorking(true);
    setFailure(undefined);
    adopting.current = true;
    try {
      await onPlace(offer);
    } catch {
      adopting.current = false;
      setFailure({lessonId: offer.lessonId, action: recoverMaterial ? 'recover' : 'place'});
    } finally {
      setWorking(false);
    }
  }
  const pdf = item.kind === 'file' && !!item.pdf;
  const size = item.orientation ? htmlPageSize(item.orientation) : item.defaultViewport;
  const ratio = size && size.height > 0 ? size.width / size.height : undefined;
  const visual = (interactive || item.kind === 'image' || video || pdf) && (ready || item.status === 'confirmed' || item.status === 'pending');
  const {label, Icon} = kinds[item.kind];
  const warning = warningFor?.(item);
  const listen = item.kind === 'audio' && item.preview && chat.connected && conversationId
    ? {id: item.id, title: item.title, chat, draggable: !!offer, onDragStart: startDrag} : undefined;
  const archivedAudio = item.status === 'confirmed' && item.references?.length === 1 ? listen : undefined;
  return <div ref={card} tabIndex={-1} className="chat-result" data-visual={visual || undefined} onDragEnd={() => onDrag()}>
    {ready && visual && <div className="chat-result-tile"><div className="chat-result-preview" draggable={!!offer} onDragStart={startDrag}><ChatImage title={item.title} id={item.id} connectionId={chat.connectionId}
      conversationId={conversationId} ratio={ratio} worksheet={item.kind === 'worksheet'} interactive={interactive} video={video} pdf={pdf} available={video || !!item.preview}/></div>
    </div>}
    {visual && item.status === 'pending' && <PendingTile ratio={ratio}/>}
    {item.status !== 'confirmed' && listen ? <ChatAudio {...listen}/> : archivedAudio ? null
      : <div className="chat-result-title" data-link={item.kind === "link" || undefined} draggable={!!offer && !visual} onDragStart={startDrag}>
      {!visual && <Icon aria-hidden="true"/>}
      {!visual && ready && item.kind === 'video' && <ChatImage posterOnly title={item.title} id={item.id}
        connectionId={chat.connectionId} conversationId={conversationId}/>}
      <span className="sr-only">{pdf ? 'PDF' : t(item.kind === 'worksheet' && item.withoutSolution ? 'Arbeitsblatt' : label)}{' '}</span>
      {sourceLinks?.get(item.id) ?? <strong title={item.title}><bdi>{item.title}</bdi></strong>}
      {item.status === 'confirmed' && <>
        <Check aria-hidden="true"/>
        <span className="sr-only">{t('Übernommen')}</span>
      </>}
    </div>}
    {ready && item.revisionOf && <small className="chat-result-status">{t('Überarbeitete Fassung')}</small>}
    {warning && <small>{warning}</small>}
    {item.status === 'confirmed' && <>
      {previousTarget && <span className="chat-result-status"><bdi>{previousTarget}</bdi></span>}
      {!!item.references?.length && <div className="chat-adopted-references">
        {item.references.map((ref, index) => <MaterialReference key={index} reference={ref} onOpen={onOpen}
          artifact={offer && {id: item.id, kind: item.kind, referenceIndex: index}} pdf={pdf} audio={archivedAudio}/>)}
      </div>}
    </>}
    {item.status === 'unavailable' && <span className="chat-result-status">{t('Ergebnis nicht verfügbar')}</span>}
    {item.status === 'pending' && <span className="chat-result-status" role="status">{t('Übernahme läuft…')}</span>}
    {item.status === 'uncertain' && <span className="chat-result-status" role="alert">
      {!recoverMaterial ? t('Übernahme unklar. Bitte prüfe die Stunde.') : failedAction === 'recover'
        ? t('Platzierung fehlgeschlagen. Prüfe die Zielstunde.') : item.kind === 'audio' ? t('Übernahme unklar. Die Aufnahme ist noch verfügbar.') : t('Übernahme unklar. Bitte prüfe die Stunde.')}
      {uncertainTarget && <bdi className="chat-result-status-target">{uncertainTarget}</bdi>}
    </span>}
    {canPlace && adoptLabel && <button ref={placement} type="button" className={recoverMaterial ? 'action-button chat-material-recover' : 'action-button chat-keyboard-place'} disabled={!offer}
      aria-label={recoverMaterial ? undefined : adoptLabel} onClick={() => void place()}>
      {recoverMaterial ? t('Prüfen und platzieren') : t('Auf der Tafel platzieren')}</button>}
    {failedAction && item.status !== 'uncertain' && item.status !== 'pending' &&
      <span className="chat-result-status" role="alert">{t('Übernahme nicht bestätigt. Prüfe zuerst die Zielstunde.')}</span>}
  </div>;
}

export function ChatArtifacts({items, ...props}: Props & {items: ChatArtifact[]}) {
  const {chat, lessonId, lessonName} = props;
  const adoptionTarget = lessonId ? lessonName(lessonId) : undefined;
  const hasOffers = chat.connected && !!chat.conversation?.id && items.some(item => item.status === 'ready');
  return <div className="chat-artifacts">
    {hasOffers && !adoptionTarget && <p className="chat-result-status">{t('Öffne zur Übernahme eine Stunde.')}</p>}
    <div className="chat-results">{items.map(item => <Result {...props} item={item} adoptionTarget={adoptionTarget}
      key={[chat.connectionId, chat.conversation?.id, item.id, item.status === 'unavailable'].join('/')}/>)}</div>
  </div>;
}
