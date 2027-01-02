import { createHmac, timingSafeEqual } from 'node:crypto';

// All windows share one archive middleware. Its promises cover the actual
// writes, including the part after a client has disconnected.
export function archiveBackupGate(archive, key) {
  let held,
    active = 0;
  const mac = (text) => createHmac('sha256', key).update(text).digest('hex');
  function lock(request, response) {
    const nonce = request.headers['x-backup-id'],
      signature = request.headers['x-backup-signature'];
    if (
      !key ||
      request.method !== 'POST' ||
      !/^[a-f0-9]{64}$/.test(nonce) ||
      !/^[a-f0-9]{64}$/.test(signature) ||
      !timingSafeEqual(Buffer.from(signature), Buffer.from(mac('lock:' + nonce)))
    ) {
      response.writeHead(403).end();
      return;
    }
    if (held) {
      response.writeHead(409).end();
      return;
    }
    const { promise, resolve } = Promise.withResolvers();
    const grant = () => {
      if (response.destroyed || response.headersSent) return;
      response.writeHead(200, { 'Cache-Control': 'no-store', 'X-Backup-Proof': mac('locked:' + nonce) });
      response.flushHeaders();
    };
    const lease = (held = { promise, grant });
    response.once('close', () => {
      if (held === lease) held = undefined;
      resolve();
    });
    // The native caller keeps this socket open only for the snapshot.
    if (!active) grant();
  }
  async function run(request, response, next) {
    while (held) await held.promise;
    if (response.destroyed) return;
    active++;
    try {
      await archive(request, response, next);
    } finally {
      if (--active === 0) held?.grant();
    }
  }
  return { lock, run };
}
