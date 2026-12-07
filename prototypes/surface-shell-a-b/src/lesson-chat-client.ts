import {useEffect, useState} from 'react';

export const lessonChatMode = typeof document === 'undefined' ? undefined : document.querySelector<HTMLMetaElement>('meta[name="tafelraum-lesson-chat"]')?.content;
export const lessonChatSettingsReturn = lessonChatMode === 'chatgpt' && new URLSearchParams(location.search).has('agent-settings');
const endpoint = '/_agent-experiment/';

export type ChatReference = {lessonId: string; title: string} & (
  {kind: 'lesson'} | {kind: 'material'; path: string; archivePath?: string; legacyFileName?: string} | {kind: 'clip'; clipId: string}
);
export type ContextFile = {id: string; name: string; type: string; size: number};
export type PreviewFile = Pick<ContextFile, 'name' | 'type'> & {data: string};
type Question = {id: string; question: string; isOther: boolean; options: {label: string; description: string}[] | null};
export type ChatRequest = {id: string} & ({kind: 'approval'; text: string} | {kind: 'questions'; questions: Question[]});
export type ChatExchange = {
  question: string; answer: string; attachments?: string[]; interrupted?: boolean; progress?: string[];
  references?: ChatReference[]; sources?: {lesson: string; title: string; lessonId: string; path?: string}[];
};
export type ActiveChatTurn = Pick<ChatExchange, 'question' | 'answer' | 'attachments'> & {
  id: string; lessonId: string; progress: string; pending?: ChatRequest; pendingApprovalId?: string;
};
type ChatState = {
  lessonId: string; status: {phase: string; detail?: string; model?: string}; busy: boolean;
  chatVersion: number; bootstrap?: boolean; running?: ActiveChatTurn; messages?: ChatExchange[]; context?: ContextFile[];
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

export async function chatAction<T = unknown>(action: string, value: object = {}) {
  return parsed<T>(await fetch(endpoint + action, {
    method: 'POST', headers: {'Content-Type': 'application/json', ...await chatHeaders()}, body: JSON.stringify(value),
  }));
}

export function useLessonChat(lessonId: string) {
  const [snapshot, setSnapshot] = useState<ChatState>();
  const [requestedApproval, setRequestedApproval] = useState<{lessonId: string; id: string}>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!lessonChatMode) return;
    const controller = new AbortController();
    let version = -1;
    let next = 0;
    const sync = async () => {
      let busy = false;
      try {
        const query = new URLSearchParams({lesson: lessonId, version: String(version)});
        if (requestedApproval?.lessonId === lessonId) query.set('approval', requestedApproval.id);
        const fresh = await parsed<ChatState>(await fetch(endpoint + 'state?' + query, {
          headers: {'X-Tafelraum-Agent': '1', ...await chatHeaders()}, signal: controller.signal,
        }));
        if (controller.signal.aborted) return;
        busy = fresh.busy;
        version = fresh.status.phase === 'connected' ? fresh.chatVersion : -1;
        setSnapshot(previous => {
          if (previous?.lessonId === lessonId && !fresh.messages && previous.busy === fresh.busy
              && previous.status.phase === fresh.status.phase && previous.status.detail === fresh.status.detail
              && previous.status.model === fresh.status.model
              && JSON.stringify(previous.running) === JSON.stringify(fresh.running)) return previous;
          return {...fresh,
            messages: fresh.messages ?? (previous?.lessonId === lessonId ? previous.messages : undefined),
            context: fresh.context ?? (previous?.lessonId === lessonId ? previous.context : undefined),
          };
        });
        // The original offline fixture opens its start lesson once the canvas is ready.
        if (fresh.bootstrap && lessonId === 'lesson-start' && !busy) await chatAction('lesson');
      } catch {
        if (!controller.signal.aborted) setSnapshot(undefined);
      } finally {
        if (!controller.signal.aborted) next = window.setTimeout(sync, busy && !document.hidden ? 250 : 1600);
      }
    };
    void sync();
    return () => { controller.abort(); clearTimeout(next); };
  }, [lessonId, revision, requestedApproval]);
  return {
    enabled: Boolean(lessonChatMode && (lessonChatMode !== 'personal' || (snapshot && snapshot.status.phase !== 'disabled'))),
    status: snapshot?.status, connected: snapshot?.status.phase === 'connected',
    busy: Boolean(snapshot?.busy), running: snapshot?.lessonId === lessonId ? snapshot.running : undefined,
    requestApproval: (id: string) => setRequestedApproval({lessonId, id}),
    messages: snapshot?.lessonId === lessonId ? snapshot.messages ?? [] : [],
    context: snapshot?.lessonId === lessonId ? snapshot.context ?? [] : [],
    refresh: () => setRevision(value => value + 1),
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
