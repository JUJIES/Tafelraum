import test from 'node:test';
import assert from 'node:assert/strict';
import {createCanvasUndo} from './canvas-undo.mjs';

const undo = {id: 'private', revision: 'r2', session: 'teacher'};
const effect = {kind: 'canvas', id: 'one', lessonId: 'math'};
const confirmed = {...effect, status: 'confirmed', revision: undo.revision, undo};
const persist = async receipt => assert.ok(!('undo' in receipt));

test('only durable canvas receipts authorize the same connection and conversation', async () => {
  const state = createCanvasUndo();
  const record = (value, write = persist) => state.record('login', 'chat', value, write);
  const get = () => state.get('login', 'chat');
  await record(confirmed);
  assert.equal(get(), undefined);
  await record({...effect, status: 'pending'});
  await record(confirmed, async receipt => {
    await persist(receipt);
    assert.equal(get(), undefined);
  });
  assert.equal(state.get('new login', 'chat'), undefined);
  assert.equal(state.get('login', 'other'), undefined);
  await record({kind: 'import', id: 'material', status: 'confirmed'});
  assert.deepEqual(get(), {...undo, effectId: 'one', lessonId: 'math'});
  await record({...effect, kind: 'canvasUndo', id: 'two', status: 'pending'});
  assert.equal(get(), undefined);
  await record({...confirmed, kind: 'canvasUndo', id: 'two'});
  assert.equal(get(), undefined);
});

test('failed writes, late receipts and conflicting revisions cannot rearm undo', async () => {
  const state = createCanvasUndo();
  const record = (value, save = persist) => state.record('login', 'chat', value, save);
  const pending = {...effect, status: 'pending'};
  await record(pending);
  await assert.rejects(record(confirmed, async () => { throw Error('disk full'); }));
  assert.equal(state.get('login', 'chat'), undefined);
  await record({...confirmed, revision: 'r3'});
  assert.equal(state.get('login', 'chat'), undefined);
  await record(confirmed, () => record({...pending, id: 'two'}));
  await record(confirmed);
  assert.equal(state.get('login', 'chat'), undefined);
  await record({...pending, id: 'two', status: 'uncertain'});
  await record({...confirmed, id: 'two'});
  assert.equal(state.get('login', 'chat'), undefined);
});
