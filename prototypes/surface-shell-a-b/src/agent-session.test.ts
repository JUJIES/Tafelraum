import assert from 'node:assert/strict';
import {test} from 'node:test';
import {releaseAgentSession} from './agent-session.ts';

test('leaving a lesson keeps the release request alive and discards its reply', async t => {
  const reply = Response.json({closed: true});
  const send = t.mock.method(globalThis, 'fetch', async () => reply);
  releaseAgentSession('/api/canvas-agent', {id: 'synthetic', token: 'test'});
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(send.mock.callCount(), 1);
  const [url, options] = send.mock.calls[0].arguments;
  assert.equal(url, '/api/canvas-agent/sessions/synthetic/poll');
  assert.equal(options?.method, 'DELETE');
  assert.equal(options?.keepalive, true);
  assert.equal(reply.bodyUsed, true);
});
