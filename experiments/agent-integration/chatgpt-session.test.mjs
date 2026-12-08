import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setImmediate as flush} from 'node:timers/promises';
import {test} from 'node:test';
import {createChatgptSession} from './chatgpt-session.mjs';

function example({requestedModel, scopes = 'resource.invoke chatgpt.tokens.use.direct', wrongNonce = false, expiresIn, refresh} = {}) {
  const origin = 'http://127.0.0.1:18764';
  const calls = [];
  let loginUrl;
  let subject = 'synthetic';
  let issuedClient;
  let exchangeError;
  let count = 0;
  let authorizationCode;
  let revokeResponse;
  let grant;
  let revokedToken;
  const session = createChatgptSession({
    origin, requestedModel, clientName: 'Tafelraum', hostId: 'urn:uuid:example',
    verifyIdToken: async (_, audience) => {
      assert.equal(audience, issuedClient);
      return {sub: subject, email: 'accounts@example.test', email_verified: true,
        nonce: wrongNonce ? 'wrong' : loginUrl.searchParams.get('nonce')};
    },
    fetchRequest: async (url, options) => {
      calls.push(new URL(url).pathname);
      if (url.endsWith('/oauth/token')) {
        assert.equal(options.body.get('client_id'), issuedClient);
        if (options.body.get('grant_type') === 'refresh_token') {
          assert.equal(options.body.get('resource'), 'https://api.openai.com/v1');
          assert.equal(options.body.has('scope'), false);
          return refresh(options.body);
        }
        assert.equal(options.body.get('redirect_uri'), origin + '/auth/callback');
        assert.equal(options.body.get('code'), authorizationCode);
        assert.equal(createHash('sha256').update(options.body.get('code_verifier')).digest('base64url'),
          loginUrl.searchParams.get('code_challenge'));
        if (exchangeError) {
          const error = exchangeError;
          exchangeError = undefined;
          return Response.json({error}, {status: 400});
        }
        return Response.json({access_token: 'oauth-access', refresh_token: 'oauth-refresh', id_token: 'signed-example',
          token_type: 'Bearer', scope: scopes, expires_in: expiresIn});
      }
      if (url.endsWith('/oauth/revoke')) {
        revokedToken = options.body.get('token');
        assert.match(options.body.get('token'), /^oauth-refresh(?:-rotated)?$/);
        return revokeResponse ?? new Response('');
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
    connect: async ({getAccessToken, ...identity}) => {
      grant = getAccessToken;
      assert.deepEqual(identity, {
        model: 'gpt-6.1-sol',
        recipient: createHash('sha256').update(JSON.stringify([
          'tafelraum/lesson-chat/recipient/v1', 'https://auth.openai.com', subject,
        ])).digest('hex'),
      });
    },
  });
  function authorize(href, client, as) {
    loginUrl = new URL(href);
    issuedClient = client;
    subject = as;
    authorizationCode = 'one-time-code-' + ++count;
    const state = loginUrl.searchParams.get('state');
    return {loginUrl, callback: new URLSearchParams({state, code: authorizationCode, client_id: client})};
  }
  const login = (as = 'synthetic', client = 'oaiapp_fixture', accountId) => authorize(session.begin(accountId), client, as);
  const retry = (id, client = 'oaiapp_fixture', as = 'synthetic') => authorize(session.retry(id), client, as);
  return {session, ...login(), calls, login, retry, getToken: () => grant(), revokedToken: () => revokedToken,
    failExchange(error = 'invalid_grant') { exchangeError = error; },
    mockRevoke(response) { revokeResponse = response; },
  };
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
  const [account] = session.status().accounts;
  const repeatLogin = new URL(session.begin(account.id));
  assert.equal(repeatLogin.searchParams.get('client_id'), 'oaiapp_fixture');
  assert.equal(repeatLogin.searchParams.get('agent_name_hint'), null);
  assert.equal(repeatLogin.searchParams.get('ext_agent_host_id'), loginUrl.searchParams.get('ext_agent_host_id'));
  assert.equal(repeatLogin.searchParams.get('login_hint'), 'accounts@example.test');
  assert.equal(repeatLogin.searchParams.get('id_token_hint'), null);
  for (const key of ['state', 'nonce', 'code_challenge']) {
    assert.notEqual(repeatLogin.searchParams.get(key), loginUrl.searchParams.get(key));
  }
});

test('invalid_grant retries the issued client with a new authorization before publishing the account', async () => {
  const {session, loginUrl, callback, calls, retry, failExchange} = example();
  failExchange();
  assert.equal(session.accept(callback), true);
  await flush();
  const {retryId, phase, accounts, activeAccountId} = session.status();
  assert.equal(phase, 'error');
  assert.deepEqual(accounts, []);
  assert.equal(activeAccountId, undefined);
  assert.ok(retryId);
  assert.ok(!JSON.stringify(session.status()).includes('oaiapp_fixture'));
  assert.deepEqual(calls, ['/api/accounts/oauth/token']);
  assert.throws(() => session.retry('oaiapp_fixture'), /nicht mehr verfügbar/);

  const fresh = retry(retryId);
  assert.equal(fresh.loginUrl.searchParams.get('client_id'), 'oaiapp_fixture');
  assert.equal(fresh.loginUrl.searchParams.get('agent_name_hint'), null);
  assert.equal(fresh.loginUrl.searchParams.get('login_hint'), null);
  assert.equal(fresh.loginUrl.searchParams.get('ext_agent_host_id'), loginUrl.searchParams.get('ext_agent_host_id'));
  for (const key of ['state', 'nonce', 'code_challenge']) {
    assert.notEqual(fresh.loginUrl.searchParams.get(key), loginUrl.searchParams.get(key));
  }
  assert.notEqual(fresh.callback.get('code'), callback.get('code'));
  assert.equal(session.accept(callback), false);
  assert.throws(() => session.retry(retryId), /nicht mehr verfügbar/);
  fresh.callback.delete('client_id');
  assert.equal(session.accept(fresh.callback), true);
  await flush();
  assert.equal(session.status().phase, 'connected');
  assert.equal(session.status().accounts.length, 1);
  assert.ok(session.status().activeAccountId);
  assert.equal(session.status().retryId, undefined);
  await session.close();
});

test('invalid_grant recovery expires and is discarded on cancellation or another sign-in', async t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.now()});
  const {session, callback, calls, login, retry, failExchange} = example();
  assert.equal(session.accept(callback), true);
  await flush();
  const [accountA] = session.status().accounts;
  await session.disconnect();

  async function rejected(attempt) {
    failExchange();
    assert.equal(session.accept(attempt.callback), true);
    await flush();
    const {retryId, accounts} = session.status();
    assert.deepEqual(accounts, [accountA]);
    assert.ok(retryId);
    return retryId;
  }

  const cancelId = await rejected(login('B', 'oaiapp_b'));
  session.retry(cancelId, true);
  assert.equal(session.status().phase, 'disconnected');
  assert.throws(() => session.retry(cancelId), /nicht mehr verfügbar/);
  const previous = await rejected(login('B', 'oaiapp_b'));
  const newLogin = login('C', 'oaiapp_c');
  assert.equal(newLogin.loginUrl.searchParams.get('client_id'), 'dynamic_agent_client');
  assert.throws(() => session.retry(previous), /nicht mehr verfügbar/);
  const expires = await rejected(newLogin);
  t.mock.timers.tick(10 * 60_000);
  assert.throws(() => session.retry(expires), /nicht mehr verfügbar/);
  assert.equal(session.status().retryId, undefined);

  const altered = retry(await rejected(login('B', 'oaiapp_b')), 'oaiapp_b', 'B');
  altered.callback.set('client_id', 'oaiapp_c');
  const exchanges = calls.length;
  assert.equal(session.accept(altered.callback), true);
  assert.equal(session.status().retryId, undefined);
  assert.equal(calls.length, exchanges);

  const wrongSubject = await rejected(login('B', 'oaiapp_fixture', accountA.id));
  const repeatA = retry(wrongSubject, 'oaiapp_fixture', 'B');
  assert.equal(repeatA.loginUrl.searchParams.get('login_hint'), accountA.email);
  assert.equal(session.accept(repeatA.callback), true);
  await flush();
  assert.deepEqual(session.status().accounts, [accountA]);
  assert.equal(session.status().activeAccountId, undefined);
  assert.equal(session.status().retryId, undefined);
});

