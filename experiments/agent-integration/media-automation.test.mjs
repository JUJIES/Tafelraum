import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {automationScope, createAutomationGrants, searchRequestLimit} from './automation-grants.mjs';

const key = 'sk-' + randomUUID();
const turn = new AbortController().signal;
const action = randomUUID();

test('native approval binds the session, exact budget and independent capability', async () => {
  const seen = [];
  const grants = createAutomationGrants({connectionId: 'session', approval: {
    confirm(id, digest, signal, protocol) {
      seen.push([id, digest, protocol]);
      if (id !== action || signal.aborted) return false;
      return protocol === 'media-v1' ? key : true;
    },
  }});
  for (const limitCents of [0, 6, 100.5, 501, '100']) {
    assert.equal(await grants.enable({kind: 'media', action, limitCents}), false);
  }
  assert.equal(await grants.enable({kind: 'media', action: true, limitCents: 100}), false);
  assert.deepEqual(seen, []);
  assert.equal(await grants.enable({kind: 'media', action, limitCents: 100}), true);
  assert.equal(await grants.enable({kind: 'search', action: randomUUID(), limitCents: 100}), false);
  assert.equal(await grants.enable({kind: 'search', action: randomUUID()}), false);
  assert.equal(await grants.enable({kind: 'search', action}), true);
  const digest = kind => createHash('sha256')
    .update(automationScope(kind, 'session', kind === 'media' ? 100 : searchRequestLimit)).digest('hex');
  assert.deepEqual(seen.map(([, hash, protocol]) => [hash, protocol]),
    [[digest('media'), 'media-v1'], [digest('search'), 'search-v1'], [digest('search'), 'search-v1']]);
  assert.deepEqual(grants.status(), {
    media: {enabled: true, remaining: 100, needsDecision: false},
    search: {enabled: true, remaining: searchRequestLimit, needsDecision: false},
  });
  assert.doesNotMatch(JSON.stringify(grants.status()), /sk-/);
  const search = grants.reserve('search', ['public question'], 1, turn);
  assert.equal(search.begin(0), undefined);
  search.finish();
  assert.throws(() => search.begin(0));
});

test('overlapping reservations cannot overspend and only unstarted sends release funds', async () => {
  const grants = createAutomationGrants({connectionId: 'session', approval: {confirm: () => key}});
  assert.equal(await grants.enable({kind: 'media', action, limitCents: 33}), true);
  const first = grants.reserve('media', ['a', 'b'], 11, turn);
  assert.throws(() => grants.reserve('media', ['b'], 11, turn), /bereits/);
  const second = grants.reserve('media', ['c'], 11, turn);
  assert.throws(() => grants.reserve('media', ['d'], 7, turn), /Medienbudget/);
  assert.equal(first.begin(0), key);
  first.finish(true);
  assert.throws(() => second.begin(0));
  second.finish();
  assert.deepEqual(grants.status().media, {enabled: true, remaining: 22, needsDecision: true});
  assert.throws(() => grants.reserve('media', ['d'], 7, turn), /neue Entscheidung/);
  await grants.enable({kind: 'media', action: randomUUID(), limitCents: 11});
  assert.throws(() => grants.reserve('media', ['a'], 11, turn), /bereits/);
  const recovered = grants.reserve('media', ['b'], 11, turn);
  assert.equal(recovered.begin(0), key);
  recovered.finish();
  assert.deepEqual(grants.status().media, {enabled: true, remaining: 0, needsDecision: true});
});

test('revocation cancels an outstanding native reply, in-flight grants and the old session', async () => {
  let reply;
  const session = new AbortController();
  const grants = createAutomationGrants({connectionId: 'session', signal: session.signal,
    approval: {confirm: () => new Promise(resolve => { reply = resolve; })}});
  const media = grants.enable({kind: 'media', action, limitCents: 100});
  assert.throws(() => grants.reserve('media', ['image'], 7, turn), /noch geprüft/);
  grants.revoke('media');
  reply(key);
  assert.equal(await media, false);
  const search = grants.enable({kind: 'search', action});
  reply(true);
  assert.equal(await search, true);
  const request = grants.reserve('search', ['question'], 1, turn);
  session.abort();
  assert.equal(request.signal.aborted, true);
  assert.throws(() => request.begin(0));
  request.finish();
  assert.equal(grants.status().search.enabled, false);
  assert.equal(await grants.enable({kind: 'search', action: randomUUID()}), false);
});
