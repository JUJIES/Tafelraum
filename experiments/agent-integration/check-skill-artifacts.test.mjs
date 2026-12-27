import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {waveHeader} from '../../scripts/lesson-audio.mjs';
import {checkBoard, checkWorksheet, checkListening} from './check-skill-artifacts.mjs';

test('clip 2 keeps editable text in view and prior work intact', () => {
  const box = {x: 0, y: 0, width: 100, height: 100};
  const before = {materials: [], board: {elements: [{id: 'existing'}], clips: [{...box, number: 1}]}};
  const after = structuredClone(before);
  after.board.clips.push({...box, x: 100, number: 2});
  const text = {type: 'text', x: 105, width: 90, height: 20};
  after.board.elements.push({...text, id: 'a', text: 'Schätzen und prüfen', y: 5},
    {...text, id: 'b', text: 'Wo ist es am kühlsten?', y: 40});
  checkBoard(before, after);
  for (const change of [s => s.materials.push({}), s => s.board.elements.shift(),
    s => s.board.elements[1].locked = true, s => s.board.elements[2].y = 81,
    s => s.board.elements[2].y = 10, s => s.board.clips[0].y++]) {
    const broken = structuredClone(after);
    change(broken);
    assert.throws(() => checkBoard(before, broken));
  }
});

test('reject leaked or incorrect answers in the library route PDF pair', () => {
  const text = 'Zwei Wege zur Bücherei A 790 m 3 B 1010 m 1';
  const key = text + ' Musterlösung 1010 m − 790 m = 220 m. Ich wähle Weg B.';
  checkWorksheet(text, key);
  assert.throws(() => checkWorksheet(text + ' 220 m', key));
  assert.throws(() => checkWorksheet(text, key.replace('220', '320')));
});

test('listening review belongs to one audible version with matching facts', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'skill-listening-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const path = join(dir, 'test.wav');
  const bytes = Buffer.concat([waveHeader(24000, 4), Buffer.from([1, 0, 0, 0])]);
  const hash = () => createHash('sha256').update(bytes).digest('hex');
  const review = {sha256: hash(), speakers: 2, clearTransitions: true,
    answers: ['science museum', 'school gate', '10:40', 20, '11:00', 'snack', 'after']};
  await writeFile(path, bytes);
  await checkListening(path, review, 'revision');
  await assert.rejects(checkListening(path, review, 'original'));
  await assert.rejects(checkListening(path, {...review, clearTransitions: false}, 'revision'));
  bytes[44] = 0;
  await writeFile(path, bytes);
  await assert.rejects(checkListening(path, review, 'revision'), /Listen again/);
  await assert.rejects(checkListening(path, {...review, sha256: hash()}, 'revision'), /Silent/);
});
