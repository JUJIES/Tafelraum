import {readBrowserCache, writeBrowserCache} from './browser-cache.ts';

const token = typeof document === 'undefined' ? undefined :
  document.querySelector<HTMLMetaElement>('meta[name="tafelraum-performance"]')?.content;
export const supportsPerformance = Boolean(token);
const nextKey = 'tafelraum-performance-next';
const listeners = new Set<() => void>();
const imagePhases = ['imageLocal', 'imageArchive', 'imageCache', 'imageWait'] as const;
type Phase = 'catalog' | 'merge' | 'board' | 'switch' | 'ready' | typeof imagePhases[number];
type Measurement = {phase: Phase; at: number; ms: number};
type State = {active: boolean; armed: boolean; error: boolean; saved: boolean; fps?: number; slow: number; seconds: number};
let state: State = {active: false, armed: !!token && readBrowserCache(nextKey) === '1', error: false, saved: false, slow: 0, seconds: 0};
export const performanceState = () => state;
export function subscribePerformance(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function update(change: Partial<State>) {
  state = {...state, ...change};
  listeners.forEach(listener => listener());
}
export function armPerformance(armed: boolean) {
  if (!writeBrowserCache(nextKey, armed ? '1' : null)) return update({error: true});
  update({armed, error: false});
}

let lessons = 0, elements = 0, room = false, assistantBusy = false;
export function performanceContext(roomOpen: boolean, busy: boolean) {
  room = roomOpen;
  assistantBusy = busy;
}
let active: ReturnType<typeof observe> | undefined;
export function archiveSize(count: number) { lessons = count; }
export function sceneSize(count: number) { elements = count; }
export function measurePhase(phase: Phase) {
  const run = active;
  if (!run) return;
  const start = performance.now();
  return () => {
    if (run === active) run.event(phase, start);
  };
}

async function post(body: object) {
  const response = await fetch('/api/desktop/performance', {method: 'POST', signal: AbortSignal.timeout(15000),
    headers: {'Content-Type': 'application/json', 'X-Tafelraum-Performance': token!}, body: JSON.stringify(body)});
  if (!response.ok) throw Error();
  return response.json();
}

function observe(startup: boolean) {
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const controller = new AbortController();
  const options = {signal: controller.signal, passive: true, capture: true};
  let previous = document.hidden ? 0 : start, frame = 0, motionUntil = 0, input = 0, inputMax = 0;
  let motionFrames = 0, motionMs = 0, motionSlow = 0, worst = 0, worstAt = 0;
  let gaps: number[] = [];
  let events: Measurement[] = [];
  // A full board can finish dozens of images together. Keep the longest
  // duration per stage in this window. Switches and readiness take priority.
  const peaks = new Map<Phase, Measurement>();
  let ending = false, writing = true;
  let id: string;
  const motion = () => { motionUntil = performance.now() + 450; };
  function interaction(event: Event) {
    motion();
    if (!input && event.timeStamp > 0 && event.timeStamp <= performance.now()) input = event.timeStamp;
  }
  for (const name of ['pointerdown', 'pointerup', 'wheel', 'keydown', 'scroll']) window.addEventListener(name, interaction, options);
  window.addEventListener('pointermove', e => { if (e.buttons) interaction(e); }, options);
  for (const name of ['animationstart', 'transitionstart']) window.addEventListener(name, motion, options);
  function tick() {
    const now = performance.now();
    if (previous && !document.hidden) {
      const ms = now - previous;
      gaps.push(ms);
      if (ms > worst) { worst = ms; worstAt = elapsed(); }
      if (previous <= motionUntil) {
        motionFrames++;
        motionMs += ms;
        if (ms >= 50) motionSlow++;
      }
    }
    if (input) inputMax = Math.max(inputMax, now - input);
    input = 0;
    previous = now;
    frame = requestAnimationFrame(tick);
  }
  document.addEventListener('visibilitychange', () => { previous = input = motionUntil = 0; }, options);
  frame = requestAnimationFrame(tick);
  const timer = window.setInterval(() => {
    if (elapsed() >= 3600000) stop();
    else if (!writing) void flush();
  }, 2000);
  function detach() {
    window.clearInterval(timer);
    cancelAnimationFrame(frame);
    controller.abort();
  }
  function failed() {
    detach();
    active = undefined;
    update({active: false, error: true});
  }
  function stop() {
    if (ending) return;
    ending = true;
    detach();
    if (!writing) void flush();
  }
  async function flush() {
    writing = true;
    const final = ending;
    const sorted = gaps.sort((a, b) => a - b);
    const frameMs = Math.round(sorted.reduce((sum, gap) => sum + gap, 0));
    const count = (threshold: number) => sorted.filter(ms => ms >= threshold).length;
    const data = {id, op: final ? 'stop' : 'sample', elapsed: elapsed(), frames: sorted.length, frameMs,
      p95: Math.round(sorted[Math.ceil(sorted.length * .95) - 1] ?? 0), worst: Math.round(worst), worstAt,
      over33: count(1000 / 30), over50: count(50), over100: count(100), motionFrames, motionMs: Math.round(motionMs),
      motionSlow, inputMax: Math.round(inputMax), visible: Number(!document.hidden), width: innerWidth, height: innerHeight,
      lessons, elements, room, assistantBusy, events: events.concat([...peaks.values()]).slice(0, 32)};
    peaks.clear();
    gaps = [];
    events = [];
    inputMax = worst = worstAt = motionFrames = motionMs = motionSlow = 0;
    try {
      await post(data);
      writing = false;
      if (final) active = undefined;
      update({active: !final, saved: final, seconds: Math.floor(data.elapsed / 1000), slow: state.slow + data.over50,
        fps: frameMs ? Math.round(sorted.length * 1000 / frameMs) : undefined});
      if (ending && !final) void flush();
    } catch { failed(); }
  }
  void post({op: 'start', version: __TAFELRAUM_VERSION__, startup, desktop: '__TAURI_INTERNALS__' in window,
    navigationMs: Math.round(start)}).then(result => {
    id = result.id;
    writing = false;
    if (ending) void flush();
  }).catch(failed);
  return {stop, event(phase: Phase, since: number) {
    const event = {phase, at: elapsed(), ms: Math.round(performance.now() - since)};
    if (imagePhases.some(name => name === phase)) {
      if (event.ms > (peaks.get(phase)?.ms ?? -1)) peaks.set(phase, event);
    } else if (events.length < 32) events.push(event);
  }};
}

export function startPerformance(startup = false) {
  if (!token || active) return;
  active = observe(startup);
  update({active: true, seconds: 0, saved: false, slow: 0, fps: undefined, error: false});
}
export function stopPerformance() { active?.stop(); }
if (state.armed) {
  armPerformance(false);
  if (!state.armed) startPerformance(true);
}
