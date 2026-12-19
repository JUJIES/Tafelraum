import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { mediaByteResponse } from '../archive-server.mjs';

const host = '127.0.0.1';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
};
function send(res, status, headers = {}, body) {
  res.writeHead(status, headers);
  res.end(body);
}
function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve(server.address().port);
    });
  });
}

// A disconnected HTTP client may leave an archive write running. Drain handlers
// as well as sockets before deleting their private copy.
function endpoint(handler) {
  const pending = new Set();
  const server = createServer((req, res) => {
    const task = handler(req, res).catch((error) => {
      if (!res.destroyed) {
        console.error(error);
        if (!res.headersSent) send(res, 500);
        else res.destroy();
      }
    });
    pending.add(task);
    task.finally(() => pending.delete(task));
  });
  return {
    server,
    async close() {
      const stopped = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      await stopped;
      await Promise.all(pending);
    },
  };
}

export async function servePractice(run, port) {
  const files = new Set(await readdir(run.web, { recursive: true }));
  const active = new Set();
  const ports = new Set();
  let launcher;

  async function createSession(parent) {
    if (active.size >= 40) throw Error('Too many practice sessions');
    const session = { parent };
    active.add(session);
    const generation = randomUUID();
    let archive,
      timer,
      closing,
      origin,
      opened = false,
      leaving = false;
    const children = new Map();
    const expire = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(() => session.close().catch(console.error), ms);
      timer.unref();
    };
    const service = endpoint(async (req, res) => {
      if (
        closing ||
        req.headers.host !== origin.slice(7) ||
        (req.headers.origin && req.headers.origin !== origin)
      )
        return send(res, 403);
      const url = new URL(req.url, origin);
      const path = url.pathname;
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'same-origin');
      res.setHeader(
        'Content-Security-Policy',
        `default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; worker-src 'self' blob:; frame-src ${parent ? "'self'" : 'http://127.0.0.1:*'}; frame-ancestors ${parent ?? "'none'"}; script-src 'self' 'unsafe-inline'`,
      );
      if (path === '/') {
        if (
          url.searchParams.get('session') !== generation ||
          (parent && url.searchParams.get('host') !== parent)
        )
          return send(res, 403);
        if (opened && !parent) return send(res, 303, { location: launcher });
        opened = true;
      }
      if (leaving) return send(res, 410);
      if (opened) expire(3600000);
      // Sandboxed HTML frames send no referrer. Only serve bundled, immutable
      // examples here, never a path from the writable lesson or parent archive.
      if (parent && opened && req.method === 'GET' && run.examples?.has(path)) {
        res.setHeader(
          'Content-Security-Policy',
          `default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'self' ${parent}; sandbox allow-scripts`,
        );
        return send(res, 200, { 'Content-Type': types[extname(path)] }, run.examples.get(path));
      }
      if (path.startsWith('/api/') || req.method === 'POST') {
        // A previous launch may have owned this port. Only the current
        // document may operate its archive. Never route a write by lesson ID.
        const ref = new URL(req.headers.referer || 'about:blank');
        if (
          ref.origin !== origin ||
          ref.searchParams.get('session') !== generation ||
          (req.headers['sec-fetch-site'] !== 'same-origin' && req.headers.origin !== origin)
        )
          return send(res, 403);
      }
      if (!parent && req.method === 'POST' && req.headers.origin === origin) {
        const id = url.searchParams.get('id') ?? randomUUID();
        if (!uuid.test(id)) return send(res, 400);
        if (path === '/new-lesson') {
          if (children.has(id)) return send(res, 409);
          if (active.size >= 40) return send(res, 503);
          const created = createSession(origin);
          children.set(id, created);
          try {
            const child = await created;
            if (leaving || closing || res.destroyed || children.get(id) !== created) {
              children.delete(id);
              await child.close();
              if (!res.destroyed) send(res, 410);
              return;
            }
            child.retired = () => children.delete(id);
            return send(
              res,
              200,
              { 'Content-Type': 'application/json' },
              JSON.stringify({ id, url: child.url }),
            );
          } catch (error) {
            children.delete(id);
            throw error;
          }
        }
        if (path === '/end-lesson') {
          const created = children.get(id);
          if (created) {
            const child = await created;
            await child.close();
            children.delete(id);
          }
          return send(res, 204);
        }
        if (path === '/end-preview') {
          // Keep the redirect alive long enough for a normal reload.
          leaving = true;
          expire(5000);
          await Promise.all([...children.values()].map(async (pending) => (await pending).close()));
          return send(res, 204);
        }
      }
      if (path.startsWith('/api/archive')) {
        if (path.endsWith('/sentence-check')) return send(res, 403);
        return archive.middleware(req, res, () => send(res, 404));
      }
      if (path === '/pilot/index.html') return send(res, 404);
      const file = path === '/' ? 'pilot/index.html' : path.slice(1);
      const type = types[extname(file)];
      if (req.method !== 'GET' || !files.has(file) || !type) return send(res, 404);
      const media = mediaByteResponse(await readFile(join(run.web, file)), req.headers.range);
      send(
        res,
        media.status,
        { 'Content-Type': type, ...media.headers, 'Content-Length': media.body.length },
        media.body,
      );
    });
    session.close = () =>
      (closing ??= (async () => {
        clearTimeout(timer);
        await service.close();
        await Promise.all([...children.values()].map(async (pending) => (await pending).close()));
        await archive?.dispose();
        active.delete(session);
        session.retired?.();
      })());
    try {
      archive = await run.open(Boolean(parent));
      let assigned = await listen(service.server, 0);
      while (ports.has(assigned)) {
        await service.close();
        assigned = await listen(service.server, 0);
      }
      ports.add(assigned);
      origin = 'http://' + host + ':' + assigned;
      const params = new URLSearchParams({ session: generation });
      if (parent) params.set('host', parent);
      session.url = origin + '/?' + params;
      expire(20000);
      return session;
    } catch (error) {
      await session.close();
      throw error;
    }
  }

  const entry = endpoint(async (req, res) => {
    if (req.headers.host !== launcher.slice(7, -1) || req.url !== '/' || req.method !== 'GET')
      return send(res, 404);
    if (active.size >= 40) return send(res, 503);
    const parent = await createSession();
    if (res.destroyed) return parent.close();
    send(res, 303, { 'Cache-Control': 'no-store', location: parent.url });
  });
  launcher = 'http://' + host + ':' + (await listen(entry.server, port)) + '/';
  return {
    launcher,
    async close() {
      await entry.close();
      await Promise.all([...active].filter((session) => !session.parent).map((session) => session.close()));
    },
  };
}
