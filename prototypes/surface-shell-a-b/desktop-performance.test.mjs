import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readdir, readFile, rm, symlink, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createDesktopServer} from './desktop-server.mjs';
import {summarize} from '../../scripts/compare-desktop-performance.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'desktop-diagnostics-'));
  const webRoot = join(root, 'teacher');
  await mkdir(webRoot);
  await writeFile(join(webRoot, 'index.html'), '<html><head></head></html>');
  const server = await createDesktopServer({archiveRoot: join(root, 'archive'), webRoot});
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(root, {recursive: true, force: true});
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const html = await (await fetch(origin)).text();
  const token = html.match(/name="tafelraum-performance" content="([a-f0-9]+)"/)[1];
  function post(body, key = token, site = origin) {
    return fetch(origin + '/api/desktop/performance', {method: 'POST', headers: {origin: site,
      'content-type': 'application/json', 'x-tafelraum-performance': key}, body: JSON.stringify(body)});
  }
  return {root, directory: join(root, 'performance'), post, origin};
}

const start = {op: 'start', version: '0.2.5', navigationMs: 120, startup: true, desktop: true};
const sample = {op: 'stop', elapsed: 2000, frames: 110, frameMs: 2000, p95: 17, worst: 160, worstAt: 350,
  over33: 1, over50: 1, over100: 1, motionFrames: 20, motionMs: 500, motionSlow: 1, inputMax: 20, lessons: 400,
  elements: 25, visible: 1, width: 1000, height: 800, events: [{phase: 'ready', at: 180, ms: 90, title: 'Private'}]};

test('desktop reports require the teacher token, isolate content and close with comparable metrics', async t => {
  const {directory, post, origin} = await fixture(t);
  assert.equal((await post(start, 'wrong')).status, 403);
  assert.equal((await post(start, undefined, 'null')).status, 403);
  await assert.rejects(readdir(directory), {code: 'ENOENT'});
  const {id} = await (await post(start)).json();
  await fetch(origin + '/api/archive?lesson=Private');
  assert.equal((await post({...sample, id, events: [{phase: 'Private', at: 0, ms: 0}]})).status, 400);
  assert.equal((await post({...sample, id, elements: 'Private'})).status, 400);
  assert.equal((await post({...sample, id, title: 'Private'})).status, 200);
  assert.equal((await post({...sample, id})).status, 400);
  const path = join(directory, (await readdir(directory))[0]);
  if (process.getuid) assert.equal((await stat(path)).mode & 0o077, 0);
  const report = await readFile(path, 'utf8');
  assert.doesNotMatch(report, /Private|lesson-start|api\/archive/);
  const result = summarize(report + '{"partial"');
  assert.equal(result.firstSceneMs, 300);
  assert.equal(result.completedSwitches, 0);
  assert.equal(result.switchToReadyMedianMs, null);
  assert.equal(result.spikes[0].sinceReadyMs, 170);
  assert.equal(result.fps, 55);
  assert.equal(result.motionFps, 40);
  assert.equal(result.gaps50PerMinute, 30);
  assert.equal(result.spikes[0].atMs, 350);
  assert.match(result.spikes[0].archive, /catalog/);
});

test('desktop reports distinguish image reads from writes and find overlaps across samples', async t => {
  const {directory, post, origin} = await fixture(t);
  const {id} = await (await post(start)).json();
  const url = origin + '/api/archive/lessons/lesson-start/assets';
  for (const body of [{prepareImages: true}, {fileIds: []}]) {
    await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  }
  const events = [
    {phase: 'imageLocal', at: 180, ms: 12},
    {phase: 'imageWait', at: 320, ms: 47, file: 'Private'},
    {phase: 'imageCache', at: 640, ms: 43},
  ];
  assert.equal((await post({...sample, op: 'sample', id, events})).status, 200);
  await fetch(url, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({files: []})});
  assert.equal((await post({...sample, id, elapsed: 4020, over50: 0, over100: 0, worst: 17,
    events: [{phase: 'imageArchive', at: 2010, ms: 1730}]})).status, 200);
  const text = await readFile(join(directory, (await readdir(directory))[0]), 'utf8');
  assert.doesNotMatch(text, /lesson-start|Private|fileIds/);
  const [, reads, writes] = text.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(reads.requests.assets.count, 2);
  assert.equal(reads.requests.write, undefined);
  assert.equal(writes.requests.write.count, 1);
  const report = summarize(text);
  assert.equal(report.imageLocalMaxMs, 12);
  assert.equal(report.imageWaitMaxMs, 47);
  assert.equal(report.imageCacheMaxMs, 43);
  assert.equal(report.imageArchiveMaxMs, 1730);
  assert.deepEqual(report.spikes[0].overlap, 'imageWait, imageArchive');
  assert.match(report.spikes[0].archive, /assets/);
  assert.equal(report.server_assetsMaxMs, reads.requests.assets.max);
});

test('desktop comparisons include completed switches across intervals and exclude superseded starts', () => {
  const events = [
    {phase: 'switch', at: 100, ms: 10}, {phase: 'ready', at: 140, ms: 8},
    {phase: 'switch', at: 210, ms: 10}, {phase: 'switch', at: 290, ms: 20},
  ];
  const text = [{schema: 1}, {...sample, requests: {}, events},
    {...sample, elapsed: 4000, over50: 0, requests: {}, events: [
      {phase: 'ready', at: 2005, ms: 70}, {phase: 'switch', at: 3200, ms: 35},
    ]}].map(row => JSON.stringify(row) + '\n').join('');
  const report = summarize(text);
  assert.equal(report.completedSwitches, 2);
  assert.equal(report.switchToReadyMedianMs, (50 + 1735) / 2);
  assert.equal(report.switchToReadyP95Ms, 1735);
  assert.equal(report.spikes[0].sinceReadyMs, 210);
});

test('retention rotates only generated reports and refuses redirected storage', async t => {
  const {directory, post, root} = await fixture(t);
  await mkdir(directory, {mode: 0o700});
  await writeFile(join(directory, 'keep.txt'), 'fixture');
  for (let i = 0; i < 10; i++) {
    await writeFile(join(directory, 'run-100000000000' + i + '-0123456789abcdef.jsonl'), '');
  }
  const {id} = await (await post(start)).json();
  assert.equal((await post({...sample, id})).status, 200);
  assert.equal((await readdir(directory)).length, 9);
  assert.equal(await readFile(join(directory, 'keep.txt'), 'utf8'), 'fixture');
  await rm(directory, {recursive: true});
  await symlink(join(root, 'teacher'), directory, 'junction');
  assert.equal((await post(start)).status, 400);
  assert.deepEqual(await readdir(join(root, 'teacher')), ['index.html']);
});
