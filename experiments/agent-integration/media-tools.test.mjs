import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp, mkdir, readFile, realpath, rename, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createPoll} from './test-support/poll.mjs';
import {createLiveTurn} from './live-turn.mjs';
import {createAutomationGrants} from './automation-grants.mjs';
import {createMediaTurn, generatedMediaFile, mediaTools, previewMedia} from './media-tools.mjs';
import {withStudioTools} from './studio.mjs';
import {png} from './media-png-fixture.mjs';
import {personalMedia} from './personal-media.mjs';
import {bindMaterialDirectory, publishMediaFile} from './workspace-material.mjs';

const speech = {voice: 'cedar', segments: ['Eins', 'Zwei', 'Drei']};
const image = {size: '1024x1024', prompt: 'Ein Blatt'};
const wav = Buffer.alloc(480, 1);
const audio = {wav, durationMs: 10, transcriptCheck: 'match'};

// Check immediately, then keep the original 100 intervals for the approval.
const until = createPoll({attempts: 101, intervalMs: 10});
const waitForApproval = turn => until('media approval', () => turn.snapshot(turn.conversationId).pending);

async function fixture(t, overrides = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'media-turn-')));
  t.after(() => rm(root, {recursive: true, force: true}));
  const workspace = join(root, 'scratch');
  const staging = join(root, 'staging');
  await Promise.all([mkdir(workspace), mkdir(staging)]);
  const previews = new Map();
  const events = [];
  const liveTurn = createLiveTurn(randomUUID(), 'Test', []);
  const call = createMediaTurn({workspace, staging, previews, liveTurn, checkAccess: async () => true,
    recordEffect: async effect => events.push(effect), ...overrides});
  return {workspace, staging, previews, events, liveTurn,
    retake: args => call('retake_dialogue_line', args, liveTurn.signal),
    call: (args = speech) => call(args?.prompt !== undefined ? 'generate_image' : 'synthesize_speech', args, liveTurn.signal)};
}

test('validation, denial and a missing pending receipt prevent dispatch', async t => {
  let approvals = 0;
  let sends = 0;
  const media = {async approve() { approvals++; return {maximumUsd: 0.33, send() { sends++; }}; }};
  const f = await fixture(t, {media, recordEffect: async () => { throw Error('offline'); }});
  for (const invalid of [{...speech, url: 'invalid'}, {...speech, segments: ['\u202eTest']},
    {...speech, segments: ['x'.repeat(501)]}, {...speech, segments: Array(7).fill('test')}, {...speech, voice: 'custom'}]) {
    await assert.rejects(f.call(invalid), /Format/);
  }
  assert.equal(approvals, 0);
  await assert.rejects(f.call(), /offline/);
  assert.equal(sends, 0);
  const denied = await fixture(t, {media: {async approve() { throw Error('private transport details'); }}});
  await assert.rejects(denied.call(), error => !error.message.includes('private') && /Nichts gesendet/.test(error.message));
  assert.deepEqual(denied.events, []);
});

test('a failed next receipt still reports the completed speech segment without sending another', async t => {
  const send = t.mock.fn(async () => audio);
  const receipts = [];
  const f = await fixture(t, {
    media: {async approve() { return {maximumUsd: 0.33, send}; }},
    recordEffect: async effect => {
      if (effect.index === 1 && effect.status === 'pending') throw Error('private storage path');
      receipts.push(effect);
    },
  });
  await assert.rejects(f.call(), error => {
    const file = f.previews.get(receipts[0].id);
    assert.match(error.message, /1 von 3 Dateien bestätigt/);
    assert.ok(error.message.includes('1=' + file.path));
    assert.doesNotMatch(error.message, /private storage path|Kosten.*unklar/);
    return true;
  });
  assert.equal(send.mock.callCount(), 1);
  assert.deepEqual(receipts.map(effect => effect.status), ['pending', 'confirmed']);
  assert.deepEqual(await readFile(join(f.workspace, f.previews.get(receipts[0].id).path)), wav);
});

