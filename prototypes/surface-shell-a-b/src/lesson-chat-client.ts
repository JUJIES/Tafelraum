import {teachingSessionHeaders} from './agent-session';
import {embeddedApps} from './embedded-apps';
import {createContext, useContext, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore} from 'react';

export const lessonChatMode = typeof document === 'undefined' ? undefined : document.querySelector<HTMLMetaElement>('meta[name="tafelraum-lesson-chat"]')?.content;
export const lessonChatSettingsReturn = lessonChatMode === 'chatgpt' && new URLSearchParams(location.search).has('agent-settings');
// Practice uses the regular disconnected panel without a connection or a chat service.
const practiceStatus: ChatState['status'] = {phase: 'disabled', detail: 'Im Übungsmodus ist die Anmeldung deaktiviert.'};
const endpoint = '/_agent-experiment/';

export type ChatReference = {lessonId: string; title: string} & (
  {kind: 'lesson'} | {kind: 'material'; path: string; archivePath?: string; legacyFileName?: string} | {kind: 'clip'; clipId: string}
);
export type InputReference = Extract<ChatReference, {kind: 'material'}>
  | {kind: 'selection'; lessonId: string; revision: string; elementIds: string[]};
export type DraftReference = Exclude<InputReference, {kind: 'material'}>
  | (Extract<InputReference, {kind: 'material'}> & {archivePath: string; size: number; modifiedAt: string});
export type ContextFile = {id: string; name: string; type: string; size: number};
export type PreviewFile = Pick<ContextFile, 'name' | 'type'> & {data: string};
type Question = {id: string; question: string; isOther: boolean; options: {label: string; description: string}[] | null};
type ChatMediaApproval = {scopeId: string; estimatedCents?: number; previousUncertainCents?: number; previousUncertain?: boolean} & (
  {kind: 'image'; references?: {path: string; sha256: string}[]; size: string; prompt: string; background?: 'transparent'} | {kind: 'speech'; voice: string; dialogue?: boolean; dialogueContext?: 'text'; direction?: string; segments: (string | {text: string; voice?: string; direction?: string})[]}
);
export type ChatRequest = {id: string} & ({kind: 'approval'; text: string; website?: {kind: 'open' | 'login' | 'verify' | 'verifyDownload'; origin: string; address?: string; remember: boolean; password?: boolean; navigation?: boolean; research?: boolean}; media?: ChatMediaApproval; search?: {scopeId: string; query: string}} | {kind: 'questions'; questions: Question[]});
export type ChatEffect = {
  previewAvailable?: boolean;
  estimatedCents?: number; index?: number; count?: number; transcriptCheck?: 'match' | 'review' | 'unavailable';
  id: string; kind: string; status: 'pending' | 'confirmed' | 'uncertain'; lessonId?: string; title?: string; path?: string;
};
export type ChatSteeringEntry = {id: string; text: string; status: 'pending' | 'accepted' | 'uncertain'};
type ChatWebSource = {title: string; url: string; artifactId?: string};
export type ChatExchange = {
  uploads?: (import('./ChatArtifacts').ChatArtifact & {index: number})[];
  turnId?: string; status?: 'running' | 'completed' | 'interrupted'; effects?: ChatEffect[];
  inputReferences?: InputReference[];
  question: string; answer: string; attachments?: string[]; interrupted?: boolean; progress?: string[]; steering?: ChatSteeringEntry[];
  webSources?: ChatWebSource[];
  artifacts?: import('./ChatArtifacts').ChatArtifact[];
  references?: ChatReference[]; sources?: {lesson: string; title: string; lessonId: string; path?: string}[];
};
export function isLegacyChatExchange(exchange?: ChatExchange) {
  return Boolean(exchange && !exchange.turnId && !exchange.interrupted
    && (!exchange.status || exchange.status === 'completed') && exchange.question.trim() && exchange.answer.trim());
}
export function chatWebSources(value: unknown) {
  const sources = new Map<string, {title: string; url: URL; artifactId?: string}>();
  if (Array.isArray(value)) {
    for (const source of value) {
      if (typeof source?.title !== 'string' || typeof source.url !== 'string') continue;
      const title = source.title.trim();
      // Require an explicit authority and reject ambiguous input before URL normalization.
      if (!title || !/^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(source.url) || /[\u0000-\u0020\u007f\\]/.test(source.url)) continue;
      try {
        const url = new URL(source.url);
        if (url.protocol !== 'https:' || url.username || url.password) continue;
        const artifactId = typeof source.artifactId === 'string' ? source.artifactId : undefined;
        // A search result and a screenshot can normalize to the same URL.
        const existing = sources.get(url.href);
        if (existing && (existing.artifactId || !artifactId)) continue;
        sources.set(url.href, {title, url, artifactId});
      } catch {
        // Ignore invalid source URLs from the response.
      }
    }
  }
  return [...sources.values()];
}
type ChatTurnIdentity = {id: string; conversationId: string; pendingRequestId?: string; pendingApprovalId?: string};
export type ActiveChatTurn = ChatTurnIdentity & Pick<ChatExchange, 'question' | 'answer' | 'attachments' | 'steering'> & {
  previewKinds?: import('./ChatPreviewLoading').PreviewKind[];
  activities?: {kind: 'boardRead' | 'boardView' | 'boardEdit' | 'boardUndo' | 'boardClip' | 'inspection' | 'image' | 'interactive' | 'read' | 'worksheet' | 'revision' | 'proof' | 'offer' | 'archive' | 'place';
    status: 'running' | 'ended' | 'failed'}[];
  progress: string; pending?: ChatRequest; steerable?: boolean; streamVersion?: number;
};
export type Conversation = {
  id: string; title: string; revision: number; status: 'active' | 'archived' | 'trash'; updatedAt?: string | null;
};
export type DraftFile = Omit<PreviewFile, 'type'> & {type?: string};
export type ChatDraft = {
  inputReferences?: DraftReference[];
  text: string; attachments: DraftFile[]; saved: string[]; keep: boolean; contextLessonId?: string; clientTurnId?: string;
};
export const emptyDraft: ChatDraft = {text: '', attachments: [], saved: [], keep: false};
type DraftEdit = {
  value: ChatDraft; version: number; saved?: ChatDraft; writing?: Promise<void>;
  typing?: ReturnType<typeof collectTyping>; error?: string; conflictVersion?: number;
};

