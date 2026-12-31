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
  for (const file of ['material-search.mjs', 'explanation-samples.mjs', 'turn-diagnostics.mjs', 'read-json.mjs', 'chat-host.mjs', 'image-assets.mjs', 'image-raster.mjs', 'video-context.mjs', 'transcript.mjs', 'web-browser.mjs', 'website-store.mjs', 'website-page.mjs', 'browser-files.mjs', 'browser-map.mjs', 'browser-network.mjs', 'sandbox-check.mjs']) assert.ok(files.includes(file), file);
  for (const file of ['personal-preview.mjs', 'personal-media.mjs', 'speech-live.mjs', 'media-image.mjs']) assert.equal(files.includes(file), personal, file);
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

test('Mac teacher chat and personal diagnostics are independent of updater availability', async t => {
  const {mkdir, copyFile, writeFile, realpath} = await import('node:fs/promises');
  const dir = await mkdtemp(join(tmpdir(), 'mac-teacher-chat-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const host = join(dir, 'experiments/agent-integration/host-layout.mjs');
  await mkdir(join(dir, 'experiments/agent-integration'), {recursive:true});
  await copyFile(new URL('./host-layout.mjs', import.meta.url), host);
  await mkdir(join(dir, 'server'));
  const previous = process.env.PLAYWRIGHT_BROWSERS_PATH;
  t.after(() => {
    if (previous === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH;
    else process.env.PLAYWRIGHT_BROWSERS_PATH = previous;
  });
  const delivery = {profile:'public', channel:'colleagues', identifier:'app.jujies.tafelraum', port:49317, version:'0.1.152'};
  let i = 0;
  async function load(patch) {
    await writeFile(join(dir, 'server/desktop-release.json'), JSON.stringify({...delivery,...patch}));
    return import(host + '?' + i++);
  }
  const personal = await load({updatesEnabled:false});
  assert.equal(personal.diagnosticRelease.appVersion, delivery.version);
  // The disabled preview can start and route requests before loading the
  // full chat host. Only its bootstrap dependencies are present here.
  for (const file of ['personal-preview.mjs', 'read-json.mjs']) {
    await copyFile(new URL(file, import.meta.url), join(dir, 'experiments/agent-integration', file));
  }
  const {createPersonalLessonChat} = await import(join(dir, 'experiments/agent-integration/personal-preview.mjs'));
  const preview = await createPersonalLessonChat(join(dir, 'archive'), () => 'http://127.0.0.1:49317');
  assert.equal(preview.entryMarker, '');
  const native = await createPersonalLessonChat(join(dir, 'archive'), () => 'http://127.0.0.1:49317', {confirm: async () => false});
  assert.match(native.entryMarker, /name="tafelraum-lesson-chat" content="personal"/);
  await native.close();
  const state = new URL('http://127.0.0.1:49317/_agent-experiment/state');
  assert.equal(preview.matches(state), true);
  let status;
  await preview.handle({method: 'GET', headers: {host: state.host, 'x-tafelraum-agent': '1'}},
    {writeHead(code) { status = code; }, end() {}}, state);
  assert.equal(status, 403);
  assert.equal(preview.matches(new URL('http://127.0.0.1:49317/api/archive')), false);
  await preview.close();
  const shipped = await load({});
  assert.equal(shipped.teacherMac, true);
  assert.equal(shipped.diagnosticRelease, undefined);
  assert.equal(shipped.helperPython, join(await realpath(dir), 'experiments/agent-integration/runtime/python/bin/python3.12'));
  const publicMac = {channel:'public', port:49318, identifier:'app.jujies.tafelraum.public'};
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    const official = await load(publicMac);
    assert.equal(official.teacherMac, true);
    assert.equal(official.diagnosticRelease, undefined);
    assert.equal(official.helperPython, shipped.helperPython);
    assert.match(process.env.PLAYWRIGHT_BROWSERS_PATH, /app\.jujies\.tafelraum\.public\/playwright$/);
  } else await assert.rejects(load(publicMac), /Desktop-Ziel/);
  for (const patch of [{...publicMac, updatesEnabled:false}, {...publicMac, channel:'manual'},
    {...publicMac, port:49317}, {...publicMac, identifier:delivery.identifier}, {channel:'public'}, {port:49318}, {identifier:'other'}, {profile:'qa'}]) {
    await assert.rejects(load(patch), /Desktop-Ziel/);
  }
});

for (const delivery of [
  {channel:'public', identifier:'app.jujies.tafelraum.public', port:49318},
  {channel:'development', identifier:'app.jujies.tafelraum.public.development', port:49326, updatesEnabled:false},
]) test(delivery.channel + ' Mac requires a fresh native approval on its own teacher origin', {
  skip: process.platform !== 'darwin' || process.arch !== 'arm64',
}, async t => {
  const {mkdir, writeFile} = await import('node:fs/promises');
  const {Readable} = await import('node:stream');
  const dir = await mkdtemp(join(tmpdir(), 'public-teacher-chat-'));
  const previous = process.env.PLAYWRIGHT_BROWSERS_PATH;
  t.after(async () => {
    if (previous === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH;
    else process.env.PLAYWRIGHT_BROWSERS_PATH = previous;
    await rm(dir, {recursive:true, force:true});
  });
  const scripts = join(dir, 'experiments/agent-integration');
  await mkdir(join(dir, 'server'));
  await mkdir(scripts, {recursive:true});
  await stageChatScripts(scripts, true);
  await writeFile(join(dir, 'server/desktop-release.json'), JSON.stringify({
    profile:'public', ...delivery,
  }));
  const {createPersonalLessonChat} = await import(join(scripts, 'personal-preview.mjs'));
  const origin = 'http://127.0.0.1:' + delivery.port;
  const layout = await import(join(scripts, 'host-layout.mjs'));
  assert.equal(layout.diagnosticRelease, undefined);
  assert.ok(layout.helperPython.endsWith('/runtime/python/bin/python3.12'));
  assert.ok(process.env.PLAYWRIGHT_BROWSERS_PATH.endsWith('/' + delivery.identifier + '/playwright'));
  let approved = false;
  const host = await createPersonalLessonChat(join(dir, 'archive'), () => origin, {
    confirm: async (_, __, ___, protocol) => approved && protocol === 'lesson-chat-v1',
  });
  const request = async (action, access, from = origin) => {
    const url = new URL('/_agent-experiment/' + action, origin);
    const req = Readable.from([Buffer.from(JSON.stringify({id:'synthetic'}))]);
    req.method = action === 'state' ? 'GET' : 'POST';
    req.headers = {host:url.host, origin:from, 'content-type':'application/json',
      'x-tafelraum-agent':'1', 'x-tafelraum-lesson-chat':access};
    const result = {};
    await host.handle(req, {writeHead(code) { result.code = code; }, end(data) { result.body = JSON.parse(data); }}, url);
    return result;
  };
  assert.equal((await request('access')).code, 403);
  approved = true;
  assert.equal((await request('access', undefined, 'http://127.0.0.1:49317')).code, 403);
  const otherPort = delivery.channel === 'development' ? 49318 : 49326;
  assert.equal((await request('access', undefined, 'http://127.0.0.1:' + otherPort)).code, 403);
  const first = (await request('access')).body.access;
  assert.equal((await request('state', first)).body.status.phase, 'disabled');
  const second = (await request('access')).body.access;
  assert.equal((await request('state', first)).code, 403);
  assert.equal((await request('enable', second, 'null')).code, 403);
  assert.equal((await request('enable', second)).code, 200);
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'lesson-chat-preview.json'))), {enabled:true});
  await host.close();
});
