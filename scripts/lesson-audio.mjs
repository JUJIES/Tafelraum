import { constants } from "node:fs";
import { lstat, open, opendir, unlink } from "node:fs/promises";
import path from "node:path";
import {
  interactiveMaterialMaxFiles, interactiveMaterialMaxMediaBytes,
} from "../prototypes/surface-shell-a-b/interactive-material.mjs";

async function checkDirectory(dir) {
  if (!(await lstat(path.resolve(dir))).isDirectory()) {
    throw new Error(`Verzeichnis ohne Symlink erwartet: ${dir}`);
  }
}

async function sceneNames(dir) {
  const names = new Set();
  for await (const entry of await opendir(dir)) {
    if (!entry.isFile()) throw new Error(`Reguläre WAV-Datei ohne Symlink erwartet: ${entry.name}`);
    names.add(entry.name);
    if (names.size > interactiveMaterialMaxFiles) throw new Error("Zu viele Sprachdateien.");
  }
  if (!names.size) throw new Error("Keine Sprachdateien gefunden.");
  return Array.from({ length: names.size }, (_, i) => {
    const name = `${String(i + 1).padStart(2, "0")}.wav`;
    if (!names.has(name)) throw new Error(`Lückenlose Nummerierung ab 01.wav erwartet. Es fehlt ${name}.`);
    return name;
  });
}

async function readAt(file, position, length) {
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await file.read(buffer, offset, length - offset, position + offset);
    if (!bytesRead) throw new Error("Unerwartetes WAV-Dateiende.");
    offset += bytesRead;
  }
  return buffer;
}

export async function parseWave(file, size, name) {
  const invalid = () => new Error(`${name}: Ungültige WAV-Datei. Erwartet wird Mono-PCM16.`);
  if (size < 44) throw invalid();
  const riff = await readAt(file, 0, 12);
  if (riff.toString("latin1", 0, 4) !== "RIFF" || riff.readUInt32LE(4) !== size - 8 ||
      riff.toString("latin1", 8) !== "WAVE") throw invalid();

  let rate, data;
  for (let pos = 12; pos < size;) {
    if (size - pos < 8) throw invalid();
    const header = await readAt(file, pos, 8);
    const id = header.toString("latin1", 0, 4);
    const length = header.readUInt32LE(4);
    const start = pos + 8;
    pos = start + length + (length % 2); // RIFF pads odd chunks to a word boundary.
    if (pos > size) throw invalid();
    if (id === "fmt ") {
      if (rate || (length !== 16 && length !== 18)) throw invalid();
      const fmt = await readAt(file, start, length);
      rate = fmt.readUInt32LE(4);
      if (fmt.readUInt16LE(0) !== 1 || fmt.readUInt16LE(2) !== 1 || rate < 8000 || rate > 96000 ||
          fmt.readUInt32LE(8) !== rate * 2 || fmt.readUInt16LE(12) !== 2 ||
          fmt.readUInt16LE(14) !== 16 || (length === 18 && fmt.readUInt16LE(16) !== 0)) throw invalid();
    } else if (id === "data") {
      if (!rate || data || !length || length % 2) throw invalid();
      data = { start, length, rate };
    }
  }
  if (!data) throw invalid();
  return data;
}

export function waveHeader(rate, length) {
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(36 + length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(length, 40);
  return header;
}

// The caller owns the fresh output directory. Only narration.wav belongs to us.
export async function prepareNarration(sourceDir, outputDir) {
  await checkDirectory(sourceDir);
  await checkDirectory(outputDir);
  const names = await sceneNames(sourceDir);
  const target = path.join(outputDir, "narration.wav");
  const output = await open(target, "wx");
  const durations = [];
  let rate, inputBytes = 0, pcmBytes = 0;
  try {
    await output.writeFile(Buffer.alloc(44));
    for (const name of names) {
      const file = await open(path.join(sourceDir, name), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try {
        const stat = await file.stat();
        if (!stat.isFile()) throw new Error(`${name}: Keine reguläre Datei.`);
        inputBytes += stat.size;
        if (inputBytes > interactiveMaterialMaxMediaBytes) throw new Error("Medienbudget für Sprachdateien überschritten.");
        const scene = await parseWave(file, stat.size, name);
        rate ??= scene.rate;
        if (rate !== scene.rate) throw new Error(`${name}: Abweichende Samplerate.`);
        pcmBytes += scene.length;
        if (pcmBytes / (2 * rate) > 86400) throw new Error("Maximale Wiedergabedauer überschritten.");
        durations.push(scene.length / (2 * rate));
        const end = scene.start + scene.length - 1;
        const stream = file.createReadStream({ start: scene.start, end, autoClose: false });
        for await (const chunk of stream) await output.writeFile(chunk);
        if (stream.bytesRead !== scene.length) throw new Error(`${name}: Unvollständige Audiodaten.`);
      } finally {
        await file.close();
      }
    }
    const { bytesWritten } = await output.write(waveHeader(rate, pcmBytes), 0, 44, 0);
    if (bytesWritten !== 44) throw new Error("Unvollständiger WAV-Header.");
    await output.close();
    return durations;
  } catch (error) {
    await output.close();
    await unlink(target);
    throw error;
  }
}
