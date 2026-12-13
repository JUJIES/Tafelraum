import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import test from 'node:test';
import {createSpeechDialogue, speechTranscriptMatches, synthesizeSpeech} from './lesson-realtime.mjs';

const request = {apiKey: 'synthetic-key', text: 'Grüße, Welt!', voice: 'marin'};
const binding = {response_id: 'resp_test', item_id: 'item_test', output_index: 0, content_index: 0};
const usage = {
  input_tokens: 70, output_tokens: 20, total_tokens: 90,
  input_token_details: {text_tokens: 70, cached_tokens: 0},
  output_token_details: {text_tokens: 10, audio_tokens: 10},
};
const response = {
  id: binding.response_id, status: 'completed',
  audio: {output: {format: {type: 'audio/pcm', rate: 24000}, voice: request.voice}},
  output: [{
    id: binding.item_id, type: 'message', role: 'assistant', status: 'completed',
    content: [{type: 'output_audio', transcript: 'Grüße, Welt.'}],
  }],
  usage: {
    ...usage, private: 'synthetic-key',
    input_token_details: {...usage.input_token_details, audio_tokens: 'private value'},
  },
};
const delta = bytes => ({type: 'response.output_audio.delta', ...binding, delta: bytes.toString('base64')});
const start = {type: 'response.created', response: {id: binding.response_id}};
const audioDone = {type: 'response.output_audio.done', ...binding};
const done = (overrides = {}) => ({type: 'response.done', response: {...response, ...overrides}});

function fakeSocket(t, reply) {
  const calls = {opens: [], sends: [], closes: 0};
  t.mock.method(globalThis, 'WebSocket', function(url, options) {
    calls.opens.push({url, options});
    const socket = new EventTarget();
    const emit = event => socket.dispatchEvent(new MessageEvent('message', {
      data: typeof event === 'string' ? event : JSON.stringify(event),
    }));
    socket.send = payload => {
      calls.sends.push(JSON.parse(payload));
      queueMicrotask(() => reply(emit, socket));
    };
    socket.close = () => { calls.closes++; };
    queueMicrotask(() => emit({type: 'session.created'}));
    return socket;
  });
  return calls;
}

