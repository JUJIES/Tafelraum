// Approve one locally auditioned take. No credentials or generation at build time.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, renameSync, rmSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
const root = fileURLToPath(new URL('.', import.meta.url));
const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));
const lines = read('narration.json');
const manifest = read('recordings.json');
const audio = join(root, 'audio');
const signature = (id) =>
  createHash('sha256')
    .update(lines[id])
    .update('\0')
    .update(readFileSync(join(audio, id + '.mp3')))
    .digest('hex');
const [action, id, input] = process.argv.slice(2);
if (action === '--accept' && Object.hasOwn(lines, id) && input) {
  const temp = join(audio, '.' + id + '-' + process.pid + '.mp3');
  try {
    execFileSync('ffmpeg', [
      '-nostdin',
      '-v',
      'error',
      '-xerror',
      '-i',
      resolve(input),
      '-map',
      '0:a:0',
      '-map_metadata',
      '-1',
      '-ac',
      '1',
      '-ar',
      '24000',
      '-codec:a',
      'libmp3lame',
      '-b:a',
      '96k',
      temp,
    ]);
    const seconds = Number(
      execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', temp]),
    );
    if (!(seconds > 0.25 && seconds < 60)) throw Error('Check the length of the recording.');
    renameSync(temp, join(audio, id + '.mp3'));
    manifest[id] = signature(id);
    writeFileSync(join(root, 'recordings.json'), JSON.stringify(manifest, null, 2) + '\n');
    console.log(id, seconds.toFixed(2) + 's');
  } finally {
    rmSync(temp, { force: true });
  }
} else if (action) throw Error('Usage: node pilot/recordings.mjs [--accept STEP REVIEWED.wav]');
else {
  const files = readdirSync(audio)
    .filter((f) => f.endsWith('.mp3'))
    .map((f) => f.slice(0, -4));
  const stale = [...new Set([...Object.keys(lines), ...Object.keys(manifest), ...files])].filter(
    (key) => !Object.hasOwn(lines, key) || !files.includes(key) || manifest[key] !== signature(key),
  );
  if (stale.length) throw Error('Review narration and recording for ' + stale.join(', '));
  console.log('Verified ' + files.length + ' caption/recording pairs');
}
