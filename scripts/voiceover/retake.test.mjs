import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { waveHeader } from '../lesson-audio.mjs';

const script = fileURLToPath(new URL('./retake.mjs', import.meta.url));
const cues = ['a', 'b', 'c', 'd'].map(id => ({ id, text: 'Satz ' + id }));
const request = { provider: 'live', voice: 'marin', instructions: 'Ruhig.', cues };
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'retake-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const run = (...args) => promisify(execFile)(process.execPath, [script, ...args], { cwd: root });
  const put = (file, obj) => writeFile(join(root, file), JSON.stringify(obj));
  const read = async file => JSON.parse(await readFile(join(root, file), 'utf8'));
  await put('request.json', request);
  return { root, run, put, read };
}

test('retake requests retain neighbours and change only the requested text', async t => {
  const { root, run, read } = await setup(t);
  await writeFile(join(root, 'text.txt'), 'Korrektur.\n');
  await run('request.json', 'b', 'new.json', 'text.txt');
  assert.deepEqual(await read('new.json'), { ...request, cues: [cues[0], { id: 'b', text: 'Korrektur.' }, cues[2]] });
  await run('request.json', 'd', 'last.json');
  assert.deepEqual((await read('last.json')).cues, cues.slice(2));
  await assert.rejects(run('request.json', 'a', 'last.json'), /EEXIST/);
  await assert.rejects(run('request.json', 'x', 'bad.json'), /Unknown cue/);
});

test('selection preserves pauses and other clips, rejects unsafe or stale takes', async t => {
  const { root, run, put, read } = await setup(t);
  async function recording(folder, lines, value) {
    const wav = Buffer.concat([waveHeader(24000, 32), Buffer.alloc(32, value)]);
    const sha256 = createHash('sha256').update(wav).digest('hex');
    await writeFile(join(root, folder, 'original.wav'), wav);
    const clips = lines.map(({ id }, i) => ({
      id, source: 'original.wav', sha256, start: 4 * i, end: 4 * i + 4, pauseMs: value,
    }));
    await put(join(folder, 'plan.json'), { sampleRate: 24000, clips });
    await put(join(folder, 'take.json'), { sha256, matches: true, cues: lines, transcript: lines.map(c => c.text).join(' ') });
    return clips;
  }
  const base = await recording('.', cues, 0);
  await mkdir(join(root, 'v2'));
  const next = await recording('v2', cues.slice(1), 5);
  const select = folder => run('--select', 'request.json', 'c', 'plan.json', folder, 'edited.json');
  await symlink(join(root, 'v2'), join(root, 'link'));
  for (const path of ['link', '../v2', '/v2', 'v2/..']) await assert.rejects(select(path), /Invalid take path/);
  await put('request.json', { ...request, cues: [{ id: 'c', text: 'Anders.' }] });
  await assert.rejects(select('v2'), /current script/);
  await put('request.json', request);
  await select('v2');
  assert.deepEqual((await read('edited.json')).clips, [
    base[0], base[1], { ...next[1], source: 'v2/original.wav', pauseMs: 0 }, base[3],
  ]);
  assert.deepEqual((await read('plan.json')).clips, base);
});

test('offline chapter preparation keeps directions through a contextual retake', async t => {
  const {root, run, put, read} = await setup(t);
  const prepare = fileURLToPath(new URL('./prepare.mjs', import.meta.url));
  const prepareAt = () => promisify(execFile)(process.execPath,
    [prepare, '.', 'requests', 'profile.json', 'directions.json'], {cwd:root});
  await put('profile.json', {provider:'live', voice:'flitz', instructions:'Ruhig.'});
  await put('directions.json', {b:'Kurze Denkpause.'});
  await put('narration.json', Object.fromEntries(cues.map(c => [c.id, c.text])));
  await put('chapters.json', [{id:'test', cues:['a','b','b','d']}]);
  await assert.rejects(prepareAt(), /repeated cue/);
  await put('chapters.json', [{id:'test', cues:['a','b','c','d']}]);
  await prepareAt();
  await assert.rejects(prepareAt(), /EEXIST/);
  await run('requests/01-test.json', 'b', 'pickup.json');
  assert.deepEqual((await read('pickup.json')).cues,
    [cues[0], {...cues[1], direction:'Kurze Denkpause.'}, cues[2]]);
});
