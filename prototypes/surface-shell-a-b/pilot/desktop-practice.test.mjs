import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { createDesktopServer } from '../desktop-server.mjs';

async function setup(t, bundled) {
  const root = await mkdtemp(join(tmpdir(), 'desktop-practice-'));
  const webRoot = join(root, 'web');
  await mkdir(join(webRoot, 'assets'), { recursive: true });
  await writeFile(join(webRoot, 'index.html'), '<head></head>teacher');
  await writeFile(join(webRoot, 'assets/shared.js'), 'shared');
  if (bundled) {
    await mkdir(join(webRoot, 'pilot'));
    await writeFile(join(webRoot, 'pilot/index.html'), '<head></head>guide');
  }
  const server = await createDesktopServer({ webRoot, archiveRoot: join(root, 'teacher') });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const close = () => new Promise((resolve) => server.close(resolve));
  t.after(async () => {
    if (server.listening) await close();
    await rm(root, { recursive: true, force: true });
  });
  const post = (path, from = origin) => fetch(origin + path, { method: 'POST', headers: { Origin: from } });
  return { origin, post, close };
}

test('a desktop build without the practice entry does not offer lessons', async (t) => {
  const { origin, post } = await setup(t, false);
  assert.doesNotMatch(await (await fetch(origin)).text(), /tafelraum-practice/);
  assert.equal((await post('/new-lesson')).status, 405);
});

test('desktop starts only isolated practice frames and retires them on exit, reload and shutdown', async (t) => {
  const { origin, post, close } = await setup(t, true);
  assert.match(await (await fetch(origin)).text(), /tafelraum-practice" content="desktop"/);
  assert.equal((await fetch(origin + '/pilot/index.html')).status, 404);
  assert.equal((await post('/new-lesson', 'http://127.0.0.1:1')).status, 403);
  assert.equal((await post('/new-lesson', 'null')).status, 403);
  const id = randomUUID();
  const start = async () => {
    const response = await post('/new-lesson?id=' + id);
    assert.equal(response.status, 200);
    const child = await response.json();
    assert.equal(child.id, id);
    const page = new URL(child.url);
    assert.equal(page.searchParams.get('host'), origin);
    assert.notEqual(page.origin, origin);
    const guide = await fetch(page);
    assert.ok(guide.headers.get('content-security-policy').includes('frame-ancestors ' + origin + ';'));
    assert.equal(await guide.text(), '<head></head>guide');
    return page;
  };
  const page = await start();
  assert.equal((await post('/new-lesson?id=' + id)).status, 409);
  assert.equal((await post('/end-preview', page.origin)).status, 403);
  assert.equal(await (await fetch(new URL('/assets/shared.js', page))).text(), 'shared');
  const headers = { origin: page.origin, referer: page.href };
  for (const path of ['/index.html', '/api/desktop/health', '/api/lesson-chat/status', '/api/mobile-capture/status']) {
    assert.equal((await fetch(new URL(path, page), { headers })).status, 404);
  }
  const board = '/api/archive/lessons/lesson-start/board';
  const teacherBoard = async () => (await fetch(origin + board)).text();
  const before = await teacherBoard();
  const write = await fetch(new URL(board, page), {
    method: 'PUT',
    headers: { ...headers, 'content-type': 'application/json', 'if-none-match': '*' },
    body: JSON.stringify({ schemaVersion: 1, elements: [], files: {}, testValue: 'practice' }),
  });
  assert.equal(write.status, 200);
  assert.equal(await teacherBoard(), before);
  assert.equal((await post('/end-lesson?id=' + id)).status, 204);
  await assert.rejects(fetch(page));
  const other = await start();
  assert.equal((await post('/end-preview')).status, 204);
  await assert.rejects(fetch(other));
  const last = await start();
  await close();
  await assert.rejects(fetch(last));
});

test('desktop validates the tutorial before opening a child and binds it to the returned URL', async (t) => {
  const { post } = await setup(t, true);
  const id = randomUUID();
  const launch = (lesson) => post('/new-lesson?id=' + id + '&lesson=' + lesson);
  assert.equal((await launch('missing-tutorial')).status, 422);
  const response = await launch('materials');
  assert.equal(response.status, 200);
  const page = new URL((await response.json()).url);
  assert.equal(page.searchParams.get('lesson'), 'materials');
  const changed = new URL(page);
  changed.searchParams.set('lesson', 'welcome');
  assert.equal((await fetch(changed)).status, 403);
  page.searchParams.set('chapter', 'pick');
  assert.equal((await fetch(page)).status, 200);
});
