import { createHash } from 'node:crypto';
import { readFile, lstat, chmod } from 'node:fs/promises';
import path from 'node:path';

export class LessonNotesError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (message, status = 400) => { throw new LessonNotesError(status, message); };
const object = value => value && typeof value === 'object' && !Array.isArray(value);
export function lessonNotesId(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value)) fail('Ungültige Zuordnung.');
  return value;
}
export const lessonNotesRevision = value => value === null ? null : `"${createHash('sha256').update(JSON.stringify(value)).digest('hex')}"`;
const timestamp = value => typeof value === 'string' && !Number.isNaN(Date.parse(value));
const unique = values => new Set(values).size === values.length;
function validPerson(p) {
  return object(p) && typeof p.id === 'string' && typeof p.displayName === 'string' && p.displayName.trim()
    && p.displayName.length <= 100 && timestamp(p.createdAt) && timestamp(p.updatedAt)
    && (p.archivedAt === null || timestamp(p.archivedAt));
}
function validateRoster(doc, classId) {
  if (!object(doc) || doc.schemaVersion !== 1 || doc.classId !== classId || !Array.isArray(doc.students)
    || !doc.students.every(validPerson) || !unique(doc.students.map(p => p.id))) fail('Die gespeicherte Namensliste ist ungültig.', 422);
  doc.students.forEach(p => lessonNotesId(p.id));
  return doc;
}
function validateLegacyLesson(doc, lesson) {
  if (!object(doc) || doc.schemaVersion !== 1 || doc.lessonId !== lesson.id || doc.classId !== lesson.classId
    || !(doc.scheduledForAtFirstNote === null || validDate(doc.scheduledForAtFirstNote)) || !Array.isArray(doc.notes)
    || !doc.notes.every(n => object(n) && typeof n.text === 'string'
      && n.text.length <= 10000 && timestamp(n.createdAt) && timestamp(n.updatedAt)) || !unique(doc.notes.map(n => n.studentId))) fail('Die gespeicherten Stundennotizen sind ungültig.', 422);
  doc.notes.forEach(n => lessonNotesId(n.studentId));
  return doc;
}
function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
function visible(archive, lesson) {
  const c = archive.catalog;
  return !(c.hiddenLessonIds ?? []).includes(lesson.id) && !(c.trash ?? []).some(item =>
    (item.kind === 'lesson' && item.id === lesson.id) || (item.kind === 'series' && item.id === lesson.seriesId)
      || (item.kind === 'subject' && item.id === lesson.subjectId));
}

