import {randomUUID} from 'node:crypto';

export function createLiveTurn(conversationId, question, attachments, id = randomUUID()) {
  const messages = new Map();
  const controller = new AbortController();
  let pending;
  let revoked = false;
  let progress = 'Auftrag läuft …';
  return {
    id, conversationId,
    signal: controller.signal,
    get revoked() { return revoked; },
    revoke() {
      revoked = true;
      controller.abort();
      messages.clear();
    },
    stop() { controller.abort(); },
    report(text) { if (!revoked) progress = text; },
    message(itemId, text, complete = false) {
      if (revoked) return;
      messages.set(itemId, complete ? text : (messages.get(itemId) ?? '') + text);
    },
    snapshot(selectedId) {
      if (revoked) return undefined;
      if (selectedId !== conversationId) {
        return {id, conversationId,
          ...(pending ? {pendingRequestId: pending.request.id} : {}),
          ...(pending?.request.kind === 'approval' ? {pendingApprovalId: pending.request.id} : {})};
      }
      return {id, conversationId, question, attachments, progress: controller.signal.aborted ? 'Auftrag wird abgebrochen …' : progress,
        answer: [...messages.values()].filter(Boolean).join('\n\n'), pending: pending?.request};
    },
    async ask(request) {
      controller.signal.throwIfAborted();
      if (pending) throw Error('Eine Rückfrage ist bereits offen.');
      const listener = new AbortController();
      try {
        return await new Promise(resolve => {
          const timer = setTimeout(() => resolve(null), 120_000);
          pending = {request: {...request, id: randomUUID()}, finish: value => { clearTimeout(timer); resolve(value); }};
          controller.signal.addEventListener('abort', () => pending?.finish(null), {once: true, signal: listener.signal});
        });
      } finally {
        listener.abort();
        pending = undefined;
      }
    },
    answer(id, value) {
      if (controller.signal.aborted || !pending || pending.request.id !== id) return false;
      const {finish} = pending;
      pending = undefined;
      finish(value);
      return true;
    },
  };
}