test('wrong nonce, missing plan grant and declined consent produce no model request', async () => {
  for (const options of [{wrongNonce: true}, {scopes: 'openid profile'}]) {
    const {session, callback, calls} = example(options);
    assert.equal(session.accept(callback), true);
    await flush();
    assert.equal(session.status().phase, 'error');
    assert.deepEqual(session.status().accounts, []);
    assert.deepEqual(calls, ['/api/accounts/oauth/token', '/api/accounts/oauth/revoke']);
  }
  const {session, callback, calls} = example();
  callback.set('error', 'access_denied');
  assert.equal(session.accept(callback), true);
  assert.equal(session.status().phase, 'disconnected');
  assert.deepEqual(calls, []);
});

test('disconnect starts remote revocation promptly and holds sign-in until the remote result', async () => {
  const {session, callback, calls, mockRevoke} = example();
  assert.equal(session.accept(callback), true);
  await flush();
  let releaseRemote;
  mockRevoke(new Promise(resolve => { releaseRemote = resolve; }));
  let localStopped = false;
  const closing = session.disconnect(() => { localStopped = true; });
  assert.equal(localStopped, true);
  assert.equal(calls.at(-1), '/api/accounts/oauth/revoke');
  await flush();
  assert.equal(session.status().phase, 'disconnecting');
  assert.equal(session.status().activeAccountId, undefined);
  assert.throws(() => session.begin(), /bereits aktiv/);
  releaseRemote(new Response(null, {status: 503}));
  const disconnected = await closing;
  assert.equal(disconnected.phase, 'disconnected');
  assert.match(disconnected.detail, /Prüfe den Widerruf/);
  assert.equal(new URL(session.begin()).searchParams.get('client_id'), 'dynamic_agent_client');
  await session.close();
});

