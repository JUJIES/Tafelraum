import assert from 'node:assert/strict';
import {test} from 'node:test';
import {rename, readFile, writeFile, mkdir, mkdtemp, rm} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {tmpdir} from 'node:os';
import {chromium} from '../../prototypes/surface-shell-a-b/node_modules/playwright/index.mjs';
import {createDesktopServer} from '../../prototypes/surface-shell-a-b/desktop-server.mjs';
import {connectLessons} from './lesson.mjs';
import {bindLesson, withStudioTools} from './studio.mjs';

test('studio finds material, opens another lesson, saves a canvas and rejects stale writes', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'tafelraum-studio-'));
  t.after(() => rm(folder, {recursive: true, force: true}));
  const archive = join(folder, 'synthetic-archive');
  const workspace = join(folder, 'workspace');
  await mkdir(workspace);
  const server = await createDesktopServer({archiveRoot: archive, webRoot: resolve('prototypes/surface-shell-a-b/dist')});
  t.after(() => { server.close(); server.closeAllConnections(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const lessons = await connectLessons({origin, archive, workspace, navigation: true});
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(origin);
  await page.waitForFunction(async () => {
    const response = await fetch('/api/canvas-agent/sessions', {headers: {'X-Tafelraum-Agent': '1'}});
    return (await response.json()).sessions.length === 1;
  });
  const bound = bindLesson(lessons, 'lesson-start');
  const scratch = join(folder, 'scratch');
  await mkdir(scratch);
  const adapter = withStudioTools({}, bound, undefined, scratch, page);
  const call = async (name, args) => {
    const [item] = await adapter.call(name, args, AbortSignal.timeout(30000), () => {});
    return JSON.parse(item.text);
  };
  const archiveCall = (action, options) => call('archive_request', {action, optionsJson: JSON.stringify(options)});
  assert.equal((await lessons.context({open: true})).id, 'lesson-start');
  const {lessons: matches} = await archiveCall('find', {query: 'Datenwerkstatt'});
  assert.equal(matches.length, 2);
  const source = matches.find(item => item.title.includes('Messnotizen')).id;
  const lesson = matches.find(item => item.id !== source).id;
  const [first] = (await archiveCall('materials', {lesson: source})).materials;
  const reading = await call('read_material', {lesson: source, path: first.path});
  assert.match(reading.text, /29 °C/);
  await assert.rejects(call('read_material', {lesson, path: '../archive.json'}));
  await assert.rejects(archiveCall('find', {url: 'http://127.0.0.1:1'}));
  await assert.rejects(call('inspect_canvas', {lesson}));
  await archiveCall('open', {lesson});
  await assert.rejects(lessons.beginWork(undefined, 'canvas', 'lesson-start'), /Zielstunde/);
  const work = await bound.beginWork();
  assert.equal(work.lesson, lesson);
  await work.close(true);
  const [card] = (await archiveCall('materials', {lesson})).materials;
  const copy = await call('copy_material', {from: source, path: first.path, target: lesson});
  assert.equal(copy.persisted, true);
  assert.equal((await archiveCall('materials', {lesson})).materials.length, 2);
  const inspect = async () => (await call('inspect_canvas', {lesson})).state;
  const edit = command => call('edit_canvas', {lesson, commandJson: JSON.stringify(command)});
  const command = {type: 'apply', expectedRevision: (await inspect()).revision, operations: [
    {type: 'material', key: 'card', path: card.path, x: 50, y: 120},
    {type: 'text', key: 'title', text: 'Messwert 29 °C', x: 50, y: 40},
  ]};
  const saved = await edit(command);
  assert.equal(saved.persisted, true);
  await assert.rejects(edit(command));
  const state = await inspect();
  assert.equal(state.objects.length, 2);
  await edit({type: 'clip', number: 1, elementId: saved.created.card[0], expectedRevision: state.revision});
  const board = await (await fetch(origin + '/api/archive/lessons/' + lesson + '/board')).json();
  assert.equal(board.clips.length, 1);
  assert.equal(board.elements.filter(item => !item.isDeleted).length, 2);

  const exported = await call('export_material', {lesson, path: card.path});
  const digital = join(scratch, 'testkarte');
  await rename(join(scratch, exported.directory), digital);
  const manifest = JSON.parse(await readFile(join(digital, 'manifest.json')));
  await writeFile(join(digital, 'manifest.json'), JSON.stringify({...manifest, id: 'testkarte', title: 'Zweite Karte'}));
  await assert.rejects(call('import_package', {lesson: source, directory: 'testkarte'}));
  const installed = await call('import_package', {lesson, directory: 'testkarte'});
  assert.ok(installed.persisted && installed.verified);
  assert.ok(installed.materials.some(m => m.id === 'testkarte'));
  assert.ok(installed.materials.some(m => m.id === card.id));
  // A fresh chat can discover the series without a preselected destination.
  const fresh = withStudioTools({}, bindLesson(lessons, (await lessons.context()).id));
  async function request(action, options) {
    const [response] = await fresh.call('archive_request', {action, optionsJson: JSON.stringify(options)},
      AbortSignal.timeout(30000), () => {});
    return JSON.parse(response.text);
  }
  const {lessons: related} = await request('find', {query: 'Datenwerkstatt'});
  const series = related[0].seriesId;
  assert.ok(series && related.every(item => item.seriesId === series));
  const title = 'Datenwerkstatt · Diagramme lesen';
  const created = await request('create', {series, title});
  const resolved = await request('resolve', {lesson: title, series});
  assert.equal(resolved.lesson.id, created.lesson.id);
  await request('open', {lesson: resolved.lesson.id});
  assert.equal((await lessons.context()).id, created.lesson.id);
  assert.equal(fresh.destination, created.lesson.id);
});

test('lesson chat lookup scopes exchanges to visible lessons in the same series or subject', async () => {
  const {createLessonChats} = await import('./lesson-chats.mjs');
  const chats = createLessonChats();
  const lessons = {
    async archiveCommand(action, options) {
      if (action === 'resolve') return {lesson: {classId: 'class', subjectId: 'subject', seriesId: 'series'}};
      assert.equal(options.class, 'class');
      assert.equal(options.subject, 'subject');
      const ids = options.series === 'series' ? ['prior', 'current'] : ['prior', 'current', 'other'];
      return {lessons: ids.map(id => ({id, title: id, seriesName: 'Reihe'}))};
    },
  };
  for (const id of ['prior', 'other', 'hidden']) chats.append(id, 'Beobachtung', 'Messwert', []);
  assert.deepEqual(chats.messages('current'), []);
  assert.deepEqual((await chats.search(lessons, 'current', 'series', 'messwert')).map(hit => hit.id), ['prior']);
  assert.deepEqual((await chats.search(lessons, 'current', 'subject', '')).map(hit => hit.id), ['other', 'prior']);
  chats.append('prior', 'Noch eine Frage', 'a'.repeat(1200) + ' Blauer Kompass', []);
  const hits = await chats.search(lessons, 'current', 'subject', 'Kompass');
  assert.match(hits[0].excerpts[0].answer, /Blauer Kompass/);
  assert.equal((await chats.search(lessons, 'current', 'subject', ''))[0].id, 'prior');
  chats.clear();
  assert.deepEqual(await chats.search(lessons, 'current', 'subject', ''), []);
});

test('archive mutations require the bound lesson and cannot be redirected by title', async () => {
  const calls = [];
  const bound = bindLesson({
    context: async () => ({id: 'here'}),
    archiveCommand: async (action, options) => {
      if (action === 'resolve') return {lesson: {id: options.lesson === 'Diese' ? 'here' : 'other'}};
      calls.push([action, options.lesson]);
    },
  }, 'here');
  for (const action of ['order', 'rename', 'link']) {
    await assert.rejects(bound.archiveCommand(action, {lesson: 'Andere'}), /Zielstunde/);
  }
  await bound.archiveCommand('order', {lesson: 'Diese'});
  assert.deepEqual(calls, [['order', 'here']]);
});
