import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nativeAgentActivity} from './native-agents.mjs';

const sample = totalTokens => ({totalTokens,inputTokens:totalTokens,outputTokens:0,cachedInputTokens:0,reasoningOutputTokens:0});
test('only attributed children contribute deltas and outstanding work is interrupted', async () => {
  const prior = new Map();
  for (const n of [1,2]) {
    const run = nativeAgentActivity(prior);
    for (const id of ['one','two','unrelated']) {
      if (id !== 'unrelated') run.activity({type:'subAgentActivity',kind:'started',agentThreadId:id});
      run.started(id,'turn');
      for (const turnId of ['turn','turn','other']) {
        run.update({threadId:id,turnId,tokenUsage:{total:sample(turnId==='turn'?n*10:500)}});
      }
    }
    run.completed('one','turn');
    const interrupted = [];
    await run.stop(async (method,args) => interrupted.push([method,args]));
    assert.deepEqual(interrupted,[['turn/interrupt',{threadId:'two',turnId:'turn'}]]);
    assert.deepEqual(run.totals(sample(5)).tokens,sample(25));
  }
});
test('missing child usage does not understate totals', () => {
  const run = nativeAgentActivity(new Map());
  run.activity({type:'subAgentActivity',kind:'started',agentThreadId:'child'});
  assert.equal(run.totals(sample(5)).tokens,null);
});
test('failed response recovery can only offer a checked private draft while still authorized', async () => {
  const {keepCheckedDraft} = await import('./native-agents.mjs');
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
