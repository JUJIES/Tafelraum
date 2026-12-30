// node scripts/explanation-browser-test.mjs chromium | webkit
import assert from 'node:assert/strict';
import {checkExplanationBrowser} from './check-explanation-browser.mjs';
import {testExplanationScenes} from './explanation-scenes-test.mjs';
import {execFileSync} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {installInteractiveMaterial} from './install-interactive-material.mjs';
import {createArchiveMiddleware} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';

const root = fileURLToPath(new URL('../prototypes/surface-shell-a-b/', import.meta.url));
const require = createRequire(path.join(root, 'package.json'));
const {createServer} = await import(require.resolve('vite'));
const {default: react} = await import(require.resolve('@vitejs/plugin-react'));
const engine = process.argv[2] ?? 'chromium';
const cli = (...args) => JSON.parse(execFileSync(process.execPath,
  [fileURLToPath(new URL('create-explanation.mjs', import.meta.url)), ...args], {encoding:'utf8'}));
const source = fileURLToPath(new URL('../docs/agent-video/examples/tauchgang.js', import.meta.url));

// Four seconds per scene, deliberately independent of the example's silent timings.
function tone(hz) {
  const rate = 16000, bytes = 4 * rate * 2, wav = Buffer.alloc(44 + bytes);
  wav.write('RIFF'); wav.writeUInt32LE(bytes + 36, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(bytes, 40);
  for (let i = 0; i < bytes / 2; i++) wav.writeInt16LE(1200 * Math.sin(2 * Math.PI * hz * i / rate), 44 + 2*i);
  return wav;
}

const temp = await mkdtemp(path.join(tmpdir(), 'explanation-'));
let server, browser;
try {
  const archive = path.join(temp, 'archive'), voice = path.join(temp, 'voice');
  await initializeEmptyArchive(archive);
  await mkdir(voice);
  const scenes = cli('--text', source);
  for (const [i, scene] of scenes.entries()) await writeFile(path.join(voice, scene.file), tone(220 + 30*i));
  const sourceDirectory = path.join(temp, 'film');
  browser = await require('playwright')[engine].launch();
  const host = await browser.newPage({viewport:{width:1800, height:1100}});
  // An actual PNG, generated locally. Only scene two loads it, including on restore.
  const image = path.join(temp, 'mark.png'), lesson = path.join(temp, 'with-image.js');
  await host.setContent('<body style="background:#16865e"></body>');
  await host.screenshot({path:image, clip:{x:0,y:0,width:24,height:16}});
  await testExplanationScenes(browser,temp,image);
  console.log(engine+': offline scene samples, reverse jumps, timing and image controls passed');
  await writeFile(lesson, await readFile(source, 'utf8') + `
    const drawScene = window.lesson.render;
    window.lesson.render = (stage, index, progress) => {
      drawScene(stage, index, progress);
      const mark = stage.querySelector('img');
      if (index !== 1) return mark?.remove();
      if (mark) return;
      const img = new Image();
      img.src = 'assets/mark.png';
      img.style.cssText = 'position:absolute;top:0;left:0';
      stage.append(img);
    };`);
  cli(lesson, sourceDirectory, 'Tauchgang', voice, '--image', image);
  await checkExplanationBrowser(browser, sourceDirectory, async (page, index, progress) => {
    if (index !== 0 || progress !== 0.5) return;
    await page.waitForFunction(() => document.querySelector('audio').readyState >= 1);
    await page.evaluate(() => window.tafelraumPlayback.execute({type:'seek',value:5.25}));
    await page.waitForFunction(() => Math.abs(document.querySelector('audio').currentTime - 5.25) < 0.05,
      null, {timeout: 3000});
  });
  await rm(image);
  const {material, targetDirectory} = await installInteractiveMaterial({
    archiveRoot:archive, lessonId:'lesson-start', sourceDirectory
  });

  await rm(sourceDirectory, {recursive:true});
  server = await createServer({configFile:false, root, cacheDir:path.join(temp, 'vite'),
    define:{__TAFELRAUM_VERSION__:JSON.stringify('explanation-test')}, server:{host:'127.0.0.1', port:0, hmr:false},
    plugins:[react(), {name:'test-archive', configureServer(vite){vite.middlewares.use(createArchiveMiddleware(archive));}}]});
  await server.listen();
  const errors = [];
  host.context().on('weberror', e => errors.push(e.error().message));
  host.context().setDefaultTimeout(15000);
  await host.goto('http://127.0.0.1:'+server.httpServer.address().port+'/src/live/clip.browser.html?lesson=lesson-start');
  await host.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await host.evaluate(asset => window.clipFixture.port.placeInteractiveHtml(asset), {
    lessonId:'lesson-start', id:material.id, entry:material.entry, title:material.title,
    archiveMaterialPath:path.relative(archive,targetDirectory).split(path.sep).join('/'),
    defaultViewport:material.defaultViewport
  });

  async function player(page, selector) {
    const iframe = await page.waitForSelector(selector);
    const frame = await iframe.contentFrame();
    await frame.waitForFunction(() => window.tafelraumPlayback && !document.body.inert);
    return frame;
  }
  async function checkImage(frame) {
    const mark = frame.locator('#stage img[src="assets/mark.png"]');
    await mark.waitFor({state:'visible'});
    assert.deepEqual(await mark.evaluate(async img => {
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }), [24,16]);
  }
  const local = () => player(host, '.interactive-html-canvas-frame iframe[src*="playback=local"]');
  const interrupted = await local();
  await interrupted.locator('#toggle').click();
  await interrupted.waitForFunction(()=>window.tafelraumPlayback.getStatus().position > .3);
  // Measure the actual board magnification while the native player keeps
  // its original layout, audio and input targets.
  const layout = () => interrupted.evaluate(() =>
    ['main', '#stage', '#caption', '#toggle', '#seek'].flatMap(selector => {
      const {x,y,width,height} = document.querySelector(selector).getBoundingClientRect();
      return [x,y,width,height];
    }));
  const initial = await layout();
  const start = await interrupted.evaluate(() => document.querySelector('audio').currentTime);
  const camera = await host.evaluate(() => {
    const {scrollX,scrollY} = window.clipFixture.api.getAppState();
    return {scrollX,scrollY};
  });
  const playerFrame = await interrupted.frameElement();
  const originalWidth = await playerFrame.evaluate(el => el.getBoundingClientRect().width);
  for (const zoom of [2,1]) {
    await host.evaluate(({camera,value}) => {
      const {api} = window.clipFixture;
      const film = api.getSceneElements().find(e => e.customData?.materialKind === 'interactive-html');
      // Keep the controls in view while magnifying, then restore the camera.
      const offset = value === 1 ? camera : {scrollX:20-film.x,scrollY:440-film.y-film.height};
      api.updateScene({appState:{...offset,zoom:{value}}});
    },{camera,value:zoom});
    await host.waitForFunction(({frame,width}) =>
      Math.abs(frame.getBoundingClientRect().width - width) < 1,
      {frame:playerFrame, width:originalWidth * zoom}, {timeout:3000});
    const current = await layout();
    assert.ok(current.every((n,i) => Math.abs(n-initial[i]) < 1),
      JSON.stringify({zoom, initial, current}));
    if (zoom === 2) {
      for (const volume of [0,1]) {
        await interrupted.click('#volume');
        assert.equal(await interrupted.evaluate(() => window.tafelraumPlayback.getStatus().volume),volume);
      }
    }
    assert.ok(await interrupted.evaluate(() =>
      window.tafelraumPlayback.getStatus().playing && !document.querySelector('audio').paused));
  }
  assert.ok(await interrupted.evaluate(t => document.querySelector('audio').currentTime > t, start));
  const checkpoint = await interrupted.evaluate(()=>{
    const audio = document.querySelector('audio');
    audio.dispatchEvent(new Event('error'));
    return {paused:audio.paused,status:window.tafelraumPlayback.getStatus(),saved:window.tafelraumLive.getState().position};
  });
  assert.ok(checkpoint.paused && !checkpoint.status.playing && checkpoint.status.error);
  assert.ok(checkpoint.saved > .3 && checkpoint.saved === checkpoint.status.position);
  await host.evaluate(() => window.clipFixture.port.flushPersistence());
  await host.reload();
  const first = await local();
  await first.waitForFunction(t=>Math.abs(window.tafelraumPlayback.getStatus().position-t)<.05,checkpoint.saved);
  assert.ok(await first.locator('audio').evaluate(a=>a.paused));
  assert.equal(await first.evaluate(() => window.tafelraumPlayback.getStatus().duration), 4 * scenes.length);
  // Only the diagram, never an early caption, should give away the distance.
  for (const [value,visible] of [[12.2,false],[15.8,true],[12.2,false],[0,false]]) {
    await first.evaluate(value=>window.tafelraumPlayback.execute({type:'seek',value}),value);
    assert.equal((await first.textContent('#caption')).includes('So bleiben'),visible);
  }
  async function startRoom(materialClip = false) {
    const opened = host.waitForEvent('popup');
    await host.evaluate(() => window.clipFixture.room.start());
    const room = await opened;
    await host.waitForFunction(() => window.clipFixture.room.state.ready);
    await host.evaluate(isClip => {
      const {api,room} = window.clipFixture;
      if (!isClip) return room.setCanvas();
      const html = api.getSceneElements().find(e => e.customData?.materialKind === 'interactive-html');
      room.showMaterial(html.id,'Tauchgang','test-film',1);
    }, materialClip);
    const mirror = await player(host, '.interactive-html-canvas-frame iframe:not([src*="playback=local"])');
    const front = await player(room, '[data-room-material-id] iframe[src*="playback=output"]');
    await mirror.waitForFunction(() => window.tafelraumPlaybackMirror.getStatus());
    return [mirror, front];
  }
  const [teacher, output] = await startRoom();
  await teacher.click('#toggle');
  await output.waitForFunction(() => {
    const audio = document.querySelector('audio');
    return !audio.paused && !audio.muted && audio.volume > 0 && audio.currentTime > 0.15;
  });
  await teacher.waitForFunction(() => window.tafelraumPlayback.getStatus().playing);
  assert.ok(await teacher.locator('audio').evaluate(a => a.muted && a.paused));
  assert.equal(await output.textContent('#caption'), scenes[0].text);
  await teacher.locator('#seek').evaluate(input => {
    input.value = '5';
    for (const type of ['input','change']) input.dispatchEvent(new Event(type, {bubbles:true}));
  });
  await output.waitForFunction(() => {
    const audio = document.querySelector('audio');
    return !audio.paused && audio.currentTime > 5.2 && window.tafelraumPlayback.getStatus().position > 5.2;
  }, null, {timeout:3500});
  await teacher.waitForFunction(() => window.tafelraumPlayback.getStatus().position > 5);
  for (const frame of [teacher, output]) {
    assert.equal(await frame.textContent('#caption'), scenes[1].text);
    await frame.waitForFunction(() => window.tafelraumLive.getState().position === 5);
  }
  await output.click('#toggle');
  await teacher.waitForFunction(() => window.tafelraumPlaybackMirror.getStatus()?.playing === false);
  const saved = await output.evaluate(() => window.tafelraumLive.getState());
  assert.ok(saved.position >= 5 && saved.position < 8);
  assert.ok(await output.locator('audio').evaluate(a => a.paused));
  await Promise.all([checkImage(teacher), checkImage(output)]);
  await host.evaluate(() => window.clipFixture.room.stop());
  const restored = await local();
  await restored.waitForFunction(t => Math.abs(window.tafelraumLive.getState().position - t) < 0.1, saved.position);
  assert.ok(await restored.locator('audio').evaluate(a => a.paused));
  await host.evaluate(() => window.clipFixture.port.flushPersistence());
  await host.reload();
  const reloaded = await local();
  await reloaded.waitForFunction(t => Math.abs(window.tafelraumPlayback.getStatus().position - t) < 0.1, saved.position);
  assert.ok(await reloaded.locator('audio').evaluate(a => a.paused));
  await checkImage(reloaded);

  const [mirror, front] = await startRoom(true);
  await front.waitForFunction(t => Math.abs(window.tafelraumPlayback.getStatus().position - t) < 0.1, saved.position);
  await Promise.all([checkImage(mirror), checkImage(front)]);
  // Hit the real track through the Room overlay. A programmatic seek misses occlusion.
  const track = await front.locator('#seek').boundingBox();
  const recall = await front.page().locator('.room-tools__recall').boundingBox();
  assert.ok(track && recall && (track.x >= recall.x + recall.width ||
    track.x + track.width <= recall.x || track.y + track.height <= recall.y ||
    track.y >= recall.y + recall.height), 'Room toolbar covers the seek track');
  await front.locator('#seek').click();
  await mirror.waitForFunction(() => {
    const {position,duration} = window.tafelraumPlayback.getStatus();
    return Math.abs(position / duration - 0.5) < 0.04;
  });
  // A seek to the exact end must stop both views. Replay starts from the first scene.
  await front.click('#toggle');
  await front.waitForFunction(() => !document.querySelector('audio').paused);
  await mirror.waitForFunction(() => window.tafelraumPlayback.getStatus().playing);
  await front.locator('#seek').press('End');
  for (const frame of [front, mirror]) {
    await frame.waitForFunction(() => {
      const status = window.tafelraumPlayback.getStatus();
      return !status.playing && status.position === status.duration;
    });
    assert.equal(await frame.locator('#stage img').count(), 0);
    assert.equal(await frame.textContent('#toggle'), 'Nochmal');
    assert.ok(await frame.locator('audio').evaluate(audio => audio.paused));
  }
  await front.click('#toggle');
  await mirror.waitForFunction(() => {
    const status = window.tafelraumPlayback.getStatus();
    return status.playing && status.position < 4;
  });
  await front.waitForFunction(() => {
    const audio = document.querySelector('audio');
    return !audio.paused && audio.currentTime > 0 && audio.currentTime < 4;
  });
  // Simulate lost renewals at the transport boundary. Keep the real expiry timer and player.
  await host.evaluate(() => {
    const send = BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage = function(message) {
      if (message?.type !== 'html-playback-host' || message.action !== 'lease') send.call(this, message);
    };
  });
  await front.waitForFunction(() => document.querySelector('audio').paused && !window.tafelraumPlayback.getStatus().playing, null, {timeout:5000});
  await mirror.waitForFunction(() => !window.tafelraumPlaybackMirror.getStatus() && !window.tafelraumPlayback.getStatus().playing, null, {timeout:5000});
  assert.deepEqual(errors, []);
  console.log(engine+': generated narration, archived image, Room playback, live seek, silent mirror, pause, restore, reload, replay at end and lease expiry passed');
} finally {
  await browser?.close();
  await server?.close();
  await rm(temp, {recursive:true, force:true});
}