test('one failure ends the batch, preserves confirmed output and cannot replay or leak a provider error', async t => {
  const sends = [];
  const f = await fixture(t, {media: {async approve() {
    return {maximumUsd: 0.33, async send(index) {
      assert.equal(f.events.at(-1).status, 'pending');
      sends.push(index);
      if (index > 0) throw Error('private provider error');
      return audio;
    }};
  }}});
  const overlapping = await Promise.allSettled([f.call(), f.call()]);
  assert.ok(overlapping.every(result => result.status === 'rejected'));
  const failures = overlapping.map(result => result.reason.message);
  assert.equal(failures.filter(message => /Nicht wiederholen/.test(message)).length, 1);
  assert.equal(failures.filter(message => /1 von 3/.test(message) && !message.includes('private')).length, 1);
  await assert.rejects(f.call(), /Nicht wiederholen/);
  assert.deepEqual(sends, [0, 1]);
  assert.deepEqual(f.events.map(event => event.status), ['pending', 'confirmed', 'pending', 'uncertain']);
  assert.equal(f.events[0].id, f.events[1].id);
  const prior = [f.events[1], f.events[3]];
  const estimates = [];
  const retry = {async approve({previousUncertainCents}) {
    estimates.push(previousUncertainCents);
    throw Error('declined');
  }};
  for (const request of [speech, {...speech, voice: 'marin'}]) {
    const fresh = await fixture(t, {media: retry, prior});
    await assert.rejects(fresh.call(request), /Nichts gesendet/);
  }
  assert.deepEqual(estimates, [11, 0]);
  const current = {...f, agent: {workspace: f.workspace}};
  const id = f.events[0].id;
  assert.equal((await previewMedia(current, id)).data, wav.toString('base64'));
  const path = join(f.workspace, f.previews.get(id).path);
  await writeFile(path, Buffer.alloc(wav.length, 2));
  assert.equal(await previewMedia(current, id), undefined);
  await rm(path);
  await symlink(join(f.staging, 'missing'), path);
  await assert.rejects(previewMedia(current, id));
});

test('revocation or an exchanged scratch directory prevents publication and remaining sends', async t => {
  for (const mode of ['stop', 'swap', 'revoke']) {
    let allowed = true;
    const f = await fixture(t, {checkAccess: async () => allowed, media: {async approve() {
      return {maximumUsd: 0.33, async send() {
        if (mode === 'stop') f.liveTurn.stop();
        if (mode === 'revoke') allowed = false;
        if (mode === 'swap') {
          await rename(f.workspace, f.workspace + '-old');
          await mkdir(f.workspace);
        }
        return audio;
      }};
    }}});
    await assert.rejects(f.call(), /unklar/);
    assert.equal(f.previews.size, 0);
    assert.deepEqual(f.events.map(event => event.status), ['pending', 'uncertain']);
  }
});

test('only an unchanged generated file can be imported after separate target confirmation', async t => {
  const f = await fixture(t, {media: {async approve() {
    return {maximumUsd: 0.33, send: async () => audio};
  }}});
  const {files} = await f.call();
  const current = {...f, agent: {workspace: f.workspace}};
  const lesson = {id: 'target', title: 'Test'};
  const imported = [];
  let approved = false;
  const studio = withStudioTools({}, {
    targetId: lesson.id, context: async () => ({...lesson, ready: true}),
    archiveCommand: async () => ({lesson}),
    async importContextFile(id, file) {
      imported.push([id, file.name, file.data]);
      return {lesson, persisted: true, verified: true};
    },
  }, undefined, f.workspace, undefined, {
    personal: true, generatedMedia: path => generatedMediaFile(current, path),
    liveTurn: {ask: async () => approved},
  });
  const submit = path => studio.call('archive_request', {action: 'import_media',
    optionsJson: JSON.stringify({lesson: lesson.id, name: 'Richtung', path})}, f.liveTurn.signal);
  await assert.rejects(submit('../other.wav'), /unveränderte/);
  await submit(files[0].path);
  assert.deepEqual(imported, []);
  approved = true;
  await submit(files[0].path);
  assert.deepEqual(imported, [[lesson.id, 'Richtung.wav', wav.toString('base64')]]);
  await writeFile(join(f.workspace, files[0].path), 'changed');
  await assert.rejects(submit(files[0].path), /unveränderte/);
  assert.equal(imported.length, 1);
});

