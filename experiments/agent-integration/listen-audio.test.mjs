import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, mkdir, readFile, readdir, realpath, rm, symlink, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {waveHeader} from '../../scripts/lesson-audio.mjs';
import {nativeToolVersion} from './app-server.mjs';
import {withStudioTools} from './studio.mjs';

test('audio capability changes the native tool contract only for authoring with workspace access', () => {
  for (const authoring of [true, false]) for (const navigation of [true, false]) {
    const options = {authoring, navigation, mediaEnabled: false};
    assert.equal(nativeToolVersion(options) !== nativeToolVersion({...options, audioInput: true}), authoring && navigation);
  }
});

test('native samples observe access, snapshot boundaries and source lifetime', {skip: process.platform !== 'darwin'}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-audio-')));
  t.after(() => rm(root, {force: true, recursive: true}));
  const workspace = join(root, 'scratch');
  const audioStaging = join(root, 'protected');
  await mkdir(join(workspace, 'lesson'), {recursive: true});
  await mkdir(audioStaging);
  const bytes = Buffer.concat([waveHeader(24000, 48000), Buffer.alloc(48000)]);
  const path = 'lesson/narration.wav';
  await writeFile(join(workspace, path), bytes);
  await symlink(join(workspace, path), join(workspace, 'linked.wav'));
  await writeFile(join(workspace, 'broken.mp3'), 'invalid audio');
  const invoke = (args, access = {audioStaging}, signal = new AbortController().signal) =>
    withStudioTools({}, {}, {}, workspace, undefined, access).call('listen_to_audio', args, signal);
  for (const invalid of [undefined, '', {path}]) {
    await assert.rejects(invoke({path: invalid}), /JSON.parse.*files\[i\].path/);
  }
  await assert.rejects(invoke({path}, {}), /keine Audioeingaben/);
  await assert.rejects(invoke({path}, {audioStaging}, AbortSignal.abort()), {name: 'AbortError'});
  for (const args of [{path: '../outside.wav'}, {path: 'linked.wav'}, {path: '/private.wav'},
    {path: 'broken.mp3'}, {path: 'movie.mp4'}, {path, durationSeconds: 181}, {path, startSeconds: -1},
    {path, startSeconds: 2}, {path, durationSeconds: 0}, {path, url: 'https://example.invalid'}]) {
    await assert.rejects(invoke(args));
  }
  let checks = 0;
  await assert.rejects(invoke({path}, {audioStaging, checkAccess: () => ++checks === 1}), /widerrufen/);
  const [result] = await invoke({path});
  assert.equal(result.type, 'inputAudio');
  assert.ok(Buffer.from(result.audioUrl.split(',')[1], 'base64').equals(bytes));
  assert.deepEqual(await readdir(audioStaging), []);
  assert.ok((await readFile(join(workspace, path))).equals(bytes));
});

test('audio attachments open as isolated working copies and support local sampling', {skip: process.platform !== 'darwin'}, async t => {
  const {attachment, attachmentInput} = await import('./lesson-files.mjs');
  const {mediaRuntime} = await import('./host-layout.mjs');
  const {videoHasAudio} = await import('./listen-audio.mjs');
  const root = await realpath(await mkdtemp(join(tmpdir(), 'lesson-source-')));
  t.after(() => rm(root, {force: true, recursive: true}));
  const workspace = join(root, 'scratch');
  const staging = join(root, 'protected');
  await Promise.all([mkdir(workspace), mkdir(staging)]);
  const pcm = Buffer.alloc(48000, 13);
  const bytes = Buffer.concat([waveHeader(24000, pcm.length), pcm]);
  const data = bytes.toString('base64');
  assert.throws(() => attachment({name: 'bad.mp3', data}));
  const file = attachment({name: 'Stimme.WAV', data});
  const [notice] = await attachmentInput(file);
  assert.match(notice.text, /lesson_context/);
  assert.ok(!notice.text.includes(data));
  const tools = withStudioTools({}, {}, {}, workspace, undefined,
    {attached: [file], attachmentStaging: staging, audioStaging: staging});
  const invoke = (name, args) => tools.call(name, args, new AbortController().signal);
  const copy = async () => {
    const [result] = await invoke('lesson_context', {action: 'read', id: file.id});
    return result.text.match(/attachment-[a-f0-9-]+\/source\.wav/)[0];
  };
  const path = await copy();
  await writeFile(join(workspace, await copy()), 'changed');
  assert.deepEqual(await readFile(join(workspace, path)), bytes);
  const [sample] = await invoke('listen_to_audio', {path, startSeconds: 0.1, durationSeconds: 0.25});
  assert.deepEqual(Buffer.from(sample.audioUrl.split(',')[1], 'base64'), Buffer.concat([waveHeader(24000, 12000), pcm.subarray(4800, 16800)]));
  if (mediaRuntime) {
    const {execFileSync} = await import('node:child_process');
    for (const name of ['voice.m4a', 'film.mp4', 'mix.flac']) {
      execFileSync(join(mediaRuntime, 'ffmpeg'), ['-v', 'error', '-i', path, '-c:a', name.endsWith('flac') ? 'flac' : 'aac', name], {cwd: workspace});
      const encoded = await readFile(join(workspace, name));
      assert.ok(attachment({name, data: encoded.toString('base64')}));
      if (name.endsWith('mp4')) assert.equal(await videoHasAudio(join(workspace, name), new AbortController().signal), true);
      const [audio] = await invoke('listen_to_audio', {path: name, durationSeconds: 0.25});
      assert.equal(Buffer.from(audio.audioUrl.split(',')[1], 'base64').length, 12044);
    }
  }
  assert.deepEqual(await readdir(staging), []);
});

