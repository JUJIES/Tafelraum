import {execFile} from 'node:child_process';
import {open, writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {extname, join} from 'node:path';
import {promisify} from 'node:util';
import {kitRoot, packaged, mediaRuntime} from './host-layout.mjs';
import {withMaterialSnapshot, withMaterialStaging, copyMaterialSource, bindMaterialDirectory} from './workspace-material.mjs';

const exec = promisify(execFile);
export const maxClipSeconds = 180; // Bound local decoding and per-clip context size (8.64 MB PCM before base64).
const maxSourceBytes = 128 * 1024 * 1024;
export const mediaTypes = new Map([
  ['.mp3', 'audio/mpeg'], ['.m4a', 'audio/mp4'], ['.aac', 'audio/aac'],
  ['.wav', 'audio/wav'], ['.ogg', 'audio/ogg'], ['.oga', 'audio/ogg'], ['.opus', 'audio/ogg'],
  ['.webm', 'audio/webm'], ['.flac', 'audio/flac'], ['.mp4', 'video/mp4'],
]);

export function attachmentMediaType(name, bytes) {
  const extension = extname(name).toLowerCase();
  const header = bytes.toString('latin1', 0, 12);
  const sync = bytes[0] === 255;
  const matches = {
    wav: header.startsWith('RIFF') && header.endsWith('WAVE'),
    mp3: header.startsWith('ID3') || (sync && (bytes[1] & 0xe6) === 0xe2),
    mov: header.slice(4, 8) === 'ftyp',
    aac: sync && (bytes[1] & 0xf6) === 0xf0,
    ogg: header.startsWith('OggS'),
    flac: header.startsWith('fLaC'),
    matroska: bytes.subarray(0, 4).toString('hex') === '1a45dfa3',
  };
  if (matches[formats.get(extension.slice(1))]) return mediaTypes.get(extension);
}

const formats = new Map(Object.entries({
  wav: 'wav', mp3: 'mp3', mp4: 'mov', m4a: 'mov', aac: 'aac', flac: 'flac',
  ogg: 'ogg', oga: 'ogg', opus: 'ogg', webm: 'matroska',
}));

export async function audioWorkingCopy(file, workspace, staging, signal) {
  const name = 'source' + extname(file.name).toLowerCase();
  const outer = 'attachment-' + randomUUID();
  const check = await bindMaterialDirectory(workspace);
  await withMaterialStaging('audio-source-', async directory => {
    await writeFile(join(directory, name), Buffer.from(file.data, 'base64'), {mode: 0o600, flag: 'wx', signal});
    await check();
    await copyMaterialSource({sourceRoot: directory, sourcePath: name, destinationRoot: workspace,
      outer, packageFolder: false, signal, maxBytes: file.size, timeout: 10000});
    await check();
  }, staging);
  return outer + '/' + name;
}

// Decode a single frame from a verified local MP4, without starting playback.
export async function videoPoster(path, signal) {
  if (!mediaRuntime) throw Error('Vorschau nicht verfügbar');
  const {stdout} = await exec(join(mediaRuntime, 'ffmpeg'), [
    '-nostdin', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-f', 'mov', '-i', path,
    '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=608:608:force_original_aspect_ratio=decrease',
    '-c:v', 'png', '-f', 'image2pipe', 'pipe:1',
  ], {signal, timeout: 10000, maxBuffer: 2 * 1024 * 1024, encoding: 'buffer', env: {PATH: '/usr/bin:/bin'}});
  if (!stdout.length) throw Error('Vorschau nicht verfügbar');
  return {name: 'poster.png', type: 'image/png', data: stdout.toString('base64')};
}

export async function videoHasAudio(path, signal) {
  if (!mediaRuntime) return false;
  try {
    const {stdout} = await exec(join(mediaRuntime, 'ffprobe'), ['-v', 'error', '-protocol_whitelist', 'file',
      '-f', 'mov', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', path],
    {signal, timeout: 10000, env: {PATH: '/usr/bin:/bin'}});
    return stdout.trim() === 'audio';
  } catch {
    signal.throwIfAborted();
    return false;
  }
}

// Only a protected copy of an already accessible workspace file reaches the
// macOS decoder. No archive lookup, playback, transcription or provider call.
export async function listenToAudio(workspace, stagingRoot, args, signal) {
  const {path, startSeconds = 0, durationSeconds} = args ?? {};
  const format = typeof path === 'string' && formats.get(extname(path).slice(1).toLowerCase());
  if (!format || path.includes('\0')
    || Object.keys(args).some(key => !['path', 'startSeconds', 'durationSeconds'].includes(key))
    || !Number.isFinite(startSeconds) || startSeconds < 0
    || (durationSeconds !== undefined && (!Number.isFinite(durationSeconds)
      || durationSeconds <= 0 || durationSeconds > maxClipSeconds))) {
    throw Error('Wähle eine lokale Audio- oder MP4-Datei und einen gültigen Ausschnitt bis 180 Sekunden.');
  }
  return withMaterialSnapshot({sourceRoot: workspace, sourcePath: path, stagingRoot, signal,
    packageFolder: false, maxBytes: maxSourceBytes, timeout: 30_000}, async source => {
    const normalized = source + '.pcm.wav';
    // Decode at most one sample beyond the limit, even for compressed video.
    // Force a local container, never allow playlists or URL-based inputs.
    const options = {signal, timeout: 30_000, env: {PATH: '/usr/bin:/bin'}};
    const rateHz = 24000;
    const startSample = Math.round(startSeconds * rateHz);
    const frames = durationSeconds === undefined ? maxClipSeconds * rateHz + 1 : Math.round(durationSeconds * rateHz);
    if (!frames || !Number.isSafeInteger(startSample)) throw Error('Ungültiger Audioausschnitt.');
    try {
      if (mediaRuntime) {
        await exec(join(mediaRuntime, 'ffmpeg'), ['-nostdin', '-v', 'error', '-protocol_whitelist', 'file',
          '-f', format, '-i', source, '-map', '0:a:0', '-vn', '-ss', String(startSample / rateHz),
          '-t', (frames / rateHz).toFixed(6), '-ar', String(rateHz), '-ac', '1', '-c:a', 'pcm_s16le', normalized], options);
      } else {
        await exec('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@24000', '-c', '1', source, normalized], options);
      }
    } catch {
      signal.throwIfAborted();
      throw Error('Audiodatei konnte nicht gelesen werden. Prüfe das Format und die Länge.');
    }
    const {parseWave, waveHeader} = await import(packaged
      ? new URL('scripts/lesson-audio.mjs', kitRoot) : '../../scripts/lesson-audio.mjs');
    const file = await open(normalized, 'r');
    try {
      const {start, length, rate} = await parseWave(file, (await file.stat()).size, 'Hörprobe');
      const offset = mediaRuntime ? 0 : Math.round(startSeconds * rate) * 2;
      if (offset >= length) throw Error('Die Hörprobe beginnt nach dem Aufnahmeende.');
      const bytes = durationSeconds === undefined ? length - offset
        : Math.min(length - offset, Math.round(durationSeconds * rate) * 2);
      if (!bytes || bytes > maxClipSeconds * rate * 2) {
        throw Error('Wähle mit startSeconds und durationSeconds einen Ausschnitt von bis zu 180 Sekunden.');
      }
      const parts = [waveHeader(rate, bytes)];
      for await (const chunk of file.createReadStream({start: start + offset, end: start + offset + bytes - 1,
        autoClose: false, signal})) parts.push(chunk);
      signal.throwIfAborted();
      const clip = Buffer.concat(parts);
      if (clip.length !== bytes + 44) throw Error('Hörprobe ist unvollständig.');
      return [{type: 'inputAudio', audioUrl: 'data:audio/wav;base64,' + clip.toString('base64')}];
    } finally { await file.close(); }
  });
}
