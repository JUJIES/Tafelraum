import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {request} from 'node:https';

// The grant stays with the login host. A per-connection loopback capability
// only streams Responses requests, never arbitrary URLs or redirects.
export async function planTransport(accessToken, send = request) {
  const key = randomUUID();
  const server = createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/responses' || req.headers.origin ||
        req.headers.host !== new URL(endpoint).host || req.headers.authorization !== 'Bearer ' + key) {
      res.writeHead(403).end();
      return;
    }
    const upstream = send('https://api.openai.com/v1/responses', {
      method: 'POST', headers: {
        authorization: 'Bearer ' + accessToken, 'content-type': 'application/json', accept: 'text/event-stream',
        ...Object.fromEntries(['user-agent', 'originator', 'session_id', 'x-codex-turn-metadata', 'openai-beta', 'content-encoding']
          .filter(name => req.headers[name]).map(name => [name, req.headers[name]])),
      },
    }, response => {
      res.writeHead(response.statusCode, {'content-type': response.headers['content-type'] ?? 'text/event-stream'});
      response.on('error', () => res.destroy());
      response.pipe(res);
    });
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const endpoint = 'http://127.0.0.1:' + server.address().port;
  return {endpoint, key, close() { server.close(); server.closeAllConnections(); }};
}
