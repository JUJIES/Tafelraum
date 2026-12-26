import {execFile} from 'node:child_process';
import {open, writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {extname, join} from 'node:path';
import {promisify} from 'node:util';
import {kitRoot, packaged, mediaRuntime} from './host-layout.mjs';
import {withMaterialSnapshot, withMaterialStaging, copyMaterialSource, bindMaterialDirectory, publishMediaFile} from './workspace-material.mjs';

const exec = promisify(execFile);
export const maxClipSeconds = 180; // Bound local decoding and per-clip context size (8.64 MB PCM before base64).
export const maxSourceBytes = 128 * 1024 * 1024;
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
async function decodeClip(workspace, stagingRoot, args, signal) {
  const {path, startSeconds = 0, durationSeconds} = args ?? {};
  if (typeof path !== 'string' || !path.trim()) {
    throw Error('Relativer Audiopfad fehlt. In Code Mode erfolgreiche JSON-Antwort einmal mit JSON.parse(result) lesen. Für Schnitt oder wiedergeöffnete Datei path, für Sprachaufnahmen files[i].path verwenden.');
  }
  const format = formats.get(extname(path).slice(1).toLowerCase());
  if (!format || path.includes('\0')
    || Object.keys(args).some(key => !['path', 'startSeconds', 'durationSeconds'].includes(key))
    || !Number.isFinite(startSeconds) || startSeconds < 0
    || (durationSeconds !== undefined && (!Number.isFinite(durationSeconds)
      || durationSeconds <= 0 || durationSeconds > maxClipSeconds))) {
    throw Error('Wähle eine lokale Audio- oder MP4-Datei und einen gültigen Ausschnitt bis 180 Sekunden.');
  }
  return withMaterialSnapshot({sourceRoot: workspace, sourcePath: path, stagingRoot, signal,
    packageFolder: false, maxBytes: maxSourceBytes, timeout: 30_000}, async source => {
    return decodePcm(source, format, startSeconds, durationSeconds, signal);
  });
}

// Call only on the private snapshot shared by the requested modalities.
export async function decodeAudio(source, format, startSeconds, durationSeconds, signal) {
  const {clip} = await decodePcm(source, format, startSeconds, durationSeconds, signal);
  return audioInput(clip);
}

async function decodePcm(source, format, startSeconds, durationSeconds, signal) {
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
    return {clip, rate, startSeconds: startSample / rateHz};
  } finally { await file.close(); }
}

function audioInput(clip) {
  return [{type: 'inputAudio', audioUrl: 'data:audio/wav;base64,' + clip.toString('base64')}];
}

export async function listenToAudio(workspace, stagingRoot, args, signal) {
  const {clip} = await decodeClip(workspace, stagingRoot, args, signal);
  return audioInput(clip);
}

// A level measurement only. A quiet interval may also be inside a sentence.
// Report positions on the source timeline so the same clip can be auditioned.
export async function measureSpeech(workspace, stagingRoot, args, signal) {
  const {wordCount, ...source} = args ?? {};
  if (wordCount !== undefined && (!Number.isSafeInteger(wordCount) || wordCount < 1)) {
    throw Error('Gib die Wortzahl des Ausschnitts als positive ganze Zahl an.');
  }
  const {clip, rate, startSeconds} = await decodeClip(workspace, stagingRoot, source, signal);
  const pcm = clip.subarray(44);
  const samples = pcm.length / 2;
  const frame = Math.round(rate * 0.005);
  const rmsFloor = 100; // About -50 dBFS for signed PCM16. Tuned for clean synthetic speech.
  const minQuiet = Math.round(rate * 0.15);
  const seconds = count => Number((count / rate).toFixed(6));
  const position = index => Number((startSeconds + index / rate).toFixed(6));
  const quietIntervals = [];
  let first, last;
  let quietSamples = 0;
  for (let i = 0; i < samples; i += frame) {
    const end = Math.min(i + frame, samples);
    let sum = 0;
    for (let j = i; j < end; j++) sum += pcm.readInt16LE(2 * j) ** 2;
    if (sum <= rmsFloor ** 2 * (end - i)) continue;
    first ??= i;
    if (last !== undefined && i - last >= minQuiet) {
      quietSamples += i - last;
      quietIntervals.push({startSeconds: position(last), endSeconds: position(i), durationSeconds: seconds(i - last)});
    }
    last = end;
  }
  const result = {startSeconds, durationSeconds: seconds(samples), activityDetected: first !== undefined};
  if (!result.activityDetected) return result;
  const active = last - first - quietSamples;
  return {...result, leadingQuietSeconds: seconds(first), trailingQuietSeconds: seconds(samples - last),
    activeSeconds: seconds(active), quietIntervals,
    ...(wordCount !== undefined && {wordCount, wordsPerSecond: Number((wordCount * rate / samples).toFixed(3)),
      wordsPerActiveSecond: Number((wordCount * rate / active).toFixed(3))})};
}