// Each write starts a protected file helper. Group text in a fixed window
// from the first edit so continuous typing cannot postpone saves indefinitely.
function collectTyping() {
  let flush!: () => void;
  const ready = new Promise<void>(resolve => {
    const timer = setTimeout(resolve, 200);
    flush = () => { clearTimeout(timer); resolve(); };
  });
  return {ready, flush};
}

function restoredDraft(draft?: ChatDraft | null) {
  // Retain existing context references without restoring a legacy opt-in.
  if (!draft) return emptyDraft;
  return draft.keep ? {...draft, keep: false, contextLessonId: draft.saved.length ? draft.contextLessonId : undefined} : draft;
}

function sameDraft(a: ChatDraft, b: ChatDraft) {
  return a.text === b.text && a.contextLessonId === b.contextLessonId && a.clientTurnId === b.clientTurnId
    && JSON.stringify(a.inputReferences ?? []) === JSON.stringify(b.inputReferences ?? [])
    && a.saved.length === b.saved.length && a.saved.every((id, i) => id === b.saved[i])
    && a.attachments.length === b.attachments.length && a.attachments.every((file, i) => {
      const other = b.attachments[i];
      return file.name === other.name && file.type === other.type && file.data === other.data;
    });
}

type ConversationChange =
  | {op: 'create'}
  | {op: 'select'; conversationId: string}
  | {op: 'order'; previous: string[]; ids: string[]}
  | {op: 'rename' | 'archive' | 'restore' | 'trash' | 'purge'; conversationId: string; revision: number; title?: string; confirmed?: boolean};
type TurnReply = {conversationId: string; turnId: string; canSuggest?: boolean};
type SendAttempt = {
  teamwork: boolean;
  draft: ChatDraft; model?: string; effort?: string; connectionId?: string; lessonId?: string; recall: number[]; revision?: number;
};
type ChangeResult = {conversationId?: string; revision?: number; draftVersion?: number};
export type WorkMode = 'draft' | 'confirm' | 'prepare';
type ChatState = {
  lessonId: string; status: {phase: string; quotaRevision?: number; attemptId?: string; device?: {verificationUrl: string; userCode: string}; detail?: string; model?: string; effort?: string; searchAvailable?: boolean; memoryEnabled?: boolean; memoryConfigured?: boolean; models?: {slug: string; label: string; efforts?: string[]}[]; email?: string; canDisconnect?: boolean}; busy: boolean;
  chatVersion: number; suggestionTurnId?: string; collection?: boolean; workMode?: WorkMode; undoEffectId?: string; workModeError?: boolean; skippedLegacy?: number; connectionId?: string; bootstrap?: boolean; running?: ChatTurnIdentity | ActiveChatTurn;
  conversations?: Conversation[]; conversationId?: string; revision?: number; draftVersion?: number; draft?: ChatDraft | null;
  messages?: ChatExchange[]; context?: ContextFile[]; automation?: import('./ChatAutomation').AutomationState;
};

type MaterialUpdate = Pick<ChatExchange, 'artifacts' | 'uploads'> & {index: number};

function updateMaterials(messages?: ChatExchange[], updates?: MaterialUpdate[]) {
  if (!messages || !updates?.length) return messages;
  const next = messages.slice();
  for (const {index, artifacts, uploads} of updates) {
    if (next[index]) next[index] = {...next[index], artifacts, uploads};
  }
  return next;
}

function canRetrySend(previous: SendAttempt | undefined, next: SendAttempt, fresh: ChatState) {
  return previous?.draft === next.draft && previous.lessonId === next.lessonId
    && previous.connectionId === next.connectionId && fresh.connectionId === next.connectionId
    && fresh.status.phase === 'connected' && previous.model === next.model
    && (!next.model || next.model === fresh.status.model)
    && previous.effort === next.effort && fresh.status.effort === next.effort
    && previous.revision === next.revision && (!next.recall.length || fresh.revision === next.revision)
    && previous.recall.join(',') === next.recall.join(',');
}

async function parsed<T>(response: Response) {
  const data = await response.json();
  if (!response.ok) throw Error(data.error ?? 'Der Stundenchat ist gerade nicht erreichbar.');
  return data as T;
}

