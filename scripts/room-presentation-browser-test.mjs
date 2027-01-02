// Local teacher and Room with an empty synthetic lesson, no provider or external server.
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {localExcalidrawFonts} from '../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts';
import {createArchiveMiddleware, renderInteractiveMaterialHtml} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';

const root = fileURLToPath(new URL('../prototypes/surface-shell-a-b/',import.meta.url));
const require = createRequire(root+'package.json');
const {createServer} = await import(require.resolve('vite'));
const {default:react} = await import(require.resolve('@vitejs/plugin-react'));
const playwright = require('playwright');
const {expect} = require('playwright/test');
const temp = await mkdtemp(join(tmpdir(),'room-presentation-'));
let server, browser;
try {
  const archive = join(temp,'archive');
  await initializeEmptyArchive(archive);
  server = await createServer({
    root, configFile:false, cacheDir:join(temp,'vite'),
    define:{__TAFELRAUM_VERSION__:JSON.stringify('room-presentation-check')},
    server:{host:'127.0.0.1',port:0,hmr:false,watch:null},
    plugins:[react(),localExcalidrawFonts(),{name:'room-archive',configureServer(vite) {
      vite.middlewares.use(createArchiveMiddleware(archive));
    }}],
  });
  await server.listen();
  const origin = 'http://127.0.0.1:'+server.httpServer.address().port;
  const engine = playwright[process.argv[2] ?? 'chromium'];
  browser = await engine.launch();
  const context = await browser.newContext({viewport:{width:1440,height:1000},hasTouch:true});
  context.setDefaultTimeout(15000);
  const errors = [];
  context.on('page',page => page.on('pageerror',error => errors.push(error.message)));
  await context.route('**/*',route => {
    const url = new URL(route.request().url());
    if (url.origin === origin && !url.pathname.startsWith('/api/live/')) return route.continue();
    errors.push(url.pathname);
    return route.abort();
  });
  const worksheetURL = origin+'/api/archive/lessons/synthetic-clips/materials/interactive/live-canvas-html/index.html*';
  await context.route(worksheetURL,
    route => route.fulfill({contentType:'text/html',body:'<!doctype html><style>html{background:#ff00ff}</style><main>Room cover fixture</main>'}));
  const host = await context.newPage();
  const button = (page,name) => page.getByRole('button',{name,exact:true});
  await host.goto(origin+'/src/live/clip.browser.html?lesson=lesson-start');
  await host.waitForFunction(() => window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await host.evaluate(() => window.clipFixture.port.placeTimer({clientX:550,clientY:420}));
  await button(host,'Clip aufnehmen').tap();
  const timer = await host.locator('.timer-widget').boundingBox();
  await host.touchscreen.tap(timer.x+timer.width/2,timer.y+timer.height/2);
  await button(host,'Materialclip 1 zeigen').waitFor();
  assert.equal(await host.locator('.timer-widget__editor').count(),0,'Clip capture must not open the timer editor');
  assert.ok(await host.evaluate(() => window.clipFixture.clipControls.addSelected.current(3)));
  const clip = button(host,'Materialclip 3 zeigen');
  await clip.click();
  assert.equal(await clip.getAttribute('aria-pressed'),'true');
  assert.equal(await host.evaluate(() => window.clipFixture.room.state.active),false);
  const liveFrame = host.locator('.clip-frame.is-active');
  const timerShow = button(host, 'Timer zeigen');
  await expect(liveFrame).toHaveCount(0);
  const opened = host.waitForEvent('popup');
  await button(host,'Raumansicht starten').click();
  const room = await opened;
  await host.waitForFunction(() => {
    const {ready,target} = window.clipFixture.room.state;
    return ready && target.kind === 'material' && target.number === 3;
  });
  await expect(liveFrame.locator('.clip-number')).toHaveText('3');
  await expect(timerShow).toHaveAttribute('aria-pressed','true');
  await expect(room.locator('.clip-frame, .timer-widget__show')).toHaveCount(0);
  // Exercise the actual Room tool grip. The bottom-centred toolbar overlaps the fitted timer.
  await button(room,'Werkzeugleiste einblenden').click();
  const grip = room.locator('.room-tools__drag');
  const box = await grip.boundingBox();
  await room.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await room.mouse.down();
  await room.mouse.move(100,120,{steps:12});
  await room.mouse.up();
  const moved = await grip.boundingBox();
  assert.ok(Math.abs(moved.y + moved.height / 2 - 120) < 3, 'grip follows the drag');
  await grip.press('ArrowDown');
  assert.equal((await grip.boundingBox()).y, moved.y + 24);
  await grip.press('ArrowUp');
  await button(room,'Werkzeugleiste ausblenden').click();
  await button(room,'Werkzeugleiste einblenden').click();
  assert.equal((await grip.boundingBox()).y, moved.y, 'toolbar keeps its position after folding');
  // The teacher can still be erasing when a student changes the timer on the display.
  await button(host, 'Radierer').click();
  await host.mouse.move(370, 650);
  await host.mouse.down();
  await host.mouse.move(425, 650);
  const timerSound = () => host.evaluate(() => window.clipFixture.api.getSceneElements()
    .find(element => element.customData?.timerDurationSeconds).customData.timerSoundEnabled);
  const before = await timerSound();
  assert.equal(await host.evaluate(() => window.clipFixture.port.inspectAgentCanvas().busy), true, 'agent sees active eraser');
  await host.evaluate(() => {
    const channel = window.clipFixture.room.channel;
    const receive = event => {
      if (event.data.type !== 'timer-action') return;
      channel.removeEventListener('message', receive);
      window.timerActionReceived = true;
    };
    channel.addEventListener('message', receive);
  });
  await button(room.locator('.timer-widget'), before ? 'Alarm ausschalten' : 'Alarm einschalten').click();
  await host.waitForFunction(() => window.timerActionReceived);
  assert.equal(await timerSound(), before, 'Room must wait for the active teacher eraser');
  await host.mouse.up();
  await expect.poll(timerSound).toBe(!before);
  await button(host, 'Hand').click();
  await room.locator('.timer-widget__start').click();
  await button(host.locator('.timer-widget'),'Pausieren').click();
  await button(room.locator('.timer-widget'),'Fortsetzen').waitFor();
  console.log('The preselected timer clip starts directly and both windows control one timer.');

  await button(host,'Inhalt ausblenden').click();
  await room.getByText('Gleich geht’s weiter',{exact:true}).waitFor();
  await expect(liveFrame).toHaveCount(0);
  await expect(timerShow).toHaveAttribute('aria-pressed','false');
  // Direct presentation reuses the saved outline without selecting its cue.
  await timerShow.click();
  await expect(liveFrame.locator('.clip-number')).toHaveText('3');
  await expect(host.locator('.clip-material-outline')).toHaveCount(1);
  assert.equal(await host.evaluate(() => window.clipFixture.room.state.target.cueId), undefined);
  await button(host,'Inhalt ausblenden').click();
  await button(host,/^Room Canvas,/).click();
  await button(host,'Tafelfläche live zeigen').click();
  await host.waitForFunction(() => window.clipFixture.room.state.ready && window.clipFixture.room.state.target.kind === 'canvas');
  await button(host,'Raumvorschau').click();
  await expect(liveFrame).toHaveCount(0);
  const preview = host.locator('.student-preview.is-room');
  await preview.locator('.timer-widget').waitFor();
  const pointer = '.live-laser-overlay';
  await host.mouse.move(280,300);
  assert.equal(await room.locator(pointer).isVisible(),false);
  await host.keyboard.down('y');
  await host.mouse.move(310,320);
  await room.locator(pointer).waitFor();
  await preview.locator(pointer).waitFor();
  await host.keyboard.up('y');
  await room.locator(pointer).waitFor({state:'hidden'});
  await preview.locator(pointer).waitFor({state:'hidden'});
  assert.equal(await host.evaluate(() => window.clipFixture.api.getSceneElements().length),1);
  console.log('Waiting, live board and preview follow Room. Only the held laser reaches both views.');

  await button(host, 'Test-HTML').click();
  await host.frameLocator('.interactive-html-canvas-frame iframe').locator('main').waitFor();
  await button(host, 'Auswahl').click();
  await host.evaluate(() => {
    const {api, room} = window.clipFixture;
    const material = api.getSceneElements().find(element => element.customData?.materialKind === 'interactive-html');
    api.updateScene({appState:{selectedElementIds:{[material.id]:true},selectedGroupIds:{},editingGroupId:null}});
    const {x,y,width,height} = material;
    room.showClip({id:'html-cover',number:8,x,y,width,height});
  });
  const worksheet = room.locator('.live-interactive-material');
  const iframe = worksheet.locator('iframe');
  await iframe.contentFrame().locator('main').waitFor();
  const centrePixel = async () => {
    const png = await room.screenshot({scale:'css'});
    return room.evaluate(async data => {
      const screenshot = new Image();
      screenshot.src = 'data:image/png;base64,' + data;
      await screenshot.decode();
      const context = document.createElement('canvas').getContext('2d');
      context.drawImage(screenshot, -Math.floor(screenshot.width/2), -Math.floor(screenshot.height/2));
      return [...context.getImageData(0,0,1,1).data].slice(0,3);
    },png.toString('base64'));
  };
  await expect.poll(centrePixel).toEqual([255,0,255]);

  async function checkRail(frameBox) {
    const rail = room.locator('.roller-cloth .roller-hem');
    const railPosition = locator => locator.evaluate(el => new DOMMatrix(el.style.transform).m42);
    await room.evaluate(()=>{
      window.railSamples=[];
      const el=document.querySelector('.roller-cloth .roller-hem');
      const sample=()=>{
        if(!window.railSamples)return;
        window.railSamples.push([performance.now(),new DOMMatrix(el.style.transform).m42]);
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    const control = await host.locator('.roller-rail').boundingBox();
    const x = control.x + control.width*.25, y = control.y + control.height/2;
    await host.mouse.move(x,y);
    await host.mouse.down();
    let startY=y;
    for(const fraction of [.85,.25,.65]) {
      const endY=frameBox.y+frameBox.height*fraction;
      for(let i=1;i<=12;i++){
        await host.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
        await host.mouse.move(x,startY+(endY-startY)*i/12);
      }
      startY=endY;
    }
    await host.mouse.up();
    const finalLength=await host.evaluate(()=>window.clipFixture.api.getSceneElements().find(e=>e.customData?.roller===1).height);
    await expect.poll(()=>railPosition(rail)).toBeCloseTo(finalLength,2);
    await expect.poll(()=>railPosition(host.locator('.student-preview-screen .roller-cloth .roller-hem'))).toBeCloseTo(finalLength,2);
    const samples = await room.evaluate(()=>{const list=window.railSamples;window.railSamples=null;return list;});
    const changes = samples.filter(([,v],i)=>i&&samples[i-1][1]!==v);
    console.log('Room rail',changes.length,'updates in',Math.round(samples.at(-1)[0]-samples[0][0]),'ms across',samples.length,'frames');
    assert.ok(changes.some(([,v])=>v>finalLength) && changes.some(([,v])=>v<finalLength),
      "Room follows both directions before settling at the committed length");
  }

  await host.evaluate(()=>window.clipFixture.api.updateScene({appState:{selectedElementIds:{}}}));
  await host.locator('.cover-tool').click();
  const htmlBox = await host.locator('.interactive-html-canvas-frame').boundingBox();
  await host.mouse.click(htmlBox.x+htmlBox.width/2,htmlBox.y+8);
  await host.locator('.image-roller[data-edge="top"] .roller-pull').tap();
  await expect(worksheet).toHaveAttribute('inert','');
  await checkRail(await host.locator('.image-roller').boundingBox());
  await expect.poll(centrePixel).not.toEqual([255,0,255]);
  await host.locator('.roller-shaft').hover();
  await host.locator('.roller-shaft button').click();
  await expect.poll(centrePixel).toEqual([255,0,255]);

  // A free mask is clipped to the selected material without becoming its annotation.
  await host.evaluate(async () => {
    const {api} = window.clipFixture;
    const {convertToExcalidrawElements} = await import('/@id/@excalidraw/excalidraw');
    const material = api.getSceneElements().find(e => e.customData?.materialKind === 'interactive-html');
    const {x,y,width,height} = material;
    const frame = {x:x-width/4,y,width,height,angle:0};
    const [mask] = convertToExcalidrawElements([{type:'rectangle',...frame,roughness:0,roundness:null,
      strokeWidth:1,strokeColor:'#255e54',backgroundColor:'#255e54',fillStyle:'solid',
      customData:{role:'image-cover',freeFrame:frame,coverRect:{x:0,y:0,width:1,height:1},coverEdge:'top'}}]);
    api.updateScene({elements:[...api.getSceneElements(),mask]});
  });
  const freeMask = room.locator('.jade-mask:not(.leaving)');
  await freeMask.waitFor();
  await host.evaluate(() => {
    const {api,room} = window.clipFixture;
    room.showMaterial(api.getSceneElements().find(e => e.customData?.materialKind === "interactive-html").id,'Synthetic worksheet');
  });
  await host.waitForFunction(()=>window.clipFixture.room.state.ready && window.clipFixture.room.state.target.kind==='material');
  await expect.poll(async()=> (await freeMask.boundingBox())?.width / (await iframe.boundingBox()).width).toBeCloseTo(.75,1);
  await expect.poll(centrePixel).not.toEqual([255,0,255]);
  const content = iframe.contentFrame().locator('main');
  await content.evaluate(el => document.addEventListener('pointerdown',()=>el.dataset.hit='yes',true));
  await room.mouse.click(720,500);
  assert.equal(await content.getAttribute('data-hit'),null);
  const surface = await iframe.boundingBox();
  await room.mouse.click(surface.x + surface.width * .9, surface.y + surface.height / 2);
  await expect(content).toHaveAttribute('data-hit','yes');
  // Exercise the same motion through the clipped material projection.
  await host.evaluate(async () => {
    const {api} = window.clipFixture;
    const {newElementWith} = await import('/@id/@excalidraw/excalidraw');
    api.updateScene({elements:api.getSceneElements().map(e => !e.customData?.freeFrame ? e :
      newElementWith(e,{height:e.height*.55,customData:{...e.customData,roller:1,
        coverRect:{x:0,y:0,width:1,height:.55}}})),appState:{selectedElementIds:{}}});
  });
  const sheet = room.locator('.room-free-roller');
  await sheet.waitFor();
  await expect.poll(()=>sheet.evaluate(el=>el.style.clipPath)).toMatch(/^polygon/);
  await expect.poll(centrePixel).not.toEqual([255,0,255]);
  await checkRail(await host.locator('.image-roller').boundingBox());
  await content.evaluate(el=>delete el.dataset.hit);
  await room.mouse.click(720,500);
  assert.equal(await content.getAttribute('data-hit'),null);
  await room.mouse.click(surface.x + surface.width * .9, surface.y + surface.height / 2);
  await expect(content).toHaveAttribute('data-hit','yes');
  await host.evaluate(async () => {
    const {api} = window.clipFixture;
    const {newElementWith} = await import('/@id/@excalidraw/excalidraw');
    api.updateScene({elements:api.getSceneElements().map(e => {
      if (!e.customData?.freeFrame) return e;
      const frame = {...e.customData.freeFrame,x:e.customData.freeFrame.x+e.width/4};
      return newElementWith(e,{x:frame.x,height:frame.height,customData:{...e.customData,freeFrame:frame,coverRect:{x:0,y:0,width:1,height:1}}});
    })});
  });
  await expect(worksheet).toHaveAttribute('inert','');
  await expect(iframe).toBeHidden();
  await host.evaluate(() => {
    const {api,room} = window.clipFixture;
    const material = api.getSceneElements().find(e => e.customData?.materialKind === "interactive-html");
    const {x,y,width,height} = material;
    api.updateScene({elements:api.getSceneElements().filter(e => !e.customData?.freeFrame),appState:{selectedElementIds:{[material.id]:true},selectedGroupIds:{}}});
    room.showClip({id:'html-cover',number:8,x,y,width,height});
  });
  await freeMask.waitFor({state:'detached'});
  await expect.poll(centrePixel).toEqual([255,0,255]);

  await button(host, 'Abdecken').click();
  await worksheet.and(room.locator('.is-fully-covered')).waitFor({state:'attached'});
  assert.equal(await iframe.isVisible(), false);
  await expect.poll(async () => {
    const [red,green,blue] = await centrePixel();
    return green > red && blue > red && green < 245;
  }, {message:'Opaque jade must replace the magenta worksheet in Room'}).toBe(true);
  await button(host, 'Aufdecken').click();
  await iframe.contentFrame().locator('main').waitFor();
  await expect.poll(centrePixel).toEqual([255,0,255]);
  assert.equal(await host.evaluate(() => window.clipFixture.room.state.target.clip.id), 'html-cover');

  // Exercise old archived bounds before scene normalization can convert them to a line.
  const legacyCover = await host.evaluate(async () => {
    const {createInteractiveMaterialSource} = await import('/src/canvas/interactive-html-live.ts');
    const material = window.clipFixture.api.getSceneElements().find(element => element.customData?.materialKind === 'interactive-html');
    const cover = {...material,id:'legacy-cover',type:'rectangle',width:material.width/2,
      x:material.x+material.width/2,customData:{role:'image-cover',imageId:material.id}};
    const source = createInteractiveMaterialSource(() => {});
    try {
      return (await source.read([material,cover])).materials[0].cover;
    } finally {
      source.stop();
    }
  });
  assert.deepEqual(legacyCover, {x:0.5,y:0,width:0.5,height:1});
  console.log(engine.name()+': native HTML cover and reveal repaint the same Room clip; legacy bounds still project.');

  const actions = host.locator('.interactive-material-quick-actions');
  const showMaterial = button(actions, 'Material zeigen');
  await showMaterial.press('Space');
  const showing = button(actions, 'Material wird gezeigt');
  await expect(showing).toBeDisabled();
  await expect(showing).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(liveFrame.locator('.clip-material-outline')).toHaveCount(1);
  await expect(liveFrame.locator('.clip-number')).toHaveCount(0);
  await expect(showing).toHaveAttribute('aria-pressed','true');
  await expect(showing).toHaveAttribute('title','Material wird gezeigt');
  await host.waitForFunction(()=>window.clipFixture.room.state.ready &&
    window.clipFixture.room.state.target.kind==='material');
  await expect.poll(centrePixel).toEqual([255,0,255]);

  // Returning from another material reuses the teacher's instance ID but mounts
  // a fresh Room document. Hold its response until the clip camera has settled.
  await clip.click();
  await worksheet.waitFor({state:'detached'});
  await host.waitForFunction(() => window.clipFixture.room.state.ready);
  const worksheetResponse = Promise.withResolvers();
  await room.route(worksheetURL, async route => {
    await worksheetResponse.promise;
    const body = renderInteractiveMaterialHtml({}, '<!doctype html><main style="height:2500px">Worksheet</main>',
      {entry:'index.html'}, 'index.html', new URL(route.request().url()));
    await route.fulfill({contentType:'text/html', body});
  }, {times:1});
  try {
    const requested = room.waitForRequest(worksheetURL);
    await host.evaluate(() => {
      const {api, room} = window.clipFixture;
      const {id,x,y,width,height} = api.getSceneElements().find(e => e.customData?.materialKind === 'interactive-html');
      room.showClip({id:'html-cover',number:8,x,y,width,height},{elementId:id,x:0,y:380});
    });
    await requested;
    await room.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await host.evaluate(() => window.clipFixture.room.state.ready), false, 'Wait for the new Room document');
  } finally { worksheetResponse.resolve(); }
  await host.waitForFunction(() => window.clipFixture.room.state.ready);
  await expect.poll(() => iframe.contentFrame().locator('main').evaluate(() => window.scrollY)).toBe(380);
  console.log(engine.name()+': returning to a worksheet waits for its new document and restores the clip offset.');

  const trackRoomRasters = () => {
    const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
    window.roomRasterURLs = new Set();
    URL.createObjectURL = blob => {
      const url = create(blob);
      if (blob.type.startsWith('image/')) window.roomRasterURLs.add(url);
      return url;
    };
    URL.revokeObjectURL = url => {
      revoke(url);
      window.roomRasterURLs.delete(url);
    };
  };
  await room.addInitScript(trackRoomRasters);
  await room.evaluate(trackRoomRasters);
  const raster = await host.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 427;
    const context = canvas.getContext('2d');
    context.fillStyle = '#12a864';
    context.fillRect(0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await context.route(origin+'/src/assets/demo/transport-set.png',
    route => route.fulfill({contentType:'image/png',body:Buffer.from(raster,'base64')}));
  await button(host, 'Testbild').click();
  await host.waitForFunction(() => window.clipFixture.api.getSceneElements().some(element => element.type === 'image'));
  await host.evaluate(() => {
    const {api, room} = window.clipFixture;
    const image = api.getSceneElements().find(element => element.type === 'image');
    api.updateScene({elements:[image]});
    const {x,y,width,height} = image;
    room.showClip({id:'reload-image',number:9,x,y,width,height});
  });
  await host.waitForFunction(() => {
    const {room} = window.clipFixture;
    const scene = room.getPreviewSnapshot()?.scene;
    return room.state.ready && room.state.target.clip?.id === 'reload-image' &&
      scene?.assetIds.length === 1 && room.pendingPreview?.revision === scene.revision;
  });
  const imageURL = () => room.evaluate(() => [...window.roomRasterURLs]);
  await expect.poll(centrePixel).toEqual([18,168,100]);
  await host.evaluate(() => {
    window.clipFixture.api.updateScene({appState:{selectedElementIds:{},selectedGroupIds:{}}});
  });
  await host.locator('.cover-tool').click();
  await host.getByRole('radio',{name:'Sand',exact:true}).click();
  await host.getByRole('radio',{name:'Segeltuch',exact:true}).click();
  const point = await host.evaluate(async () => {
    const {sceneCoordsToViewportCoords} = await import('/@id/@excalidraw/excalidraw');
    const {api} = window.clipFixture;
    const image = api.getSceneElements()[0];
    return sceneCoordsToViewportCoords({sceneX:image.x+image.width/2,sceneY:image.y+4},api.getAppState());
  });
  await host.mouse.move(point.x,point.y);
  await host.locator('.image-roller.preview[data-edge="top"]').waitFor();
  await host.mouse.click(point.x,point.y);
  const rollerGrip = host.locator('.roller-pull');
  await rollerGrip.waitFor();
  await expect(room.locator('.roller-cloth')).toHaveCount(0);
  const rollerGripBox = await rollerGrip.boundingBox();
  const frameBox = await host.locator('.image-roller').boundingBox();
  await host.mouse.move(rollerGripBox.x+22,rollerGripBox.y+22);
  await host.mouse.down();
  await host.mouse.move(rollerGripBox.x+22,rollerGripBox.y+22+frameBox.height*.55,{steps:8});
  await host.mouse.up();
  await room.locator('.roller-cloth[data-direction="top"]').waitFor();
  await host.waitForFunction(()=>Object.values(window.clipFixture.room.getPreviewSnapshot().scene.jade).some(a=>a.roller));
  await expect.poll(centrePixel).not.toEqual([18,168,100]);
  await expect(room.locator('.roller-cloth .roller-hem')).toHaveCSS('background-color','rgb(110, 95, 72)');
  await expect(room.locator('.roller-cloth .roller-winding canvas')).toHaveCount(1);
  await checkRail(frameBox);
  assert.equal((await imageURL()).length,1);
  await room.reload();
  await room.locator('.roller-cloth[data-direction="top"]').waitFor();
  await expect.poll(centrePixel).not.toEqual([18,168,100]);
  await rollerGrip.tap();
  await room.locator('.roller-cloth').waitFor({state:'detached'});
  await expect.poll(centrePixel).toEqual([18,168,100]);
  await host.locator(".roller-shaft").hover();
  await host.locator('.roller-shaft button').click();
  await rollerGrip.waitFor({state:'detached'});
  await host.mouse.click(point.x,point.y+80);
  await expect(host.locator('.cover-tool')).toHaveAttribute('data-hint','Abdecken');
  await button(host, 'Abdecken').click();
  const jade = room.locator('.jade-layer .jade-mask:not(.leaving)');
  await jade.waitFor();
  await button(host, 'Aufdecken').click();
  await jade.waitFor({state:'detached'});
  await expect.poll(centrePixel).toEqual([18,168,100]);
  const initialURLs = await imageURL();
  assert.equal(initialURLs.length,1);
  const initialScene = await host.evaluate(() => {
    const {room} = window.clipFixture;
    const {generation,revision,assetIds} = room.getPreviewSnapshot().scene;
    return {generation,revision,assetIds,clip:room.state.target.clip};
  });

  await button(host,'Inhalt ausblenden').click();
  await room.getByText('Gleich geht’s weiter',{exact:true}).waitFor();
  await host.waitForFunction(() => window.clipFixture.room.getPreviewSnapshot()?.roomWaiting);
  const waitingURLs = await imageURL();
  console.log(engine.name()+': active raster URLs before/hiding '+initialURLs.length+'/'+waitingURLs.length);
  assert.deepEqual(waitingURLs,[],'Waiting must release Room raster URLs after the viewer unmounts');

  const waitForImage = previousRevision => host.waitForFunction(({generation,assetId,previousRevision}) => {
    const {room} = window.clipFixture;
    const scene = room.getPreviewSnapshot()?.scene;
    return room.state.ready && room.state.target.clip?.id === 'reload-image' &&
      scene?.generation === generation && scene.revision > previousRevision && scene.assetIds[0] === assetId;
  },{generation:initialScene.generation,assetId:initialScene.assetIds[0],previousRevision});
  await host.evaluate(clip => window.clipFixture.room.showClip(clip),initialScene.clip);
  await waitForImage(initialScene.revision);
  await expect.poll(centrePixel).toEqual([18,168,100]);
  const restoredURLs = await imageURL();
  assert.equal(restoredURLs.length,1);
  assert.notEqual(restoredURLs[0],initialURLs[0],'The same raster must arrive again after waiting');

  const restoredRevision = await host.evaluate(() => window.clipFixture.room.getPreviewSnapshot().scene.revision);
  await host.evaluate(() => {
    const {room} = window.clipFixture;
    const clip = room.state.target.clip;
    room.waitForClip();
    room.showClip(clip);
  });
  await waitForImage(restoredRevision);
  await expect.poll(centrePixel).toEqual([18,168,100]);
  assert.equal((await imageURL()).length,1);
  console.log(engine.name()+': the same image returns with one active URL, including an immediate wait/show.');

  // A new document must confirm its own frame, including a binary asset that
  // the preceding document already received on the same popup channel.
  const popupUrl = room.url();
  const previous = await host.evaluate(() => {
    const {room} = window.clipFixture;
    const {generation,revision,assetIds} = room.getPreviewSnapshot().scene;
    const channel = room.channel;
    const receive = channel.onmessage;
    // Replay the preceding ACK immediately after the new document's hello,
    // before the host's queued projection can publish a replacement revision.
    channel.onmessage = event => {
      receive.call(channel,event);
      if (event.data.type !== 'ready') return;
      const beforeAck = room.state.ready;
      receive.call(channel,new MessageEvent('message',{
        data:{type:'shown',channel:event.data.channel,generation,revision},
      }));
      window.reloadHandshake = {beforeAck,afterAck:room.state.ready};
      channel.onmessage = receive;
    };
    return {generation,revision,assetIds};
  });

  await room.reload();
  assert.equal(room.isClosed(),false);
  assert.equal(room.url(),popupUrl);
  assert.equal(await host.evaluate(() => window.clipFixture.room.state.active),true,
    'Reloading the open popup must preserve the Room session');
  await host.waitForFunction(() => window.reloadHandshake);
  assert.deepEqual(await host.evaluate(() => window.reloadHandshake),{beforeAck:false,afterAck:false});
  await host.waitForFunction(({generation,revision,assetIds}) => {
    const {room} = window.clipFixture;
    const scene = room.getPreviewSnapshot()?.scene;
    return room.state.ready && room.state.target.clip?.id === 'reload-image' &&
      scene?.generation === generation && scene.revision > revision && scene.assetIds[0] === assetIds[0];
  },previous);

  // Moving the sheet publishes a fresh scene but must not invalidate
  // StudentPreview's object URLs for the unchanged public raster.
  await host.evaluate(() => window.clipFixture.room.setCanvas());
  await host.waitForFunction(() => {
    const {room} = window.clipFixture;
    const preview = room.getPreviewSnapshot();
    return room.state.ready && preview?.scene.presentation?.mode === 'free' && preview.assets.length === 1;
  });
  const beforeMove = await host.evaluateHandle(() => window.clipFixture.room.getPreviewSnapshot());
  await host.evaluate(() => {
    const {api} = window.clipFixture;
    api.updateScene({elements:api.getSceneElements().map(element => element.type === 'image'
      ? {...element, x:element.x + 12, version:element.version + 1, versionNonce:element.versionNonce + 1}
      : element)});
  });
  await host.waitForFunction(before => {
    const current = window.clipFixture.room.getPreviewSnapshot();
    return current?.scene.revision > before.scene.revision &&
      current.scene.elements[0].x === before.scene.elements[0].x + 12;
  },beforeMove);
  assert.equal(await host.evaluate(before =>
    window.clipFixture.room.getPreviewSnapshot().assets === before.assets, beforeMove),true);
  await beforeMove.dispose();

  await room.close();
  await host.waitForFunction(() => !window.clipFixture.room.state.active);
  assert.deepEqual(await host.evaluate(() => {
    const {room} = window.clipFixture;
    return {ready:room.state.ready,preview:room.getPreviewSnapshot()};
  }),{ready:false,preview:null});
  assert.deepEqual(errors,[]);
  console.log(engine.name()+': popup reload confirms a new frame and restores its asset; closing ends Room.');
} finally {
  await browser?.close();
  await server?.close();
  await rm(temp,{recursive:true,force:true});
}
