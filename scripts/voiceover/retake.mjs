import { lstat, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { speechTranscriptMatches } from '../lesson-realtime.mjs';
import { renderTimeline } from './timeline.mjs';

const read = async file => JSON.parse(await readFile(file, 'utf8'));
const save = (file, value) => writeFile(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });

function target(cues, id) {
  if (!Array.isArray(cues) || cues.some(c => !/^[a-zA-Z][\w-]*$/.test(c.id) ||
      typeof c.id !== 'string' || typeof c.text !== 'string' || !c.text.trim()) ||
      new Set(cues.map(c => c.id)).size !== cues.length) throw Error('Invalid or duplicate cues.');
  const index = cues.findIndex(c => c.id === id);
  if (index < 0) throw Error('Unknown cue: ' + id);
  return index;
}

async function prepare(input, id, output, textFile) {
  const { provider, voice, instructions, cues } = await read(input);
  const index = target(cues, id);
  if (textFile) {
    const text = (await readFile(textFile, 'utf8')).trim();
    if (!text) throw Error('Empty replacement text.');
    cues[index].text = text;
  }
  await save(output, { provider, voice, instructions,
    cues: cues.slice(Math.max(index - 1, 0), index + 2).map(({ id, text, direction }) => ({ id, text, direction })),
  });
}

// Keep metadata and WAV paths rooted beside the edit plan, including on Windows.
async function takeFile(root, folder, file) {
  let path = root;
  for (const part of [...folder.split('/'), file]) {
    if (!part || part === '.' || part === '..' || /[\\:\0]/.test(part)) throw Error('Invalid take path.');
    path = join(path, part);
    const stat = await lstat(path);
    if (stat.isSymbolicLink() || !(part === file ? stat.isFile() : stat.isDirectory()))
      throw Error('Invalid take path.');
  }
  return read(path);
}

async function select(input, id, base, folder, output) {
  const root = dirname(resolve(base));
  if (dirname(resolve(output)) !== root) throw Error('Save the new plan beside the base plan.');
  const { cues } = await read(input);
  const expected = cues[target(cues, id)];
  const plan = await read(base);
  const index = plan.clips.findIndex(c => c.id === id);
  if (index < 0) throw Error('Missing target in base plan.');
  const take = await takeFile(root, folder, 'take.json');
  const next = await takeFile(root, folder, 'plan.json');
  const position = target(take.cues, id);
  const clip = next.clips[position];
  if (take.matches !== true || take.cues[position].text !== expected.text ||
      !speechTranscriptMatches(take.cues.map(c => c.text).join('\n\n'), take.transcript))
    throw Error('Retake does not match the current script.');
  if (next.sampleRate !== plan.sampleRate || next.clips.length !== take.cues.length ||
      next.clips.some((c, i) => c.id !== take.cues[i].id) ||
      clip.source !== 'original.wav' || clip.sha256 !== take.sha256)
    throw Error('Retake plan does not match the recording.');
  plan.clips[index] = { ...clip, source: folder + '/original.wav', pauseMs: plan.clips[index].pauseMs ?? 0 };
  // Reuse the renderer's WAV, hash, path and sample-bound checks before saving.
  await renderTimeline(plan, root);
  await save(output, plan);
}

const args = process.argv.slice(2);
if (args[0] === '--select' && args.length === 6) await select(...args.slice(1));
else if (args[0] !== '--select' && [3, 4].includes(args.length)) await prepare(...args);
else throw Error('retake.mjs REQUEST ID OUT [TEXT_FILE] or retake.mjs --select REQUEST ID PLAN TAKE_SUBDIR OUT');
