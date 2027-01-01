import {referenceDrop} from './material-motion';
import {beginPanelSlide} from './panel-motion';
import {ChatMemory} from './ChatMemory';
import {RenameActions} from './RenameActions';
import {createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type DragEvent, type FormEvent, type MouseEvent, type PointerEvent, type RefObject} from 'react';
import {BoxSelect, Paperclip, Link2, Archive, ArrowLeft, ArrowUp, ChevronDown, ExternalLink, Bot, Maximize, Minimize, PanelLeft, PanelRightClose, Pencil, Plus, RotateCcw, Trash2, X} from 'lucide-react';
import {ChatConversationList} from './ChatConversationList';
import {t, useUiLocale} from './i18n';
import {navigateMenu} from './menu-navigation';
import {chatAction, chatWebSources, lessonChatMode, type Conversation, type DraftReference, type InputReference, type ChatDraft, type ActiveChatTurn, type ChatExchange, type ChatEffect, type ChatReference, isLegacyChatExchange, type ContextFile, type LessonChat} from './lesson-chat-client';
import {transcriptName, youtubeLink} from '../youtube-link.mjs';
import {ChatTranscript, draftVideo} from './ChatTranscript';
import {ChatDictation} from './ChatDictation';
import {ChatModelChoice} from './ChatModelChoice';
import {useChatSuggestion} from './useChatSuggestion';
import {ChatFilePreview, DraftFiles, useChatFiles} from './ChatFiles';
import {useChatInput} from './useChatInput';
import type {ExcalidrawImperativeAPI} from '@excalidraw/excalidraw/types';
import type {CanvasPort} from './canvas/canvas-port';
import {lessonMaterialDragMime, parseLessonMaterialDragPayload, lessonMaterialDisplayName, type LessonMaterial, lessonMaterialUsageLookup, lessonMaterialArchivePath, loadLessonMaterials, type LessonMaterialUsage} from './lesson-materials';
import {ChatCanvas, ChatImage, chatMaterialLoader, MaterialReference} from './ChatPreview';
import {ChatAudio} from './ChatAudio';
import {AgentRightsEntry, chatRecipient} from './AgentRightsDialog';
import {ChatSteering, ChatSteeringHistory, stoppingTask} from './ChatSteering';
import {ChatArtifacts, GeneratingMaterial} from './ChatArtifacts';
import {ChatTransfers, type ChatMaterialActions, type ChatResultSession} from './chat-material-transfer';
import {TurnQuestion, useQuestionReply} from './ChatQuestion';
import {chatMarkdown, observeChatTables} from './lesson-chat-markdown';
import {openExternalWebUrl} from './canvas/external-link';
import {ChatWorkspace, ChatSidePreview, ChatZoom, useChatZoom, type ChatSelection} from './ChatWorkspace';
import './lesson-chat.css';
import './chat-workspace.css';

const fileTypes = '.txt,.srt,.vtt,.md,.csv,.tsv,.json,.html,.css,.pdf,.png,.jpeg,.jpg,.webp,.wav,.mp3,.m4a,.mp4,.flac,.ogg,.opus,.oga,.webm,.aac';
export const lessonChatWidth = {min: 280, max: 520, default: 364};

const activityLabels = {
  boardRead: {step: 'Tafel lesen', running: 'Tafel wird gelesen …'},
  boardView: {step: 'Tafelbild prüfen', running: 'Tafelbild wird geprüft …'},
  boardEdit: {step: 'Tafel bearbeiten', running: 'Tafel wird bearbeitet …'},
  boardUndo: {step: 'Tafeländerung zurücknehmen', running: 'Änderung wird zurückgenommen …'},
  boardClip: {step: 'Clip vorbereiten', running: 'Clip wird vorbereitet …'},
  inspection: {step: 'Interaktives Material prüfen', running: 'HTML wird geprüft …'},
  image: {step: 'Bild erstellen', running: 'Bild wird erstellt …'},
  interactive: {step: 'Interaktives Material bereitstellen', running: 'HTML wird vorbereitet …'},
  read: {step: 'Material lesen', running: 'Material wird gelesen …'},
  worksheet: {step: 'Arbeitsblatt erstellen', running: 'Arbeitsblatt wird erstellt …'},
  revision: {step: 'Arbeitsblatt überarbeiten', running: 'Arbeitsblatt wird überarbeitet …'},
  proof: {step: 'Druckansicht prüfen', running: 'Druckansicht wird geprüft …'},
  offer: {step: 'Material bereitstellen', running: 'Material wird vorbereitet …'},
  archive: {step: 'Material ablegen', running: 'Material wird abgelegt …'},
  place: {step: 'Arbeitsblatt platzieren', running: 'Arbeitsblatt wird platziert …'},
};

function TurnProgress({turn}: {turn: ActiveChatTurn}) {
  const steps = turn.activities;
  const current = steps?.slice().reverse().find(step => step.status === 'running')?.kind;
  const fallback = turn.progress;
  // Brief proof calls belong to worksheet preparation. Show a separate
  // headline only for a sustained check. History always updates immediately.
  const worksheet = turn.previewKinds?.at(-1) === 'worksheet';
  const proof = worksheet && current === 'proof';
  const [longProof, setLongProof] = useState(false);
  useEffect(() => {
    if (!proof) return setLongProof(false);
    const timer = setTimeout(() => setLongProof(true), 1200);
    return () => clearTimeout(timer);
  }, [proof]);
  const last = steps?.at(-1);
  const preparing = worksheet && (last?.kind === 'worksheet' || last?.kind === 'proof');
  const idle = fallback === 'Auftrag läuft …' && turn.previewKinds?.length && last?.status !== 'failed'
    ? activityLabels[preparing ? 'worksheet' : 'offer'].running : fallback;
  // Fast reads can finish between two polls. Keep the last confirmed activity
  // legible during model generation, without implying a save or another change.
  const afterRead = !current && last?.status === 'ended' && fallback === 'Auftrag läuft …'
    && (last.kind === 'boardRead' || last.kind === 'boardView');
  const label = t(proof && !longProof ? activityLabels.worksheet.running : current ? activityLabels[current].running
    : afterRead ? 'Tafel gelesen · Auftrag läuft …' : idle);
  const progress = <span className="lesson-chat-progress" role="status" title={label}>{label}</span>;
  if (!steps?.length) return <div className="chat-activity">{progress}</div>;
  return <details className="chat-activity">
    <summary>
      {progress}
      <ChevronDown size={14} aria-hidden="true"/>
    </summary>
    <ul aria-label={t('Arbeitsschritte')}>{steps.map(({kind, status}, index) => <li key={index}>
      <span>{t(activityLabels[kind].step)}</span>
      <span>{t(status === 'running' ? 'Läuft' : status === 'failed' ? 'Fehlgeschlagen' : 'Beendet')}</span>
    </li>)}</ul>
  </details>;
}

const boardEffectLabels = new Map([
  ['canvas', 'Tafeländerung'],
  ['placement', 'Tafelplatzierung'],
  ['clip', 'Präsentationsausschnitt'],
  ['canvasUndo', 'Rücknahme'],
]);

type Source = ReturnType<typeof chatWebSources>[number];

function DraftRecovery({conflict, empty, disabled, retry}: {
  conflict: boolean; empty: boolean; disabled: boolean; retry(choice?: 'load' | 'replace'): void;
}) {
  return <div className="lesson-chat-error" role="alert">
    {conflict ? <>
      <p>{t('Der gespeicherte Entwurf hat sich geändert. Welche Fassung möchtest du behalten?')}</p>
      <button type="button" className="action-button" disabled={disabled} onClick={() => retry('load')}>
        {t('Gespeicherte Fassung laden')}
      </button>
      <button type="button" className="action-button" disabled={disabled} onClick={() => retry('replace')}>
        {empty ? t('Gespeicherten Entwurf löschen') : t('Mit meiner Fassung ersetzen')}
      </button>
    </> : <>
      <p>{t('Entwurf konnte nicht gespeichert werden.')}</p>
      <button type="button" className="action-button" disabled={disabled} onClick={() => retry()}>
        {t('Entwurf erneut speichern')}
      </button>
    </>}
  </div>;
}

function SourceLink({entry: {title, url}, card, showTitle}: {entry: Source; card?: string; showTitle?: boolean}) {
  return <a className={card ? 'chat-card-source' : undefined} href={url.href} target="_blank" rel="noopener noreferrer"
    title={title + ' · ' + url.href} aria-label={(card ? t('Quelle') + ' · ' + card : title) + ' · ' + url.host}>
    <ExternalLink size={13} aria-hidden="true"/>
    {card ? <strong><bdi>{card}</bdi></strong> : <>
      {showTitle && <bdi className="chat-link-title">{title}</bdi>}
      <bdi dir="ltr">{url.host}</bdi>
    </>}
  </a>;
}

function WebSources({entries}: {entries: Source[]}) {
  if (!entries.length) return null;
  const hosts = [...new Set(entries.map(({url}) => url.host))];
  const list = <ul className="lesson-chat-web-sources">{entries.map(entry =>
    <li key={entry.url.href}><SourceLink entry={entry} showTitle={entries.length > 1}/></li>)}</ul>;
  return entries.length === 1 ? list : <details className="chat-more-sources" onToggle={event => {
    const details = event.currentTarget;
    const scroller = details.closest('.lesson-chat-scroll');
    if (!details.open || !scroller) return;
    const bounds = details.getBoundingClientRect();
    const viewport = scroller.getBoundingClientRect();
    scroller.scrollTop += Math.max(0, Math.min(bounds.top - viewport.top, bounds.bottom - viewport.bottom));
  }}>
    <summary>{t('Quellen ({0})', entries.length)} <bdi dir="ltr">{hosts.join(' · ')}</bdi></summary>
    {list}
  </details>;
}