// A local, non-destructive edit. All inputs go through the same bounded decoder
// as listening. No caller-supplied paths enter the filter graph or output name.
export async function editSpeech(workspace, staging, args, signal, checkAccess) {
  const {clips} = args ?? {};
  if (!mediaRuntime || !staging || !Array.isArray(clips) || !clips.length || clips.length > 48 ||
      Object.keys(args).some(key => key !== 'clips')) throw Error('Wähle 1–48 lokale Sprachabschnitte.');
  const checkWorkspace = await bindMaterialDirectory(workspace);
  const rate = 24000;
  return withMaterialStaging('speech-', async directory => {
    const parts = [], timeline = [];
    let samples = 0;
    for (const [index, item] of clips.entries()) {
      await checkAccess(signal);
      await checkWorkspace();
      const {tempo = 1, pauseAfter = 0, ...source} = item ?? {};
      if (!Number.isFinite(tempo) || tempo < 0.8 || tempo > 1.25 ||
          !Number.isFinite(pauseAfter) || pauseAfter < 0 || pauseAfter > 30) {
        throw Error('Tempo 0,8–1,25 und zusätzliche Pause 0–30 Sekunden wählen.');
      }
      const {clip} = await decodeClip(workspace, staging, source, signal);
      let pcm = clip.subarray(44);
      if (tempo !== 1) {
        const path = join(directory, index + '.wav');
        await writeFile(path, clip, {flag:'wx', mode:0o600, signal});
        const {stdout} = await exec(join(mediaRuntime, 'ffmpeg'), [
          '-nostdin','-v','error','-protocol_whitelist','file,pipe','-f','wav','-i',path,
          '-af','atempo=' + tempo,'-f','s16le','pipe:1',
        ], {encoding:'buffer', signal, maxBuffer:12*1024*1024, timeout:30000, env:{PATH:'/usr/bin:/bin'}});
        pcm = stdout;
      }
      if (!pcm.length || pcm.length % 2) throw Error('Leerer Sprachabschnitt.');
      const start = samples;
      samples += pcm.length / 2;
      timeline.push({startSeconds:start/rate, endSeconds:samples/rate});
      const pause = Math.round(pauseAfter * rate);
      samples += pause;
      if (samples > 600 * rate) throw Error('Sprachfassung länger als zehn Minuten.');
      parts.push(pcm, Buffer.alloc(pause * 2));
    }
    const {waveHeader} = await import(packaged
      ? new URL('scripts/lesson-audio.mjs', kitRoot) : '../../scripts/lesson-audio.mjs');
    const path = 'media-' + randomUUID() + '.wav';
    await writeFile(join(directory, path), Buffer.concat([waveHeader(rate, samples * 2), ...parts]),
      {flag:'wx', mode:0o600, signal});
    await checkAccess(signal);
    await publishMediaFile(directory, path, workspace, checkWorkspace, signal);
    return {path, durationSeconds:samples/rate, timeline};
  }, staging);
}
