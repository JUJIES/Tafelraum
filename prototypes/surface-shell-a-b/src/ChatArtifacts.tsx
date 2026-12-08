import {useEffect, useRef, useState} from 'react';
import {AudioLines, FileText, FolderPlus, Image, Link2, PanelsTopLeft, Video} from 'lucide-react';
import {chatAction, type LessonChat, type ChatReference} from './lesson-chat-client';
import {AnswerKey, ChatImage, MaterialReference} from './ChatPreview';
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
  id: string; title: string; kind: keyof typeof kinds; preview?: boolean; pdf?: boolean; mediaEffectId?: string;
  status: 'ready' | 'unavailable' | 'pending' | 'uncertain' | 'confirmed';
  lessonId?: string; references?: ChatReference[];
};
type Props = {warningFor?(item: ChatArtifact): string | undefined; chat: LessonChat; lessonId?: string; lessonName(id: string): string | undefined; onOpen(ref: ChatReference): void};

function Result({item, warningFor, chat, lessonId, lessonName, adoptionTarget, onOpen}: Props & {item: ChatArtifact; adoptionTarget?: string}) {
  const card = useRef<HTMLDivElement>(null);
  const adopting = useRef(false);
  useEffect(() => {
    if (!adopting.current || item.status === 'ready' || item.status === 'pending') return;
    adopting.current = false;
    if (document.activeElement === document.body) {
      const result = card.current;
      (result?.querySelector('button') ?? result)?.focus();
    }
  }, [item.status]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState('');
  const conversationId = chat.conversation?.id;
  const previousLesson = item.lessonId && item.lessonId !== lessonId ? item.lessonId : undefined;
  const previousTarget = previousLesson ? lessonName(previousLesson) : undefined;
  const uncertainTarget = previousLesson ? previousTarget : adoptionTarget;
  const adoptLabel = adoptionTarget && t('„{0}“ in die Stunde „{1}“ übernehmen', item.title, adoptionTarget);
  const ready = item.status === 'ready' && chat.connected && !!conversationId;
  const interactive = item.kind === 'interactive' || item.kind === 'worksheet';
  async function submit(adopt: boolean) {
    if (!ready || working || !chat.isCurrent(conversationId, chat.connectionId, adopt ? lessonId : undefined)) return;
    if (!adopt && preview) return setPreview('');
    setWorking(true);
    setError('');
    try {
      const body = {conversationId, artifactId: item.id};
      if (adopt) {
        adopting.current = true;
        await chatAction('artifact-adopt', {...body, lessonId}, chat.connectionId);
        chat.refresh();
        return;
      }
      const {type, data} = await chatAction<{type: string; data: string}>('artifact-preview', body, chat.connectionId);
      if (!/^audio\/(mpeg|mp4|aac|wav|ogg|webm|flac)$/.test(type)) throw Error();
      setPreview('data:' + type + ';base64,' + data);
    } catch {
      adopting.current = false;
      setError(adopt ? t('Übernahme nicht bestätigt. Prüfe zuerst die Zielstunde.') : t('Vorschau nicht verfügbar'));
      chat.refresh();
    }
    setWorking(false);
  }
  const pdf = item.kind === 'file' && !!item.pdf;
  const visual = (interactive || item.kind === 'image' || pdf) && (ready || item.status === 'confirmed');
  const {label, Icon} = kinds[item.kind];
  const warning = warningFor?.(item);
  const canListen = ready && item.kind === 'audio' && item.preview;
  return <div ref={card} tabIndex={-1} className="chat-result" data-visual={visual || undefined}>
    {ready && visual && <ChatImage title={item.title} id={item.id} connectionId={chat.connectionId}
      conversationId={conversationId} interactive={interactive} pdf={pdf} available={!!item.preview}/>}
    <div className="chat-result-title">
      {!visual && <Icon aria-hidden="true"/>}
      <span className="sr-only">{pdf ? 'PDF' : t(label)}{' '}</span><strong><bdi>{item.title}</bdi></strong>
    </div>
    {ready && (canListen || adoptLabel || item.kind === 'worksheet') && <div className="chat-result-actions">
      {canListen && <button className="action-button chat-result-listen" type="button" disabled={working}
        aria-expanded={!!preview} onClick={() => void submit(false)}>{preview ? t('Schließen') : t('Anhören')}</button>}
      {adoptLabel && <button type="button" className="action-button chat-result-adopt" disabled={working || chat.busy}
        title={adoptLabel} aria-label={adoptLabel} onClick={() => void submit(true)}>
        <FolderPlus aria-hidden="true"/><span>{t('Übernehmen')}</span>
      </button>}
      {item.kind === 'worksheet' && <AnswerKey title={item.title} id={item.id} connectionId={chat.connectionId}
        conversationId={conversationId}/>}
    </div>}
    {warning && <small>{warning}</small>}
    {ready && preview && <audio controls aria-label={item.title} src={preview}/>}
    {item.status === 'confirmed' && <>
      <span className="chat-result-status">{t('Übernommen')}{previousTarget && <> · <bdi>{previousTarget}</bdi></>}</span>
      {!!item.references?.length && <div className="chat-adopted-references">
        {item.references.map((ref, index) => <MaterialReference key={index} reference={ref} onOpen={onOpen} pdf={pdf}/>)}
      </div>}
    </>}
    {item.status === 'unavailable' && <span className="chat-result-status">{t('Ergebnis nicht verfügbar')}</span>}
    {item.status === 'pending' && <span className="chat-result-status" role="status">{t('Übernahme läuft…')}</span>}
    {item.status === 'uncertain' && <span className="chat-result-status" role="alert">{t('Übernahme unklar. Bitte prüfe die Stunde.')}{uncertainTarget && <bdi className="chat-result-status-target">{uncertainTarget}</bdi>}</span>}
    {error && <span className="chat-result-status" role="alert">{error}</span>}
  </div>;
}

export function ChatArtifacts({items, ...props}: Props & {items: ChatArtifact[]}) {
  const {chat, lessonId, lessonName} = props;
  const adoptionTarget = lessonId ? lessonName(lessonId) : undefined;
  const hasOffers = chat.connected && !!chat.conversation?.id && items.some(item => item.status === 'ready');
  return <div className="chat-artifacts">
    {hasOffers && <p className="chat-result-target">
      {adoptionTarget ? <><span>{t('Zielstunde')} ·</span>{' '}<bdi title={adoptionTarget}>{adoptionTarget}</bdi></> : t('Öffne zur Übernahme eine Stunde.')}
    </p>}
    <div className="chat-results">{items.map(item => <Result {...props} item={item} adoptionTarget={adoptionTarget}
      key={[chat.connectionId, chat.conversation?.id, item.id, item.status === 'unavailable'].join('/')}/>)}</div>
  </div>;
}
