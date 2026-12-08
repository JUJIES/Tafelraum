import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {request} from 'node:https';

// The grant stays with the login host. A per-connection loopback capability
// only streams Responses requests, never arbitrary URLs or redirects.
export async function planTransport({accessToken, getAccessToken, model, checkAccess}, send = request) {
  const key = randomUUID();
  const upstreams = new Set();
  let closed = false;
  let oversizedRequests = 0;
  let renewalFailed = false;
  const server = createServer(async (req, res) => {
    if (closed || req.method !== 'POST' || req.url !== '/responses' || req.headers.origin ||
        req.headers.host !== new URL(endpoint).host || req.headers.authorization !== 'Bearer ' + key) {
      res.writeHead(403).end();
      return;
    }
    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 32 * 1024 * 1024) {
          oversizedRequests++;
          return res.writeHead(413).end();
        }
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (body.model !== model || body.stream !== true || body.store !== false || !Array.isArray(body.input)) {
        return res.writeHead(400).end();
      }
    } catch {
      return res.writeHead(400).end();
    }
    try {
      if (checkAccess && !await checkAccess()) return res.writeHead(403).end();
    } catch {
      return res.writeHead(403).end();
    }
    let token = accessToken;
    try {
      token = getAccessToken ? await getAccessToken() : accessToken;
      renewalFailed = false;
    } catch {
      renewalFailed = true;
      if (!res.destroyed) return res.writeHead(503).end();
      return;
    }
    try {
      if (getAccessToken && checkAccess && !await checkAccess()) return res.writeHead(403).end();
    } catch {
      return res.writeHead(403).end();
    }
    if (closed || res.destroyed) return;
    const upstream = send('https://api.openai.com/v1/responses', {
      method: 'POST', headers: {
        authorization: 'Bearer ' + token, 'content-type': 'application/json', accept: 'text/event-stream',
        ...Object.fromEntries(['user-agent', 'originator', 'session_id', 'x-codex-turn-metadata', 'openai-beta']
          .filter(name => req.headers[name]).map(name => [name, req.headers[name]])),
      },
    }, response => {
      res.writeHead(response.statusCode, {'content-type': response.headers['content-type'] ?? 'text/event-stream'});
      response.on('error', () => res.destroy());
      response.pipe(res);
    });
    upstreams.add(upstream);
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    res.on('close', () => {
      upstreams.delete(upstream);
      upstream.destroy();
    });
    upstream.setTimeout?.(360_000, () => upstream.destroy(Error('Timeout')));
    upstream.end(Buffer.concat(chunks));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const endpoint = 'http://127.0.0.1:' + server.address().port;
  return {endpoint, key, get renewalFailed() { return renewalFailed; }, get oversizedRequests() { return oversizedRequests; }, close() {
    if (closed) return;
    closed = true;
    for (const upstream of upstreams) upstream.destroy();
    server.close();
    server.closeAllConnections();
  }};
}