test('atomic publication cannot overwrite an existing file or follow a substituted link', async t => {
  const {workspace, staging, liveTurn} = await fixture(t);
  const name = 'media-' + randomUUID() + '.png';
  const target = join(workspace, name);
  const original = join(staging, name);
  const checkWorkspace = await bindMaterialDirectory(workspace);
  const publish = () => publishMediaFile(staging, name, workspace, checkWorkspace, liveTurn.signal);
  await writeFile(original, 'complete');
  await writeFile(target, 'existing');
  await assert.rejects(publish());
  assert.equal(await readFile(target, 'utf8'), 'existing');
  await rm(target);
  await symlink(original, target);
  await assert.rejects(publish());
  await rm(target);
  await publish();
  assert.equal(await readFile(target, 'utf8'), 'complete');
  await assert.rejects(readFile(original), {code: 'ENOENT'});
});

test('personal provider keeps the native secret out of receipts, previews, tool errors and model output', async t => {
  const key = 'sk-' + randomUUID();
  let sent = 0;
  const f = await fixture(t, {media: personalMedia({async confirm(_id, _digest, _signal, protocol) {
    assert.equal(protocol, 'image-v1');
    return true;
  }}, async options => {
    sent++;
    assert.ok(!('apiKey' in options));
    throw Error(key);
  })});
  const pending = f.call(image);
  t.after(() => f.liveTurn.stop());
  const proposal = await waitForApproval(f.liveTurn);
  assert.equal(proposal.media.prompt, image.prompt);
  assert.equal(sent, 0);
  f.liveTurn.answer(proposal.id, {mediaAction: randomUUID()});
  await assert.rejects(pending, error => !error.message.includes(key) && /unklar/.test(error.message));
  assert.equal(sent, 1);
  assert.equal(JSON.stringify(f.events).includes(key), false);
  assert.equal(f.previews.size, 0);
});

test('automatic media supports different charges across turns and deduplicates speech segments', async t => {
  const sent = [];
  const key = 'sk-' + randomUUID();
  let approvals = 0;
  const automation = createAutomationGrants({connectionId: 'session', approval: {confirm() { approvals++; return key; }}});
  await automation.enable({kind: 'media', action: randomUUID()});
  const media = {
    async approve({request, reservation}) {
      assert(reservation);
      return {send(index) {
        assert.equal(reservation.begin(index), key);
        sent.push(request.segments[index]);
        return audio;
      }};
    },
  };
  const f = await fixture(t, {media, automation});
  const batch = (...segments) => ({...speech, segments});
  await f.call(batch('Erster Abschnitt'));
  await f.call(batch('Zweiter Abschnitt'));
  const other = await fixture(t, {media, automation});
  await assert.rejects(other.call(batch('  erster   Abschnitt ')), /bereits/);
  assert.equal((await other.call(batch('Dritter Abschnitt', 'Vierter Abschnitt'))).files.length, 2);
  assert.equal(approvals, 1);
  assert.deepEqual(sent, ['Erster Abschnitt', 'Zweiter Abschnitt', 'Dritter Abschnitt', 'Vierter Abschnitt']);
  assert.deepEqual(automation.status().media, {enabled: true, needsDecision: false});
  assert.equal(f.liveTurn.snapshot(f.liveTurn.conversationId).pending, undefined);
});

test('automatic personal image keeps a rejected delivery charged and out of later attempts', async t => {
  const key = 'sk-' + randomUUID();
  const approval = {confirm: () => key};
  const automation = createAutomationGrants({connectionId: 'session', approval});
  await automation.enable({kind: 'media', action: randomUUID()});
  const provider = t.mock.fn(async options => {
    assert.ok(!('apiKey' in options));
    throw Error(key);
  });
  const f = await fixture(t, {media: personalMedia(approval, provider), automation});
  await assert.rejects(f.call(image), error => !error.message.includes(key) && /unklar/.test(error.message));
  await assert.rejects(f.call(), /neue Entscheidung/);
  assert.equal(provider.mock.callCount(), 1);
  assert.deepEqual(automation.status().media, {enabled: true, needsDecision: true});
  assert.deepEqual(f.events.map(effect => effect.status), ['pending', 'uncertain']);
  assert.doesNotMatch(JSON.stringify(f.events), /sk-/);
});

