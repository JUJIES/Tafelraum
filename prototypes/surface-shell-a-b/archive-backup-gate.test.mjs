import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { archiveBackupGate } from './archive-backup-gate.mjs';
import { spawn } from 'node:child_process';
test(
  'lease drains accepted work, queues new windows and releases after child dies',
  { timeout: 15000 },
  async () => {
    const key = randomBytes(32).toString('hex');
    const started = Promise.withResolvers(),
      pending = Promise.withResolvers();
    const events = [];
    const gate = archiveBackupGate(async (req, res) => {
      if (req.url === '/early') {
        res.end();
        started.resolve();
        await pending.promise;
      }
      events.push(req.url);
      res.end();
    }, key);
    const server = createServer((req, res) => {
      if (req.url === '/lease') gate.lock(req, res);
      else void gate.run(req, res);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const nonce = randomBytes(32).toString('hex');
    const mac = (text) =>
      createHmac('sha256', key)
        .update(text + nonce)
        .digest('hex');
    const opts = { method: 'POST', headers: { 'x-backup-id': nonce, 'x-backup-signature': mac('lock:') } };
    const child = spawn(process.execPath, [
      '--input-type=module',
      '-e',
      `
 const response=await fetch("${base}/lease",${JSON.stringify(opts)});
 console.log(response.headers.get('x-backup-proof'));
 await response.text()`,
    ]);
    try {
      assert.equal((await fetch(base + '/lease', { method: 'POST' })).status, 403);
      await fetch(base + '/early');
      await started.promise;
      const granted = once(child.stdout, 'data');
      await delay(120);
      assert.deepEqual(events, []);
      pending.resolve();
      assert.equal((await granted)[0].toString().trim(), mac('locked:'));
      assert.equal((await fetch(base + '/lease', opts)).status, 409);
      const writes = Array.from({ length: 12 }, (_, i) => fetch(base + '/window' + i, { method: 'PUT' }));
      await delay(75);
      assert.deepEqual(events, ['/early']);
      child.kill('SIGKILL');
      const replies = await Promise.all(writes);
      assert(replies.every((r) => r.ok));
      assert.equal(new Set(events).size, 13);
    } finally {
      child.kill();
      pending.resolve();
      server.closeAllConnections();
      server.close();
    }
  },
);