test('explicit Sol selection rejects silent model fallback', async () => {
  const {session, callback, calls} = example({requestedModel: 'gpt-6.2-sol'});
  assert.equal(session.accept(callback), true);
  await flush();
  assert.equal(session.status().phase, 'error');
  assert.match(session.status().detail, /gpt-6\.2-sol/);
  assert.ok(!calls.includes('/v1/responses'));
});

test('A reuses its own registration and B gets a fresh registration even when the emails match', async () => {
  const {session, callback, calls, login} = example();
  assert.equal(session.accept(callback), true);
  await flush();
  assert.equal(session.status().phase, 'connected');
  assert.throws(() => login('another-account'), /bereits aktiv/);
  const accountA = session.status().accounts[0];
  await session.disconnect();
  const repeat = login('synthetic', 'oaiapp_fixture', accountA.id);
  repeat.callback.delete('client_id'); // An issued ID is already bound to this attempt.
  assert.equal(session.accept(repeat.callback), true);
  await flush();
  assert.equal(session.status().activeAccountId, accountA.id);
  await session.disconnect();

  const accountBLogin = login('another-account', 'oaiapp_b');
  assert.equal(accountBLogin.loginUrl.searchParams.get('client_id'), 'dynamic_agent_client');
  assert.equal(accountBLogin.loginUrl.searchParams.get('login_hint'), null);
  assert.equal(session.accept(accountBLogin.callback), true);
  await flush();
  const {phase, activeAccountId, accounts} = session.status();
  assert.equal(phase, 'connected');
  assert.deepEqual(accounts.map(({number, email}) => [number, email]), [[1, accountA.email], [2, accountA.email]]);
  assert.equal(activeAccountId, accounts[1].id);
  assert.equal(calls.filter(path => path === '/v1/responses').length, 3);
  assert.equal(calls.filter(path => path === '/api/accounts/oauth/revoke').length, 2);
  await session.close();
});

