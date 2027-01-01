import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFile} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {cp, link, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {startTurnDiagnostics} from './turn-diagnostics.mjs';
import {createConversations} from './lesson-chats.mjs';
import {attachment, openLessonFiles} from './lesson-files.mjs';

const cwd = fileURLToPath(new URL('.', import.meta.url));
const digest = value => createHash('sha256').update(value).digest('hex');
const original = {question: 'Welche Menge?', answer: 'Drei Messwerte', attachments: ['quelle.md'],
  sources: [{lessonId: 'other', lesson: 'Auswertung', title: 'Messwerte'}],
  references: [{kind: 'clip', lessonId: 'lesson:one', clipId: 'clip1', title: 'Clip'}], interrupted: true};
function turn(turnId, attributes = {}) {
  return {turnId, requestHash: 'digest-' + turnId, status: 'completed', question: 'Neuer Auftrag', answer: 'Neuer Inhalt', ...attributes};
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'conversation-v2-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const archive = join(root, 'archive');
  await mkdir(archive);
  const files = await openLessonFiles(archive);
  const store = join(archive, '_private', 'lesson-agent');
  const folder = join(store, 'conversations');

  async function seed(lessonId, attributes = {}, address = digest(lessonId)) {
    const directory = join(store, address);
    await mkdir(directory, {mode: 0o700});
    const file = join(directory, 'chat.json');
    const data = JSON.stringify({schemaVersion: 1, lessonId, messages: [original], updatedAt: '2026-01-03T11:00:00.000Z', ...attributes});
    await writeFile(file, data);
    return {directory, file, data};
  }
  return {root, archive, files, folder, store, seed, reopen: async () => createConversations(await openLessonFiles(archive))};
}

test('migration is additive, retains V1 order and origins, and skips malformed neighbours or unknown timestamps', async t => {
  const {files, store, seed, reopen} = await fixture(t);
  const file = attachment({name: 'quelle.md', data: Buffer.from('Beobachtungen').toString('base64')});
  const first = await seed('lesson:one', {messages: [original, {question: 'Zweite Frage?', answer: 'Zweite Antwort.'}]});
  const second = await seed('lesson:orphan', {updatedAt: undefined, messages: [{question: 'Eigene Frage', answer: 'Antwort'}]});
  await writeFile(join(first.directory, 'context-' + file.id + '.json'), JSON.stringify(file));
  await seed('lesson:wrong', {}, digest('lesson:wrong-address'));
  await seed('lesson:bad-exchange', {messages: [null]});
  await seed('lesson:bad-attachments', {messages: [{...original, attachments: 'keine Liste'}]});
  await seed('lesson:bad-sources', {messages: [{...original, sources: [null]}]});
  await seed('lesson:bad-references', {messages: [{...original, references: [{...original.references[0], clipId: null}]}]});
  const broken = await seed('lesson:bad-json');
  await writeFile(broken.file, '{');
  await symlink(first.directory, join(store, digest('lesson:symlink')));
  await seed('lesson:context-only', {messages: []});

  const chats = await createConversations(files);
  const [a, b] = chats.list();
  assert.equal(chats.skippedLegacy, 7);
  assert.equal(a.legacyLessonId, 'lesson:one');
  assert.equal(b.legacyLessonId, 'lesson:orphan');
  assert.equal(chats.selectedId, a.id);
  assert.equal(a.status, 'archived');
  assert.equal(a.title, 'Welche Menge?');
  assert.equal(b.title, 'Eigene Frage');
  assert.equal(a.createdAt, null);
  assert.equal(a.updatedAt, '2026-01-03T11:00:00.000Z');
  assert.equal(b.updatedAt, null);
  assert.deepEqual(chats.get(a.id).messages, JSON.parse(first.data).messages);
  assert.deepEqual(await files.readContext('lesson:one', file.id), file);
  assert.equal(await readFile(first.file, 'utf8'), first.data);
  assert.equal(await readFile(second.file, 'utf8'), second.data);
  assert.equal(await readFile(broken.file, 'utf8'), '{');
  assert.deepEqual((await reopen()).list(), chats.list());
  assert.equal('saveHistory' in files, false);
});

test('restart resumes partially committed imports and purge tombstones exclude stale origins', async t => {
  const {archive, folder, seed, reopen} = await fixture(t);
  const one = await seed('lesson:one');
  const two = await seed('lesson:two');
  const start = `
import {createConversations} from './lesson-chats.mjs';
import {openLessonFiles} from './lesson-files.mjs';
const files = await openLessonFiles(process.argv[1]);
const write = files.writeConversation;
files.writeConversation = async (...args) => {
  const result = await write(...args);
  process.kill(process.pid, 'SIGKILL');
  return result;
};
await createConversations(files);`;
  const run = promisify(execFile);
  await assert.rejects(run(process.execPath, ['--input-type=module', '-e', start, archive], {cwd}), {signal: 'SIGKILL'});
  const [committed] = await readdir(folder);
  assert.ok(committed.endsWith('.json'));
  const chats = await reopen();
  assert.equal(chats.list().length, 2);
  const {id, revision} = chats.list().find(record => record.legacyLessonId === 'lesson:one');
  await chats.change({op: 'trash', conversationId: id, revision});
  await assert.rejects(chats.change({op: 'purge', conversationId: id, revision: revision + 1}), /Bestätige/);
  await chats.change({op: 'purge', conversationId: id, revision: revision + 1, confirmed: true});
  assert.equal(chats.get(id), undefined);
  const tombstone = JSON.parse(await readFile(join(folder, id + '.json'), 'utf8'));
  assert.deepEqual(tombstone, {schemaVersion: 2, id, status: 'purged'});
  assert.equal((await reopen()).list().length, 1);
  assert.equal((await reopen()).get(id), undefined);
  assert.equal(await readFile(one.file, 'utf8'), one.data);
  assert.equal(await readFile(two.file, 'utf8'), two.data);
});

test('first-start creation, last selection, revisions, draft and status survive concurrent local writes and reopen', async t => {
  const {files, reopen} = await fixture(t);
  const [chats, other] = await Promise.all([createConversations(files), reopen()]);
  const first = chats.selectedId;
  assert.equal(other.selectedId, first);
  assert.equal(chats.list().length, 1);
  const second = await chats.change({op: 'create', title: 'Neuer Titel'});
  assert.notEqual(first, second);
  assert.equal((await reopen()).selectedId, second);
  const {updatedAt} = chats.get(second);
  const source = attachment({name: 'quelle.md', data: Buffer.from('Beobachtungen').toString('base64')});
  const {name, data, type} = source;
  const draft = {text: 'Ungefragte Notiz', attachments: [{name, data, type}], saved: [source.id], keep: true,
    inputReferences: [{kind: 'selection', lessonId: 'lesson:bound', revision: 'v1', elementIds: ['box']}],
    contextLessonId: 'lesson:bound', recall: [0], clientTurnId: randomUUID()};
  const draftChange = {op: 'draft', conversationId: second, draftVersion: 0, draft};
  await assert.rejects(chats.change({...draftChange, draft: {...draft,
    inputReferences: Array(9).fill(draft.inputReferences[0])}}), /Verweis/);
  await chats.change(draftChange);
  assert.equal(chats.get(second).updatedAt, updatedAt);
  assert.equal(chats.get(second).revision, 0);
  assert.equal(chats.get(second).draftVersion, 1);
  await assert.rejects(chats.change({...draftChange, draft: null}), /inzwischen geändert/);
  await chats.change({op: 'rename', conversationId: second, revision: 0, title: 'Neuer Name'});
  assert.equal(chats.get(second).draftVersion, 1);
  assert.deepEqual(chats.get(second).draft, draft);
  assert.deepEqual(chats.get(second).messages, []);
  const fresh = await reopen();
  assert.deepEqual(fresh.get(second).draft, draft);
  assert.equal(fresh.get(second).title, 'Neuer Name');
  await fresh.change({op: 'select', conversationId: first});
  assert.equal((await reopen()).selectedId, first);
  await fresh.change({op: 'archive', conversationId: second, revision: 1});
  await assert.rejects(chats.change({op: 'trash', conversationId: second, revision: 1}), /inzwischen geändert/);
  assert.equal(chats.get(second).status, 'archived');
  await chats.change({op: 'trash', conversationId: second, revision: 2});
  await chats.change({op: 'restore', conversationId: second, revision: 3});
  assert.equal(chats.get(second).status, 'archived');
  await chats.change({op: 'restore', conversationId: second, revision: 4});
  assert.equal(chats.get(second).status, 'active');
  await chats.putTurn(second, turn('manual-title'));
  assert.equal((await reopen()).get(second).title, 'Neuer Name');
  assert.deepEqual((await reopen()).get(second).draft, draft);
});

test('diagnostics bound large turns and reject free text in tool and native events', () => {
  const d = startTurnDiagnostics({});
  const finish = d.call({tool:'secret', callId:'secret', arguments:{action:'secret'}}, new Map());
  d.effect({id:randomUUID(), status:'confirmed'});
  finish('returned', {sent:true});
  for (let i=0; i<80; i++) d.native({type:'agentMessage', id:'secret', text:'secret', durationMs:i});
  const summary = d.snapshot('completed');
  assert.equal(summary.eventCounts['native-item'],80);
  assert.equal(summary.events.length,64);
  assert.equal(summary.omittedEvents,18);
  assert.equal(summary.events[0].name,'unknown');
  assert.equal(summary.events.at(-1).durationMs,79);
  assert.doesNotMatch(JSON.stringify(summary), /secret/);
});

test('only the last 24 diagnostic summaries survive a reopen, without removing messages', async t => {
  const {files, reopen} = await fixture(t);
  const chats = await createConversations(files);
  const id = chats.selectedId;
  for (let i = 0; i < 25; i++) await chats.putTurn(id, turn(String(i), {diagnostics: {version: 1, durationMs: i}}));
  const {messages} = (await reopen()).get(id);
  assert.equal(messages.length, 25);
  assert.equal(messages[0].diagnostics, undefined);
  assert.equal(messages[1].diagnostics.durationMs, 1);
  assert.equal(messages.at(-1).diagnostics.durationMs, 24);
});

test('completed and interrupted turns settle outstanding receipts before reopening', async t => {
  const {files, reopen} = await fixture(t);
  const chats = await createConversations(files);
  const id = chats.selectedId;
  const effects = [{id: 'unknown', kind: 'place', status: 'pending', lessonId: 'lesson:B'}];
  const steering = [{id: randomUUID(), text: 'Hinweis', status: 'pending'}];
  for (const status of ['completed', 'interrupted']) {
    await chats.putTurn(id, turn(status, {status: 'running', effects, steering}));
    assert.equal(chats.get(id).messages.at(-1).effects[0].status, 'pending');
    await chats.putTurn(id, turn(status, {status, effects, steering}));
    const saved = (await reopen()).get(id).messages.at(-1);
    assert.deepEqual(saved.effects, [{...effects[0], status: 'uncertain'}]);
    assert.deepEqual(saved.steering, [{...steering[0], status: 'uncertain'}]);
  }
});

test('first send names the topic locally while preserving questions and manual titles on reload', async t => {
  const {files, reopen} = await fixture(t);
  const chats = await createConversations(files);
  for (const [question, expected, custom] of [
    ['Erstelle für Klasse 6 zum Thema „Tau am Glas“ ein einseitiges Arbeitsblatt mit Skizze.', 'Tau am Glas'],
    ['Erstelle zum Thema Kondensation ein Arbeitsblatt für Klasse 6.', 'Kondensation'],
    ['Übung zur Fotosynthese mit Lösungen', 'Fotosynthese'],
    ['Create a worksheet on lunar phases for year 6.', 'lunar phases'],
    ['Wie entsteht Tau?', 'Wie entsteht Tau?'],
    ['Erstelle ein Quiz zum Wasserkreislauf', 'Eigene Reihe', 'Eigene Reihe'],
    ['Erstelle ein Quiz zum Wasserkreislauf', 'Neues Gespräch', 'Neues Gespräch'],
  ]) {
    const id = await chats.change({op: 'create', title: custom});
    await chats.putTurn(id, turn('first', {question}));
    await chats.putTurn(id, turn('second', {question: 'Ganz anderes Thema'}));
    const saved = (await reopen()).get(id);
    assert.equal(saved.title, expected);
    assert.equal(saved.messages[0].question, question);
  }
  const id = await chats.change({op: 'create'});
  await chats.putTurn(id, turn('long', {question: 'Erstelle eine ausführliche Übersicht der verschiedenen Aggregatzustände des Wassers'}));
  assert.equal(chats.get(id).title, 'ausführliche Übersicht der verschiedenen…');
});

test('turns keep their position and private metadata and recovery cannot interrupt a live owner', async t => {
  const {root, archive, files, reopen} = await fixture(t);
  const chats = await createConversations(files);
  const id = chats.selectedId;
  const effects = [{id: 'stored', kind: 'install', status: 'confirmed', lessonId: 'lesson:B', path: 'file.txt'},
    {id: 'unknown', kind: 'place', status: 'pending', lessonId: 'lesson:B'}];
  const steering = [{id: randomUUID(), text: 'Synthetischer Hinweis', status: 'accepted'},
    {id: randomUUID(), text: 'Möglicherweise übermittelt', status: 'pending'}];
  await chats.putTurn(id, turn('first', {status: 'running', question: '  Wie viele\n Messwerte? ', effects}));
  assert.equal(chats.get(id).title, 'Wie viele Messwerte?');
  const independent = await reopen();
  assert.equal(independent.get(id).messages[0].status, 'running');
  const snapshot = join(root, 'snapshot');
  await cp(archive, snapshot, {recursive: true});
  const restored = await createConversations(await openLessonFiles(snapshot));
  assert.equal(restored.get(id).messages[0].status, 'interrupted');
  assert.equal(chats.get(id).messages[0].status, 'running');
  await assert.rejects(independent.putTurn(id, turn('first')), /inzwischen geändert/);
  await assert.rejects(chats.change({op: 'trash', conversationId: id, revision: 1}), /inzwischen geändert/);
  await chats.putTurn(id, turn('first'));
  await chats.putTurn(id, turn('second'));
  const recipient = 'account-marker';
  const dependencies = {conversations: [id]};
  await chats.putTurn(id, turn('first', {recipient, dependencies}));
  await assert.rejects(chats.putTurn(id, turn('first', {requestHash: 'different'})), /inzwischen geändert/);
  assert.deepEqual(chats.get(id).messages, [turn('first', {recipient, dependencies}), turn('second')]);

  const child = `
import {createConversations} from './lesson-chats.mjs';
import {openLessonFiles} from './lesson-files.mjs';
const chats = await createConversations(await openLessonFiles(process.argv[1]));
await chats.putTurn(chats.selectedId, JSON.parse(process.argv[2]));
process.kill(process.pid, 'SIGKILL');`;
  await assert.rejects(promisify(execFile)(process.execPath, ['--input-type=module', '-e', child, archive,
    JSON.stringify(turn('third', {status: 'running', effects, steering}))], {cwd}), {signal: 'SIGKILL'});
  const recovered = await reopen();
  const last = recovered.get(id).messages.at(-1);
  assert.equal(last.turnId, 'third');
  assert.equal(last.status, 'interrupted');
  assert.equal(last.interrupted, true);
  assert.deepEqual(last.effects, [effects[0], {...effects[1], status: 'uncertain'}]);
  assert.deepEqual(last.steering, [steering[0], {...steering[1], status: 'uncertain'}]);
  await assert.rejects(recovered.putTurn(id, turn('third', {status: 'running', effects})), /inzwischen geändert/);
  assert.deepEqual((await reopen()).get(id), recovered.get(id));
});

test('imported text remains selectable but is excluded from current and archive searches', async t => {
  const {files, seed} = await fixture(t);
  await seed('legacy', {messages: [{question: 'V1 Geheimtext', answer: 'Altbestand'}]});
  const chats = await createConversations(files);
  const id = chats.selectedId;
  assert.equal(chats.get(id).messages[0].answer, 'Altbestand');
  await chats.putTurn(id, turn('new', {question: 'V2 Geheimtext'}));
  for (const scope of [undefined, id]) {
    const result = await chats.searchCollection('Geheimtext', () => true, scope);
    assert.match(JSON.stringify(result.matches), /V2 Geheimtext/);
    assert.doesNotMatch(JSON.stringify(result.matches), /V1 Geheimtext|Altbestand/);
  }
});

test('collection search returns only complete authorized V2 exchanges from active and archived conversations', async t => {
  const {files, seed, reopen} = await fixture(t);
  await seed('legacy', {messages: [{question: 'Spule V1', answer: 'Ungeklärte Herkunft'}]});
  const chats = await createConversations(files);
  const archived = chats.selectedId;
  const active = await chats.change({op: 'create', title: 'Nicht offengelegter Titel'});
  const trash = await chats.change({op: 'create'});
  const purged = await chats.change({op: 'create'});
  const searchWord = 'Spule';
  const complete = turn('complete', {
    question: 'Ergebnis zur ' + searchWord,
    answer: 'Die Messung ist vollständig. '.repeat(60),
    attachments: ['privater-dateiname'],
  });
  await chats.putTurn(archived, complete);
  await chats.putTurn(active, turn('denied', {question: searchWord, answer: 'Kontowechsel'}));
  await chats.putTurn(active, turn('incomplete', {question: searchWord, answer: '  '}));
  await chats.putTurn(active, turn('interrupted', {question: searchWord, status: 'interrupted'}));
  const acceptedId = randomUUID();
  await chats.putTurn(active, turn('oversized', {question: 'Entwurf', answer: 'x'.repeat(18000) + ' Spule mit Lernziel',
    steering: [{id: acceptedId, status: 'accepted', text: 'Erst Hypothesen sammeln'},
      {id: randomUUID(), status: 'uncertain', text: 'Strittige Korrektur'}]}));
  await chats.putTurn(active, turn('active', {answer: searchWord}));
  await chats.putTurn(active, turn('running', {question: searchWord, status: 'running'}));
  for (const id of [trash, purged]) {
    await chats.putTurn(id, complete);
    await chats.change({op: 'trash', conversationId: id, revision: chats.get(id).revision});
  }
  await chats.change({op: 'purge', conversationId: purged, revision: chats.get(purged).revision, confirmed: true});

  const checked = [];
  const result = await chats.searchCollection(' SPULE ', async (record, message, index) => {
    checked.push(message.turnId);
    assert.deepEqual(message, record.messages[index]);
    await Promise.resolve();
    return message.turnId !== 'denied';
  });
  assert.equal(result.scope, 'collection');
  assert.deepEqual(checked.sort(), ['active', 'complete', 'denied', 'oversized']);
  const hits = result.matches.find(item => item.id === active).excerpts;
  assert.equal(hits[0].answer, searchWord);
  assert.match(hits[1].answer, /Spule mit Lernziel/);
  assert.ok(hits[1].coverage.answer.offset > 17_000);
  assert.match(result.matches.find(item => item.id === archived).excerpts[0].question, /Spule/);
  const passage = {id: active, index: hits[1].index, field: 'answer', offset: 18000};
  const reread = await chats.searchCollection('', async () => true, active, {passage});
  assert.equal(reread.matches[0].excerpts[0].passage.text, ' Spule mit Lernziel');
  const hints = await chats.searchCollection('Hypothesen sammeln', async () => true, active);
  assert.equal(hints.matches[0].excerpts[0].steering, 'Erst Hypothesen sammeln');
  assert.deepEqual((await chats.searchCollection('Strittige Korrektur', async () => true, active)).matches, []);
  await chats.putTurn(active, turn('running', {question: searchWord, status: 'interrupted'}));
  for (let index = 0; index < 3; index++) await chats.putTurn(active, turn('page-' + index, {answer: searchWord}));
  const first = await chats.searchCollection(searchWord, async () => true, active);
  assert.equal(first.truncated, true);
  assert.equal(first.matches[0].excerpts.length, 3);
  const second = await chats.searchCollection(searchWord, async () => true, active, {after: first.next});
  assert.equal(second.truncated, false);
  assert.equal(second.matches[0].excerpts.length, 3);
  assert.ok(second.matches[0].excerpts.every(hit => hit.index < first.next.index));
  await assert.rejects(chats.searchCollection(searchWord), /Quellenprüfung/);

  const peer = await reopen();
  await assert.rejects(chats.searchCollection(searchWord, async record => {
    if (record.id !== archived) return false;
    await peer.change({op: 'trash', conversationId: archived, revision: record.revision});
    return true;
  }), /während der Suche geändert/);
  assert.deepEqual((await chats.searchCollection(searchWord, async record => record.id !== active)).matches, []);
});

test('V2 leaf links, selection links and swapped private directory are rejected', async t => {
  const {root, files, folder, reopen} = await fixture(t);
  const chats = await createConversations(files);
  const id = chats.selectedId;
  const record = join(folder, id + '.json');
  const outside = join(root, 'record.json');
  const original = await readFile(record, 'utf8');
  await writeFile(outside, original);
  for (const createLink of [symlink, link]) {
    await rm(record);
    await createLink(outside, record);
    await assert.rejects(chats.putTurn(id, turn('unauthorized')), /ohne Links/);
    await assert.rejects(reopen(), /ohne Links/);
    await rm(record);
    await writeFile(record, original);
  }
  const selection = join(folder, 'selection.json');
  await symlink(outside, selection);
  await assert.rejects(chats.change({op: 'select', conversationId: id}), /ohne Links/);
  assert.equal(await readFile(outside, 'utf8'), original);
  await rename(folder, join(root, 'old-conversations'));
  await mkdir(folder, {mode: 0o700});
  await assert.rejects(chats.change({op: 'select', conversationId: id}), /ausgetauscht/);
  assert.deepEqual(await readdir(folder), []);
});

test('manual overview order survives edits and reopening without changing selection or conversation revisions', async t => {
  const {reopen} = await fixture(t);
  const chats = await reopen();
  const first = chats.selectedId;
  const second = await chats.change({op: 'create'});
  const other = await reopen();
  const previous = chats.list().map(item => item.id);
  const ids = [...previous].reverse();
  const before = chats.get(first);
  await assert.rejects(chats.change({op: 'order', previous, ids: [first, first]}));
  await chats.change({op: 'order', previous, ids});
  await assert.rejects(other.change({op: 'order', previous, ids}));
  assert.deepEqual(chats.get(first), before);
  assert.equal(chats.selectedId, second);
  await chats.change({op: 'rename', conversationId: ids[1], revision: chats.get(ids[1]).revision, title: 'Neuer Titel'});
  const restored = await reopen();
  assert.deepEqual(restored.list().map(item => item.id), ids);
  assert.equal(restored.selectedId, second);
  const added = await restored.change({op: 'create'});
  assert.deepEqual(restored.list().map(item => item.id), [added, ...ids]);
  await assert.rejects(restored.change({op: 'order', previous: ids, ids: previous}));
  await restored.change({op: 'trash', conversationId: first, revision: restored.get(first).revision});
  await assert.rejects(restored.change({op: 'order', previous: [added, second], ids: [first, added]}));
});
