import {materialFileKind} from './clipboard-import';
import {materialDropSize} from './canvas/material-drop-size';
import type {LessonMaterial} from './lesson-materials';
import {liftMaterial, flyMaterial} from './material-motion';
import {createContext, useContext, type ContextType, type DragEvent} from 'react';
import type {ChatArtifact} from './ChatArtifacts';
import {chatAction, type ChatReference, type DraftFile, type LessonChat, type PreviewFile} from './lesson-chat-client';
import {loadLessonMaterials, uploadLessonMaterial} from './lesson-materials';
import {t} from './i18n';

export const chatMaterialDragMime = 'application/x-tafelraum-chat-material';
export type ChatMaterialOffer = {
  conversationId: string; artifactId: string; connectionId: string; lessonId: string;
  kind: ChatArtifact['kind']; referenceIndex?: number; recoverMaterial?: boolean; dropSize?: {width: number; height: number}; pdf?: boolean;
  source?: {file: DraftFile} | {savedId: string} | {path: string};
};

// Archive and canvas targets resolve the same entry. Recheck before writing
// a context file and before reading back an asynchronous adoption.
export async function resolveChatMaterial(offer: ChatMaterialOffer, checkTarget: () => void) {
  let targetPath: string;
  let adoptedPaths: string[] | undefined;
  let existing = false;
  const source = offer.source;
  if (source && 'path' in source) {
    targetPath = source.path;
    existing = true;
  } else if (source) {
    const draft = 'file' in source ? source.file : await chatAction<PreviewFile>(
      'context-read', {lessonId: offer.lessonId, id: source.savedId}, offer.connectionId);
    checkTarget();
    const file = new File([Uint8Array.from(atob(draft.data), byte => byte.charCodeAt(0))], draft.name, {type: draft.type});
    const upload = await uploadLessonMaterial(offer.lessonId, file);
    targetPath = upload.material.path;
    existing = !upload.created;
  } else {
    const {artifact, alreadyArchived} = await chatAction<{artifact: {references?: ChatReference[]}; alreadyArchived?: boolean}>('artifact-adopt',
      {conversationId: offer.conversationId, artifactId: offer.artifactId, lessonId: offer.lessonId, recoverMaterial: offer.recoverMaterial}, offer.connectionId);
    // The default is the student material. A drag can also select the solution.
    const reference = artifact.references?.[offer.referenceIndex ?? 0];
    adoptedPaths = artifact.references?.flatMap(ref => ref.kind === 'material' ? [ref.path] : []);
    if (reference?.kind !== 'material' || reference.lessonId !== offer.lessonId) throw Error(t('Ergebnis nicht verfügbar'));
    targetPath = reference.path;
    existing = !!alreadyArchived;
  }
  checkTarget();
  const collection = await loadLessonMaterials(offer.lessonId);
  checkTarget();
  const material = collection.materials.find(candidate => candidate.path === targetPath);
  if (!material || collection.lessonId !== offer.lessonId) throw Error(t('Ergebnis nicht verfügbar'));
  return {collection, material, existing, adoptedPaths};
}

export type ChatMaterialActions = {
  onDrag(offer?: ChatMaterialOffer): void;
  onPlace(offer: ChatMaterialOffer): Promise<void>;
};
export type ChatResultSession = Pick<LessonChat, 'connected' | 'connectionId' | 'busy' | 'conversation' | 'isCurrent'>;
export const ChatTransfers = createContext<{
  actions: ChatMaterialActions; chat: ChatResultSession; lessonId?: string;
} | undefined>(undefined);

export function startChatDrag(event: DragEvent<HTMLElement>, actions: ChatMaterialActions, title: string, offer?: ChatMaterialOffer, material?: LessonMaterial | ChatArtifact) {
  if (!offer) { event.preventDefault(); return; }
  const dropSize = materialDropSize(material && 'name' in material ? material : {
    ...material, kind: offer.kind, name: title, pdf: offer.pdf,
  }, event.currentTarget);
  // The actual file and authority stay in the app, never on the system clipboard.
  event.dataTransfer.setData(chatMaterialDragMime, offer.artifactId);
  event.dataTransfer.effectAllowed = 'copy';
  actions.onDrag({...offer, dropSize});
  liftMaterial(event, title, offer.pdf ? 'pdf' : offer.kind);
}

export function fileOffer(name: string, source: NonNullable<ChatMaterialOffer['source']>): Transfer | undefined {
  const kind = materialFileKind(name);
  if (kind) return {kind: kind === 'pdf' ? 'file' : kind, title: name, pdf: kind === 'pdf', source};
}

type Transfer = Pick<ChatMaterialOffer,'kind'|'source'|'pdf'|'referenceIndex'> & {id?: string; title: string; material?: LessonMaterial};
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
    return {offer, props: {draggable: true, onDragStart: (event: DragEvent<HTMLElement>) => startChatDrag(event, actions, item.title, offer, item.material),
      onDragEnd: () => actions.onDrag()}};
  };
}

export function AttachmentPlacement({offer, name}: {offer: ChatMaterialOffer; name: string}) {
  const actions = useContext(ChatTransfers)?.actions;
  if (!actions) return null;
  return <button type="button" className="action-button chat-keyboard-place"
    aria-label={t('„{0}“ auf dem Canvas platzieren', name)} onClick={event => {
      flyMaterial(event.currentTarget.closest('[draggable=true]'), name, offer.pdf ? 'pdf' : offer.kind);
      void actions.onPlace(offer).catch(() => {});
    }}>{t('Auf der Tafel platzieren')}</button>;
}
