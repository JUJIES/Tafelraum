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
  assert.equal(turn.beginActivity('review'), undefined);
  const finish = turn.beginActivity('archive_file');
  const snapshot = steps();
  assert.deepEqual(snapshot.map(step => step.kind), ['worksheet', 'proof', 'revision', 'proof', 'archive']);
  assert.equal(turn.snapshot('b').activities, undefined);
  const pending = turn.ask({kind: 'approval'});
  assert.equal(steps(), undefined);
  turn.answer(turn.snapshot('a').pending.id, true);
  await pending;
  finish(false);
  assert.deepEqual(snapshot.at(-1), {kind: 'archive', status: 'running'});
  assert.equal(steps().at(-1).status, 'failed');
  turn.stop();
  assert.equal(steps(), undefined);
  turn.revoke();
  assert.equal(turn.snapshot('a'), undefined);
});

test('one provisional preview survives review without disclosing any material', async () => {
  const turn = createLiveTurn('a', 'test', []);
  const kind = () => turn.snapshot('a').previewKinds?.[0];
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
  for (const tool of ['read_material', 'view_proof', 'read_material', 'view_proof']) turn.beginActivity(tool)(true);
  assert.equal(kind(), 'interactive');
  assert.equal(turn.snapshot('b').previewKinds, undefined);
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

test('HTML inspection before either offer retains the staged worksheet', () => {
  const turn = createLiveTurn('a', 'test', []);
  const pair = () => assert.deepEqual(turn.snapshot('a').previewKinds, ['worksheet', 'interactive']);
  for (const tool of ['stage_worksheet_pair', 'view_proof', 'stage_worksheet_pair', 'view_proof']) {
    turn.beginActivity(tool)(true);
  }
  const inspected = turn.beginActivity('inspect_interactive');
  pair();
  inspected(true);
  pair();
  turn.recordPreview('worksheet');
  pair();
  const finish = turn.beginActivity('offer_interactive');
  turn.recordPreview('interactive');
  finish(true);
  pair();
});

test('worksheet retries keep their place and verified offers reserve separate inert tiles', async t => {
  t.mock.timers.enable({apis: ['Date'], now: 1000});
  const turn = createLiveTurn('a', 'test', []);
  const previews = () => turn.snapshot('a').previewKinds;
  turn.beginActivity('stage_worksheet')(false);
  assert.equal(turn.snapshot('a').activities.at(-1).status, 'failed');
  t.mock.timers.tick(3000);
  assert.deepEqual(previews(), ['worksheet']);
  turn.beginActivity('stage_worksheet')(true);
  t.mock.timers.tick(3000);
  assert.deepEqual(previews(), ['worksheet']);
  turn.recordPreview('worksheet');
  turn.recordPreview('private-file-name');
  turn.beginActivity('inspect_interactive')(true);
  assert.deepEqual(previews(), ['worksheet', 'interactive']);
  turn.beginActivity('offer_interactive')(true);
  turn.recordPreview('interactive');
  assert.deepEqual(previews(), ['worksheet', 'interactive']);
  turn.beginActivity('stage_worksheet')(false);
  t.mock.timers.tick(5001);
  assert.deepEqual(previews(), ['worksheet', 'interactive']);
  assert.equal(turn.snapshot('b').previewKinds, undefined);
  const pending = turn.ask({kind: 'approval'});
  assert.equal(previews(), undefined);
  turn.answer(turn.snapshot('a').pending.id, true);
  await pending;
  assert.deepEqual(previews(), ['worksheet', 'interactive']);
  turn.stop();
  assert.equal(previews(), undefined);
});

test('board work reports only the public phase to the selected teacher chat',()=>{
  const turn=createLiveTurn('visible','test',[]);
  for(const [tool,kind] of [['inspect_canvas','boardRead'],['edit_canvas','boardEdit'],['board_clip','boardClip'],['view_canvas','boardView'],['undo_canvas','boardUndo']]){
    const done=turn.beginActivity(tool);
    assert.deepEqual(turn.snapshot('visible').activities.at(-1),{kind,status:'running'});
    assert.equal(turn.snapshot('hidden').activities,undefined);
    assert.equal(turn.snapshot('visible').previewKinds,undefined);
    done(true);
    assert.equal(turn.snapshot('visible').activities.at(-1).status,'ended');
  }
});

test('the selected conversation can wait for streamed text without consuming a delta', async () => {
  const turn = createLiveTurn('visible', 'test', []);
  const before = turn.snapshot('visible').streamVersion;
  assert.equal(turn.snapshot('other').streamVersion, undefined);
  const reader = new AbortController();
  const first = turn.waitForUpdate(String(before), reader.signal);
  const second = turn.waitForUpdate(String(before), reader.signal);
  turn.message('answer', 'Ein');
  turn.message('answer', ' Beispiel.');
  await Promise.all([first, second]);
  assert.equal(turn.snapshot('visible').answer, 'Ein Beispiel.');
  assert.equal(turn.waitForUpdate(String(before), reader.signal), undefined);
  const correction = turn.waitForUpdate(String(turn.snapshot('visible').streamVersion), reader.signal);
  turn.message('answer', 'Korrigiert.', true);
  await correction;
  assert.equal(turn.snapshot('visible').answer, 'Korrigiert.');
  const closed = turn.waitForUpdate(String(turn.snapshot('visible').streamVersion), reader.signal);
  reader.abort();
  await closed;
  assert.equal(turn.signal.aborted, false);
  const otherReader = new AbortController();
  const question = turn.waitForUpdate(String(turn.snapshot('visible').streamVersion), otherReader.signal);
  const reply = turn.ask({kind: 'approval'});
  await question;
  assert.equal(turn.snapshot('visible').pending.kind, 'approval');
  const final = turn.waitForUpdate(String(turn.snapshot('visible').streamVersion), otherReader.signal);
  turn.revoke();
  await final;
  assert.equal(await reply, null);
  assert.equal(turn.snapshot('visible'), undefined);
});
