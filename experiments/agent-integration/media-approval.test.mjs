import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {PassThrough} from 'node:stream';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {createTeacherApprovalPipe} from '../../prototypes/surface-shell-a-b/ai-settings-extension.mjs';
import {createLiveTurn} from './live-turn.mjs';
import {approveMedia} from './media-approval.mjs';

const syntheticKey = 'sk-synthetic_native_media_test_key';
const image = {kind: 'image', size: '1536x1024', prompt: 'Ein Blatt.\nSchatten links.'};
const speech = {kind: 'speech', voice: 'marin', segments: ['  Erster Abschnitt.\nMit Zeilenumbruch.', 'Zweiter Abschnitt.']};
const hash = (turnId, media) => createHash('sha256').update(JSON.stringify(['media-v1', turnId, media])).digest('hex');

function start(approval, request, checkAccess = async () => true, previousUncertainCents) {
  const turn = createLiveTurn(randomUUID(), 'Synthetischer Auftrag', []);
  const result = approveMedia({approval, turnId: turn.id, signal: turn.signal, liveTurn: turn, request, checkAccess, previousUncertainCents});
  async function proposal() {
    await new Promise(resolve => setImmediate(resolve));
    const pending = turn.snapshot(turn.conversationId).pending;
    assert.equal(pending?.kind, 'approval');
    assert.equal(turn.snapshot(randomUUID()).pending, undefined);
    return pending;
  }
  return {turn, result, proposal};
}

test('one speech approval shows every exact passage and reserves an estimate for the whole batch', async () => {
  const acceptedId = randomUUID();
  let called = 0;
  let expectedDigest;
  const approval = {confirm(action, digest, signal, protocol) {
    called++;
    assert.equal(action, acceptedId);
    assert.equal(protocol, 'media-v1');
    assert.equal(digest, expectedDigest);
    assert.equal(signal.aborted, false);
    return syntheticKey;
  }};
  const {turn, result, proposal} = start(approval, speech, undefined, 44);
  const pending = await proposal();
  assert.deepEqual(pending.media.segments, speech.segments);
  assert.equal(pending.media.estimatedCents, 22);
  assert.equal(pending.media.previousUncertainCents, 44);
  expectedDigest = hash(turn.id, pending.media);
  assert.notEqual(expectedDigest, hash(randomUUID(), pending.media));
  assert.notEqual(expectedDigest, hash(turn.id, {...pending.media, segments: [...speech.segments].reverse()}));
  assert.notEqual(expectedDigest, hash(turn.id, {...pending.media, estimatedCents: 21}));
  assert.notEqual(expectedDigest, hash(turn.id, {...pending.media, previousUncertainCents: 0}));
  assert.equal(turn.answer(pending.id, {mediaAction: acceptedId}), true);
  assert.equal(turn.answer(pending.id, {mediaAction: acceptedId}), false);
  assert.deepEqual(await result, {apiKey: syntheticKey, maximumUsd: 0.22});
  assert.equal(called, 1);
});

test('wrong question, plain HTTP approval, denial and malformed action cannot open the pipe', async () => {
  for (const forged of [true, false, {mediaAction: 'yes'}, {apiKey: syntheticKey}]) {
    const {turn, result, proposal} = start({confirm() { assert.fail('Unexpected native call'); }}, image);
    const pending = await proposal();
    assert.equal(turn.answer(randomUUID(), {mediaAction: randomUUID()}), false);
    assert.equal(turn.answer(pending.id, forged), true);
    await assert.rejects(result, /nicht freigegeben/);
  }
});

test('an aborted or stale turn cannot use a later native reply', async () => {
  for (const expire of ['before', 'after', 'cancel']) {
    let current = true;
    const {turn, result, proposal} = start({confirm() {
      assert.notEqual(expire, 'before');
      if (expire === 'cancel') turn.stop();
      else current = false;
      return syntheticKey;
    }}, image, async () => current);
    const pending = await proposal();
    if (expire === 'before') current = false;
    turn.answer(pending.id, {mediaAction: randomUUID()});
    await assert.rejects(result, /Medienzugang ist abgelaufen/);
  }
});

test('requests beyond hard batch and display boundaries fail before asking', async () => {
  for (const request of [{...image, size:'1024x768'}, {...image, prompt:'x'.repeat(1801)}, {...image, prompt:'Text \u202e verändert'},
    {...image, prompt:'\ud800'}, {...speech, segments:Array(7).fill('Segment')}, {...speech, segments:['x'.repeat(501)]},
    {...speech, segments:Array(4).fill('x'.repeat(500))}]) {
    const {result} = start({confirm() { assert.fail('Unexpected native call'); }}, request);
    await assert.rejects(result, /Medienanfrage ist ungültig/);
  }
});

