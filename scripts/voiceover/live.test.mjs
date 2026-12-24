import assert from "node:assert/strict";
import test from "node:test";
import { livePrompt, recordLive } from "./live.mjs";

function setup(t, options = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const sent = [];
  const socket = {
    send(data) { sent.push(JSON.parse(data)); },
    close() { this.closed = true; },
  };
  t.mock.method(globalThis, "WebSocket", function(url, init) {
    assert.equal(url, "wss://api.openai.com/v1/live/sessions");
    assert.equal(init.headers.Authorization, "Bearer synthetic-key");
    return socket;
  });
  const result = recordLive({ text: "Hallo", apiKey: "synthetic-key", ...options });
  socket.onopen();
  const emit = (type, fields) => socket.onmessage({ data: JSON.stringify({ type, ...fields }) });
  return { sent, result, socket, emit, tick: ms => t.mock.timers.tick(ms) };
}

test("records mono PCM, timed transcript and buffered tail without an unnecessary trigger", async t => {
  const { sent, result, socket, emit, tick } = setup(t, { instructions: "Ruhig.", triggerPcm: Buffer.from([1, 2]) });
  assert.equal(sent[0].session.model, "gpt-live-1.2");
  assert.equal(sent[0].session.audio.output.voice, "flitz");
  assert.equal(sent[0].session.instructions, "Ruhig.");
  assert.ok(sent[0].session.input[0].content[0].text.endsWith("Hallo"));
  emit("session.started");
  emit("session.output_audio.delta", { delta: Buffer.alloc(48, 2).toString("base64") });
  tick(5600);
  assert.ok(sent.slice(1).every(frame => frame.audio === Buffer.alloc(1920).toString("base64")));
  emit("session.output_transcript.delta", { start_ms: 0, end_ms: 1, delta: "Hallo" });
  tick(2160);
  assert.equal(sent.at(-1).type, "session.close");
  emit("session.output_audio.delta", { delta: Buffer.alloc(48, 1).toString("base64") });
  emit("session.closed");
  assert.deepEqual(await result, {
    pcm: Buffer.concat([Buffer.alloc(48, 2), Buffer.alloc(48, 1)]),
    transcript: "Hallo", events: [[0, 1, "Hallo", 5600, 1]], seconds: 0.002, usage: null,
  });
  assert.ok(socket.closed);
});

test("plays one delayed cue, pads the last frame and times out without output", async t => {
  const { sent, result, emit, tick } = setup(t, { triggerPcm: Buffer.alloc(1922, 1) });
  emit("session.started");
  tick(5480);
  assert.ok(sent.slice(1).every(frame => frame.audio === Buffer.alloc(1920).toString("base64")));
  tick(120);
  assert.deepEqual(sent.slice(-3).map(frame => Buffer.from(frame.audio, "base64")), [
    Buffer.alloc(1920, 1), Buffer.concat([Buffer.alloc(2, 1), Buffer.alloc(1918)]), Buffer.alloc(1920),
  ]);
  tick(11000);
  await assert.rejects(result, /Keine Live-Audioausgabe/);
});

test("silent frames allow a trigger and an early answer does not truncate it", async t => {
  const { sent, result, emit, tick } = setup(t, { triggerPcm: Buffer.alloc(3840, 3) });
  emit("session.started");
  const silence = Buffer.alloc(1920);
  for (let i = 0; i < 138; i++) {
    emit("session.output_audio.delta", { delta: silence.toString("base64") });
    tick(40);
  }
  const speech = Buffer.alloc(1920, 2);
  emit("session.output_audio.delta", { delta: speech.toString("base64") });
  emit("session.output_transcript.delta", { delta: "Hallo" });
  tick(80);
  const frames = sent.slice(1).map(frame => Buffer.from(frame.audio, "base64"));
  assert.deepEqual(frames.slice(-3), [Buffer.alloc(1920, 3), Buffer.alloc(1920, 3), silence]);
  tick(2200);
  emit("session.closed");
  assert.deepEqual((await result).pcm, Buffer.concat([Buffer.alloc(138 * 1920), speech]));
});

