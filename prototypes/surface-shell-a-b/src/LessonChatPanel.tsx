import {useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent, type PointerEvent} from 'react';
import {Archive, ArrowLeft, ArrowUp, ChevronDown, ExternalLink, Bot, Maximize, Minimize, PanelLeft, PanelRightClose, Paperclip, Pencil, Plus, RotateCcw, Trash2, X} from 'lucide-react';
import {t, uiLanguageTag} from './i18n';
import {chatAction, chatWebSources, previewFile, type ChatDraft, type DraftFile, type ActiveChatTurn, type ChatExchange, type ChatEffect, type ChatReference, type ChatRequest, isLegacyChatExchange, type ContextFile, type LessonChat, type PreviewFile} from './lesson-chat-client';
import {transcriptName, youtubeLink} from '../youtube-link.mjs';
import {ChatTranscript, draftVideo} from './ChatTranscript';
import {ChatDictation} from './ChatDictation';
import {ChatModelChoice} from './ChatModelChoice';
import {useChatSuggestion} from './useChatSuggestion';
import {useChatInput} from './useChatInput';
import {lessonMaterialUsageLookup, type LessonMaterialUsage} from './lesson-materials';
import {ChatCanvas, ChatImage, chatMaterialLoader, MaterialReference} from './ChatPreview';
import {ChatAudio} from './ChatAudio';
import {AgentRightsEntry, chatRecipient} from './AgentRightsDialog';
import {ChatSteering, ChatSteeringHistory, stoppingTask} from './ChatSteering';
import {ChatArtifacts} from './ChatArtifacts';
import {ChatTransfers, fileOffer, useChatTransfer, TransferButtons, type ChatMaterialActions} from './chat-material-transfer';
import {withTeacherAiAction} from './teacher-ai-action';
import {chatMarkdown, observeChatTables} from './lesson-chat-markdown';
import {openExternalWebUrl} from './canvas/external-link';
import {ChatWorkspace, ChatSidePreview, ChatZoom, useChatZoom, type ChatSelection} from './ChatWorkspace';
import './lesson-chat.css';
import './chat-workspace.css';

const fileTypes = '.txt,.srt,.vtt,.md,.csv,.tsv,.json,.html,.css,.pdf,.png,.jpeg,.jpg,.webp,.wav,.mp3,.m4a,.mp4,.flac,.ogg,.opus,.oga,.webm,.aac';
export const lessonChatWidth = {min: 280, max: 520, default: 364};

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

function AttachmentName({name}: {name: string}) {
  const end = name.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? '';
  return <bdi className="chat-file-name" title={name}><span>{name.slice(0, name.length - end.length)}</span>{end}</bdi>;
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

function ChatReply({exchange, onOpen, anchor, mediaPreview, chat, lessonId, lessonName, undoHintEffectId, materialActions}: {
  materialActions: ChatMaterialActions;
  mediaPreview?: {connectionId: string; conversationId: string};
  anchor?: string; undoHintEffectId?: string; exchange: ChatExchange; onOpen(ref: ChatReference): void;
  chat: LessonChat; lessonId?: string; lessonName(id: string): string | undefined;
}) {
  // Keep the text nodes stable when canvas actions or polling rerender the
  // panel. Replacing identical HTML invalidates the browser's scroll anchor.
  const complete = !exchange.interrupted && (exchange.status === 'completed' || (!exchange.status && !exchange.turnId));
  const showArtifacts = complete || exchange.status === 'interrupted';
  const artifacts = showArtifacts ? exchange.artifacts ?? [] : [];
  const {answerHtml, sourceLinks, verified, remaining} = useMemo(() => replyContent(exchange, showArtifacts),
    [exchange.answer, exchange.webSources, exchange.artifacts, showArtifacts]);
  const [failedLink, setFailedLink] = useState(false);
  const answer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (answer.current) return observeChatTables(answer.current);
  }, [answerHtml.__html]);

  function openSource(event: MouseEvent) {
    const link = event.target instanceof Element && event.target.closest('a');
    if (!link || !verified.has(link.href)) return;
    event.preventDefault();
    setFailedLink(false);
    void openExternalWebUrl(link.href).catch(() => {
      if ('__TAURI_INTERNALS__' in window) setFailedLink(true);
    });
  }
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
  return <li className="lesson-chat-exchange" data-exchange={anchor} onClick={openSource}>
    <div className="lesson-chat-question">
      {exchange.question}
      <ChatSteeringHistory complete={complete} entries={exchange.steering} attachments={exchange.attachments} uploads={exchange.uploads}/>
    </div>
    {exchange.answer && <div ref={answer} className="lesson-chat-answer" dangerouslySetInnerHTML={answerHtml}/>}
    {(exchange.interrupted || exchange.status === 'interrupted') && <p className="lesson-chat-status">{t('Auftrag abgebrochen.')}</p>}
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
    <WebSources entries={remaining}/>
    {failedLink && <small role="status">{t('Link konnte nicht geöffnet werden.')}</small>}
  </li>;
}

