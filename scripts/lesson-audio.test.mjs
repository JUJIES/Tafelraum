import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, truncate, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { interactiveMaterialMaxFiles, interactiveMaterialMaxMediaBytes } from "../prototypes/surface-shell-a-b/interactive-material.mjs";
import { prepareNarration } from "./lesson-audio.mjs";

function chunk(id, bytes) {
  const result = Buffer.alloc(8 + bytes.length + bytes.length % 2);
  result.write(id);
  result.writeUInt32LE(bytes.length, 4);
  bytes.copy(result, 8);
  return result;
}

function riff(...chunks) {
  const result = Buffer.concat([Buffer.from("RIFF....WAVE"), ...chunks]);
  result.writeUInt32LE(result.length - 8, 4);
  return result;
}

function format(rate = 8000, extended = false) {
  const fmt = Buffer.alloc(extended ? 18 : 16);
  fmt.writeUInt16LE(1, 0);
  fmt.writeUInt16LE(1, 2);
  fmt.writeUInt32LE(rate, 4);
  fmt.writeUInt32LE(rate * 2, 8);
  fmt.writeUInt16LE(2, 12);
  fmt.writeUInt16LE(16, 14);
  return chunk("fmt ", fmt);
}

const samples = Buffer.from([0, 128, 255, 127, 1, 0]);
const data = chunk("data", samples);
const wave = riff(format(), data);

async function setup(t) {
  const root = await mkdtemp(path.resolve(".lesson-audio-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = path.join(root, "source");
  const output = path.join(root, "output");
  await mkdir(source);
  await mkdir(output);
  return {
    root, source, output, target: path.join(output, "narration.wav"),
    write: (name, bytes = wave) => writeFile(path.join(source, name), bytes),
    run: () => prepareNarration(source, output),
  };
}

test("combines only the PCM samples, keeping fractional durations and skipping padded metadata", async t => {
  const { output, target, write, run } = await setup(t);
  const second = Buffer.alloc(160002, 7);
  await write("02.wav", riff(chunk("JUNK", Buffer.of(5)), format(8000, true),
    chunk("LIST", Buffer.from("INFO")), chunk("data", second), chunk("iXML", Buffer.from("abc"))));
  await write("01.wav");
  assert.deepEqual(await run(), [3 / 8000, 80001 / 8000]);
  assert.deepEqual(await readdir(output), ["narration.wav"]);
  assert.deepEqual(await readFile(target), riff(format(), chunk("data", Buffer.concat([samples, second]))));
});

test("orders 99.wav before 100.wav and rejects too many files", async t => {
  const { write, run } = await setup(t);
  for (let i = 1; i <= interactiveMaterialMaxFiles + 1; i++) {
    await write(`${String(i).padStart(2, "0")}.wav`, i === 100 ? riff(format(), chunk("data", Buffer.alloc(2))) : wave);
    if (i === 100) assert.deepEqual((await run()).slice(-2), [3 / 8000, 1 / 8000]);
  }
  await assert.rejects(run(), /Zu viele/);
});

test("requires a nonempty, exact, consecutive set of names", async t => {
  const { source, write, run } = await setup(t);
  await assert.rejects(run(), /Keine Sprachdateien/);
  await write("01.wav");
  for (const name of ["03.wav", "00.wav", "2.wav", "002.wav", "02.WAV", "notes.txt"]) {
    await write(name);
    await assert.rejects(run(), /02\.wav/);
    await rm(path.join(source, name));
  }
});

test("rejects malformed RIFF, inconsistent PCM fields and ambiguous or incomplete chunks", async t => {
  const { output, write, run } = await setup(t);
  const invalid = [
    Buffer.alloc(0), wave.subarray(0, -1), riff(format()), riff(data, format()),
    riff(format(), format(), data), riff(format(), data, data), riff(format(), chunk("data", Buffer.alloc(0))),
    riff(format(), chunk("data", Buffer.of(0))), riff(format(), data, Buffer.of(0)),
    riff(format(), data, chunk("JUNK", Buffer.of(0)).subarray(0, -1)),
    riff(format(0), data), riff(chunk("fmt ", Buffer.alloc(15)), data),
  ];
  for (const offset of [0, 4, 8, 12, 16, 20, 22, 24, 28, 32, 34, 36, 40]) {
    const corrupt = Buffer.from(wave);
    corrupt[offset] ^= 0x80;
    invalid.push(corrupt);
  }
  for (const bytes of invalid) {
    await write("01.wav", bytes);
    await assert.rejects(run(), /01\.wav.*Mono-PCM16/);
    assert.deepEqual(await readdir(output), []);
  }
});

test("cleans partial output after a mismatched rate or an aggregate input budget violation", async t => {
  const { source, output, write, run } = await setup(t);
  await write("01.wav");
  await write("02.wav", riff(format(16000), data));
  await assert.rejects(run(), /02\.wav.*Samplerate/);
  await truncate(path.join(source, "02.wav"), interactiveMaterialMaxMediaBytes);
  await assert.rejects(run(), /Medienbudget/);
  assert.deepEqual(await readdir(output), []);
});

test("rejects unplayable sampling rates before joining any segments", async t => {
  const { output, write, run } = await setup(t);
  for (const rate of [1, 2000000]) {
    await write("01.wav", riff(format(rate), chunk("data", Buffer.alloc(2))));
    await assert.rejects(run(), /Ungültige WAV/);
    assert.deepEqual(await readdir(output), []);
  }
});

test("never overwrites existing output, including symlinks", async t => {
  const { source, target, write, run } = await setup(t);
  await write("01.wav");
  await writeFile(target, "existing");
  await assert.rejects(run(), { code: "EEXIST" });
  assert.equal(await readFile(target, "utf8"), "existing");
  await rm(target);
  await symlink(path.join(source, "01.wav"), target);
  await assert.rejects(run(), { code: "EEXIST" });
  assert.deepEqual(await readFile(target), wave);
});

test("rejects symlinked directories, linked inputs and nested directories", async t => {
  const { root, source, output, write, run } = await setup(t);
  await write("01.wav");
  const link = path.join(root, "link");
  await symlink(source, link, "dir");
  await assert.rejects(prepareNarration(link, output), /Symlink/);
  await assert.rejects(prepareNarration(source, link), /Symlink/);
  await symlink(path.join(source, "01.wav"), path.join(source, "02.wav"));
  await assert.rejects(run(), /Symlink/);
  await rm(path.join(source, "02.wav"));
  await mkdir(path.join(source, "02.wav"));
  await assert.rejects(run(), /Reguläre/);
  assert.deepEqual(await readdir(output), []);
});
