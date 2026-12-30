import {createTurnUsage, tokenDelta} from './run-log.mjs';

// The runtime owns delegation. Observe only children reported by this parent.
// No child gains a route to Studio, approvals or the teacher's chat.
export function nativeAgentActivity(previous, diagnostics) {
  const children = new Map();
  function activity(item) {
    const id = item.agentThreadId;
    if (item.type !== 'subAgentActivity' || !id) return;
    if (item.kind === 'started' && !children.has(id)) {
      children.set(id, {usage: createTurnUsage(previous.get(id))});
      diagnostics?.event('subagent-start');
    } else if (item.kind === 'completed' && children.has(id)) {
      diagnostics?.event('subagent-end');
    }
  }
  return {
    activity,
    get delegated() { return children.size > 0; },
    started(id, turn) {
      const entry = children.get(id);
      if (entry) entry.turn = turn;
    },
    completed(id, turn) {
      const entry = children.get(id);
      if (entry?.turn === turn) entry.turn = undefined;
    },
    update({threadId, turnId, tokenUsage}) {
      const entry = children.get(threadId);
      if (entry && entry.turn === turnId) entry.usage.update(tokenUsage);
    },
    async stop(request) {
      await Promise.all([...children].map(async ([threadId, entry]) => {
        if (entry.turn) await request('turn/interrupt', {threadId, turnId: entry.turn});
      }));
    },
    totals(parent) {
      if (!children.size) return {tokens: parent};
      let tokens = tokenDelta(undefined, parent);
      const agents = [];
      for (const [id, {usage}] of children) {
        previous.set(id, usage.total);
        const counts = usage.counts;
        agents.push(counts);
        if (!counts || !tokens) tokens = null;
        else for (const key of Object.keys(tokens)) tokens[key] += counts[key];
      }
      return {tokens, breakdown: {parent, agents}};
    },
  };
}

// A failed parent response after delegation must not discard an already
// checked worksheet. Never archive it or bypass the usual offer checks.
export async function keepCheckedDraft(author, signal, checkAccess) {
  if (signal.aborted || !author.hasWorksheetDraft?.() || !checkAccess || !await checkAccess()) return false;
  try {
    await author.call('offer_material', {kind: 'worksheet', title: author.evidence?.()?.withoutSolution
      ? 'Arbeitsblatt (Entwurf)' : 'Arbeitsblatt und Lösung (Entwurf)'}, signal);
    return !signal.aborted && author.toolCalls?.at(-1)?.ok === true && await checkAccess();
  } catch {
    return false;
  }
}