test("a matching transcript cannot turn silence into a successful recording", async t => {
  const { result, emit, tick } = setup(t);
  emit("session.started");
  emit("session.output_audio.delta", { delta: Buffer.alloc(1920).toString("base64") });
  emit("session.output_transcript.delta", { delta: "Hallo" });
  tick(16520);
  await assert.rejects(result, /Keine Live-Audioausgabe/);
});

test("bounds setup even without a session acknowledgement", async t => {
  const { result, tick, socket } = setup(t);
  tick(15000);
  await assert.rejects(result, /Zeitlimit/);
  assert.ok(socket.closed);
});

test("rejects malformed PCM and withholds provider details", async t => {
  const { result, emit } = setup(t);
  emit("session.started");
  emit("session.output_audio.delta", { delta: "AA==" });
  await assert.rejects(result, /Ungültige Live-Antwort/);
});

test("does not pass private provider messages to the caller", async t => {
  const { result, emit } = setup(t);
  emit("error", { error: { message: "private example" } });
  await assert.rejects(result, { message: "Live-Aufnahme vom Dienst abgelehnt." });
});

test("keeps only numeric usage and prefers the final reading over updates", async t => {
  const { result, emit, tick } = setup(t);
  emit("session.started");
  emit("session.usage.updated", { usage: { seconds: 1, secret: "private" } });
  emit("session.output_audio.delta", { delta: "AQE=" });
  emit("session.output_transcript.delta", { delta: "Hallo", start_ms: { secret: "private" } });
  tick(2200);
  emit("session.closed", { session: { usage: {
    seconds: 2.5, total_tokens: 30, output_tokens: -1, input_tokens: "private", secret: 123,
  } } });
  const take = await result;
  assert.deepEqual(take.usage, { seconds: 2.5, total_tokens: 30 });
  assert.doesNotMatch(JSON.stringify(take), /private/);
});

test("falls back to the last usage update if the session omits it", async t => {
  const { result, emit, tick } = setup(t);
  emit("session.started");
  emit("session.usage.updated", { usage: { seconds: 1.5 } });
  emit("session.output_audio.delta", { delta: "AQE=" });
  emit("session.output_transcript.delta", { delta: "Hallo" });
  tick(2200);
  emit("session.closed");
  assert.deepEqual((await result).usage, { seconds: 1.5 });
});

test("a requested live limit also bounds the close handshake", async t => {
  const { result, emit, tick, socket } = setup(t, { maxSeconds: 3 });
  emit("session.started");
  emit("session.output_audio.delta", { delta: "AQE=" });
  emit("session.output_transcript.delta", { delta: "Hallo" });
  tick(2200);
  tick(800);
  await assert.rejects(result, /Abschluss/);
  assert.ok(socket.closed);
});

test("delivery notes follow their paragraph and never change the spoken transcript", async t => {
  const cues = [{ text: "Hallo", direction: "Warm und ruhig" }];
  const { sent, result, emit, tick } = setup(t, { cues });
  assert.match(sent[0].session.input[0].content[0].text, /\[Warm und ruhig\] Hallo$/);
  emit("session.started");
  emit("session.output_transcript.delta", { delta: "Hallo" });
  tick(2080);
  emit("session.output_audio.delta", {delta: Buffer.alloc(1920, 5).toString("base64")});
  tick(160);
  assert.notEqual(sent.at(-1).type, "session.close");
  tick(240);
  assert.equal(sent.at(-1).type, "session.close");
  emit("session.closed");
  assert.equal((await result).transcript, "Hallo");
  const pair = [...cues, {text: "Wie geht es?", direction: "Neugierig"}];
  assert.ok(livePrompt("Hallo\n\nWie geht es?",pair).endsWith("[Warm und ruhig] Hallo\n\n[Neugierig] Wie geht es?"));
  assert.throws(() => livePrompt("Anderer Text", cues), /Sprechertext/);
  assert.throws(() => livePrompt("Hallo", [{text:"Hallo",direction:"laut]"}]), /Regieanweisung/);
});