declare global {
  interface Window {
    tafelraumConsumeLessonChatAccess?: (id: string, digest: string) => boolean;
  }
}

let personalAccess: Promise<string> | undefined;
async function requestLessonChatAccess() {
  const id = crypto.randomUUID();
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tafelraum-lesson-chat:' + id));
  const hash = Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
  const consume = (requestId: string, digest: string) => id === requestId && digest === hash;
  window.tafelraumConsumeLessonChatAccess = consume;
  try {
    const {access} = await parsed<{access: string}>(await fetch(endpoint + 'access', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({id}),
    }));
    return access;
  } finally {
    if (window.tafelraumConsumeLessonChatAccess === consume) delete window.tafelraumConsumeLessonChatAccess;
  }
}
async function chatHeaders(): Promise<Record<string, string>> {
  if (lessonChatMode === 'practice') throw Error(practiceStatus.detail);
  if (lessonChatMode !== 'personal') return {};
  personalAccess ??= requestLessonChatAccess().catch(error => {
    personalAccess = undefined;
    throw error;
  });
  return {'X-Tafelraum-Lesson-Chat': await personalAccess};
}

export async function chatAction<T = unknown>(action: string, value: object = {}, connectionId?: string, signal?: AbortSignal) {
  return parsed<T>(await fetch(endpoint + action, {
    signal,
    method: 'POST', headers: {'Content-Type': 'application/json',
      ...teachingSessionHeaders(action), ...(connectionId ? {'X-Tafelraum-Chat-Connection': connectionId} : {}), ...await chatHeaders()}, body: JSON.stringify(value),
  }));
}

// Read-only demonstration content never provides a conversation, connection or draft.
type ModelPreview = Required<Pick<ChatState['status'], 'model' | 'effort' | 'models'>>;
const noModelPreview = {subscribe: () => () => {}, getSnapshot: () => undefined};
export type PracticeChat = {
  modelPreview?: {
    subscribe: (notify: () => void) => () => void;
    getSnapshot: () => ModelPreview | undefined;
  };
  lessonId: string;
  messages: Pick<ChatExchange, 'question' | 'answer' | 'references' | 'attachments'>[];
  prompt?: {
    lessonId: string;
    subscribe: (notify: () => void) => () => void;
    getSnapshot: () => string;
  };
};
export const PracticeChatContext = createContext<PracticeChat | undefined>(undefined);

// Draft edits and answer text have a single consumer in the chat panel.
function chatListeners() {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    notify() { for (const listener of listeners) listener(); },
  };
}

// Only the latest text is transient. A full snapshot or any change to
// permissions, progress, turn or connection replaces this subscription.
function streamingAnswer(text: string) {
  const changes = chatListeners();
  return {
    subscribe: changes.subscribe,
    getSnapshot: () => text,
    update(next: string) {
      if (text === next) return;
      text = next;
      changes.notify();
    },
  };
}

type AnswerSource = ReturnType<typeof streamingAnswer>;
type ChatSnapshot = ChatState & {answerSource?: Pick<AnswerSource, 'getSnapshot' | 'subscribe'>};

