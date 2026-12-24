// Offline only. Preparing requests never starts a recording.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { livePrompt } from './live.mjs';

const read = async file => JSON.parse(await readFile(file, 'utf8'));
const [lesson, output, profile, directions] = process.argv.slice(2);
if (!lesson || !output || !profile) throw Error('Expected LESSON OUTPUT PROFILE [DIRECTIONS]');
const { provider, voice, instructions, directions: defaults = {} } = await read(profile);
if (provider !== 'live' || !voice?.trim() || !instructions?.trim()) throw Error('Invalid Live profile.');
const chapters = await read(join(lesson, 'chapters.json'));
const lines = await read(join(lesson, 'narration.json'));
const notes = directions ? { ...defaults, ...await read(directions) } : defaults;
const remaining = new Set(Object.keys(lines));
if (!remaining.size || Object.keys(notes).some(id => !remaining.has(id))) throw Error('Check caption and direction IDs.');
const requests = chapters.map(({ id, cues }, index) => {
  if (typeof id !== 'string' || !/^[a-zA-Z][\w-]*$/.test(id) || !Array.isArray(cues) || !cues.length) throw Error('Invalid chapter.');
  const parts = cues.map(key => {
    if (typeof key !== 'string' || !/^[a-zA-Z][\w-]*$/.test(key) || !remaining.delete(key) || !lines[key]?.trim())
      throw Error('Missing or repeated cue: ' + key);
    return { id: key, text: lines[key], direction: Object.hasOwn(notes, key) ? notes[key] : undefined };
  });
  livePrompt(parts.map(part => part.text).join('\n\n'), parts);
  return [String(index + 1).padStart(2, '0') + '-' + id + '.json', { provider, voice, instructions, cues: parts }];
});
if (remaining.size) throw Error('Missing from chapters: ' + [...remaining].join(', '));
await mkdir(output);
for (const [file, request] of requests)
  await writeFile(join(output, file), JSON.stringify(request, null, 2) + '\n', {flag: 'wx'});
