import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir, symlink, cp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createLessonNotesStore } from './lesson-notes-store.mjs';
import { createArchiveMiddleware } from './archive-server.mjs';

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'tafelraum-lesson-notes-'));
  const archive = { format: 'tafelraum-unterrichtsarchiv', schemaVersion: 1,
    classes: [{ id: 'course', label: 'Testkurs' }, { id: 'other', label: 'Anderer Kurs' }], catalog: {
      version: 1, subjects: [{ id: 'bio', classId: 'course', label: 'Biologie' }], series: [], hiddenLessonIds: [], trash: [],
      lessons: ['one', 'two', 'undated'].map(id => ({ id, classId: 'course', subjectId: 'bio', seriesId: 'nerves', title: id,
        metadata: { scheduledFor: id === 'undated' ? null : id === 'one' ? '2026-10-28' : '2026-10-29' } })) } };
  await writeFile(path.join(root, 'archive.json'), JSON.stringify(archive));
  const middleware = createArchiveMiddleware(root);
  const server = http.createServer((q, s) => { void middleware(q, s, () => { s.writeHead(404); s.end(); }); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { await new Promise(r => server.close(r)); await rm(root, { recursive: true, force: true }); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  async function api(url, body, revision, extra = {}) {
    const response = await fetch(`${origin}/api/archive/${url}`, { method: body === undefined ? 'GET' : 'PUT', headers: {
      'X-Tafelraum-Lesson-Notes': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json',
        ...(revision === null ? { 'If-None-Match': '*' } : revision ? { 'If-Match': revision } : {}) }), ...extra,
    }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, value: await response.json() };
  }
  return { root, archive, api, origin };
}
test('reads are side-effect free; exact teacher origin and custom header are required', async t => {
  const { root, api, origin } = await fixture(t);
  assert.equal((await api('lessons/one/lesson-notes')).status, 200);
  assert.deepEqual(await readdir(root), ['archive.json']);
  for (const extra of [{ Origin: 'null' }, { Origin: 'http://127.0.0.1:1' }, { 'Sec-Fetch-Site': 'same-site' }, { 'X-Tafelraum-Lesson-Notes': '' }]) {
    assert.equal((await api('lessons/one/lesson-notes', undefined, undefined, extra)).status, 403);
  }
  assert.equal((await api('lessons/one/lesson-notes', undefined, undefined, { Origin: origin })).status, 200);
});
test('one free text per lesson, with idempotent writes and conflict protection', async t => {
  const { api, root } = await fixture(t);
  const url = 'lessons/one/lesson-notes';
  await api(url, { text: '' }, null);
  assert.deepEqual(await readdir(root), ['archive.json']);
  const text = 'Alex: Beispiel\nNächste Stunde fortsetzen';
  assert.equal((await api(url, { text })).status, 428);
  const first = await api(url, { text }, null);
  assert.equal(first.status, 200);
  assert.deepEqual(await api(url, { text }, null), first);
  assert.deepEqual(await api(url), first);
  assert.equal((await api('lessons/two/lesson-notes')).value.text, '');
  assert.equal((await api(url, { text: 'stale' }, null)).status, 409);
  assert.equal((await api(url, { text: 'x'.repeat(10001) }, first.value.revision)).status, 400);
  assert.equal((await api(url, { text: '' }, first.value.revision)).status, 200);
  assert.equal((await api(url)).value.text, '');
  assert.equal((await api('lessons/missing/lesson-notes')).status, 404);
});
test('legacy notes retain names only for written entries and convert on edit', async t => {
  const { api, root } = await fixture(t);
  const dir = path.join(root, '_private/student-notes');
  for (const kind of ['classes','lessons']) await mkdir(path.join(dir, kind), {recursive:true});
  const dates = { createdAt:'2026-10-12', updatedAt:'2026-10-13' };
  const students = ['Alex','Kim'].map(id => ({ id, displayName:id, archivedAt:dates.updatedAt, ...dates }));
  await writeFile(path.join(dir,'classes/course.json'), JSON.stringify({schemaVersion:1,classId:'course',students}));
  const file = path.join(dir,'lessons/one.json');
  const old = JSON.stringify({schemaVersion:1,classId:'course',lessonId:'one',scheduledForAtFirstNote:null,
    notes:[{studentId:'Alex',text:'Beispiel',...dates},{studentId:'Kim',text:'',...dates}]});
  await writeFile(file, old);
  const url = 'lessons/one/lesson-notes';
  const { value } = await api(url);
  assert.equal(value.text, 'Alex: Beispiel');
  assert.equal(await readFile(file,'utf8'), old);
  assert.equal((await api(url,{text:'frei'},value.revision)).status,200);
  const saved = JSON.parse(await readFile(file,'utf8'));
  assert.equal(saved.schemaVersion,2);
  assert.equal(saved.scheduledForAtFirstNote,null);
  assert.ok(!('notes' in saved));
  await rm(path.join(dir,'classes/course.json'));
  assert.equal((await api(url)).value.text,'frei');
});
test('corrupt private files are not overwritten; symlinks and encoded traversal are denied', async t => {
  const { api, root } = await fixture(t);
  await mkdir(path.join(root, '_private/student-notes/lessons'), { recursive: true });
  const target = path.join(root, '_private/student-notes/lessons/one.json');
  await writeFile(target, '{broken');
  assert.equal((await api('lessons/one/lesson-notes')).status, 422);
  assert.equal((await api('lessons/one/lesson-notes', { text: 'no' }, null)).status, 422);
  assert.equal(await readFile(target, 'utf8'), '{broken');
  assert.equal((await api('lessons/..%2Farchive/lesson-notes')).status, 400);
  await t.test('file symlink protection when link creation is permitted', async t => {
    await rm(target);
    try {
      await symlink(path.join(root, 'archive.json'), target, 'file');
    } catch (error) {
      if (process.platform === 'win32' && error.code === 'EPERM' && error.syscall === 'symlink') {
        t.skip('Windows denied file-symlink creation (EPERM); link protection requires another host');
        return;
      }
      throw error;
    }
    assert.equal((await api('lessons/one/lesson-notes')).status, 403);
  });
});
test('structured query filters, pagination, undated records and readonly CLI use the same domain', async t => {
  const { api, root } = await fixture(t);
  for (const lesson of ['one', 'two', 'undated']) await api(`lessons/${lesson}/lesson-notes`, { text: lesson }, null);
  const q = (await api('lesson-notes?classId=course&limit=1')).value;
  assert.equal(q.entries.length, 1); assert.ok(q.nextCursor); assert.equal(q.undatedCount, 1);
  const next = (await api(`lesson-notes?classId=course&limit=1&cursor=${encodeURIComponent(q.nextCursor)}`)).value;
  assert.notEqual(next.entries[0].lessonId, q.entries[0].lessonId);
  assert.equal((await api('lesson-notes?classId=course&from=2026-10-29')).value.entries.length, 1);
  assert.equal((await api('lesson-notes?classId=course&from=2026-02-30')).status, 400);
  const before = await readFile(path.join(root, 'archive.json'), 'utf8');
  const output = JSON.parse(execFileSync(process.execPath, ['../../scripts/read-lesson-notes.mjs', '--archive-root', root, '--class-id', 'course'], { encoding: 'utf8' }));
  assert.equal(output.entries.length, 3); assert.equal(output.entries[0].subjectName, 'Biologie');
  assert.throws(()=>execFileSync(process.execPath, ['../../scripts/read-lesson-notes.mjs', '--archive-root', 'relative-archive', '--class-id', 'course'], {stdio:'pipe'}), /absolute Archivwurzel/);
  assert.equal(await readFile(path.join(root, 'archive.json'), 'utf8'), before);
  const catalog = await api('');
  assert.ok(!JSON.stringify(catalog.value).includes('Synapse erklärt'));
  assert.ok(!Object.hasOwn(catalog.value, 'students'));
});

test('full archive restore preserves private text; trash and class scoping remain authoritative', async t => {
  const { api, root, archive, people, origin } = await fixture(t);
  await api('lessons/one/lesson-notes', { text: 'PRIVATE_NOTE_SENTINEL' }, null);
  const catalog = await (await fetch(`${origin}/api/archive`)).json();
  assert.ok(!JSON.stringify(catalog).includes('PRIVATE_NOTE_SENTINEL'));
  assert.equal((await api('lesson-notes?classId=other')).value.entries.length, 0);
  const target = await mkdtemp(path.join(os.tmpdir(), 'tafelraum-private-restore-'));
  t.after(() => rm(target, { recursive: true, force: true }));
  await cp(root, target, { recursive: true });
  const restored = createLessonNotesStore({ archiveRoot: target });
  const recovered = await restored.getLessonNotes('one');
  assert.equal(recovered.text, 'PRIVATE_NOTE_SENTINEL');
  assert.equal(await readFile(path.join(target, '_private/student-notes/lessons/one.json'), 'utf8'),
    await readFile(path.join(root, '_private/student-notes/lessons/one.json'), 'utf8'));
  archive.catalog.trash.push({ kind: 'lesson', id: 'one' });
  await writeFile(path.join(root, 'archive.json'), JSON.stringify(archive));
  assert.equal((await api('lessons/one/lesson-notes')).status, 404);
  assert.equal((await api('lesson-notes?classId=course')).value.entries.length, 0);
  archive.catalog.trash = []; await writeFile(path.join(root, 'archive.json'), JSON.stringify(archive));
  assert.equal((await api('lessons/one/lesson-notes')).value.text, 'PRIVATE_NOTE_SENTINEL');
});

test('retired person routes and fields cannot read or change private notes', async t => {
  const { api, origin } = await fixture(t);
  for (const route of ['classes/course/students', 'lessons/one/student-notes/alex', 'student-notes?classId=course']) {
    const response = await fetch(`${origin}/api/archive/${route}`, {headers:{'X-Tafelraum-Student-Notes':'1'}});
    assert.equal(response.status, 404);
  }
  assert.equal((await api('lesson-notes?classId=course&studentId=alex')).status, 400);
  assert.equal((await api('lessons/one/lesson-notes', {studentId:'alex',text:'old'}, null)).status, 400);
});
