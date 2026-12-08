import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {tokenDelta, startLog} from './run-log.mjs';

test('usage is per turn and missing or reset counters remain unknown', () => {
  const a = {totalTokens: 13, inputTokens: 10, cachedInputTokens: 7, outputTokens: 3, reasoningOutputTokens: 1};
  const b = Object.fromEntries(Object.entries(a).map(([key, value]) => [key, 2 * value]));
  assert.deepEqual(tokenDelta(undefined, a), a);
  assert.deepEqual(tokenDelta(a, b), a);
  for (const [previous, total] of [[null, b], [a, undefined], [b, a], [a, {}]]) {
    assert.equal(tokenDelta(previous, total), null);
  }
});

test('failure record omits tool arguments and synthetic usage', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'runs-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const log = startLog(dir, {model: 'fixture', test: 'context', lessonId: 'a'});
  log.native({type: 'commandExecution', command: 'privat', aggregatedOutput: 'privat', durationMs: 35, exitCode: 0});
  log.usage({totalTokens: 1});
  await log.finish({toolCalls: [{name: 'archive_request', args: {action: 'find', optionsJson: 'privat'}, ok: false}],
    evidence: () => ({filesRead: []})}, undefined, 'a');
  const line = await readFile(join(dir, 'runs.jsonl'), 'utf8');
  assert.ok(!line.includes('privat'));
  assert.deepEqual(JSON.parse(line).nativeItems, [{type: 'commandExecution', durationMs: 35, exitCode: 0}]);
  assert.equal(JSON.parse(line).tokens, null);
  assert.equal(JSON.parse(line).outcome, 'failed');
});

test('only committed canvas operations count as writes alongside transient selections', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'selection-log-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const log = startLog(dir, {model: 'fixture'});
  const toolCalls = [{ok: true}, {ok: true, selectionOnly: true}, {ok: false, selectionOnly: true}]
    .map(call => ({name: 'edit_canvas', args: {}, ...call}));
  toolCalls.push({name: 'undo_canvas', ok: true}, {name: 'undo_canvas', ok: false});
  await log.finish({toolCalls, evidence: () => ({filesRead: []})}, {}, 'lesson');
  const run = JSON.parse(await readFile(join(dir, 'runs.jsonl'), 'utf8'));
  assert.equal(run.canvasWrites, 2);
  assert.equal(run.canvasSelections, 1);
});
