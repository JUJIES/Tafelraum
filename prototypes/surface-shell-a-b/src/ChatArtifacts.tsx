import {useEffect, useRef, useState, type DragEvent} from 'react';
import {AudioLines, FileText, Image, Link2, PanelsTopLeft, Video} from 'lucide-react';
import {ChatAudio} from './ChatAudio';
import type {LessonChat, ChatReference} from './lesson-chat-client';
import {AnswerKey, ArtifactPreviewButton, ChatImage, MaterialReference} from './ChatPreview';
import {t} from './i18n';
import './chat-results.css';

const kinds = {
  worksheet: {label: 'Arbeitsblatt und Lösung', Icon: FileText},
  interactive: {label: 'Interaktives Material', Icon: PanelsTopLeft},
  image: {label: 'Bild', Icon: Image},
  audio: {label: 'Audio', Icon: AudioLines},
  video: {label: 'Video', Icon: Video},
  file: {label: 'Datei', Icon: FileText},
  link: {label: 'Link', Icon: Link2},
};
export type ChatArtifact = {
  id: string; title: string; kind: keyof typeof kinds; preview?: boolean; pdf?: boolean; hasAudio?: boolean; recoverable?: boolean; mediaEffectId?: string;
  status: 'ready' | 'unavailable' | 'pending' | 'uncertain' | 'confirmed';
  lessonId?: string; references?: ChatReference[];
};
export const chatMaterialDragMime = 'application/x-tafelraum-chat-material';
export type ChatMaterialOffer = {conversationId: string; artifactId: string; connectionId: string; lessonId: string;
  kind: ChatArtifact['kind']; recoverMaterial?: boolean; imageSize?: {width: number; height: number}; pdf?: boolean};
export type ChatMaterialActions = {
  onDrag(offer?: ChatMaterialOffer): void;
  onPlace(offer: ChatMaterialOffer): Promise<void>;
};
type Props = ChatMaterialActions & {warningFor?(item: ChatArtifact): string | undefined; chat: LessonChat; lessonId?: string; lessonName(id: string): string | undefined; onOpen(ref: ChatReference): void};

function Result({item, warningFor, chat, lessonId, lessonName, adoptionTarget, onOpen, onDrag, onPlace}: Props & {item: ChatArtifact; adoptionTarget?: string}) {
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
  const [failedAction, setFailedAction] = useState<'place' | 'recover'>();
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
  const previewKind = interactive ? 'interactive' : item.kind === 'image' || item.kind === 'video' ? item.kind : undefined;
  const offer = canPlace && chat.connected && conversationId && adoptionTarget && lessonId && chat.connectionId && !chat.busy && !working
    ? {conversationId, artifactId: item.id, connectionId: chat.connectionId, lessonId, kind: item.kind, pdf: item.pdf, recoverMaterial} : undefined;
  function startDrag(event: DragEvent<HTMLElement>) {
    if (!offer) { event.preventDefault(); return; }
    const image = event.currentTarget.querySelector<HTMLImageElement>('.chat-preview img');
    const imageSize = item.kind === 'image' && image?.naturalWidth && image.naturalHeight
      ? {width: image.naturalWidth, height: image.naturalHeight} : undefined;
    event.dataTransfer.setData(chatMaterialDragMime, item.id);
    event.dataTransfer.effectAllowed = 'copy';
    onDrag({...offer, imageSize});
  }
  async function place() {
    if (!offer || !chat.isCurrent(conversationId, chat.connectionId, lessonId)) return;
    setWorking(true);
    setFailedAction(undefined);
    adopting.current = true;
    try {
      await onPlace(offer);
    } catch {
      adopting.current = false;
      setFailedAction(recoverMaterial ? 'recover' : 'place');
    } finally {
      setWorking(false);
    }
  }
  const pdf = item.kind === 'file' && !!item.pdf;
  const visual = (interactive || item.kind === 'image' || pdf) && (ready || item.status === 'confirmed');
  const {label, Icon} = kinds[item.kind];
  const warning = warningFor?.(item);
  const listen = item.kind === 'audio' && item.preview && chat.connected && conversationId
    ? {id: item.id, title: item.title, chat, draggable: !!offer, onDragStart: startDrag} : undefined;
  const archivedAudio = item.status === 'confirmed' && item.references?.length === 1 ? listen : undefined;
  return <div ref={card} tabIndex={-1} className="chat-result" data-visual={visual || undefined} onDragEnd={() => onDrag()}>
    {ready && visual && <div className="chat-result-tile"><div className="chat-result-preview" draggable={!!offer} onDragStart={startDrag}><ChatImage title={item.title} id={item.id} connectionId={chat.connectionId}
      conversationId={conversationId} interactive={interactive} pdf={pdf} available={!!item.preview}/></div>
      {item.kind === 'worksheet' && <AnswerKey title={item.title} id={item.id} connectionId={chat.connectionId} conversationId={conversationId}/>}
    </div>}
    {item.status !== 'confirmed' && listen ? <ChatAudio {...listen}/> : archivedAudio ? null
      : <div className="chat-result-title" draggable={!!offer && !visual} onDragStart={startDrag}>
      {!visual && <Icon aria-hidden="true"/>}
      <span className="sr-only">{pdf ? 'PDF' : t(label)}{' '}</span><strong><bdi>{item.title}</bdi></strong>
      {item.status === 'confirmed' && <span className="sr-only">{t('Übernommen')}</span>}
    </div>}
    {ready && previewKind &&
      <ArtifactPreviewButton title={item.title} id={item.id} kind={previewKind}
        conversationId={conversationId} connectionId={chat.connectionId}/>}
    {warning && <small>{warning}</small>}
    {item.status === 'confirmed' && <>
      {previousTarget && <span className="chat-result-status"><bdi>{previousTarget}</bdi></span>}
      {!!item.references?.length && <div className="chat-adopted-references">
        {item.references.map((ref, index) => <MaterialReference key={index} reference={ref} onOpen={onOpen} pdf={pdf} audio={archivedAudio}/>)}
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
