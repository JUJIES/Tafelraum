import test from 'node:test';
import assert from 'node:assert/strict';
import {withStudioTools, bindLesson} from './studio.mjs';
import {htmlSearchText} from './document-read.mjs';

const origin = {id: 'current', title: 'Heute'};
const previous = {id: 'previous', title: 'Station 4', scheduledFor: '2026-03-16', breadcrumb: 'A → Physik → Station 4'};
const page = (path, text) => ({path, title: 'Bogen', kind: 'interactive', read: async () => htmlSearchText(text)});

function searchFixture({collection = true, entries = [], files, checkAccess, catalog = [origin, previous]} = {}) {
  const reads = [], tracked = [];
  const lessons = bindLesson({
    async archiveCommand(action, options) {
      if (action === 'find') return {lessons: catalog};
      assert.equal(action, 'resolve');
      return {lesson: catalog.find(item => item.id === options.lesson)};
    },
    async searchInventory(lesson) {
      reads.push(lesson.id);
      return lesson.id === previous.id ? [...entries] : [page('new', 'Heutiges Thema')];
    },
  }, origin.id);
  const studio = withStudioTools({}, lessons, undefined, undefined, undefined, {
    personal: true, accountSession: true, collection, workMode: 'draft', files, checkAccess,
    trackMaterial(id, path) { tracked.push([id, path]); },
  });
  async function search(query, options = {}, signal = AbortSignal.timeout(3000), reviewer = false) {
    const [item] = await studio.call('search_materials', {query, ...options}, signal, undefined, {reviewer});
    return JSON.parse(item.text);
  }
  return {search, reads, tracked};
}

test('worksheet search preserves German entities, comparisons and inline formulas', async () => {
  const {search} = searchFixture({entries: [
    page('entities', '<p>Gr&ouml;&szlig;e der Fl&auml;che</p>'),
    page('math', '<p>Wenn x < 5 und gleichzeitig y > 3 ist</p>'),
    page('chemistry', '<p>H<sub>2</sub>O</p><p>Wasser</p>'),
  ]});
  for (const [query, path] of [['Größe der Fläche', 'entities'], ['gleichzeitig', 'math'], ['H2O', 'chemistry']]) {
    const {matches} = await search(query);
    assert.deepEqual(matches.map(item => item.path), [path], query);
    assert.ok(matches[0].excerpt.includes(query));
  }
  assert.deepEqual((await search('H2OWasser')).matches, []);
});

test('photo clues find text beyond previews, exact phrase first, no markup or full source', async () => {
  const {search, tracked} = searchFixture({entries: [
    page('another', '<p>Leni fährt mit der Feldbahn</p>'),
    page('original', 'x'.repeat(32000) + '<p>Feldbahn&nbsp;<strong>Leni</strong> &#x31;2 km/h</p>'),
    page('noise', '<style>feldbahn leni</style><script>Feldbahn Leni</script><!-- Leni --><p id="Feldbahn">Bus</p>'),
  ]});
  const result = await search('feldbahn LENI', {from: '2026-03-16', to: '2026-03-16'});
  assert.deepEqual(result.matches.map(item => item.path), ['original', 'another']);
  assert.match(result.matches[0].excerpt, /Feldbahn Leni 12 km/);
  assert.ok(result.matches[0].excerpt.length <= 300);
  assert.equal(result.matches[0].source, previous.breadcrumb);
  assert.ok(tracked.some(([id, path]) => id === previous.id && path === 'original'));
  assert.deepEqual((await search('Leni unknown')).matches, []);
  await assert.rejects(search('  '), /Suchwörter/);
  await assert.rejects(search('abc', {from: '2026-02-31'}), /Datum|datum/);
});

test('a disabled collection excludes other lessons and saved context even with explicit ids or cursors', async () => {
  const {search, reads} = searchFixture({collection: false, files: {listContext() { assert.fail(); }}});
  assert.equal((await search('heutiges')).matches[0].lesson, origin.id);
  assert.deepEqual((await search('Leni', {lesson: previous.id})).matches, []);
  await assert.rejects(search('Leni', {after: {id: previous.id, index: 0}}), /erneut/);
  assert.deepEqual(reads, [origin.id]);
});

