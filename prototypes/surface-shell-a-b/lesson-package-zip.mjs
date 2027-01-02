// ZIP transport only. Archive paths and catalogue identities never enter this layer.
import { BlobReader, ZipReader, ZipWriter } from '@zip.js/zip.js';
import { createHash } from 'node:crypto';
import { createWriteStream, openAsBlob } from 'node:fs';
import { mkdir, stat, unlink } from 'node:fs/promises';
import { Writable } from 'node:stream';
import { dirname, join } from 'node:path';

import limits from './lesson-transfer.json' with { type: 'json' };

export const packageLimit = limits.maxPackageMiB * 1024 * 1024;
export class PackageSizeError extends Error {
  constructor() { super(`Datei ist größer als ${limits.maxPackageMiB} MiB.`); }
}
const maxFiles = 4096;
const mime = 'application/vnd.tafelraum.lesson+zip';
const fail = () => { throw new Error('Ungültige, beschädigte oder zu große .tafelraum-Datei.'); };
export const jsonBytes = value => Buffer.from(JSON.stringify(value));
export const pathKey = name => name.normalize('NFC').toLowerCase();

export function portablePath(name) {
  if (typeof name !== 'string' || name.length > 512 || name.split('/').length > 32 ||
      name.split('/').some(s => !s || s.length > 200 || /[. ]$|[\\:\x00-\x1f<>|"?*]/u.test(s)
        || s.startsWith('.') || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(s))) fail();
  return name;
}

function inventory() {
  const names = new Set();
  let total = 0;
  return (name, size) => {
    const key = pathKey(portablePath(name));
    if (names.has(key) || names.size >= maxFiles || !Number.isSafeInteger(size) || size < 0) fail();
    if ((total += size) > packageLimit) throw new PackageSizeError();
    names.add(key);
  };
}

// Optional display hints only. Never accept source IDs or paths as a destination.
function locationHints(input) {
  const hints = {};
  for (const key of ['className','subjectName','seriesName']) {
    const value = typeof input?.[key]==='string' ? input[key].trim() : undefined;
    if (typeof value === 'string' && value.trim() && value.length <= (key==='className' ? 100 : 80)
        && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|^(?:[a-z]:[\\/]|\/|\\\\|file:)/i.test(value))
      hints[key] = value.trim();
  }
  return hints;
}

export async function writePackage(destination, title, entries, signal) {
  signal?.throwIfAborted();
  const output = createWriteStream(destination, { flags: 'wx', mode: 0o600 });
  const zip = new ZipWriter(Writable.toWeb(output), { useWebWorkers: false });
  const check = inventory();
  const files = [];
  async function add(name, source) {
    signal?.throwIfAborted();
    const blob = Buffer.isBuffer(source) ? new Blob([source]) : await openAsBlob(source);
    check(name, blob.size);
    if (name==='manifest.json' && blob.size>1024*1024) fail();
    if (name==='board/scene.json' && blob.size>32*1024*1024) fail();
    const hash = createHash('sha256');
    const stream = blob.stream().pipeThrough(new TransformStream({
      transform(chunk, controller) { hash.update(chunk); controller.enqueue(chunk); },
    }));
    const store = name === 'mimetype' || /\.(png|jpe?g|gif|webp|mp4|mp3|webm|m4a|woff2|ogg|flac|pdf)$/i.test(name);
    await zip.add(name, stream, { level: store ? 0 : 3, signal });
    files.push({ path: name, bytes: blob.size, sha256: hash.digest('hex') });
  }
  try {
    await add('mimetype', Buffer.from(mime));
    for (const [name, source] of entries) await add(name, source);
    await add('manifest.json', jsonBytes({ format: 'tafelraum', formatVersion: 1, title, files }));
    await zip.close();
    if ((await stat(destination)).size > packageLimit) throw new PackageSizeError();
  } catch (error) {
    output.destroy();
    throw error;
  }
}

// Never extract a caller-provided ZIP wholesale. Only regular, indexed data files
// can be written, exclusively, under a fresh directory owned by this request.
export async function unpackPackage(source, root, include = () => true, signal) {
  signal?.throwIfAborted();
  const blob = source instanceof Blob ? source : await openAsBlob(source);
  if (blob.size > packageLimit) throw new PackageSizeError();
  const zip = new ZipReader(new BlobReader(blob), {
    useWebWorkers: false, checkSignature: true, checkOverlappingEntry: true,
  });
  const entries = new Map(), check = inventory();
  try {
    for await (const entry of zip.getEntriesGenerator()) {
      signal?.throwIfAborted();
      if (entry.directory || entry.encrypted || entry.symlink ||
          ![0, 8].includes(entry.compressionMethod)) fail();
      check(entry.filename, entry.uncompressedSize);
      entries.set(entry.filename, entry);
    }
    const manifest = entries.get('manifest.json');
    if (!manifest || manifest.uncompressedSize > 1024 * 1024) fail();
    const chunks = [];
    let count = 0;
    await manifest.getData(new WritableStream({ write(chunk) {
      if ((count += chunk.length) > manifest.uncompressedSize) fail();
      chunks.push(chunk);
    } }), { signal });
    const meta = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (meta.format !== 'tafelraum' || meta.formatVersion !== 1 ||
        (meta.requiredFeatures !== undefined && (!Array.isArray(meta.requiredFeatures) || meta.requiredFeatures.length)))
      throw new Error('Diese Dateiversion benötigt eine neuere Tafelraum-Version.');
    if (typeof meta.title !== 'string' || !meta.title.trim() || meta.title.length > 80 ||
        !Array.isArray(meta.files) || meta.files.length !== entries.size - 1) fail();
    entries.delete('manifest.json');
    const names = new Set();
    for (const { path, bytes, sha256 } of meta.files) {
      signal?.throwIfAborted();
      const entry = entries.get(path);
      if (!entry || entry.uncompressedSize !== bytes || !/^[a-f0-9]{64}$/.test(sha256)) fail();
      entries.delete(path);
      names.add(path);
      // A local export preview needs only the requested resource group.
      if (path !== 'mimetype' && !include(path)) continue;
      const target = join(root, path);
      await mkdir(dirname(target), { recursive: true });
      const output = createWriteStream(target, { flags: 'wx', mode: 0o600 });
      const hash = createHash('sha256');
      let length = 0;
      const writer = Writable.toWeb(output).getWriter();
      try {
        await entry.getData(new WritableStream({
          write(chunk) {
            if ((length += chunk.byteLength) > bytes) fail();
            hash.update(chunk);
            return writer.write(chunk);
          },
        }), { signal });
        await writer.close();
      } catch (error) {
        await writer.abort().catch(() => {});
        throw error;
      }
      if (length !== bytes || hash.digest('hex') !== sha256 ||
          (path === 'mimetype' && sha256 !== createHash('sha256').update(mime).digest('hex'))) fail();
    }
    if (!names.has('mimetype')) fail();
    return { title: meta.title, names, hints:locationHints(meta.hints) };
  } finally { await zip.close(); }
}

// A selection is an ordinary ZIP. Each child is a complete, unchanged v1 export.
export async function writeLessonSelection(destination, ids, prepare, signal, recordReview) {
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > 512 ||
      ids.some(id => typeof id !== 'string' || !id || id.length > 256) || new Set(ids).size !== ids.length)
    throw new Error('Bitte 2 bis 512 verschiedene Stunden auswählen.');
  const output = createWriteStream(destination, { flags: 'wx', mode: 0o600 });
  const zip = new ZipWriter(Writable.toWeb(output), { useWebWorkers: false });
  const lessons = [];
  let total = 0, sharedShelf = false, openedCovers = false;
  const child = join(dirname(destination), 'part.tafelraum');
  try {
    for (const id of ids) {
      signal.throwIfAborted();
      const summary = await prepare(id, child, signal);
      const blob = await openAsBlob(child);
      total += blob.size;
      if (total > 2 * 1024 ** 3) throw new Error('Auswahl größer als 2 GiB. Bitte weniger Stunden auswählen.');
      const number = String(lessons.length + 1).padStart(String(ids.length).length, '0');
      const title = Array.from(summary.title).slice(0, 55).join('').replace(/[\\/:\x00-\x1f\x7f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069<>|"?*]/g, '-');
      const path = portablePath(number + ' - ' + title + '.tafelraum');
      const hash = createHash('sha256');
      const stream = blob.stream().pipeThrough(new TransformStream({
        transform(chunk, controller) { hash.update(chunk); controller.enqueue(chunk); },
      }));
      const entry = await zip.add(path, stream, { level: 0, signal });
      await recordReview?.(summary, entry.offset, blob.size);
      await unlink(child);
      lessons.push({ path, title: summary.title, bytes: blob.size, sha256: hash.digest('hex'), empty: summary.empty });
      sharedShelf ||= summary.sharedShelf;
      openedCovers ||= summary.openedCovers;
    }
    const manifest = jsonBytes({ format: 'tafelraum-selection', formatVersion: 1, lessons });
    await zip.add('sammlung.json', new BlobReader(new Blob([manifest])), { level: 3, signal });
    await zip.close();
    return { title: 'Tafelraum', lessons, sharedShelf, openedCovers, items: [], counts: {}, links: [] };
  } catch (error) {
    if (!signal.aborted && lessons.length < ids.length && error instanceof Error) error.selectionIndex = lessons.length;
    output.destroy();
    throw error;
  }
}

// Only for our own level-0 writer above. The offset and byte count never come
// from the webview. A Blob slice lets the v1 reader seek without another copy.
export async function selectionChild(file, {offset, bytes}) {
  const blob = await openAsBlob(file);
  const header = Buffer.from(await blob.slice(offset,offset+30).arrayBuffer());
  if (header.length !== 30 || header.readUInt32LE(0) !== 0x04034b50 || header.readUInt16LE(8) !== 0) fail();
  const start = offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  if (start + bytes > blob.size) fail();
  return blob.slice(start, start + bytes);
}
