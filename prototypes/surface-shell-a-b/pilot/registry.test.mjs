import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateTutorials } from './validate-tutorials.ts';

const lines = JSON.parse(readFileSync(new URL('./tutorials/materials/narration.json', import.meta.url)));
const cues = Object.keys(lines);
const audio = Object.fromEntries(cues.map((id) => ['./audio/' + id + '.mp3', id]));
const path = './tutorials/materials/index.ts';
const chapters = [{ id: 'goal', cues }];
const metadata = { id: 'materials', lines, audio, chapters };
const check = (overrides) => validateTutorials({ [path]: { ...metadata, ...overrides } });

test('recorded or silent cue sets remain valid', () => {
  assert.equal(check({}).length, 1);
  assert.equal(check({ audio: {} }).length, 1);
  assert.throws(() => check({ audio: { ...audio, './audio/goal.mp3': '' } }), /recordings/);
});
test('sentence starts must cover every following sentence in order', () => {
  const withStarts = starts => check({
    lines: { ...lines, goal: 'Eins. Zwei? Drei!' }, sentenceStarts: { goal: starts },
  });
  assert.equal(withStarts([810, 1500]).length, 1);
  for (const starts of [[0, 100], [810], [810, 600], [810, 810], [810, 900, 1000]])
    assert.throws(() => withStarts(starts), /sentenceStarts/);
});

test('reject ambiguous identity and incomplete chapters', () => {
  assert.throws(() => validateTutorials({ [path]: metadata, other: metadata }), /duplicate/);
  assert.throws(() => check({ id: 'invalid folder' }), /Invalid/);
  assert.throws(() => check({ id: 'different' }), /Folder/);
  assert.throws(() => check({ chapters: [] }), /Invalid/);
  assert.throws(() => check({ chapters: [...chapters, ...chapters] }), /duplicate/);
  assert.throws(() => check({ chapters: [{ id: 'goal', cues: [] }] }), /Invalid/);
  assert.throws(() => check({ chapters: [{ id: 'goal', cues: ['welcome'] }] }), /Reserved/);
  assert.throws(() => check({ lines: {} }), /Missing/);
});

test('only known cues can override their pause with whole milliseconds from 0 to 10000', () => {
  assert.equal(check({ pauseAfterMs: { [cues[0]]: 0, [cues[1]]: 10000 } }).length, 1);
  for (const ms of [-1, 10001, 1.5, NaN, Infinity, '500', null, undefined])
    assert.throws(() => check({ pauseAfterMs: { [cues[0]]: ms } }), /pauseAfterMs/);
  for (const pauseAfterMs of [{ unknown: 500 }, null, [], 42])
    assert.throws(() => check({ pauseAfterMs }), /pauseAfterMs/);
});

test('both Welcome languages share chapters, actions and ordered speech clocks', () => {
  const read = path => JSON.parse(readFileSync(new URL('./tutorials/welcome/' + path + '.json', import.meta.url)));
  const chapterIds = chapters => chapters.map(({ id, cues }) => ({ id, cues }));
  const german = chapterIds(read('chapters'));
  assert.deepEqual(chapterIds(read('en/chapters')), german);
  const ids = german.flatMap(c => c.cues).sort();
  const sync = read('en/sync');
  for (const data of [sync, read('narration'), read('en/narration'), read('recordings'), read('en/recordings')])
    assert.deepEqual(Object.keys(data).sort(), ids);
  for (const [cue, points] of Object.entries(sync)) {
    assert.deepEqual(points[0], [0, 0], cue);
    assert.ok(points.length >= 2, cue);
    for (const [i, pair] of points.entries()) {
      assert.equal(pair.length, 2, cue);
      assert.ok(pair.every((ms, j) => Number.isInteger(ms) && (!i || ms > points[i - 1][j])), cue);
    }
  }
});
