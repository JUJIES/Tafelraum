import {embeddedApps} from './embedded-apps';
import {useEffect, useRef, useState} from 'react';

export const lessonChatMode = typeof document === 'undefined' ? undefined : document.querySelector<HTMLMetaElement>('meta[name="tafelraum-lesson-chat"]')?.content;
export const lessonChatSettingsReturn = lessonChatMode === 'chatgpt' && new URLSearchParams(location.search).has('agent-settings');
const endpoint = '/_agent-experiment/';

export type ChatReference = {lessonId: string; title: string} & (
  {kind: 'lesson'} | {kind: 'material'; path: string; archivePath?: string; legacyFileName?: string} | {kind: 'clip'; clipId: string}
);
export type ContextFile = {id: string; name: string; type: string; size: number};
export type PreviewFile = Pick<ContextFile, 'name' | 'type'> & {data: string};
type Question = {id: string; question: string; isOther: boolean; options: {label: string; description: string}[] | null};
type ChatMediaApproval = {scopeId: string; estimatedCents?: number; previousUncertainCents?: number; previousUncertain?: boolean} & (
  {kind: 'image'; references?: {path: string; sha256: string}[]; size: string; prompt: string; background?: 'transparent'} | {kind: 'speech'; voice: string; dialogue?: boolean; direction?: string; segments: (string | {text: string; voice?: string; direction?: string})[]}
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
        if (url.protocol !== 'https:' || url.username || url.password || sources.has(url.href)) continue;
        sources.set(url.href, {title, url, artifactId: typeof source.artifactId === 'string' ? source.artifactId : undefined});
      } catch {
        // Ignore invalid source URLs from the response.
      }
    }
  }
  return [...sources.values()];
}
type ChatTurnIdentity = {id: string; conversationId: string; pendingRequestId?: string; pendingApprovalId?: string};
export type ActiveChatTurn = ChatTurnIdentity & Pick<ChatExchange, 'question' | 'answer' | 'attachments' | 'steering'> & {
  progress: string; pending?: ChatRequest; steerable?: boolean;
};
export type Conversation = {
  id: string; title: string; revision: number; status: 'active' | 'archived' | 'trash'; updatedAt?: string | null;
};
export type DraftFile = Omit<PreviewFile, 'type'> & {type?: string};
export type ChatDraft = {
  text: string; attachments: DraftFile[]; saved: string[]; keep: boolean; contextLessonId?: string; clientTurnId?: string;
};
export const emptyDraft: ChatDraft = {text: '', attachments: [], saved: [], keep: false};
type DraftEdit = {value: ChatDraft; version: number; saved?: ChatDraft; writing?: Promise<void>; error?: string};
type ConversationChange =
  | {op: 'create'}
  | {op: 'select'; conversationId: string}
  | {op: 'rename' | 'archive' | 'restore' | 'trash' | 'purge'; conversationId: string; revision: number; title?: string; confirmed?: boolean};
type SendAttempt = {
  draft: ChatDraft; model?: string; effort?: string; connectionId?: string; lessonId?: string; recall: number[]; revision?: number;
};
type ChangeResult = {conversationId?: string; revision?: number; draftVersion?: number};
export type WorkMode = 'draft' | 'confirm' | 'prepare';
type ChatState = {
  lessonId: string; status: {phase: string; attemptId?: string; device?: {verificationUrl: string; userCode: string}; detail?: string; model?: string; effort?: string; searchAvailable?: boolean; models?: {slug: string; label: string; efforts?: string[]}[]; email?: string; canDisconnect?: boolean}; busy: boolean;
  chatVersion: number; suggestionTurnId?: string; collection?: boolean; workMode?: WorkMode; undoEffectId?: string; workModeError?: boolean; skippedLegacy?: number; connectionId?: string; bootstrap?: boolean; running?: ChatTurnIdentity | ActiveChatTurn;
  conversations?: Conversation[]; conversationId?: string; revision?: number; draftVersion?: number; draft?: ChatDraft | null;
  messages?: ChatExchange[]; context?: ContextFile[]; automation?: import('./ChatAutomation').AutomationState;
};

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
      ...(connectionId ? {'X-Tafelraum-Chat-Connection': connectionId} : {}), ...await chatHeaders()}, body: JSON.stringify(value),
  }));
}

