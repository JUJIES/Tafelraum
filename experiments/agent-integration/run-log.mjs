import {appendFile} from 'node:fs/promises';
import {join} from 'node:path';

export function tokenDelta(previous, total) {
  if (!total || previous === null) return null;
  const counts = {};
  for (const key of ['totalTokens', 'inputTokens', 'cachedInputTokens', 'outputTokens', 'reasoningOutputTokens']) {
    const before = previous === undefined ? 0 : previous[key];
    if (!Number.isSafeInteger(before) || before < 0 || !Number.isSafeInteger(total[key]) || total[key] < before) return null;
    counts[key] = total[key] - before;
  }
  return counts;
}

// A resumed thread can replay its old usage before the first turn starts.
// Only take samples for the current turn. When the prior total is unknown,
// its first response establishes the baseline. Subsequent tool rounds and
// duplicate notifications are covered by the final cumulative difference.
export function createTurnUsage(previous) {
  let baseline = previous;
  let total;
  let invalid = false;
  return {
    update(usage) {
      if (total === undefined && baseline === null) {
        baseline = usage?.last ? tokenDelta(usage.last, usage.total) : null;
      }
      const next = usage?.total;
      if (!tokenDelta(total ?? baseline, next)) invalid = true;
      total = next ?? null;
    },
    get counts() { return invalid ? null : tokenDelta(baseline, total); },
    get total() { return invalid ? null : total ?? null; },
  };
}

export function startLog(record, {model, test, lessonId}) {
  if (!record) return {native() {}, usage() {}, async finish() {}};
  const start = performance.now();
  const entry = {version: 2, nativeItems: [], startedAt: new Date().toISOString(), test, model, lessonId, tokens: null};
  return {
    native({type, durationMs, status, exitCode}) {
      if (['commandExecution', 'fileChange', 'imageView', 'codeMode', 'codeModeExecution'].includes(type)) {
        entry.nativeItems.push({type, durationMs, status, exitCode});
      }
    },
    usage(value, breakdown) {
      entry.tokens = model === 'fixture' ? null : value;
      if (breakdown && model !== 'fixture') entry.tokenBreakdown = breakdown;
    },
    async finish(author, result, destination) {
      const calls = author?.toolCalls ?? [];
      const tools = calls.map(({name, args, reviewer, browser, selectionOnly, ok, durationMs, responseBytes, repeated}) => {
        return {name, ...(reviewer && {reviewer}), browser, selectionOnly, action: name === 'archive_request' ? args.action : undefined, ok, durationMs, responseBytes, repeated};
      });
      const summary = {...entry, durationMs: Math.round(performance.now() - start), destination,
        outcome: !result ? 'failed' : tools.some(tool => !tool.ok) ? 'review' : 'completed',
        canvasSelections: tools.filter(tool => tool.ok && tool.selectionOnly).length,
        canvasWrites: tools.filter(tool => tool.ok && !tool.selectionOnly && ['edit_canvas', 'place_worksheet', 'undo_canvas'].includes(tool.name)).length,
        worksheetSaved: result?.applied?.persisted === true,
        tools, filesRead: author?.evidence().filesRead ?? [], sources: [...(author?.sources?.values() ?? [])].map(item => item.lessonId)};
      await appendFile(join(record, 'runs.jsonl'), JSON.stringify(summary) + '\n', {mode: 0o600});
    },
  };
}
