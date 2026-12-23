import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { createPracticeRun } from './practice-archive.mjs';
import { servePractice } from './practice-server.mjs';

async function temp(t) {
  const home = await mkdtemp(join(tmpdir(), 'practice-test-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  return home;
}
function request(page, path, method = 'GET', body, ref = page) {
  return fetch(new URL(path, page), {
    method,
    headers: {
      Origin: new URL(page).origin,
      Referer: ref,
      'Content-Type': 'application/json',
      'If-None-Match': '*',
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(3000),
  });
}
async function json(...params) {
  const response = await request(...params);
  const value = await response.json();
  assert.ok(response.ok, JSON.stringify(value).slice(0, 250));
  return value;
}
async function setup(t, wrap = (run) => run) {
  const home = await temp(t);
  const run = await createPracticeRun(home);
  await mkdir(join(run.web, 'pilot'), { recursive: true });
  await writeFile(join(run.web, 'pilot/index.html'), '<html></html>');
  await writeFile(join(run.web, 'pilot/pdf.worker.min.mjs'), 'export {};');
  const preview = await servePractice(wrap(run), 0);
  t.after(async () => {
    await preview.close();
    await run.dispose();
  });
  const parent = (await fetch(preview.launcher)).url;
  const folders = async () => (await readdir(dirname(run.web))).filter((name) => name.startsWith('session-'));
  return { parent, folders };
}

test('copy isolates catalogue, trash, board and sample files and ends idempotently', async (t) => {
  const { parent, folders } = await setup(t);
  const base = '/api/archive';
  const board = base + '/lessons/lesson-start/board';
  const snapshot = { schemaVersion: 1, elements: [], files: {}, testValue: 'teacher' };
  await json(parent, board, 'PUT', snapshot);
  const original = await json(parent, base);
  const parentBoard = await json(parent, board);
  const { url, id } = await json(parent, '/new-lesson', 'POST');
  const template = await json(url, base);
  assert.equal(template.catalog.lessons.find((l) => l.id === 'lesson-start').title, 'Meine Tafel');
  assert.deepEqual((await json(url, base + '/lessons/lesson-start/materials')).materials, []);
  assert.equal(template.catalog.lessons.find((l) => l.id === 'lesson-day-night').title, 'Tag und Nacht');
  const sampleFile = base + '/lessons/lesson-day-night/materials/file?path=Morgen.png';
  const bytes = await (await request(url, sampleFile)).arrayBuffer();
  assert.ok(bytes.byteLength > 1000);
  await json(url, board, 'PUT', { ...snapshot, testValue: 'practice' });
  await json(url, base + '/classes', 'POST', { id: 'class-test', label: 'Probe' });
  const catalog = structuredClone(template.catalog);
  catalog.subjects.push({ id: 'subject-test', classId: 'class-test', label: 'Test' });
  catalog.series.push({
    id: 'series-test',
    classId: 'class-test',
    subjectId: 'subject-test',
    label: 'Reihe',
    archiveRole: 'navigation',
  });
  await json(url, base, 'PUT', { catalog });
  const result = await json(url, base + '/lessons', 'POST', {
    classSelector: 'class-test',
    subjectSelector: 'subject-test',
    seriesSelector: 'series-test',
    title: 'Test',
  });
  assert.equal(result.created, true);
  const changed = (await json(url, base)).catalog;
  changed.trash.push({
    kind: 'lesson',
    id: 'lesson-day-night',
    classId: 'class-start',
    subjectId: 'subject-start',
    seriesId: 'series-start',
    label: 'Tag und Nacht',
    deletedAt: new Date().toISOString(),
  });
  assert.equal((await json(url, base, 'PUT', { catalog: changed })).catalog.trash.length, 1);
  changed.trash = [];
  assert.equal((await json(url, base, 'PUT', { catalog: changed })).catalog.trash.length, 0);
  await json(url, base + '/lessons/lesson-day-night/materials', 'DELETE', { path: 'Morgen.png' });
  assert.equal((await request(url, sampleFile)).ok, false);
  const fresh = await json(parent, '/new-lesson', 'POST');
  assert.equal((await folders()).length, 3);
  assert.deepEqual(await json(fresh.url, base), template);
  assert.deepEqual(await (await request(fresh.url, sampleFile)).arrayBuffer(), bytes);
  const stale = new URL(fresh.url);
  stale.searchParams.set('session', new URL(url).searchParams.get('session'));
  assert.equal((await request(fresh.url, board, 'PUT', snapshot, stale.href)).status, 403);
  assert.equal((await request(fresh.url, '/new-lesson', 'POST')).status, 404);
  assert.equal((await request(fresh.url, '/seek', 'POST')).status, 404);
  for (const key of [id, id, fresh.id])
    assert.equal((await request(parent, '/end-lesson?id=' + key, 'POST')).status, 204);
  assert.equal((await folders()).length, 1);
  await assert.rejects(request(url, board, 'PUT', snapshot));
  assert.deepEqual(await json(parent, base), original);
  assert.deepEqual(await json(parent, board), parentBoard);
});

test('cancellation while preparing a session retires its copy', async (t) => {
  const gate = Promise.withResolvers(),
    started = Promise.withResolvers();
  const { parent, folders } = await setup(t, (run) => ({
    ...run,
    async open(child) {
      if (child) {
        started.resolve();
        await gate.promise;
      }
      return run.open(child);
    },
  }));
  const id = randomUUID();
  const abort = new AbortController();
  const pending = fetch(new URL('/new-lesson?id=' + id, parent), {
    method: 'POST',
    headers: { Origin: new URL(parent).origin, Referer: parent },
    signal: abort.signal,
  });
  await started.promise;
  abort.abort();
  await assert.rejects(pending);
  const end = request(parent, '/end-lesson?id=' + id, 'POST');
  gate.resolve();
  assert.equal((await end).status, 204);
  assert.equal((await folders()).length, 1);
});

test('startup disposes only abandoned, owned runs', async (t) => {
  const home = await temp(t);
  const active = await createPracticeRun(home);
  const abandoned = await createPracticeRun(home);
  const owner = join(dirname(abandoned.web), 'owner.json');
  const record = JSON.parse(await readFile(owner, 'utf8'));
  await writeFile(owner, JSON.stringify({ ...record, pid: 2147483647 }));
  const other = join(home, 'run-xyz123');
  await mkdir(other);
  await writeFile(join(other, 'owner.json'), JSON.stringify(record));
  const next = await createPracticeRun(home);
  assert.deepEqual(
    (await readdir(home)).sort(),
    [other, dirname(active.web), dirname(next.web)].map((path) => basename(path)).sort(),
  );
  await active.dispose();
  await next.dispose();
});

test('leaving a preview revokes its active children, rejects late requests and keeps reload available', async (t) => {
  const { parent, folders } = await setup(t);
  const { url } = await json(parent, '/new-lesson', 'POST');
  assert.equal((await request(url, '/pilot/index.html')).status, 404);
  assert.equal((await request(parent, '/end-preview', 'POST')).status, 204);
  assert.equal((await folders()).length, 1);
  assert.equal((await request(parent, '/new-lesson', 'POST')).status, 410);
  await assert.rejects(request(url, '/api/archive'));
  const reload = await fetch(parent);
  assert.equal(reload.status, 200);
  assert.notEqual(reload.url, parent);
});

test('retire a generation with a slow archive operation without deleting its active files', async (t) => {
  const started = Promise.withResolvers(),
    release = Promise.withResolvers(),
    ended = Promise.withResolvers();
  const { parent, folders } = await setup(t, (run) => ({
    ...run,
    async open(child) {
      const copy = await run.open(child);
      if (!child) return copy;
      return {
        ...copy,
        async middleware(...args) {
          started.resolve();
          await release.promise;
          try {
            await copy.middleware(...args);
          } finally {
            ended.resolve();
          }
        },
      };
    },
  }));
  const child = await json(parent, '/new-lesson', 'POST');
  const pending = request(child.url, '/api/archive').catch(() => null);
  await started.promise;
  const retiring = request(parent, '/end-lesson?id=' + child.id, 'POST');
  await pending;
  assert.equal((await folders()).length, 2);
  release.resolve();
  await ended.promise;
  assert.equal((await retiring).status, 204);
  assert.equal((await folders()).length, 1);
});

test('welcome uses only bundled teaching materials in the disposable frame', async (t) => {
  const { parent } = await setup(t);
  const { url } = await json(parent, '/new-lesson', 'POST');
  const base = '/api/archive/lessons/lesson-speed/';
  const video = base + 'materials/interactive/laufvergleich/index.html';
  const calculation = base + 'materials/interactive/tempo-rechenweg-v3/index.html';
  const get = (page, path) => fetch(new URL(path, page));
  for (const path of [video, calculation]) {
    assert.equal((await get(parent, path)).status, 403);
    assert.equal((await get(url, path)).status, 403);
  }
  assert.ok((await fetch(url)).ok);
  const worker = await get(url, '/pilot/pdf.worker.min.mjs');
  assert.equal(worker.status, 200);
  assert.match(worker.headers.get('content-type'), /^text\/javascript/);
  const response = await get(url, video);
  assert.equal(response.status, 200);
  const policy = response.headers.get('content-security-policy');
  assert.match(policy, /sandbox allow-scripts/);
  assert.ok(policy.includes(`frame-ancestors 'self' ${new URL(parent).origin};`));
  assert.match(policy, /connect-src 'none'/);
  // Safari needs a concrete directory, even when a test WebKit accepts 'self'.
  const directory = new URL('.', new URL(video, url));
  for (const kind of ['script', 'style']) {
    assert.ok(policy.includes(`${kind}-src ${directory.href} 'unsafe-inline'`));
  }
  const script = await fetch(new URL('app.js', directory), { headers: { 'Sec-Fetch-Site': 'cross-site' } });
  assert.equal(script.status, 200);
  assert.equal(script.headers.get('x-content-type-options'), 'nosniff');
  assert.match(await script.text(), /tafelraumLive/);
  const html = await response.text();
  assert.match(html, /<style>/);
  assert.match(html, /welcomeDemo/);
  const explanation = await get(url, calculation);
  assert.equal(explanation.status, 200);
  assert.match(explanation.headers.get('content-security-policy'), /sandbox allow-scripts/);
  const steps = await explanation.text();
  assert.match(steps, /welcomeDemo/);
  assert.match(steps, /getElementById\('next'\).click\(\)/);
  assert.doesNotMatch(await (await get(url, calculation + '?chat-preview=1')).text(), /welcomeDemo/);
  assert.equal((await get(url, base + 'board')).status, 403);
  assert.equal((await get(url, video.replace('index.html', 'manifest.json'))).status, 403);
  const snapshot = await json(url, base + 'board');
  assert.deepEqual(snapshot.elements.map((e) => e.id), ['intro', 'video', 'calculation']);
  assert.equal(snapshot.elements[0].customData.sourceFileName, 'einstieg.png');
  assert.equal(snapshot.elements[1].customData.interactiveHtmlId, 'laufvergleich');
  assert.equal(snapshot.elements[2].customData.interactiveHtmlId, 'tempo-rechenweg-v3');
  const list = await json(url, base + 'materials');
  assert.deepEqual(list.materials.map((m) => m.path).sort(), ['einstieg.png', 'interaktiv/laufvergleich', 'interaktiv/tempo-rechenweg-v3', 'uebung.pdf']);
  for (const [file, type] of [['einstieg.png', 'image/png'], ['uebung.pdf', 'application/pdf']]) {
    const path = base + 'materials/file?path=' + file;
    assert.equal((await get(url, path)).status, 403);
    const response = await request(url, path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), type);
  }
});