export function useLessonChat(lessonId: string, viewLessonId?: string) {
  // Session-only presentation state. The host remains the sole authority for every grant.
  const [suggestions, setSuggestions] = useState(() => {
    try { return localStorage.getItem('tafelraum.chat.suggestions') !== 'off'; }
    catch { return true; }
  });
  const [manualConnection, setManualConnection] = useState<string>();
  const [snapshot, setSnapshot] = useState<ChatState>();
  const [selection, setSelection] = useState<string>();
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [switchingModel, setSwitchingModel] = useState(false);
  const [changing, setChanging] = useState(false);
  const changingRef = useRef(false);
  const [pending, setPending] = useState<string>();
  const pendingRef = useRef<string>(undefined);
  const [, renderDraft] = useState(0);
  const edits = useRef(new Map<string, DraftEdit>());
  const attempts = useRef(new Map<string, SendAttempt>());
  const conversationWrites = useRef(Promise.resolve());
  const [recallSelection, setRecallSelection] = useState<{conversationId: string; connectionId?: string; revision?: number; indices: number[]}>();
  const refresh = () => setRefreshVersion(value => value + 1);
  const notifyDraft = () => renderDraft(value => value + 1);

  useEffect(() => {
    if (!lessonChatMode) return;
    const controller = new AbortController();
    let version = -1;
    let next = 0;
    const sync = async () => {
      let busy = false;
      try {
        const query = new URLSearchParams({lesson: viewLessonId ?? '', version: String(version)});
        if (selection) query.set('conversationId', selection);
        const response = await fetch(endpoint + 'state?' + query, {
          headers: {'X-Tafelraum-Agent': '1', ...await chatHeaders()}, signal: controller.signal,
        });
        if (selection && response.status === 404 && !controller.signal.aborted) {
          setSnapshot(undefined);
          setSelection(undefined);
          return;
        }
        const fresh = await parsed<ChatState>(response);
        if (controller.signal.aborted) return;
        busy = fresh.busy;
        const full = version !== fresh.chatVersion;
        version = fresh.chatVersion;
        const id = fresh.conversationId;
        if (id && full && fresh.draftVersion !== undefined) {
          const edit = edits.current.get(id);
          if (!edit || (edit.saved === edit.value && !edit.writing && fresh.draftVersion > edit.version)) {
            // Older drafts could opt into saving new files to the lesson.
            // Retain references to existing files, never inherit a hidden opt-in.
            const restored = fresh.draft ?? emptyDraft;
            const value = restored.keep ? {...restored, keep: false,
              contextLessonId: restored.saved.length ? restored.contextLessonId : undefined} : restored;
            edits.current.set(id, {value, saved: value, version: fresh.draftVersion});
          }
          // The host stores a turn before starting work. This also acknowledges a
          // send whose HTTP response was lost or interrupted by a reload.
          const current = edits.current.get(id);
          if (current?.value.clientTurnId && fresh.messages?.some(message => message.turnId === current.value.clientTurnId)) {
            attempts.current.delete(current.value.clientTurnId);
            updateDraft(id, emptyDraft);
          }
        }
        setSnapshot(previous => {
          const sameConversation = previous?.conversationId === fresh.conversationId;
          const sameContext = !!previous && previous.lessonId === fresh.lessonId && previous.connectionId === fresh.connectionId
            && fresh.status.phase === 'connected';
          return {...fresh,
            conversations: fresh.conversations ?? previous?.conversations,
            skippedLegacy: fresh.skippedLegacy ?? previous?.skippedLegacy,
            messages: fresh.messages ?? (sameConversation ? previous?.messages : undefined),
            context: full ? fresh.context : sameContext ? previous?.context : undefined,
          };
        });
        // The original offline fixture opens its start lesson once the canvas is ready.
        if (fresh.bootstrap && lessonId === 'lesson-start' && !busy) await chatAction('lesson');
      } catch {
        if (!controller.signal.aborted) {
          version = -1;
          setSnapshot(previous => previous && {...previous, status: {phase: 'unavailable'}, running: undefined, context: undefined});
        }
      } finally {
        if (!controller.signal.aborted) next = window.setTimeout(sync, busy && !document.hidden ? 250 : 1600);
      }
    };
    void sync();
    return () => { controller.abort(); clearTimeout(next); };
  }, [lessonId, viewLessonId, refreshVersion, selection]);

  const selected = !selection || snapshot?.conversationId === selection ? snapshot?.conversationId : undefined;
  const conversation = snapshot?.conversations?.find(item => item.id === selected);
  const recipient = useRef<{id?: string; connectionId?: string; lessonId?: string}>(undefined);
  recipient.current = {id: selected, connectionId: snapshot?.connectionId, lessonId: viewLessonId};
  const edit = selected ? edits.current.get(selected) : undefined;
  const draft = edit?.value ?? emptyDraft;
  const recall = recallSelection && recallSelection.conversationId === selected
    && recallSelection.revision === snapshot?.revision && recallSelection.connectionId === snapshot?.connectionId
    && snapshot?.status.phase === 'connected' ? recallSelection.indices : [];
  useEffect(() => { setRecallSelection(undefined); }, [selected, snapshot?.connectionId, snapshot?.status.phase]);

  function postConversation(change: ConversationChange | {op: 'draft'; conversationId: string; draftVersion: number; draft: ChatDraft | null}) {
    const request = conversationWrites.current.then(() => chatAction<ChangeResult>('conversation', change));
    conversationWrites.current = request.then(() => undefined, () => undefined);
    return request;
  }

  function flushDraft(id: string, item: DraftEdit): Promise<void> {
    if (item.writing) return item.writing;
    item.writing = (async () => {
      while (item.saved !== item.value) {
        const value = item.value;
        const hasDraft = value.text || value.attachments.length || value.saved.length;
        const result = await postConversation({
          op: 'draft', conversationId: id, draftVersion: item.version, draft: hasDraft ? value : null,
        });
        if (result.conversationId !== id || result.draftVersion === undefined) throw Error('Der Entwurf konnte nicht gespeichert werden.');
        item.version = result.draftVersion;
        item.saved = value;
      }
    })().catch(error => {
      item.error = (error as Error).message;
      throw error;
    }).finally(() => {
      item.writing = undefined;
      notifyDraft();
    });
    return item.writing;
  }

  function updateDraft(id: string, value: ChatDraft) {
    const item = edits.current.get(id);
    if (!item) return;
    item.value = value;
    notifyDraft();
    if (!item.error) void flushDraft(id, item).catch(() => undefined);
  }

  async function readConversation(id: string) {
    const query = new URLSearchParams({conversationId: id, version: '-1'});
    const fresh = await parsed<ChatState>(await fetch(endpoint + 'state?' + query, {
      headers: {'X-Tafelraum-Agent': '1', ...await chatHeaders()},
    }));
    if (fresh.conversationId !== id || fresh.draftVersion === undefined) throw Error('Dieses Gespräch ist nicht verfügbar.');
    return fresh;
  }

  async function retryDraft(id: string) {
    const item = edits.current.get(id);
    if (!item || item.writing) return;
    const version = item.version;
    // Explicit retry after a stale revision (e.g. another teacher window).
    const fresh = await readConversation(id);
    if (edits.current.get(id) !== item || item.writing || item.version !== version || !item.error) return;
    item.version = fresh.draftVersion!;
    item.error = undefined;
    await flushDraft(id, item);
  }

  async function changeConversation(change: ConversationChange) {
    if (changingRef.current) return;
    changingRef.current = true;
    setChanging(true);
    try {
      const current = selected ? edits.current.get(selected) : undefined;
      // Preserve the draft before an explicit switch. In-flight model work is
      // independent and can continue while another conversation is selected.
      if (selected && current && !current.error) await flushDraft(selected, current);
      const result = await postConversation(change);
      if (change.op === 'select' || change.op === 'create' || change.op === 'purge') {
        setRecallSelection(undefined);
        setSelection(result.conversationId);
      }
      if (change.op === 'purge') edits.current.delete(change.conversationId);
    } finally {
      changingRef.current = false;
      setChanging(false);
      refresh();
    }
  }

  async function reconcileSend(id: string, item: DraftEdit, clientTurnId: string) {
    const fresh = await readConversation(id);
    if (item.value.clientTurnId !== clientTurnId || fresh.messages?.some(message => message.turnId === clientTurnId)) {
      attempts.current.delete(clientTurnId);
      if (item.value.clientTurnId === clientTurnId) updateDraft(id, emptyDraft);
      return;
    }
    return fresh;
  }

  async function resetSend() {
    const id = selected;
    const clientTurnId = draft.clientTurnId;
    if (!id || !edit || !clientTurnId || pendingRef.current) return;
    pendingRef.current = id;
    setPending(id);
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
    setSwitchingModel(true);
    try {
      const result = await chatAction<{model: string; effort?: string}>('model', {model, effort}, connectionId);
      if (result.model !== model) throw Error();
      setSnapshot(current => current?.connectionId === connectionId
        ? {...current, status: {...current.status, model, effort: result.effort}} : current);
    } finally {
      setSwitchingModel(false);
      refresh();
    }
  }

  async function send() {
    const id = selected;
    if (!id || !edit || switchingModel || pendingRef.current || !draft.text.trim() || snapshot?.busy || snapshot?.status.phase !== 'connected') return;
    const connectionId = snapshot.connectionId;
    const effort = snapshot.status.effort;
    const model = snapshot.status.models?.length ? snapshot.status.model : undefined;
    const revision = recall.length ? snapshot.revision : undefined;
    const clientTurnId = draft.clientTurnId ?? crypto.randomUUID();
    const turnDraft = draft.clientTurnId ? draft : {...draft, clientTurnId};
    const {text, attachments, saved, contextLessonId} = turnDraft;
    const hasLessonContext = saved.length > 0;
    pendingRef.current = id;
    setPending(id);
    try {
      if (draft.clientTurnId) {
        const fresh = await reconcileSend(id, edit, clientTurnId);
        if (!fresh) return;
        const previous = attempts.current.get(clientTurnId);
        if (!previous || previous.draft !== turnDraft || previous.model !== model || previous.effort !== effort || fresh.status.effort !== effort
          || (model && model !== fresh.status.model) || previous.connectionId !== connectionId
          || fresh.connectionId !== connectionId || fresh.status.phase !== 'connected' || previous.lessonId !== viewLessonId
          || previous.revision !== revision || (recall.length && revision !== fresh.revision)
          || previous.recall.join(',') !== recall.join(',')) {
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
      attempts.current.set(clientTurnId, {draft: turnDraft, model, effort, connectionId, lessonId: viewLessonId, recall, revision});
      const request = chatAction<{conversationId: string; turnId: string; canSuggest?: boolean}>('turn', {
        ...(lessonChatMode === 'personal' && embeddedApps.length
          ? {browserApps: embeddedApps.map(({name, directUrl}) => ({name, directUrl}))} : {}),
        conversationId: id, text: text.trim(), clientTurnId, ...(model && {model, effort}), lessonId: viewLessonId, attachments, saved, keep: false,
        ...(hasLessonContext ? {contextLessonId} : {}), ...(recall.length ? {recall, revision} : {}),
        ...(recall.length ? {legacyRecallConfirmed: true} : {}),
      }, connectionId);
      refresh();
      const result = await request;
      if (result.conversationId !== id || result.turnId !== clientTurnId) throw Error('Die Antwort konnte dem Auftrag nicht zugeordnet werden.');
      attempts.current.delete(clientTurnId);
      if (edit.value.clientTurnId === clientTurnId) {
        updateDraft(id, emptyDraft);
        await flushDraft(id, edit);
      }
      setRecallSelection(current => current?.conversationId === id && current.indices === recall ? undefined : current);
      if (result.canSuggest && suggestions) return clientTurnId;
    } finally {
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
  return {
    enabled: Boolean(lessonChatMode),
    suggestionTurnId: snapshot?.suggestionTurnId,
    suggestions, toggleSuggestions() {
      setSuggestions(!suggestions);
      try { localStorage.setItem('tafelraum.chat.suggestions', suggestions ? 'off' : 'on'); }
      catch { /* The preference still applies in this window. */ }
    },
    status: snapshot?.status, connected: snapshot?.status.phase === 'connected', connectionId: snapshot?.connectionId,
    automation: snapshot?.status.phase === 'connected' ? snapshot.automation : undefined,
    undoEffectId: snapshot?.status.phase === 'connected' ? snapshot.undoEffectId : undefined,
    workMode: snapshot?.status.phase === 'connected' ? snapshot.workMode : undefined,
    workModeError: Boolean(snapshot?.workModeError),
    manualRights: Boolean(snapshot?.connectionId && manualConnection === snapshot.connectionId),
    setManualRights: (manual: boolean) => setManualConnection(manual ? snapshot?.connectionId : undefined),
    collection: snapshot?.status.phase === 'connected' ? snapshot.collection : undefined,
    busy: Boolean(snapshot?.busy), running, activeTurn: running && running.conversationId === selected && 'question' in running ? running : undefined,
    conversation, conversations: snapshot?.conversations ?? [], skippedLegacy: snapshot?.skippedLegacy ?? 0, changeConversation, changing,
    messages: selected ? snapshot?.messages ?? [] : [],
    context: snapshot?.lessonId === viewLessonId ? snapshot?.context ?? [] : [],
    draft, draftError: edit?.error, pending, recall, toggleRecall,
    editDraft: (id: string, patch: (value: ChatDraft) => Partial<ChatDraft>) => {
      const item = edits.current.get(id);
      if (item && !item.value.clientTurnId && pendingRef.current !== id) updateDraft(id, {...item.value, ...patch(item.value), clientTurnId: undefined});
    },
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
    reader.onerror = () => reject(Error('Die Datei konnte nicht gelesen werden.'));
    reader.onload = () => resolve({name: file.name, type: file.type, data: String(reader.result).split(',')[1]});
    reader.readAsDataURL(file);
  });
}
