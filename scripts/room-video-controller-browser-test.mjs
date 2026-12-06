// Real teacher and Room windows, a synthetic MP4 and a local YouTube protocol double.
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createArchiveMiddleware} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(root + 'prototypes/surface-shell-a-b/package.json');
const {createServer} = await import(require.resolve('vite'));
const {default: react} = await import(require.resolve('@vitejs/plugin-react'));
const {chromium} = process.argv[2] ? await import(process.argv[2]) : require('playwright');
// 45 s of solid blue and a quiet 440 Hz pulse every two seconds (H.264/AAC).
const bytes = await readFile(new URL('./fixtures/room-video/blue-tone.mp4', import.meta.url));
const output = root + 'output/room-video-controller/';
await mkdir(output, {recursive:true});
const out = await mkdtemp(output + 'run-') + '/';
console.log('Room video evidence:', out);
const archiveRoot = out + 'archive';
const checks = [], errors = [];
const record = message => { checks.push(message); console.log(message); };
let vite, browser, host, room;
try {
  await initializeEmptyArchive(archiveRoot);
  const archive = createArchiveMiddleware(archiveRoot);
  vite = await createServer({
    configFile:false, cacheDir:out + 'vite-cache', root:root + 'prototypes/surface-shell-a-b',
    define:{__TAFELRAUM_VERSION__:JSON.stringify('room-video-check')},
    server:{host:'127.0.0.1', port:0, hmr:false, watch:{ignored:['**/src-tauri/**','**/desktop-resources/**']}},
    plugins:[react(), {name:'synthetic-video', configureServer(server) {
      server.middlewares.use((req,res,next) => {
        if (!req.url?.startsWith('/api/archive/lessons/synthetic-clips/materials/file')) return archive(req,res,next);
        const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
        const start = range ? Number(range[1]) : 0;
        const end = range?.[2] ? Math.min(bytes.length-1, Number(range[2])) : bytes.length-1;
        res.writeHead(range ? 206 : 200, {'Content-Type':'video/mp4', 'Accept-Ranges':'bytes',
          'Content-Length':end-start+1, ...(range ? {'Content-Range':`bytes ${start}-${end}/${bytes.length}`} : {})});
        res.end(bytes.subarray(start,end+1));
      });
    }}],
  });
  await vite.listen();
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port;
  browser = await chromium.launch({headless:true, args:['--autoplay-policy=no-user-gesture-required']});
  const context = await browser.newContext({viewport:{width:1440,height:1000}, hasTouch:true});
  context.setDefaultTimeout(15000);
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    errors.push('Unexpected request to ' + url.origin);
    return route.abort();
  });
  await context.route('https://www.youtube-nocookie.com/embed/**', route => route.fulfill({
    contentType:'text/html', body:`<html><body>YouTube protocol fixture<script>
      let playing = false, position = 0, volume = 100, muted = false;
      window.fixture = {get playing(){return playing}, get position(){return position}, get muted(){return muted}};
      const send = () => parent.postMessage({event:'infoDelivery',
        info:{playerState:playing ? 1 : 2,currentTime:position,duration:40,volume}}, '*');
      addEventListener('message', e => {
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.event === 'listening') send();
        if (m.event !== 'command') return;
        if (m.func === 'playVideo') playing = true;
        if (m.func === 'pauseVideo') playing = false;
        if (m.func === 'seekTo') position = m.args[0];
        if (m.func === 'setVolume') volume = m.args[0];
        if (m.func === 'mute') muted = true;
        if (m.func === 'unMute') muted = false;
        send();
      });
      setInterval(() => { if (playing) position += .1; send(); }, 100);
    </script></body></html>`,
  }));
  host = await context.newPage();
  const button = (scope,name) => scope.getByRole('button',{name,exact:true});
  const waitForTarget = (kind,id) => host.waitForFunction(({kind,id}) => {
    const {ready,target} = window.clipFixture.room.state;
    return ready && target.kind === kind && (!id || target.clip?.id === id);
  }, {kind,id});
  await host.goto(origin + '/src/live/clip.browser.html?lesson=lesson-start&theme=dark');
  await host.waitForFunction(() => window.clipFixture?.api && window.clipFixture.port && !window.clipFixture.api.getAppState().isLoading);
  await button(host,'Testinhalt').click();
  await button(host,'Testvideo').click();
  const local = host.locator('.local-video-canvas-player');
  await host.waitForFunction(() => document.querySelector('.local-video-canvas-player video')?.readyState >= 1);
  await local.locator('video').evaluate(v => { v.currentTime = 3; });
  await host.waitForFunction(() => {
    const v = document.querySelector('.local-video-canvas-player video');
    return !v.seeking && Math.abs(v.currentTime-3) < .1;
  });
  await local.getByRole('slider',{name:'Lautstärke',exact:true}).fill('0.45');

  const popup = host.waitForEvent('popup');
  await button(host,'Raumansicht starten').click();
  room = await popup;
  await room.getByText('Gleich geht’s weiter',{exact:true}).waitFor();
  await waitForTarget('waiting');
  assert.equal(await room.locator('canvas,video,iframe').count(),0);
  record('Starting Room confirms the waiting screen without showing the board or media');

  const controls = host.locator('.room-video-controller').filter({hasText:'test.mp4'});
  await controls.waitFor();
  assert.equal(await host.locator('video,iframe[src*="youtube"]').count(),0);
  record('Room replaces the teacher video with controls and unloads the teacher decoder');
  await button(controls,'Abspielen').tap();
  await waitForTarget('material');
  const video = room.locator('.room-media video');
  await video.waitFor();
  await room.waitForFunction(() => {
    const v = document.querySelector('.room-media video');
    return v && !v.paused && v.played.length && v.currentTime > 3 && !v.muted && Math.abs(v.volume-.45) < .01;
  });
  assert.ok(await video.evaluate(v => v.played.start(0) >= 2.9), 'Room must resume at the teacher seek position');
  await button(controls,'Pausieren').waitFor();
  assert.equal(await room.locator('video').count(),1);
  record('Play leaves waiting for one unmuted Room player with the teacher position and volume');
  await button(controls,'Pausieren').tap();
  await room.waitForFunction(() => document.querySelector('.room-media video').paused);
  await controls.getByRole('slider',{name:'Wiedergabeposition',exact:true}).fill('8');
  await room.waitForFunction(() => Math.abs(document.querySelector('.room-media video').currentTime-8) < .3);
  await controls.getByRole('slider',{name:'Lautstärke',exact:true}).fill('0.35');
  await room.waitForFunction(() => Math.abs(document.querySelector('.room-media video').volume-.35) < .01);
  record('Pause, seek and volume control the Room player');
  await button(host, 'Auswahl').click();
  await host.evaluate(() => {
    const {api} = window.clipFixture;
    const material = api.getSceneElements().find(element => element.customData?.materialKind === 'video');
    api.updateScene({appState:{selectedElementIds:{[material.id]:true},selectedGroupIds:{},editingGroupId:null}});
  });
  await button(host, 'Abdeckung hinzufügen').click();
  await room.locator('.room-media.is-fully-covered').waitFor();
  assert.equal(await video.isVisible(), false);
  await button(host, 'Abdeckung entfernen').click();
  await video.waitFor();
  await waitForTarget('material');
  record('The native MP4 cover hides and reveals the Room player in the same material view');
  await host.screenshot({path:out+'controller-dark.png'});
  await room.screenshot({path:out+'room-video.png'});

  await button(controls,'Abspielen').tap();
  await room.waitForFunction(() => !document.querySelector('.room-media video').paused);
  const original = await video.elementHandle();
  const samePlayer = async () => assert.ok(await original.evaluate(v => v === document.querySelector('.room-media video') && !v.paused && !v.muted));
  await button(controls,'Vollbild').tap();
  await host.waitForFunction(() => window.clipFixture.room.state.ready && Boolean(window.clipFixture.room.state.mediaFullscreenId));
  await samePlayer();
  await button(controls,'Vollbild verlassen').tap();
  await host.waitForFunction(() => window.clipFixture.room.state.ready && !window.clipFixture.room.state.mediaFullscreenId);
  await samePlayer();
  record('Fullscreen keeps the same output player');

  await host.evaluate(() => {
    const {room,api} = window.clipFixture;
    const video = api.getSceneElements().find(e => e.customData?.materialKind === 'video');
    room.showClip({id:'moving-video',number:8,x:video.x,y:video.y,width:video.width,height:video.height});
  });
  await waitForTarget('clip','moving-video');
  const beforeMove = await video.evaluate(v => v.currentTime);
  await host.evaluate(async () => {
    const {room} = window.clipFixture, clip = room.state.target.clip;
    for (let i=1; i<=16; i++) {
      room.moveClip({...clip,x:clip.x+i*2,y:clip.y+i});
      await new Promise(resolve => setTimeout(resolve,35));
    }
  });
  await waitForTarget('clip','moving-video');
  await samePlayer();
  assert.ok(await video.evaluate(v => v.currentTime) > beforeMove);
  record('Moving the active clip keeps the same playing MP4 output');

  const showWorksheet = async () => {
    await host.evaluate(() => {
      const {room,api} = window.clipFixture;
      const text = api.getSceneElements().find(e => e.text?.startsWith('SPÄTERER INHALT'));
      room.showClip({id:'worksheet',number:9,x:text.x-25,y:text.y-55,width:330,height:470});
    });
    await waitForTarget('clip','worksheet');
  };
  await showWorksheet();
  await room.locator('.room-media.is-offscreen video').waitFor({state:'attached'});
  assert.equal(await video.isVisible(),false);
  const beforeWorksheet = await video.evaluate(v => v.currentTime);
  await room.waitForFunction(time => document.querySelector('.room-media video').currentTime > time,beforeWorksheet);
  await samePlayer();
  await button(controls,'Pausieren').tap();
  await room.waitForFunction(() => document.querySelector('.room-media video').paused);
  await button(controls,'Abspielen').tap();
  await room.waitForFunction(() => !document.querySelector('.room-media video').paused);
  await waitForTarget('clip','worksheet');
  await host.evaluate(() => window.clipFixture.room.setCanvas());
  await waitForTarget('canvas');
  await video.waitFor();
  await samePlayer();
  await showWorksheet();
  await samePlayer();
  record('Worksheet and free canvas keep the same unmuted MP4 and its pause/resume controls');

  // Suppress only the lease. The channel still delivers normal frames and commands.
  await host.evaluate(() => {
    const channel = window.clipFixture.room.channel;
    window.originalPost = channel.postMessage.bind(channel);
    channel.postMessage = m => { if (m.type !== 'media-lease') window.originalPost(m); };
  });
  await room.waitForFunction(() => document.querySelector('.room-media video').paused, null, {timeout:6000});
  assert.equal(await video.evaluate(v => v.ended),false);
  await host.evaluate(() => { window.clipFixture.room.channel.postMessage = window.originalPost; });
  record('An expired host lease pauses the output before the video ends');

  await button(host,'Test-YouTube').click();
  const yt = host.locator('.room-video-controller').filter({hasText:'Test YouTube'});
  await yt.waitFor();
  assert.equal(await host.locator('iframe[src*="youtube"]').count(),0);
  await button(yt,'Abspielen').tap();
  const iframe = room.locator('.room-media iframe');
  await iframe.waitFor();
  const front = await (await iframe.elementHandle()).contentFrame();
  await front.waitForFunction(() => window.fixture.playing && !window.fixture.muted);
  await button(yt,'Pausieren').waitFor();
  assert.equal(await video.count(),0);
  record('YouTube uses the same controls and one output iframe (protocol fixture)');
  await showWorksheet();
  await room.locator('.room-media.is-docked iframe').waitFor();
  const ytTime = await front.evaluate(() => window.fixture.position);
  await front.waitForFunction(time => window.fixture.playing && !window.fixture.muted && window.fixture.position > time,ytTime);
  for (const [width,height,side] of [[1440,1000,'right'],[750,700,'below']]) {
    await room.setViewportSize({width,height});
    await room.waitForFunction(({width,height}) => innerWidth === width && innerHeight === height,{width,height});
    const [player,board] = await Promise.all([iframe.boundingBox(),room.locator('.live-view-canvas').boundingBox()]);
    assert.ok(player.width >= 200 && player.height >= 200 && player.x >= 0 && player.y >= 0
      && player.x+player.width <= width && player.y+player.height <= height);
    assert.ok(side === 'right' ? player.x >= board.x+board.width : player.y >= board.y+board.height);
    assert.ok(await front.evaluate(() => window.fixture.playing && !window.fixture.muted));
  }
  record('The same YouTube player stays visible beside or below the worksheet without covering it');
  await host.evaluate(() => {
    const {api} = window.clipFixture, elements = api.getSceneElements();
    const source = elements.find(e => e.customData?.materialKind === 'youtube');
    const rectangle = elements.find(e => e.type === 'rectangle' && !e.customData);
    api.updateScene({elements:[...elements,{...rectangle,id:'youtube-test-cover',x:source.x,y:source.y,
      width:source.width,height:source.height,customData:{role:'image-cover',imageId:source.id}}]});
  });
  await iframe.waitFor({state:'detached'});
  await waitForTarget('clip','worksheet');
  record('Covering YouTube removes the docked player without leaving the worksheet');

  await button(host,/^Room Canvas,/).click();
  await button(host,'Beenden').click();
  await host.locator('.room-video-controller').waitFor({state:'detached'});
  await local.locator('video').waitFor();
  assert.ok(await local.locator('video').evaluate(v => v.paused));
  record('Room end restores paused local playback');
  assert.deepEqual(errors,[]);
  await writeFile(out+'video-checks.json',JSON.stringify({checks,errors},null,2));
} catch (error) {
  await host?.screenshot({path:out+'video-failure.png',timeout:3000}).catch(()=>{});
  await room?.screenshot({path:out+'room-failure.png',timeout:3000}).catch(()=>{});
  console.error(errors);
  throw error;
} finally {
  await browser?.close();
  await vite?.close();
  await rm(archiveRoot,{recursive:true,force:true});
  await rm(out+'vite-cache',{recursive:true,force:true});
}
