import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { snapshotPracticeMaterial } from './practice-material.mjs';
import { servePractice } from './practice-server.mjs';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'practice-html-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'lesson-test');
  await mkdir(join(root, 'pages'), { recursive: true });
  await mkdir(join(root, 'media'));
  await writeFile(
    join(root, 'manifest.json'),
    JSON.stringify({
      format: 'tafelraum-interactive-html',
      schemaVersion: 1,
      id: 'lesson-test',
      title: 'Nested material',
      entry: 'pages/intro.html',
    }),
  );
  await writeFile(join(root, 'pages/intro.html'), '<!doctype html><body>Intro</body>');
  await writeFile(join(root, 'pages/next.html'), '<body>Second page</body>');
  return { root, dir };
}

test('sandbox serves only the seeded package, including nested entry, ES modules and binary ranges', async (t) => {
  const { root, dir } = await fixture(t);
  const bytes = Buffer.from([255, 0, 7, 85, 248]);
  const clip = join(root, 'media/Läufe 1.mp4');
  await writeFile(clip, bytes);
  await writeFile(join(root, 'media/sub.mjs'), 'export const n = 1');
  const examples = new Map();
  await snapshotPracticeMaterial(examples, 'lesson-example', root, '<script>/*entry-only*/</script>');
  const writable = join(dir, 'session', 'lesson-test');
  await cp(root, writable, { recursive: true });
  await writeFile(join(writable, 'media/Läufe 1.mp4'), 'later edit');
  await writeFile(join(writable, 'added.txt'), 'not part of the template');

  const web = join(dir, 'web');
  await mkdir(join(web, 'pilot'), { recursive: true });
  await writeFile(join(web, 'pilot/index.html'), '<html></html>');
  const preview = await servePractice(
    {
      web,
      examples,
      open: async () => ({
        dispose: async () => {},
        middleware: () => assert.fail('Unexpected archive access'),
      }),
    },
    0,
  );
  t.after(() => preview.close());
  const parent = (await fetch(preview.launcher)).url;
  const launch = await fetch(new URL('/new-lesson', parent), {
    method: 'POST',
    headers: { Origin: new URL(parent).origin, Referer: parent },
  });
  const { url } = await launch.json();
  await fetch(url);
  const base = new URL('/api/archive/lessons/lesson-example/materials/interactive/lesson-test/', url);
  const get = (path, headers) => fetch(new URL(path, base), { headers });
  const entry = await get('pages/intro.html');
  assert.ok(entry.headers.get('content-security-policy').includes('script-src ' + base.href + ' '));
  const html = await entry.text();
  assert.match(html, /data-tafelraum-bridge/);
  assert.match(html, /entry-only/);
  assert.doesNotMatch(await (await get('pages/next.html')).text(), /entry-only/);
  assert.doesNotMatch(
    await (await get('pages/intro.html?chat-preview=workspace')).text(),
    /entry-only|data-tafelraum-bridge/,
  );
  const script = await get('media/sub.mjs', { Origin: 'null' });
  assert.match(script.headers.get('content-type'), /^text\/javascript/);
  assert.equal(script.headers.get('access-control-allow-origin'), 'null');
  assert.equal((await get('media/sub.mjs', { Origin: 'https://example.invalid' })).status, 403);
  const video = 'media/Läufe 1.mp4';
  const full = await get(video);
  assert.equal(full.headers.get('content-type'), 'video/mp4');
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), bytes);
  const part = await get(video, { Range: 'bytes=1-3' });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 1-3/5');
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(1, 4));
  const invalid = await get(video, { Range: 'bytes=10-' });
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('content-range'), 'bytes */5');
  for (const resource of ['manifest.json', 'added.txt']) {
    assert.equal((await get(resource)).status, 403);
    assert.equal((await get(resource, { Origin: 'null' })).status, 403);
  }
});

test('practice uses the archive package validator before snapshotting any files', async (t) => {
  const { root } = await fixture(t);
  await symlink('../manifest.json', join(root, 'media/linked.json'));
  const examples = new Map();
  await assert.rejects(snapshotPracticeMaterial(examples, 'lesson-example', root), /Symbolische Links/);
  assert.equal(examples.size, 0);
});
