import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp, mkdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLessonChatHost, lessonChatPrefix as prefix} from './chat-host.mjs';

test('concurrent and completed retries share one turn and reject a changed request', {timeout: 20000}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'tafelraum-turn-replay-'));
  const archive = join(root, 'archive');
  const workspace = join(root, 'workspace');
  await Promise.all([mkdir(archive), mkdir(workspace)]);
  const finish = Promise.withResolvers();
  let host, calls = 0;
  const server = createServer((req, res) => host.handle(req, res, new URL(req.url, origin))).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    finish.resolve();
    await host?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, {recursive: true, force: true});
  });
  host = await createLessonChatHost({previewOrigin: origin, archive, workspace,
    lessons: {async context() { throw Error('Keine Lehreransicht'); }, withWorkspace() { return this; }},
    async openAgent() {
      return {async close() { finish.resolve(); }, async turn() {
        calls++;
        await finish.promise;
        return {text: 'Fertig'};
      }};
    },
  });
  await host.startFixture('synthetic');
  const {conversationId, connectionId} = await fetch(origin + prefix + 'state', {
    headers: {'X-Tafelraum-Agent': '1'},
  }).then(response => response.json());
  const clientTurnId = randomUUID();
  const send = (text = 'Test') => fetch(origin + prefix + 'turn', {
    method: 'POST', headers: {Origin: origin, 'Content-Type': 'application/json', 'X-Tafelraum-Chat-Connection': connectionId},
    body: JSON.stringify({conversationId, clientTurnId, text}),
  }).then(async response => ({status: response.status, body: await response.json()}));

  // Either request can win the reservation. Only the retry can reply before the agent finishes.
  const attempts = [send(), send()];
  const receipt = await Promise.race(attempts);
  assert.equal(receipt.status, 200);
  assert.equal(receipt.body.status, 'running');
  assert.equal(receipt.body.turnId, clientTurnId);
  assert.equal((await send('Andere Eingabe')).status, 409);
  finish.resolve();
  const done = await Promise.all(attempts);
  assert.deepEqual(done.map(result => result.body.status).sort(), ['completed', 'running']);
  const replay = await send();
  assert.equal(replay.status, 200);
  assert.equal(replay.body.text, 'Fertig');
  assert.equal(replay.body.turnId, clientTurnId);
  assert.equal(calls, 1);
});
