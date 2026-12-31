import assert from 'node:assert/strict';

const origin = process.argv[2] || 'http://127.0.0.1:5987';
for (const [catalog,id,packages,answers,guide] of [
  ['/api/archive','lesson-water',['glasbogen','wasserwelten-v12'],'loesungen.pdf','/kondensation.html'],
  ['/en/api/archive','lesson-water-en',['cold-glass','water-world'],'answer-key.pdf','/condensation.html'],
]) {
  const lesson = '/api/archive/lessons/'+id;
  const archive = await (await fetch(origin + catalog)).json();
  assert.deepEqual(archive.classes.map(c => c.id), ['class-8b']);
  assert.deepEqual(archive.catalog.lessons.map(l => l.id), [id]);
  const board = await (await fetch(origin + lesson + '/board')).json();
  assert.deepEqual(board.clips.map(c => [c.number, c.elementId]), [[1, 'worksheet']]);
  assert.equal(board.elements.filter(el => el.type === 'image').length, 2);
  for (const name of packages) {
    const page = await fetch(origin + lesson + '/materials/interactive/' + name + '/index.html');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /sandbox allow-scripts;/);
  }
  const pdf = await fetch(origin + lesson + '/materials/file?path='+answers);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal((await fetch(origin + lesson + '/board', {method:'PUT', body:'{}'})).status, 405);
  assert.equal((await fetch(origin + guide)).status,200);
}
const home = await fetch(origin + '/');
assert.match(home.headers.get('content-security-policy'), /frame-src 'self' blob:;/);
assert.equal((await fetch(origin + '/guide.html')).status, 200);
assert.equal((await fetch(origin + '/api/archive', {method:'POST', body:'{}'})).status, 405);
console.log('PASS: one lesson per language, worksheet clip, sandboxed materials, answer key and read-only server');
