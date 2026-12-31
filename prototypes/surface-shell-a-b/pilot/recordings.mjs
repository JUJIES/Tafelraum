// Approve one locally auditioned take. No credentials or generation at build time.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
const tutorials = fileURLToPath(new URL('./tutorials/', import.meta.url));
const folders = readdirSync(tutorials, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(tutorials, entry.name, 'index.ts')))
  .map((entry) => entry.name);
// The preview imports this module for verification only.
const direct = resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url);
const args = direct ? process.argv.slice(2) : [];
const selected = args[0] === '--lesson' ? args.splice(0, 2)[1] : undefined;
if (direct && process.argv[2] === '--lesson' && !selected) throw Error('Expected --lesson ID');
if (!folders.length || (selected && !folders.includes(selected))) throw Error('Unknown or missing tutorial');
if (args.length && !selected && folders.length !== 1)
  throw Error('Choose a tutorial with --lesson ID before accepting a recording.');
const locale = args[0] === '--locale' ? args.splice(0, 2)[1] ?? '' : undefined;
if (locale !== undefined && (!selected || !['de', 'en'].includes(locale)))
  throw Error('Expected --lesson ID --locale de|en');
for (const folder of selected ? [selected] : folders) {
  const hasEnglish = existsSync(join(tutorials, folder, 'en', 'narration.json'));
  if (locale === 'en' && !hasEnglish) throw Error('No English narration for ' + folder);
  if (locale !== 'en') check(folder);
  if (locale === 'en' || (!locale && !args.length && hasEnglish)) check(folder + '/en');
}

function check(folder) {
  const root = join(tutorials, folder);
  const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));
  const lines = read('narration.json');
  const manifest = existsSync(join(root, 'recordings.json')) ? read('recordings.json') : {};
  const audio = join(root, 'audio');
  const signature = (id) =>
    createHash('sha256')
      .update(lines[id])
      .update('\0')
      .update(readFileSync(join(audio, id + '.mp3')))
      .digest('hex');
  const [action, id, input] = args;
  if (Object.keys(lines).some((key) => !/^[a-zA-Z0-9_-]+$/.test(key)))
    throw Error('Invalid cue ID in ' + folder);
  if (action === '--accept' && Object.hasOwn(lines, id) && input) {
    mkdirSync(audio, { recursive: true });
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
  } else if (action)
    throw Error('Usage: node pilot/recordings.mjs [--lesson ID [--locale de|en]] [--accept STEP REVIEWED.wav]');
  else {
    if (!existsSync(audio) && !Object.keys(manifest).length) return;
    const files = readdirSync(audio)
      .filter((f) => f.endsWith('.mp3'))
      .map((f) => f.slice(0, -4));
    const stale = [...new Set([...Object.keys(lines), ...Object.keys(manifest), ...files])].filter(
      (key) => !Object.hasOwn(lines, key) || !files.includes(key) || manifest[key] !== signature(key),
    );
    if (stale.length)
      throw Error('Review narration and recording for ' + folder + ': ' + stale.join(', '));
    console.log(folder + ': verified ' + files.length + ' caption/recording pairs');
  }
}