test('Realtime sends one isolated text input and assembles the matched PCM stream into WAV', async t => {
  const pcm = Buffer.alloc(48000, 127);
  const calls = fakeSocket(t, emit => {
    emit(start);
    emit(delta(pcm.subarray(0, 1001)));
    emit(delta(pcm.subarray(1001)));
    emit(audioDone);
    emit(done());
  });
  const result = await synthesizeSpeech(request);
  assert.deepEqual(calls.opens, [{
    url: 'wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1',
    options: {headers: {Authorization: 'Bearer synthetic-key'}},
  }]);
  assert.equal(calls.sends.length, 1);
  assert.equal(calls.sends[0].type, 'response.create');
  const sent = calls.sends[0].response;
  assert.equal(sent.conversation, 'none');
  assert.match(sent.instructions, /verbatim/);
  assert.deepEqual(sent.input, [{type: 'message', role: 'user', content: [{type: 'input_text', text: request.text}]}]);
  assert.deepEqual(sent.audio, response.audio);
  assert.deepEqual(sent.output_modalities, ['audio']);
  assert.deepEqual(sent.tools, []);
  assert.equal(sent.tool_choice, 'none');
  assert.equal(sent.max_output_tokens, 1536);
  assert.doesNotMatch(JSON.stringify(sent), /synthetic-key/);
  assert.equal(calls.closes, 1);
  assert.equal(result.durationMs, 1000);
  assert.equal(result.wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(result.wav.readUInt16LE(22), 1);
  assert.equal(result.wav.readUInt32LE(24), 24000);
  assert.equal(result.wav.readUInt16LE(34), 16);
  assert.deepEqual(result.wav.subarray(44), pcm);
  assert.equal(result.transcript, 'Grüße, Welt.');
  assert.deepEqual(result.usage, {
    ...usage, input_token_details: {...usage.input_token_details, cached_tokens_details: {}},
  });
});

test('accepts a transcript from the matching stream event when response metadata is omitted', async t => {
  const spoken = 'Abweichender Text.';
  const calls = fakeSocket(t, emit => {
    emit({...start, response: {...start.response, audio: {output: {format: {type: 'audio/pcm'}}}}});
    emit(delta(Buffer.alloc(480)));
    emit(audioDone);
    emit({type: 'response.output_audio_transcript.done', ...binding, transcript: spoken});
    emit(done({
      audio: undefined,
      output: [{...response.output[0], status: undefined, content: [{type: 'output_audio'}]}],
    }));
  });
  const result = await synthesizeSpeech(request);
  assert.equal(result.transcript, spoken);
  assert.equal(result.durationMs, 10);
  assert.equal(speechTranscriptMatches(request.text, result.transcript), false);
  assert.equal(calls.sends.length, 1);
});

test('transcript comparison allows case, punctuation and Unicode composition, detects changed speech', () => {
  assert.equal(speechTranscriptMatches('Grüße, „Welt“!', 'GRÜSSE Welt.'), false);
  assert.equal(speechTranscriptMatches('Grüße, „Welt“!', 'gru\u0308ße welt.'), true);
  assert.equal(speechTranscriptMatches('I’m here.', "I'm here."), true);
  for (const transcript of ['Hallo Welt!', 'Grüße.', 'Welt, Grüße!', 'Grüße Welt und hallo', undefined]) {
    assert.equal(speechTranscriptMatches(request.text, transcript), false);
  }
  assert.equal(speechTranscriptMatches('3 kg', '4 kg'), false);
  assert.equal(speechTranscriptMatches('-3 °C', '3 °C'), false);
  assert.equal(speechTranscriptMatches('3,5 Liter', '3 bis 5 Liter'), false);
});

test('inputs and preemptive cancellation never open a socket', async t => {
  const calls = fakeSocket(t, () => assert.fail('Unexpected send'));
  for (const input of [{voice: 'unknown'}, {direction: ' '}, {direction: 'a'.repeat(501)}, {text: ' '}, {text: 'a'.repeat(501)}, {text: 'x\0'}, {apiKey: ''}]) {
    await assert.rejects(synthesizeSpeech({...request, ...input}), /Ungültiger Auftrag/);
  }
  await assert.rejects(synthesizeSpeech({...request, signal: AbortSignal.abort(Error('synthetic-key'))}),
    error => /abgebrochen/.test(error.message) && !error.message.includes(request.apiKey));
  assert.deepEqual(calls.opens, []);
});

test('cancellation and elapsed deadline both discard partial audio and close', async t => {
  await t.test('before the session is ready', async t => {
    const controller = new AbortController();
    const calls = fakeSocket(t, () => assert.fail('Unexpected send'));
    const pending = synthesizeSpeech({...request, signal: controller.signal});
    controller.abort();
    await assert.rejects(pending, /abgebrochen/);
    assert.deepEqual(calls.sends, []);
    assert.equal(calls.closes, 1);
  });
  await t.test('cancellation', async t => {
    const controller = new AbortController();
    const calls = fakeSocket(t, emit => {
      emit(start);
      emit(delta(Buffer.alloc(480)));
      controller.abort(Error(request.apiKey));
      emit(done());
    });
    await assert.rejects(synthesizeSpeech({...request, signal: controller.signal}),
      error => /abgebrochen/.test(error.message) && !error.message.includes(request.apiKey));
    assert.equal(calls.sends.length, 1);
    assert.equal(calls.closes, 1);
  });
  await t.test('deadline', async t => {
    const controller = new AbortController();
    const timeout = t.mock.method(AbortSignal, 'timeout', () => controller.signal);
    const calls = fakeSocket(t, () => controller.abort());
    await assert.rejects(synthesizeSpeech(request), /Zeitlimit/);
    assert.deepEqual(timeout.mock.calls.map(call => call.arguments), [[60000]]);
    assert.equal(calls.closes, 1);
  });
});

test('incomplete, invalid and oversized responses fail closed without retries or provider details', async t => {
  const pcm = delta(Buffer.alloc(480));
  const transcript = {type: 'response.output_audio_transcript.done', ...binding, transcript: 'Anderer Text.'};
  const failures = {
    provider: [{type: 'error', error: {message: request.apiKey}}],
    disconnect: ['disconnect'],
    malformed: ['not JSON ' + request.apiKey],
    duplicateSession: [{type: 'session.created'}],
    wrongResponse: [{...pcm, response_id: 'foreign'}, audioDone, done()],
    wrongItem: [pcm, {...audioDone, item_id: 'foreign'}, done()],
    foreignTranscript: [pcm, audioDone, {...transcript, item_id: 'foreign'}, done()],
    conflictingTranscript: [pcm, transcript, audioDone, done()],
    wrongVoiceAtStart: [{
      ...start, response: {...start.response, audio: {output: {voice: 'cedar'}}},
    }],
    truncated: [pcm, audioDone, done({status: 'incomplete', status_details: {message: request.apiKey}})],
    noAudioDone: [pcm, done()],
    noTranscript: [pcm, audioDone, done({output: [{...response.output[0], content: [{type: 'output_audio'}]}]})],
    wrongRate: [pcm, audioDone, done({audio: {output: {...response.audio.output, format: {type: 'audio/pcm', rate: 44100}}}})],
    toolCall: [pcm, audioDone, done({output: [...response.output, {type: 'function_call'}]})],
    invalidBase64: [{...pcm, delta: '!!!!'}, audioDone, done()],
    oddBytes: [delta(Buffer.alloc(481)), audioDone, done()],
    tooShort: [delta(Buffer.alloc(478)), audioDone, done()],
    tooLong: [delta(Buffer.alloc(24000 * 2 * 60)), pcm, audioDone, done()],
  };
  for (const [label, events] of Object.entries(failures)) await t.test(label, async t => {
    const calls = fakeSocket(t, (emit, socket) => {
      emit(start);
      for (const event of events) {
        if (event === 'disconnect') socket.dispatchEvent(new Event('close'));
        else emit(event);
      }
    });
    await assert.rejects(synthesizeSpeech(request), error => /Realtime/.test(error.message) &&
      !error.message.includes(request.apiKey) && !error.cause);
    assert.equal(calls.opens.length, 1);
    assert.equal(calls.sends.length, 1);
    assert.equal(calls.closes, 1);
  });
});

test('invalid handshake credentials are sanitized', async () => {
  await assert.rejects(synthesizeSpeech({...request, apiKey: 'secret\nnot-a-header'}),
    error => /Realtime-Sprachausgabe/.test(error.message) && !/secret|header/.test(error.message) && !error.cause);
});

test('the bundled Node WebSocket sends the bearer header once and rejects a redirect', async t => {
  const nativeSocket = globalThis.WebSocket;
  const observed = [];
  const server = createServer((message, res) => {
    observed.push({url: message.url, authorization: message.headers.authorization});
    res.writeHead(307, {location: '/redirect-target', connection: 'close'}).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  t.mock.method(globalThis, 'WebSocket', function(url, options) {
    assert.match(url, /^wss:\/\/api\.openai\.com\//);
    return new nativeSocket('ws://127.0.0.1:' + server.address().port + '/realtime', options);
  });
  await assert.rejects(synthesizeSpeech(request), /Realtime-Verbindung/);
  assert.deepEqual(observed, [{url: '/realtime', authorization: 'Bearer synthetic-key'}]);
});

test('delivery notes stay out of spoken text and the chosen voice reaches Realtime', async t => {
  const calls = fakeSocket(t, emit => {
    emit(start);
    emit(delta(Buffer.alloc(48000, 19)));
    emit(audioDone);
    emit(done({audio: {output: {...response.audio.output, voice: 'alloy'}}}));
  });
  const direction = 'Curious, then relieved. Leave a beat before York.';
  await synthesizeSpeech({...request, direction, voice: 'alloy'});
  const sent = calls.sends[0].response;
  assert.equal(sent.audio.output.voice, 'alloy');
  assert.ok(sent.instructions.endsWith(direction));
  assert.equal(sent.input[0].content[0].text, request.text);
  assert.match(sent.instructions, /verbatim/);
});

test('dialogue stops before speech if automatic responses remain enabled', async t => {
  const calls = fakeSocket(t, emit => emit({type: 'session.updated', session: {
    audio: {input: {turn_detection: {type: 'server_vad'}}},
  }}));
  const dialogue = createSpeechDialogue(new AbortController().signal);
  await assert.rejects(dialogue.synthesizeSpeech(request), /Realtime/);
  assert.equal(calls.sends.length, 1);
  assert.equal(calls.sends[0].session.audio.input.turn_detection, null);
  assert.equal(calls.closes, 1);
  await assert.rejects(dialogue.synthesizeSpeech(request), /nicht verfügbar/);
  assert.equal(calls.opens.length, 1);
});

test('revoking a dialogue between takes closes the idle socket and prevents any further handoff', async t => {
  const controller = new AbortController();
  const calls = fakeSocket(t, emit => {
    const message = calls.sends.at(-1);
    if (message.type === 'session.update') emit({type: 'session.updated', session: message.session});
    if (message.type === 'response.create' && calls.sends.length === 3) {
      emit(start);
      emit(delta(Buffer.alloc(480)));
      emit(audioDone);
      emit(done());
    }
  });
  const dialogue = createSpeechDialogue(controller.signal);
  await dialogue.synthesizeSpeech(request);
  assert.equal(calls.closes, 0);
  controller.abort();
  assert.equal(calls.closes, 1);
  await assert.rejects(dialogue.synthesizeSpeech({...request, voice: 'cedar'}), /nicht verfügbar/);
  assert.equal(calls.opens.length, 1);
});
