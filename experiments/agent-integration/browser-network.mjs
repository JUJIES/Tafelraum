import {lookup} from 'node:dns/promises';
import {BlockList, connect, isIP} from 'node:net';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';

const blocked = new BlockList();
for (const [prefix, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
]) blocked.addSubnet(prefix, bits);

export function publicAddress(address) {
  return isIP(address) === 4 && !blocked.check(address);
}

export function webURL(value) {
  if (typeof value !== 'string' || value.length > 1024 || /[\p{C}\s\\]/u.test(value) || !/^https:\/\//.test(value)) return;
  const url = URL.parse(value);
  if (url && !url.port && !url.username && !url.password && !isIP(url.hostname)
    && /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(url.hostname)
    && !/(^|\.)(localhost|internal|local|home|lan)$/.test(url.hostname)) return url;
}

// Chromium sends even loopback through this per-browser tunnel. Check each
// connection (including redirects) and dial the checked address without a second lookup.
export async function browserNetwork() {
  const password = randomUUID();
  const auth = 'Basic ' + Buffer.from('browser:' + password).toString('base64');
  const sockets = new Set();
  const server = createServer((req, res) => res.writeHead(403).end());
  server.on('connection', socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
  });
  server.on('connect', async (req, client, head) => {
    if (req.headers['proxy-authorization'] !== auth) {
      client.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="browser"\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    const url = webURL('https://' + req.url);
    if (!url || req.url !== url.hostname + ':443') return client.destroy();
    try {
      const {address} = await lookup(url.hostname, {family: 4});
      if (client.destroyed || !publicAddress(address)) return client.destroy();
      const remote = connect(443, address);
      client.on('close', () => remote.destroy());
      remote.on('error', () => client.destroy());
      remote.on('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) remote.write(head);
        remote.pipe(client).pipe(remote);
      });
    } catch { client.destroy(); }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return {
    proxy: {server: 'http://127.0.0.1:' + server.address().port, username: 'browser', password, bypass: '<-loopback>'},
    close() {
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}
