import { synthesizeSpeech } from "../lesson-realtime.mjs";

export async function recordRealtime({ text, apiKey, voice = "marin", instructions }) {
  const { wav, transcript, durationMs, usage } = await synthesizeSpeech({
    text, apiKey, voice, direction: instructions,
  });
  // The shared synthesizer writes a fixed 44-byte PCM16 mono header at 24 kHz
  // and deliberately keeps provider events private.
  return { pcm: wav.subarray(44), transcript, events: [], seconds: durationMs / 1000, usage };
}