test('locking media dismisses only its open approval and releases the turn for another question', async t => {
  const native = new AbortController();
  const confirm = t.mock.fn(() => true);
  const provider = t.mock.fn();
  const f = await fixture(t, {media: personalMedia({confirm, mediaSignal: () => native.signal}, provider)});
  t.after(() => f.liveTurn.stop());
  const rejected = assert.rejects(f.call(image), /Nichts gesendet/);
  const snapshot = () => f.liveTurn.snapshot(f.liveTurn.conversationId);
  const pending = await waitForApproval(f.liveTurn);
  assert.equal(pending.media.kind, 'image');
  native.abort();
  assert.equal(snapshot().pending, undefined);
  await rejected;
  const next = f.liveTurn.ask({kind: 'approval', text: 'Speichern?'});
  assert.equal(f.liveTurn.answer(pending.id, {mediaAction: randomUUID()}), false);
  assert.equal(f.liveTurn.answer(snapshot().pending.id, true), true);
  assert.equal(await next, true);
  assert.equal(confirm.mock.callCount(), 0);
  assert.equal(provider.mock.callCount(), 0);
  assert.deepEqual(f.events, []);
});

test('revoking between the pending receipt and send prevents provider access', async t => {
  const key = 'sk-' + randomUUID();
  const approval = {confirm: () => key};
  const automation = createAutomationGrants({connectionId: 'session', approval});
  await automation.enable({kind: 'media', action: randomUUID()});
  const provider = t.mock.method(globalThis, 'fetch', async () => assert.fail('Unexpected provider request'));
  const f = await fixture(t, {media: personalMedia(approval), automation,
    recordEffect: async effect => { if (effect.status === 'pending') automation.revoke('media'); }});
  await assert.rejects(f.call(image), /Kein weiterer Versand/);
  assert.equal(provider.mock.callCount(), 0);
  assert.equal(f.previews.size, 0);
});

test('native key management revokes a manually approved credential before provider dispatch', async t => {
  const native = new AbortController();
  const approval = {confirm: () => 'sk-' + randomUUID(), mediaSignal: () => native.signal};
  const provider = t.mock.method(globalThis, 'fetch', async () => assert.fail('Unexpected provider request'));
  const f = await fixture(t, {media: personalMedia(approval),
    recordEffect: async effect => { if (effect.status === 'pending') native.abort(); }});
  const pending = f.call(speech);
  t.after(() => f.liveTurn.stop());
  const proposal = await waitForApproval(f.liveTurn);
  assert(proposal);
  f.liveTurn.answer(proposal.id, {mediaAction: randomUUID()});
  await assert.rejects(pending, /Kein weiterer Versand/);
  assert.equal(provider.mock.callCount(), 0);
});

test('cutout option reaches approval and provider, and an opaque file remains a confirmed result', async t => {
  let sent;
  const f = await fixture(t, {media: personalMedia({async confirm() { return true; }}, async options => {
    sent = options.request;
    return {png: png(), width: 1024, height: 1024, hasTransparentPixels: false};
  })});
  t.after(() => f.liveTurn.stop());
  await assert.rejects(f.call({...image, background: 'white'}), /Prüfe/);
  await assert.rejects(f.call({...image, background: 'transparent', quality: 'high'}), /Prüfe/);
  const pending = f.call({...image, background: 'transparent'});
  const proposal = await waitForApproval(f.liveTurn);
  assert.equal(proposal.media.background, 'transparent');
  assert.equal(sent, undefined);
  f.liveTurn.answer(proposal.id, {mediaAction: randomUUID()});
  const {files} = await pending;
  assert.equal(sent.background, 'transparent');
  assert.equal(files[0].hasTransparentPixels, false);
  assert.deepEqual(f.events.map(event => event.status), ['pending', 'confirmed']);
});

test('automatic speech reaches the personal provider without a second consent dialog', async t => {
  const automation = createAutomationGrants({connectionId: 'test', approval: {confirm: () => 'sk-' + randomUUID()}});
  assert.equal(await automation.enable({kind: 'media', action: randomUUID()}), true);
  const provider = personalMedia({confirm() { assert.fail('Unexpected manual consent'); }});
  const f = await fixture(t, {automation, media: {async approve(options) {
    const grant = await provider.approve(options);
    // Stop before network dispatch. The real provider has already resolved consent.
    return {...grant, send: () => audio};
  }}});
  f.liveTurn.ask = () => assert.fail('Unexpected prompt');
  assert.equal((await f.call()).files.length, speech.segments.length);
});