export function useLessonChat(lessonId: string, viewLessonId?: string, panelVisible = false) {
  const currentBoard = useEffectEvent(() => viewLessonId);
  const initialLesson = useEffectEvent(() => lessonId === 'lesson-start');
  const wakePoll = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    if (viewLessonId) wakePoll.current?.();
  }, [viewLessonId]);
  const followLive = useEffectEvent(() => panelVisible && !document.hidden);
  const example = useContext(PracticeChatContext);
  const practiceMessages: ChatExchange[] | undefined = lessonChatMode === 'practice' && example && example.lessonId === viewLessonId
    ? example.messages : undefined;
  const practicePrompt = lessonChatMode === 'practice' && example?.prompt && example.prompt.lessonId === viewLessonId
      ? example.prompt : undefined;
  const preview = ((practiceMessages || practicePrompt) && example?.modelPreview) ?? noModelPreview;
  const practiceModels = useSyncExternalStore(preview.subscribe, preview.getSnapshot);
  const [suggestions, setSuggestions] = useState(() => {
    try { return localStorage.getItem('tafelraum.chat.suggestions') !== 'off'; }
    catch { return true; }
  });
  const [manualConnection, setManualConnection] = useState<string>();
  const [snapshot, setSnapshot] = useState<ChatSnapshot>();
  const [selection, setSelection] = useState<string>();
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [modelChangeConnection, setModelChangeConnection] = useState<string>();
  const switchingModel = !!modelChangeConnection && modelChangeConnection === snapshot?.connectionId;
  const [changeInFlight, setChangeInFlight] = useState<ConversationChange>();
  const changingRef = useRef<ConversationChange>(undefined);
  const selecting = changeInFlight?.op === 'select' ? changeInFlight.conversationId : undefined;
  const [pending, setPending] = useState<{
    id: string;
    send?: {turnId: string; connectionId?: string; lessonId?: string; question: string};
  }>();
  const pendingRef = useRef<string>(undefined);
  const [draftChanges] = useState(chatListeners);
  const [, renderDraftStatus] = useState(0);
  const fileReads = useRef(new Map<string, Promise<boolean | undefined>>());
  const edits = useRef(new Map<string, DraftEdit>());
  const pendingReply = useRef<{conversationId: string; turnId: string; finish: (canSuggest: boolean) => void}>(undefined);
  const attempts = useRef(new Map<string, SendAttempt>());
  const conversationWrites = useRef(Promise.resolve());
  const [recallSelection, setRecallSelection] = useState<{conversationId: string; connectionId?: string; revision?: number; indices: number[]}>();
  const refresh = () => setRefreshVersion(value => value + 1);
  const notifyDraftStatus = () => renderDraftStatus(value => value + 1);

  useEffect(() => {
    if (!lessonChatMode || lessonChatMode === 'practice') return;
    const controller = new AbortController();
    let version = -1;
    let streamVersion: number | undefined;
    let lastPoll: {signature: string; answerSource?: AnswerSource} | undefined;
    let next = 0;
    let inFlight = false;
    let previousLesson: string | undefined;
    const sync = async () => {
      inFlight = true;
      // A mounting editor has no target yet. Continue live polling with
      // the last projection, without requesting an intermediate history.
      const lesson = currentBoard() ?? previousLesson ?? '';
      let busy = false;
      let awaitingStart = false;
      try {
        const query = new URLSearchParams({lesson, version: String(version)});
        if (previousLesson !== undefined && lesson !== previousLesson) query.set('previousLesson', previousLesson);
        if (selection) query.set('conversationId', selection);
        if (streamVersion !== undefined && followLive()) query.set('after', String(streamVersion));
        const response = await fetch(endpoint + 'state?' + query, {
          headers: {'X-Tafelraum-Agent': '1', ...await chatHeaders()}, signal: controller.signal,
        });
        if (selection && response.status === 404 && !controller.signal.aborted) {
          setSnapshot(undefined);
          setSelection(undefined);
          return;
        }
        const {materialUpdates, ...fresh} = await parsed<ChatState & {materialUpdates?: MaterialUpdate[]}>(response);
        if (controller.signal.aborted) return;
        // A faster switch may have overtaken the context read. The next
        // request must still be relative to the last applied projection.
        if (currentBoard() && currentBoard() !== lesson) return;
        previousLesson = lesson;
        busy = fresh.busy;
        const live = busy && fresh.running && 'question' in fresh.running && !fresh.running.pending
          && fresh.running.conversationId === fresh.conversationId ? fresh.running : undefined;
        streamVersion = live?.streamVersion;
        // The first state request after send can finish before the host
        // registers the turn. Use the live cadence for just its first retry.
        awaitingStart = version === -1 && !fresh.running && fresh.status.phase === 'connected'
          && !!pendingReply.current && pendingReply.current.conversationId === fresh.conversationId;
        const full = version !== fresh.chatVersion;
        version = fresh.chatVersion;
        const id = fresh.conversationId;
        if (id && full) observeConversation(id, fresh);
        const pending = pendingReply.current;
        if (pending && !busy && pending.conversationId !== id) {
          // A different conversation is visible. Its idle flag alone cannot
          // acknowledge this send. Check the original without switching views.
          void readConversation(pending.conversationId, controller.signal).then(origin => {
            if (!controller.signal.aborted && pendingReply.current === pending) observeConversation(pending.conversationId, origin);
          }).catch(() => { /* Keep waiting for the POST or another poll. */ });
        }
        // Observe pending replies even on repeated idle polls. Permissions and
        // connection status may change independently of the chat version.
        // Compare every field except the live text and its polling cursor.
        const partial = !full && !materialUpdates && !fresh.bootstrap && !fresh.messages && !fresh.draft && !fresh.conversations && !fresh.context;
        // Seed the comparison on full and context reads too. The next
        // unchanged poll must not render the teacher shell a second time.
        const stream = streamVersion !== undefined && fresh.status.phase === 'connected' ? live : undefined;
        const {messages, draft, conversations, skippedLegacy, context, ...status} = fresh;
        const signature = JSON.stringify(stream
          ? {...status, running: {...stream, answer: undefined, streamVersion: undefined}} : status);
        if (partial && lastPoll && signature === lastPoll.signature) {
          if (stream) lastPoll.answerSource?.update(stream.answer);
          return;
        }
        const answerSource = stream ? streamingAnswer(stream.answer) : undefined;
        lastPoll = {signature, answerSource};
        setSnapshot(previous => {
          const sameConversation = previous?.conversationId === fresh.conversationId;
          const sameContext = !!previous && previous.lessonId === fresh.lessonId && previous.connectionId === fresh.connectionId
            && fresh.status.phase === 'connected';
          return {...fresh, answerSource,
            conversations: fresh.conversations ?? previous?.conversations,
            skippedLegacy: fresh.skippedLegacy ?? previous?.skippedLegacy,
            messages: fresh.messages ?? (sameConversation ? updateMaterials(previous?.messages, materialUpdates) : undefined),
            context: full || !sameContext ? fresh.context : previous?.context,
          };
        });
        // The original offline fixture opens its start lesson once the canvas is ready.
        if (fresh.bootstrap && initialLesson() && !busy) await chatAction('lesson');
      } catch {
        if (!controller.signal.aborted && (!currentBoard() || currentBoard() === lesson)) {
          version = -1;
          awaitingStart = false;
          streamVersion = undefined;
          lastPoll = undefined;
          setSnapshot(previous => previous && {
            ...previous, status: {phase: 'unavailable'}, running: undefined, answerSource: undefined, context: undefined,
          });
        }
      } finally {
        if (!controller.signal.aborted) {
          inFlight = false;
          // Keep one request in flight. Coalesce bursts only in the visible turn.
          const following = (streamVersion !== undefined || awaitingStart) && followLive();
          const active = !document.hidden && (busy || (version !== -1 && pendingReply.current));
          const switched = currentBoard() && currentBoard() !== lesson;
          next = window.setTimeout(sync, switched ? 0 : following ? 90 : active ? 250 : 1600);
        }
      }
    };
    // A remount briefly has no ready lesson. Avoid reading the entire chat
    // twice. A slow or blocked board still gets a context-free poll.
    wakePoll.current = () => {
      if (inFlight || previousLesson === currentBoard()) return;
      clearTimeout(next);
      void sync();
    };
    if (currentBoard()) void sync();
    else next = window.setTimeout(sync, 120);
    return () => { wakePoll.current = undefined; controller.abort(); clearTimeout(next); };
  }, [refreshVersion, selection]);

  const target = selecting ?? selection;
  const selected = !target || snapshot?.conversationId === target ? snapshot?.conversationId : undefined;
  const loadingConversation = !selected && snapshot?.status.phase !== 'unavailable' ? target : undefined;
  const conversation = snapshot?.conversations?.find(item => item.id === selected);
  const recipient = useRef<{id?: string; connectionId?: string; lessonId?: string}>(undefined);
  recipient.current = {id: selected, connectionId: snapshot?.connectionId, lessonId: viewLessonId};
  const edit = selected ? edits.current.get(selected) : undefined;
  const readDraft = () => edit?.value ?? emptyDraft;
  const recall = recallSelection && recallSelection.conversationId === selected
    && recallSelection.revision === snapshot?.revision && recallSelection.connectionId === snapshot?.connectionId
    && snapshot?.status.phase === 'connected' ? recallSelection.indices : [];
  useEffect(() => { setRecallSelection(undefined); }, [selected, snapshot?.connectionId, snapshot?.status.phase]);

  function postConversation(change: ConversationChange | {op: 'draft'; conversationId: string; draftVersion: number; draft: ChatDraft | null}) {
    const request = conversationWrites.current.then(() => chatAction<ChangeResult>('conversation', change));
    conversationWrites.current = request.then(() => undefined, () => undefined);
    return request;
  }

  function flushDraft(id: string, item: DraftEdit, typing = false): Promise<void> {
    if (typing && !document.hidden) item.typing ??= collectTyping();
    else item.typing?.flush();
    if (item.writing) return item.writing;
    const recovering = !!item.error;
    item.writing = (async () => {
      while (item.saved !== item.value) {
        if (item.typing) {
          await item.typing.ready;
          item.typing = undefined;
        }
        const value = item.value;
        const hasDraft = value.inputReferences?.length || value.text || value.attachments.length || value.saved.length;
        const result = await postConversation({
          op: 'draft', conversationId: id, draftVersion: item.version, draft: hasDraft ? value : null,
        });
        if (result.conversationId !== id || result.draftVersion === undefined) throw Error('Der Entwurf konnte nicht gespeichert werden.');
        item.version = result.draftVersion;
        item.saved = value;
      }
      item.error = undefined;
    })().catch(error => {
      item.error = (error as Error).message;
      throw error;
    }).finally(() => {
      item.typing?.flush();
      item.typing = undefined;
      item.writing = undefined;
      item.conflictVersion = undefined;
      // A successful ordinary write changes only the private receipt.
      if (recovering || item.error) notifyDraftStatus();
    });
    return item.writing;
  }

  async function queueDraftFiles(id: string, read: () => Promise<boolean>, fail: (reason: unknown) => void) {
    const batch = Promise.resolve(fileReads.current.get(id)).then(read).catch(reason => {
      fail(reason);
      return undefined;
    });
    fileReads.current.set(id, batch);
    notifyDraftStatus();
    try { return await batch; }
    finally {
      if (fileReads.current.get(id) === batch) {
        fileReads.current.delete(id);
        notifyDraftStatus();
      }
    }
  }

  async function draftsSaved() {
    // Switching conversations can leave a failed draft outside the visible panel.
    // Wait for each writer's follow-up edits without retrying a version conflict.
    // A selected file becomes a draft edit only after its bytes arrive.
    const reads = await Promise.all(fileReads.current.values());
    while (true) {
      const items = [...edits.current.values()];
      for (const item of items) item.typing?.flush();
      const writers = items.flatMap(item => item.writing ? [item.writing] : []);
      if (!writers.length) return reads.every(Boolean) && items.every(item => item.saved === item.value);
      await Promise.allSettled(writers);
    }
  }

  function updateDraft(id: string, value: ChatDraft, typing = false) {
    const item = edits.current.get(id);
    if (!item) return;
    item.value = value;
    draftChanges.notify();
    if (!item.error) void flushDraft(id, item, typing).catch(() => undefined);
  }

  function adoptDraft(id: string, version: number, value: ChatDraft) {
    const prior = edits.current.get(id)?.value.clientTurnId;
    if (prior && prior !== value.clientTurnId) attempts.current.delete(prior);
    edits.current.set(id, {version, value, saved: value});
  }

  function acknowledgeSend(id: string, turnId: string, submitted?: DraftEdit) {
    attempts.current.delete(turnId);
    const item = edits.current.get(id);
    if (item?.value.clientTurnId !== turnId || (submitted && submitted !== item)) return;
    updateDraft(id, emptyDraft);
    return item.writing;
  }

  function observeConversation(id: string, fresh: ChatState) {
    const item = edits.current.get(id);
    const version = fresh.draftVersion;
    if (version !== undefined && (!item || version > item.version)) {
      if (item?.writing) {
        // The next poll omits unchanged drafts. If another window saved after
        // this write, request a full snapshot once our own version is known.
        void item.writing.then(() => {
          if (edits.current.get(id) === item && version > item.version) refresh();
        }, () => { /* Keep the local edit for explicit conflict recovery. */ });
      } else if (!item || item.saved === item.value) {
        adoptDraft(id, version, restoredDraft(fresh.draft));
      }
    }
    // A recorded turn acknowledges the submitted draft, even while running.
    // Only its final state can release a send waiting on the HTTP response.
    const turnId = edits.current.get(id)?.value.clientTurnId;
    if (turnId && fresh.messages?.some(message => message.turnId === turnId)) {
      acknowledgeSend(id, turnId);
    }
    const pending = pendingReply.current;
    if (!fresh.busy && pending?.conversationId === id && fresh.messages?.some(message =>
      message.turnId === pending.turnId && (message.status === 'completed' || message.status === 'interrupted'))) {
      pending.finish(fresh.suggestionTurnId === pending.turnId);
    }
  }

  async function readConversation(id: string, signal?: AbortSignal) {
    const query = new URLSearchParams({conversationId: id, version: '-1'});
    const fresh = await parsed<ChatState>(await fetch(endpoint + 'state?' + query, {
      headers: {'X-Tafelraum-Agent': '1', ...await chatHeaders()}, signal,
    }));
    if (fresh.conversationId !== id || fresh.draftVersion === undefined) throw Error('Dieses Gespräch ist nicht verfügbar.');
    return {...fresh, draftVersion: fresh.draftVersion};
  }

  async function retryDraft(id: string, choice?: 'load' | 'replace') {
    const item = edits.current.get(id);
    if (!item?.error || item.writing) return;
    const {value, version, conflictVersion} = item;
    const fresh = await readConversation(id);
    if (recipient.current?.id !== id || edits.current.get(id) !== item || item.writing || item.value !== value
      || item.version !== version || item.conflictVersion !== conflictVersion || !item.error) return;
    const remote = restoredDraft(fresh.draft);
    const latest = fresh.draftVersion;
    const sent = value.clientTurnId && fresh.messages?.some(message => message.turnId === value.clientTurnId);
    if (choice === 'load' || sameDraft(value, remote) || sent) {
      // A lost save acknowledgement needs no write. A completed send may
      // already have been followed by another window's next draft.
      adoptDraft(id, latest, remote);
      observeConversation(id, fresh);
      notifyDraftStatus();
      return;
    }
    if (latest !== version && (choice !== 'replace' || conflictVersion !== latest)) {
      // If the stored draft changed again, ask for a fresh decision.
      item.conflictVersion = choice === 'replace' ? undefined : latest;
      notifyDraftStatus();
      return;
    }
    // A concurrent poll can render the editor while the replacement is still
    // pending. Keep the error and the choice visible until the write settles.
    item.version = latest;
    const writing = flushDraft(id, item);
    notifyDraftStatus();
    await writing;
  }

  function canManageDraft(id: string) {
    const item = edits.current.get(id);
    return pendingRef.current !== id && !fileReads.current.has(id) && !item?.error && !item?.value.clientTurnId;
  }

  async function changeConversation(change: ConversationChange) {
    // Only selection can supersede selection. Keep the draft barrier and
    // serialize host writes, even when a later click overtakes a pending POST.
    const previous = changingRef.current;
    if (previous && (previous.op !== 'select' || change.op !== 'select')) return;
    changingRef.current = change;
    setChangeInFlight(change);
    if (previous) return;
    try {
      // A file read can finish after selection moves on. Its draft write must
      // succeed before moving that conversation to the bin, where edits are rejected.
      if (change.op === 'trash' && change.conversationId !== selected) {
        const writer = edits.current.get(change.conversationId)?.writing;
        if (writer) await writer;
      }
      const current = selected ? edits.current.get(selected) : undefined;
      // Preserve the draft before an explicit switch. In-flight model work is
      // independent and can continue while another conversation is selected.
      if (selected && current && !current.error) await flushDraft(selected, current);
      let result: ChangeResult;
      for (;;) {
        change = changingRef.current;
        try {
          result = await postConversation(change);
          if (change.op === 'select' && result.conversationId !== change.conversationId) {
            throw Error('Dieses Gespräch ist nicht verfügbar.');
          }
        } catch (error) {
          if (change !== changingRef.current) continue;
          // An overtaken write may have moved the host default. Keep the
          // last visible thread on screen when the final selection fails.
          if (change.op === 'select' && selected) setSelection(selected);
          throw error;
        }
        if (change === changingRef.current) break;
      }
      if (change.op === 'select' || change.op === 'create' || (change.op === 'purge' && selected === change.conversationId)) {
        setRecallSelection(undefined);
        setSelection(result.conversationId);
      }
      if (change.op === 'purge') {
        const turnId = edits.current.get(change.conversationId)?.value.clientTurnId;
        if (turnId) attempts.current.delete(turnId);
        edits.current.delete(change.conversationId);
      }
    } finally {
      changingRef.current = undefined;
      setChangeInFlight(undefined);
      refresh();
    }
  }

  async function reconcileSend(id: string, item: DraftEdit, clientTurnId: string) {
    const fresh = await readConversation(id);
    observeConversation(id, fresh);
    if (edits.current.get(id) !== item || item.value.clientTurnId !== clientTurnId) return;
    return fresh;
  }

  async function resetSend() {
    const id = selected;
    const draft = readDraft();
    const clientTurnId = draft.clientTurnId;
    if (!id || !edit || edits.current.get(id) !== edit || !clientTurnId || pendingRef.current) return;
    pendingRef.current = id;
    setPending({id});
    try {
      const fresh = await reconcileSend(id, edit, clientTurnId);
      if (!fresh) return;
      if (fresh.busy) throw Error('Warte, bis der laufende Auftrag beendet ist.');
      attempts.current.delete(clientTurnId);
      updateDraft(id, {...draft, clientTurnId: undefined});
      setRecallSelection(undefined);
      await flushDraft(id, edit);
    } finally {
      pendingRef.current = undefined;
      setPending(undefined);
      refresh();
    }
  }

  async function changeModel(model: string, effort?: string) {
    if (switchingModel || pendingRef.current || snapshot?.busy || !snapshot?.connectionId ||
        snapshot.status.phase !== 'connected' || !snapshot.status.models?.some(item => item.slug === model)) throw Error();
    const {connectionId} = snapshot;
    setModelChangeConnection(connectionId);
    try {
      const result = await chatAction<{model: string; effort?: string}>('model', {model, effort}, connectionId);
      if (result.model !== model) throw Error();
      setSnapshot(current => current?.connectionId === connectionId
        ? {...current, status: {...current.status, model, effort: result.effort}} : current);
    } finally {
      setModelChangeConnection(current => current === connectionId ? undefined : current);
      if (recipient.current?.connectionId === connectionId) refresh();
    }
  }

  async function send(teamwork = false) {
    const id = selected;
    const draft = readDraft();
    if (!id || !edit || edits.current.get(id) !== edit || switchingModel || pendingRef.current
      || !draft.text.trim() || snapshot?.busy || snapshot?.status.phase !== 'connected') return;
    const connectionId = snapshot.connectionId;
    const effort = snapshot.status.effort;
    const model = snapshot.status.models?.length ? snapshot.status.model : undefined;
    const revision = recall.length ? snapshot.revision : undefined;
    const clientTurnId = draft.clientTurnId ?? crypto.randomUUID();
    const turnDraft = draft.clientTurnId ? draft : {...draft, clientTurnId};
    const attempt = {teamwork: draft.clientTurnId ? attempts.current.get(clientTurnId)?.teamwork === true : teamwork,
      draft: turnDraft, model, effort, connectionId, lessonId: viewLessonId, recall, revision};
    const {text, attachments, saved, contextLessonId} = turnDraft;
    const hasLessonContext = saved.length > 0;
    pendingRef.current = id;
    setPending({id, send: {turnId: clientTurnId, connectionId, lessonId: viewLessonId, question: text.trim()}});
    try {
      if (draft.clientTurnId) {
        const fresh = await reconcileSend(id, edit, clientTurnId);
        if (!fresh) return;
        if (!canRetrySend(attempts.current.get(clientTurnId), attempt, fresh)) {
          throw Error('Setze den Sendeversuch zurück und prüfe den Entwurf vor dem erneuten Senden.');
        }
        if (fresh.busy) throw Error('Warte, bis der laufende Auftrag beendet ist.');
      } else {
        updateDraft(id, turnDraft);
      }
      if (edit.error) throw Error(edit.error);
      await flushDraft(id, edit);
      if (recipient.current?.connectionId !== connectionId) throw Error('Die ChatGPT-Verbindung wurde geändert.');
      if (recipient.current?.lessonId !== viewLessonId) throw Error('Die Stunde wurde gewechselt. Prüfe das Ziel und sende erneut.');
      attempts.current.set(clientTurnId, attempt);
      const request = chatAction<TurnReply>('turn', {
        ...(lessonChatMode === 'personal' && embeddedApps.length
          ? {browserApps: embeddedApps.map(({name, directUrl}) => ({name, directUrl}))} : {}),
        conversationId: id, text: text.trim(), clientTurnId, ...(attempt.teamwork && {teamwork: true}), ...(model && {model, effort}), lessonId: viewLessonId, attachments, saved, keep: false,
        ...(turnDraft.inputReferences?.length && {inputReferences: turnDraft.inputReferences}),
        ...(hasLessonContext ? {contextLessonId} : {}), ...(recall.length ? {recall, revision} : {}),
        ...(recall.length ? {legacyRecallConfirmed: true} : {}),
      }, connectionId);
      // A terminal record is authoritative even when the POST reply stalls.
      // Scope the wakeup to this send so a late reply cannot unlock another.
      const polled = new Promise<TurnReply>(resolve => {
        pendingReply.current = {conversationId: id, turnId: clientTurnId,
          finish: canSuggest => resolve({conversationId: id, turnId: clientTurnId, canSuggest})};
      });
      refresh();
      const result = await Promise.race([request, polled]);
      if (result.conversationId !== id || result.turnId !== clientTurnId) throw Error('Die Antwort konnte dem Auftrag nicht zugeordnet werden.');
      await acknowledgeSend(id, clientTurnId, edit);
      setRecallSelection(current => current?.conversationId === id && current.indices === recall ? undefined : current);
      if (result.canSuggest && suggestions) return clientTurnId;
    } finally {
      pendingReply.current = undefined;
      pendingRef.current = undefined;
      setPending(undefined);
      refresh();
    }
  }

  function toggleRecall(index: number) {
    if (!selected || !snapshot || pendingRef.current === selected || !isLegacyChatExchange(snapshot.messages?.[index])) return;
    const indices = recall.includes(index) ? recall.filter(value => value !== index) : [...recall, index];
    setRecallSelection({conversationId: selected, connectionId: snapshot.connectionId, revision: snapshot.revision, indices});
  }

  const running = snapshot?.running;
  // A local echo is presentation only. The saved exchange remains the
  // acknowledgement, including when a failed send is being reconciled.
  const submitted = pending?.send;
  const sending = submitted && pending.id === selected && submitted.lessonId === viewLessonId
    && snapshot?.status.phase === 'connected' && snapshot.connectionId === submitted.connectionId
    && conversation?.status === 'active' && !running && !snapshot.messages?.some(row => row.turnId === submitted.turnId)
    ? submitted : undefined;
  return {
    enabled: Boolean(lessonChatMode),
    suggestionTurnId: snapshot?.suggestionTurnId,
    suggestions, toggleSuggestions() {
      setSuggestions(!suggestions);
      try { localStorage.setItem('tafelraum.chat.suggestions', suggestions ? 'off' : 'on'); }
      catch { /* The preference still applies in this window. */ }
    },
    status: lessonChatMode === 'practice' ? practiceStatus : snapshot?.status, connected: snapshot?.status.phase === 'connected', connectionId: snapshot?.connectionId,
    automation: snapshot?.status.phase === 'connected' ? snapshot.automation : undefined,
    undoEffectId: snapshot?.lessonId === viewLessonId && snapshot?.status.phase === 'connected' ? snapshot.undoEffectId : undefined,
    workMode: snapshot?.status.phase === 'connected' ? snapshot.workMode : undefined,
    workModeError: Boolean(snapshot?.workModeError),
    manualRights: Boolean(snapshot?.connectionId && manualConnection === snapshot.connectionId),
    setManualRights: (manual: boolean) => setManualConnection(manual ? snapshot?.connectionId : undefined),
    collection: snapshot?.status.phase === 'connected' ? snapshot.collection : undefined,
    answerSource: running?.conversationId === selected ? snapshot?.answerSource : undefined,
    busy: Boolean(snapshot?.busy), running, activeTurn: running && running.conversationId === selected && 'question' in running ? running : undefined,
    conversation, conversations: snapshot?.conversations ?? [], skippedLegacy: snapshot?.skippedLegacy ?? 0,
    changeConversation, changing: !!changeInFlight, selecting, loadingConversation,
    practiceModels, practicePrompt,
    messages: practiceMessages ?? (selected ? snapshot?.messages ?? [] : []),
    context: snapshot?.lessonId === viewLessonId ? snapshot?.context ?? [] : [],
    canManageDraft, queueDraftFiles, readingFiles: (id: string) => fileReads.current.has(id),
    readDraft, subscribeDraft: draftChanges.subscribe, draftsSaved, draftError: edit?.error, retryingDraft: Boolean(edit?.error && edit.writing),
    draftConflict: edit?.conflictVersion !== undefined, pending: pending?.id, sending, recall, toggleRecall,
    editDraft: (id: string, patch: (value: ChatDraft) => Partial<ChatDraft>) => {
      const item = edits.current.get(id);
      if (!item || item.value.clientTurnId || pendingRef.current === id) return;
      const change = patch(item.value);
      const typing = Boolean(change.text) && Object.keys(change).length === 1;
      updateDraft(id, {...item.value, ...change, clientTurnId: undefined}, typing);
    },
    retryTeamwork: !!edit?.value.clientTurnId && attempts.current.get(edit.value.clientTurnId)?.teamwork === true,
    retryDraft, resetSend, send, refresh, switchingModel, changeModel,
    isCurrent: (id: string | undefined, connectionId: string | undefined, sourceLesson?: string) =>
      recipient.current?.id === id && recipient.current?.connectionId === connectionId
      && (sourceLesson === undefined || recipient.current?.lessonId === sourceLesson),
  };
}

export type LessonChat = ReturnType<typeof useLessonChat>;

export function previewFile(file: File): Promise<PreviewFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onabort = reader.onerror = () => reject(Error('Die Datei konnte nicht gelesen werden.'));
    reader.onload = () => resolve({name: file.name, type: file.type, data: String(reader.result).split(',')[1]});
    reader.readAsDataURL(file);
  });
}
