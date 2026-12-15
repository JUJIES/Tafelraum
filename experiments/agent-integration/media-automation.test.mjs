import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {automationScope, createAutomationGrants} from './automation-grants.mjs';

const key = 'sk-' + randomUUID();
const turn = new AbortController().signal;
const action = randomUUID();

test('native approval binds the session, separate session capabilities', async () => {
  const seen = [];
  const grants = createAutomationGrants({connectionId: 'session', approval: {
    confirm(id, digest, signal, protocol) {
      seen.push([id, digest, protocol]);
      if (id !== action || signal.aborted) return false;
      return protocol === 'media-v1' ? key : true;
    },
  }});
  assert.equal(await grants.enable({kind: 'media', action: true}), false);
  assert.deepEqual(seen, []);
  assert.equal(await grants.enable({kind: 'media', action}), true);
  assert.equal(await grants.enable({kind: 'search', action: randomUUID()}), false);
  assert.equal(await grants.enable({kind: 'search', action}), true);
  const digest = kind => createHash('sha256')
    .update(automationScope(kind, 'session')).digest('hex');
  assert.deepEqual(seen.map(([, hash, protocol]) => [hash, protocol]),
    [[digest('media'), 'media-v1'], [digest('search'), 'search-v1'], [digest('search'), 'search-v1']]);
  assert.deepEqual(grants.status(), {
    media: {enabled: true, needsDecision: false},
    search: {enabled: true},
  });
  assert.doesNotMatch(JSON.stringify(grants.status()), /sk-/);
  assert.equal(grants.allowsSearch(), true);
});

test('overlapping media requests deduplicate and a doubtful send pauses the grant', async () => {
  let stopped = 0;
  const grants = createAutomationGrants({connectionId: 'session', approval: {confirm: () => key},
    onMediaUncertain: () => stopped++});
  assert.equal(await grants.enable({kind: 'media', action}), true);
  const first = grants.reserveMedia(['a', 'b'], turn);
  assert.throws(() => grants.reserveMedia(['b'], turn), /bereits/);
  const second = grants.reserveMedia(['c'], turn);
  assert.equal(first.begin(0), key);
  first.finish(true);
  assert.equal(stopped, 1);
  assert.throws(() => second.begin(0));
  second.finish();
  assert.deepEqual(grants.status().media, {enabled: true, needsDecision: true});
  assert.throws(() => grants.reserveMedia(['d'], turn), /neue Entscheidung/);
  await grants.enable({kind: 'media', action: randomUUID()});
  assert.throws(() => grants.reserveMedia(['a'], turn), /bereits/);
  const recovered = grants.reserveMedia(['b'], turn);
  assert.equal(recovered.begin(0), key);
  recovered.finish();
  assert.deepEqual(grants.status().media, {enabled: true, needsDecision: false});
});

test('revocation cancels an outstanding native reply, in-flight grants and the old session', async () => {
  let reply;
  const session = new AbortController();
  const grants = createAutomationGrants({connectionId: 'session', signal: session.signal,
    approval: {confirm: () => new Promise(resolve => { reply = resolve; })}});
  const media = grants.enable({kind: 'media', action});
  assert.throws(() => grants.reserveMedia(['image'], turn), /noch geprüft/);
  grants.revoke('media');
  reply(key);
  assert.equal(await media, false);
  const search = grants.enable({kind: 'search', action});
  reply(true);
  assert.equal(await search, true);
  const request = grants.requestSignal('search', turn);
  session.abort();
  assert.equal(request.aborted, true);
  assert.equal(grants.status().search.enabled, false);
  assert.equal(await grants.enable({kind: 'search', action: randomUUID()}), false);
});