test('the actual voice and direction of each line determine replay protection', async t => {
  const {spokenLine, legacyVoices: voices} = await import('./media-approval.mjs');
  const {speechVoices} = await import('../../scripts/lesson-realtime.mjs');
  assert.deepEqual(voices, speechVoices);
  const automation = createAutomationGrants({connectionId: 'dialogue', approval: {confirm: () => 'sk-' + randomUUID()}});
  assert.equal(await automation.enable({kind: 'media', action: randomUUID()}), true);
  const lines = [];
  const f = await fixture(t, {automation, media: {async approve({request, reservation}) {
    return {send(index) {
      reservation.begin(index);
      lines.push(spokenLine(request, index));
      return audio;
    }};
  }}});
  const batch = {voice: 'ash', direction: 'Calm', segments: ['Six?', {text: 'Six?', voice: 'coral', direction: 'Surprised'}]};
  await f.call(batch);
  assert.deepEqual(lines, [{voice: 'ash', text: 'Six?', direction: 'Calm'}, batch.segments[1]]);
  await assert.rejects(f.call(batch), /reserviert/);
  await assert.rejects(f.call({...batch, segments: [{text: 'No', direction: 'x'.repeat(501)}]}), /Format/);
  assert.equal(lines.length, 2);
});

test('image approval binds reference bytes before editing and never requests a key', async t => {
  const bytes = png();
  const media = personalMedia({confirm(_id, _digest, _signal, protocol) {
    assert.equal(protocol, 'image-v1');
    return true;
  }}, async options => {
    assert.equal(options.references[0].url, 'data:image/png;base64,' + bytes.toString('base64'));
    return {png: bytes, width: 1024, height: 1024};
  });
  const f = await fixture(t, {media});
  const path = join(f.workspace, 'source.png');
  await writeFile(path, bytes);
  await assert.rejects(f.call({...image, references: ['../outside.png']}));
  const pending = f.call({...image, references: ['source.png']});
  const proposal = await waitForApproval(f.liveTurn);
  assert.equal(proposal.media.references[0].path, 'source.png');
  assert.equal(proposal.media.estimatedCents, undefined);
  await writeFile(path, 'changed');
  f.liveTurn.answer(proposal.id, {mediaAction: randomUUID()});
  assert.equal((await pending).files.length, 1);
});

