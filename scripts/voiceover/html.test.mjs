import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { waveHeader } from '../lesson-audio.mjs';
import { renderTimeline } from './timeline.mjs';

test('HTML scene WAVs partition the master including explicit and trailing pauses exactly once', async t => {
  const root = await mkdtemp(join(tmpdir(), 'html-voice-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const original = Buffer.concat([waveHeader(24000, 4800), Buffer.alloc(4800, 7)]);
  await writeFile(join(root, 'original.wav'), original);
  const sha256 = createHash('sha256').update(original).digest('hex');
  const clips = [250, 0, 100].map((pauseMs, i) => ({
    id: 'cue' + i, source: 'original.wav', sha256, start: 0, end: 2400, pauseMs,
  }));
  const plan = { title: 'Drei Szenen', sampleRate: 24000, clips };
  await writeFile(join(root, 'plan.json'), JSON.stringify(plan));
  const run = () => promisify(execFile)(process.execPath, [
    fileURLToPath(new URL('./html.mjs', import.meta.url)), 'plan.json', 'out',
  ], { cwd: root });
  await run();
  await assert.rejects(run(), /EEXIST/);
  const out = join(root, 'out');
  assert.deepEqual((await readdir(join(out, 'voice'))).sort(), ['01.wav', '02.wav', '03.wav']);
  for (const [i, clip] of clips.entries()) {
    const scene = await readFile(join(out, 'voice', '0' + (i + 1) + '.wav'));
    assert.deepEqual(scene.subarray(44), Buffer.concat([original.subarray(44), Buffer.alloc(48 * clip.pauseMs)]));
  }
  assert.deepEqual(await readFile(join(out, 'narration.wav')), (await renderTimeline(plan, root)).wav);
  assert.equal(await readFile(join(out, 'timing.js'), 'utf8'),
    'window.timing = {"title":"Drei Szenen","durations":[0.35,0.1,0.2],"audio":true};\n');
});
