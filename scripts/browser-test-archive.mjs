import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createArchiveMiddleware } from '../prototypes/surface-shell-a-b/archive-server.mjs';

const sessions = new Map();
const prefix = '/__tafelraum_browser_test';

export async function createBrowserTestArchive() {
  const root = await mkdtemp(path.join(tmpdir(), 'tafelraum-browser-test-'));
  sessions.set(root, randomUUID());
  return root;
}

export function browserTestArchiveMiddleware(root) {
  const session = sessions.get(root);
  if (!session) throw new Error('Expected an archive created by this browser test process.');
  const archive = createArchiveMiddleware(root);
  const namespace = prefix + '/' + session;
  return (req, res, next) => {
    if (req.method === 'GET' && req.url === prefix + '/session') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ session }));
    }
    if (req.url.startsWith(namespace + '/api/archive')) {
      req.url = req.url.slice(namespace.length);
    } else if (req.url.startsWith(prefix + '/')) {
      res.writeHead(409);
      return res.end('Browser test archive changed');
    }
    return archive(req, res, next);
  };
}

const archiveRequest = url => /^\/api\/archive(?:\/|$)/.test(url.pathname);

// View-only fixtures never need an archive, even if a different host answers on their port.
export function blockBrowserTestArchive(context) {
  return context.route(archiveRequest, route => route.abort());
}

// Bind the whole browser context, including Room popups and reloads, before navigation.
// The run-specific URL has no write handler on an ordinary or restarted app server.
export async function bindBrowserTestArchive(context, origin) {
  const url = new URL(origin);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
    throw new Error('Browser archive tests require a local test host.');
  const response = await fetch(url.origin + prefix + '/session', { redirect: 'error', signal: AbortSignal.timeout(5000) });
  const result = response.ok && response.headers.get('content-type')?.includes('application/json')
    ? await response.json() : null;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(result?.session ?? ''))
    throw new Error('No isolated browser test archive at ' + url.origin);
  await context.route(archiveRequest, route => {
    const target = new URL(route.request().url());
    if (target.origin !== url.origin) return route.abort();
    target.pathname = prefix + '/' + result.session + target.pathname;
    return route.continue({ url: target.href });
  });
}
