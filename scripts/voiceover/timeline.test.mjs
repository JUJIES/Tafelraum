import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { waveHeader } from "../lesson-audio.mjs";
import { renderTimeline } from "./timeline.mjs";

function wave(samples, rate = 24000) {
  const pcm = Buffer.alloc(samples.length * 2);
  samples.forEach((value, i) => pcm.writeInt16LE(value, 2 * i));
  return Buffer.concat([waveHeader(rate, pcm.length), pcm]);
}

async function setup(t) {
  const root = await mkdtemp(path.join(tmpdir(), "timeline-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  async function take(id, samples, rate) {
    const source = id + ".wav";
    const bytes = wave(samples, rate);
    await writeFile(path.join(root, source), bytes);
    return { id, source, sha256: createHash("sha256").update(bytes).digest("hex"), start: 0, end: samples.length };
  }
  const clip = await take("a", [10, 20, 30, 40, 50, 60]);
  return { root, clip, take, render: (...clips) => renderTimeline({ sampleRate: 24000, clips }, root) };
}

test("cuts on samples and replaces one take without changing its neighbours", async t => {
  const { root, clip, take, render } = await setup(t);
  const a = { ...clip, start: 1, end: 3, pauseMs: 1 };
  const b = { ...clip, id: "b", end: 2 };
  const c = { ...clip, id: "c", start: 4, pauseMs: 0.125 };
  const first = await render(a, b, c);
  const silence = Array(24).fill(0);
  assert.deepEqual(first.wav, wave([20, 30, ...silence, 10, 20, 50, 60, 0, 0, 0]));
  assert.deepEqual(first.cues, [
    { id: "a", start: 0, end: 2, pauseMs: 1 },
    { id: "b", start: 26, end: 28, pauseMs: 0 },
    { id: "c", start: 28, end: 30, pauseMs: 0.125 },
  ]);
  const next = await render(a, await take("b", [-2, 4]), c);
  assert.deepEqual(next.cues, first.cues);
  assert.deepEqual(next.wav, wave([20, 30, ...silence, -2, 4, 50, 60, 0, 0, 0]));
  assert.deepEqual(await readFile(path.join(root, clip.source)), wave([10, 20, 30, 40, 50, 60]));
});

test("linear fades and gain apply only to the selected clip", async t => {
  const { clip, render } = await setup(t);
  const result = await render({ ...clip, fadeMs: 2 / 24, gainDb: 20 * Math.log10(2) }, { ...clip, id: "b" });
  assert.deepEqual(result.wav, wave([0, 20, 60, 80, 50, 0, 10, 20, 30, 40, 50, 60]));
  await assert.rejects(render({ ...clip, gainDb: 60 }), /Übersteuerung/);
});

test("rejects stale originals, unsafe paths and invalid edits", async t => {
  const { root, clip, render, take } = await setup(t);
  await symlink(root, path.join(root, "link"));
  for (const source of ["../a.wav", "/a.wav", "link/a.wav", "C:\\a.wav"]) {
    await assert.rejects(render({ ...clip, source }), /Pfad/);
  }
  await assert.rejects(render(), /Schnittliste/);
  await assert.rejects(render(clip, clip), /Clip-ID/);
  for (const edit of [{ start: -1 }, { start: 0.5 }, { end: 0 }, { pauseMs: -1 },
    { fadeMs: 1 }, { gainDb: NaN }, { pauseMs: 1e15 }]) {
    await assert.rejects(render({ ...clip, ...edit }), /Schnittparameter/);
  }
  await assert.rejects(render({ ...clip, end: 7 }), /Schnittgrenze/);
  await assert.rejects(render(await take("wrong", [0], 48000)), /WAV-Format/);
  await take("a", [11, 20, 30, 40, 50, 60]);
  await assert.rejects(render({ ...clip, start: 1 }), /SHA-256/);
});
