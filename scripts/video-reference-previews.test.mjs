import test from 'node:test';
import assert from 'node:assert/strict';
import {cp, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {videoExamples} from '../prototypes/surface-shell-a-b/agent-kit-contract.mjs';
import {checkVideoPreviews, refreshVideoPreviews} from './video-reference-previews.mjs';

const root = fileURLToPath(new URL('../',import.meta.url));

test('film stills track source edits, missing previews and changes to the shared player', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'film-stills-'));
  t.after(() => rm(temp, {recursive:true, force:true}));
  for (const name of ['docs/agent-video','docs/agent-kit/video-previews.json',
    'scripts/create-explanation.mjs','experiments/agent-integration/explanation-samples.mjs']) {
    await cp(join(root,name), join(temp,name), {recursive:true});
  }
  assert.equal((await checkVideoPreviews(temp)).count, videoExamples.length);
  const scene = join(temp,'docs/agent-video/animationstechniken/wetter.js');
  const weather = 'docs/agent-video/previews/wetter.png';
  const ferry = 'docs/agent-video/previews/faehre.png';
  await writeFile(scene, await readFile(scene, 'utf8') + '\n// Edited scene\n');
  await rm(join(temp,ferry));
  await assert.rejects(checkVideoPreviews(temp), /Stale previews/);
  const result = await refreshVideoPreviews(temp);
  assert.deepEqual(result.updated.sort(), [ferry,weather]);
  assert.ok(result.changed.includes(ferry));
  assert.deepEqual((await checkVideoPreviews(temp)).updated, []);
  await writeFile(join(temp,'docs/agent-video/player/player.css'), 'body { color: red }');
  await assert.rejects(checkVideoPreviews(temp), error => {
    for (const example of videoExamples) assert.ok(error.message.includes(example.split('/').pop().replace('.js','.png')));
    return true;
  });
});