function TurnQuestion({request, turnId, stopping, isCurrent, onAnswer}: {
  request: ChatRequest; turnId: string; stopping: boolean; isCurrent(): boolean; onAnswer(value: object | boolean): Promise<void>;
}) {
  const [submitted, setSubmitted] = useState(false);
  const [approvalError, setApprovalError] = useState(false);
  const [remember, setRemember] = useState(false);
  const [password, setPassword] = useState(false);
  const [navigation, setNavigation] = useState(false);
  async function answer(value: object | boolean) {
    if (submitted || stopping) return;
    setSubmitted(true);
    try { await onAnswer(value); }
    catch { setSubmitted(false); }
  }
  if (request.kind === 'approval' && (request.search || request.media)) {
    const {media, search} = request;
    const protocol = search ? 'search-v1' : media?.kind === 'image' ? 'image-v1' : 'media-v1';
    async function send(event: MouseEvent<HTMLButtonElement>) {
      if (!event.isTrusted || submitted || stopping) return;
      setSubmitted(true);
      setApprovalError(false);
      try {
        await withTeacherAiAction(event.nativeEvent, {
          protocol, scope: JSON.stringify([protocol, turnId, search ?? media]),
          current: isCurrent,
        }, id => onAnswer(search ? {searchAction: id} : {mediaAction: id}));
      } catch {
        setApprovalError(true);
        setSubmitted(false);
      }
    }
    return <fieldset className="lesson-chat-request lesson-chat-media-request" disabled={submitted || stopping}>
      <legend>{t(request.text)}</legend>
      {search ? <div className="lesson-chat-media-text" tabIndex={0} role="region" aria-label={t('Suchfrage für OpenAI')}>
        <p dir="auto">{search.query}</p>
      </div> : media && <>
        <p>{media.kind === 'image' ? media.background === 'transparent'
          ? t('1 Bild · {0} px · transparenter Hintergrund', media.size.replace('x', ' × '))
          : t('1 Bild · {0} px', media.size.replace('x', ' × '))
          : media.segments.some(part => typeof part !== 'string') ? t('{0} Sprachabschnitte', media.segments.length)
          : media.segments.length === 1 ? t('1 Sprachabschnitt · Stimme {0}', media.voice)
            : t('{0} Sprachabschnitte · Stimme {1}', media.segments.length, media.voice)}</p>
        <p>{media.kind === 'image' ? t('Die Bildgenerierung nutzt deinen ChatGPT-Zugang.')
          : t('OpenAI kann diese Anfrage über deinen API-Key berechnen.')}</p>
        {media.kind === 'speech' && media.dialogue && <p>{t('Im Dialog erhält jede Stimme die vorherige Antwort der anderen Stimme als Ton. Das kann zusätzliche Kosten verursachen.')}</p>}
        {(media.previousUncertain || !!media.previousUncertainCents) && <p>
          {t('Der Anbieter kann frühere Versuche zusätzlich berechnet haben.')}
        </p>}
        <div className="lesson-chat-media-text" tabIndex={0} role="region" aria-label={t('Text für OpenAI')}>
          {media.kind === 'image' ? <>
            {media.references?.map(({path}, index) => <p key={index}>{t('Bildvorlage: {0}', path)}</p>)}
            <p dir="auto">{media.prompt}</p>
          </> : <ol>{media.segments.map((part, index) => {
            const line = typeof part === 'string' ? {text: part} : part;
            const direction = line.direction ?? media.direction;
            return <li key={index}>
              <strong>{line.voice ?? media.voice}</strong>
              {direction && <p dir="auto">{t('Sprechregie: {0}', direction)}</p>}
              <p dir="auto">{line.text}</p>
            </li>;
          })}</ol>}
        </div>
      </>}
      {approvalError && <p role="alert">{t(search
        ? 'Die Suchfreigabe konnte nicht bestätigt werden.'
        : 'Die Medienfreigabe konnte nicht bestätigt werden.')}</p>}
      <div className="lesson-chat-approval-actions">
        <button className="action-button" type="button" onClick={() => void answer(false)}>{t('Ablehnen')}</button>
        <button className="action-button" type="button" onClick={event => void send(event)}>{t('Einmal an OpenAI senden')}</button>
      </div>
    </fieldset>;
  }
  if (request.kind === 'approval' && request.website) {
    const site = request.website;
    if (site.kind === 'verify' || site.kind === 'verifyDownload') {
      return <fieldset className="lesson-chat-request lesson-chat-website" disabled={submitted || stopping}>
        <legend>{t('Sicherheitsprüfung im Browser')}</legend>
        <bdi dir="ltr">{site.origin}</bdi>
        <p>{site.kind === 'verifyDownload' ? t('Erledige die Prüfung im selben Tab. Mit „Fortfahren“ übernimmt der Assistent wieder und kann eine heruntergeladene Datei verwenden.') : t('Übernimm kurz die Prüfung im Browser. Mit „Fortfahren“ gibst du den Tab an den Assistenten zurück.')}</p>
        <div className="lesson-chat-approval-actions">
          <button className="action-button" type="button" onClick={() => void answer(false)}>{t('Abbrechen')}</button>
          <button className="action-button" type="button" onClick={() => void answer(true)}>{t('Fortfahren')}</button>
        </div>
      </fieldset>;
    }
    const opening = site.kind === 'open';
    return <fieldset className="lesson-chat-request lesson-chat-website" disabled={submitted || stopping}>
      <legend>{opening ? t('Website öffnen') : t('Auf der Website anmelden')}</legend>
      <bdi dir="ltr">{site.address ?? site.origin}</bdi>
      <p>{opening ? t('Sichtbare Inhalte gehen an ChatGPT. Gespeicherte Zugänge können dich automatisch anmelden.')
        : t('Melde dich im Browser an. Erst fortfahren, wenn die Anmeldung abgeschlossen ist.')}</p>
      {site.navigation && <label><input type="checkbox" checked={navigation} onChange={event => setNavigation(event.target.checked)}/>
        {site.research ? t('Für diesen Auftrag Links, Suche, Filter und das Schließen von Hinweisen auf dieser Website erlauben') : t('Links dieser Website für diesen Auftrag freigeben')}</label>}
      {site.remember && <label><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)}/>
        {t('Angemeldet bleiben')}</label>}
      {site.password && <label><input type="checkbox" checked={password} onChange={event => setPassword(event.target.checked)}/>
        {t('Passwort im macOS-Schlüsselbund speichern')}</label>}
      {password && <p>{t('Der sichere macOS-Dialog öffnet sich nach dem Fortfahren.')}</p>}
      <div className="lesson-chat-approval-actions">
        <button className="action-button" type="button" onClick={() => void answer(false)}>{t('Ablehnen')}</button>
        <button className="action-button" type="button" onClick={() => void answer({approved:true, remember, password, navigation})}>
          {opening ? t('Öffnen') : t('Fortfahren')}</button>
      </div>
    </fieldset>;
  }
  if (request.kind === 'approval') return <fieldset className="lesson-chat-request" disabled={submitted || stopping}>
    <legend>{request.text}</legend>
    <div className="lesson-chat-approval-actions">
      <button className="action-button" type="button" onClick={() => void answer(false)}>{t('Ablehnen')}</button>
      <button className="action-button" type="button" onClick={() => void answer(true)}>{t('Zustimmen')}</button>
    </div>
  </fieldset>;
  return <form className="lesson-chat-request" onSubmit={event => {
    event.preventDefault();
    void answer(Object.fromEntries(new FormData(event.currentTarget)));
  }}>
    <fieldset disabled={submitted || stopping}>
      {request.questions.map((question, index) => <label key={question.id}>
        {question.question}
        {question.options?.length && !question.isOther ? <select name={question.id} required defaultValue="">
          <option value="" disabled>{t('Antwort wählen')}</option>
          {question.options.map(option => <option key={option.label} value={option.label}>{option.label} · {option.description}</option>)}
        </select> : <>
          <input name={question.id} required maxLength={2000} list={'lesson-chat-question-' + index}/>
          <datalist id={'lesson-chat-question-' + index}>
            {question.options?.map(option => <option key={option.label} value={option.label}>{option.description}</option>)}
          </datalist>
        </>}
      </label>)}
      <div className="lesson-chat-approval-actions">
        <button type="submit" className="action-button">{t('Antwort senden')}</button>
      </div>
    </fieldset>
  </form>;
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