test('one automatic dialogue hands off only previous PCM, preserves sessions and closes both voices', async t => {
  const sockets = [];
  const inputs = [];
  const requests = [];
  const takes = [];
  class DialogueSocket extends EventTarget {
    readyState = 1;
    constructor() {
      super();
      sockets.push(this);
      this.emit({type: 'session.created'});
    }
    emit(event) {
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', {data: JSON.stringify(event)})));
    }
    close() { this.readyState = 3; }
    send(data) {
      const msg = JSON.parse(data);
      if (msg.type === 'session.update') {
        this.voice = msg.session.audio.output.voice;
        this.emit({type: 'session.updated', session: msg.session});
      } else if (msg.type === 'conversation.item.create') {
        inputs.push(msg.item.content);
      } else {
        requests.push(msg);
        const id = String(requests.length);
        const pcm = Buffer.alloc(480, requests.length);
        takes.push(pcm);
        const binding = {response_id: id, item_id: id, output_index: 0, content_index: 0};
        const transcript = inputs.at(-1).at(-1).text.split('SCRIPT: ').at(-1);
        this.emit({type: 'response.created', response: {id}});
        this.emit({type: 'response.output_audio.delta', ...binding, delta: pcm.toString('base64')});
        this.emit({type: 'response.output_audio.done', ...binding});
        this.emit({type: 'response.done', response: {id, status: 'completed', audio: {output: {voice: this.voice}},
          output: [{id, type: 'message', role: 'assistant', content: [{type: 'output_audio', transcript}]}]}});
      }
    }
  }
  t.mock.method(globalThis, 'WebSocket', function() { return new DialogueSocket(); });
  const automation = createAutomationGrants({connectionId: 'dialogue', approval: {confirm: () => 'sk-' + randomUUID()}});
  await automation.enable({kind: 'media', action: randomUUID()});
  const f = await fixture(t, {automation, media: personalMedia({})});
  const batch = {dialogue: true, voice: 'marin', direction: 'At the market',
    profiles: {marin: 'Curious', cedar: 'Quiet'},
    segments: Array.from('abbababa', (role, i) =>
      ({text: 'Line ' + i, voice: role === 'a' ? 'marin' : 'cedar', direction: i ? 'Gentle' : 'a'.repeat(500)}))};
  for (const invalid of [
    {...batch, dialogue: false, segments: ['Solo']},
    ...[null, [], 'invalid', {ash: 'Unused'}, {custom: 'Unknown'}, {marin: ' '}, {marin: 'a'.repeat(501)},
      {marin: 'x\u202ey'}].map(profiles => ({...batch, profiles})),
    {...batch, dialogue: 'true'}, {...batch, segments: ['Solo']},
    {...batch, segments: [...batch.segments, 'Too many']}, {...batch, audio: 'external.wav'}]) {
    await assert.rejects(f.call(invalid), /Format/);
  }
  assert.equal(sockets.length, 0);
  const {files} = await f.call(batch);
  assert.equal(files.length, 8);
  assert.deepEqual(sockets.map(s => s.voice), ['marin', 'cedar']);
  assert.ok(sockets.every(s => s.readyState === 3));
  assert.equal(requests.length, 8);
  for (const [i, file] of files.entries()) {
    assert.equal(file.transcriptCheck, 'match');
    assert.deepEqual((await readFile(join(f.workspace, file.path))).subarray(44), takes[i]);
    assert.deepEqual(inputs[i], [
      ...(i && i !== 2 ? [{type: 'input_audio', audio: takes[i-1].toString('base64')}] : []),
      {type: 'input_text', text: (i && i !== 2 ? 'Partner (silent context only): Line ' + (i-1) + '\n' : '') + 'SCRIPT: Line ' + i},
    ]);
    assert.equal(requests[i].type, 'response.create');
    assert.equal(requests[i].response.conversation, undefined);
    const line = batch.segments[i];
    const expected = 'Scene: At the market\nSpeaker: ' + batch.profiles[line.voice] + '\nTurn: ' + line.direction;
    assert.ok(requests[i].response.instructions.endsWith(expected));
    assert.ok(!requests[i].response.instructions.includes(line.voice === 'marin' ? 'Quiet' : 'Curious'));
  }
  assert.equal(f.events.filter(e => e.status === 'confirmed').length, 8);
  await assert.rejects(f.call(batch), /reserviert/);
  assert.equal(sockets.length, 2);
  const args = {path: files[3].path, direction: 'A slower question'};
  for (const invalid of [{...args, path: 'other.wav'}, {...args, voice: 'ash'}, {...args, direction: ''}]) {
    await assert.rejects(f.retake(invalid), /Originaldatei/);
  }
  const other = await fixture(t, {automation, media: personalMedia({})});
  await assert.rejects(other.retake(args), /Originaldatei/);
  const retake = await f.retake(args);
  assert.equal(retake.files.length, 1);
  assert.notEqual(retake.files[0].path, args.path);
  assert.equal(sockets.length, 3);
  assert.equal(sockets[2].voice, 'marin');
  assert.equal(sockets[2].readyState, 3);
  assert.deepEqual(inputs.at(-1), inputs[3]);
  assert.ok(requests.at(-1).response.instructions.endsWith('Scene: At the market\nSpeaker: Curious\nTurn: A slower question'));
  await assert.rejects(f.retake(args), /reserviert/);
  await assert.rejects(f.retake({...args, path: retake.files[0].path}), /Originaldatei/);
  await writeFile(join(f.workspace, files[2].path), 'modified');
  await assert.rejects(f.retake({...args, direction: 'Again'}), /verändert/);
  assert.equal(requests.length, 9);
  await f.retake({...args, path: files[2].path});
  assert.deepEqual(inputs.at(-1), inputs[2]);
  assert.equal(requests.length, 10);
});

test('a dialogue retake never borrows a manual grant or accepts an independent take', async t => {
  let approvals = 0;
  const media = {async approve() {
    approvals++;
    return {maximumUsd: 0.5, send: async () => audio};
  }};
  const independent = await fixture(t, {media});
  const solo = await independent.call();
  await assert.rejects(independent.retake({path: solo.files[0].path, direction: 'Gentler'}), /Originaldatei/);
  const manual = await fixture(t, {media});
  const batch = await manual.call({dialogue: true, voice: 'marin', segments: ['Ready?', {voice: 'cedar', text: 'Yes.'}]});
  await assert.rejects(manual.retake({path: batch.files[1].path, direction: 'Gentler'}), /Medienautomatik/);
  assert.equal(approvals, 2);
});