function replyContent(exchange: ChatExchange, showArtifacts: boolean) {
  const entries = chatWebSources(exchange.webSources);
  const items = showArtifacts ? exchange.artifacts ?? [] : [];
  const sourceLinks = new Map<string, React.ReactNode>();
  const gallery = new Set<string>();
  for (const entry of entries) {
    // Older conversations only stored the title. Never guess based on position.
    const candidates = entry.artifactId ? items.filter(item => item.id === entry.artifactId)
      : entries.filter(other => other.title === entry.title).length === 1
        ? items.filter(item => item.title === entry.title) : [];
    const [item] = candidates;
    if (candidates.length !== 1 || sourceLinks.has(item.id)
      || !(item.kind === 'image' || item.pdf) || !['ready','confirmed'].includes(item.status)) continue;
    sourceLinks.set(item.id, <SourceLink entry={entry} card={item.title}/>);
    gallery.add(entry.url.href);
  }
  const verified = new Set(entries.map(entry => entry.url.href));
  const {html, linked} = chatMarkdown(exchange.answer, verified, gallery);
  return {answerHtml:{__html:html}, sourceLinks, verified,
    remaining: entries.filter(({url}) => !gallery.has(url.href) && !linked.has(url.href))};
}

function speechWarning(effect?: ChatEffect) {
  if (effect?.kind !== 'media-speech' || effect.status !== 'confirmed') return;
  if (effect.transcriptCheck === 'review') return t('Der erkannte Text weicht ab. Bitte Aufnahme anhören.');
  if (effect.transcriptCheck === 'unavailable') return t('Der Textabgleich fehlt. Bitte Aufnahme anhören.');
}

type ReplyActions = {
  materialActions: ChatMaterialActions;
  mediaPreview?: {connectionId: string; conversationId: string};
  undoHintEffectId?: string; onOpen(ref: ChatReference): void;
  chat: ChatResultSession; lessonId?: string; lessonName(id: string): string | undefined;
};

const ResultActions = createContext<ReplyActions | undefined>(undefined);

const endTolerance = 2;

// During a line-break animation WebKit can deliver a wheel event but drop its
// scroll when the resize observer pins the next frame. Apply only the first
// upward pixel movement at the pinned end. All other scrolling stays native.
function bindReplyScroll(answer: HTMLElement, transition: Animation) {
  const history = answer.closest<HTMLElement>('.lesson-chat-scroll');
  const leaveEnd = (event: WheelEvent) => {
    if (!history || event.defaultPrevented || !event.cancelable || event.ctrlKey || event.shiftKey
      || event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || event.deltaY >= 0
      || Math.abs(event.deltaX) > Math.abs(event.deltaY) || history.scrollTop <= 0
      || history.scrollHeight - history.clientHeight - history.scrollTop > endTolerance) return;
    event.preventDefault();
    history.scrollBy(0, event.deltaY);
  };
  const stop = () => history?.removeEventListener('wheel', leaveEnd);
  history?.addEventListener('wheel', leaveEnd, {passive: false});
  transition.onfinish = stop;
  return stop;
}

// Draft edits leave past exchanges intact. Only results need live archive and connection state.
const ChatReply = memo(function ChatReply({exchange, anchor, progressTurn, sending}: {
  progressTurn?: ActiveChatTurn; sending?: boolean;
  exchange: ChatExchange; anchor?: string;
}) {
  useUiLocale();
  // Keep the text nodes stable when canvas actions or polling rerender the
  // panel. Replacing identical HTML invalidates the browser's scroll anchor.
  const complete = !exchange.interrupted && (exchange.status === 'completed' || (!exchange.status && !exchange.turnId));
  const showArtifacts = complete || exchange.status === 'interrupted';
  const previews = progressTurn?.previewKinds?.filter(kind => kind !== 'image' || !exchange.effects?.some(effect =>
    effect.kind === 'media-image' && effect.status === 'confirmed' && effect.previewAvailable !== false));
  const artifacts = showArtifacts ? exchange.artifacts ?? [] : [];
  const {answerHtml, sourceLinks, verified, remaining} = useMemo(() => replyContent(exchange, showArtifacts),
    [exchange.answer, exchange.webSources, exchange.artifacts, showArtifacts]);
  const [failedLink, setFailedLink] = useState(false);
  const answer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (answer.current) return observeChatTables(answer.current);
  }, [answerHtml.__html]);

  const row = useRef<HTMLLIElement>(null);
  const generating = !!previews?.length && !showArtifacts;
  const liveWidths = useRef<number[]>([]);
  useLayoutEffect(() => {
    const previous = liveWidths.current;
    liveWidths.current = [];
    if (!row.current || (!generating && !previous.length) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (generating) {
      // A panel may still be opening when the placeholders first mount.
      const tiles = Array.from(row.current.querySelectorAll('[data-generating] .chat-preview'));
      const observer = new ResizeObserver(entries => {
        for (const entry of entries) liveWidths.current[tiles.indexOf(entry.target)] = entry.contentRect.width;
      });
      tiles.forEach(tile => observer.observe(tile));
      return () => observer.disconnect();
    } else if (complete) {
      // The HTML viewport is only known at handoff. Keep the shared row
      // height and let the frame settle to its declared width.
      row.current.querySelectorAll<HTMLElement>('.chat-result-tile .chat-preview').forEach((tile, index) => {
        if (tile.dataset.reserved !== 'interactive' || !previous[index]) return;
        const {width, height} = tile.getBoundingClientRect();
        if (Math.abs(width - previous[index]) < 1) return;
        tile.animate({width: [previous[index] + 'px', width + 'px'], height: [height + 'px', height + 'px']},
          {duration: 180, easing: 'ease-out'});
      });
    }
  }, [generating, previews?.length, complete]);

  // Ease streamed line breaks and the switch from the interim note to the
  // final reply. Only the active material turn measures changed text. The
  // scroll observer follows the end unless the reader has scrolled away.
  const liveSize = useRef<{width: number; height: number} | null>(null);
  useLayoutEffect(() => {
    const node = answer.current;
    const previous = liveSize.current;
    liveSize.current = null;
    if (!node && generating) liveSize.current = {width: 0, height: 0};
    if (!node || (!generating && !(previous && complete && artifacts.length))
        || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const size = node.getBoundingClientRect();
    if (generating) liveSize.current = size;
    if (!previous || (previous.width && Math.abs(size.width - previous.width) > 1) || Math.abs(size.height - previous.height) < 1) return;
    const transition = node.animate([
      {height: previous.height + 'px', overflow: 'clip'},
      {height: size.height + 'px', overflow: 'clip'},
    ], {duration: 180, easing: 'ease-out'});
    const stop = bindReplyScroll(node, transition);
    return () => {
      stop();
      if (transition.playState === 'running') liveSize.current = node.getBoundingClientRect();
      transition.cancel();
    };
  }, [generating, answerHtml.__html, complete, artifacts.length]);

  function openSource(event: MouseEvent) {
    const link = event.target instanceof Element && event.target.closest('a');
    if (!link || !verified.has(link.href)) return;
    event.preventDefault();
    setFailedLink(false);
    void openExternalWebUrl(link.href).catch(() => {
      if ('__TAURI_INTERNALS__' in window) setFailedLink(true);
    });
  }
  return <li ref={row} className="lesson-chat-exchange" data-exchange={anchor} onClick={openSource}>
    <div data-ui="chat-question" className="lesson-chat-question">
      {exchange.inputReferences?.map((ref, index) =>
        <small key={index} className="chat-question-source"><Link2 size={13} aria-hidden="true"/>{referenceLabel(ref)}</small>)}
      {exchange.question}
      {(!complete || !!exchange.steering?.length || !!exchange.attachments?.length) &&
        <ChatSteeringHistory complete={complete} entries={exchange.steering} attachments={exchange.attachments} uploads={exchange.uploads}/>}
    </div>
    {exchange.answer && <div ref={answer} data-ui="chat-answer" className="lesson-chat-answer" dangerouslySetInnerHTML={answerHtml}/>}
    {(exchange.interrupted || exchange.status === 'interrupted') && <p className="lesson-chat-status">{t('Auftrag abgebrochen.')}</p>}
    {generating && <GeneratingMaterial previews={previews}/>}
    {sending && <div className="chat-activity" data-sending><span className="lesson-chat-progress" role="status">{t('Wird gesendet …')}</span></div>}
    {progressTurn && !showArtifacts && <TurnProgress turn={progressTurn}/>}
    {!!(exchange.artifacts?.length || exchange.effects?.length || exchange.references?.length) && <ChatResults exchange={exchange} complete={complete} artifacts={artifacts} sourceLinks={sourceLinks}/>}
    <WebSources entries={remaining}/>
    {failedLink && <small role="status">{t('Link konnte nicht geöffnet werden.')}</small>}
  </li>;
});

