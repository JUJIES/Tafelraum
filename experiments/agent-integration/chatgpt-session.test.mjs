import assert from 'node:assert/strict';
import {setImmediate as flush} from 'node:timers/promises';
import {test} from 'node:test';
import {createChatgptSession} from './chatgpt-session.mjs';

function example({requestedModel, scopes = 'resource.invoke chatgpt.tokens.use.direct', wrongNonce = false} = {}) {
  const origin = 'http://127.0.0.1:18764';
  const calls = [];
  let loginUrl;
  let subject = 'synthetic';
  const session = createChatgptSession({
    origin, requestedModel, clientName: 'Tafelraum', hostId: 'urn:uuid:example',
    verifyIdToken: async (_, audience) => {
      assert.equal(audience, 'oaiapp_fixture');
      return {sub: subject, nonce: wrongNonce ? 'wrong' : loginUrl.searchParams.get('nonce')};
    },
    fetchRequest: async (url, options) => {
      calls.push(new URL(url).pathname);
      if (url.endsWith('/oauth/token')) {
        assert.equal(options.body.get('client_id'), 'oaiapp_fixture');
        assert.equal(options.body.get('redirect_uri'), origin + '/auth/callback');
        assert.equal(options.body.get('code'), 'one-time-code');
        return Response.json({access_token: 'oauth-access', refresh_token: 'oauth-refresh', id_token: 'signed-example',
          token_type: 'Bearer', scope: scopes});
      }
      if (url.endsWith('/oauth/revoke')) {
        assert.equal(options.body.get('token'), 'oauth-refresh');
        return new Response('');
      }
      assert.equal(options.headers.Authorization, 'Bearer oauth-access');
      if (url.endsWith('/models')) return Response.json({models: [{slug: 'gpt-6.1-sol', visibility: 'list'}]});
      assert.ok(url.endsWith('/responses'));
      const body = JSON.parse(options.body);
      assert.equal(body.store, false);
      assert.equal(body.stream, true);
      const marker = body.input[0].content.match(/TAFELRAUM-\S+/)[0];
      return new Response([
        {type: 'response.output_text.delta', delta: marker},
        {type: 'response.completed'},
      ].map(value => 'data: ' + JSON.stringify(value) + '\r\n\r\n').join(''));
    },
    onProbe: async proof => assert.deepEqual(proof, {model: 'gpt-6.1-sol', markerMatched: true, terminalEvent: 'response.completed'}),
    connect: async grant => assert.deepEqual(grant, {accessToken: 'oauth-access', model: 'gpt-6.1-sol'}),
  });
  function login(as = 'synthetic') {
    subject = as;
    loginUrl = new URL(session.begin());
    const state = loginUrl.searchParams.get('state');
    return {loginUrl, callback: new URLSearchParams({state, code: 'one-time-code', client_id: 'oaiapp_fixture'})};
  }
  return {session, ...login(), calls, login};
}

test('loopback OAuth checks state, exchanges once, proves plan usage and revokes on disconnect', async () => {
  const {session, loginUrl, callback, calls} = example();
  assert.equal(loginUrl.origin, 'https://auth.openai.com');
  assert.equal(loginUrl.searchParams.get('client_id'), 'dynamic_agent_client');
  assert.equal(loginUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(session.accept(new URLSearchParams({state: 'invalid'})), false);
  assert.equal(session.accept(callback), true);
  assert.equal(session.accept(callback), false);
  await flush();
  assert.equal(session.status().phase, 'connected');
  assert.deepEqual(calls, ['/api/accounts/oauth/token', '/v1/models', '/v1/responses']);
  assert.equal((await session.disconnect()).phase, 'disconnected');
  assert.equal(calls.at(-1), '/api/accounts/oauth/revoke');
  const repeatLogin = new URL(session.begin());
  assert.equal(repeatLogin.searchParams.get('client_id'), 'oaiapp_fixture');
  assert.equal(repeatLogin.searchParams.get('agent_name_hint'), null);
});

test('wrong nonce, missing plan grant and declined consent produce no model request', async () => {
  for (const options of [{wrongNonce: true}, {scopes: 'openid profile'}]) {
    const {session, callback, calls} = example(options);
    assert.equal(session.accept(callback), true);
    await flush();
    assert.equal(session.status().phase, 'error');
    assert.deepEqual(calls, ['/api/accounts/oauth/token', '/api/accounts/oauth/revoke']);
  }
  const {session, callback, calls} = example();
  callback.set('error', 'access_denied');
  assert.equal(session.accept(callback), true);
  assert.equal(session.status().phase, 'disconnected');
  assert.deepEqual(calls, []);
});

test('explicit Sol selection rejects silent model fallback', async () => {
  const {session, callback, calls} = example({requestedModel: 'gpt-6.2-sol'});
  assert.equal(session.accept(callback), true);
  await flush();
  assert.equal(session.status().phase, 'error');
  assert.match(session.status().detail, /gpt-6\.2-sol/);
  assert.ok(!calls.includes('/v1/responses'));
});

test('a different verified account can connect after explicit revocation', async () => {
  const {session, callback, calls, login} = example();
  assert.equal(session.accept(callback), true);
  await flush();
  assert.equal(session.status().phase, 'connected');
  assert.throws(() => login('another-account'), /bereits aktiv/);
  await session.disconnect();
  assert.equal(session.accept(login('another-account').callback), true);
  await flush();
  assert.equal(session.status().phase, 'connected');
  assert.equal(calls.filter(path => path === '/v1/responses').length, 2);
  assert.equal(calls.filter(path => path === '/api/accounts/oauth/revoke').length, 1);
  await session.close();
});
