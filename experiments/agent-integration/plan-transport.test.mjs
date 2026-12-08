import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {planTransport} from './plan-transport.mjs';

test('plan grant stays on fixed upstream and loopback requires a fresh capability', async t => {
  let count = 0;
  const host = await planTransport({accessToken: 'synthetic-grant', model: 'fixture'}, (url, options, respond) => {
    count++;
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(options.headers.authorization, 'Bearer synthetic-grant');
    assert.equal(options.headers.cookie, undefined);
    const stream = new PassThrough();
    respond(Object.assign(stream, {statusCode: 200, headers: {}}));
    return stream;
  });
  t.after(() => host.close());
  const payload = {model: 'fixture', stream: true, store: false, input: []};
  const post = (path, headers, body = payload) => fetch(host.endpoint + path, {method: 'POST', headers, body: JSON.stringify(body)});
  const auth = {authorization: 'Bearer ' + host.key, cookie: 'sensitive'};
  assert.equal((await post('/responses', {})).status, 403);
  assert.equal((await post('/responses', {...auth, origin: 'null'})).status, 403);
  assert.equal((await post('/other', auth)).status, 403);
  assert.equal((await post('/responses', auth, {...payload, model: 'unexpected'})).status, 400);
  assert.equal(await (await post('/responses', auth)).text(), JSON.stringify(payload));
  assert.equal(count, 1);
});

test('each request is checked again after parsing before it leaves the broker', async t => {
  let allowed = true;
  let forwarded = 0;
  let entered;
  let unblock;
  const waiting = new Promise(resolve => { entered = resolve; });
  const blocked = new Promise(resolve => { unblock = resolve; });
  const broker = await planTransport({
    accessToken: 'synthetic-grant',
    model: 'fixture',
    async checkAccess() {
      if (forwarded > 0) {
        entered();
        await blocked;
      }
      return allowed;
    },
  }, (_url, _options, respond) => {
    forwarded++;
    const stream = new PassThrough();
    respond(Object.assign(stream, {statusCode: 200, headers: {}}));
    return stream;
  });
  t.after(() => broker.close());
  function send(text) {
    return fetch(broker.endpoint + '/responses', {
      method: 'POST', headers: {authorization: 'Bearer ' + broker.key},
      body: JSON.stringify({model: 'fixture', stream: true, store: false, input: [text]}),
    });
  }
  assert.equal((await send('first request')).status, 200);
  const second = send('synthetic revoked marker');
  await waiting;
  allowed = false;
  unblock();
  assert.equal((await second).status, 403);
  assert.equal(forwarded, 1);
});

test('earlier image turns count towards the request limit without silently dropping pages', async t => {
  let sent = 0;
  const host = await planTransport({accessToken: 'synthetic', model: 'fixture'}, (_, options, respond) => {
    sent++;
    const stream = new PassThrough();
    respond(Object.assign(stream, {statusCode: 200, headers: {}}));
    return stream;
  });
  t.after(() => host.close());
  const image = {type: 'input_image', image_url: 'data:image/png;base64,' + 'A'.repeat(1024 * 1024)};
  const post = count => fetch(host.endpoint + '/responses', {method: 'POST',
    headers: {authorization: 'Bearer ' + host.key},
    body: JSON.stringify({model: 'fixture', stream: true, store: false,
      input: Array.from({length: count}, () => ({role: 'user', content: [image]}))})});
  const first = await post(8);
  assert.equal((await first.json()).input.length, 8);
  assert.equal(host.oversizedRequests, 0);
  assert.equal((await post(32)).status, 413);
  assert.equal(host.oversizedRequests, 1);
  assert.equal(sent, 1);
});

test('a warm broker uses the current token and rechecks access after the wait', async t => {
  let allowed = true;
  let token = 'first';
  let duringRenewal = () => {};
  const forwarded = [];
  const broker = await planTransport({
    async getAccessToken() { duringRenewal(); return token; },
    model: 'fixture', checkAccess: () => allowed,
  }, (_url, options, respond) => {
    forwarded.push(options.headers.authorization);
    const stream = new PassThrough();
    respond(Object.assign(stream, {statusCode: 200, headers: {}}));
    return stream;
  });
  t.after(() => broker.close());
  const post = () => fetch(broker.endpoint + '/responses', {
    method: 'POST', headers: {authorization: 'Bearer ' + broker.key},
    body: JSON.stringify({model: 'fixture', stream: true, store: false, input: []}),
  });
  assert.equal((await post()).status, 200);
  token = 'renewed';
  assert.equal((await post()).status, 200);
  duringRenewal = () => { allowed = false; };
  assert.equal((await post()).status, 403);
  assert.deepEqual(forwarded, ['Bearer first', 'Bearer renewed']);
});
