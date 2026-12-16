import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readdir, realpath, rm, symlink, writeFile, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {attachment, attachmentInput} from './lesson-files.mjs';
import {threadTools} from './app-server.mjs';
import {mediaRuntime} from './host-layout.mjs';
import {withStudioTools} from './studio.mjs';
import {viewVideo} from './video-context.mjs';

const signal = new AbortController().signal;
const url = 'https://youtu.be/AbC123_xYz0?t=31';
const file = (name, text) => attachment({name, data:Buffer.from(text).toString('base64')});
const linked = file('YouTube-AbC123_xYz0.txt', 'YouTube: https://www.youtube.com/watch?v=AbC123_xYz0\n0:00\nAnfang\n0:31 Zweite Szene');
function reader(options) {
  const agent = withStudioTools({}, {originId:'A', archiveCommand:async (_, {lesson}) => ({lesson:{id:lesson}})},
    {}, undefined, null, {personal:true, accountSession:true, workMode:'draft', ...options});
  return async args => (await agent.call('read_transcript', args, signal))[0].text;
}

test('video requires image capability, workspace tools and staged codecs, independent of paid media', () => {
  for (const authoring of [true,false]) for (const navigation of [true,false]) {
    for (const imageInput of [true, false]) {
      const tools = threadTools({authoring, navigation, imageInput, mediaEnabled: false}).map(tool => tool.name);
      assert.equal(tools.includes('image_assets'), authoring && navigation && imageInput);
      assert.equal(tools.includes('view_video'), Boolean(authoring && navigation && imageInput && mediaRuntime));
    }
  }
});

test('linked transcript matches canonical video only, without network or archive access', async () => {
  const read = reader({attached:[linked]});
  const result = JSON.parse(await read({url,startSeconds:30}));
  assert.deepEqual(result.segments,[{startSeconds:31,text:'Zweite Szene'}]);
  assert.equal(JSON.parse(await read({url:'https://youtu.be/AbC123_xYz1'})).available,false);
  await assert.rejects(read({url:'https://youtu.be/AbC123_xYz1',id:linked.id}),/Video-ID/);
  await assert.rejects(read({url:'https://youtube.com.example.org/watch?v=AbC123_xYz0'}),/Video-ID/);
  const other = file(linked.name, 'Andere Version');
  assert.equal(JSON.parse(await reader({attached:[linked,other]})({url})).reason,'multiple_versions');
});

test('saved transcripts enforce scope and revocation even in the originating lesson', async () => {
  let allowed = true;
  const seen = [];
  const options = {checkAccess:() => allowed, authorizeSource:id => seen.push(id), files:{
    listContext:async () => [linked], readContext:async () => linked,
  }};
  assert.match(await reader(options)({lesson:'A',url}),/ohne Rückfrage/);
  assert.equal(JSON.parse(await reader(options)({url})).available,false);
  assert.deepEqual(seen,[]);
  options.collection = true;
  assert.match(await reader(options)({url}),/Zweite Szene/);
  assert.deepEqual(seen,['A']);
  options.files.readContext = async () => { allowed = false; return linked; };
  await assert.rejects(reader(options)({url, lesson:'B'}), /widerrufen/);
});

test('subtitle overlap, VTT metadata and paging of a long untimed passage', async () => {
  for (const [name,text] of [['a.srt','1\n00:00:01,500 --> 00:00:03,000'],
    ['a.vtt','WEBVTT\nLanguage: de\n\nintro\n00:01.500 --> 00:03.000 align:start']]) {
    const source = file(name,text+'\nEins\nZwei');
    const read = reader({attached:[source]});
    assert.deepEqual(JSON.parse(await read({id:source.id,startSeconds:2})).segments,
      [{startSeconds:1.5,endSeconds:3,text:'Eins Zwei'}]);
    const clock = file(name,text+'\n12:30 Uhr beginnt die Pause.\n'+
      '\n00:03.000 --> 00:05.000\n13:00 Uhr geht es weiter.');
    const subtitles = reader({attached:[clock]});
    assert.deepEqual(JSON.parse(await subtitles({id:clock.id,startSeconds:2,endSeconds:4})).segments, [
      {startSeconds:1.5,endSeconds:3,text:'12:30 Uhr beginnt die Pause.'},
      {startSeconds:3,endSeconds:5,text:'13:00 Uhr geht es weiter.'},
    ]);
  }
  const plain = file('a.txt','x'.repeat(12000)+'Ende');
  const read = reader({attached:[plain]});
  const first = JSON.parse(await read({id:plain.id}));
  assert.equal(first.nextOffset,3);
  assert.deepEqual(JSON.parse(await read({id:plain.id,offset:first.nextOffset})).segments,[{text:'Ende'}]);
  await assert.rejects(read({id:plain.id,startSeconds:1}),/Zeitangaben/);
});

test('local subtitles stay within the workspace and require an authorized snapshot', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(),'lesson-subtitles-')));
  t.after(() => rm(root,{force:true,recursive:true}));
  const workspace = join(root,'workspace');
  const staging = join(root,'staging');
  await Promise.all([mkdir(workspace),mkdir(staging)]);
  const contents = 'WEBVTT\n\n00:01.100 --> 00:02.500\nKapitel eins';
  await writeFile(join(workspace,'clip.vtt'),contents);
  await writeFile(join(root,'outside.vtt'),contents);
  await symlink('../outside.vtt',join(workspace,'alias.vtt'));
  const agent = withStudioTools({}, {}, {}, workspace, null, {attachmentStaging:staging, workMode:'draft'});
  const read = path => agent.call('read_transcript',{path},signal);
  assert.match((await read('clip.vtt'))[0].text,/Kapitel eins/);
  await assert.rejects(read('alias.vtt'));
  await assert.rejects(read('../outside.vtt'));
  await assert.rejects(reader({})({path:'clip.vtt'}),/Lokale/);
  assert.deepEqual(await readdir(staging),[]);
});

test('MP4 attachments use bounded private snapshots and model capabilities', {skip:!mediaRuntime}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(),'lesson-video-')));
  t.after(() => rm(root,{force:true,recursive:true}));
  const workspace = join(root,'workspace');
  const staging = join(root,'staging');
  await Promise.all([mkdir(workspace),mkdir(staging)]);
  const blue = await readFile(new URL('../../scripts/fixtures/agent-media/blue.mp4',import.meta.url));
  const [hint] = await attachmentInput(file('scene.mp4',blue),{workspace,staging,signal});
  const path = hint.text.match(/attachment-[\w-]+\/source.mp4/)[0];
  const view = (args, sound=false) => viewVideo(workspace,staging,{path,...args},signal,sound);
  const [meta] = await view({modalities:[]});
  assert.equal(JSON.parse(meta.text).hasAudio,false);
  assert.match((await view({durationSeconds:1}))[1].imageUrl,/^data:image\/jpeg;base64,/);
  await assert.rejects(view({modalities:['audio']}),/Modell/);
  await assert.rejects(view({modalities:['audio']},true),/Tonspur/);
  await assert.rejects(view({durationSeconds:2,fps:12}),/12 Bilder/);
  await assert.rejects(view({startSeconds:1e6}),/außerhalb/);
  await writeFile(join(root,'outside.mp4'),blue);
  await symlink('../outside.mp4',join(workspace,'link.mp4'));
  for (const path of ['link.mp4','../outside.mp4','https://example.org/a.mp4']) await assert.rejects(view({path}));
  await assert.rejects(viewVideo(workspace,staging,{path},AbortSignal.abort(),true));
  assert.deepEqual(await readdir(staging),[]);
});
