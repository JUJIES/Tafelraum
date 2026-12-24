import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { prepareNarration, waveHeader } from '../lesson-audio.mjs';
import { renderTimeline } from './timeline.mjs';

const [file, out] = process.argv.slice(2);
if (process.argv.length !== 4) throw Error('Usage: node html.mjs plan.json NEWDIR');
const plan = JSON.parse(await readFile(file, 'utf8'));
const title = plan.title ?? 'Tafelraum';
if (typeof title !== 'string' || !title.trim() || title.length > 160) throw Error('Invalid title.');
const { wav, cues } = await renderTimeline(plan, dirname(file));

await mkdir(out);
try {
  const voice = join(out, 'voice');
  await mkdir(voice);
  for (const [i, cue] of cues.entries()) {
    // The master already contains silence. Give it to the preceding scene.
    const next = cues[i + 1];
    const pcm = wav.subarray(44 + cue.start * 2, next ? 44 + next.start * 2 : wav.length);
    const name = String(i + 1).padStart(2, '0') + '.wav';
    await writeFile(join(voice, name), Buffer.concat([waveHeader(plan.sampleRate, pcm.length), pcm]), { flag: 'wx' });
  }
  const durations = await prepareNarration(voice, out);
  const timing = JSON.stringify({ title, durations, audio: true });
  await writeFile(join(out, 'timing.js'), 'window.timing = ' + timing + ';\n', { flag: 'wx' });
} catch (error) {
  await rm(out, { recursive: true, force: true });
  throw error;
}
