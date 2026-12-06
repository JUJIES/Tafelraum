import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {attachment, attachmentInput, openLessonFiles} from './lesson-files.mjs';
import {createLessonChats} from './lesson-chats.mjs';
import {createLiveTurn} from './live-turn.mjs';
import {resolveReference} from './lesson-references.mjs';

const sample = {name: 'quelle.md', data: Buffer.from('Beobachtung aus dem Versuch').toString('base64')};

test('lesson history and deduplicated context reopen together without copying material', async t => {
  const archive = await mkdtemp(join(tmpdir(), 'lesson-chat-'));
  t.after(() => rm(archive, {recursive: true, force: true}));
  const files = await openLessonFiles(archive);
  const chat = await createLessonChats(files);
  const file = attachment(sample);
  const lesson = 'lesson:first';
  const exchange = {question: 'Worauf achten?', answer: 'Eine Beobachtung nennen.', attachments: [file.name], references: []};
  await files.saveContext(lesson, file);
  await files.saveContext(lesson, attachment({...sample, name: 'kopie.md'}));
  await chat.append(lesson, exchange);
  const reopened = await openLessonFiles(archive);
  const reloadedChat = await createLessonChats(reopened);
  assert.deepEqual(reloadedChat.messages(lesson), [exchange]);
  assert.deepEqual(reloadedChat.messages('other'), []);
  assert.deepEqual((await reopened.listContext(lesson)).map(item => item.name), [file.name]);
  assert.deepEqual(await reopened.listContext('other'), []);
  await assert.rejects(reopened.readContext('other', file.id), /nicht in dieser Stunde/);
  await assert.rejects(reopened.readContext(lesson, '../../chat.json'), /Unbekannte/);
  assert.equal((await reopened.readContext(lesson, file.id)).data, sample.data);
  assert.match((await attachmentInput(file))[0].text, /Beobachtung aus dem Versuch/);
  await reopened.removeContext(lesson, file.id);
  assert.deepEqual(await reopened.listContext(lesson), []);
  assert.deepEqual(reloadedChat.messages(lesson), [exchange]);
  assert.throws(() => attachment({...sample, name: '../../quelle.md'}), /Ungültiger/);
  assert.throws(() => attachment({...sample, name: 'quelle.exe'}), /Wähle/);
});

test('stream preserves item order and abort withdraws an outstanding decision', async () => {
  const running = createLiveTurn('lesson', 'Auftrag', ['quelle.md']);
  running.message('first', 'Erster ');
  running.message('first', 'Absatz');
  running.message('second', 'Zweiter Absatz', true);
  assert.equal(running.snapshot().answer, 'Erster Absatz\n\nZweiter Absatz');
  const approval = running.ask({kind: 'approval', text: 'Speichern?'});
  assert.equal(running.answer('stale-id', true), false);
  assert.equal(running.answer(running.snapshot().pending.id, true), true);
  assert.equal(await approval, true);
  const next = running.ask({kind: 'approval', text: 'Öffnen?'});
  running.stop();
  assert.equal(await next, null);
  assert.equal(running.snapshot().pending, undefined);
  assert.equal(running.signal.aborted, true);
});

test('material references resolve against the current lesson and reject arbitrary paths', async () => {
  const lessons = {async archiveCommand(name) {
    if (name === 'resolve') return {lesson: {id: 'lesson', title: 'Thema'}};
    return {materials: [{name: 'bild.png', path: 'bilder/bild.png'}], basis: {archivePath: 'lesson-materials'}};
  }};
  const reference = {lessonId: 'lesson', kind: 'material', path: 'bilder/bild.png'};
  assert.equal((await resolveReference(lessons, reference)).archivePath, 'lesson-materials/bilder/bild.png');
  await assert.rejects(resolveReference(lessons, {...reference, path: '../../bild.png'}), /nicht mehr verfügbar/);
});