function ChatResults({exchange, complete, artifacts, sourceLinks}: {
  exchange: ChatExchange; complete: boolean;
  artifacts: NonNullable<ChatExchange['artifacts']>; sourceLinks: ReturnType<typeof replyContent>['sourceLinks'];
}) {
  const actions = useContext(ResultActions);
  if (!actions) return null;
  const {chat, mediaPreview, lessonId, lessonName, onOpen, undoHintEffectId, materialActions} = actions;
  const references = exchange.references ?? [];
  const materialReferences = [...references, ...artifacts.flatMap(item => item.references ?? [])];
  const effects = exchange.effects?.filter(effect => effect.status !== 'confirmed' || !effect.path
    || effect.kind === 'placement' || !materialReferences.some(reference => reference.kind === 'material'
      && reference.lessonId === effect.lessonId && reference.path === effect.path)) ?? [];
  // Once adopted, the archive reference replaces the private generation preview.
  const representedMedia = new Map(artifacts.flatMap(item => {
    const preview = chat.connected && chat.conversation?.id && (item.status === 'ready' || item.kind === 'audio') && item.preview;
    const archivedImage = item.kind === 'image' && item.status === 'confirmed'
      && item.references?.some(ref => ref.kind === 'material' && ref.path);
    return item.mediaEffectId && (preview || archivedImage) ? [[item.mediaEffectId, item.id] as const] : [];
  }));
  // A composed track has no one-to-one mediaEffectId. Keep the receipts in
  // the conversation, including their warnings, but present one listening result.
  const finalAudio = complete && (
    artifacts.find(item => item.kind === 'audio' && !item.mediaEffectId
      && ((item.preview && chat.connected) || item.status === 'confirmed'))
    ?? artifacts.find(item => item.hasAudio && item.status !== 'unavailable')
  );
  // Keep receipts for undo and warnings. Only actionable results need a second row.
  const visibleEffects = effects.filter(effect => {
    if (effect.status !== 'confirmed') return true;
    if (boardEffectLabels.has(effect.kind) || representedMedia.has(effect.id)) return false;
    if (effect.previewAvailable === false) return false;
    if (effect.kind === 'media-speech') return !finalAudio && exchange.status !== 'running';
    return effect.kind === 'media-image' || (effect.lessonId && effect.path);
  });
  const speechWarnings = finalAudio ? [...new Set(effects.filter(effect => !representedMedia.has(effect.id))
    .map(speechWarning).filter(Boolean))].join(' ') : undefined;
  return <>
    {!!artifacts.length && <ChatArtifacts sourceLinks={sourceLinks} {...materialActions} items={artifacts} warningFor={item =>
      item === finalAudio ? speechWarnings : item.mediaEffectId && representedMedia.get(item.mediaEffectId) === item.id
        ? speechWarning(effects.find(effect => effect.id === item.mediaEffectId)) : undefined} chat={chat} lessonId={lessonId} lessonName={lessonName} onOpen={onOpen}/>}
    {(!!visibleEffects.length || !!references.length) && <ul className={visibleEffects.length ? 'lesson-chat-effects' : 'lesson-chat-references'} aria-label={t('Teilergebnisse')}>
      {visibleEffects.map(effect => {
        const board = boardEffectLabels.get(effect.kind);
        if (board) return <li key={effect.id}>
          {t(effect.status === 'uncertain' ? 'Ausgang unklar: {0}' : 'In Arbeit: {0}', t(board))}
        </li>;
        const media = effect.kind === 'media-image' || effect.kind === 'media-speech';
        const title = effect.kind === 'media-image' ? t('Bild') : effect.kind === 'media-speech'
          ? (effect.index !== undefined && effect.count !== undefined ? t('Sprachabschnitt {0}/{1}', effect.index + 1, effect.count) : t('Sprachaufnahme'))
          : effect.title ?? effect.path ?? t('Archivaktion');
        const speech = effect.kind === 'media-speech';
        const warning = speechWarning(effect);
        if (media && effect.status === 'confirmed') return <li key={effect.id} className={speech ? 'chat-speech' : 'chat-generated-image'}>
          {speech && mediaPreview ? <ChatAudio key={mediaPreview.connectionId + '/' + mediaPreview.conversationId} title={title} id={effect.id} chat={chat} speech/>
            : (speech || !mediaPreview) && <span>{title}</span>}
          {warning && <small>{warning}</small>}
          {!speech && mediaPreview && <ChatImage key={mediaPreview.connectionId} title={title} id={effect.id} media {...mediaPreview}/>}
        </li>;
        if (media && effect.status === 'uncertain') return <li key={effect.id}>
          <span>{t('Ausgang unklar: {0}', title)}</span>
          <small>{t('Der Anbieter kann diese Anfrage berechnet haben.')}</small>
        </li>;
        return <li key={effect.id}>
          {effect.status === 'confirmed' && effect.lessonId && effect.path
            ? <MaterialReference onOpen={onOpen} reference={{
              kind: 'material', lessonId: effect.lessonId, path: effect.path, title: effect.title ?? effect.path,
            }}/>
            : <span>{t(effect.status === 'uncertain' ? 'Ausgang unklar: {0}' : 'In Arbeit: {0}', title)}</span>}
        </li>;
      })}
      {references.map(reference => <li key={JSON.stringify(reference)}>
        <MaterialReference reference={reference} onOpen={onOpen}/>
      </li>)}
    </ul>}
    {undoHintEffectId && effects.some(effect => effect.id === undoHintEffectId) && <p className="lesson-chat-undo-hint">
      {t('Solange die Tafel unverändert bleibt, kann ich den letzten Schritt zurücknehmen.')}
    </p>}
  </>;
}

// Messages are in vertical reading order. Reading every row's geometry on
// every scroll is costly when returning to the end of a long conversation.
function firstVisibleExchange(node: HTMLElement, top: number) {
  const rows = node.querySelectorAll<HTMLElement>('[data-exchange]');
  let low = 0, high = rows.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (rows[mid].getBoundingClientRect().bottom > top) high = mid;
    else low = mid + 1;
  }
  return rows[low];
}

function MessageInput({input, text, placeholder, editing, canSend, suggestion, onText, onTranscript, addFiles}: {
  input: ReturnType<typeof useChatInput>; text: string; placeholder: string; editing: boolean; canSend: boolean;
  suggestion: ReturnType<typeof useChatSuggestion>; onText(text: string): void; onTranscript(text: string): void;
  addFiles(files: File[]): void;
}) {
  return <textarea ref={input} rows={1} maxLength={2000} value={text} readOnly={!editing}
    onPaste={event => {
      if (!editing) return;
      const pasted = event.clipboardData.getData('text/plain');
      if (pasted.length + text.length > 2000 && /^(?:WEBVTT|(?:\d+:)?\d{1,2}:\d{2}\b)/m.test(pasted)) {
        event.preventDefault();
        onTranscript(pasted);
        return;
      }
      const image = (type: string) => /^image\/(png|jpeg|webp)$/.test(type);
      const files = [...event.clipboardData.files].filter(file => image(file.type));
      if (!files.length) {
        for (const item of event.clipboardData.items) {
          if (item.kind !== 'file' || !image(item.type)) continue;
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      }
      if (!files.length) return;
      event.preventDefault();
      void addFiles(files);
    }}
    aria-label={t('Nachricht')} placeholder={placeholder}
    aria-description={suggestion.text ? t('Vorschlag mit Enter übernehmen') : undefined}
    data-suggestion={suggestion.text ? 'true' : undefined}
    onChange={event => onText(event.target.value)}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape' && suggestion.text) {
        event.stopPropagation();
        suggestion.dismiss();
        return;
      }
      if (event.key !== 'Enter' || event.shiftKey) return;
      event.preventDefault();
      if (event.repeat) return;
      if (suggestion.text && !event.currentTarget.value) {
        onText(suggestion.text);
        suggestion.dismiss();
        return;
      }
      if (canSend) event.currentTarget.form?.requestSubmit();
    }}/>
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

const noLiveText = {subscribe: () => () => {}, getSnapshot: () => undefined};

function turnPresentation(chat: LessonChat, stoppingKey: string | undefined) {
  const {running, activeTurn: active} = chat;
  const conversationId = chat.conversation?.id;
  const request = active?.pending;
  const requestId = (running && 'pending' in running ? running.pending?.id : undefined)
    ?? running?.pendingRequestId ?? running?.pendingApprovalId;
  const requestKey = JSON.stringify([chat.connectionId, running?.conversationId, running?.id, requestId]);
  const otherTurn = !!running && running.conversationId !== conversationId;
  const runningKey = running && JSON.stringify([chat.connectionId, running.id]);
  const stopping = !!runningKey && (runningKey === stoppingKey || active?.progress === stoppingTask);
  const progressTurn = chat.connected && !requestId && !stopping ? active : undefined;
  // One keyed list preserves the live reply when its first saved snapshot
  // arrives together with the final answer.
  const exchanges: readonly ChatExchange[] = active && !chat.messages.some(message => message.turnId === active.id)
    ? [...chat.messages, {turnId: active.id, question: active.question, answer: active.answer,
        attachments: active.attachments, status: 'running', steering: active.steering}]
    : chat.sending ? [...chat.messages, {question: chat.sending.question, turnId: chat.sending.turnId, answer: ''}] : chat.messages;
  const runningLabel = stopping ? stoppingTask : requestId ? 'Antwort nötig' : 'Auftrag läuft …';
  return {request, requestId, requestKey, otherTurn, runningKey, stopping, progressTurn, exchanges, runningLabel};
}

// DOM observers and reference lookups can outlive a lesson. Keep their
// callbacks outside the panel render scope, which also holds editor actions.
type ReadingPosition = {top: number; anchor?: string; offset: number; end: boolean};

function restoreReadingPosition(node: HTMLElement, position: ReadingPosition) {
  const anchor = node.querySelector<HTMLElement>(`[data-exchange="${CSS.escape(position.anchor ?? '')}"]`);
  node.scrollTop = anchor
    ? node.scrollTop + anchor.getBoundingClientRect().top - node.getBoundingClientRect().top + position.offset
    : position.top;
}

