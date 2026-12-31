import { createServer } from 'node:http';
import { readdir } from 'node:fs/promises';
import { join, extname, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { decodeBuildPath, sendBuildAsset } from '../build-assets.mjs';
import { sendPracticeMaterial } from './practice-material.mjs';

const host = '127.0.0.1';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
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

async function practiceSessions(run, getLauncher) {
  const names = await readdir(run.web, { recursive: true });
  const files = new Set(names.map((name) => name.split(sep).join('/')));
  const active = new Set();
  const ports = new Set();

  // The desktop teacher and the browser preview own the same lifecycle.
  // Removing the request first also revokes a launch still copying its seed.
  function lessonHost() {
    const children = new Map();
    async function retire(id) {
      const pending = children.get(id);
      children.delete(id);
      if (pending) await (await pending)?.close();
    }
    const clear = () => Promise.all([...children.keys()].map(retire));
    return {
      clear,
      async handle(url, origin, res) {
        const id = url.searchParams.get('id') ?? randomUUID();
        if (!uuid.test(id)) return send(res, 400);
        if (url.pathname === '/end-preview') {
          await clear();
          return send(res, 204);
        }
        if (url.pathname === '/end-lesson') {
          await retire(id);
          return send(res, 204);
        }
        // Preview probes can open an unselected archive. The picker always names
        // its tutorial so a missing sample fails before we allocate a child.
        const lesson = url.searchParams.get('lesson');
        const locale = url.searchParams.get('locale') === 'en' ? 'en' : 'de';
        if (children.has(id)) return send(res, 409);
        if (active.size >= 40) return send(res, 503);
        const created = (async () => {
          const template = locale === 'en' ? await run.localized(locale) : run;
          if (lesson !== null && !template.available(lesson)) return null;
          return createSession(origin, lesson, locale, template);
        })();
        children.set(id, created);
        const forget = () => {
          if (children.get(id) === created) children.delete(id);
        };
        try {
          const child = await created;
          if (!child) {
            forget();
            return send(res, 422);
          }
          child.retired = forget;
          if (res.destroyed || children.get(id) !== created) {
            await child.close();
            if (!res.destroyed) send(res, 410);
            return;
          }
          return send(res, 200, { 'Content-Type': 'application/json' }, JSON.stringify({ id, url: child.url }));
        } catch (error) {
          forget();
          throw error;
        }
      },
    };
  }

  async function createSession(parent, lesson = null, locale = 'de', template = run) {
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
    const children = lessonHost();
    const expire = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(() => session.close().catch(console.error), ms);
      timer.unref();
    };
    const service = endpoint(async (req, res) => {
      if (closing || req.headers.host !== origin.slice(7)) return send(res, 403);
      const url = new URL(req.url, origin);
      const path = url.pathname;
      const example = parent && opened && req.method === 'GET' && template.examples?.get(path);
      // Fonts and ES modules from opaque sandbox frames can carry Origin: null.
      if (req.headers.origin && req.headers.origin !== origin && !(example && req.headers.origin === 'null'))
        return send(res, 403);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'same-origin');
      res.setHeader(
        'Content-Security-Policy',
        `default-src 'self'; base-uri 'none'; form-action 'none'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; worker-src 'self' blob:; frame-src ${parent ? "'self'" : 'http://127.0.0.1:*'}; frame-ancestors ${parent ?? "'none'"}; script-src 'self' 'unsafe-inline'`,
      );
      if (path === '/') {
        if (
          url.searchParams.get('session') !== generation ||
          (parent && url.searchParams.get('host') !== parent) ||
          (url.searchParams.get('locale') ?? 'de') !== locale ||
          (lesson !== null && url.searchParams.get('lesson') !== lesson)
        )
          return send(res, 403);
        if (opened && !parent) return send(res, 303, { location: getLauncher() });
        opened = true;
      }
      if (leaving) return send(res, 410);
      if (opened) expire(3600000);
      // Sandboxed HTML frames send no referrer. Only serve bundled, immutable
      // examples here, never a path from the writable lesson or parent archive.
      if (example) return sendPracticeMaterial(req, res, example, url, origin, parent);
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
      if (!parent && req.method === 'POST' && req.headers.origin === origin && lessonRoutes.has(path)) {
        if (path === '/end-preview') {
          // Keep the redirect alive long enough for a normal reload.
          leaving = true;
          expire(5000);
        }
        return children.handle(url, origin, res);
      }
      if (path.startsWith('/api/archive')) {
        if (path.endsWith('/sentence-check')) return send(res, 403);
        return archive.middleware(req, res, () => send(res, 404));
      }
      const requestedPath = decodeBuildPath(path);
      if (requestedPath === null) return send(res, 400);
      if (path !== '/' && extname(requestedPath).toLowerCase() === '.html') return send(res, 404);
      const file = path === '/' ? 'pilot/index.html' : requestedPath.slice(1);
      if ((req.method !== 'GET' && req.method !== 'HEAD') || !files.has(file)) return send(res, 404);
      return sendBuildAsset(req, res, join(run.web, file), { practice: true });
    });
    session.close = () =>
      (closing ??= (async () => {
        clearTimeout(timer);
        await service.close();
        await children.clear();
        await archive?.dispose();
        active.delete(session);
        session.retired?.();
      })());
    try {
      archive = await run.open(Boolean(parent), template);
      let assigned = await listen(service.server, 0);
      while (ports.has(assigned)) {
        await service.close();
        assigned = await listen(service.server, 0);
      }
      ports.add(assigned);
      origin = 'http://' + host + ':' + assigned;
      const params = new URLSearchParams({ session: generation });
      if (locale === 'en') params.set('locale', locale);
      if (parent) params.set('host', parent);
      if (lesson !== null) params.set('lesson', lesson);
      session.url = origin + '/?' + params;
      expire(20000);
      return session;
    } catch (error) {
      await session.close();
      throw error;
    }
  }

  return { active, createSession, lessonHost };
}

export const lessonRoutes = new Set(['/new-lesson', '/end-lesson', '/end-preview']);

export function desktopPractice(web) {
  // Start lazily. Neither a missing sample nor a blocked temp directory
  // should prevent the real teacher archive from opening.
  let pending, closing;
  async function open() {
    const { createPracticeRun } = await import('./practice-archive.mjs');
    const run = await createPracticeRun();
    try {
      const sessions = await practiceSessions({ ...run, web });
      return { host: sessions.lessonHost(), run };
    } catch (error) {
      await run.dispose();
      throw error;
    }
  }
  return {
    async handle(url, origin, res) {
      if (closing) return send(res, 410);
      if (!pending && url.pathname !== '/new-lesson') return send(res, 204);
      pending ??= open().catch((error) => { pending = undefined; throw error; });
      const { host } = await pending;
      if (closing) return send(res, 410);
      return host.handle(url, origin, res);
    },
    close() {
      return (closing ??= (async () => {
        if (!pending) return;
        const { host, run } = await pending;
        await host.clear();
        await run.dispose();
      })());
    },
  };
}

export async function servePractice(run, port) {
  let launcher;
  const { active, createSession } = await practiceSessions(run, () => launcher);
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
