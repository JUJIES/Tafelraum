import './recordings.mjs';
// A loopback-only launcher. Each visit uses a fresh origin, lesson and temporary archive.
import { build } from 'vite';
import { createServer } from 'node:http';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { initializeEmptyArchive } from '../desktop-server.mjs';
import { createArchiveMiddleware, mediaByteResponse } from '../archive-server.mjs';

const root = await mkdtemp(join(tmpdir(), 'tafelraum-guide-'));
const dist = join(root, 'web');
await build({ configFile: 'pilot/build.ts', logLevel: 'error', build: { outDir: dist } });
const files = new Set(await readdir(dist, { recursive: true }));
const host = '127.0.0.1';
const launcher = 'http://' + host + ':51985/';
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
};
const fail = (res, status = 404) => {
  res.writeHead(status);
  res.end();
};
const sessions = new Set();
async function sample(parentOrigin) {
  const folder = await mkdtemp(join(root, 'session-'));
  const archive = join(folder, 'archive');
  await initializeEmptyArchive(archive);
  const catalog = join(archive, 'archive.json');
  const id = 'lesson-' + randomUUID();
  const data = JSON.parse((await readFile(catalog, 'utf8')).replaceAll('lesson-start', id));
  data.classes[0].label = 'Übungsklasse';
  data.catalog.subjects[0].label = 'Kunst';
  data.catalog.series[0].label = 'Licht und Farbe';
  const lesson = data.catalog.lessons[0];
  lesson.title = parentOrigin ? 'Tag und Nacht' : 'Meine Tafel';
  await writeFile(catalog, JSON.stringify(data));
  const materials = join(archive, lesson.materialBasis.archivePath);
  await mkdir(materials, { recursive: true });
  if (parentOrigin)
    for (const name of ['Morgen.png', 'Nacht.png']) await copyFile('pilot/' + name, join(materials, name));
  return {folder, middleware: createArchiveMiddleware(archive)};
}
async function exercise(parentOrigin) {
  let current = await sample(parentOrigin);
  let switching = false;
  const retired = new Set();

  let last = Date.now(),
    opened = false;
  const server = createServer(async (req, res) => {
    try {
      const origin = 'http://' + host + ':' + server.address().port;
      if (req.headers.host !== origin.slice(7) || (req.headers.origin && req.headers.origin !== origin))
        return fail(res, 403);
      last = Date.now();
      const path = new URL(req.url, origin).pathname;
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader(
        'Content-Security-Policy',
        `default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; worker-src 'self' blob:; frame-src ${parentOrigin ? "'none'" : 'http://127.0.0.1:*'}; frame-ancestors ${parentOrigin ?? "'none'"}; script-src 'self' 'unsafe-inline'`,
      );
      if (path === '/new-lesson' && !parentOrigin && req.method === 'POST' && req.headers.origin === origin) {
        if (sessions.size >= 40) return fail(res, 503);
        const child = await exercise(origin);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ url: child + '?host=' + encodeURIComponent(origin) }));
        return;
      }
      // A seek gets a fresh synthetic lesson ID. In-flight requests retain
      // their original middleware until the response is finished.
      if (path === '/seek' && parentOrigin && req.method === 'POST' && req.headers.origin === origin) {
        if (switching) return fail(res, 409);
        switching = true;
        try {
          const next = await sample(parentOrigin);
          const old = current;
          current = next;
          retired.add(old);
          if (!old.pending) await discard(old);
          res.writeHead(204);
          return res.end();
        } finally {
          switching = false;
        }
      }
      if (path.startsWith('/api/archive')) {
        if (req.headers['sec-fetch-site'] !== 'same-origin' && req.headers.origin !== origin)
          return fail(res, 403);
        const owner = current;
        owner.pending = (owner.pending ?? 0) + 1;
        try {
          await owner.middleware(req, res, () => fail(res));
        } finally {
          if (!--owner.pending && retired.has(owner)) await discard(owner);
        }
        return;
      }
      if (path === '/' && opened && !parentOrigin) {
        res.writeHead(303, { location: launcher });
        res.end();
        return;
      }
      if (path === '/') opened = true;
      const file = path === '/' ? 'pilot/index.html' : path.slice(1);
      if (!files.has(file) || !types[extname(file)]) return fail(res);
      const body = await readFile(join(dist, file));
      const media = mediaByteResponse(body, req.headers.range);
      res.writeHead(media.status, {
        ...media.headers,
        'Content-Type': types[extname(file)],
        'Content-Length': media.body.length,
      });
      res.end(media.body);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) fail(res, 500);
    }
  });
  async function discard(owner) {
    retired.delete(owner);
    await rm(owner.folder, { recursive: true, force: true });
  }
  const timer = setInterval(() => {
    if (Date.now() - last < 3600000) return;
    clearInterval(timer);
    server.close(() => {
      sessions.delete(server);
      void discard(current);
    });
  }, 60000);
  sessions.add(server);
  await new Promise((ok, err) => server.once('error', err).listen(0, host, ok));
  return 'http://' + host + ':' + server.address().port + '/';
}
const entry = createServer(async (req, res) => {
  if (req.headers.host !== host + ':51985' || req.url !== '/' || req.method !== 'GET') return fail(res);
  try {
    if (sessions.size >= 40) return fail(res, 503);
    res.writeHead(303, { 'Cache-Control': 'no-store', location: await exercise() });
    res.end();
  } catch (e) {
    console.error(e);
    fail(res, 500);
  }
});
entry.listen(51985, host, () => console.log(launcher));
async function stop() {
  for (const server of [entry, ...sessions]) {
    server.close();
    server.closeAllConnections();
  }
  await rm(root, { recursive: true, force: true });
  process.exit();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
