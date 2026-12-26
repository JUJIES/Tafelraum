import test from 'node:test';
import assert from 'node:assert/strict';
import {allowsReviewRead, reviewUsage} from './review.mjs';
import {createTurnUsage} from './run-log.mjs';

test('review reads fail closed for unknown actions, side effects and nested delegation', () => {
  for (const [tool, args] of [['archive_request', {action:'materials'}], ['lesson_context', {action:'read'}],
    ['browser', {target:'workspace'}], ['read_material'], ['view_proof'], ['search_kit']]) {
    assert.equal(allowsReviewRead(tool, args), true);
  }
  for (const [tool, args] of [['archive_request', {action:'open'}], ['lesson_context', {action:'save'}],
    ['browser', {target:'canvas'}], ['browser'], ['archive_request'], ['offer_material'], ['generate_image'],
    ['stage_worksheet'], ['edit_canvas'], ['review_material'], ['export_material'], ['unknown']]) {
    assert.equal(allowsReviewRead(tool, args), false);
  }
});

test('resumed parent delta plus cumulative reviewer once, unknown totals stay unknown', () => {
  const sample = n => ({totalTokens:n*5, inputTokens:n*4, cachedInputTokens:n*3, outputTokens:n, reasoningOutputTokens:0});
  const parent = createTurnUsage(sample(4)), child = createTurnUsage();
  parent.update({total: sample(7)});
  child.update({total: sample(1)});
  child.update({total: sample(2)});
  child.update({total: sample(2)});
  assert.deepEqual(reviewUsage(parent.counts, child.counts), {tokens: sample(5),
    breakdown:{parent: sample(3), reviewer: sample(2)}});
  assert.equal(reviewUsage(parent.counts, null).tokens, null);
});

test('failed response recovery can only offer a checked private draft while still authorized', async () => {
  const {keepCheckedDraft} = await import('./review.mjs');
  const controller = new AbortController();
  const calls = [];
  const author = {hasWorksheetDraft: () => true, toolCalls: calls, async call(name, args) {
    calls.push({name, kind: args.kind, ok:true});
  }};
  assert.equal(await keepCheckedDraft(author, controller.signal, () => false), false);
  assert.equal(await keepCheckedDraft(author, controller.signal, () => true), true);
  controller.abort();
  assert.equal(await keepCheckedDraft(author, controller.signal, () => true), false);
  assert.deepEqual(calls, [{name:'offer_material', kind:'worksheet', ok:true}]);
});

import {EventEmitter, once} from 'node:events';
import {createReview} from './review.mjs';
import {threadTools} from './app-server.mjs';

async function fixture({write = false} = {}) {
  const events = new EventEmitter();
  const controller = new AbortController();
  const model = 'synthetic';
  const threadId = 'isolated', turnId = 'child-turn';
  const state = {closed:false, allowed:true, calls:[], sent:[]};
  const rpc = {events, provider:'test', cwd:'/empty', async request(method, p) {
    if (method === 'thread/start') {
      assert.deepEqual(p.environments, []);
      assert.ok(p.isolatedDynamicTools && p.baseInstructions && p.developerInstructions);
      assert.ok(p.dynamicTools.every(t => !['offer_material','review_material','edit_canvas'].includes(t.name)));
      assert.equal(p.config.agents.enabled, false);
      return {thread:{id:threadId, ephemeral:true}, model, modelProvider:'test', cwd:this.cwd,
        activePermissionProfile:{id:p.permissions}, sandbox:{type:write ? 'workspaceWrite':'readOnly',networkAccess:false},
        instructionSources:[]};
    }
    assert.equal(method, 'turn/start');
    assert.equal(p.effort, 'medium');
    assert.deepEqual(p.input, [{type:'text', text:'Test'}]);
    events.emit('rpc:turn/started', {threadId, turn:{id:turnId}});
    return {turn:{id:turnId}};
  }, async close() {state.closed = true;}};
  const reviewer = createReview({chatgpt:{model, openIsolated:async () => rpc},
    effort:'medium', tools:threadTools({authoring:true, navigation:true}), signal:controller.signal,
    checkAccess:async () => state.allowed, send:packet => state.sent.push(packet),
    author:{async call(name) {state.calls.push(name); return [{type:'inputText', text:name === 'archive_request' ? '{"lessons":[]}' : 'synthetic'}];}}});
  const started = once(events, 'rpc:turn/started');
  const result = reviewer.run('Test');
  if (!write) await started;
  const call = (tool, args, overrides) => reviewer.dispatch({method:'item/tool/call', id:1,
    params:{threadId, turnId, tool, arguments:args, ...overrides}});
  return {state, result, call, events, controller, threadId, turnId};
}

test('fresh reviewer only serves matching reads, suppresses commentary and closes', async () => {
  const {state, result, call, events, threadId, turnId} = await fixture();
  assert.equal(call('read_material', {}, {turnId:'old'}), false);
  assert.equal(call('read_material', {}, {threadId:'other'}), false);
  call('archive_request', {action:'rename'});
  call('review_material', {});
  call('read_material', {});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(state.calls, ['read_material']);
  assert.deepEqual(state.sent.map(p => p.result.success), [false,false,true]);
  events.emit('rpc:item/completed', {threadId,turnId,item:{type:'agentMessage',text:'Antwort'}});
  events.emit('rpc:item/completed', {threadId,turnId,item:{type:'agentMessage',phase:'commentary',text:'Zwischenstand'}});
  events.emit('rpc:turn/completed', {threadId,turn:{id:turnId,status:'completed'}});
  assert.equal(await result, 'Antwort');
  assert.equal(state.closed, true);
  assert.equal(call('read_material', {}), false);
  assert.deepEqual(events.eventNames(), []);
});

test('reject writable profiles, abort on revocation or parent stop without leaking content', async () => {
  for (const mode of ['write','revoke','abort']) {
    const {state, result, controller, call} = await fixture({write: mode === 'write'});
    if (mode === 'abort') controller.abort();
    if (mode === 'revoke') {
      state.allowed = false;
      call('read_material', {});
    }
    await assert.rejects(result);
    assert.deepEqual(state.sent, []);
    assert.deepEqual(state.calls, []);
    assert.equal(state.closed, true);
  }
});

test('structured review reads use the restricted catalogue and refuse writes before dispatch', async () => {
  const {state, result, call, events, threadId, turnId} = await fixture();
  const native = {supportedResultFormat: 'structuredContent'};
  call('archive_request', {action: 'find', options: {}}, native);
  call('archive_request', {action: 'rename', options: {lesson: 'a'}}, native);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(state.calls, ['archive_request']);
  assert.deepEqual(state.sent[0].result, {success: true, structuredContent: {lessons: []}});
  assert.equal(state.sent[1].result.success, false);
  assert.match(state.sent[1].result.errorMessage, /nicht verfügbar/);
  events.emit('rpc:item/completed', {threadId, turnId, item:{type:'agentMessage', text:'Geprüft'}});
  events.emit('rpc:turn/completed', {threadId, turn:{id:turnId, status:'completed'}});
  assert.equal(await result, 'Geprüft');
});
