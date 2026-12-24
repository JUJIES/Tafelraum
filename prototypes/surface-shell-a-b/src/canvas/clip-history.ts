import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { PresentationClip } from './clip-frames';

// Excalidraw 0.18 exposes only clear() on the imperative history API. Registered
// editor actions receive the owning editor. Keep the version-specific contract
// here: record() owns ordering, inversion, redo invalidation and history reset.
type EditorAction = Parameters<ExcalidrawImperativeAPI['registerAction']>[0];
type Recorder = { record(change: ClipChange, state: typeof unchanged): void };
const unchanged = {
  isEmpty: () => true,
  inverse: () => unchanged,
  applyTo: (state: unknown) => [state, false],
};

class ClipChange {
  constructor(
    readonly before: PresentationClip[],
    readonly after: PresentationClip[],
    readonly restore: (clips: PresentationClip[]) => boolean,
  ) {}
  isEmpty() { return false; }
  inverse() { return new ClipChange(this.after, this.before, this.restore); }
  applyLatestChanges() { return this; }
  applyTo(elements: unknown) { return [elements, this.restore(this.after)]; }
}

const recorders = new WeakMap<ExcalidrawImperativeAPI, Recorder>();
function recorder(api: ExcalidrawImperativeAPI, editor: HTMLElement) {
  const cached = recorders.get(api);
  if (cached) return cached;
  // Resolve once using the same scoped keyboard route as the toolbar. No
  // physical key matches this private event, even with multiple editors.
  const command = new KeyboardEvent('keydown', { key: 'Unidentified', bubbles: true, cancelable: true });
  api.registerAction({
    name: 'tafelraumClipHistory' as EditorAction['name'],
    label: 'buttons.undo',
    trackEvent: false,
    keyTest: event => event === command,
    perform: (_elements, _state, _value, app) => {
      const { history } = app as typeof app & { history: Recorder };
      if (typeof history?.record === 'function') recorders.set(api, history);
      return false;
    },
  });
  editor.dispatchEvent(command);
  const history = recorders.get(api);
  if (!history) throw Error('Canvas clip history unavailable');
  return history;
}

export function recordClipChange(
  api: ExcalidrawImperativeAPI, editor: HTMLElement,
  before: PresentationClip[], after: PresentationClip[],
  restore: (clips: PresentationClip[]) => boolean,
) {
  recorder(api, editor).record(new ClipChange(before, after, restore), unchanged);
}
