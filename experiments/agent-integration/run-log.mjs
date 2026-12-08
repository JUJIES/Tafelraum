import {appendFile} from 'node:fs/promises';
import {join} from 'node:path';

export function tokenDelta(previous, total) {
  if (!total || previous === null) return null;
  const counts = {};
  for (const key of ['totalTokens', 'inputTokens', 'cachedInputTokens', 'outputTokens', 'reasoningOutputTokens']) {
    const count = total[key] - (previous?.[key] ?? 0);
    if (!Number.isSafeInteger(count) || count < 0) return null;
    counts[key] = count;
  }
  return counts;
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
    usage(value) { entry.tokens = model === 'fixture' ? null : value; },
    async finish(author, result, destination) {
      const calls = author?.toolCalls ?? [];
      const tools = calls.map(({name, args, browser, selectionOnly, ok, durationMs, responseBytes, repeated}) => {
        return {name, browser, selectionOnly, action: name === 'archive_request' ? args.action : undefined, ok, durationMs, responseBytes, repeated};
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
