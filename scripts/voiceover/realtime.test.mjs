import assert from "node:assert/strict";
import test from "node:test";
import { recordRealtime } from "./realtime.mjs";

test("voiceover uses the shared Realtime transport and returns headerless mono PCM", async t => {
  const text = "Willkommen.";
  const pcm = Buffer.alloc(24000, 12);
  const binding = { response_id: "r", item_id: "i", output_index: 0, content_index: 0 };
  let request;
  t.mock.method(globalThis, "WebSocket", function () {
    const socket = new EventTarget();
    const emit = event => socket.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(event) }));
    socket.close = () => {};
    socket.send = payload => {
      request = JSON.parse(payload).response;
      emit({ type: "response.created", response: { id: "r" } });
      emit({ type: "response.output_audio.delta", ...binding, delta: pcm.toString("base64") });
      emit({ type: "response.output_audio.done", ...binding });
      emit({ type: "response.done", response: {
        id: "r", status: "completed", usage: { total_tokens: 18, secret: "private" }, output: [{
          id: "i", type: "message", role: "assistant", content: [{ type: "output_audio", transcript: text }],
        }],
      } });
    };
    queueMicrotask(() => emit({ type: "session.created" }));
    return socket;
  });
  const result = await recordRealtime({ text, apiKey: "synthetic", instructions: "Ruhig." });
  assert.match(request.instructions, /Ruhig\./);
  assert.deepEqual(request.audio.output, { format: { type: "audio/pcm", rate: 24000 }, voice: "marin" });
  assert.deepEqual(result, { pcm, transcript: text, events: [], seconds: 0.5,
    usage: { total_tokens: 18, input_token_details: { cached_tokens_details: {} }, output_token_details: {} },
  });
});
