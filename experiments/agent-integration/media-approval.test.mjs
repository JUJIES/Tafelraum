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
const speech = {kind: 'speech', voice: 'marin', direction: 'Calm and deliberate', segments: ['  Erster Abschnitt.\nMit Zeilenumbruch.', 'Zweiter Abschnitt.']};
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
  assert.equal(pending.media.direction, speech.direction);
  assert.equal(pending.media.estimatedCents, 26);
  assert.equal(pending.media.previousUncertainCents, 44);
  expectedDigest = hash(turn.id, pending.media);
  assert.notEqual(expectedDigest, hash(randomUUID(), pending.media));
  assert.notEqual(expectedDigest, hash(turn.id, {...pending.media, segments: [...speech.segments].reverse()}));
  assert.notEqual(expectedDigest, hash(turn.id, {...pending.media, estimatedCents: 21}));
  assert.notEqual(expectedDigest, hash(turn.id, {...pending.media, previousUncertainCents: 0}));
  assert.equal(turn.answer(pending.id, {mediaAction: acceptedId}), true);
  assert.equal(turn.answer(pending.id, {mediaAction: acceptedId}), false);
  assert.deepEqual(await result, {apiKey: syntheticKey, maximumUsd: 0.26});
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
    const {turn, result, proposal} = start(approval, speech);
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
    if (mode === 'valid') assert.deepEqual(await result, {apiKey: syntheticKey, maximumUsd: 0.26});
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

test('the private media lock aborts manual and automatic approvals before acknowledgement', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const pipe = createTeacherApprovalPipe(input, output);
  const traffic = [];
  output.on('data', bytes => traffic.push(bytes.toString().trimEnd()));
  const digest = '0'.repeat(64);
  const request = protocol => pipe.confirm(randomUUID(), digest, undefined, protocol);
  const challenge = () => traffic.at(-1).split(' ')[1];
  const control = (type, generation) => input.write(`TAFELRAUM_AI_MEDIA_${type} ${generation}\n`);
  const reply = (id, value) => input.write(`TAFELRAUM_AI_REPLY ${id} ${value}\n`);
  try {
    const manualSignal = pipe.mediaSignal();
    const automatic = request('media-v1');
    const automaticId = challenge();
    reply(automaticId, 'approved');
    const manual = request('media-v1');
    const manualId = challenge();
    const search = request('search-v1');
    const searchId = challenge();
    let revoked = 0;
    const unsubscribe = pipe.onMediaRevoke(() => {
      assert.equal(manualSignal.aborted, true);
      assert.equal(request('media-v1'), false);
      assert.ok(!traffic.some(line => line.startsWith('TAFELRAUM_AI_MEDIA_LOCKED')));
      revoked++;
    });
    const unregister = pipe.onMediaRevoke(() => assert.fail('Unsubscribed callback'));
    unregister();

    control('LOCK', 1);
    assert.equal(revoked, 1);
    assert.equal(traffic.at(-1), 'TAFELRAUM_AI_MEDIA_LOCKED 1');
    reply(automaticId, 'key ' + syntheticKey);
    reply(manualId, 'approved');
    reply(manualId, 'key ' + syntheticKey);
    assert.deepEqual(await Promise.all([automatic, manual]), [false, false]);
    reply(searchId, 'yes');
    assert.equal(await search, true);

    control('UNLOCK', 2);
    assert.equal(pipe.mediaSignal().aborted, true);
    assert.equal(request('media-v1'), false);
    control('UNLOCK', 1);
    const freshSignal = pipe.mediaSignal();
    assert.ok(!freshSignal.aborted);
    control('UNLOCK', 1);
    control('LOCK', 1);
    assert.equal(pipe.mediaSignal(), freshSignal);

    const fresh = request('media-v1');
    const freshId = challenge();
    reply(freshId, 'approved');
    reply(freshId, 'key ' + syntheticKey);
    assert.equal(await fresh, syntheticKey);

    unsubscribe();
    const onClose = pipe.onMediaRevoke(() => revoked++);
    pipe.close();
    onClose();
    assert.equal(freshSignal.aborted, true);
    assert.equal(revoked, 2);
    assert.equal(request('media-v1'), false);
  } finally {
    pipe.close();
  }
});

