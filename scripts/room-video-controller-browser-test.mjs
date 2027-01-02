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
  let failuresLeft = 1;
  const mp4Load = Promise.withResolvers();
  const youtubeLoad = Promise.withResolvers();
  context.setDefaultTimeout(15000);
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    errors.push('Unexpected request to ' + url.origin);
    return route.abort();
  });
  await context.route('**/api/archive/lessons/synthetic-clips/materials/file**', async route => {
    if (new URL(route.request().frame().url()).pathname === '/room.html') {
      await mp4Load.promise;
      if (failuresLeft > 0) {
        failuresLeft--;
        return route.fulfill({status:503,body:'Unavailable'});
      }
    }
    await route.continue();
  });
  await context.route('https://www.youtube-nocookie.com/embed/**', async route => {
    await youtubeLoad.promise;
    await route.fulfill({
      contentType:'text/html', body:`<html><body>YouTube protocol fixture<script>
      let state = 5, position = 0, volume = 100, muted = new URL(location.href).searchParams.get('mute') === '1';
      const starts = [], audibleSeeks = [];
      window.fixture = {starts, audibleSeeks, get playing(){return state === 1}, get position(){return position},
        get muted(){return muted}, get volume(){return volume}};
      const send = () => parent.postMessage({event:'infoDelivery',
        info:{playerState:state,currentTime:position,duration:40,volume}}, '*');
      addEventListener('message', e => {
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.event === 'listening') send();
        if (m.event !== 'command') return;
        if (m.func === 'playVideo') { starts.push({position,volume}); state = 1; }
        if (m.func === 'pauseVideo') state = 2;
        if (m.func === 'seekTo') {
          position = m.args[0];
          if (state === 5) { if (!muted) audibleSeeks.push(position); state = 1; }
        }
        if (m.func === 'setVolume') volume = m.args[0];
        if (m.func === 'mute') muted = true;
        if (m.func === 'unMute') muted = false;
        send();
      });
      setInterval(() => { if (state === 1) position += .1; send(); }, 100);
      </script></body></html>`,
    });
  });
  host = await context.newPage();
  const button = (scope,name) => scope.getByRole('button',{name,exact:true});
  const waitForTarget = (kind,id) => host.waitForFunction(({kind,id}) => {
    const {ready,target} = window.clipFixture.room.state;
    return ready && target.kind === kind && (!id || target.clip?.id === id);
  }, {kind,id});
  await host.goto(origin + '/src/live/clip.browser.html?lesson=lesson-start&theme=dark');
  await host.waitForFunction(() => window.clipFixture?.api && window.clipFixture.port && !window.clipFixture.api.getAppState().isLoading);
  const checkIconStrokes = async player => {
    const icons = await player.locator('svg.lucide').evaluateAll(nodes => nodes.map(icon => ({
      stroke:getComputedStyle(icon).strokeWidth,
      action:!!icon.closest('.audio-canvas-player__actions, .local-video-canvas-player button'),
    })));
    assert.ok(icons.filter(icon => icon.action).length >= 3);
    for (const {stroke, action} of icons) {
      assert.ok(stroke.endsWith('%') && Math.abs(parseFloat(stroke) - 100*(action ? 1.9 : 2)/24) < .001,
        'Player icon must retain the Lucide viewBox stroke at every zoom, got ' + stroke);
    }
  };
  const zoomPlayer = (value, x = 500, y = 330) => host.evaluate(({value,x,y}) => {
    const { api } = window.clipFixture;
    api.updateScene({appState:{zoom:{value},scrollX:500/value-x,scrollY:330/value-y}});
  }, {value,x,y});
  await button(host,'Testaudio').click();
  const audio = host.locator('.audio-canvas-player');
  await host.waitForFunction(()=>document.querySelector('.audio-canvas-player audio')?.readyState >= 1);
  await button(audio,'Wiedergabe einstellen').click();
  const rate = audio.getByRole('combobox');
  await rate.selectOption('0.75');
  await host.waitForFunction(()=>document.querySelector('.audio-canvas-player audio').playbackRate===.75);
  await host.evaluate(()=>{
    const {api}=window.clipFixture;
    api.updateScene({elements:api.getSceneElements().map(e => e.customData?.materialKind==='audio'
      ? {...e,version:e.version+1,versionNonce:e.versionNonce+1,customData:{...e.customData,sourceMaterialPath:'audio/next.mp3'}} : e)});
  });
  await host.waitForFunction(()=>{
    const player=document.querySelector('.audio-canvas-player audio');
    return player.currentSrc.includes('next.mp3') && player.readyState>=1;
  });
  assert.equal(await audio.locator('audio').evaluate(a=>a.playbackRate),Number(await rate.inputValue()));
  record('Audio player speed matches the selected rate after changing sources');
  await button(audio,'Wiedergabe einstellen').click();
  const audioSurface = audio.locator('.audio-canvas-player__surface');
  const media = audio.locator('audio');
  await media.evaluate(el => {el.muted=true;});
  await button(audio,'Abspielen').click();
  await host.waitForFunction(()=>document.querySelector('.audio-canvas-player audio').currentTime > 0);
  const started = await media.evaluate(el => el.currentTime);
  // The fixture uses a compact 250px audio frame with a 460px design grid.
  for (const [value,width] of [[3,750],[0.8,200],[2,500]]) {
    await zoomPlayer(value,135,414);
    await host.waitForFunction(w=>document.querySelector('.audio-canvas-player').offsetWidth===w,width);
    assert.ok(Math.abs((await audioSurface.boundingBox()).width-width)<1);
    await checkIconStrokes(audio);
    const transform = await audioSurface.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).a);
    assert.ok(Math.abs(transform-Math.min(width/460,1))<.001);
    assert.ok(await media.evaluate(el=>!el.paused && el.playbackRate===.75));
  }
  await host.waitForFunction(t=>document.querySelector('.audio-canvas-player audio').currentTime > t,started);
  await button(audio,'Pausieren').click();
  await audio.getByRole('slider',{name:'Wiedergabeposition'}).click();
  await host.waitForFunction(()=>{
    const player=document.querySelector('.audio-canvas-player audio');
    return player.paused && !player.seeking && Math.abs(player.currentTime-player.duration/2)<1;
  });
  await zoomPlayer(1);
  record('Audio zoom retains playback, control hits and layout resolution above design size');
  await button(host,'Testinhalt').click();
  await button(host,'Testvideo').click();
  const local = host.locator('.local-video-canvas-player');
  await host.waitForFunction(() => document.querySelector('.local-video-canvas-player video')?.readyState >= 1);
  const surface = local.locator('.local-video-canvas-player__surface');
  await zoomPlayer(1.5);
  await host.waitForFunction(() => document.querySelector('.local-video-canvas-player').offsetWidth === 960);
  assert.equal((await surface.boundingBox()).width, 960);
  assert.equal(await surface.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a), 1);
  await checkIconStrokes(local);
  await button(local,'Vollbild').click();
  await host.waitForFunction(() => document.fullscreenElement);
  assert.equal(await surface.evaluate(el => Number(getComputedStyle(el).zoom)), 1);
  await button(local,'Vollbild verlassen').click();
  await host.waitForFunction(() => !document.fullscreenElement);
  assert.equal((await surface.boundingBox()).width, 960);
  await zoomPlayer(1);
  record('Local video enlarges at layout resolution and restores the zoomed surface after fullscreen');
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
  const video = room.locator('.room-media video');
  await video.waitFor();
  assert.equal(await video.evaluate(v => v.readyState),0);
  await button(controls,'10 Sekunden vor').tap();
  await button(controls,'Pausieren').tap();
  await controls.getByRole('slider',{name:'Lautstärke',exact:true}).fill('0.25');
  mp4Load.resolve();
  await waitForTarget('material');
  const initialVideo = await video.evaluate(v => ({paused:v.paused,played:v.played.length}));
  assert.equal(initialVideo.paused,true,'MP4 must not start when paused before loading');
  assert.equal(initialVideo.played,0,'MP4 must not play even briefly during initialization');
  await room.waitForFunction(() => {
    const v = document.querySelector('.room-media video');
    return Math.abs(v.currentTime-13)<.3 && !v.seeking && Math.abs(v.volume-.25)<.01;
  });
  assert.equal(failuresLeft,0);
  record('A failed initial MP4 load retries with queued seek, pause and volume intact');
  await button(controls,'Abspielen').tap();
  await room.waitForFunction(() => {
    const v = document.querySelector('.room-media video');
    return v && !v.paused && v.played.length && v.currentTime > 13 && !v.muted && Math.abs(v.volume-.25) < .01;
  });
  assert.ok(await video.evaluate(v => v.played.start(0) >= 12.9), 'Room must resume at the queued seek position');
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
  await button(host, 'Abdecken').click();
  await room.locator('.room-media.is-fully-covered').waitFor();
  assert.equal(await video.isVisible(), false);
  await room.locator('.roller-layer .roller-cloth').waitFor();
  await button(host, 'Aufdecken').click();
  await video.waitFor();
  await waitForTarget('material');
  record('The native MP4 cover hides and reveals the Room player in the same material view');
  await host.evaluate(()=>window.clipFixture.api.updateScene({appState:{selectedElementIds:{},selectedGroupIds:{}}}));
  await host.locator('.roller-shaft').hover();
  await host.locator('.roller-shaft button').click();
  await host.locator('.cover-tool').click();
  const videoEdge = await host.evaluate(async()=>{
    const {api} = window.clipFixture;
    const target = api.getSceneElements().find(e=>e.customData?.materialKind==='video');
    const {sceneCoordsToViewportCoords} = await import('/@id/@excalidraw/excalidraw');
    return sceneCoordsToViewportCoords({sceneX:target.x+target.width/2,sceneY:target.y+6},api.getAppState());
  });
  await host.mouse.click(videoEdge.x,videoEdge.y);
  await host.locator('.roller-pull').tap();
  await room.locator('.room-media.is-fully-covered').waitFor();
  await room.locator('.roller-cloth').waitFor();
  assert.equal(await video.isVisible(),false);
  await host.locator('.roller-shaft').hover();
  await host.locator('.roller-shaft button').click();
  await video.waitFor();
  await waitForTarget('material');
  record('Mounted roller covers and reveals the MP4 without leaving material view');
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

  const expiredPosition = await video.evaluate(v=>v.currentTime);
  const resetOutput = async () => {
    await host.evaluate(() => window.clipFixture.room.waitForClip());
    await waitForTarget('waiting');
    await video.waitFor({state:'detached'});
  };
  await resetOutput();
  failuresLeft = 1;
  await button(controls,'Abspielen').click();
  await waitForTarget('material');
  await room.waitForFunction(() => document.querySelector('.room-media video')?.currentTime > 0
    && !document.querySelector('.room-media video').paused);
  assert.equal(failuresLeft,0);
  assert.ok(Math.abs(await video.evaluate(v=>v.currentTime)-expiredPosition)<.5,'retry preserves the paused position');
  record('A transient failure recovers from a single teacher Play');

  await resetOutput();
  failuresLeft = 5;
  await button(controls,'Abspielen').click();
  await room.waitForFunction(() => Boolean(document.querySelector('.room-media video')?.error));
  await showWorksheet();
  await video.waitFor({state:'detached'});
  await host.waitForTimeout(600);
  assert.equal(failuresLeft,4,'a clip switch cancels the pending retry');
  record('Switching to another clip during a failed start leaves no hidden player');

  failuresLeft = 3;
  await button(controls,'Abspielen').click();
  const alert = host.locator('.live-host-error');
  await alert.waitFor();
  assert.match(await alert.innerText(),/Video konnte im Raumfenster/);
  await host.waitForTimeout(700);
  assert.equal(failuresLeft,1,'stop after one retry');
  assert.ok(await button(controls,'Abspielen').isVisible(),'a failed start must clear the pending Pause button');
  await host.screenshot({path:out+'teacher-load-error.png'});
  failuresLeft = 0;
  await button(controls,'Abspielen').click();
  await waitForTarget('material');
  await room.waitForFunction(() => !document.querySelector('.room-media video')?.paused);
  await alert.waitFor({state:'hidden'});
  record('Permanent failure opens teacher feedback and Play reloads the same video');

  await button(controls,'Pausieren').click();
  await room.waitForFunction(() => document.querySelector('.room-media video')?.paused);
  const pausedPosition = await video.evaluate(v=>v.currentTime);
  await button(host,'Test-YouTube').click();
  const yt = host.locator('.room-video-controller').filter({hasText:'Test YouTube'});
  await yt.waitFor();
  assert.equal(await host.locator('iframe[src*="youtube"]').count(),0);
  await button(yt,'Abspielen').tap();
  const iframe = room.locator('.room-media iframe');
  await iframe.waitFor();
  await yt.evaluate(async controller => {
    const {sendRoomVideoCommand} = await import('/src/live/room-video-status.ts');
    const id = controller.dataset.canvasElementId;
    sendRoomVideoCommand(id,{type:'seek',value:10,playing:true});
    sendRoomVideoCommand(id,{type:'pause'});
    sendRoomVideoCommand(id,{type:'volume',value:.4});
  });
  youtubeLoad.resolve();
  const front = await (await iframe.elementHandle()).contentFrame();
  await front.waitForFunction(() => window.fixture?.position === 10 && window.fixture.volume === 40 && !window.fixture.playing);
  assert.deepEqual(await front.evaluate(() => window.fixture.starts),[],
    'YouTube must not receive playVideo when paused before readiness');
  assert.deepEqual(await front.evaluate(() => window.fixture.audibleSeeks),[],
    'Seeking the cued YouTube video must not start audible playback');
  assert.equal(await video.count(),0);
  await waitForTarget('material');
  await button(yt,'Abspielen').tap();
  await front.waitForFunction(() => window.fixture.playing && !window.fixture.muted);
  assert.deepEqual(await front.evaluate(() => window.fixture.starts),[{position:10,volume:40}]);
  await button(yt,'Pausieren').waitFor();
  assert.equal(await video.count(),0);
  await front.waitForFunction(() => window.fixture.position > 10.3);
  const beforeVolume = await front.evaluate(() => window.fixture.position);
  await yt.getByRole('slider',{name:'Lautstärke',exact:true}).fill('0.45');
  await front.waitForFunction(() => window.fixture.volume === 45);
  assert.ok(await front.evaluate(time => window.fixture.position >= time && window.fixture.starts.length === 1,beforeVolume),
    'A later volume command must not replay the seek or the play command');
  record('Switching to delayed YouTube preserves the seek, pause and volume independently (protocol fixture)');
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
      width:source.width,height:source.height,angle:source.angle,backgroundColor:'#2d695c',roughness:0,fillStyle:'solid',
      customData:{role:'image-cover',roller:1,coverEdge:'top',coverRect:{x:0,y:0,width:1,height:1},
        freeFrame:{x:source.x,y:source.y,width:source.width,height:source.height,angle:source.angle}}}]});
  });
  await iframe.waitFor({state:'detached'});
  await waitForTarget('clip','worksheet');
  record('A free roller over YouTube removes the docked player without leaving the worksheet');

  await button(host,/^Room Canvas,/).click();
  await button(host,'Beenden').click();
  await host.locator('.room-video-controller').waitFor({state:'detached'});
  await local.locator('video').waitFor();
  assert.ok(await local.locator('video').evaluate(v => v.paused));
  await host.waitForFunction(()=>document.querySelector('.local-video-canvas-player video').readyState >= 1);
  const resumed = await local.locator('video').evaluate(v=>({position:v.currentTime,volume:v.volume}));
  assert.ok(Math.abs(resumed.position-pausedPosition)<.5,JSON.stringify({resumed,pausedPosition}));
  assert.ok(Math.abs(resumed.volume-.35)<.01);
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
