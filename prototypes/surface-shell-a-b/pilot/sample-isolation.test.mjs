import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createPracticeRun } from './practice-archive.mjs';
import { stagePractice } from './samples.mjs';
import { servePractice } from './practice-server.mjs';

// Stage the real seeds in a disposable tree. Forward their imports to the
// normal runtime modules while keeping import.meta.url relative to the copy.
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'practice-samples-'));
  const tutorials = join(root, 'pilot', 'tutorials');
  let run, preview;
  t.after(async () => {
    await preview?.close();
    await run?.dispose();
    await rm(root, { recursive: true, force: true });
  });
  await stagePractice(join(root, 'pilot'));
  for (const path of ['../archive-server.mjs', '../interactive-material.mjs', '../material-removal.mjs']) {
    const source = new URL(path, import.meta.url);
    await writeFile(join(root, 'pilot', path), `export * from ${JSON.stringify(source.href)};`);
  }
  await mkdir(join(tutorials, 'review'));
  await writeFile(join(tutorials, 'review/sample.json'), JSON.stringify({ requires: ['welcome'] }));
  async function start() {
    run = await createPracticeRun(join(root, 'runs'), tutorials);
    await mkdir(join(run.web, 'pilot'), { recursive: true });
    await writeFile(join(run.web, 'pilot/index.html'), '<html></html>');
    preview = await servePractice(run, 0);
    const parent = new URL((await fetch(preview.launcher)).url);
    const open = (lesson) => fetch(new URL('/new-lesson?lesson=' + lesson, parent), {
      method: 'POST',
      headers: { Origin: parent.origin, Referer: parent.href },
    });
    const children = async () => (await readdir(dirname(run.web))).filter((name) => name.startsWith('session-'));
    return { run, open, children };
  }
  return { tutorials, start };
}

async function archive(page, path = '', method = 'GET', body) {
  const response = await fetch(new URL('/api/archive' + path, page), {
    method,
    headers: { Origin: new URL(page).origin, Referer: page, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  assert.equal(response.status, 200, path);
  return response.json();
}

test('a missing welcome PDF leaves an intact, restartable materials lesson', async (t) => {
  const { tutorials, start } = await fixture(t);
  await rm(join(tutorials, 'welcome/assets/loesungen.pdf'));
  const { run, open, children } = await start();
  assert.equal(run.available('welcome'), false);
  assert.equal(run.available('materials'), true);
  assert.equal(run.available('review'), false);
  assert.deepEqual(run.problems.map((issue) => issue.id).sort(), ['review', 'welcome']);
  assert.ok(!JSON.stringify(run.problems).includes(tutorials));
  const before = await children();
  const blocked = await open('welcome');
  assert.equal(blocked.status, 422);
  assert.ok(!(await blocked.text()).includes(tutorials));
  assert.deepEqual(await children(), before);
  const response = await open('materials');
  assert.equal(response.status, 200);
  const { url } = await response.json();
  const initial = await archive(url);
  assert.ok(!JSON.stringify(initial).includes('lesson-water'));
  assert.ok(!JSON.stringify(initial).includes('class-8b'));
  assert.ok(![...run.examples.keys()].some((path) => path.includes('lesson-water')));
  const path = '/lessons/lesson-day-night/materials';
  const original = await archive(url, path);
  assert.ok(original.materials.some((item) => item.path === 'Morgen.png'));
  await archive(url, path, 'DELETE', { path: 'Morgen.png' });
  assert.ok(!(await archive(url, path)).materials.some((item) => item.path === 'Morgen.png'));
  const fresh = await (await open('materials')).json();
  const restored = await archive(fresh.url, path);
  assert.deepEqual(restored.materials.map((item) => item.path), original.materials.map((item) => item.path));
  const image = await fetch(new URL('/api/archive' + path + '/file?path=Morgen.png', fresh.url), {
    headers: { Origin: new URL(fresh.url).origin, Referer: fresh.url },
  });
  const expected = await readFile(join(tutorials, 'materials/assets/Morgen.png'));
  assert.ok(expected.equals(Buffer.from(await image.arrayBuffer())));
  const files = await readdir(dirname(run.web), { recursive: true });
  assert.ok(!files.some((file) => file.endsWith('einstieg.png')));
});

test('a failed seed rolls back its changes and a second tutorial can reuse the welcome sample', async (t) => {
  const { tutorials, start } = await fixture(t);
  await mkdir(join(tutorials, 'broken'));
  await writeFile(join(tutorials, 'broken/seed.mjs'), `
    import { writeFile } from 'node:fs/promises';
    import { join } from 'node:path';
    export async function seed(archive, data, examples) {
      data.classes.push({ id: 'class-incomplete', label: 'Incomplete' });
      await writeFile(join(archive, 'partial.txt'), 'partial');
      examples.set('/partial.js', {});
      throw new Error('incomplete sample at ' + archive);
    }
  `);
  const { run, open } = await start();
  assert.deepEqual(run.problems.map((issue) => issue.id), ['broken']);
  assert.equal(run.available('broken'), false);
  assert.equal(run.available('welcome'), true);
  assert.equal(run.available('review'), true);
  assert.equal(run.examples.has('/partial.js'), false);
  assert.ok([...run.examples.keys()].some((path) => path.includes('/interactive/wasserwelten-v12/')));
  const review = await open('review');
  assert.equal(review.status, 200);
  const data = await archive((await review.json()).url);
  assert.equal(data.catalog.lessons.filter((lesson) => lesson.id === 'lesson-water').length, 1);
  assert.ok(!data.classes.some((group) => group.id === 'class-incomplete'));
  const files = await readdir(dirname(run.web), { recursive: true });
  assert.ok(!files.some((file) => file.endsWith('partial.txt')));
});

test('language selects matching archive and interactive assets without sharing lesson edits', async t => {
  const { start } = await fixture(t);
  const { open } = await start();
  const path = '/lessons/lesson-water/materials';
  const launch = async locale => {
    const response = await open('welcome&locale=' + locale);
    assert.equal(response.status, 200);
    const { url } = await response.json();
    assert.equal((await fetch(url)).status, 200);
    const files = (await archive(url, path)).materials.map(item => item.path);
    return { url, files };
  };
  const [en, de] = await Promise.all([launch('en'), launch('de')]);
  assert.ok(en.files.includes('answer-key.pdf') && !en.files.includes('loesungen.pdf'));
  assert.ok(de.files.includes('loesungen.pdf') && !de.files.includes('answer-key.pdf'));
  for (const [frame, id] of [[en, 'cold-glass'], [de, 'glasbogen']]) {
    const sheet = new URL('/api/archive' + path + '/interactive/' + id + '/index.html', frame.url);
    assert.equal((await fetch(sheet)).status, 200);
    const swapped = new URL(frame.url);
    swapped.searchParams.set('locale', frame === en ? 'de' : 'en');
    assert.equal((await fetch(swapped)).status, 403);
  }
  await archive(en.url, path, 'DELETE', { path: 'answer-key.pdf' });
  assert.ok(!(await archive(en.url, path)).materials.some(m => m.path === 'answer-key.pdf'));
  assert.deepEqual((await launch('en')).files, en.files);
  assert.deepEqual((await launch('unknown')).files, de.files);
});