type ScrollLayout = {height: number; viewport: number};

function ConversationLoading() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 120);
    return () => clearTimeout(timer);
  }, []);
  return <div className="lesson-chat-loading" role="status">{visible && t('Chat lädt …')}</div>;
}

function observeConversationLayout(node: HTMLElement, messages: Element,
  positions: Map<string, ReadingPosition>, id: string,
  scrollLayout: RefObject<ScrollLayout | null>, followEnd: RefObject<boolean>) {
  const keepPosition = () => {
    const height = node.scrollHeight;
    scrollLayout.current = {height, viewport: node.clientHeight};
    // An action can move focus to its replacement inside the history
    // (for example an adopted worksheet). Keep that target in view.
    if (followEnd.current) node.scrollTop = height;
    else if (!node.contains(document.activeElement)) {
      const position = positions.get(id);
      if (position?.anchor) restoreReadingPosition(node, position);
    }
  };
  // WebKit can clamp scrollTop while replacing the pending tiles even
  // when the final row has the same height. Re-pin before that scroll
  // event can be mistaken for a manual scroll at the end of a turn.
  // On reveal the first ResizeObserver delivery pins the end before paint.
  if (scrollLayout.current || !followEnd.current) keepPosition();
  // Observe actual layout changes, including toolbar reflow and late previews.
  // State polling alone must never move the conversation.
  const observer = new ResizeObserver(keepPosition);
  observer.observe(node);
  observer.observe(messages);
  return () => observer.disconnect();
}

function observeRequestStart(root: HTMLElement, start: HTMLElement, id: string,
  setVisibleRequest: (id: string | undefined) => void) {
  const bounds = root.getBoundingClientRect();
  const target = start.getBoundingClientRect();
  setVisibleRequest(target.top >= bounds.top && target.bottom <= bounds.bottom ? id : undefined);
  const observer = new IntersectionObserver(([entry]) => {
    setVisibleRequest(entry.intersectionRatio === 1 ? id : undefined);
  }, {root, threshold: 1});
  observer.observe(start);
  return () => observer.disconnect();
}

function useReferenceLookup(conversationId?: string, connectionId?: string) {
  const lookup = useRef<AbortController | null>(null);
  useEffect(() => () => lookup.current?.abort(), [conversationId, connectionId]);
  return lookup;
}

type SelectionSource = {port: CanvasPort; api: ExcalidrawImperativeAPI};

function referenceLabel(ref: InputReference) {
  return ref.kind === 'material' ? ref.title : t('Tafelauswahl ({0})', ref.elementIds.length);
}

function SelectionAction({source, lessonId, add, fail}: {
  source: SelectionSource; lessonId: string; add(ref: DraftReference): void; fail(reason: unknown): void;
}) {
  const {api, port} = source;
  const [selected, setSelected] = useState(false);
  useEffect(() => {
    const update = () => setSelected(Object.values(api.getAppState().selectedElementIds).some(Boolean));
    update();
    return api.onChange(update);
  }, [api]);
  if (!selected) return null;
  return <button type="button" className="action-button chat-add-selection" onClick={() => {
    const {revision, selectedIds} = port.inspectAgentCanvas();
    if (!selectedIds.length || selectedIds.length > 100) return fail(Error(t('Wähle 1 bis 100 Tafelobjekte aus.')));
    add({kind: 'selection', lessonId, revision, elementIds: selectedIds});
  }}><BoxSelect size={16} aria-hidden="true"/>{t('Tafelauswahl hinzufügen')}</button>;
}

