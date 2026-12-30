import {randomUUID} from 'node:crypto';

// Only these public categories may cross the live status boundary. Tool calls
// are serialized, and returning from one does not imply a durable result.
const activities = new Map([
  ['inspect_canvas','boardRead'], ['view_canvas','boardView'], ['edit_canvas','boardEdit'],
  ['undo_canvas','boardUndo'], ['board_clip','boardClip'],
  ['generate_image', 'image'], ['offer_interactive', 'interactive'], ['inspect_interactive', 'inspection'],
  ['search_materials', 'read'], ['read_material', 'read'], ['reopen_material_result', 'read'], ['read_worksheet_source', 'read'],
  ['stage_worksheet', 'worksheet'], ['stage_worksheet_pair', 'worksheet'], ['revise_worksheet', 'revision'],
  ['view_proof', 'proof'], ['offer_material', 'offer'], ['archive_file', 'archive'], ['import_package', 'archive'],
  ['archive_worksheet', 'archive'], ['place_worksheet', 'place'],
]);

export function createLiveTurn(conversationId, question, attachments, id = randomUUID(), deliverHint) {
  const steps = [];
  const messages = new Map();
  const controller = new AbortController();
  const steering = new Map();
  let sendSteering, inFlightHint;
  // Only public categories survive beyond the activity history, never IDs or paths.
  const offered = [];
  const drafts = new Map();
  let pending;
  let revoked = false;
  let stoppedByUser = false;
  let progress = 'Auftrag läuft …';
  // A notification only wakes a state read. No content or authority is
  // carried across the wait, and intermediate updates never form a queue.
  let streamVersion = 0;
  const waiting = new Set();
  function notify() {
    streamVersion++;
    for (const finish of waiting) finish();
  }
  controller.signal.addEventListener('abort', notify, {once: true});
  return {
    id, conversationId,
    signal: controller.signal,
    waitForUpdate(after, signal) {
      if (after !== String(streamVersion) || controller.signal.aborted || signal.aborted) return;
      return new Promise(resolve => {
        const finish = () => {
          waiting.delete(finish);
          clearTimeout(timer);
          signal.removeEventListener('abort', finish);
          resolve();
        };
        // Together with the client's 90 ms coalescing window, retain the
        // previous 250 ms quiet interval for status and source checks.
        const timer = setTimeout(finish, 160);
        waiting.add(finish);
        signal.addEventListener('abort', finish, {once: true});
      });
    },
    get revoked() { return revoked; },
    get steerable() { return Boolean(sendSteering && !controller.signal.aborted); },
    setSteering(send) { sendSteering = send; },
    steer(message) {
      if (!this.steerable) throw Error('Dieser Auftrag nimmt keine Hinweise mehr an.');
      return sendSteering(message);
    },
    // Hold the ID through both the native call and its final durable receipt.
    // A retry can arrive even before the pending receipt has been written.
    submitHint(id, text) {
      if (!deliverHint || controller.signal.aborted) return {error: 'Dieser Auftrag nimmt keine Hinweise mehr an.'};
      const previous = steering.get(id);
      const pending = inFlightHint?.id === id ? inFlightHint : undefined;
      const known = pending ?? previous;
      if (known && known.text !== text) {
        return {error: 'Diese Hinweis-ID gehört zu einem anderen Text.'};
      }
      if (pending) return pending.result;
      if (previous?.status === 'accepted') return {ok: true};
      if (previous) return {error: 'Der Eingang dieses Hinweises konnte nicht bestätigt werden.'};
      if (inFlightHint || !this.steerable) return {error: 'Dieser Auftrag nimmt keine Hinweise mehr an.'};
      const result = deliverHint(id, text).finally(() => { inFlightHint = undefined; });
      inFlightHint = {id, text, result};
      return result;
    },
    finishSteering() {
      deliverHint = undefined;
      sendSteering = undefined;
      return inFlightHint?.result;
    },
    recordSteering(id, entry) {
      if (entry) steering.set(id, entry);
      else steering.delete(id);
    },
    steeringEntries() { return [...steering.values()]; },
    revoke() {
      revoked = true;
      controller.abort();
      messages.clear();
    },
    get stoppedByUser() { return stoppedByUser; },
    stopByUser() {
      if (controller.signal.aborted) return;
      stoppedByUser = true;
      controller.abort();
    },
    stop() { controller.abort(); },
    recordPreview(kind) {
      if (controller.signal.aborted || !['image', 'worksheet', 'interactive'].includes(kind)) return;
      offered.push(kind);
      drafts.delete(kind);
    },
    beginActivity(tool) {
      const kind = activities.get(tool);
      if (!kind || controller.signal.aborted) return;
      if (steps.at(-1)?.kind === kind) steps.pop();
      const step = {kind, status: 'running'};
      steps.push(step);
      if (steps.length > 5) steps.shift();
      const type = kind === 'revision' ? 'worksheet' : kind === 'inspection' ? 'interactive' : kind;
      // HTML inspection may precede the worksheet offer. Revisions reuse
      // their own slot without displacing another material type.
      if (['worksheet', 'image', 'interactive'].includes(type)) drafts.set(type, {step});
      return success => {
        step.status = success ? 'ended' : 'failed';
        const draft = drafts.get(type);
        if (!success && draft?.step === step) {
          // A worksheet validation can be followed immediately by a corrected draft.
          // Keep the frame briefly. The failed step itself is visible immediately.
          if (type === 'worksheet') draft.expires = Date.now() + 5000;
          else drafts.delete(type);
        }
        if (success && (kind === 'place' || kind === 'archive')) drafts.clear();
      };
    },
    report(text) { if (!revoked) progress = text; },
    message(itemId, text, complete = false) {
      if (revoked) return;
      messages.set(itemId, complete ? text : (messages.get(itemId) ?? '') + text);
      notify();
    },
    snapshot(selectedId) {
      if (revoked) return undefined;
      if (selectedId !== conversationId) {
        return {id, conversationId,
          ...(pending ? {pendingRequestId: pending.request.id} : {}),
          ...(pending?.request.kind === 'approval' ? {pendingApprovalId: pending.request.id} : {})};
      }
      const previewKinds = [...offered];
      for (const [type, draft] of drafts) {
        if (previewKinds.length >= 5) break;
        if (!draft.expires || draft.expires > Date.now()) previewKinds.push(type);
      }
      return {id, conversationId, question, attachments, ...(!controller.signal.aborted && {streamVersion}),
        progress: controller.signal.aborted ? 'Auftrag wird abgebrochen …' : progress,
        ...(!pending && !controller.signal.aborted && steps.length ? {
          activities: steps.map(step => ({...step})), ...(previewKinds.length && {previewKinds}),
        } : {}),
        answer: [...messages.values()].filter(Boolean).join('\n\n'), pending: pending?.request,
        steerable: this.steerable, steering: this.steeringEntries()};
    },
    async ask(request, {timeout = 120_000, nativeRequestId, signal, validate} = {}) {
      controller.signal.throwIfAborted();
      signal?.throwIfAborted();
      if (pending) throw Error('Eine Rückfrage ist bereits offen.');
      const listener = new AbortController();
      try {
        return await new Promise(resolve => {
          const timer = timeout === null ? undefined : setTimeout(() => finish(null), timeout);
          const finish = value => {
            if (pending?.finish !== finish) return;
            pending = undefined;
            clearTimeout(timer);
            resolve(value);
          };
          pending = {request: {...request, id: randomUUID()}, nativeRequestId, finish, validate};
          notify();
          const cancel = () => finish(null);
          controller.signal.addEventListener('abort', cancel, {once: true, signal: listener.signal});
          signal?.addEventListener('abort', cancel, {once: true, signal: listener.signal});
        });
      } finally {
        listener.abort();
      }
    },
    dismissNativeQuestion(id) {
      if (pending?.nativeRequestId === id) pending?.finish(null);
    },
    answer(id, value) {
      if (controller.signal.aborted || !pending || pending.request.id !== id || (pending.validate && !pending.validate(value))) return false;
      pending.finish(value);
      return true;
    },
  };
}
