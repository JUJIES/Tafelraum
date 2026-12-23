import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiveTurn} from './live-turn.mjs';

test('material activity stays bounded, transient and local to the visible turn', async () => {
  const turn = createLiveTurn('a', 'test', []);
  const steps = () => turn.snapshot('a').activities;
  assert.equal(turn.beginActivity('unknown-private-tool'), undefined);
  assert.equal(steps(), undefined);
  for (const tool of ['read_material', 'stage_worksheet', 'view_proof', 'revise_worksheet', 'view_proof', 'view_proof']) {
    turn.beginActivity(tool)(true);
  }
  const finish = turn.beginActivity('review');
  const snapshot = steps();
  assert.deepEqual(snapshot.map(step => step.kind), ['worksheet', 'proof', 'revision', 'proof', 'review']);
  assert.equal(turn.snapshot('b').activities, undefined);
  const pending = turn.ask({kind: 'approval'});
  assert.equal(steps(), undefined);
  turn.answer(turn.snapshot('a').pending.id, true);
  await pending;
  finish(false);
  assert.deepEqual(snapshot.at(-1), {kind: 'review', status: 'running'});
  assert.equal(steps().at(-1).status, 'failed');
  turn.stop();
  assert.equal(steps(), undefined);
  turn.revoke();
  assert.equal(turn.snapshot('a'), undefined);
});