test('image-only automation sends a native image without a key and leaves speech manual', async t => {
  const protocols = [];
  const approval = {confirm(_id, _hash, _signal, protocol) {
    protocols.push(protocol);
    return protocol === 'image-v1';
  }};
  const automation = createAutomationGrants({connectionId: 'session', approval});
  assert.equal(await automation.enable({kind: 'image', action: randomUUID()}), true);
  const provider = t.mock.fn(async () => ({png: png(), width: 1024, height: 1024, hasTransparentPixels: false}));
  const f = await fixture(t, {media: personalMedia(approval, provider), automation});
  t.after(() => f.liveTurn.stop());
  await f.call(image);
  assert.equal(provider.mock.callCount(), 1);
  await assert.rejects(f.call(image), /bereits/);
  const pending = f.call();
  const rejected = assert.rejects(pending, /nicht freigegeben/);
  const proposal = await waitForApproval(f.liveTurn);
  assert.equal(proposal.media.kind, 'speech');
  f.liveTurn.answer(proposal.id, {mediaAction: randomUUID()});
  await rejected;
  assert.deepEqual(protocols, ['image-v1', 'media-v1']);
  const reserved = automation.reserveMedia(['another'], f.liveTurn.signal, 'image');
  automation.revoke('media');
  assert.throws(() => reserved.begin(0));
});

test('empty image references are identical to omitted references through approval and deduplication', async t => {
  const schema = mediaTools.find(tool => tool.name === 'generate_image').inputSchema.properties.references;
  assert.equal(schema.minItems ?? 0, 0);
  const automation = createAutomationGrants({connectionId: 'session', approval: {confirm: () => true}});
  assert.equal(await automation.enable({kind: 'image', action: randomUUID()}), true);
  const provider = t.mock.fn(async () => ({png: png(), width: 1024, height: 1024, hasTransparentPixels: false}));
  const f = await fixture(t, {media: personalMedia({}, provider), automation});
  for (const references of [null, 'source.png', [''], Array(5).fill('image.png')]) {
    await assert.rejects(f.call({...image, references}), /Format/);
  }
  await f.call({...image, references: []});
  const [options] = provider.mock.calls[0].arguments;
  assert.equal(Object.hasOwn(options.request, 'references'), false);
  assert.deepEqual(options.references, []);
  await assert.rejects(f.call(image), /bereits/);
  assert.equal(provider.mock.callCount(), 1);
});

test('preflight identifies the invalid field without dispatch or storing scripts in telemetry', async t => {
  const f = await fixture(t, {media: {approve() { assert.fail('unexpected approval'); }}});
  for (const [args, reason] of [
    [{...speech, voice: 'unknown'}, /Standardstimme/],
    [{...speech, segments: ['A', 'x'.repeat(501)]}, /Segment 2.*501.*500/],
    [{...speech, dialogue: true}, /zwei verschiedene Stimmen/],
    [{...speech, segments: Array(4).fill('x'.repeat(470))}, /1880.*1800/],
    [{...image, references: Array(5).fill('x.png')}, /5 Bildvorlagen.*4/],
  ]) await assert.rejects(f.call(args), error => reason.test(error.message) && /Nichts gesendet/.test(error.message));
  assert.deepEqual(f.events, []);
  const author = withStudioTools({}, {}, {}, f.workspace, undefined, {liveTurn: f.liveTurn,
    checkAccess: () => true, media: async () => ({files: []})});
  for (const prompt of ['private A', 'private B', 'private A']) {
    await author.call('generate_image', {...image, prompt}, f.liveTurn.signal);
  }
  assert.deepEqual(author.toolCalls.map(item => item.repeated), [false, false, true]);
  assert.doesNotMatch(JSON.stringify(author.toolCalls), /private/);
});