export function LessonChatPanel({chat, pickedMaterial, selectionSource, canvasUsage, materialRevision, lessonId, lessonName, open, width, onResize, onOpenChange, workspace, onWorkspaceChange, onFollow, onAgentRights, materialActions}: {
  pickedMaterial?: RefObject<LessonMaterial | undefined>;
  selectionSource?: SelectionSource;
  canvasUsage?: LessonMaterialUsage;
  materialRevision?: number;
  materialActions: ChatMaterialActions;
  chat: LessonChat; lessonId?: string; lessonName(id: string): string | undefined; open: boolean; workspace: boolean; width: number;
  onAgentRights(trigger: HTMLButtonElement): void;
  onOpenChange(open: boolean): void; onWorkspaceChange(workspace: boolean): void; onResize(value: number): void; onFollow(reference: ChatReference, signal: AbortSignal): Promise<void>;
}) {
  // Keep old lesson reads shared while the new editor has no active scene.
  // Active previews refresh independently when their archive revision changes.
  const loadOther = useMemo(chatMaterialLoader, [chat.connectionId, chat.conversation?.id]);
  const load = useMemo(chatMaterialLoader, [loadOther, lessonId, materialRevision]);
  const canvas = useMemo(() => ({
    load, loadOther,
    active: lessonId && canvasUsage ? {lessonId, lookup: lessonMaterialUsageLookup(canvasUsage)} : undefined,
  }), [lessonId, canvasUsage, load, loadOther]);
  const [overview, setOverview] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const historyButton = useRef<HTMLButtonElement>(null);
  const collapseButton = useRef<HTMLButtonElement>(null);
  const workspaceButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLElement>(null);
  const focusNext = useRef<'edge' | 'history' | 'pointer-edge' | 'pointer-history' | 'workspace' | 'back' | 'list'>(undefined);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [rename, setRename] = useState<{id: string; revision: number; title: string; row?: boolean}>();
  const [transcript, setTranscript] = useState<string>();
  const [contextView, setContextView] = useState<'legacy' | 'files'>();
  const contextClose = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { if (contextView) contextClose.current?.focus(); }, [contextView]);
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const conversationTitle = useRef<HTMLHeadingElement>(null);
  const [dragging, setDragging] = useState<'reference' | 'file'>();
  const lastReference = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!dragging) return;
    const reset = () => setDragging(undefined);
    document.addEventListener('dragend', reset, true);
    return () => document.removeEventListener('dragend', reset, true);
  }, [dragging]);
  const fileInput = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const scrollPositions = useRef(new Map<string, ReadingPosition>());
  const followEnd = useRef(true);
  const scrollLayout = useRef<ScrollLayout | null>(null);
  const requestCard = useRef<HTMLDivElement>(null);
  const requestStart = useRef<HTMLSpanElement>(null);
  const [visibleRequest, setVisibleRequest] = useState<string>();
  const requestJump = useRef<{id: string; connectionId?: string}>(undefined);
  const stopAttempt = useRef<string>(undefined);
  const [stoppingKey, setStoppingKey] = useState<string>();
  const {conversation, running, activeTurn: active} = chat;
  const answerSource = chat.answerSource ?? noLiveText;
  const liveAnswer = useSyncExternalStore(answerSource.subscribe, answerSource.getSnapshot);
  const draft = useSyncExternalStore(chat.subscribeDraft, chat.readDraft);
  const conversationId = conversation?.id;
  const zoom = useChatZoom();
  const [collapsed, setCollapsed] = useState(false);
  const [selection, select] = useState<ChatSelection>();
  useLayoutEffect(() => { select(undefined); }, [workspace, open, conversationId, conversation?.status, chat.connectionId, chat.connected, lessonId]);
  function closePreview() {
    selection?.trigger.focus({preventScroll: true});
    select(undefined);
  }
  const workspaceLesson = workspace && lessonId ? lessonName(lessonId) : undefined;
  const showList = workspace ? !collapsed : overview;
  const conversationLayout = !overview || workspace;
  const showConversation = open && conversationLayout;
  const {request, requestId, requestKey, otherTurn, runningKey, stopping, progressTurn, exchanges, runningLabel}
    = turnPresentation(chat, stoppingKey);
  // Board and sidebar renders can change result actions without rebuilding
  // the message list or re-rendering the surrounding Markdown replies.
  const sendingId = chat.sending?.turnId;
  const replies = useMemo(() => exchanges.map((exchange, index) => <ChatReply key={conversationId + ':' + (exchange.turnId ?? index)}
    sending={!!sendingId && exchange.turnId === sendingId}
    progressTurn={exchange.turnId === progressTurn?.id ? progressTurn : undefined}
    anchor={exchange.turnId ?? String(index)}
    exchange={exchange.turnId === active?.id && active ? {...exchange, answer: liveAnswer ?? active.answer, steering: active.steering ?? exchange.steering} : exchange}/>), [exchanges, conversationId, sendingId, progressTurn, active, liveAnswer]);
  const reply = useQuestionReply(requestKey);
  const requestIsVisible = !!request && visibleRequest === request.id;
  const errorKey = conversationId ?? '';
  const draftReady = conversation?.status === 'active' && chat.pending !== conversationId && !chat.changing;
  const editing = draftReady && !draft.clientTurnId;
  const videoUrl = useMemo(() => draftVideo(draft.text), [draft.text]);
  const fileCount = draft.attachments.length + draft.saved.length;
  const refs = draft.inputReferences ?? [];
  const blockedSelection = refs.some(ref => ref.kind === 'selection' && ref.lessonId !== lessonId);
  const blockedMaterial = !chat.collection && refs.some(ref => ref.kind === 'material' && ref.lessonId !== lessonId);
  const files = useChatFiles(chat, draft, lessonId, editing, showConversation && contextView === 'files', clearError, fail);
  const {reading, addFiles} = files;
  const contextBound = draft.saved.length > 0;
  const legacyExchanges = useMemo(() => editing && chat.connected
    ? chat.messages.flatMap((exchange, index) => isLegacyChatExchange(exchange) ? [{exchange, index}] : [])
    : [], [editing, chat.connected, chat.messages]);
  const recallSize = chat.recall.reduce((length, index) => {
    const exchange = chat.messages[index];
    return length + (exchange ? exchange.question.length + exchange.answer.length : 0);
  }, 0);
  const composerReady = draftReady && chat.connected && !chat.switchingModel && !chat.draftError && !reading;
  const [teamSelected, setTeamSelected] = useState(false);
  useLayoutEffect(() => { setTeamSelected(false); }, [conversationId, lessonId, chat.connectionId, draft.clientTurnId]);
  const canTeam = chat.connected && (lessonChatMode === 'personal' || lessonChatMode === 'chatgpt') && !chat.practiceModels;
  const teamwork = canTeam && (draft.clientTurnId ? chat.retryTeamwork : teamSelected);
  const suggestion = useChatSuggestion(
    JSON.stringify([conversationId, lessonId, chat.connectionId, chat.status?.model, chat.workMode, chat.collection]),
    showConversation && !teamwork && chat.suggestions && composerReady && !draft.clientTurnId && !draft.text && !fileCount && !refs.length && !chat.recall.length,
    !chat.busy && !chat.pending && !running, chat.suggestionTurnId, conversationId, chat.connectionId);
  // The guide owns this read-only display value. It never enters the draft or send path.
  const source = chat.practicePrompt ?? noLiveText;
  const prompt = useSyncExternalStore(source.subscribe, source.getSnapshot);
  const showComposer = !!chat.practiceModels || prompt !== undefined || (conversation?.status === 'active' && !active && !chat.sending);
  const placeholder = teamwork ? t('Beschreibe, was deine Subagenten tun sollen …') : suggestion.text || t('Nachricht …');
  const input = useChatInput(prompt ?? (draft.text || placeholder), showComposer, workspace ? zoom.size : undefined);
  const hasRights = chat.collection !== undefined || chat.workMode !== undefined || chat.status?.phase === 'unavailable';
  const attach = () => fileInput.current?.click();
  const canSend = !blockedSelection && !blockedMaterial && composerReady && !chat.busy && !chat.pending && !!draft.text.trim() && recallSize <= 16000
    && (!contextBound || (!!lessonId && draft.contextLessonId === lessonId));
  const undoHintEffectId = chat.workMode && chat.workMode !== 'draft' && !chat.workModeError
    ? chat.undoEffectId : undefined;
  // Canvas tool changes recreate the app's chat callbacks. Invalidate past results
  // only for visible data changes and route events to the latest committed handlers.
  const {connected, connectionId, busy, isCurrent} = chat;
  const replyHandlers = useRef({materialActions, openReference, isCurrent});
  useLayoutEffect(() => { replyHandlers.current = {materialActions, openReference, isCurrent}; });
  const replyActions = useMemo<ReplyActions>(() => ({
    materialActions: {
      onDrag: offer => replyHandlers.current.materialActions.onDrag(offer),
      onPlace: offer => replyHandlers.current.materialActions.onPlace(offer),
    },
    chat: {connected, connectionId, busy, conversation, isCurrent: (...args) => replyHandlers.current.isCurrent(...args)},
    lessonId, lessonName, undoHintEffectId,
    mediaPreview: connected && connectionId && conversationId ? {connectionId, conversationId} : undefined,
    onOpen: reference => void replyHandlers.current.openReference(reference),
  }), [connected, connectionId, busy, conversation, conversationId, lessonId, lessonName, undoHintEffectId]);
  const transfers = useMemo(() => ({
    actions: replyActions.materialActions, chat: replyActions.chat, lessonId,
  }), [replyActions, lessonId]);
  const saved = chat.context;
  const manageable = (item: Conversation) => !chat.changing && chat.running?.conversationId !== item.id
    && chat.canManageDraft(item.id);
  const canManage = conversation && manageable(conversation);
  function addReference(ref: DraftReference) {
    const next = refs.filter(entry => entry.lessonId !== ref.lessonId || entry.kind !== ref.kind ||
      (entry.kind === 'material' && ref.kind === 'material' && entry.path !== ref.path));
    if (next.length >= 8) {
      fail(Error(t('Wähle bis zu acht Verweise pro Nachricht.')));
      return false;
    }
    clearError();
    edit({inputReferences: [...next, ref]});
    input.current?.focus({preventScroll: true});
    return true;
  }
  const edit = (patch: Partial<ChatDraft>) => {
    if (conversationId) chat.editDraft(conversationId, () => patch);
  };

  useLayoutEffect(() => {
    setTranscript(undefined);
    setContextView(undefined);
    setMenuOpen(false);
  }, [conversationId, chat.connectionId]);
  // A status change supersedes the revision captured by the rename form.
  useLayoutEffect(() => setRename(undefined), [conversationId, chat.connectionId, conversation?.status]);
  useLayoutEffect(() => {
    if (menuOpen) menu.current?.querySelector<HTMLButtonElement>('.lesson-chat-menu button:not(:disabled)')?.focus();
  }, [menuOpen]);
  useEffect(() => {
    if (!menuOpen) return;
    const closeOutside = (event: Event) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [menuOpen]);
  useLayoutEffect(() => {
    const node = scroll.current;
    if (!node || !showConversation || !conversationId) {
      scrollLayout.current = null;
      return;
    }
    const position = scrollPositions.current.get(conversationId);
    followEnd.current = position?.end ?? true;
    if (followEnd.current) {
      if (request || scrollLayout.current) node.scrollTop = node.scrollHeight;
    } else if (position) {
      restoreReadingPosition(node, position);
    }
  }, [showConversation, conversationId, workspace, zoom.size, collapsed, !!selection]);
  useLayoutEffect(() => {
    const node = scroll.current;
    const messages = node?.querySelector('.lesson-chat-messages');
    // Only live conversations have a pinned end. A practice example starts at its question.
    if (!conversationId || !showConversation || request || !node || !messages) return;
    return observeConversationLayout(node, messages, scrollPositions.current, conversationId, scrollLayout, followEnd);
  }, [showConversation, conversationId, workspace, request?.id, active?.id]);
  useLayoutEffect(() => {
    const root = scroll.current;
    const start = requestStart.current;
    if (!showConversation || !request || !root || !start) {
      setVisibleRequest(undefined);
      return;
    }
    return observeRequestStart(root, start, request.id, setVisibleRequest);
  }, [showConversation, request?.id]);

  function focusRequest() {
    const root = scroll.current;
    const card = requestCard.current;
    if (!root || !card) return;
    card.focus({preventScroll: true});
    root.scrollTop += card.getBoundingClientRect().top - root.getBoundingClientRect().top - 8;
  }

  useLayoutEffect(() => {
    const jump = requestJump.current;
    if (!jump) return;
    if (jump.connectionId !== chat.connectionId || jump.id !== requestId) {
      requestJump.current = undefined;
    } else if (showConversation && request) {
      const frame = requestAnimationFrame(() => {
        if (requestJump.current !== jump) return;
        requestJump.current = undefined;
        focusRequest();
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [chat.connectionId, requestId, request?.id, showConversation]);

  useLayoutEffect(() => {
    const target = focusNext.current;
    focusNext.current = undefined;
    if (target === 'pointer-edge' || target === 'pointer-history') {
      // Share the slide's first layout. Keyboard and Escape still move focus
      // synchronously. A later interaction or reversal owns its own focus.
      const previous = document.activeElement;
      const frame = requestAnimationFrame(() => {
        if (document.activeElement !== previous && document.activeElement !== document.body) return;
        const button = target === 'pointer-edge' ? toggle.current : historyButton.current ?? collapseButton.current;
        button?.focus({preventScroll: true});
      });
      return () => cancelAnimationFrame(frame);
    }
    if (target === 'edge') toggle.current?.focus({preventScroll: true});
    if (target === 'history') (historyButton.current ?? collapseButton.current)?.focus({preventScroll: true});
    if (target === 'workspace') workspaceButton.current?.focus();
    if (target === 'back') backButton.current?.focus();
    if (target === 'list') {
      const current = list.current?.querySelector<HTMLElement>('[aria-current="true"]');
      if (current?.getClientRects().length) current.focus();
      else list.current?.focus({preventScroll: true});
    }
  }, [open, overview, workspace]);
  useLayoutEffect(() => { if (!open || !showList) setRename(value => value?.row ? undefined : value); }, [open, showList]);

  function showOverview(show: boolean) {
    focusNext.current = show ? 'list' : 'history';
    setOverview(show);
  }

  function showWorkspace(show: boolean) {
    focusNext.current = show ? 'back' : 'workspace';
    onWorkspaceChange(show);
  }

  function showPanel(show: boolean, pointer = false) {
    focusNext.current = show
      ? overview ? 'list' : pointer ? 'pointer-history' : 'history'
      : pointer ? 'pointer-edge' : 'edge';
    beginPanelSlide(panel.current, 'lesson-chat');
    onOpenChange(show);
  }

  function clearError() { setErrors(current => ({...current, [errorKey]: ''})); }
  function fail(reason: unknown) { setErrors(current => ({...current, [errorKey]: (reason as Error).message})); }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSend || files.isReading()) return;
    clearError();
    files.close();
    followEnd.current = true;
    suggestion.dismiss();
    try {
      const turnId = await chat.send(teamwork);
      if (turnId && chat.isCurrent(conversationId, chat.connectionId, lessonId)) suggestion.request(turnId);
    }
    catch (reason) { fail(reason); }
  }

  async function action(name: string, value: object) {
    clearError();
    try { await chatAction(name, value, chat.connectionId); chat.refresh(); }
    catch (reason) { fail(reason); throw reason; }
  }

  const lookup = useReferenceLookup(conversationId, chat.connectionId);

  async function openReference(reference: ChatReference) {
    lookup.current?.abort();
    const controller = new AbortController();
    lookup.current = controller;
    const {signal} = controller;
    clearError();
    try {
      // A hosted transcript can only point to the current synthetic lesson.
      // Resolve its public material locally without contacting the chat service.
      if (import.meta.env.MODE === 'static-preview') {
        if (reference.kind !== 'material' || reference.lessonId !== lessonId) return;
        const {basis, materials} = await loadLessonMaterials(lessonId, signal);
        if (signal.aborted || !materials.some(item => item.path === reference.path)) return;
        await onFollow({...reference, archivePath: lessonMaterialArchivePath(basis.archivePath, reference.path)}, signal);
        if (!signal.aborted) {
          if (workspace) showWorkspace(false);
          showPanel(false);
        }
        return;
      }
      const current = await chatAction<ChatReference>('reference', reference, chat.connectionId, signal);
      // Following the reference may itself switch lessons. Check the source only before navigation.
      if (signal.aborted || !chat.isCurrent(conversationId, chat.connectionId, lessonId)) return;
      await onFollow(current, signal);
      if (!signal.aborted && chat.isCurrent(conversationId, chat.connectionId) && panel.current?.dataset.workspace) showWorkspace(false);
    } catch (reason) {
      if (!signal.aborted) fail(reason);
    } finally {
      if (lookup.current === controller) lookup.current = null;
    }
  }

  function attachSaved(file: ContextFile) {
    if (draft.attachments.length + draft.saved.length >= 4) return fail(Error(t('Wähle bis zu vier Kontextdateien pro Nachricht.')));
    edit({saved: [...draft.saved, file.id], contextLessonId: lessonId});
  }

  function stop(turn: ActiveChatTurn) {
    if (!runningKey || stopping || stopAttempt.current === runningKey) return;
    stopAttempt.current = runningKey;
    setStoppingKey(runningKey);
    void action('interrupt', {conversationId: turn.conversationId, turnId: turn.id}).catch(() => {
      if (stopAttempt.current === runningKey) stopAttempt.current = undefined;
      setStoppingKey(previous => previous === runningKey ? undefined : previous);
    });
  }

  function openRunningTurn() {
    if (!running || chat.changing) return;
    if (!otherTurn) {
      focusRequest();
      return;
    }
    const jump = requestId ? {id: requestId, connectionId: chat.connectionId} : undefined;
    requestJump.current = jump;
    clearError();
    void chat.changeConversation({op: 'select', conversationId: running.conversationId}).catch(reason => {
      if (requestJump.current === jump) requestJump.current = undefined;
      fail(reason);
    });
  }

  function change(change: Parameters<LessonChat['changeConversation']>[0], openConversation = false) {
    clearError();
    if (change.op === 'select') requestJump.current = undefined;
    void chat.changeConversation(change).then(() => {
      if (openConversation && !chat.selecting && overview && !workspace) showOverview(false);
    }, fail);
  }

  function closeMenu() {
    setMenuOpen(false);
    menuButton.current?.focus();
  }

  function closeRename() {
    setRename(undefined);
    if (!rename?.row) menuButton.current?.focus();
    else requestAnimationFrame(() => {
      // A new interaction (e.g. Shift+F10) may already own the focus.
      if (document.activeElement === document.body) list.current?.querySelector<HTMLElement>(
        '[data-conversation-id="' + CSS.escape(rename.id) + '"]')?.focus({preventScroll: true});
    });
  }

  function renameForm(item: Conversation) {
    if (!rename || item.id !== rename.id) return null;
    return <form className="lesson-chat-rename" onSubmit={event => {
      event.preventDefault();
      if (!manageable(item) || !rename.title.trim()) return;
      clearError();
      void chat.changeConversation({op: 'rename', conversationId: item.id, revision: rename.revision, title: rename.title.trim()})
        .then(() => { if (chat.isCurrent(conversationId, chat.connectionId)) closeRename(); }, fail);
    }} onKeyDown={event => {
      if (event.key !== 'Escape' || menuOpen) return;
      event.stopPropagation();
      closeRename();
    }}>
      <input aria-label={t('Gesprächstitel')} value={rename.title} required autoFocus readOnly={chat.changing}
        onChange={event => setRename({...rename, title: event.target.value})}/>
      <RenameActions disabled={!manageable(item) || !rename.title.trim()} onCancel={closeRename}/>
    </form>;
  }

  function manage(op: 'archive' | 'restore' | 'trash' | 'purge', row?: Conversation) {
    const item = row ?? conversation;
    if (!item || !manageable(item)) return;
    if (!row) closeMenu();
    const confirmed = op === 'purge' && window.confirm(t('„{0}“ endgültig löschen?', item.title));
    if (op === 'purge' && !confirmed) return;
    if (row) list.current?.focus({preventScroll: true});
    else if (op === 'purge') conversationTitle.current?.focus();
    change({op, conversationId: item.id, revision: item.revision, confirmed});
  }

  const editedRow = rename?.row && chat.conversations.find(item => item.id === rename.id && item.status !== 'trash');
  const showMemory = chat.connected && chat.status?.memoryEnabled !== undefined;
  const compactHeader = conversationLayout && !!conversation && !workspace && width < (showMemory ? 378 : 330);
  const newChat = import.meta.env.MODE !== 'static-preview' && <button type="button" className={compactHeader ? 'action-button' : 'action-button icon-only'}
    aria-label={t('Neues Gespräch')} title={t('Neues Gespräch')}
    disabled={chat.changing || !chat.status || chat.status.phase === 'disabled' || chat.status.phase === 'unavailable'}
    onClick={() => {
      if (compactHeader) closeMenu();
      change({op: 'create'}, true);
    }}>
    <Plus size={21} aria-hidden="true"/>{compactHeader && t('Neues Gespräch')}
  </button>;

  function acceptDrag(event: DragEvent<HTMLElement>) {
    if (showConversation && showComposer && editing && (event.dataTransfer.types.includes('Files')
      || (pickedMaterial?.current && event.dataTransfer.types.includes(lessonMaterialDragMime)))) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setDragging(event.dataTransfer.types.includes(lessonMaterialDragMime) ? 'reference' : 'file');
    }
  }

  return <ChatTransfers.Provider value={transfers}><aside ref={panel} data-ui="assistant" className="lesson-chat-panel" aria-label={t('Unterrichtsassistent')} data-open={open}
    style={workspace ? {'--chat-font-size': zoom.size + 'px'} as CSSProperties : undefined}
    data-workspace={workspace || undefined} role={workspace ? 'dialog' : undefined} aria-modal={workspace || undefined}
    data-dragging={dragging} onDragEnter={acceptDrag} onDragOver={acceptDrag} onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(undefined);
    }} onDrop={event => {
      setDragging(undefined);
      if (!showConversation || !showComposer || !editing) return;
      if (event.dataTransfer.types.includes(lessonMaterialDragMime)) {
        event.preventDefault();
        const payload = parseLessonMaterialDragPayload(event.dataTransfer.getData(lessonMaterialDragMime));
        const material = pickedMaterial?.current;
        if (!material || !lessonId || payload?.lessonId !== lessonId || payload.material.path !== material.path
          || !payload.archiveMaterialPath) {
          referenceDrop(event.nativeEvent);
          return fail(Error(t('Ziehe das Material erneut aus der Ablage.')));
        }
        const accepted = addReference({kind: 'material', lessonId, path: material.path, title: lessonMaterialDisplayName(material),
          archivePath: payload.archiveMaterialPath, modifiedAt: material.modifiedAt, size: material.size});
        referenceDrop(event.nativeEvent, accepted ? () => lastReference.current : undefined);
        return;
      }
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      void addFiles(event.dataTransfer.files);
    }} onKeyDown={event => {
      if (!open || event.defaultPrevented) return;
      // A focused transfer button owns activation even with a selected canvas object.
      if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof HTMLButtonElement) {
        event.stopPropagation();
        return;
      }
      if (workspace) zoom.handleKey(event);
      if (workspace && event.key === 'Tab') {
        const controls = [...(panel.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), textarea, input:not(:disabled), select:not(:disabled), a[href], summary, .chat-side video, .chat-side iframe, [tabindex="0"]',
        ) ?? [])].filter(item => item.getClientRects().length > 0);
        const first = controls[0];
        const last = controls.at(-1);
        if (event.shiftKey ? event.target === first : event.target === last) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      if (menuOpen) {
        closeMenu();
        return;
      }
      if (contextView) {
        setContextView(undefined);
        menuButton.current?.focus();
        return;
      }
      const details = (event.target as HTMLElement).closest<HTMLDetailsElement>('details[open]');
      if (details) {
        details.open = false;
        details.querySelector('summary')?.focus();
      } else if (selection) closePreview();
      else if (workspace) showWorkspace(false);
      else if (overview) showOverview(false);
      else showPanel(false);
    }}>
    {open && !workspace && <ResizeChat width={width} onResize={onResize}/>}
    <button className="lesson-chat-edge" ref={toggle} type="button" inert={open}
      aria-label={t('Assistent öffnen')} title={t('Assistent öffnen')}
      aria-expanded={open} aria-controls="lesson-chat-panel" onClick={event => showPanel(true, event.detail > 0)}>
      <Bot size={17} aria-hidden="true"/><span>{t('Unterrichtsassistent')}</span>
      {chat.running && <small role="status">{t(runningLabel)}</small>}
    </button>
    <div id="lesson-chat-panel" className="lesson-chat-content" inert={!open}>
      <header className="lesson-chat-header">
        {workspace && <button type="button" className="action-button icon-only" aria-controls="lesson-chat-overview"
          aria-label={t('Gesprächsliste')} title={t('Gesprächsliste')} aria-expanded={showList}
          onClick={() => setCollapsed(!collapsed)}><PanelLeft size={19}/></button>}
        {conversationLayout && (conversation || (!workspace && chat.conversations.length > 0)) ? <div className="lesson-chat-conversation-heading">
          {!workspace && chat.status?.phase !== 'disabled' && <button ref={historyButton} type="button" className="action-button icon-only lesson-chat-history"
            aria-label={t('Gespräche öffnen')} aria-controls="lesson-chat-overview" title={t('Gespräche öffnen')}
            onClick={() => showOverview(true)}><ArrowLeft size={19} aria-hidden="true"/></button>}
          {conversation && <div ref={menu} className="lesson-chat-management" onBlur={event => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
          }} onKeyDown={event => {
            if (menuOpen) navigateMenu(event, '.lesson-chat-menu button:not(:disabled)');
          }}>
            <h3 ref={conversationTitle} className="lesson-chat-title" tabIndex={-1} aria-label={conversation.title}>
              <button ref={menuButton} className="action-button" type="button" aria-label={t('Gespräch verwalten')}
              title={conversation.title + ' · ' + t('Gespräch verwalten')} aria-expanded={menuOpen} aria-controls="lesson-chat-management-actions"
              onClick={() => setMenuOpen(!menuOpen)}>
                <bdi>{conversation.title}</bdi><ChevronDown size={15} aria-hidden="true"/>
              </button>
            </h3>
            <div id="lesson-chat-management-actions" className="lesson-chat-menu" role="group" aria-label={t('Gespräch verwalten')} hidden={!menuOpen}>
              {conversation.status !== 'trash' && <button className="action-button" type="button" disabled={!canManage}
                onClick={() => {
                  closeMenu();
                  setRename({id: conversation.id, revision: conversation.revision, title: conversation.title});
                }}><Pencil size={17} aria-hidden="true"/>{t('Umbenennen')}</button>}
              {conversation.status === 'active'
                ? <button className="action-button" type="button" disabled={!canManage} onClick={() => manage('archive')}>
                  <Archive size={17} aria-hidden="true"/>{t('Archivieren')}</button>
                : <button className="action-button" type="button" disabled={!canManage} onClick={() => manage('restore')}>
                  <RotateCcw size={17} aria-hidden="true"/>{t('Wiederherstellen')}</button>}
              {editing && chat.connected && !active && <button className="action-button" type="button"
                onClick={() => {closeMenu(); setTranscript('');}}>{t('Transkript einfügen')}</button>}
              {!!saved.length && lessonId && <button className="action-button" type="button"
                onClick={() => { closeMenu(); setContextView('files'); }}>{t('Gespeicherte Kontextdateien')}</button>}
              {!!legacyExchanges.length && <button className="action-button" type="button"
                onClick={() => { closeMenu(); setContextView('legacy'); }}>{t('Alte Beiträge freigeben')}</button>}
              {compactHeader && newChat}
              <button className="action-button lesson-chat-destructive" type="button" disabled={!canManage}
                onClick={() => manage(conversation.status === 'trash' ? 'purge' : 'trash')}>
                <Trash2 size={17} aria-hidden="true"/>
                {t(conversation.status === 'trash' ? 'Endgültig löschen' : 'In den Papierkorb')}
              </button>
            </div>
          </div>}
        </div> : <h2><Bot size={19} aria-hidden="true"/><span>{t('Unterrichtsassistent')}</span></h2>}
        {workspaceLesson && <span className="chat-lesson-name" title={workspaceLesson}>{workspaceLesson}</span>}
        {workspace && <ChatZoom {...zoom}/>}
        {showMemory && <ChatMemory key={chat.connectionId} chat={chat}/>}
        {!compactHeader && newChat}
        {workspace
          ? <button ref={backButton} type="button" className="action-button lesson-chat-back" onClick={() => showWorkspace(false)}>
            <Minimize size={18} aria-hidden="true"/>{t('Zur Seitenleiste')}
          </button>
          : <>
            <button ref={workspaceButton} type="button" className="action-button icon-only" aria-label={t('Arbeitsbereich öffnen')}
              title={t('Arbeitsbereich öffnen')} onClick={() => showWorkspace(true)}><Maximize size={18} aria-hidden="true"/></button>
            <button ref={collapseButton} data-ui="chat-close" type="button" className="action-button icon-only" aria-label={t('Assistent einklappen')}
              title={t('Assistent einklappen')} onClick={event => showPanel(false, event.detail > 0)}><PanelRightClose size={20} aria-hidden="true"/></button>
          </>}
      </header>
      <div className="lesson-chat-layout">
        <section ref={list} id="lesson-chat-overview" className="lesson-chat-overview" aria-label={t('Gespräche')}
          hidden={!showList} tabIndex={-1}>
          {workspace && <h3>{t('Gespräche')}</h3>}
          {showList && open && <ChatConversationList chat={chat} canManage={manageable}
            runningLabel={workspace && (requestId || stopping) ? undefined : runningLabel}
            editor={editedRow ? {id: editedRow.id, form: renameForm(editedRow)} : undefined}
            onSelect={item => { setRename(undefined); change({op: 'select', conversationId: item.id}, true); }}
            onRename={item => setRename({id: item.id, revision: item.revision, title: item.title, row: true})}
            onManage={(item, op) => manage(op, item)}
            onOrder={(previous, ids) => change({op: 'order', previous, ids})}/>}
          {chat.skippedLegacy > 0 && <p className="lesson-chat-error" role="status">
            {t('Übersprungene alte Gespräche: {0}', chat.skippedLegacy)}
          </p>}
          {showList && !workspace && errors[errorKey] && <p className="lesson-chat-error" role="alert">{t(errors[errorKey])}</p>}
        </section>
        <div className="lesson-chat-conversation" hidden={!conversationLayout}>
          {transcript !== undefined && editing && chat.connected && !active && <ChatTranscript url={videoUrl}
            initial={transcript} error={errors[errorKey]} attach={file => addFiles([file])} close={() => {setTranscript(undefined); input.current?.focus();}}/>}
          {conversation && !rename?.row && renameForm(conversation)}
        {prompt === undefined && !chat.connected && <div className="lesson-chat-connection">
          <p>{t(import.meta.env.MODE === 'static-preview'
            ? chat.messages.length
              ? 'Beispielgespräch aus dem Video. Eigene Fragen kannst du in der Desktop-Version stellen.'
              : 'Der Unterrichtsassistent ist nur in der Desktop-Version von Tafelraum verfügbar.'
            : chat.status?.phase === 'disabled' && chat.messages.length ? 'Beispielgespräch · Nur lesen'
            : chat.status?.phase === 'unavailable' ? 'Der Assistent ist gerade nicht erreichbar.'
            : (chat.status?.phase === 'error' || chat.status?.phase === 'disabled') && chat.status.detail ? chat.status.detail
              : 'Verbinde ChatGPT unter Einstellungen → Unterrichtsassistent.')}</p>
        </div>}
        <div data-ui="chat-history" className="lesson-chat-scroll" ref={scroll} onScroll={event => {
          const node = event.currentTarget;
          if (!conversationId || !showConversation) return;
          const layout = scrollLayout.current;
          if (!request && !layout && followEnd.current) return;
          const viewport = node.clientHeight;
          if (!viewport) return;
          const height = node.scrollHeight;
          const scrollTop = node.scrollTop;
          // WebKit can report the old or clamped position before ResizeObserver
          // runs. A distinct movement during the same resize belongs to the reader.
          if (!request && layout && (followEnd.current || !node.contains(document.activeElement))
            && (layout.height !== height || layout.viewport !== viewport)) {
            const previous = followEnd.current ? layout.height - layout.viewport : scrollPositions.current.get(conversationId)?.top;
            if (previous === undefined || Math.abs(scrollTop - Math.min(previous, height - viewport)) <= 1) return;
          }
          followEnd.current = height - viewport - scrollTop <= endTolerance;
          const top = followEnd.current ? 0 : node.getBoundingClientRect().top;
          const anchor = followEnd.current ? undefined : firstVisibleExchange(node, top);
          scrollPositions.current.set(conversationId, {
            top: scrollTop, end: followEnd.current, anchor: anchor?.dataset.exchange,
            offset: anchor ? top - anchor.getBoundingClientRect().top : 0,
          });
        }}>
          {chat.loadingConversation && <ConversationLoading key={chat.loadingConversation}/>}
          <ChatWorkspace.Provider value={workspace ? select : undefined}>
          <ChatCanvas.Provider value={canvas}>
          <ol className="lesson-chat-messages" aria-busy={!!chat.loadingConversation} role="log" aria-live="off" aria-label={t('Gespräch')}>
            <ResultActions.Provider value={replyActions}>{replies}</ResultActions.Provider>
          </ol>
          </ChatCanvas.Provider>
          </ChatWorkspace.Provider>
          {request && active && <div ref={requestCard} tabIndex={-1} id="lesson-chat-current-request" className="lesson-chat-request-card"
            role="group" aria-label={t('Antwort nötig')}>
            <span ref={requestStart} className="lesson-chat-request-start" aria-hidden="true"/>
            <TurnQuestion key={requestKey} request={request} turnId={active.id} reply={reply} stopping={stopping}
              isCurrent={() => chat.isCurrent(active.conversationId, chat.connectionId)}
              onAnswer={async value => {
                clearError();
                await chatAction('answer', {conversationId: active.conversationId, turnId: active.id, requestId: request.id, value}, chat.connectionId);
                chat.refresh();
              }}/>
            {reply.error && <p className="lesson-chat-error" role="alert">{t(reply.error)}</p>}
          </div>}
        </div>
        {contextView !== 'legacy' && !!chat.recall.length && <button className="action-button" type="button"
          onClick={() => setContextView('legacy')}>{t('Alte Beiträge freigeben ({0} ausgewählt)', chat.recall.length)}</button>}
        {contextView === 'legacy' && !!legacyExchanges.length && <section className="lesson-chat-context lesson-chat-legacy">
          <header><strong>{chat.recall.length ? t('Alte Beiträge freigeben ({0} ausgewählt)', chat.recall.length) : t('Alte Beiträge freigeben')}</strong>
            <button type="button" className="action-button icon-only dialog-close" ref={contextClose} aria-label={t('Schließen')}
              onClick={() => { setContextView(undefined); menuButton.current?.focus(); }}><X size={18}/></button></header>
          <p>{t('Ausgewählte Fragen und Antworten werden mit der nächsten Nachricht gesendet. Der frühere Empfänger und die Herkunft von Zitaten sind unbekannt.')}</p>
          <p>{t('Empfänger: {0}', chatRecipient(chat))}</p>
          <ul>{legacyExchanges.map(({exchange, index}) => {
            const checked = chat.recall.includes(index);
            return <li key={index}><label>
              <input type="checkbox" checked={checked} onChange={() => chat.toggleRecall(index)}
                disabled={!checked && (recallSize + exchange.question.length + exchange.answer.length > 16000)}/>
              <span><strong>{exchange.question}</strong><br/>{exchange.answer}</span>
            </label></li>;
          })}</ul>
        </section>}
        {contextView === 'files' && !!saved.length && lessonId && <section className="lesson-chat-context">
          <header><strong>{t('Gespeicherte Kontextdateien')} ({saved.length})</strong>
            <button type="button" className="action-button icon-only dialog-close" ref={contextClose} aria-label={t('Schließen')}
              onClick={() => { setContextView(undefined); menuButton.current?.focus(); }}><X size={18}/></button></header>
          <ul>{saved.map(file => <li key={file.id}>
            <button className="action-button" type="button" onClick={() => void files.viewContext(file.id, 'list')}>{file.name}</button>
            <button className="action-button icon-only" type="button" disabled={!editing || draft.saved.includes(file.id) || (contextBound && draft.contextLessonId !== lessonId)}
              aria-label={t('{0} anhängen', file.name)} title={t('{0} anhängen', file.name)} onClick={() => attachSaved(file)}><Plus size={18}/></button>
            <button className="action-button icon-only" type="button" aria-label={t('{0} aus dem Stundenkontext entfernen', file.name)}
              title={t('Aus dem Stundenkontext entfernen')} onClick={() => {
                if (!window.confirm(t('„{0}“ aus dem Stundenkontext entfernen?', file.name)
                  + (chat.busy ? '\n' + t('Der laufende Auftrag kann dadurch abgebrochen werden.') : ''))) return;
                void action('context-remove', {lessonId, id: file.id}).then(() => {
                  files.detachSaved(file.id, lessonId);
                  if (chat.isCurrent(conversationId, chat.connectionId, lessonId)) files.removed(file.id);
                }).catch(() => undefined);
              }}><X size={18}/></button>
          </li>)}</ul>
        </section>}
        {files.preview && <ChatFilePreview file={files.preview} close={files.close}/>}
        {showConversation && errors[errorKey] && <p className="lesson-chat-error" role="alert">{t(errors[errorKey])}</p>}
        <div className="lesson-chat-other-turn" aria-live="polite">
          {(otherTurn || (request && !requestIsVisible && !stopping)) && <button className="action-button" type="button"
            disabled={chat.changing} onClick={openRunningTurn}
            aria-controls={request ? 'lesson-chat-current-request' : undefined}>
            {t(requestId || stopping ? runningLabel : 'Zum laufenden Auftrag')}
          </button>}
        </div>
        <ChatSteering key={chat.connectionId} fontSize={workspace ? zoom.size : undefined} chat={chat} stopping={stopping} active={active} rights={hasRights && <AgentRightsEntry chat={chat} onOpen={onAgentRights}/>} onStop={stop}
          onReuse={editing && !draft.text.trim() ? text => edit({text}) : undefined}/>
        {showComposer && <form inert={!!chat.practiceModels} className="lesson-chat-composer" data-ui="chat-composer" data-teamwork={teamwork || undefined} onSubmit={submit}>
          {dragging && <div className="chat-reference-target" aria-hidden="true">
            {dragging === 'reference'
              ? <><Link2 size={18}/>{t('Als Verweis hinzufügen')}</>
              : <><Paperclip size={18}/>{t('Als Anhang hinzufügen')}</>}
          </div>}
          {draft.clientTurnId && draftReady && <button type="button" className="action-button" disabled={chat.busy}
            onClick={() => {
              clearError();
              void chat.resetSend().catch(fail);
            }}>{t('Sendeversuch zurücksetzen')}</button>}
          {conversation && chat.draftError && <DraftRecovery conflict={chat.draftConflict} empty={!draft.text && !fileCount && !refs.length}
            disabled={reading || !draftReady || chat.retryingDraft} retry={choice => void chat.retryDraft(conversation.id, choice).catch(fail)}/>}
          {contextBound && draft.contextLessonId && <p className="lesson-chat-status">
            {lessonName(draft.contextLessonId) ?? t('Gebundener Stundenkontext')}
            {draft.contextLessonId !== lessonId && <><br/>{t('Öffne diese Stunde oder entferne ihren Kontext aus dem Entwurf.')}</>}
          </p>}
          {editing && lessonId && selectionSource && !workspace && !chat.practiceModels &&
            <SelectionAction source={selectionSource} lessonId={lessonId} add={addReference} fail={fail}/>}
          {!!refs.length && <div className="chat-source-list" aria-live="polite">
            {refs.map((ref, index) => <div className="chat-input-source" key={index}
              ref={index === refs.length - 1 ? lastReference : undefined}>
              {ref.kind === 'material' ? <Link2 size={16} aria-hidden="true"/> : <BoxSelect size={16} aria-hidden="true"/>}
              <span><strong>{referenceLabel(ref)}</strong><small>{lessonName(ref.lessonId)}</small></span>
              <button type="button" className="action-button icon-only" disabled={!editing}
                aria-label={t('Verweis auf {0} entfernen', referenceLabel(ref))} onClick={() => {
                  edit({inputReferences: refs.filter((_, i) => i !== index)});
                  input.current?.focus();
                }}><X size={16} aria-hidden="true"/></button>
            </div>)}
          </div>}
          {blockedSelection && <p className="lesson-chat-status">{t('Öffne die Stunde der Tafelauswahl oder entferne den Verweis.')}</p>}
          {blockedMaterial && <p className="lesson-chat-status">{t('Aktiviere „Archiv durchsuchen“ oder entferne den Verweis auf die andere Stunde.')}</p>}
          {!!fileCount && <DraftFiles key={conversationId} chat={chat} files={files} lessonId={lessonId} editing={editing}
            actions={materialActions} focusInput={() => input.current?.focus()}/>}
          {videoUrl && editing && !draft.attachments.some(file => file.name === transcriptName(youtubeLink(videoUrl).videoId)) &&
            <button type="button" className="action-button" onClick={() => setTranscript('')}>{t('Transkript einfügen')}</button>}
          <MessageInput input={input} placeholder={placeholder} text={prompt ?? draft.text} editing={editing} canSend={canSend} suggestion={suggestion}
            onText={text => edit({text})} onTranscript={setTranscript} addFiles={addFiles}/>
          <div className="lesson-chat-actions">
            <input ref={fileInput} type="file" accept={fileTypes} multiple hidden onChange={event => {
              if (event.currentTarget.files) void addFiles(event.currentTarget.files);
              event.currentTarget.value = '';
            }}/>
            <button className="action-button icon-only chat-attach" type="button" title={t('Kontextdatei anhängen')} aria-label={t('Kontextdatei anhängen')}
              disabled={!editing} onClick={attach}><Plus size={18} aria-hidden="true"/></button>
            {(hasRights || chat.practiceModels) && <AgentRightsEntry chat={chat} onOpen={onAgentRights} iconOnly/>}
            {canTeam && <button type="button" className="action-button icon-only chat-team" disabled={!editing}
              aria-pressed={teamwork} aria-label={t('Teamarbeit für diesen Auftrag')} title={t('Teamarbeit für diesen Auftrag')}
              onClick={() => {
                setTeamSelected(!teamwork);
                input.current?.focus({preventScroll: true});
              }}>
              <span aria-hidden="true"><Bot size={20}/><Bot size={20} strokeWidth={2.5}/></span>
            </button>}
            <ChatModelChoice chat={chat} disabled={!editing}/>
            <div className="chat-composer-end">
              <ChatDictation input={input} disabled={!editing} preview={!!chat.practiceModels}/>
              <button className="action-button icon-only lesson-chat-send" type="submit" disabled={!canSend} aria-label={t('Senden')}
                title={t('Senden')}><ArrowUp size={16}/></button>
            </div>
          </div>
        </form>}
        </div>
        {workspace && selection && <ChatSidePreview selection={selection} close={closePreview}/>}
      </div>
    </div>
  </aside></ChatTransfers.Provider>;
}
