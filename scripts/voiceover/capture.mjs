import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { waveHeader } from '../lesson-audio.mjs';
import { speechModel, speechTranscriptMatches } from '../lesson-realtime.mjs';
import { livePrompt, recordLive } from './live.mjs';
import { recordRealtime } from './realtime.mjs';

const [file, out, trigger] = process.argv.slice(2);
const {provider, voice, cues, instructions, maxSeconds} = JSON.parse(await readFile(file, 'utf8'));
const apiKey = process.env.OPENAI_API_KEY;
const record = provider === 'live' ? recordLive : provider === 'realtime' ? recordRealtime : null;
if (provider !== 'live' && maxSeconds !== undefined) throw Error('maxSeconds requires Live.');
if (!record || !apiKey || !voice || !Array.isArray(cues) || !cues.length ||
    cues.some(c => typeof c.id !== "string" || !/^[a-zA-Z][\w-]*$/.test(c.id) || !c.text?.trim()) || new Set(cues.map(c => c.id)).size !== cues.length)
  throw Error('Expected credentials, provider, voice and unique cues.');
const text = cues.map(c => c.text).join('\n\n');
if (provider !== 'live' && cues.some(c => c.direction !== undefined)) throw Error('Direction requires Live.');
if (provider === 'live') livePrompt(text, cues); // validate before creating a take directory
const model = provider === 'live' ? 'gpt-live-1.2' : speechModel;
const triggerPcm = trigger ? await readFile(trigger) : undefined;
await mkdir(out);
const startedAt = new Date().toISOString();
const start = performance.now();
const {pcm, transcript, events, seconds, usage} = await record({apiKey, model, voice, text, cues, instructions, triggerPcm, maxSeconds});
const wallMs = Math.round(performance.now() - start);
const scriptSha256 = createHash('sha256').update(text).digest('hex');
const format = {container: 'wav', encoding: 'pcm_s16le', sampleRate: 24000, channels: 1};
const wav = Buffer.concat([waveHeader(24000, pcm.length), pcm]);
const matches = speechTranscriptMatches(text, transcript);
const sha256 = createHash('sha256').update(wav).digest('hex');
await writeFile(join(out, 'original.wav'), wav, {flag:'wx'});
await writeFile(join(out, 'take.json'), JSON.stringify({
  provider, model, voice, instructions, cues: cues.map(({id, text, direction}) => ({id, text, direction})),
  startedAt, wallMs, seconds, maxSeconds, format, scriptSha256, sha256, matches, transcript, events, usage,
}, null, 2), {flag:'wx'});
if (!matches) throw Error('Transcript mismatch. Take retained for review.');