test('a failed revocation callback prevents the native lock acknowledgement', () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const pipe = createTeacherApprovalPipe(input, output);
  const traffic = [];
  output.on('data', bytes => traffic.push(bytes.toString()));
  let called = false;
  pipe.onMediaRevoke(() => { throw Error('Synthetic callback failure'); });
  pipe.onMediaRevoke(() => { called = true; });
  try {
    input.write('TAFELRAUM_AI_MEDIA_LOCK 1\n');
    assert.equal(called, true);
    assert.equal(pipe.mediaSignal().aborted, true);
    assert.deepEqual(traffic, []);
  } finally {
    pipe.close();
  }
});

test('image gestures authorize the exact reference digest without a key', async () => {
  for (const allow of [true, false]) {
    const input = new PassThrough();
    const output = new PassThrough();
    const pipe = createTeacherApprovalPipe(input, output);
    try {
      const references = [{path: 'reference.png', sha256: 'a'.repeat(64)}];
      const {turn, result, proposal} = start(pipe, {...image, references});
      const {id, media} = await proposal();
      assert.deepEqual(media.references, references);
      const action = randomUUID();
      const challenge = once(output, 'data');
      turn.answer(id, {mediaAction: action});
      const [bytes] = await challenge;
      const [, nonce, seen, digest, protocol] = bytes.toString().trim().split(' ');
      assert.equal(seen, action);
      assert.equal(protocol, 'image-v1');
      assert.equal(digest, createHash('sha256').update(JSON.stringify([protocol, turn.id, media])).digest('hex'));
      input.write('TAFELRAUM_AI_REPLY ' + nonce + ' ' + (allow ? 'yes' : 'key ' + syntheticKey) + '\n');
      if (allow) assert.deepEqual(await result, {});
      else await assert.rejects(result, /Medienfreigabe/);
    } finally { pipe.close(); }
  }
});

test('manual dialogue approval binds the audio handoff and every voice to one request', async () => {
  const request = {...speech, dialogue: true, segments: ['Hello?', {voice: 'cedar', text: 'Hmm, yes.'}]};
  let bound;
  const {turn, proposal, result} = start({confirm(_id, digest) { bound = digest; return syntheticKey; }}, request);
  const {id, media} = await proposal();
  assert.equal(media.dialogue, true);
  assert.deepEqual(media.segments, request.segments);
  turn.answer(id, {mediaAction: randomUUID()});
  assert.equal((await result).maximumUsd, media.estimatedCents / 100);
  assert.equal(bound, hash(turn.id, media));
  assert.notEqual(bound, hash(turn.id, {...media, dialogue: false}));
});

test('dialogue approval signs the exact combined notes per speaker, including default-voice strings', async () => {
  const request = {...speech, dialogue: true, direction: 'On the phone', profiles: {marin: 'Warm'},
    segments: ['Still there?', {voice: 'cedar', text: 'Yes.', direction: 'Relieved'}]};
  let bound;
  const {turn, proposal, result} = start({confirm(_id, digest) { bound = digest; return syntheticKey; }}, request);
  const {id, media} = await proposal();
  assert.equal(media.direction, undefined);
  assert.deepEqual(media.segments, [
    {voice: 'marin', text: 'Still there?', direction: 'Scene: On the phone\nSpeaker: Warm'},
    {voice: 'cedar', text: 'Yes.', direction: 'Scene: On the phone\nTurn: Relieved'},
  ]);
  turn.answer(id, {mediaAction: randomUUID()});
  await result;
  assert.equal(bound, hash(turn.id, media));
  assert.notEqual(bound, hash(turn.id, {...media, segments: request.segments}));
});

test('Live consent binds text context and duration-based estimates before dispatch', async () => {
  const request = {...speech, voice:'halo', dialogue:true, segments:['When?', {voice:'vesper', text:'Ten forty.'}]};
  let bound;
  const {turn, proposal, result} = start({confirm(_id, digest) { bound = digest; return syntheticKey; }}, request);
  const {id, media} = await proposal();
  assert.equal(media.dialogueContext, 'text');
  assert.equal(media.estimatedCents, 16);
  turn.answer(id, {mediaAction: randomUUID()});
  assert.equal((await result).maximumUsd, 0.16);
  assert.equal(bound, hash(turn.id, media));
  assert.notEqual(bound, hash(turn.id, {...media, dialogueContext: undefined}));
});