test('measure_speech compares the same spoken words across edits and reports source positions', {skip: process.platform !== 'darwin'}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'speech-timing-')));
  t.after(() => rm(root, {force: true, recursive: true}));
  const workspace = join(root, 'scratch');
  const audioStaging = join(root, 'protected');
  await Promise.all([mkdir(workspace), mkdir(audioStaging)]);
  const path = 'comparison.wav';
  const tools = withStudioTools({}, {}, {}, workspace, undefined, {attachmentStaging: audioStaging});
  await assert.rejects(tools.call('listen_to_audio', {path}, new AbortController().signal), /keine Audioeingaben/);
  const measure = async args => {
    const [result] = await tools.call('measure_speech', {path, ...args}, new AbortController().signal);
    assert.equal(result.type, 'inputText');
    return JSON.parse(result.text);
  };
  const make = async gap => {
    const tone = Buffer.alloc(24000, 13);
    const pcm = Buffer.concat([Buffer.alloc(12000), tone, Buffer.alloc(gap), tone, Buffer.alloc(12000)]);
    await writeFile(join(workspace, path), Buffer.concat([waveHeader(24000, pcm.length), pcm]));
  };
  await make(24000);
  const original = await measure({wordCount: 6});
  assert.equal(original.wordsPerSecond, 3);
  assert.equal(original.wordsPerActiveSecond, 6);
  assert.equal(original.leadingQuietSeconds, 0.25);
  assert.equal(original.trailingQuietSeconds, 0.25);
  const clip = await measure({startSeconds: 0.5, durationSeconds: 1});
  assert.deepEqual(clip.quietIntervals, [{startSeconds: 0.75, endSeconds: 1.25, durationSeconds: 0.5}]);
  assert.equal(clip.wordsPerSecond, undefined);
  assert.deepEqual(await measure({startSeconds: 0.8, durationSeconds: 0.3, wordCount: 1}),
    {startSeconds: 0.8, durationSeconds: 0.3, activityDetected: false});
  await make(48000);
  const edit = await measure({wordCount: 6});
  assert.equal(edit.wordsPerSecond, 2.4);
  assert.equal(edit.wordsPerActiveSecond, original.wordsPerActiveSecond);
  for (const args of [{wordCount: 0}, {wordCount: 1.2}, {wordCount: '6'}, {path: '../x.wav'}, {durationSeconds: 181}]) {
    await assert.rejects(measure(args));
  }
  await assert.rejects(withStudioTools({}, {}, {}, workspace).call('measure_speech', {path}, new AbortController().signal), /Arbeitsbereich/);
  assert.deepEqual(await readdir(audioStaging), []);
});

test('edit speech in the workspace preserves originals and returns measured joins', async t => {
  const {mediaRuntime} = await import('./host-layout.mjs');
  if (!mediaRuntime) return t.skip('Requires the staged ffmpeg runtime');
  const root = await realpath(await mkdtemp(join(tmpdir(), 'speech-edit-')));
  t.after(() => rm(root,{recursive:true,force:true}));
  const workspace = join(root,'scratch'), attachmentStaging = join(root,'staging');
  await mkdir(workspace); await mkdir(attachmentStaging);
  const tools = withStudioTools({}, {}, {}, workspace, undefined, {attachmentStaging, audioStaging: attachmentStaging});
  const edit = async clips => JSON.parse((await tools.call('edit_speech',{clips},new AbortController().signal))[0].text);
  const path = 'source.wav', pcm = Buffer.alloc(48000);
  for (let i=0; i<24000; i++) pcm.writeInt16LE(Math.round(6000*Math.sin(i/9)),2*i);
  const bytes = Buffer.concat([waveHeader(24000,pcm.length),pcm]);
  await writeFile(join(workspace,path),bytes);
  const slower = await edit([{path,tempo:0.9}]);
  assert.ok(slower.durationSeconds > 1.05 && slower.durationSeconds < 1.16);
  const mix = await edit([{path,durationSeconds:0.25,pauseAfter:1},{path:slower.path},{path,startSeconds:0.75}]);
  const out = await readFile(join(workspace,mix.path));
  const [sample] = await tools.call('listen_to_audio', {path: mix.path, durationSeconds: 0.25}, AbortSignal.timeout(10000));
  assert.equal(sample.type, 'inputAudio');
  assert.match(sample.audioUrl, /^data:audio\/wav;base64,/);
  assert.equal(mix.timeline[1].startSeconds,1.25);
  assert.deepEqual(out.subarray(44,12044),pcm.subarray(0,12000));
  assert.deepEqual(out.subarray(12044,60044),Buffer.alloc(48000));
  assert.deepEqual(out.subarray(-12000),pcm.subarray(-12000));
  assert.deepEqual(await readFile(join(workspace,path)),bytes);
  for (const field of [{path:'../source.wav'},{tempo:0},{pauseAfter:-1},{url:'http://invalid'}])
    await assert.rejects(edit([{path,...field}]));
  assert.deepEqual(await readdir(attachmentStaging),[]);
});
