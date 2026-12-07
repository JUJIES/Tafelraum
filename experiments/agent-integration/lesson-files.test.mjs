import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {link, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, truncate, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {attachment, attachmentInput, openLessonFiles} from './lesson-files.mjs';
import {createLessonChats} from './lesson-chats.mjs';
import {createLiveTurn} from './live-turn.mjs';
import {resolveReference} from './lesson-references.mjs';

const sample = {name: 'quelle.md', data: Buffer.from('Beobachtung aus dem Versuch').toString('base64')};

test('lesson history and deduplicated context reopen together without copying material', async t => {
  const archive = await mkdtemp(join(tmpdir(), 'lesson-chat-'));
  t.after(() => rm(archive, {recursive: true, force: true}));
  const files = await openLessonFiles(archive);
  const file = attachment(sample);
  const lesson = 'lesson:first';
  const exchange = {question: 'Worauf achten?', answer: 'Eine Beobachtung nennen.', attachments: [file.name], references: []};
  const legacy = join(archive, '_private', 'lesson-agent', createHash('sha256').update('legacy').digest('hex'));
  await mkdir(legacy, {mode: 0o700});
  await writeFile(join(legacy, 'chat.json'), JSON.stringify({
    schemaVersion: 1, lessonId: 'legacy', messages: [exchange], updatedAt: '2026-01-01T10:00:00.000Z',
  }));
  await writeFile(join(legacy, 'context-' + file.id + '.json'), JSON.stringify(file));
  const chat = await createLessonChats(files);
  assert.deepEqual(chat.messages('legacy'), [exchange]);
  assert.deepEqual(await files.readContext('legacy', file.id), file);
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

async function privateFixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'lesson-private-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const archive = join(root, 'archive');
  await mkdir(archive);
  const files = await openLessonFiles(archive);
  const store = join(archive, '_private', 'lesson-agent');
  const lesson = 'lesson:synthetic';
  const folder = join(store, createHash('sha256').update(lesson).digest('hex'));
  const file = attachment(sample);
  const context = join(folder, 'context-' + file.id + '.json');
  return {root, archive, files, store, lesson, folder, file, context, history: join(folder, 'chat.json')};
}

test('private store rejects redirected roots and intermediate lesson directories', async t => {
  const {root, archive, files, store, lesson, folder, file} = await privateFixture(t);
  const other = join(root, 'outside');
  await mkdir(other);
  await symlink(other, folder);
  await assert.rejects(files.histories(), /symbolischer Link/);
  await assert.rejects(files.listContext(lesson), /symbolischer Link/);
  await assert.rejects(files.readContext(lesson, file.id), /symbolischer Link/);
  await assert.rejects(files.saveContext(lesson, file), /symbolischer Link/);
  await assert.rejects(files.saveHistory(lesson, []), /symbolischer Link/);
  await assert.rejects(files.removeContext(lesson, file.id), /symbolischer Link/);
  await rm(folder);
  await rename(store, join(root, 'old-store'));
  await symlink(other, store);
  await assert.rejects(openLessonFiles(archive), /symbolischer Link/);
  await assert.rejects(files.histories(), /symbolischer Link/);
  await rm(store);
  await mkdir(store, {mode: 0o700});
  await assert.rejects(files.saveHistory(lesson, []), /ausgetauscht/);
  const privateRoot = join(archive, '_private');
  await rename(privateRoot, join(root, 'old-private-root'));
  await symlink(other, privateRoot);
  await assert.rejects(openLessonFiles(archive), /symbolischer Link/);
  await assert.rejects(readFile(join(other, 'lesson-agent', 'chat.json')), {code: 'ENOENT'});
});

test('context and history reject leaf links without reading, replacing, or removing their targets', async t => {
  const {root, files, lesson, file, context, history} = await privateFixture(t);
  await files.saveHistory(lesson, []);
  await rm(history);
  const outside = join(root, 'outside.json');
  const original = JSON.stringify(file);
  await writeFile(outside, original);
  for (const createLink of [symlink, link]) {
    await createLink(outside, context);
    await assert.rejects(files.listContext(lesson), /ohne Links/);
    await assert.rejects(files.readContext(lesson, file.id), /ohne Links/);
    await assert.rejects(files.saveContext(lesson, file), /ohne Links/);
    await assert.rejects(files.removeContext(lesson, file.id), /ohne Links/);
    await rm(context);
    await createLink(outside, history);
    await assert.rejects(files.histories(), /ohne Links/);
    await assert.rejects(files.saveHistory(lesson, []), /ohne Links/);
    await rm(history);
    assert.equal(await readFile(outside, 'utf8'), original);
  }
});

test('an intact V1 context must match its address, bytes and metadata', async t => {
  const {files, lesson, file, context} = await privateFixture(t);
  await files.saveContext(lesson, file);
  const other = attachment({name: file.name, data: Buffer.from('geänderte Quelle').toString('base64')});
  for (const invalid of [{...other, id: file.id}, {...file, type: 'application/pdf'}, {...file, size: 1}, {...file, name: '../test.md'}]) {
    await writeFile(context, JSON.stringify(invalid));
    await assert.rejects(files.listContext(lesson), /Ungültige gespeicherte Kontextdatei/);
    await assert.rejects(files.readContext(lesson, file.id), /Ungültige gespeicherte Kontextdatei/);
    await assert.rejects(files.saveContext(lesson, file), /Ungültige gespeicherte Kontextdatei/);
    await assert.rejects(files.saveContext(lesson, invalid), /Ungültige gespeicherte Kontextdatei/);
  }
  await truncate(context, 5 * 1024 * 1024);
  await assert.rejects(files.readContext(lesson, file.id), /Größenlimit/);
  await writeFile(context, 'null');
  await assert.rejects(files.readContext(lesson, file.id), /Ungültige private Stundenchat-Datei/);
  await files.removeContext(lesson, file.id);
  await files.removeContext(lesson, file.id);
  assert.deepEqual(await files.listContext(lesson), []);
});

test('independent host operations deduplicate simultaneous saves of the same context bytes', async t => {
  const {archive, files, lesson, file} = await privateFixture(t);
  const other = await openLessonFiles(archive);
  const alias = attachment({...sample, name: 'anderer-name.md'});
  const [first, second] = await Promise.all([files.saveContext(lesson, file), other.saveContext(lesson, alias)]);
  assert.deepEqual(first, second);
  assert.deepEqual(await files.listContext(lesson), [first]);
});

test('the private helper rejects a file replaced between inspection and read, replace, or unlink', async t => {
  const {files, root, lesson, file, folder, context, history} = await privateFixture(t);
  await files.saveContext(lesson, file);
  await files.saveHistory(lesson, []);
  // Schedule a synthetic regular-file exchange at the syscall boundary to
  // exercise descriptor identity checks without relying on process timing.
  const probe = `
import io
import os
import sys
from unittest.mock import patch
import private_lesson_store as store

root, selected, context, history = sys.argv[1:]
original_open = os.open

def replacement(path):
    with open(path + ".replacement", "wb") as file:
        file.write(b'{"synthetic": true}')
    os.replace(path + ".replacement", path)

def changed_open(name, flags, *args, **kwargs):
    if name == os.path.basename(context):
        replacement(context)
    return original_open(name, flags, *args, **kwargs)

def rejects(operation):
    try:
        operation()
    except ValueError as error:
        assert "ausgetauscht" in str(error), error
    else:
        raise AssertionError("exchanged object was accepted")

with store.absolute_directory(selected) as directory:
    with patch.object(store.os, "open", changed_open):
        rejects(lambda: store.read_record(directory, os.path.basename(context), store.CONTEXT_LIMIT))
    with patch.object(sys, "stdin", io.TextIOWrapper(io.BytesIO(b'{"new": true}'))):
        rejects(lambda: store.write_record(directory, "chat.json", store.HISTORY_LIMIT, lambda: replacement(history)))
    assert not any(name.endswith(".tmp") for name in os.listdir(directory))

with store.absolute_directory(root) as directory:
    rejects(lambda: store.lesson_operation(directory, os.path.basename(selected), "remove-context",
                                         os.path.basename(context), lambda: replacement(context)))
`;
  await promisify(execFile)('/usr/bin/python3', ['-B', '-c', probe, join(folder, '..'), folder, context, history],
    {cwd: fileURLToPath(new URL('.', import.meta.url))});
  assert.equal(await readFile(context, 'utf8'), '{"synthetic": true}');
  assert.equal(await readFile(history, 'utf8'), '{"synthetic": true}');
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
