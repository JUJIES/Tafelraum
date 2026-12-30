import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalculatorRuntime, type Key } from './calculator/runtime.ts';
import { validRoomCalculatorCommand } from '../live/room-timer.ts';

const carrier = { id: 'a', type: 'rectangle', customData: { surfaceKind: 'calculator-widget' } };

test('queued keys stay ordered through lazy evaluation and do not cross calculator lifetimes', async () => {
  const runtime = new CalculatorRuntime();
  runtime.reconcile([carrier, { ...carrier, id: 'b' }]);
  const state = () => runtime.get('a')!;
  const revision = state().revision;
  const keys: Key[] = ['√', '3', '²', '+', '4', '²', ')', '=', '×', '2', '='];
  await Promise.all(keys.map((key, i) => runtime.apply('a', key, revision, i + 1)));
  assert.equal(state().result, '10');
  assert.deepEqual(runtime.get('b')?.tokens, []);
  await runtime.apply('a', 'AC', revision, keys.length);
  assert.equal(state().result, '10');
  runtime.reconcile([structuredClone(carrier)]);
  assert.equal(state().result, '10');
  runtime.reconcile([]);
  runtime.reconcile([carrier]);
  await runtime.apply('a', '9', revision, 200);
  assert.deepEqual(state().tokens, []);
  assert.notEqual(state().revision, revision);
});

test('school notation, angle modes, decimal comma and real domain', async () => {
  const runtime = new CalculatorRuntime();
  runtime.reconcile([carrier]);
  const calculate = async (...keys: Key[]) => {
    for (const key of ['AC', ...keys, '='] as Key[]) await runtime.apply('a', key, runtime.get('a')!.revision);
    return runtime.get('a')!;
  };
  assert.equal((await calculate('1', 'a/b', '3', '+', '1', 'a/b', '6')).fraction, '1 / 2');
  assert.equal((await calculate('1', '÷', '3')).result, '0,333333333333');
  assert.equal((await calculate('Ans', '×', '3')).result, '1');
  assert.equal((await calculate('sin', '3', '0')).result, '0,5');
  assert.equal((await calculate('SHIFT', 'sin', '0', ',', '5')).result, '30');
  assert.equal((await calculate('tan', '9', '0')).error, 'Nicht definiert');
  assert.equal((await calculate('1', '÷', '0')).error, 'Nicht definiert');
  assert.equal((await calculate('√', '(−)', '4')).error, 'Nicht reell');
  assert.equal((await calculate('MODE', 'sin', 'π', '÷', '2')).result, '1');
  assert.equal((await calculate('0', ',', '1', '+', '0', ',', '2')).result, '0,3');
  assert.equal((await calculate('2', '^', '3')).result, '8');
  assert.equal((await calculate('1', '+')).error, 'Eingabe prüfen');
});

test('Room accepts individual physical keys with safe sequence and opaque target', () => {
  const command = {
    type: 'calculator-action',
    channel: 'local',
    id: 'opaque_1',
    generation: 1,
    revision: 1,
    sequence: 2,
    key: 'SHIFT',
  };
  assert.ok(validRoomCalculatorCommand(command));
  for (const patch of [
    { id: '' },
    { sequence: -1 },
    { sequence: 1.5 },
    { key: '1+2' },
    { key: 'constructor' },
    { revision: 0 },
  ])
    assert.equal(validRoomCalculatorCommand({ ...command, ...patch }), false);
});
