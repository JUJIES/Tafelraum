import {validSentenceRequest} from '../sentence-check-contract.mjs';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

declare global {
  interface Window {
    tafelraumConsumeTeacherAiAction?: (id:string, digest:string, protocol:string) => boolean;
  }
}

export function aiWindow() {
  if (!isTauri() || window !== window.top || !/Macintosh|Mac OS X/.test(navigator.userAgent)) return null;
  let label:string;
  try { label=getCurrentWindow().label; } catch { return null; }
  if (label === 'main' && ['/', '/index.html'].includes(location.pathname)) return 'main';
  if (label === 'room-canvas' && location.pathname === '/room.html') return 'room-canvas';
  return null;
}

let supported: Promise<boolean> | undefined;
export function hasNativeAi() {
  if (!aiWindow()) return Promise.resolve(false);
  return supported ??= invoke<{updateChannel:string}>('desktop_update_overview')
    .then(({updateChannel}) => ['colleagues', 'public', 'development'].includes(updateChannel))
    .catch(() => false);
}

export type Capability = {protocol:'video-lab-v1'|'tafelraum-v1'; projectId:string};
type TeacherRequest = {
  method:'POST';
  url:string;
  body:string;
  capability:Capability;
  signal:AbortSignal;
  current?:()=>boolean;
};

// A UUID identifies an action, it cannot approve it. Only the native process
// can return the answer to the server over its private per-session pipe.
export async function teacherRequest(event:Event, request:TeacherRequest) {
  const {method, url, body, capability, signal, current=()=>true} = request;
  if (method!=='POST'||!/^\/api\/archive\/lessons\/[^/?#]+\/materials\/interactive\/[^/?#]+\/sentence-check$/.test(url)
    || !['tafelraum-v1','video-lab-v1'].includes(capability?.protocol)
    || !validSentenceRequest(JSON.parse(body),capability.projectId)) throw Error('Unavailable');
  const scope = JSON.stringify([method, url, capability.protocol, capability.projectId, body]);
  return withTeacherAiAction(event, {protocol: capability.protocol, scope, signal, current}, id =>
    fetch(url, {method, headers:{'X-Tafelraum-Teacher-Action':id,'Content-Type':'application/json'},
      body, signal, redirect:'error', mode:'same-origin', cache:'no-store'}));
}

type TeacherAiScope = {
  protocol: Capability['protocol'] | 'media-v1' | 'search-v1' | 'image-v1';
  scope: string;
  signal?: AbortSignal;
  current?: () => boolean;
};

export async function withTeacherAiAction<T>(
  event: Event, {protocol, scope, signal, current = () => true}: TeacherAiScope, submit: (id: string) => Promise<T>,
): Promise<T> {
  const active = () => !signal?.aborted && current() && document.hasFocus() && navigator.userActivation?.isActive;
  if (!event.isTrusted || aiWindow() !== 'main' || !active() || !await hasNativeAi()) throw Error('Unavailable');
  const id = crypto.randomUUID();
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope));
  const hash = Array.from(new Uint8Array(bytes), value=>value.toString(16).padStart(2,'0')).join('');
  if (!active() || window.tafelraumConsumeTeacherAiAction) throw Error('Unavailable');
  const expires = performance.now() + 3000;
  let settle: (accepted: boolean) => void;
  const consumed = new Promise<boolean>(resolve => { settle = resolve; });
  function clear() {
    if (window.tafelraumConsumeTeacherAiAction === consume) delete window.tafelraumConsumeTeacherAiAction;
    clearTimeout(timer);
    signal?.removeEventListener('abort', clear);
    settle(false);
  }
  function consume(action:string, digest:string, purpose:string) {
    if (action !== id || window.tafelraumConsumeTeacherAiAction !== consume) return false;
    const accepted = purpose === protocol && digest === hash && performance.now() < expires && active();
    settle(accepted);
    clear();
    return accepted;
  }
  window.tafelraumConsumeTeacherAiAction = consume;
  const timer = window.setTimeout(clear, 3000);
  signal?.addEventListener('abort', clear, {once:true});
  try {
    const result = await submit(id);
    // The chat acknowledges receipt before the host requests native confirmation.
    if ((protocol === 'media-v1' || protocol === 'search-v1' || protocol === 'image-v1') && !await consumed) throw Error('Unavailable');
    return result;
  } finally { clear(); }
}
