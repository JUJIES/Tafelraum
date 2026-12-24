import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import path from "node:path";
import { interactiveMaterialMaxMediaBytes } from "../../prototypes/surface-shell-a-b/interactive-material.mjs";
import { parseWave, waveHeader } from "../lesson-audio.mjs";

async function readTake(root, source) {
  if (typeof source !== "string" || !/\.wav$/i.test(source) || /[\\:\0]/.test(source)) {
    throw new Error("Relativer WAV-Pfad erwartet.");
  }
  let filename = root;
  for (const part of source.split("/")) {
    if (!part || part === "." || part === "..") throw new Error("Ungültiger WAV-Pfad.");
    filename = path.join(filename, part);
    if ((await lstat(filename)).isSymbolicLink()) throw new Error("Symlink im WAV-Pfad.");
  }
  const file = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > interactiveMaterialMaxMediaBytes) throw new Error("Ungültige WAV-Quelle.");
    const { start, length, rate } = await parseWave(file, stat.size, source);
    const bytes = await file.readFile();
    return {
      rate, pcm: bytes.subarray(start, start + length),
      hash: createHash("sha256").update(bytes).digest("hex"),
    };
  } finally {
    await file.close();
  }
}

// Cue-relative sample ranges, applied after cutting. Keep the samples and
// speech clock intact. A raised cosine joins both ends to the original gain.
function attenuationCurve(id, edits = [], count) {
  if (!Array.isArray(edits)) throw new Error(id + ": Ungültige Absenkungen.");
  let previousEnd = 0;
  const ranges = edits.map(edit => {
    const { start, end, gainDb, ramp } = edit ?? {};
    if (![start, end, ramp].every(Number.isSafeInteger) || start < previousEnd ||
        end > count || ramp < 1 || 2 * ramp >= end - start || !Number.isFinite(gainDb) || gainDb >= 0)
      throw new Error(id + ": Ungültige Absenkung oder überlappende Bereiche.");
    previousEnd = end;
    return { start, end, ramp, gain: 10 ** (gainDb / 20) };
  });
  let index = 0;
  return i => {
    if (ranges[index]?.end === i) index++;
    const range = ranges[index];
    if (!range || i < range.start) return 1;
    // At a cue edge there is no adjacent speech to ramp back up to.
    const distance = Math.min(range.start === 0 ? Infinity : i - range.start,
      range.end === count ? Infinity : range.end - 1 - i);
    if (distance >= range.ramp) return range.gain;
    return 1 + (range.gain - 1) * (1 - Math.cos(Math.PI * distance / range.ramp)) / 2;
  };
}

// Input and output use half-open sample intervals. Each pause follows its cue.
export async function renderTimeline(plan, root) {
  const { sampleRate, clips } = plan ?? {};
  if (sampleRate !== 24000 || !Array.isArray(clips) || !clips.length) {
    throw new Error("Schnittliste mit Clips und 24000 Hz erwartet.");
  }
  const ids = new Set();
  const cues = [];
  const chunks = [];
  let cursor = 0, previousSource, take;
  for (const clip of clips) {
    const { id, source, sha256, start, end, pauseMs = 0, fadeMs = 0, gainDb = 0 } = clip ?? {};
    if (typeof id !== "string" || !id.trim() || ids.has(id)) throw new Error("Eindeutige Clip-ID erwartet.");
    ids.add(id);
    const count = end - start;
    const fade = Math.round(fadeMs * sampleRate / 1000);
    const pause = Math.round(pauseMs * sampleRate / 1000);
    const gain = 10 ** (gainDb / 20);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || count <= 0 ||
        !Number.isFinite(pauseMs) || pauseMs < 0 || !Number.isFinite(fadeMs) || fadeMs < 0 ||
        2 * fade > count || !Number.isFinite(gainDb) || !Number.isFinite(gain) || !gain ||
        44 + 2 * (cursor + count + pause) > interactiveMaterialMaxMediaBytes) {
      throw new Error(`${id}: Ungültige Schnittparameter.`);
    }
    if (!take || previousSource !== source) {
      take = await readTake(root, source);
      previousSource = source;
    }
    if (take.hash !== sha256) throw new Error(`${id}: SHA-256 stimmt nicht überein.`);
    if (take.rate !== sampleRate || end * 2 > take.pcm.length) throw new Error(`${id}: WAV-Format oder Schnittgrenze falsch.`);

    const attenuation = attenuationCurve(id, clip.attenuations, count);
    const chunk = Buffer.alloc((count + pause) * 2);
    for (let i = 0; i < count; i++) {
      const envelope = fade ? Math.min(i, count - 1 - i, fade) / fade : 1;
      const sample = Math.round(take.pcm.readInt16LE((start + i) * 2) * gain * envelope * attenuation(i));
      if (sample < -32768 || sample > 32767) throw new Error(`${id}: Übersteuerung.`);
      chunk.writeInt16LE(sample, i * 2);
    }
    chunks.push(chunk);
    cues.push({ id, start: cursor, end: cursor + count, pauseMs });
    cursor += count + pause;
  }
  return { wav: Buffer.concat([waveHeader(sampleRate, cursor * 2), ...chunks]), cues };
}
