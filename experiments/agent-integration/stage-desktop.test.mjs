import assert from 'node:assert/strict';
import {mkdtemp, readdir, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {stageChatScripts} from './stage-desktop.mjs';
import {root} from './host-layout.mjs';

for (const personal of [true, false]) test('chat scripts isolate ' + (personal ? 'personal' : 'QA') + ' resources', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-scripts-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await stageChatScripts(dir, personal);
  const files = await readdir(dir);
  for (const file of ['explanation-samples.mjs', 'turn-diagnostics.mjs', 'read-json.mjs', 'chat-host.mjs', 'image-assets.mjs', 'image-raster.mjs', 'video-context.mjs', 'transcript.mjs', 'web-browser.mjs', 'website-store.mjs', 'website-page.mjs', 'browser-files.mjs', 'browser-map.mjs', 'browser-network.mjs', 'sandbox-check.mjs']) assert.ok(files.includes(file), file);
  for (const file of ['personal-preview.mjs', 'personal-media.mjs', 'media-image.mjs']) assert.equal(files.includes(file), personal, file);
  for (const file of ['fixtures', 'start.mjs', 'preview-profile.mjs', 'qa-provider.mjs', 'qa-lessons.mjs', 'model-fixture.mjs']) {
    assert.equal(files.includes(file), !personal, file);
  }
  if (!personal) assert.equal(typeof (await import(join(dir, 'model-fixture.mjs'))).replyAsFixture, 'function');
});

test('the offline starter reuses its seed and preserves both worksheet layouts', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'qa-starter-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await stageChatScripts(dir, false);
  const {createLessonFixture} = await import(join(dir, 'qa-lessons.mjs'));
  const seed = {previousID: 'previous', targetID: 'target'};
  const fixture = await createLessonFixture({seed, navigation: false,
    async archiveCommand(action, options) {
      assert.equal(action, 'materials');
      assert.equal(options.lesson, seed.previousID);
      return {materials: [{kind: 'interactive', path: 'interaktiv/satzmuster'}]};
    },
    async readMaterial() {
      return {source: {lesson: 'Probe'}, text: '<p>Beispiel & Übung</p>'};
    },
  });
  const {reference} = await fixture.previousMaterial();
  const first = fixture.layout([], {});
  assert.equal(first.x, 25);
  assert.equal(first.viewport.zoom, 0.62);
  const revised = fixture.layout([first.heading], {revision: true});
  assert.equal(revised.x, 570);
  assert.equal(revised.heading.key, 'revised-heading');
  assert.equal(fixture.layout([], {external: true}).x, 1115);
  for (const revision of [false, true]) {
    const pair = await fixture.prepareWorksheet(root, dir, reference, revision);
    assert.equal(pair.length, 2);
    const html = await readFile(join(pair[0], 'index.html'), 'utf8');
    assert.equal(html.includes('Satzanfang:'), revision);
    assert.match(html, /Beispiel &amp; Übung/);
  }
  const studio = await createLessonFixture({seed, navigation: true});
  assert.deepEqual(studio, {seed});
});
