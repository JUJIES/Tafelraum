import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {desktopContent} from './desktop-release-config.mjs';
import {inspectOverlay, macBuildInputs} from './mac-build-inputs.mjs';

test('both Mac plans share product resources and keep separate origins and updater policy', async () => {
  const {channels, target, bundles, sha256} = await macBuildInputs();
  assert.equal(target, 'aarch64-apple-darwin');
  assert.deepEqual(bundles, ['app']);
  assert.deepEqual(channels.public.content, {practice:'welcome',teacherMac:true,bundledHelper:true});
  assert.deepEqual(channels.development.content, channels.public.content);
  assert.deepEqual([channels.public.port, channels.public.updater], [49318,true]);
  assert.deepEqual([channels.development.port, channels.development.updater], [49326,false]);
  assert.notEqual(channels.public.identifier, channels.development.identifier);
  assert.match(sha256['scripts/stage-desktop-common.mjs'], /^[a-f0-9]{64}$/);
});

test('rejects alternate build hooks, resources, signing settings and updater drift', async () => {
  const json = async file => JSON.parse(await readFile(new URL('../prototypes/surface-shell-a-b/' + file, import.meta.url)));
  const base = await json('src-tauri/tauri.conf.json');
  const catalog = await json('distribution/desktop-channels.json');
  const patch = await json('src-tauri/tauri.public-release.conf.json');
  const inspect = value => inspectOverlay('public', base, value, catalog);
  assert.throws(() => inspect({...patch, build:{beforeBuildCommand:'other'}}), /override fields/);
  for (const extra of [{resources:[]}, {macOS:{signingIdentity:'other'}}]) {
    assert.throws(() => inspect({...patch, bundle:{...patch.bundle,...extra}}), /override fields/);
  }
  patch.plugins.updater.endpoints = ['https://example.invalid'];
  assert.throws(() => inspect(patch), /Updater endpoint/);
});

test('staging preserves manual, Windows, QA and legacy Mac boundaries', () => {
  assert.deepEqual(desktopContent({channel:'manual'},'darwin'), {practice:null,teacherMac:false,bundledHelper:false});
  assert.deepEqual(desktopContent({channel:'public'},'win32'), {practice:'welcome',teacherMac:false,bundledHelper:false});
  assert.deepEqual(desktopContent({channel:'qa-lesson-chat'},'darwin'), {practice:'all',teacherMac:false,bundledHelper:false});
  assert.deepEqual(desktopContent({channel:'colleagues',updatesEnabled:false},'darwin'),
    {practice:'all',teacherMac:true,bundledHelper:false});
  assert.deepEqual(desktopContent({channel:'colleagues'},'darwin'), {practice:null,teacherMac:true,bundledHelper:true});
});