test('wrong identity, reused dynamic client and stale callback cannot replace an account registration', async () => {
  const {session, callback, calls, login} = example();
  assert.equal(session.accept(callback), true);
  await flush();
  const [accountA] = session.status().accounts;
  await session.disconnect();
  const mismatch = login('another-account', 'oaiapp_fixture', accountA.id);
  assert.equal(session.accept(mismatch.callback), true);
  assert.throws(() => session.begin(), /bereits aktiv/);
  await flush();
  assert.equal(session.status().phase, 'error');
  assert.equal(session.status().activeAccountId, undefined);
  assert.deepEqual(session.status().accounts, [accountA]);
  assert.deepEqual(calls.slice(-2), ['/api/accounts/oauth/token', '/api/accounts/oauth/revoke']);

  const stale = login('another-account', 'oaiapp_b');
  const duplicate = login('another-account');
  const count = calls.length;
  assert.equal(session.accept(stale.callback), false);
  assert.equal(session.accept(duplicate.callback), true);
  assert.equal(session.status().phase, 'error');
  assert.equal(calls.length, count);
  assert.throws(() => session.begin('unknown'), /nicht mehr verfügbar/);
  assert.equal(session.accept(login('synthetic', 'oaiapp_fixture', accountA.id).callback), true);
  await flush();
  assert.equal(session.status().activeAccountId, accountA.id);
  await session.close();
});

test('concurrent requests renew once and sign-out revokes the rotated grant', async t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.now()});
  let renewals = 0;
  let finish;
  const fixture = example({expiresIn: 3600, refresh: body => {
    renewals++;
    assert.equal(body.get('refresh_token'), 'oauth-refresh');
    return new Promise(resolve => { finish = resolve; });
  }});
  assert.equal(fixture.session.accept(fixture.callback), true);
  await flush();
  assert.equal(await fixture.getToken(), 'oauth-access');
  t.mock.timers.tick(3550_000);
  const a = fixture.getToken();
  const b = fixture.getToken();
  assert.equal(renewals, 1);
  finish(Response.json({access_token: 'rotated', refresh_token: 'oauth-refresh-rotated', token_type: 'Bearer', expires_in: 3600}));
  assert.deepEqual(await Promise.all([a, b]), ['rotated', 'rotated']);
  assert.equal((await fixture.session.disconnect()).phase, 'disconnected');
  assert.equal(fixture.revokedToken(), 'oauth-refresh-rotated');
  await assert.rejects(fixture.getToken(), /Verbinde ChatGPT erneut/);
});

test('temporary refresh failure preserves the session and invalid grant requests sign-in', async t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.now()});
  let status = 503;
  const fixture = example({expiresIn: 3600, refresh: () => Response.json(
    {error: status === 503 ? 'server_error' : 'invalid_grant'}, {status},
  )});
  assert.equal(fixture.session.accept(fixture.callback), true);
  await flush();
  t.mock.timers.tick(3550_000);
  await assert.rejects(fixture.getToken(), /gerade nicht erneuert/);
  assert.equal(fixture.session.status().phase, 'connected');
  status = 400;
  await assert.rejects(fixture.getToken(), /Verbinde ChatGPT erneut/);
  const session = fixture.session.status();
  assert.equal(session.phase, 'error');
  assert.equal(session.activeAccountId, undefined);
  assert.equal(new URL(fixture.session.begin(session.accounts[0].id)).searchParams.get('client_id'), 'oaiapp_fixture');
});

test('sign-out during renewal stops local access and revokes the replacement token', async t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.now()});
  let finish;
  const fixture = example({expiresIn: 3600, refresh: () => new Promise(resolve => { finish = resolve; })});
  assert.equal(fixture.session.accept(fixture.callback), true);
  await flush();
  t.mock.timers.tick(3550_000);
  const pendingToken = fixture.getToken();
  const rejected = assert.rejects(pendingToken, /Verbinde ChatGPT erneut/);
  let localStopped = false;
  const closing = fixture.session.disconnect(() => { localStopped = true; });
  assert.equal(localStopped, true);
  assert.equal(fixture.session.status().phase, 'disconnecting');
  finish(Response.json({access_token: 'rotated', refresh_token: 'oauth-refresh-rotated', token_type: 'Bearer'}));
  await rejected;
  assert.equal((await closing).phase, 'disconnected');
  assert.equal(fixture.revokedToken(), 'oauth-refresh-rotated');
});