export function LessonChatPanel({chat, canvasUsage, materialRevision, lessonId, lessonName, open, width, onResize, onOpenChange, workspace, onWorkspaceChange, onFollow, onAgentRights, materialActions}: {
  canvasUsage?: LessonMaterialUsage;
  materialRevision?: number;
  materialActions: ChatMaterialActions;
  chat: LessonChat; lessonId?: string; lessonName(id: string): string | undefined; open: boolean; workspace: boolean; width: number;
  onAgentRights(trigger: HTMLButtonElement): void;
  onOpenChange(open: boolean): void; onWorkspaceChange(workspace: boolean): void; onResize(value: number): void; onFollow(reference: ChatReference): Promise<void>;
}) {
  const load = useMemo(() => lessonId ? chatMaterialLoader(lessonId) : undefined, [lessonId, materialRevision]);
  const canvas = useMemo(() => lessonId && canvasUsage && load
    ? {lessonId, load, lookup: lessonMaterialUsageLookup(canvasUsage)} : undefined, [lessonId, canvasUsage, load]);
  const [overview, setOverview] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const historyButton = useRef<HTMLButtonElement>(null);
  const collapseButton = useRef<HTMLButtonElement>(null);
  const workspaceButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLElement>(null);
  const focusNext = useRef<'edge' | 'history' | 'workspace' | 'back' | 'list'>(undefined);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{conversationId: string; lessonId?: string; file: DraftFile}>();
  const [rename, setRename] = useState<{id: string; revision: number; title: string}>();
  const [transcript, setTranscript] = useState<string>();
  const [contextView, setContextView] = useState<'legacy' | 'files'>();
  const contextClose = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { if (contextView) contextClose.current?.focus(); }, [contextView]);
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const conversationTitle = useRef<HTMLHeadingElement>(null);
  const [readingIds, setReadingIds] = useState(new Set<string>());
  const fileReads = useRef(new Map<string, Promise<boolean | undefined>>());
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const scrollPositions = useRef(new Map<string, {top: number; anchor?: string; offset: number; end: boolean}>());
  const followEnd = useRef(true);
  const scrollLayout = useRef<{height: number; viewport: number} | null>(null);
  const requestCard = useRef<HTMLDivElement>(null);
  const requestStart = useRef<HTMLSpanElement>(null);
  const [visibleRequest, setVisibleRequest] = useState<string>();
  const requestJump = useRef<{id: string; connectionId?: string}>(undefined);
  const stopAttempt = useRef<string>(undefined);
  const [stoppingKey, setStoppingKey] = useState<string>();
  const {conversation, draft, running, activeTurn: active} = chat;
  const conversationId = conversation?.id;
  const reading = !!conversationId && readingIds.has(conversationId);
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
  const request = active?.pending;
  const requestId = request?.id ?? running?.pendingRequestId ?? running?.pendingApprovalId;
  const requestIsVisible = !!request && visibleRequest === request.id;
  const otherTurn = !!running && running.conversationId !== conversationId;
  const runningKey = running && JSON.stringify([chat.connectionId, running.id]);
  const stopping = !!runningKey && (runningKey === stoppingKey || active?.progress === stoppingTask);
  const runningLabel = stopping ? stoppingTask : requestId ? 'Antwort nötig' : 'Auftrag läuft …';
  const errorKey = conversationId ?? '';
  const draftReady = conversation?.status === 'active' && chat.pending !== conversationId && !chat.changing;
  const editing = draftReady && !draft.clientTurnId;
  const videoUrl = useMemo(() => draftVideo(draft.text), [draft.text]);
  const fileCount = draft.attachments.length + draft.saved.length;
  const transfer = useChatTransfer({actions: materialActions, chat, lessonId});
  const attachmentSummary = useRef<HTMLElement>(null);
  const contextBound = draft.saved.length > 0;
  const legacyExchanges = editing && chat.connected
    ? chat.messages.flatMap((exchange, index) => isLegacyChatExchange(exchange) ? [{exchange, index}] : [])
    : [];
  const recallSize = chat.recall.reduce((length, index) => {
    const exchange = chat.messages[index];
    return length + (exchange ? exchange.question.length + exchange.answer.length : 0);
  }, 0);
  const suggestion = useChatSuggestion(
    JSON.stringify([conversationId, lessonId, chat.connectionId, chat.status?.model, chat.workMode, chat.collection]),
    !!(showConversation && chat.suggestions && chat.connected && editing && !chat.switchingModel && !chat.draftError
      && !draft.text && !draft.attachments.length && !draft.saved.length && !chat.recall.length && !reading),
    !chat.busy && !chat.pending && !running, chat.suggestionTurnId, conversationId, chat.connectionId);
  const input = useChatInput(draft.text || suggestion.text, conversation?.status === 'active' && !active, workspace ? zoom.size : undefined);
  const hasRights = chat.collection !== undefined || chat.workMode !== undefined || chat.status?.phase === 'unavailable';
  const attach = () => fileInput.current?.click();
  const canSend = draftReady && !chat.switchingModel && chat.connected && !chat.busy && !chat.pending && !chat.draftError
    && !reading && !!draft.text.trim() && recallSize <= 16000
    && (!contextBound || (!!lessonId && draft.contextLessonId === lessonId));
  const undoHintEffectId = chat.workMode && chat.workMode !== 'draft' && !chat.workModeError
    ? chat.undoEffectId : undefined;
  const mediaPreview = chat.connected && chat.connectionId && conversationId
    ? {connectionId: chat.connectionId, conversationId} : undefined;
  const saved = chat.context;
  const canManage = Boolean(!draft.clientTurnId && conversation && !chat.changing && chat.running?.conversationId !== conversationId && chat.pending !== conversationId
    && !reading && !chat.draftError);
  const edit = (patch: Partial<ChatDraft>) => {
    if (conversationId) chat.editDraft(conversationId, () => patch);
  };

  useLayoutEffect(() => {
    setPreview(undefined);
    setTranscript(undefined);
    setContextView(undefined);
    setRename(undefined);
    setMenuOpen(false);
  }, [conversationId, chat.connectionId]);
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
    if (!node || !showConversation || !conversationId) return;
    const position = scrollPositions.current.get(conversationId);
    followEnd.current = position?.end ?? true;
    if (followEnd.current) {
      node.scrollTop = node.scrollHeight;
    } else if (position) {
      const anchor = node.querySelector<HTMLElement>(`[data-exchange="${CSS.escape(position.anchor ?? '')}"]`);
      node.scrollTop = anchor
        ? node.scrollTop + anchor.getBoundingClientRect().top - node.getBoundingClientRect().top + position.offset
        : position.top;
    }
  }, [showConversation, conversationId, workspace, zoom.size, collapsed, !!selection]);
  useLayoutEffect(() => {
    const node = scroll.current;
    const messages = node?.querySelector('.lesson-chat-messages');
    if (!showConversation || request || !node || !messages) return;
    const keepEndVisible = () => {
      scrollLayout.current = {height: node.scrollHeight, viewport: node.clientHeight};
      if (followEnd.current) node.scrollTop = node.scrollHeight;
    };
    keepEndVisible();
    // Observe actual layout changes, including toolbar reflow and late previews.
    // State polling alone must never move the conversation.
    const observer = new ResizeObserver(keepEndVisible);
    observer.observe(node);
    observer.observe(messages);
    return () => observer.disconnect();
  }, [showConversation, conversationId, workspace, request?.id]);
  useLayoutEffect(() => {
    const root = scroll.current;
    const start = requestStart.current;
    if (!showConversation || !request || !root || !start) {
      setVisibleRequest(undefined);
      return;
    }
    const id = request.id;
    const bounds = root.getBoundingClientRect();
    const target = start.getBoundingClientRect();
    setVisibleRequest(target.top >= bounds.top && target.bottom <= bounds.bottom ? id : undefined);
    const observer = new IntersectionObserver(([entry]) => {
      setVisibleRequest(entry.intersectionRatio === 1 ? id : undefined);
    }, {root, threshold: 1});
    observer.observe(start);
    return () => observer.disconnect();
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
    if (target === 'edge') toggle.current?.focus();
    if (target === 'history') (historyButton.current ?? collapseButton.current)?.focus({preventScroll: true});
    if (target === 'workspace') workspaceButton.current?.focus();
    if (target === 'back') backButton.current?.focus();
    if (target === 'list') {
      const current = list.current?.querySelector<HTMLElement>('[aria-current="true"]');
      (current?.getClientRects().length ? current : list.current)?.focus({preventScroll: true});
    }
  }, [open, overview, workspace]);

  function showOverview(show: boolean) {
    focusNext.current = show ? 'list' : 'history';
    setOverview(show);
  }

  function showWorkspace(show: boolean) {
    focusNext.current = show ? 'back' : 'workspace';
    onWorkspaceChange(show);
  }

  function showPanel(show: boolean) {
    focusNext.current = show ? (overview ? 'list' : 'history') : 'edge';
    onOpenChange(show);
  }

  function clearError() { setErrors(current => ({...current, [errorKey]: ''})); }
  function fail(reason: unknown) { setErrors(current => ({...current, [errorKey]: (reason as Error).message})); }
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

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSend || (conversationId && fileReads.current.has(conversationId))) return;
    clearError();
    setPreview(undefined);
    followEnd.current = true;
    suggestion.dismiss();
    try {
      const turnId = await chat.send();
      if (turnId && chat.isCurrent(conversationId, chat.connectionId, lessonId)) suggestion.request(turnId);
    }
    catch (reason) { fail(reason); }
  }

  async function action(name: string, value: object) {
    clearError();
    try { await chatAction(name, value, chat.connectionId); chat.refresh(); }
    catch (reason) { fail(reason); throw reason; }
  }

  async function openReference(reference: ChatReference) {
    clearError();
    try {
      const current = await chatAction<ChatReference>('reference', reference, chat.connectionId);
      if (chat.isCurrent(conversationId, chat.connectionId)) {
        await onFollow(current);
        if (chat.isCurrent(conversationId, chat.connectionId) && panel.current?.dataset.workspace) showWorkspace(false);
      }
    }
    catch (reason) { fail(reason); }
  }

  async function viewContext(id: string, sourceLesson?: string) {
    if (!conversationId || !sourceLesson) return;
    clearError();
    try {
      const file = await chatAction<PreviewFile>('context-read', {lessonId: sourceLesson, id}, chat.connectionId);
      if (chat.isCurrent(conversationId, chat.connectionId, sourceLesson)) setPreview({conversationId, lessonId: sourceLesson, file});
    }
    catch (reason) { fail(reason); }
  }

  function afterDetach() {
    setPreview(undefined);
    (fileCount === 1 ? input.current : attachmentSummary.current)?.focus();
  }

  function attachSaved(file: ContextFile) {
    if (draft.attachments.length + draft.saved.length >= 4) return fail(Error(t('Wähle bis zu vier Kontextdateien pro Nachricht.')));
    edit({saved: [...draft.saved, file.id], contextLessonId: lessonId});
  }

  function detachSaved(id: string, sourceLesson = draft.contextLessonId) {
    if (!conversationId) return;
    chat.editDraft(conversationId, latest => {
      if (latest.contextLessonId !== sourceLesson || !latest.saved.includes(id)) return {};
      const next = latest.saved.filter(item => item !== id);
      return {saved: next, contextLessonId: next.length ? latest.contextLessonId : undefined};
    });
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
    void chat.changeConversation(change).then(() => {
      if (openConversation && overview && !workspace) showOverview(false);
    }, fail);
  }

  function closeMenu() {
    setMenuOpen(false);
    menuButton.current?.focus();
  }

  function closeRename() {
    setRename(undefined);
    menuButton.current?.focus();
  }

  function manage(op: 'archive' | 'restore' | 'trash' | 'purge') {
    if (!conversation) return;
    closeMenu();
    const confirmed = op === 'purge' && window.confirm(t('„{0}“ endgültig löschen?', conversation.title));
    if (op === 'purge' && !confirmed) return;
    if (op === 'purge') conversationTitle.current?.focus();
    change({op, conversationId: conversation.id, revision: conversation.revision, confirmed});
  }

  function conversationRows(items: LessonChat['conversations']) {
    return <ul className="lesson-chat-list">
      {items.map(item => {
        const running = chat.running?.conversationId === item.id;
        const date = item.updatedAt && new Date(item.updatedAt);
        return <li key={item.id}>
          <button type="button" className="action-button lesson-chat-row" aria-current={item.id === conversationId || undefined}
            data-conversation-id={item.id} data-status={item.status} aria-disabled={chat.changing || undefined}
            title={item.title} onClick={() => {
              if (!chat.changing) change({op: 'select', conversationId: item.id}, true);
            }}>
            <span className="lesson-chat-row-title">{item.title}</span>
            <span className="lesson-chat-row-meta">
              {date && Number.isFinite(date.getTime()) && <time dateTime={item.updatedAt ?? undefined}>
                {date.toLocaleDateString(uiLanguageTag(), {dateStyle: 'medium'})}
              </time>}
              {item.status === 'archived' && <span>{t('Archiviert')}</span>}
              {running && !(workspace && (requestId || stopping)) && <span role="status">{t(runningLabel)}</span>}
            </span>
          </button>
        </li>;
      })}
    </ul>;
  }

  const compactHeader = conversationLayout && !!conversation && !workspace && width < 330;
  const newChat = <button type="button" className={compactHeader ? 'action-button' : 'action-button icon-only'}
    aria-label={t('Neues Gespräch')} title={t('Neues Gespräch')}
    disabled={chat.changing || !chat.status || chat.status.phase === 'disabled' || chat.status.phase === 'unavailable'}
    onClick={() => {
      if (compactHeader) closeMenu();
      change({op: 'create'}, true);
    }}>
    <Plus size={21} aria-hidden="true"/>{compactHeader && t('Neues Gespräch')}
  </button>;

  return <ChatTransfers.Provider value={{actions: materialActions, chat, lessonId}}><aside ref={panel} className="lesson-chat-panel" aria-label={t('Unterrichtsassistent')} data-open={open}
    style={workspace ? {'--chat-font-size': zoom.size + 'px'} as CSSProperties : undefined}
    data-workspace={workspace || undefined} role={workspace ? 'dialog' : undefined} aria-modal={workspace || undefined}
    data-dragging={dragging || undefined} onDragOver={event => {
      if (showConversation && editing && event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(true); }
    }} onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
    }} onDrop={event => {
      if (!showConversation || !editing || !event.dataTransfer.files.length) return;
      event.preventDefault();
      setDragging(false);
      void addFiles(event.dataTransfer.files);
    }} onKeyDown={event => {
      if (!open || event.defaultPrevented) return;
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
    <button className="lesson-chat-edge" ref={toggle} type="button" hidden={open}
      aria-label={t('Assistent öffnen')} title={t('Assistent öffnen')}
      aria-expanded={open} aria-controls="lesson-chat-panel" onClick={() => showPanel(true)}>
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
            if (!menuOpen || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
            const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('.lesson-chat-menu button:not(:disabled)'));
            if (!buttons.length) return;
            event.preventDefault();
            const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const step = event.key === 'ArrowUp' ? -1 : 1;
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
              : (current + step + buttons.length) % buttons.length;
            buttons[next]?.focus();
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
        {!compactHeader && newChat}
        {workspace
          ? <button ref={backButton} type="button" className="action-button lesson-chat-back" onClick={() => showWorkspace(false)}>
            <Minimize size={18} aria-hidden="true"/>{t('Zur Seitenleiste')}
          </button>
          : <>
            <button ref={workspaceButton} type="button" className="action-button icon-only" aria-label={t('Arbeitsbereich öffnen')}
              title={t('Arbeitsbereich öffnen')} onClick={() => showWorkspace(true)}><Maximize size={18} aria-hidden="true"/></button>
            <button ref={collapseButton} type="button" className="action-button icon-only" aria-label={t('Assistent einklappen')}
              title={t('Assistent einklappen')} onClick={() => showPanel(false)}><PanelRightClose size={20} aria-hidden="true"/></button>
          </>}
      </header>
      <div className="lesson-chat-layout">
        <section ref={list} id="lesson-chat-overview" className="lesson-chat-overview" aria-label={t('Gespräche')}
          hidden={!showList} tabIndex={-1}>
          {workspace && <h3>{t('Gespräche')}</h3>}
          {conversationRows(chat.conversations.filter(item => item.status !== 'trash'))}
          {chat.conversations.some(item => item.status === 'trash') && <details className="lesson-chat-trash">
            <summary>{t('Papierkorb')}</summary>
            {conversationRows(chat.conversations.filter(item => item.status === 'trash'))}
          </details>}
          {chat.skippedLegacy > 0 && <p className="lesson-chat-error" role="status">
            {t('Übersprungene alte Gespräche: {0}', chat.skippedLegacy)}
          </p>}
          {showList && !workspace && errors[errorKey] && <p className="lesson-chat-error" role="alert">{t(errors[errorKey])}</p>}
        </section>
        <div className="lesson-chat-conversation" hidden={!conversationLayout}>
          {transcript !== undefined && editing && chat.connected && !active && <ChatTranscript url={videoUrl}
            initial={transcript} error={errors[errorKey]} attach={file => addFiles([file])} close={() => {setTranscript(undefined); input.current?.focus();}}/>}
          {conversation && rename?.id === conversation.id && <form className="lesson-chat-rename" onSubmit={event => {
            event.preventDefault();
            if (!canManage || !rename.title.trim()) return;
            clearError();
            void chat.changeConversation({op: 'rename', conversationId: conversation.id, revision: rename.revision, title: rename.title.trim()})
              .then(() => { if (chat.isCurrent(conversation.id, chat.connectionId)) closeRename(); }, fail);
          }} onKeyDown={event => {
            if (event.key !== 'Escape' || menuOpen) return;
            event.stopPropagation();
            closeRename();
          }}>
            <input aria-label={t('Gesprächstitel')} value={rename.title} required autoFocus
              onChange={event => setRename({...rename, title: event.target.value})}/>
            <button type="submit" className="action-button" disabled={!canManage || !rename.title.trim()}>{t('Speichern')}</button>
            <button type="button" className="action-button icon-only" aria-label={t('Abbrechen')} title={t('Abbrechen')}
              onClick={closeRename}><X size={18} aria-hidden="true"/></button>
          </form>}
        {!chat.connected && <div className="lesson-chat-connection">
          <p>{t(chat.status?.phase === 'unavailable' ? 'Der Assistent ist gerade nicht erreichbar.'
            : chat.status?.phase === 'error' && chat.status.detail ? chat.status.detail
              : 'Verbinde ChatGPT unter Einstellungen → Unterrichtsassistent.')}</p>
        </div>}
        <div className="lesson-chat-scroll" ref={scroll} onScroll={event => {
          const node = event.currentTarget;
          if (!conversationId || !showConversation || !node.clientHeight) return;
          // WebKit can dispatch a scroll caused by geometry changes before
          // ResizeObserver runs. Let the observer keep an already pinned end.
          const layout = scrollLayout.current;
          if (!request && followEnd.current && layout
            && (layout.height !== node.scrollHeight || layout.viewport !== node.clientHeight)) return;
          const top = node.getBoundingClientRect().top;
          followEnd.current = node.scrollHeight - node.clientHeight - node.scrollTop <= 2;
          const anchor = [...node.querySelectorAll<HTMLElement>('[data-exchange]')]
            .find(item => item.getBoundingClientRect().bottom > top);
          scrollPositions.current.set(conversationId, {
            top: node.scrollTop, end: followEnd.current, anchor: anchor?.dataset.exchange,
            offset: anchor ? top - anchor.getBoundingClientRect().top : 0,
          });
        }}>
          <ChatWorkspace.Provider value={workspace ? select : undefined}>
          <ChatCanvas.Provider value={canvas}>
          <ol className="lesson-chat-messages" role="log" aria-live="off" aria-label={t('Gespräch')}>
            {chat.messages.map((exchange, index) => <ChatReply materialActions={materialActions} key={conversationId + ':' + (exchange.turnId ?? index)}
              anchor={exchange.turnId ?? String(index)} undoHintEffectId={undoHintEffectId} mediaPreview={mediaPreview} chat={chat} lessonId={lessonId} lessonName={lessonName}
              exchange={exchange.turnId === active?.id && active ? {...exchange, answer: active.answer, steering: active.steering ?? exchange.steering} : exchange}
              onOpen={reference => void openReference(reference)}/>)}
            {active && !chat.messages.some(message => message.turnId === active.id) &&
              <ChatReply materialActions={materialActions} mediaPreview={mediaPreview} chat={chat} lessonId={lessonId} lessonName={lessonName}
                exchange={{question: active.question, answer: active.answer, attachments: active.attachments, status: 'running', steering: active.steering}}
                onOpen={reference => void openReference(reference)}/>}
          </ol>
          </ChatCanvas.Provider>
          </ChatWorkspace.Provider>
          {request && active && <div ref={requestCard} tabIndex={-1} id="lesson-chat-current-request" className="lesson-chat-request-card"
            role="group" aria-label={t('Antwort nötig')}>
            <span ref={requestStart} className="lesson-chat-request-start" aria-hidden="true"/>
            <TurnQuestion key={active.id + request.id} request={request} turnId={active.id} stopping={stopping}
              isCurrent={() => chat.isCurrent(active.conversationId, chat.connectionId)}
              onAnswer={value => action('answer', {conversationId: active.conversationId, turnId: active.id, requestId: request.id, value})}/>
          </div>}
          {chat.connected && active && !requestId && !stopping && <p className="lesson-chat-status" role="status">
            <span className="lesson-chat-progress">{t(active.progress)}</span>
          </p>}
        </div>
        {contextView !== 'legacy' && !!chat.recall.length && <button className="action-button" type="button"
          onClick={() => setContextView('legacy')}>{t('Alte Beiträge freigeben ({0} ausgewählt)', chat.recall.length)}</button>}
        {contextView === 'legacy' && !!legacyExchanges.length && <section className="lesson-chat-context lesson-chat-legacy">
          <header><strong>{chat.recall.length ? t('Alte Beiträge freigeben ({0} ausgewählt)', chat.recall.length) : t('Alte Beiträge freigeben')}</strong>
            <button type="button" className="action-button icon-only" ref={contextClose} aria-label={t('Schließen')}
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
            <button type="button" className="action-button icon-only" ref={contextClose} aria-label={t('Schließen')}
              onClick={() => { setContextView(undefined); menuButton.current?.focus(); }}><X size={18}/></button></header>
          <ul>{saved.map(file => <li key={file.id}>
            <button className="action-button" type="button" onClick={() => void viewContext(file.id, lessonId)}>{file.name}</button>
            <button className="action-button icon-only" type="button" disabled={!editing || draft.saved.includes(file.id) || (contextBound && draft.contextLessonId !== lessonId)}
              aria-label={t('{0} anhängen', file.name)} title={t('{0} anhängen', file.name)} onClick={() => attachSaved(file)}><Plus size={18}/></button>
            <button className="action-button icon-only" type="button" aria-label={t('{0} aus dem Stundenkontext entfernen', file.name)}
              title={t('Aus dem Stundenkontext entfernen')} onClick={() => {
                if (!window.confirm(t('„{0}“ aus dem Stundenkontext entfernen?', file.name)
                  + (chat.busy ? '\n' + t('Der laufende Auftrag kann dadurch abgebrochen werden.') : ''))) return;
                void action('context-remove', {lessonId, id: file.id}).then(() => {
                  detachSaved(file.id, lessonId);
                  if (chat.isCurrent(conversationId, chat.connectionId, lessonId)) setPreview(undefined);
                }).catch(() => undefined);
              }}><X size={18}/></button>
          </li>)}</ul>
        </section>}
        {preview && preview.conversationId === conversationId && (preview.lessonId === undefined || preview.lessonId === lessonId) && <div className="lesson-chat-preview">
          <div><strong>{preview.file.name}</strong><button className="action-button icon-only" type="button" aria-label={t('Dateivorschau schließen')}
            onClick={() => setPreview(undefined)}><X size={18}/></button></div>
          <FilePreview file={preview.file}/>
        </div>}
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
        {conversation?.status === 'active' && !active && <form className="lesson-chat-composer" onSubmit={submit}>
          {draft.clientTurnId && draftReady && <button type="button" className="action-button" disabled={chat.busy}
            onClick={() => {
              clearError();
              void chat.resetSend().catch(fail);
            }}>{t('Sendeversuch zurücksetzen')}</button>}
          {chat.draftError && <DraftRecovery conflict={chat.draftConflict} empty={!draft.text && !fileCount}
            disabled={reading || !draftReady} retry={choice => void chat.retryDraft(conversation.id, choice).catch(fail)}/>}
          {contextBound && draft.contextLessonId && <p className="lesson-chat-status">
            {lessonName(draft.contextLessonId) ?? t('Gebundener Stundenkontext')}
            {draft.contextLessonId !== lessonId && <><br/>{t('Öffne diese Stunde oder entferne ihren Kontext aus dem Entwurf.')}</>}
          </p>}
          {!!fileCount && <div className="chat-draft-files" key={conversationId}>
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
                    <button type="button" className="action-button" onClick={() => conversationId && setPreview({conversationId, file})}><AttachmentName name={file.name}/></button>
                    <button type="button" className="action-button icon-only" disabled={!editing} aria-label={t('Anhang {0} entfernen', file.name)}
                      onClick={() => { const attachments = draft.attachments.filter((_, n) => n !== index);
                        edit({attachments}); afterDetach(); }}><X size={16}/></button>
                    {drag && <TransferButtons name={file.name} offer={drag.offer}/>}
                  </li>;
                })}
                {draft.saved.map(id => {
                  const name = (lessonId === draft.contextLessonId ? saved.find(file => file.id === id)?.name : undefined) ?? t('Gespeicherte Kontextdatei');
                  const drag = editing && lessonId === draft.contextLessonId ? transfer(fileOffer(name, {savedId: id})) : undefined;
                  return <li key={id} {...drag?.props}>
                    <button type="button" className="action-button" disabled={!chat.connected || lessonId !== draft.contextLessonId}
                      onClick={() => void viewContext(id, draft.contextLessonId)}><AttachmentName name={name}/></button>
                    <button type="button" className="action-button icon-only" disabled={!editing} aria-label={t('Anhang {0} entfernen', name)}
                      onClick={() => { detachSaved(id); afterDetach(); }}><X size={16}/></button>
                    {drag && <TransferButtons name={name} offer={drag.offer}/>}
                  </li>;
                })}
              </ul>
            </details>
          </div>}
          {videoUrl && editing && !draft.attachments.some(file => file.name === transcriptName(youtubeLink(videoUrl).videoId)) &&
            <button type="button" className="action-button" onClick={() => setTranscript('')}>{t('Transkript einfügen')}</button>}
          <textarea ref={input} rows={1} maxLength={2000} value={draft.text} readOnly={!editing}
            onPaste={event => {
              if (!editing) return;
              const pasted = event.clipboardData.getData('text/plain');
              if (pasted.length + draft.text.length > 2000 && /^(?:WEBVTT|(?:\d+:)?\d{1,2}:\d{2}\b)/m.test(pasted)) {
                event.preventDefault();
                setTranscript(pasted);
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
            aria-label={t('Nachricht')} placeholder={suggestion.text || t('Nachricht …')}
            aria-description={suggestion.text ? t('Vorschlag mit Enter übernehmen') : undefined}
            data-suggestion={suggestion.text ? 'true' : undefined}
            onChange={event => edit({text: event.target.value})}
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
                edit({text: suggestion.text});
                suggestion.dismiss();
                return;
              }
              if (canSend) event.currentTarget.form?.requestSubmit();
            }}/>
          <div className="lesson-chat-actions">
            <input ref={fileInput} type="file" accept={fileTypes} multiple hidden onChange={event => {
              if (event.currentTarget.files) void addFiles(event.currentTarget.files);
              event.currentTarget.value = '';
            }}/>
            <button className="action-button icon-only chat-attach" type="button" title={t('Kontextdatei anhängen')} aria-label={t('Kontextdatei anhängen')}
              disabled={!editing} onClick={attach}><Plus size={18} aria-hidden="true"/></button>
            {hasRights && <AgentRightsEntry chat={chat} onOpen={onAgentRights} iconOnly/>}
            <ChatModelChoice chat={chat} disabled={!editing}/>
            <div className="chat-composer-end">
              <ChatDictation input={input} disabled={!editing}/>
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