test('private process pipe requires a matching challenge and credential, then rejects replay', {timeout: 10000}, async t => {
  // Synthetic native peer on anonymous process pipes. No keychain account or network.
  for (const mode of ['valid', 'stale', 'yes']) {
    const output = new PassThrough();
    const lateInput = new PassThrough();
    const approval = createTeacherApprovalPipe(lateInput, output, 700);
    const {turn, result, proposal} = start(approval, image);
    const pending = await proposal();
    const action = randomUUID();
    const digest = hash(turn.id, pending.media);
    const relay = spawn(process.execPath, ['--input-type=module', '-e', `
      import {createInterface} from 'node:readline';
      const [mode, expectedAction, expectedDigest, key] = process.argv.slice(1);
      createInterface({input:process.stdin}).on('line', line => {
        const [tag, challenge, action, digest, protocol, ...extra] = line.split(' ');
        if (tag !== 'TAFELRAUM_AI_CHECK' || action !== expectedAction
          || digest !== expectedDigest || protocol !== 'media-v1' || extra.length) process.exit(2);
        const reply = (id, value) => console.log('TAFELRAUM_AI_REPLY', id, value);
        if (mode === 'stale') reply(crypto.randomUUID(), 'key ' + key);
        else if (mode === 'yes') reply(challenge, 'yes');
        else {
          reply(challenge, 'approved');
          reply(challenge, 'key ' + key);
          reply(challenge, 'key ' + key);
        }
      });
    `, '--', mode, action, digest, syntheticKey], {stdio: ['pipe', 'pipe', 'inherit']});
    const closed = once(relay, 'close');
    t.after(() => relay.kill());
    output.pipe(relay.stdin);
    relay.stdout.pipe(lateInput);
    turn.answer(pending.id, {mediaAction: action});
    if (mode === 'valid') assert.deepEqual(await result, {apiKey: syntheticKey, maximumUsd: 0.07});
    else await assert.rejects(result, /native Medienfreigabe/);
    assert.equal(approval.confirm(action, digest, turn.signal, 'media-v1'), false);
    approval.close();
    output.end();
    assert.equal((await closed)[0], 0);
  }
});


test('only a timely media acknowledgement opens the separate deadline', {timeout: 5000}, async t => {
  const cases = [
    {name: 'credential after the click window', wait: 180, acknowledge: true, expected: syntheticKey},
    {name: 'credential without acknowledgement', expected: false},
    {name: 'late acknowledgement', before: 180, acknowledge: true, expected: false},
    {name: 'late credential', wait: 520, acknowledge: true, expected: false},
    {name: 'aborted while waiting for Keychain', acknowledge: true, cancel: true, expected: false},
    {name: 'wrong acknowledgement challenge', acknowledge: true, wrongChallenge: true, expected: false},
    {name: 'duplicate acknowledgement', acknowledge: true, duplicate: true, expected: false},
    {name: 'sentence check retains its deadline', protocol: 'tafelraum-v1', wait: 180, acknowledge: true, expected: false},
  ];
  for (const scenario of cases) {
    await t.test(scenario.name, async () => {
      const input = new PassThrough();
      const output = new PassThrough();
      const pipe = createTeacherApprovalPipe(input, output, 120, 450);
      const controller = new AbortController();
      try {
        const challengeLine = once(output, 'data');
        const action = randomUUID();
        const digest = '0'.repeat(64);
        const protocol = scenario.protocol ?? 'media-v1';
        const result = pipe.confirm(action, digest, controller.signal, protocol);
        const [bytes] = await challengeLine;
        const [, challenge] = bytes.toString().split(' ');
        const reply = (value, id = challenge) => input.write('TAFELRAUM_AI_REPLY ' + id + ' ' + value + '\n');
        if (scenario.before) await delay(scenario.before);
        if (scenario.acknowledge) reply('approved', scenario.wrongChallenge ? randomUUID() : challenge);
        if (scenario.duplicate) reply('approved');
        if (scenario.cancel) controller.abort();
        if (scenario.wait) await delay(scenario.wait);
        reply('key ' + syntheticKey);
        assert.equal(await result, scenario.expected);
        assert.equal(pipe.confirm(action, digest, controller.signal, protocol), false);
      } finally {
        pipe.close();
      }
    });
  }
});
