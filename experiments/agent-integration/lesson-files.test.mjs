import assert from 'node:assert/strict';
import {test} from 'node:test';
import {subscribe, unsubscribe} from 'node:diagnostics_channel';
import {once} from 'node:events';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, truncate, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {attachment, attachmentInput, openLessonFiles, persistentDirectoryId} from './lesson-files.mjs';
import {createLiveTurn} from './live-turn.mjs';
import {resolveReference} from './lesson-references.mjs';

const sample = {name: 'quelle.md', data: Buffer.from('Beobachtung aus dem Versuch').toString('base64')};

test('V1 context remains deduplicated and scoped to the lesson across reopen', async t => {
  const {files, lesson, file, archive} = await privateFixture(t);
  await files.saveContext(lesson, file);
  await files.saveContext(lesson, attachment({...sample, name: 'kopie.md'}));
  const reopened = await openLessonFiles(archive);
  assert.deepEqual((await reopened.listContext(lesson)).map(item => item.name), [file.name]);
  assert.deepEqual(await reopened.listContext('other'), []);
  await assert.rejects(reopened.readContext('other', file.id), /nicht in dieser Stunde/);
  await assert.rejects(reopened.readContext(lesson, '../../chat.json'), /Unbekannte/);
  assert.equal((await reopened.readContext(lesson, file.id)).data, sample.data);
  assert.match((await attachmentInput(file))[0].text, /Beobachtung aus dem Versuch/);
  await reopened.removeContext(lesson, file.id);
  assert.deepEqual(await reopened.listContext(lesson), []);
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

test('only a reliable birth time permits device renumbering', () => {
  const dir = {dev: 1n, ino: 42n, birthtimeNs: 1234567890123456789n};
  const id = persistentDirectoryId(dir);
  assert.equal(persistentDirectoryId({...dir, dev: 3n}), id);
  assert.notEqual(persistentDirectoryId({...dir, birthtimeNs: dir.birthtimeNs + 1n}), id);
  assert.notEqual(persistentDirectoryId({...dir, ino: 43n}), id);
  assert.equal(persistentDirectoryId({...dir, birthtimeNs: 0n}), '1:42');
});

test('exact legacy settings migrate once, survive renumbering and never follow a replaced store', async t => {
  const {root, archive, store} = await privateFixture(t);
  const profile = join(root, 'profile');
  await mkdir(profile, {mode: 0o700});
  const recipient = 'a'.repeat(64);
  const conversations = join(store, 'conversations');
  const dirs = await Promise.all([archive, join(archive, '_private'), store, conversations, profile]
    .map(path => lstat(path, {bigint: true})));
  const ids = dirs.map(info => `${info.dev}:${info.ino}`);
  const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
  // Simulate an older scope becoming visible again after the first lookup.
  const otherRecipient = 'b'.repeat(64);
  const initial = await openLessonFiles(archive, profile);
  assert.equal(await initial.collectionGranted(otherRecipient), false);
  assert.equal(await initial.getWorkMode(otherRecipient), 'confirm');
  for (const [prefix, kind, value] of [['collection', 'collection-read', {read: true}], ['work-mode', 'work-mode', {mode: 'prepare'}]]) {
    for (const account of [recipient, otherRecipient]) {
      const scope = hash([kind + '-v1', archive, ids.slice(0, 4), profile, ids[4], account]);
      await writeFile(join(profile, prefix + '-' + scope + '.json'), JSON.stringify({version: 1, scope, ...value}), {mode: 0o600});
    }
  }
  const files = await openLessonFiles(archive, profile);
  assert.equal(await files.collectionGranted(otherRecipient), false);
  assert.equal(await files.getWorkMode(otherRecipient), 'confirm');
  assert.equal(await files.collectionGranted(recipient), true);
  assert.equal(await files.getWorkMode(recipient), 'prepare');
  if (dirs.every(info => info.birthtimeNs > 0n)) {
    const next = dirs.map(info => persistentDirectoryId({...info, dev: info.dev + 2n}));
    const scope = hash(['collection-read-v2', archive, profile, next, recipient]);
    assert.equal(JSON.parse(await readFile(join(profile, 'collection-' + scope + '.json'))).read, true);
  }
  await files.setCollectionGranted(recipient, false);
  assert.equal(await (await openLessonFiles(archive, profile)).collectionGranted(recipient), false);
  await files.setCollectionGranted(recipient, true);
  await rename(conversations, conversations + '-old');
  await mkdir(conversations, {mode: 0o700});
  await assert.rejects(files.collectionGranted(recipient));
  const other = await openLessonFiles(archive, profile);
  assert.equal(await other.collectionGranted(recipient), false);
  assert.equal(await other.getWorkMode(recipient), 'confirm');
});

test('collection consent is bound to the profile, archive, and verified recipient', async t => {
  const {root, archive} = await privateFixture(t);
  const profile = join(root, 'profile');
  const other = join(root, 'other');
  const second = join(root, 'second');
  await Promise.all([profile, other, second].map(path => mkdir(path, {mode: 0o700})));
  const a = 'a'.repeat(64), b = 'b'.repeat(64);
  const files = await openLessonFiles(archive, profile);
  assert.equal(await files.collectionGranted(a), false);
  await assert.rejects(files.setCollectionGranted('', true));
  assert.equal(await files.setCollectionGranted(a, true), true);
  assert.equal(await files.collectionGranted(b), false);
  assert.equal(await (await openLessonFiles(archive, other)).collectionGranted(a), false);
  assert.equal(await (await openLessonFiles(second, profile)).collectionGranted(a), false);
  const reopened = await openLessonFiles(archive, profile);
  assert.equal(await reopened.collectionGranted(a), true);
  await reopened.setCollectionGranted(a, false);
  assert.equal(await files.collectionGranted(a), false);
  await rename(profile, profile + '-old');
  await mkdir(profile);
  await assert.rejects(files.setCollectionGranted(a, true));
});

test('a burst of profile checks releases locks, rejects a lost reader and closes on idle', {timeout: 15_000}, async t => {
  const {root, archive} = await privateFixture(t);
  const profile = join(root, 'profile');
  await mkdir(profile, {mode: 0o700});
  const files = await openLessonFiles(archive, profile);
  const readers = [];
  const watch = ({process: child}) => child.once('spawn', () => {
    if (child.spawnargs.includes('read-profiles')) readers.push(child);
  });
  subscribe('child_process', watch);
  t.after(async () => {
    unsubscribe('child_process', watch);
    await files.closeProfileReader();
  });
  const a = 'a'.repeat(64), b = 'b'.repeat(64);
  await files.setCollectionGranted(a, true);
  await files.setWorkMode(b, 'prepare', 'confirm');
  assert.deepEqual(await Promise.all([files.collectionGranted(a), files.getWorkMode(b),
    files.profileSettings(a), files.profileSettings(b)]),
    [true, 'prepare', {granted: true, workMode: 'confirm'}, {granted: false, workMode: 'prepare'}]);
  assert.equal(readers.length, 1);
  // The warm reader checks names anew. File validation stays on the normal path.
  const file = attachment(sample);
  assert.deepEqual(await files.listContext('lesson'), []);
  await files.saveContext('lesson', file);
  assert.deepEqual((await files.listContext('lesson')).map(item => item.id), [file.id]);
  await files.removeContext('lesson', file.id);
  assert.deepEqual(await files.listContext('lesson'), []);
  // A separate writer takes the exclusive lock between requests.
  await files.setCollectionGranted(a, false);
  assert.equal(await files.collectionGranted(a), false);
  assert.equal(readers.length, 1);

  // Interrupt this test's own helper exactly as the next request is sent.
  t.mock.method(readers[0].stdin, 'write', () => readers[0].kill('SIGKILL'), {times: 1});
  await assert.rejects(files.getWorkMode(b));
  assert.equal(await files.getWorkMode(b), 'prepare');
  assert.equal(readers.length, 2);
  assert.deepEqual(await once(readers[1], 'close'), [0, null]);
  assert.equal(await files.collectionGranted(a), false);
  assert.equal(readers.length, 3);
  await files.closeProfileReader();
  assert.equal(readers[2].exitCode, 0);
});

test('a joint profile read checks both scopes anew and never returns a partial result', async t => {
  const {root, archive} = await privateFixture(t);
  const profile = join(root, 'profile');
  await mkdir(profile, {mode: 0o700});
  const files = await openLessonFiles(archive, profile);
  const recipient = 'a'.repeat(64);
  const read = () => files.profileSettings(recipient);
  assert.deepEqual(await read(), {granted: false, workMode: 'confirm'});
  await files.setCollectionGranted(recipient, true);
  await files.setWorkMode(recipient, 'prepare', 'confirm');
  assert.deepEqual(await read(), {granted: true, workMode: 'prepare'});
  const name = (await readdir(profile)).find(name => name.startsWith('work-mode-'));
  assert.deepEqual(await files.profileSettings('b'.repeat(64)), {granted: false, workMode: 'confirm'});
  await files.setCollectionGranted(recipient, false);
  assert.deepEqual(await read(), {granted: false, workMode: 'prepare'});
  await writeFile(join(profile, name), JSON.stringify({mode: 'draft'}));
  await assert.rejects(read(), /Ungültige private Einstellung/);
  assert.equal(await files.collectionGranted(recipient), false);
  await rename(profile, profile + '-old');
  await mkdir(profile, {mode: 0o700});
  await assert.rejects(read(), /ausgetauscht/);
  await assert.rejects(files.profileSettings(''), /verifiziertes Konto/);
});

test('work mode is persistent, scope-bound and decided independently of collection access', async t => {
  const {root, archive} = await privateFixture(t);
  const profile = join(root, 'profile');
  const otherProfile = join(root, 'other-profile');
  const otherArchive = join(root, 'other-archive');
  await Promise.all([profile, otherProfile, otherArchive].map(path => mkdir(path, {mode: 0o700})));
  const recipient = 'a'.repeat(64);
  const files = await openLessonFiles(archive, profile);
  assert.equal(await files.getWorkMode(recipient), 'confirm');
  assert.equal(await files.setWorkMode(recipient, 'prepare', 'confirm'), 'prepare');
  const record = join(profile, (await readdir(profile)).find(name => name.startsWith('work-mode-')));
  assert.equal(await files.collectionGranted(recipient), false);
  assert.equal(await files.getWorkMode('b'.repeat(64)), 'confirm');
  assert.equal(await (await openLessonFiles(archive, otherProfile)).getWorkMode(recipient), 'confirm');
  assert.equal(await (await openLessonFiles(otherArchive, profile)).getWorkMode(recipient), 'confirm');
  await assert.rejects(files.getWorkMode(''), /verifiziertes Konto/);
  assert.throws(() => files.setWorkMode(recipient, 'unknown', 'prepare'), /Ungültiger Arbeitsmodus/);
  const reopened = await openLessonFiles(archive, profile);
  assert.equal(await reopened.getWorkMode(recipient), 'prepare');
  const decisions = await Promise.all([
    reopened.setWorkMode(recipient, 'confirm', 'prepare'),
    files.setWorkMode(recipient, 'draft', 'prepare'),
  ]);
  assert.equal(decisions.filter(Boolean).length, 1);
  const selected = decisions.find(Boolean);
  assert.equal(await files.getWorkMode(recipient), selected);
  await files.setCollectionGranted(recipient, true);
  assert.equal(await files.getWorkMode(recipient), selected);
  await writeFile(record, JSON.stringify({mode: 'prepare'}));
  await assert.rejects(files.getWorkMode(recipient), /Ungültige private Einstellung/);
  await rename(profile, profile + '-old');
  await mkdir(profile, {mode: 0o700});
  await assert.rejects(files.getWorkMode(recipient), /ausgetauscht/);
  assert.equal(await (await openLessonFiles(archive, profile)).getWorkMode(recipient), 'confirm');
});

test('private store rejects redirected roots and intermediate lesson directories', async t => {
  const {root, archive, files, store, lesson, folder, file} = await privateFixture(t);
  const other = join(root, 'outside');
  await mkdir(other);
  await symlink(other, folder);
  assert.deepEqual(await files.legacyHistories(), [[folder.split('/').at(-1), null]]);
  await assert.rejects(files.listContext(lesson), /symbolischer Link/);
  await assert.rejects(files.readContext(lesson, file.id), /symbolischer Link/);
  await assert.rejects(files.saveContext(lesson, file), /symbolischer Link/);
  await assert.rejects(files.removeContext(lesson, file.id), /symbolischer Link/);
  await rm(folder);
  await rename(store, join(root, 'old-store'));
  await symlink(other, store);
  await assert.rejects(openLessonFiles(archive), /symbolischer Link/);
  await assert.rejects(files.legacyHistories(), /symbolischer Link/);
  await rm(store);
  await mkdir(store, {mode: 0o700});
  await assert.rejects(files.saveContext(lesson, file), /ausgetauscht/);
  const privateRoot = join(archive, '_private');
  await rename(privateRoot, join(root, 'old-private-root'));
  await symlink(other, privateRoot);
  await assert.rejects(openLessonFiles(archive), /symbolischer Link/);
  await assert.rejects(readFile(join(other, 'lesson-agent', 'chat.json')), {code: 'ENOENT'});
});

test('context and history reject leaf links without reading, replacing, or removing their targets', async t => {
  const {root, files, lesson, file, context, history} = await privateFixture(t);
  await files.saveContext(lesson, file);
  await rm(context);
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
    assert.deepEqual(await files.legacyHistories(), [[createHash('sha256').update(lesson).digest('hex'), null]]);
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
  const {files, lesson, file, folder, context, history} = await privateFixture(t);
  await files.saveContext(lesson, file);
  await writeFile(history, '{}');
  // Schedule a synthetic regular-file exchange at the syscall boundary to
  // exercise descriptor identity checks without relying on process timing.
  const probe = `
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
    rejects(lambda: store.write_record(directory, "chat.json", store.HISTORY_LIMIT,
                                       lambda: replacement(history), b'{"new": true}'))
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
  assert.equal(running.snapshot('lesson').answer, 'Erster Absatz\n\nZweiter Absatz');
  const approval = running.ask({kind: 'approval', text: 'Speichern?'});
  const pendingId = running.snapshot('lesson').pending.id;
  assert.deepEqual(running.snapshot('other'), {id: running.id, conversationId: 'lesson',
    pendingRequestId: pendingId, pendingApprovalId: pendingId});
  assert.equal(running.answer('stale-id', true), false);
  assert.equal(running.answer(running.snapshot('lesson').pending.id, true), true);
  assert.equal(await approval, true);
  const next = running.ask({kind: 'approval', text: 'Öffnen?'});
  running.stop();
  assert.equal(await next, null);
  assert.equal(running.snapshot('lesson').pending, undefined);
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
