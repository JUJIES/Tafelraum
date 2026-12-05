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
    .then(({updateChannel}) => updateChannel === 'colleagues' || updateChannel === 'public')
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
  const active = () => !signal.aborted && current() && document.hasFocus() && navigator.userActivation?.isActive;
  if (!event.isTrusted || aiWindow() !== 'main' || !active() || !await hasNativeAi()) throw Error('Unavailable');
  const id = crypto.randomUUID();
  const scope = JSON.stringify([method, url, capability.protocol, capability.projectId, body]);
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope));
  const hash = Array.from(new Uint8Array(bytes), value=>value.toString(16).padStart(2,'0')).join('');
  if (!active() || window.tafelraumConsumeTeacherAiAction) throw Error('Unavailable');
  const expires = performance.now() + 3000;
  function clear() {
    if (window.tafelraumConsumeTeacherAiAction === consume) delete window.tafelraumConsumeTeacherAiAction;
    clearTimeout(timer);
    signal.removeEventListener('abort', clear);
  }
  function consume(action:string, digest:string, protocol:string) {
    if (action !== id || window.tafelraumConsumeTeacherAiAction !== consume) return false;
    clear();
    return protocol === capability.protocol && digest === hash && performance.now() < expires && active();
  }
  window.tafelraumConsumeTeacherAiAction = consume;
  const timer = window.setTimeout(clear, 3000);
  signal.addEventListener('abort', clear, {once:true});
  try {
    return await fetch(url, {method, headers:{'X-Tafelraum-Teacher-Action':id,'Content-Type':'application/json'},
      body, signal, redirect:'error', mode:'same-origin', cache:'no-store'});
  } finally { clear(); }
}