/** One canonical private domain. A missing writer deliberately creates a readonly reader. */
export function createLessonNotesStore({ archiveRoot, readArchive, writeJson, now = () => new Date().toISOString() }) {
  const root = path.resolve(archiveRoot);
  const privateRoot = path.join(root, '_private', 'student-notes');
  const archiveKey = createHash('sha256').update(root).digest('hex');
  let queue = Promise.resolve();
  const transact = work => {
    const result = queue.then(work, work);
    queue = result.then(() => undefined, () => undefined);
    return result;
  };
  async function archive() {
    const result = readArchive ? await readArchive() : JSON.parse(await readFile(path.join(root, 'archive.json'), 'utf8'));
    if (result.format !== 'tafelraum-unterrichtsarchiv' || result.schemaVersion !== 1
      || !Array.isArray(result.classes) || !Array.isArray(result.catalog?.lessons)) fail('Das Unterrichtsarchiv ist ungültig.', 422);
    return result;
  }
  async function safeFile(kind, id) {
    lessonNotesId(id);
    const target = path.join(privateRoot, kind, `${id}.json`);
    let current = root;
    for (const part of path.relative(root, target).split(path.sep)) {
      current = path.join(current, part);
      const info = await lstat(current).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
      if (info?.isSymbolicLink()) fail('Verknüpfte private Archivpfade sind nicht erlaubt.', 403);
    }
    return target;
  }
  async function read(kind, id) {
    try { return JSON.parse(await readFile(await safeFile(kind, id), 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return null; if (e instanceof SyntaxError) fail('Private Archivdatei ist beschädigt.', 422); throw e; }
  }
  async function writeLesson(id, value) {
    if (!writeJson) fail('Dieser Zugriff ist nur lesend.', 405);
    const file = await safeFile('lessons', id);
    await writeJson(file, value, { historyRoot: path.join(privateRoot, '.history', 'lessons', id),
      historyPrefix: 'lessons', minimumHistoryIntervalMs: 30000 });
    await chmod(path.join(root, '_private'), 0o700);
    await chmod(file, 0o600);
  }
  function requireClass(a, classId) {
    lessonNotesId(classId);
    if (!a.classes.some(c => c.id === classId)) fail('Klasse oder Kurs wurde nicht gefunden.', 404);
  }
  function requireLesson(a, id) {
    lessonNotesId(id);
    const lesson = a.catalog.lessons.find(l => l.id === id);
    if (!lesson || !visible(a, lesson)) fail('Unterricht wurde nicht gefunden.', 404);
    requireClass(a, lesson.classId);
    return lesson;
  }
  function requireRevision(expected, current) {
    if (expected === undefined) fail('Die geladene Basisrevision fehlt.', 428);
    if (expected !== current) fail('Der Eintrag wurde inzwischen geändert. Der eigene Entwurf bleibt erhalten.', 409);
  }
  // Only legacy files need the course list. Reading never changes the archive.
  async function readLesson(lesson) {
    const doc = await read('lessons', lesson.id);
    if (doc === null) return null;
    if (doc.schemaVersion === 1) {
      validateLegacyLesson(doc, lesson);
      const notes = doc.notes.filter(n => n.text.trim());
      if (!notes.length) return null;
      const people = validateRoster(await read('classes', lesson.classId), lesson.classId);
      const names = new Map(people.students.map(p => [p.id, p.displayName]));
      const text = notes.map(n => {
        if (!names.has(n.studentId)) fail('Eine Notiz hat keine gültige Personenzuordnung.', 422);
        return `${names.get(n.studentId)}: ${n.text}`;
      }).join('\n\n');
      return { text, scheduledForAtFirstNote: doc.scheduledForAtFirstNote,
        createdAt: notes.map(n => n.createdAt).sort()[0], updatedAt: notes.map(n => n.updatedAt).sort().at(-1) };
    }
    if (doc.schemaVersion !== 2 || doc.lessonId !== lesson.id || doc.classId !== lesson.classId
      || !(doc.scheduledForAtFirstNote === null || validDate(doc.scheduledForAtFirstNote))
      || typeof doc.text !== 'string' || !timestamp(doc.createdAt) || !timestamp(doc.updatedAt))
      fail('Die gespeicherten Stundennotizen sind ungültig.', 422);
    return doc;
  }
  function view(lessonId, doc) {
    return { archiveKey, lessonId, text: doc?.text ?? '', revision: lessonNotesRevision(doc) };
  }
  async function getLessonNotes(lessonId) {
    await queue;
    return view(lessonId, await readLesson(requireLesson(await archive(), lessonId)));
  }
  async function putNote(lessonId, text, expected) {
    return transact(async () => {
      const lesson = requireLesson(await archive(), lessonId);
      const old = await readLesson(lesson);
      if (typeof text !== 'string' || text.length > Math.max(10000, old?.text.length ?? 0))
        fail('Die Notiz darf höchstens 10.000 Zeichen enthalten.');
      if ((old?.text ?? '') === text) return view(lessonId, old);
      requireRevision(expected, lessonNotesRevision(old));
      const time = now();
      const next = { schemaVersion: 2, lessonId, classId: lesson.classId, text,
        createdAt: old?.createdAt ?? time, updatedAt: time,
        scheduledForAtFirstNote: old ? old.scheduledForAtFirstNote :
          validDate(lesson.metadata?.scheduledFor) ? lesson.metadata.scheduledFor : null };
      await writeLesson(lessonId, next);
      return view(lessonId, next);
    });
  }
  async function query(filters = {}) {
    await queue;
    const a = await archive(), classId = lessonNotesId(filters.classId);
    requireClass(a, classId);
    if (Object.keys(filters).some(key => !['classId', 'subjectId', 'seriesId', 'from', 'to', 'limit', 'cursor'].includes(key)))
      fail('Ungültiger Filter.');
    for (const key of ['subjectId', 'seriesId']) if (filters[key] !== undefined) lessonNotesId(filters[key]);
    for (const key of ['from', 'to']) if (filters[key] !== undefined && !validDate(filters[key])) fail('Ungültiger Datumsfilter.');
    if (filters.from && filters.to && filters.from > filters.to) fail('Ungültiger Zeitraum.');
    const limit = filters.limit === undefined ? 200 : Number(filters.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) fail('Das Abfragelimit muss zwischen 1 und 500 liegen.');
    const scopeHash = lessonNotesRevision({ classId, subjectId: filters.subjectId, seriesId: filters.seriesId, from: filters.from, to: filters.to });
    let after = '';
    if (filters.cursor) {
      try { const c = JSON.parse(Buffer.from(filters.cursor, 'base64url').toString());
        if (c.scope !== scopeHash || typeof c.after !== 'string') throw new Error(); after = c.after;
      } catch { fail('Ungültiger Abfragecursor.'); }
    }
    const entries = []; let undatedCount = 0;
    const lessons = a.catalog.lessons.filter(l => l.classId === classId && visible(a, l)
      && (!filters.subjectId || l.subjectId === filters.subjectId) && (!filters.seriesId || l.seriesId === filters.seriesId));
    for (const lesson of lessons) {
      const doc = await readLesson(lesson);
      if (!doc?.text.trim()) continue;
      if (doc.scheduledForAtFirstNote === null) undatedCount++;
      if ((filters.from || filters.to) && (doc.scheduledForAtFirstNote === null
        || (filters.from && doc.scheduledForAtFirstNote < filters.from) || (filters.to && doc.scheduledForAtFirstNote > filters.to))) continue;
      const key = `${doc.scheduledForAtFirstNote ?? doc.createdAt}\t${lesson.id}`;
      entries.push({ text: doc.text, createdAt: doc.createdAt, updatedAt: doc.updatedAt,
        classId, className: a.classes.find(c => c.id === classId)?.label, lessonId: lesson.id, lessonTitle: lesson.title,
        subjectId: lesson.subjectId, subjectName: a.catalog.subjects?.find(s => s.id === lesson.subjectId)?.label ?? '',
        seriesId: lesson.seriesId, scheduledForAtFirstNote: doc.scheduledForAtFirstNote,
        dateBasis: 'lesson-schedule-at-first-note', source: { lessonId: lesson.id }, key });
    }
    entries.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    const remaining = entries.filter(e => e.key > after), page = remaining.slice(0, limit);
    return { schemaVersion: 2, archiveKey, entries: page.map(({ key: _key, ...entry }) => entry), undatedCount,
      nextCursor: remaining.length > limit ? Buffer.from(JSON.stringify({ scope: scopeHash, after: page.at(-1).key })).toString('base64url') : null };
  }
  return { getLessonNotes, putNote, query };
}
