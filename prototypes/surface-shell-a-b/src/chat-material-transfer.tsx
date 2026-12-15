import {createContext, useContext, type ContextType, type DragEvent} from 'react';
import {Archive, Presentation} from 'lucide-react';
import type {ChatArtifact} from './ChatArtifacts';
import type {DraftFile, LessonChat} from './lesson-chat-client';
import {t} from './i18n';

export const chatMaterialDragMime = 'application/x-tafelraum-chat-material';
export type ChatMaterialOffer = {
  conversationId: string; artifactId: string; connectionId: string; lessonId: string;
  kind: ChatArtifact['kind']; referenceIndex?: number; recoverMaterial?: boolean; imageSize?: {width: number; height: number}; pdf?: boolean;
  source?: {file: DraftFile} | {savedId: string} | {path: string};
};
export type ChatMaterialActions = {
  onDrag(offer?: ChatMaterialOffer): void;
  onPlace(offer: ChatMaterialOffer): Promise<void>;
  onArchive?(offer: ChatMaterialOffer): Promise<void>;
};
export const ChatTransfers = createContext<{
  actions: ChatMaterialActions; chat: LessonChat; lessonId?: string;
} | undefined>(undefined);

export function startChatDrag(event: DragEvent<HTMLElement>, actions: ChatMaterialActions, offer?: ChatMaterialOffer) {
  if (!offer) { event.preventDefault(); return; }
  const image = event.currentTarget.querySelector<HTMLImageElement>('.chat-preview img');
  const imageSize = offer.kind === 'image' && image?.naturalWidth && image.naturalHeight
    ? {width: image.naturalWidth, height: image.naturalHeight} : undefined;
  // The actual file and authority stay in the app, never on the system clipboard.
  event.dataTransfer.setData(chatMaterialDragMime, offer.artifactId);
  event.dataTransfer.effectAllowed = 'copy';
  actions.onDrag({...offer, imageSize});
}

export function fileOffer(name: string, source: NonNullable<ChatMaterialOffer['source']>): Transfer | undefined {
  const ext = name.split('.').pop()?.toLowerCase();
  if (!ext || !/\./.test(name)) return;
  const kind = ['png', 'jpg', 'jpeg', 'webp'].includes(ext) ? 'image'
    : ext === 'pdf' ? 'file' : ext === 'mp4' ? 'video'
    : ['mp3','m4a','aac','wav','ogg','oga','opus','webm','flac'].includes(ext) ? 'audio' : undefined;
  if (kind) return {kind, pdf: ext === 'pdf', source};
}

type Transfer = Pick<ChatMaterialOffer,'kind'|'source'|'pdf'|'referenceIndex'> & {id?: string};
export function useChatTransfer(local?: ContextType<typeof ChatTransfers>) {
  const inherited = useContext(ChatTransfers);
  const context = local ?? inherited;
  return (item?: Transfer) => {
    const {actions, chat, lessonId} = context ?? {};
    const conversationId = chat?.conversation?.id;
    const connectionId = chat?.connectionId;
    if (!item || !actions || !lessonId || !conversationId || !connectionId || !chat?.connected || chat.busy) return;
    const offer = {conversationId, connectionId, lessonId, artifactId: item.id ?? 'local-material',
      kind: item.kind, pdf: item.pdf, source: item.source, referenceIndex: item.referenceIndex};
    return {offer, props: {draggable: true, onDragStart: (event: DragEvent<HTMLElement>) => startChatDrag(event, actions, offer),
      onDragEnd: () => actions.onDrag()}};
  };
}

export function TransferButtons({offer, name, archiveOnly}: {offer: ChatMaterialOffer; name: string; archiveOnly?: boolean}) {
  const actions = useContext(ChatTransfers)?.actions;
  if (!actions?.onArchive) return null;
  const archive = t('„{0}“ ins Materialarchiv übernehmen', name);
  const place = t('„{0}“ auf dem Canvas platzieren', name);
  return <span className="chat-transfer-actions">
    <button type="button" aria-label={archive} title={archive} onClick={() => void actions.onArchive?.(offer).catch(() => {})}><Archive size={16}/></button>
    {!archiveOnly && <button type="button" aria-label={place} title={place} onClick={() => void actions.onPlace(offer).catch(() => {})}><Presentation size={16}/></button>}
  </span>;
}
