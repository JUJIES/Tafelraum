import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import test from 'node:test';
import {previewConnection} from './preview-connection.mjs';

test('live QA binds to an idle connection with a listed model while fixtures need no login', async t => {
  const status = {phase: 'connected', model: 'test', models: [{slug: 'test'}]};
  const state = {conversationId: 'thread', connectionId: 'first', status};
  const server = createServer((request, response) => {
    assert.equal(request.url, '/preview/state');
    assert.equal(request.headers['x-tafelraum-agent'], '1');
    response.end(JSON.stringify(state));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = new URL('http://127.0.0.1:' + server.address().port + '/preview/');
  assert.deepEqual(await previewConnection(url), {
    conversationId: 'thread', model: 'test', headers: {'X-Tafelraum-Chat-Connection': 'first'},
  });
  state.busy = true;
  await assert.rejects(previewConnection(url), /freie Sitzung/);
  state.busy = false;
  status.models = [{slug: 'other'}];
  await assert.rejects(previewConnection(url), /verfügbaren Modell/);
  delete state.connectionId;
  await assert.rejects(previewConnection(url), /Melde dich/);
  assert.deepEqual((await previewConnection(url, {fixture: true})).headers, {});
  status.phase = 'disconnected';
  await assert.rejects(previewConnection(url, {fixture: true}), /Melde dich/);
});
