import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { waveHeader } from '../lesson-audio.mjs';
import { renderTimeline } from './timeline.mjs';

const [file, out] = process.argv.slice(2);
const plan = JSON.parse(await readFile(file, 'utf8'));
const { wav, cues } = await renderTimeline(plan, dirname(file));
for (const { id, pauseMs } of cues) {
  if (!/^[a-zA-Z][\w-]*$/.test(id) || !Number.isInteger(pauseMs) || pauseMs > 10000)
    throw Error('Invalid lesson cue or pause: ' + id);
}
await mkdir(out);
const save = (name, data) => writeFile(join(out, name), data, {flag: 'wx'});
await save('_master.wav', wav);
for (const {id, start, end} of cues) {
  const pcm = wav.subarray(44 + start * 2, 44 + end * 2);
  await save(id + '.wav', Buffer.concat([waveHeader(plan.sampleRate, pcm.length), pcm]));
}
await save('edit.json', JSON.stringify({cues}, null, 2));
const pauses = Object.fromEntries(cues.map(c => [c.id, c.pauseMs]));
await save('pauseAfterMs.json', JSON.stringify(pauses, null, 2) + '\n');
