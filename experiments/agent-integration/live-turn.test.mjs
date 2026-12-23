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

test('one provisional preview survives review without disclosing any material', async () => {
  const turn = createLiveTurn('a', 'test', []);
  const kind = () => turn.snapshot('a').previewKind;
  assert.equal(turn.beginActivity('browser'), undefined);
  for (const tool of ['read_material', 'view_proof']) turn.beginActivity(tool)(true);
  assert.equal(kind(), undefined);
  const finish = turn.beginActivity('generate_image');
  assert.equal(kind(), 'image');
  finish(false);
  assert.equal(kind(), undefined);
  turn.beginActivity('inspect_interactive')(true);
  assert.equal(kind(), 'interactive');
  turn.beginActivity('offer_interactive')(true);
  for (const tool of ['review', 'read_material', 'view_proof', 'read_material', 'view_proof']) turn.beginActivity(tool)(true);
  assert.equal(kind(), 'interactive');
  assert.equal(turn.snapshot('b').previewKind, undefined);
  const pending = turn.ask({kind: 'approval'});
  assert.equal(kind(), undefined);
  turn.answer(turn.snapshot('a').pending.id, true);
  await pending;
  assert.equal(kind(), 'interactive');
  turn.beginActivity('import_package')(true);
  assert.equal(kind(), undefined);
  turn.beginActivity('stage_worksheet_pair')(true);
  assert.equal(kind(), 'worksheet');
  turn.beginActivity('place_worksheet')(true);
  assert.equal(kind(), undefined);
  turn.beginActivity('revise_worksheet')(true);
  assert.equal(kind(), 'worksheet');
  turn.stop();
  assert.equal(kind(), undefined);
});