test('authorized text context is addressable, failed extraction is visible and revocation suppresses results', async () => {
  const files = {
    async listContext(id) { return id === previous.id ? [{type: 'text/plain', name: 'Notes.md', id: 'notes'}] : []; },
    async readContext(id, key) {
      assert.equal(id, previous.id);
      assert.equal(key, 'notes');
      return {data: Buffer.from('Vorlage zur Feldbahn').toString('base64')};
    },
  };
  const broken = {path: 'bad.pdf', read: async () => { throw Error('internal path'); }};
  const {search} = searchFixture({files, entries: [broken]});
  const result = await search('Feldbahn');
  assert.equal(result.unavailable, 1);
  assert.equal(result.matches[0].id, 'notes');
  assert.equal(result.matches[0].lesson, previous.id);
  assert.doesNotMatch(JSON.stringify(result), /internal path/);
  let granted = true;
  const revoked = searchFixture({checkAccess: () => granted, entries: [
    {path: 'file', read: async () => { granted = false; return 'private'; }},
  ]});
  await assert.rejects(revoked.search('private'), /widerrufen/);
});

test('search continues within a lesson and after a page without matches', async () => {
  const {search} = searchFixture({entries: Array.from({length: 52}, (_, i) => page('p' + i, i >= 40 ? 'Leni' : 'Tom'))});
  const first = await search('Leni');
  assert.equal(first.scanned, 40);
  assert.equal(first.hasMore, true);
  assert.deepEqual(first.matches, []);
  const second = await search('Leni', {after: first.next});
  assert.equal(second.matches.length, 10);
  const last = await search('Leni', {after: second.next});
  assert.deepEqual(last.matches.map(hit => hit.path), ['p50', 'p51']);
  assert.equal(last.next, undefined);
});

test('lesson titles find materials without extraction and combine with document terms', async () => {
  let opened = 0;
  const entry = {path: 'one', title: 'Bogen', async read() { opened++; return 'Fahrzeit'; }};
  const {search, tracked} = searchFixture({entries: [entry]});
  const result = await search('station 4');
  assert.deepEqual(result.matches.map(hit => [hit.path, hit.match]), [['one', 'lesson']]);
  assert.equal(opened, 0);
  assert.deepEqual(tracked.at(-1), [previous.id, 'one']);
  assert.equal((await search('Station Fahrzeit')).matches[0].match, 'lesson+text');
  assert.equal((await search('Station Bogen')).matches[0].match, 'lesson+name');
  assert.deepEqual((await search('Physik')).matches, []);
  assert.deepEqual((await searchFixture({collection: false, entries: [entry]}).search('Station 4')).matches, []);
});

test('short excerpts keep headings and a repeated query still observes changed content', async () => {
  let body = 'Seilbahn ' + 'Weg '.repeat(50) + 'Fahrzeit';
  const {search} = searchFixture({entries: [{path: 'one', read: async () => body + ' Ende'.repeat(60)}]});
  const first = await search('Fahrzeit');
  assert.equal(first.hasMore, false);
  assert.equal(first.unchanged, undefined);
  assert.ok(first.matches[0].excerpt.startsWith(body));
  await search('Seilbahn');
  const repeated = await search('Fahrzeit');
  assert.equal(repeated.unchanged, true);
  assert.equal(repeated.matches[0].excerpt, undefined);
  assert.equal(repeated.matches[0].path, 'one');
  const review = await search('Fahrzeit', {}, undefined, true);
  assert.equal(review.matches[0].excerpt, first.matches[0].excerpt);
  body = 'Fähre Fahrzeit';
  const second = await search('Fahrzeit');
  assert.equal(second.unchanged, undefined);
  assert.ok(second.matches[0].excerpt.startsWith(body));
});
