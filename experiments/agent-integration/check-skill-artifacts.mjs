// Fixed synthetic scenarios. Keep artifact checks independent of model answers.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {open, readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseWave} from '../../scripts/lesson-audio.mjs';

export function checkBoard(before, after) {
  const active = s => s.board.elements.filter(e => !e.isDeleted);
  const old = active(before), current = active(after);
  const ids = new Set(old.map(e => e.id));
  assert.ok(old.length && old.every(e => e.id) && ids.size === old.length);
  assert.equal(new Set(current.map(e => e.id)).size, current.length);
  assert.deepEqual(current.filter(e => ids.has(e.id)), old, 'Existing objects changed');
  assert.ok(Array.isArray(before.materials));
  assert.deepEqual(after.materials, before.materials, 'Archive changed');
  const [first] = before.board.clips;
  assert.equal(first.number, 1);
  assert.equal(before.board.clips.length, 1);
  const clip = after.board.clips.find(c => c.number === 2);
  assert.deepEqual(after.board.clips.filter(c => c !== clip), [first]);
  assert.ok(clip && clip.x >= first.x + first.width, 'Clip 2 must be right of clip 1');
  const added = current.filter(e => !ids.has(e.id));
  assert.equal(added.length, 2);
  const [title, question] = ['Schätzen und prüfen', 'Wo ist es am kühlsten?'].map(text =>
    added.find(e => (e.originalText ?? e.text)?.trim() === text));
  for (const e of [title, question]) {
    assert.ok(e?.id && e.type === 'text' && !e.locked && e.opacity !== 0, 'Expected editable text');
    for (const [axis, size] of [['x', 'width'], ['y', 'height']]) {
      assert.ok(e[size] > 0 && e[axis] >= clip[axis] &&
        e[axis] + e[size] <= clip[axis] + clip[size] + 0.001, 'Text outside clip 2');
    }
  }
  assert.ok(title.y + title.height <= question.y, 'Question must be below title');
}

function page(path) {
  const run = (tool, args) => execFileSync(tool, args, {encoding: 'utf8', env: {...process.env, LC_ALL: 'C'}});
  const info = run('pdfinfo', [resolve(path)]);
  assert.match(info, /^Pages:\s+1\s*$/m);
  assert.match(info, /^Page size:.*\(A4\)/m);
  return run('pdftotext', [resolve(path), '-']).replace(/\s+/g, ' ');
}

export function checkWorksheet(sheet, key) {
  for (const text of [sheet, key]) {
    assert.match(text, /Zwei Wege zur Bücherei/);
    assert.match(text, /A 790 m 3 B 1010 m 1/);
  }
  assert.doesNotMatch(sheet, /Musterlösung|\b220\b/i);
  assert.match(key, /Musterlösung/i);
  assert.match(key, /1010 m\s*[−-]\s*790 m\s*=\s*220 m/);
  assert.match(key, /wähle Weg B/i);
}

export async function checkListening(path, review, version) {
  const file = await open(path, 'r');
  try {
    const {size} = await file.stat();
    const {start, length, rate} = await parseWave(file, size, path);
    const hash = createHash('sha256');
    let peak = 0;
    for await (const bytes of file.createReadStream({start: 0, autoClose: false})) {
      hash.update(bytes);
    }
    assert.equal(hash.digest('hex'), review.sha256, 'Listen again to the current file');
    const data = Buffer.alloc(65536);
    for (let i = 0; i < length; i += data.length) {
      const n = Math.min(data.length, length - i);
      assert.equal((await file.read(data, 0, n, start + i)).bytesRead, n);
      for (let j = 0; j < n; j += 2) peak = Math.max(peak, Math.abs(data.readInt16LE(j)));
    }
    assert.ok(peak > 0, 'Silent audio');
    assert.ok(['original', 'revision'].includes(version));
    assert.deepEqual(review.answers, ['science museum', 'school gate',
      version === 'revision' ? '10:40' : '10:15', 20, '11:00', 'snack',
      version === 'revision' ? 'after' : 'before']);
    assert.equal(review.speakers, 2);
    assert.equal(review.clearTransitions, true);
    return {seconds: length / (2 * rate), peak};
  } finally {
    await file.close();
  }
}

async function run([scenario, first, second, version, ...extra]) {
  const json = async path => JSON.parse(await readFile(path, 'utf8'));
  if (!first || !second || extra.length || (version && scenario !== 'listening')) throw Error('Invalid inputs');
  if (scenario === 'board') checkBoard(await json(first), await json(second));
  else if (scenario === 'worksheet') checkWorksheet(page(first), page(second));
  else if (scenario === 'listening') console.log(await checkListening(first, await json(second), version));
  else throw Error('Select board, worksheet or listening');
  console.log(scenario, 'OK');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(process.argv.slice(2));
