import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createTurnUsage, tokenDelta, startLog} from './run-log.mjs';

test('usage is per turn and missing or reset counters remain unknown', () => {
  const a = {totalTokens: 13, inputTokens: 10, cachedInputTokens: 7, outputTokens: 3, reasoningOutputTokens: 1};
  const b = Object.fromEntries(Object.entries(a).map(([key, value]) => [key, 2 * value]));
  assert.deepEqual(tokenDelta(undefined, a), a);
  assert.deepEqual(tokenDelta(a, b), a);
  for (const [previous, total] of [[null, b], [a, undefined], [b, a], [a, {}]]) {
    assert.equal(tokenDelta(previous, total), null);
  }
});

const counters = n => ({totalTokens: n * 13, inputTokens: n * 10, cachedInputTokens: n * 7,
  outputTokens: n * 3, reasoningOutputTokens: n});

test('one baseline covers all responses of a resumed turn, including duplicates', () => {
  const turn = createTurnUsage(null);
  turn.update({total: counters(6), last: counters(3)});
  assert.deepEqual(turn.counts, counters(3));
  turn.update({total: counters(6), last: counters(3)});
  turn.update({total: counters(10), last: counters(4)});
  assert.deepEqual(turn.counts, counters(7));
  const following = createTurnUsage(turn.total);
  following.update({total: counters(15)});
  assert.deepEqual(following.counts, counters(5));
});

test('missing samples, impossible baselines and intermediate resets leave usage unknown', () => {
  for (const samples of [[], [undefined], [{total: counters(4)}],
    [{total: counters(4), last: counters(5)}], [{total: counters(5), last: {}}],
    [{total: counters(4), last: counters(1)}, {total: counters(2)}, {total: counters(8)}]]) {
    const turn = createTurnUsage(null);
    for (const sample of samples) turn.update(sample);
    assert.equal(turn.counts, null);
    assert.equal(turn.total, null);
  }
  assert.equal(tokenDelta({}, counters(2)), null);
  assert.equal(tokenDelta(counters(-1), counters(2)), null);
});

test('failure record omits tool arguments and synthetic usage', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'runs-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const log = startLog(dir, {model: 'fixture', test: 'context', lessonId: 'a'});
  log.native({type: 'commandExecution', command: 'privat', aggregatedOutput: 'privat', durationMs: 35, exitCode: 0});
  log.usage({totalTokens: 1});
  await log.finish({toolCalls: [{name: 'archive_request', args: {action: 'find', options: {query:'privat'}}, ok: false}],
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
