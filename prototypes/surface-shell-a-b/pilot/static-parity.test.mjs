// Run separately after npm run build. Exercise the shipped files, including
// the PDF worker and its versioned codecs, without rebuilding or mutating dist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDesktopServer } from '../desktop-server.mjs';

const webRoot = fileURLToPath(new URL('../dist/', import.meta.url));

async function checkAsset(origin, path, type, bytes, practice) {
  const url = new URL(path, origin);
  const response = await fetch(url);
  assert.equal(response.status, 200, url.href);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  if (practice) assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('content-type').split(';')[0], type, path);
  assert.equal(response.headers.get('content-length'), String(bytes.length), path);
  assert.ok(bytes.equals(Buffer.from(await response.arrayBuffer())), path);

  const headers = { Range: 'bytes=8-23' };
  const head = await fetch(url, { method: 'HEAD', headers });
  assert.equal(head.status, 200, url.href);
  assert.equal(head.headers.get('content-type'), response.headers.get('content-type'), path);
  assert.equal(head.headers.get('content-length'), String(bytes.length), path);
  assert.equal(head.headers.get('content-range'), null, path);
  assert.equal(head.body, null, path);

  if (type !== 'audio/mpeg') return;
  const part = await fetch(url, { headers });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 8-23/' + bytes.length);
  assert.equal(part.headers.get('content-length'), '16');
  assert.ok(bytes.subarray(8, 24).equals(Buffer.from(await part.arrayBuffer())));
  const pastEnd = await fetch(url, { headers: { Range: 'bytes=' + bytes.length + '-' } });
  assert.equal(pastEnd.status, 416);
  assert.equal(pastEnd.headers.get('content-range'), 'bytes */' + bytes.length);
}

test('built desktop and isolated lesson serve the same learning resources', async (t) => {
  const files = (await readdir(webRoot, { recursive: true })).map((file) => file.split(sep).join('/'));
  const root = await mkdtemp(join(tmpdir(), 'static-parity-'));
  let server;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  server = await createDesktopServer({ webRoot, archiveRoot: join(root, 'teacher') });
  const teacher = 'http://127.0.0.1:' + server.address().port;
  const html = await (await fetch(teacher)).text();
  assert.match(html, /tafelraum-practice" content="desktop"/);
  const start = await fetch(teacher + '/new-lesson', { method: 'POST', headers: { Origin: teacher } });
  assert.equal(start.status, 200);
  const page = new URL((await start.json()).url);
  assert.notEqual(page.origin, teacher);
  const guide = await fetch(page);
  assert.equal(guide.status, 200);
  assert.equal(await guide.text(), await readFile(join(webRoot, 'pilot/index.html'), 'utf8'));

  for (const [pattern, type] of [
    [/^assets\/pdf\.worker\.min-.*\.mjs$/, 'text/javascript'],
    [/^pdfjs-wasm\/[^/]+\/[^/]+\.wasm$/, 'application/wasm'],
    [/^assets\/goal-.*\.mp3$/, 'audio/mpeg'],
    [/^assets\/practice-.*\.js$/, 'text/javascript'],
    [/^assets\/guide-.*\.css$/, 'text/css'],
  ]) {
    const matches = files.filter((file) => pattern.test(file));
    assert.ok(matches.length, 'Missing build output for ' + pattern);
    for (const path of matches) {
      const bytes = await readFile(join(webRoot, path));
      await checkAsset(teacher, path, type, bytes, false);
      await checkAsset(page.origin, path, type, bytes, true);
    }
  }

  // Shared resources must not make the other entry points available.
  for (const method of ['GET', 'HEAD']) {
    assert.equal((await fetch(teacher + '/pilot/index.html', { method })).status, 404);
    for (const path of ['/index.html', '/room.html', '/pilot/index.html', '/licenses/web-provenance.json']) {
      assert.ok(files.includes(path.slice(1)), path);
      assert.equal((await fetch(page.origin + path, { method })).status, 404, path);
    }
  }
});