test('Live script, contextual replacement and receipt stay inside the approved turn', async t => {
  const starts = [];
  class LiveSocket {
    constructor(url) {
      assert.equal(url,'wss://api.openai.com/v1/live/sessions');
      queueMicrotask(() => this.onopen());
    }
    emit(e) { queueMicrotask(() => this.onmessage({data:JSON.stringify(e)})); }
    close() { this.closed = true; }
    send(data) {
      const msg = JSON.parse(data);
      if (msg.type === 'session.start') {
        starts.push(msg.session);
        this.emit({type:'session.started',session:{audio:msg.session.audio}});
      } else if (msg.type === 'session.input_audio.append' && !this.sent) {
        this.sent = true;
        this.emit({type:'session.output_audio.delta',delta:Buffer.alloc(9600,9).toString('base64')});
        this.emit({type:'session.output_transcript.delta',delta:['When?', 'Ten fifteen.', 'Ten fifty.'][starts.length-1]});
      } else if (msg.type === 'session.close') {
        this.emit({type:'session.closed',session:{usage:{seconds:4.5, private:'hidden'}}});
      }
    }
  }
  t.mock.method(globalThis,'WebSocket',function(url){return new LiveSocket(url)});
  const automation = createAutomationGrants({connectionId:'test',approval:{confirm:()=> 'sk-'+randomUUID()}});
  await automation.enable({kind:'media',action:randomUUID()});
  const f = await fixture(t,{automation,media:personalMedia({})});
  const batch = {dialogue:true, voice:'halo', profiles:{vesper:'Quiet'}, segments:['When?',{voice:'vesper',text:'Ten fifteen.'}]};
  await assert.rejects(f.call({...batch,voice:'ash'}),/getrennten/);
  const {files} = await f.call(batch);
  assert.deepEqual(files.map(f=>f.transcriptCheck),['match','match']);
  assert.match(starts[1].input[0].content[0].text,/When\?/);
  const original = await readFile(join(f.workspace,files[1].path));
  const args = {path:files[1].path,direction:'Stress forty',text:'Ten forty.'};
  await assert.rejects(f.retake({...args,text:' '}),/Ersatztext/);
  const alt = (await f.retake(args)).files[0];
  assert.equal(alt.transcriptCheck,'review');
  assert.notEqual(alt.path,args.path);
  assert.deepEqual(await readFile(join(f.workspace,args.path)),original);
  assert.deepEqual(starts.map(s=>s.audio.output.voice),['halo','vesper','vesper']);
  assert.ok(starts.every(s=>s.model==='gpt-live-1.2' && s.store===false));
  assert.match(starts[2].instructions,/Quiet[\s\S]*Stress forty/);
  assert.match(starts[2].input[0].content[0].text,/Ten forty/);
  assert.deepEqual(f.events.at(-1).usage,{seconds:4.5});
});

test('explicit speech decline is distinct from incomplete approval and does not permit a retry', async t => {
  for (const answer of [false, null, {}, {mediaAction: randomUUID()}]) {
    const confirm = t.mock.fn(() => { throw Error('private broker detail'); });
    const f = await fixture(t, {media: personalMedia({confirm})});
    const rejected = assert.rejects(f.call(), error => {
      assert.doesNotMatch(error.message, /private/);
      if (answer === false) assert.match(error.message, /abgelehnt.*Keine Ersatzstimme oder Wortmontage/);
      else assert.doesNotMatch(error.message, /abgelehnt/);
      return true;
    });
    const proposal = await waitForApproval(f.liveTurn);
    f.liveTurn.answer(proposal.id, answer);
    await rejected;
    assert.equal(confirm.mock.callCount(), answer?.mediaAction ? 1 : 0);
    assert.deepEqual(f.events, []);
    await assert.rejects(f.call(), /Nicht wiederholen/);
  }
});

test('a Live pickup after the same speaker retains the text cue and profile without sending audio', async t => {
  const automation = createAutomationGrants({connectionId:'test', approval:{confirm:()=> 'sk-'+randomUUID()}});
  await automation.enable({kind:'media',action:randomUUID()});
  const requests = [];
  const f = await fixture(t, {automation, media: {async approve({request, dialogueCue}) {
    requests.push({request, dialogueCue});
    return {send: async () => audio};
  }}});
  const batch = {dialogue:true, voice:'halo', direction:'British English', profiles:{halo:'Classmate'},
    segments:['One more thing.', 'Bring lunch.', {voice:'vesper', text:'Of course.'}]};
  const {files} = await f.call(batch);
  await f.retake({path:files[1].path, direction:'Gentler'});
  const {request, dialogueCue} = requests.at(-1);
  assert.deepEqual(dialogueCue, {text:'One more thing.'});
  assert.equal(request.voice, batch.voice);
  assert.equal(request.direction, batch.direction);
  assert.deepEqual(request.profiles, batch.profiles);
  assert.deepEqual(request.segments, [{text:'Bring lunch.',direction:'Gentler'}]);
});
