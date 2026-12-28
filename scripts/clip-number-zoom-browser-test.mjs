// Real ClipLayer/CanvasSurface with a separate, synthetic archive.
// From the app directory: npm run test:browser:clips
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createArchiveMiddleware} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = root + 'output/clip-number-zoom/';
await mkdir(out, {recursive:true});
const require = createRequire(root + 'prototypes/surface-shell-a-b/package.json');
const {createServer} = await import(require.resolve('vite'));
const {default:react} = await import(require.resolve('@vitejs/plugin-react'));
const pw = process.argv[2] ? await import(process.argv[2]) : require('playwright');
const archiveRoot = await mkdtemp(out + 'archive-');
let archive;
const server = await createServer({
  configFile:false, root:root + 'prototypes/surface-shell-a-b', cacheDir:out + 'vite-cache',
  define:{__TAFELRAUM_VERSION__:JSON.stringify('clip-number-check')},
  server:{host:'127.0.0.1', port:0, hmr:false, watch:{ignored:['**/src-tauri/**','**/desktop-resources/**']}},
  plugins:[react(), {name:'synthetic-clip-number-archive', configureServer(s) {
    s.middlewares.use((request,response,next) => archive(request,response,next));
  }}],
});
// Inspect the contour itself. The wrapper must never animate the number or handles.
async function checkClipOutline(page, kind, reduced = false) {
  const active = page.locator('.clip-frame.is-active');
  await active.waitFor();
  const lines = await page.locator('.clip-frame').evaluateAll(frames => frames.map(frame => {
    const material = frame.querySelector('.clip-material-outline');
    const line = material ? getComputedStyle(material) : getComputedStyle(frame, '::before');
    return { kind: material ? 'material' : 'area', live: frame.classList.contains('is-active'),
      style: line.borderTopStyle, weight: parseFloat(line.borderTopWidth),
      motion: line.animationName, wrapper: getComputedStyle(frame).animationName };
  }));
  assert.equal(lines.find(line => line.live)?.kind, kind);
  for (const line of lines) {
    assert.equal(line.style, 'solid');
    assert.equal(line.weight, line.live ? 3 : 1);
    assert.equal(line.motion, line.live && !reduced ? 'clip-breathe' : 'none');
    assert.equal(line.wrapper, 'none');
  }
}

// Creating and replaying a clip must leave the drawing alone. A synthetic
// keyboard command would be visible to unrelated shortcut handlers.
async function checkClipHistory(page) {
  const keys = await page.evaluateHandle(() => {
    const seen = [];
    const watch = event => { if (!event.isTrusted) seen.push(event.key); };
    window.addEventListener('keydown', watch, true);
    return () => { window.removeEventListener('keydown', watch, true); return seen; };
  });
  const persisted = () => page.evaluate(async () => {
    await window.clipFixture.port.flushPersistence();
    return (await (await fetch('/api/archive/lessons/lesson-start/board')).json()).clips ?? [];
  });
  await page.getByRole('button', {name:'Clip aufnehmen',exact:true}).click();
  await page.mouse.move(90,160); await page.mouse.down();
  await page.mouse.move(445,660,{steps:10}); await page.mouse.up();
  const area = page.getByRole('button', {name:'Clip 1 zeigen',exact:true});
  await area.waitFor();
  const first = await persisted();
  assert.equal(first.length, 1);
  const scene = await page.evaluateHandle(() => window.clipFixture.api.getSceneElements());
  await page.evaluate(() => window.clipFixture.port.undo());
  await area.waitFor({state:'detached'});
  assert.deepEqual(await persisted(), []);
  await page.evaluate(() => window.clipFixture.port.redo());
  await area.waitFor();
  assert.deepEqual(await persisted(), first);
  assert.ok(await scene.evaluate(elements => window.clipFixture.api.getSceneElements() === elements));
  assert.deepEqual(await keys.evaluate(stop => stop()), []);
  await scene.dispose();
  await keys.dispose();
  return area;
}

async function checkCameraRendering(page) {
  const result = await page.evaluate(async () => {
    const {sameImageAppearanceFrames, sameElementFocusFrames, sameShapeShadowFrames} =
      await import('/src/canvas/canvas-element-frames.ts');
    const box = {elementId:'a', angle:0, centerX:55, centerY:62, width:100, height:50,
      viewportWidth:800, viewportHeight:600, cornerRadius:5, opacity:1, shapeType:'ellipse'};
    const resized = {...box, viewportWidth:900};
    const {interactiveHtmlCanvasWheel} = await import('/src/canvas/interactive-html-embed.ts');
    const {api} = window.clipFixture;
    const start = api.getAppState();
    const point = {x:140, y:100};
    const root = {left:start.offsetLeft, top:start.offsetTop};
    const camera = () => {
      const {zoom,scrollX,scrollY,shouldCacheIgnoreZoom} = api.getAppState();
      return [zoom.value, scrollX, scrollY, shouldCacheIgnoreZoom];
    };
    const initial = camera();
    for (const deltaY of [3,3,-3,-3]) {
      api.applyWheel(interactiveHtmlCanvasWheel({
        type:'tafelraum:interactive-zoom', deltaX:0, deltaY,
      }, point, root));
    }
    // Wheel deltas share a queued update. Observe the committed camera.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return {
      initial, current:camera(),
      image:sameImageAppearanceFrames([box],[resized]),
      focus:sameElementFocusFrames([box],[resized]),
      shape:sameShapeShadowFrames([box],[resized]),
      changes:[{centerX:60},{cornerRadius:0},{angle:1},{opacity:0},{elementId:'b'},{width:120}]
        .map(change => sameImageAppearanceFrames([box],[{...box,...change}])),
    };
  });
  assert.equal(result.image,true);
  assert.equal(result.shape,false);
  assert.equal(result.focus,false);
  assert.ok(result.changes.every(same => !same));
  assert.equal(result.current[3], true);
  for (let i=0;i<3;i++) assert.ok(Math.abs(result.initial[i]-result.current[i]) < 1e-8);
  await page.waitForFunction(() => !window.clipFixture.api.getAppState().shouldCacheIgnoreZoom);
}

// The editor unit tests run without frame throttling. Start a real drag,
// then deliver four absolute points in one frame and release after paint.
async function checkPanBurst(page) {
  const canvas = page.locator('.canvas-engine canvas.interactive');
  await canvas.hover({position:{x:400,y:278}});
  const before = await page.evaluate(() => {
    window.addEventListener('pointerdown', e => {
      window.panStart = {pointerId:e.pointerId,x:e.clientX,y:e.clientY};
    }, {once:true,capture:true});
    const {scrollX,scrollY,zoom} = window.clipFixture.api.getAppState();
    return {scrollX,scrollY,zoom:zoom.value};
  });
  await page.mouse.down({button:'middle'});
  try {
    await canvas.evaluate(async el => {
      const {pointerId,x,y}=window.panStart;
      for (let k=1;k<=4;k++) {
        el.dispatchEvent(new PointerEvent('pointermove',{
          bubbles:true, cancelable:true, pointerId, pointerType:'mouse',
          isPrimary:true, buttons:4, button:-1, clientX:x+k*5, clientY:y+k*3,
        }));
      }
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
  } finally {
    await page.mouse.up({button:'middle'});
  }
  const delta = await page.evaluate(({scrollX,scrollY,zoom}) => {
    const current = window.clipFixture.api.getAppState();
    return [(current.scrollX-scrollX)*zoom,(current.scrollY-scrollY)*zoom];
  },before);
  assert.deepEqual(delta.map(Math.round),[20,12]);
  await page.evaluate(({scrollX,scrollY})=>{
    window.clipFixture.api.updateScene({appState:{scrollX,scrollY}});
    delete window.panStart;
  },before);
  await page.waitForFunction(({scrollX,scrollY})=>{
    const current = window.clipFixture.api.getAppState();
    return current.scrollX===scrollX && current.scrollY===scrollY;
  },before);
}

async function checkWorksheetPan(page,teacherHtml,settled,sheetScroll,savedView) {
  // A worksheet moves with the board. Hold its actual release message so
  // both engines exercise the case where a camera reset arrives first.
  await page.getByRole('button',{name:'Hand',exact:true}).click();
  const iframe=page.locator('.interactive-html-canvas-frame iframe');
  await iframe.evaluate(el=>{
    const hold=event=>{
      if(event.source!==el.contentWindow || event.data?.type!=='tafelraum:interactive-pan'
        || event.data.phase!=='end') return;
      window.removeEventListener('message',hold,true);
      event.stopImmediatePropagation();
      window.worksheetRelease=event.data;
    };
    window.addEventListener('message',hold,true);
  });
  const bounds=await iframe.boundingBox();
  const x=Math.round(bounds.x+bounds.width*.35), y=Math.round(bounds.y+bounds.height*.4);
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+80,y+48,{steps:20});
  await page.mouse.up();
  await page.waitForFunction(({scrollX,scrollY})=>{
    const state=window.clipFixture.api.getAppState();
    return window.worksheetRelease && Math.abs(state.scrollX-scrollX-80)<.1
      && Math.abs(state.scrollY-scrollY-48)<.1;
  },settled);
  assert.equal(await teacherHtml.evaluate(main=>main.ownerDocument.defaultView.scrollY),sheetScroll);
  const release=await page.evaluate(view=>{
    window.clipFixture.api.updateScene({appState:view});
    const message=window.worksheetRelease;
    delete window.worksheetRelease;
    return message;
  },savedView);
  const restored=view=>{
    const current=window.clipFixture.api.getAppState();
    return current.zoom.value===view.zoom.value && current.scrollX===view.scrollX && current.scrollY===view.scrollY;
  };
  await page.waitForFunction(restored,savedView);
  await iframe.evaluate(el=>{
    window.releaseDelivered=new Promise(resolve=>{
      const received=event=>{
        if(event.source!==el.contentWindow || event.data?.type!=='tafelraum:interactive-pan'
          || event.data.phase!=='end') return;
        window.removeEventListener('message',received);
        requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)));
      };
      window.addEventListener('message',received);
    });
  });
  await teacherHtml.evaluate((el,message)=>el.ownerDocument.defaultView.parent.postMessage(message,'*'),release);
  await page.waitForFunction(()=>window.releaseDelivered);
  await page.evaluate(()=>{delete window.releaseDelivered;});
  assert.ok(await page.evaluate(restored,savedView),'A late release must not move the new camera');
}

async function checkRoomCameraReturn(page) {
  const ready = kind => page.waitForFunction(kind => {
    const {state} = window.clipFixture.room;
    return state.ready && state.target.kind === kind;
  }, kind);
  const camera = () => page.evaluate(() => {
    const {scrollX, scrollY, zoom} = window.clipFixture.api.getAppState();
    return {scrollX, scrollY, zoom: zoom.value};
  });
  const canvas = page.frameLocator('#clip-fixture-room').locator('.live-view-canvas.is-ready canvas.static');
  const roomPixels = () => canvas.evaluate(async el => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return el.toDataURL();
  });

  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(() => window.clipFixture.api.updateScene({appState:{zoom:{value:1}, scrollX:0, scrollY:0}}));
  await page.waitForFunction(() => window.clipFixture.api.getAppState().zoom.value === 1);
  // Continue zooming from the restored camera for the second trip.
  for (const aboveToolbarLimit of [false, true]) {
    const previousZoom = (await camera()).zoom;
    await page.mouse.move(650,300);
    await page.keyboard.down('Control');
    try {
      const threshold = aboveToolbarLimit ? 4 : 2;
      for (let step = 0; step < 20 && (await camera()).zoom < threshold; step++) {
        const before = (await camera()).zoom;
        await page.mouse.wheel(0,-95);
        await page.waitForFunction(z => window.clipFixture.api.getAppState().zoom.value > z, before);
      }
    } finally { await page.keyboard.up('Control'); }
    const shared = await camera();
    assert.ok(shared.zoom > previousZoom);
    assert.equal(shared.zoom > 3, aboveToolbarLimit);
    // Compare the final raster with the immediately restored Room frame.
    // The teacher and receiver may still be scaling different cached rasters
    // during the last wheel event. Camera coordinates above must already match.
    await page.waitForFunction(() => !window.clipFixture.api.getAppState().shouldCacheIgnoreZoom);
    const sharedPixels = await roomPixels();

    await page.keyboard.press('1');
    await ready('clip');
    await checkClipOutline(page, 'area', true);
    const clipPixels = await roomPixels();
    assert.ok(clipPixels !== sharedPixels, 'The receiver shows the selected clip');
    await page.mouse.move(850,760);
    await page.mouse.wheel(475,280);
    await page.waitForFunction(x => window.clipFixture.api.getAppState().scrollX !== x, shared.scrollX);
    assert.ok(await roomPixels() === clipPixels, 'Private teacher pan leaves the room clip intact');

    await page.getByRole('button',{name:'Inhalt ausblenden',exact:true}).click();
    await ready('waiting');
    await page.evaluate(()=>window.clipFixture.room.setCanvas());
    await ready('canvas');
    const restored = await camera();
    assert.ok(Math.abs(restored.zoom - shared.zoom) < 1e-6,
      `Shared zoom ${shared.zoom} restored as ${restored.zoom}`);
    assert.ok(Math.abs(restored.scrollX - shared.scrollX) < 0.01 && Math.abs(restored.scrollY - shared.scrollY) < 0.01,
      'The teacher returns to the shared position');
    assert.ok(await roomPixels() === sharedPixels, 'The receiver returns to the same visible canvas');
  }
  await page.emulateMedia({reducedMotion:'no-preference'});
}

const results = [];
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  for (const engine of ['chromium','webkit']) {
    const engineArchive = archiveRoot + '/' + engine;
    await mkdir(engineArchive);
    await initializeEmptyArchive(engineArchive);
    const catalogPath = engineArchive + '/archive.json';
    const catalog = JSON.parse(await readFile(catalogPath,'utf8'));
    catalog.catalog.lessons[0].materialBasis = {scope:'lesson',archivePath:'material',archiveSeriesId:'series-start'};
    await writeFile(catalogPath,JSON.stringify(catalog));
    const htmlPath = engineArchive + '/material/interaktiv/scroll-test';
    await mkdir(htmlPath,{recursive:true});
    await writeFile(htmlPath + '/manifest.json',JSON.stringify({
      format:'tafelraum-interactive-html',schemaVersion:1,id:'scroll-test',title:'Scrolltest',entry:'index.html',
      defaultViewport:{width:600,height:448},
    }));
    await writeFile(htmlPath + '/index.html','<!doctype html><meta charset="utf-8"><title>Scrolltest</title><main style="height:1600px">Scrollbares Testblatt</main>');
    archive = createArchiveMiddleware(engineArchive);
    const browser = await pw[engine].launch({headless:true});
    try {
      const page = await browser.newPage({viewport:{width:1920,height:1050}, hasTouch:true});
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + '/src/live/clip.browser.html?lesson=lesson-start&inlineRoom');
      await page.waitForFunction(() => window.clipFixture?.api && window.clipFixture.port && !window.clipFixture.api.getAppState().isLoading);
      await checkCameraRendering(page);
      await checkPanBurst(page);
      await page.getByRole('button', {name:'Testinhalt',exact:true}).click();
      const area = await checkClipHistory(page);
      await page.getByRole('button', {name:'Testbild',exact:true}).click();
      await page.waitForFunction(() => window.clipFixture.api.getSceneElements().some(e => e.type === 'image' && !e.isDeleted));
      await page.evaluate(() => {
        const api = window.clipFixture.api, image = api.getSceneElements().find(e => e.type === 'image' && !e.isDeleted);
        api.updateScene({elements:api.getSceneElements().map(e => e.id === image.id ? {...e,x:550,y:90,width:500,height:400} : e),
          appState:{selectedElementIds:{[image.id]:true}}});
      });
      await page.keyboard.press('Control+2');
      let material = page.getByRole('button', {name:'Materialclip 2 zeigen',exact:true});
      await material.waitFor();
      await material.locator('..').click({button:'right'});
      await page.getByRole('menuitem', {name:'Nummer ändern',exact:true}).click();
      await page.getByLabel('Neue Nummer', {exact:true}).fill('99');
      await page.getByRole('button', {name:'Übernehmen',exact:true}).click();
      material = page.getByRole('button', {name:'Materialclip 99 zeigen',exact:true});
      await material.waitFor();
      await page.evaluate(() => window.clipFixture.api.updateScene({appState:{selectedElementIds:{}}}));
      const savedClips = await page.evaluate(async () => {
        await window.clipFixture.port.flushPersistence();
        return (await (await fetch('/api/archive/lessons/lesson-start/board')).json()).clips;
      });
      for (const theme of ['light','dark']) {
        if (theme === 'dark') await page.getByRole('button', {name:'Theme wechseln',exact:true}).click();
        for (const zoom of [.1,.25,.5,1,2,3]) {
          await page.evaluate(zoom => window.clipFixture.api.updateScene({appState:{zoom:{value:zoom},scrollX:0,scrollY:0}}), zoom);
          await page.waitForFunction(zoom => +document.querySelector('.clip-layer').style.getPropertyValue('--clip-control-scale') === Math.min(1,zoom), zoom);
          const metrics = await page.locator('.clip-number').evaluateAll(buttons => buttons.map(button => {
            const hit = button.getBoundingClientRect(), badge = button.querySelector('.clip-number-badge'), rect = badge.getBoundingClientRect();
            const style = getComputedStyle(badge);
            return {number:button.textContent,hitWidth:hit.width,hitHeight:hit.height,width:rect.width,height:rect.height,
              fontSize:parseFloat(style.fontSize),color:style.color,background:style.backgroundColor};
          }));
          for (const item of metrics) {
            assert.equal(item.hitWidth,48); assert.equal(item.hitHeight,48);
            assert.ok(Math.abs(item.width - 48 * Math.min(1,zoom)) < .01);
            assert.ok(Math.abs(item.height - item.width) < .01);
            assert.equal(item.fontSize,24);
          }
          const moveButton = page.locator('.clip-move');
          if (zoom === .5) {
            await moveButton.hover();
            assert.equal(await moveButton.evaluate(button => getComputedStyle(button).backgroundColor), 'rgba(0, 0, 0, 0)');
          }
          const grip = await moveButton.evaluate(button => {
            const hit = button.getBoundingClientRect();
            const tile = button.querySelector('.clip-move-badge').getBoundingClientRect();
            return [hit.width, hit.height, tile.width, tile.height, tile.right - hit.right, tile.top - hit.top];
          });
          assert.deepEqual(grip.slice(0,2), [48,48]);
          assert.ok(Math.abs(grip[2] - metrics[0].width) < .01 && Math.abs(grip[3] - metrics[0].height) < .01);
          assert.ok(grip.slice(4).every(offset => Math.abs(offset) < .01));
          results.push({engine,theme,zoom,metrics,grip});
          if ([.25,.5,1,2].includes(zoom)) await page.screenshot({path:out + `${engine}-${theme}-${zoom}.png`});
        }
      }
      await page.getByRole('button',{name:'Raumansicht starten',exact:true}).click();
      const receiverFrame=page.locator('#clip-fixture-room');
      const receiver=page.frameLocator('#clip-fixture-room');
      // Keep the synthetic receiver clear of the teacher preview while both are visible.
      const inlineRoomStyle=await receiverFrame.evaluate(frame=>{
        const original=frame.style.cssText;
        frame.style.left='8px';
        frame.style.right='auto';
        return original;
      });
      const waitingText='Gleich geht’s weiter';
      await receiver.getByText(waitingText,{exact:true}).waitFor();
      assert.equal(await receiver.locator('.live-view-canvas,.room-tools').count(),0);
      await page.getByRole('button',{name:/^Room Canvas,/}).click();
      await page.getByRole('button',{name:'Raumvorschau',exact:true}).click();
      await page.locator('.student-preview-screen').getByText(waitingText,{exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Auf Lehrerfläche zentrieren'}).isDisabled(),true);
      await page.screenshot({path:out + engine + '-room-waiting-preview.png',animations:'disabled'});
      await page.getByRole('button',{name:'Raumvorschau schließen',exact:true}).click();
      await page.getByRole('button',{name:/^Room Canvas,/}).click();
      await page.getByRole('button',{name:'Tafelfläche live zeigen',exact:true}).click();
      await receiverFrame.evaluate((frame,style)=>{frame.style.cssText=style;},inlineRoomStyle);
      await checkRoomCameraReturn(page);
      await page.evaluate(() => window.clipFixture.api.updateScene({appState:{zoom:{value:.5},scrollX:0,scrollY:0}}));
      // A real touch tap in the badge selects; a tap in its invisible extension
      // still reaches the same accessible 48px control.
      let rect = await area.boundingBox();
      await page.touchscreen.tap(rect.x+40,rect.y+40);
      await page.waitForFunction(() => document.querySelector('[aria-label="Clip 1 zeigen"]').getAttribute('aria-pressed') === 'true');
      const activeColors = await area.locator('.clip-number-badge').evaluate(el => {
        const style = getComputedStyle(el); return {foreground:style.color,background:style.backgroundColor};
      });
      assert.notEqual(activeColors.foreground,activeColors.background);

      // Room renders from local asset URLs like the teacher preview, but a
      // zoomed Room clip has its own bounded, interactive camera.
      await page.waitForFunction(() => window.clipFixture.room.state.ready && window.clipFixture.room.state.target.kind==='clip');
      await checkClipOutline(page, 'area');
      const roomFrame=page.frameLocator('#clip-fixture-room');
      await roomFrame.getByRole('button',{name:'Werkzeugleiste einblenden',exact:true}).click();
      const hand=roomFrame.getByRole('button',{name:'Hand',exact:true});
      await hand.click();
      const stage=roomFrame.locator('.live-view-canvas.is-clip.is-ready');
      await stage.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished)));
      const roomBox=await page.locator('#clip-fixture-room').boundingBox();
      const x=roomBox.x+207,y=roomBox.y+142;
      const raster=stage.locator('canvas.static');
      const pixels=()=>raster.evaluate(canvas=>canvas.toDataURL());
      const hostState=()=>page.evaluate(()=>{
        const api=window.clipFixture.api,{scrollX,scrollY,zoom}=api.getAppState();
        return {scrollX,scrollY,zoom,objects:api.getSceneElements().map(({id,version})=>[id,version])};
      });
      const beforeHand=await hostState(), fittedInset=await stage.evaluate(el=>el.style.clipPath);
      await page.mouse.move(x,y);
      await page.keyboard.down('Control');
      for(let i=0;i<4;i++)await page.mouse.wheel(0,-110);
      await page.keyboard.up('Control');
      assert.notEqual(await stage.evaluate(el=>el.style.clipPath),fittedInset,'Room zoom must not snap back to fit');
      const zoomed=await pixels();
      await page.mouse.down();await page.mouse.move(x+30,y-38,{steps:10});await page.mouse.up();
      assert.notEqual(await pixels(),zoomed,'the hand pans a zoomed Room clip with a mouse');
      if(engine==='chromium'){
        const input=await page.context().newCDPSession(page);
        const beforeTouch=await pixels();
        await input.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+30,y:y-38}]});
        for(let i=1;i<=8;i++)await input.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+30-30*i/8,y:y-38+38*i/8}]});
        await input.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        assert.notEqual(await pixels(),beforeTouch,'the hand pans a zoomed Room clip with touch');
        await input.detach();
      }
      assert.equal(await hand.getAttribute('aria-pressed'),'true');
      assert.equal(await roomFrame.locator('.room-object-input,.room-ink-input').count(),0);
      assert.deepEqual(await hostState(),beforeHand,'Room hand gestures leave teacher camera and objects intact');

      await material.focus(); await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('[aria-label="Materialclip 99 zeigen"]').getAttribute('aria-pressed') === 'true');
      await page.waitForFunction(() => window.clipFixture.room.state.ready && document.querySelector('.clip-frame.is-active'));
      await checkClipOutline(page, 'material');
      await page.screenshot({path:out + engine + '-active-overview.png', animations:'disabled'});
      // Menu remains reachable at overview zoom; Escape and deletion/undo retain
      // the existing clip data path.
      await material.locator('..').click({button:'right'});
      await page.getByRole('menuitem', {name:'Entfernen',exact:true}).waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await page.getByRole('menu').count(),0);
      const afterZoom = await page.evaluate(async () => {
        await window.clipFixture.port.flushPersistence();
        return (await (await fetch('/api/archive/lessons/lesson-start/board')).json()).clips;
      });
      assert.deepEqual(afterZoom,savedClips,'zoom and selection preserve stored clip geometry and numbering');
      await material.locator('..').click({button:'right'});
      await page.getByRole('menuitem', {name:'Entfernen',exact:true}).click();
      assert.equal(await material.count(),0);
      await page.evaluate(() => window.clipFixture.port.undo());
      await material.waitFor();
      await page.evaluate(() => window.clipFixture.port.redo());
      await material.waitFor({state:'detached'});
      await page.evaluate(() => window.clipFixture.port.undo());
      await material.waitFor();

      // The first room document opens but never runs its receiver, as with a
      // white window. Recovery must actually launch a new receiver and show the
      // already selected clip, not just retry publishing to the dead channel.
      await page.getByRole('button', {name:/^Room Canvas,/}).click();
      await page.getByRole('button', {name:'Beenden',exact:true}).press('Enter');
      await page.route('**/room.html?channel=*', route => route.fulfill({
        contentType:'text/html', body:'<!doctype html><title>Room Canvas</title>',
      }), {times:1});
      await page.getByRole('button',{name:'Raumansicht starten',exact:true}).click();
      await page.getByRole('button', {name:'Room Canvas, Wird vorbereitet …',exact:true}).waitFor();
      // The simulated second display must not intercept clicks on the teacher's retry button.
      await receiverFrame.evaluate(frame => { frame.style.left='8px'; frame.style.right='auto'; });
      const firstRoomUrl = await receiverFrame.getAttribute('src');
      await material.focus(); await page.keyboard.press('Enter');
      await page.getByRole('button', {name:'Room Canvas, Nicht bereit',exact:true}).click();
      const startupError = page.getByRole('alert').filter({hasText:'Room Canvas konnte nicht starten.'});
      await startupError.waitFor();
      await startupError.screenshot({path:out + engine + '-room-startup-error.png'});
      await startupError.getByRole('button', {name:'Erneut versuchen',exact:true}).click();
      await page.waitForFunction(() => window.clipFixture.room.state.ready &&
        document.querySelector('[aria-label="Materialclip 99 zeigen"]').closest('.clip-frame').classList.contains('is-active'));
      assert.notEqual(await page.locator('#clip-fixture-room').getAttribute('src'),firstRoomUrl);
      await startupError.waitFor({state:'hidden'});

      // The PDF renderer places an independent raster element per page.
      await page.evaluate(() => window.clipFixture.api.updateScene({
        appState:{zoom:{value:1},scrollX:0,scrollY:0,selectedElementIds:{}},
      }));
      await page.waitForFunction(() => +document.querySelector('.clip-layer').style.getPropertyValue('--clip-control-scale') === 1);
      const pdf = await page.evaluate(async () => {
        const {api,port} = window.clipFixture;
        const image = api.getSceneElements().find(element => element.type === 'image');
        const file = api.getFiles()[image.fileId];
        const layer = document.querySelector('.clip-layer').getBoundingClientRect();
        await port.placeImages([{id:crypto.randomUUID(),dataUrl:file.dataURL,mimeType:'image/png',pixelWidth:640,pixelHeight:427,
          source:{fileName:'Testblatt.pdf',kind:'pdf-page',pageNumber:1}},
          {id:crypto.randomUUID(),dataUrl:file.dataURL,mimeType:'image/png',pixelWidth:640,pixelHeight:427,
            source:{fileName:'Testblatt.pdf',kind:'pdf-page',pageNumber:2}}],{clientX:layer.x+1240,clientY:layer.y+375});
        const sheet = api.getSceneElements().find(element => element.customData?.sourceKind === 'pdf-page');
        return {id:sheet.id,x:sheet.x,y:sheet.y};
      });
      const layer = await page.locator('.clip-layer').boundingBox();
      const pageX = layer.x + pdf.x, pageY = layer.y + pdf.y;
      await page.getByRole('button', {name:'Clip aufnehmen',exact:true}).click();
      const hover = page.locator('.clip-layer > .clip-material-outline.is-preview');
      await page.mouse.move(pageX+50,pageY+55);
      await hover.waitFor();
      const bounds = await hover.boundingBox();
      assert.ok(Math.abs(bounds.x - pageX) < 1 && Math.abs(bounds.y - pageY) < 1);
      await page.mouse.move(layer.x+15,layer.y+20);
      await hover.waitFor({state:'detached'});
      await page.mouse.move(pageX+50,pageY+55);
      await hover.waitFor();
      await page.mouse.down();
      // A held click and a small tremor must not paint an area badge over the page.
      const areaFrames = page.locator('.clip-frame:not(.is-material)');
      const painted = () => page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await painted();
      assert.equal(await areaFrames.count(), 1, 'No provisional clip on press');
      await page.mouse.move(pageX+54,pageY+58);
      await painted();
      assert.equal(await areaFrames.count(), 1, 'No provisional clip within click tolerance');
      assert.deepEqual(await hover.boundingBox(), bounds);
      await page.mouse.move(pageX+250,pageY+170,{steps:10});
      await painted();
      assert.equal(await hover.count(), 0);
      assert.equal(await areaFrames.count(), 2, 'A deliberate drag previews the area before release');
      await page.mouse.up();
      const pdfClip = page.getByRole('button', {name:'Clip 2 zeigen',exact:true});
      const frame = pdfClip.locator('xpath=../..');
      const framePosition = locator => locator.evaluate(el => ({x:parseFloat(el.style.left),y:parseFloat(el.style.top)}));
      const freeFrame = area.locator('xpath=../..');
      const originalFrame = await framePosition(frame);
      const originalFree = await framePosition(freeFrame);
      await page.keyboard.press('2');
      await page.waitForFunction(() => window.clipFixture.room.state.ready && window.clipFixture.room.state.target.kind === 'clip');
      await page.getByRole('button', {name:'Auswahl',exact:true}).click();
      await page.waitForFunction(() => window.clipFixture.api.getAppState().activeTool.type === 'selection');
      await page.mouse.move(pageX+300,pageY+210);
      await page.mouse.down();
      // Excalidraw handles drag samples per animation frame. Keep the simulated
      // mouse on the same display cadence before releasing at the final point.
      for (let step = 1; step <= 10; step++) {
        await page.mouse.move(pageX + 300 + 125 * step / 10, pageY + 210 + 85 * step / 10);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      }
      await page.mouse.up();
      await page.waitForFunction(({id,x,y}) => {
        const current = window.clipFixture.api.getSceneElements().find(element => element.id === id);
        return current?.x === x+125 && current?.y === y+85;
      },pdf);
      const movedFrame = {x:originalFrame.x+125,y:originalFrame.y+85};
      await page.waitForFunction(({x,y}) => {
        const target = window.clipFixture.room.state.target;
        return target.kind === 'clip' && target.clip.x === x && target.clip.y === y;
      },movedFrame);
      assert.deepEqual(await framePosition(frame),movedFrame);
      assert.deepEqual(await framePosition(freeFrame),originalFree);
      await page.evaluate(() => window.clipFixture.port.undo());
      await page.waitForFunction(({x,y}) => {
        const target = window.clipFixture.room.state.target;
        return target.kind === 'clip' && target.clip.x === x && target.clip.y === y;
      },originalFrame,{timeout:3500}).catch(async error => {
        const state = await page.evaluate(id => {
          const {api,room} = window.clipFixture;
          const image = api.getSceneElements().find(element => element.id === id);
          return {image:{x:image?.x,y:image?.y,sourceKind:image?.customData?.sourceKind},target:room.state.target};
        },pdf.id);
        throw new Error(`Undo did not return to ${JSON.stringify(originalFrame)}. Current state: ${JSON.stringify(state)}`,{cause:error});
      });
      assert.deepEqual(await framePosition(frame),originalFrame);
      await page.evaluate(() => window.clipFixture.port.redo());
      await page.waitForFunction(({x,y}) => {
        const target = window.clipFixture.room.state.target;
        return target.kind === 'clip' && target.clip.x === x && target.clip.y === y;
      },movedFrame);
      await page.evaluate(() => window.clipFixture.port.flushPersistence());
      await page.reload();
      assert.deepEqual(await framePosition(frame),movedFrame);
      assert.deepEqual(await framePosition(freeFrame),originalFree);

      await page.evaluate(() => window.clipFixture.port.placeInteractiveHtml({
        archiveMaterialPath:'material/interaktiv/scroll-test',id:'scroll-test',lessonId:'lesson-start',
        title:'Scrolltest',entry:'index.html',print:null,defaultViewport:{width:600,height:448},
      },{clientX:700,clientY:400}));
      const teacherHtml = page.frameLocator('.interactive-html-canvas-frame iframe').locator('main');
      await teacherHtml.waitFor();
      // A real sandboxed worksheet sends separate postMessage tasks. No delta
      // may disappear, and changing the board zoom must not scroll the page.
      const savedView = await page.evaluate(() => {
        const {scrollX,scrollY,zoom} = window.clipFixture.api.getAppState();
        return {scrollX,scrollY,zoom};
      });
      await page.evaluate(() => window.clipFixture.api.updateScene({appState:{zoom:{value:1}}}));
      await page.waitForFunction(() => window.clipFixture.api.getAppState().zoom.value===1);
      const sendBurst = deltaY => teacherHtml.evaluate((main,deltaY)=>{
        for (let n=0;n<3;n++) main.dispatchEvent(new WheelEvent('wheel',{
          bubbles:true, cancelable:true, clientX:80, clientY:100, deltaY, ctrlKey:true,
        }));
      },deltaY);
      const sheetScroll = await teacherHtml.evaluate(main=>main.ownerDocument.defaultView.scrollY);
      await sendBurst(2);
      await page.waitForFunction(()=>window.clipFixture.api.getAppState().zoom.value===.94);
      await sendBurst(-2);
      await page.waitForFunction(()=>{
        const state=window.clipFixture.api.getAppState();
        return state.zoom.value===1 && !state.shouldCacheIgnoreZoom;
      });
      assert.equal(await teacherHtml.evaluate(main=>main.ownerDocument.defaultView.scrollY),sheetScroll);
      const settled = await page.evaluate(()=>{
        const {scrollX,scrollY}=window.clipFixture.api.getAppState();
        return {scrollX,scrollY};
      });
      assert.ok(Math.abs(settled.scrollX-savedView.scrollX)<.01 && Math.abs(settled.scrollY-savedView.scrollY)<.01);
      await checkWorksheetPan(page,teacherHtml,settled,sheetScroll,savedView);
      await page.evaluate(async () => {
        const {getInteractiveHtmlScroll} = await import('/src/canvas/interactive-html-live.ts');
        window.readTeacherHtmlOffset = () => {
          const sheet = window.clipFixture.api.getSceneElements().find(el => el.customData?.materialKind==='interactive-html');
          return sheet && getInteractiveHtmlScroll(sheet.id).y;
        };
      });
      const scrollOffset = locator => locator.evaluate(el => el.ownerDocument.defaultView.scrollY);
      const scrollTeacher = async top => {
        await teacherHtml.evaluate((el,y) => el.ownerDocument.defaultView.scrollTo(0,y),top);
        await page.waitForFunction(y => window.readTeacherHtmlOffset()===y,top);
      };
      await scrollTeacher(150);
      const sheetBox = await page.locator('.interactive-html-canvas-frame').boundingBox();
      await page.getByRole('button', {name:'Clip aufnehmen',exact:true}).click();
      await page.mouse.move(sheetBox.x+80,sheetBox.y+140);
      await page.mouse.down();
      await page.mouse.move(sheetBox.x+420,sheetBox.y+340,{steps:10});
      await page.mouse.up();
      const htmlClip = page.getByRole('button',{name:'Clip 3 zeigen',exact:true});
      const htmlFrame = htmlClip.locator('xpath=../..');
      const initialHtmlFrame = await framePosition(htmlFrame);
      await htmlClip.click();
      await page.waitForFunction(() => {
        const {state}=window.clipFixture.room;
        return !state.active && state.target.kind==='clip' && state.target.clip.number===3;
      });
      await page.getByRole('button',{name:'Raumansicht starten',exact:true}).click();
      await page.waitForFunction(() => {
        const {state}=window.clipFixture.room;
        return state.ready && state.target.kind==='clip' && state.target.clip.number===3;
      });
      const roomHtml = roomFrame.frameLocator('[data-room-material-id] iframe').getByText('Scrollbares Testblatt',{exact:true});
      const waitForRoomOffset = y => roomHtml.evaluate((el,expected) => new Promise((resolve,reject) => {
        const view=el.ownerDocument.defaultView;
        const timeout=view.setTimeout(() => reject(new Error(`Room scroll: ${view.scrollY}, expected ${expected}, root: ${el.ownerDocument.scrollingElement?.scrollHeight}/${view.innerHeight}`)),4000);
        const check=()=>{if(view.scrollY===expected){view.clearTimeout(timeout);resolve();}else view.requestAnimationFrame(check);};
        check();
      }),y);
      await waitForRoomOffset(150);
      const outputGeometry = () => page.evaluate(() => window.clipFixture.room.getPreviewSnapshot()?.scene.presentation?.clip);
      const initialOutput = await outputGeometry();
      await scrollTeacher(230);
      await page.waitForFunction(y => {
        const frame=document.querySelector('[aria-label="Clip 3 zeigen"]')?.closest('.clip-frame');
        return frame && Math.abs(parseFloat(frame.style.top)-y)<.1;
      },initialHtmlFrame.y-80);
      assert.deepEqual(await outputGeometry(),initialOutput,'scrolling the teacher never moves the output clip');
      assert.equal(await scrollOffset(roomHtml),150);
      await scrollTeacher(700);
      await htmlClip.waitFor({state:'hidden'});
      assert.deepEqual(await outputGeometry(),initialOutput,'scrolling the teacher frame off the sheet keeps Room presenting');
      await scrollTeacher(150);
      assert.deepEqual(await framePosition(htmlFrame),initialHtmlFrame);

      const moveHandle = page.getByRole('button',{name:'Clip 3 verschieben'});
      const handle = await moveHandle.boundingBox();
      await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);
      await page.mouse.down();
      await page.mouse.move(handle.x+handle.width/2+32,handle.y+handle.height/2+20,{steps:8});
      await page.mouse.up();
      await page.waitForFunction(x => {
        const clip=window.clipFixture.room.getPreviewSnapshot()?.scene.presentation?.clip;
        return clip && Math.abs(clip.x-x)<.1;
      },initialOutput.x+32);
      const movedHtmlFrame=await framePosition(htmlFrame);
      assert.equal(await scrollOffset(roomHtml),150);
      const roomHtmlFrame = roomFrame.locator('[data-room-material-id] iframe');
      const htmlBox = await roomHtmlFrame.boundingBox();
      await page.mouse.move(htmlBox.x+htmlBox.width/2,htmlBox.y+htmlBox.height/2);
      await page.mouse.wheel(0,180);
      const localOffset = await roomHtml.evaluate(el => new Promise((resolve,reject) => {
        const view=el.ownerDocument.defaultView;
        const timeout=view.setTimeout(() => reject(new Error('Manual Room scroll did not move the sheet')),4000);
        const check=()=>{if(view.scrollY>150){view.clearTimeout(timeout);resolve(view.scrollY);}else view.requestAnimationFrame(check);};
        check();
      }));
      await scrollTeacher(610);
      await htmlClip.waitFor({state:'hidden'});
      assert.equal(await scrollOffset(roomHtml),localOffset,'manual Room scroll survives teacher scroll');
      await scrollTeacher(150);
      assert.deepEqual(await framePosition(htmlFrame),movedHtmlFrame);
      await page.evaluate(() => window.clipFixture.port.flushPersistence());
      await page.reload();
      await htmlClip.waitFor();
      const reloaded = await framePosition(htmlFrame);
      assert.ok(Math.abs(reloaded.y-(movedHtmlFrame.y+150))<.1,'reload restores the document anchor with the teacher scrolled to the top');
      // Teach on a rotated PDF page before and after a visible presentation change.
      const sheetCenter = await page.evaluate(id => {
        const {api} = window.clipFixture;
        const sheet = api.getSceneElements().find(e => e.id === id);
        api.updateScene({elements:api.getSceneElements().map(e => e.id === id
          ? {...e, angle:Math.PI / 6, version:e.version + 1} : e)});
        const s = api.getAppState();
        return {x:(sheet.x + sheet.width / 2 + s.scrollX) * s.zoom.value + s.offsetLeft,
          y:(sheet.y + sheet.height / 2 + s.scrollY) * s.zoom.value + s.offsetTop};
      }, pdf.id);
      await page.getByRole('button',{name:'Raumansicht starten',exact:true}).click();
      await page.waitForFunction(() => window.clipFixture.room.state.ready);
      await page.evaluate(()=>window.clipFixture.room.setCanvas());
      await page.waitForFunction(()=>window.clipFixture.room.state.ready && window.clipFixture.room.state.target.kind==="canvas");
      // A teacher at 10% zoom can still see the entire sheet near the left
      // edge. A smaller Room display needs to fit below 10% to show it too.
      const sharedCamera = await page.evaluate(() => {
        const {api}=window.clipFixture;
        const {zoom,scrollX,scrollY}=api.getAppState();
        api.updateScene({appState:{zoom:{value:.1},scrollX:0,scrollY:0}});
        return {zoom,scrollX,scrollY};
      });
      await page.waitForFunction(() => {
        const {room,api}=window.clipFixture;
        return room.getPreviewSnapshot()?.scene.viewport.width === api.getAppState().width * 10;
      });
      await page.waitForFunction(() => {
        const doc=document.querySelector('#clip-fixture-room').contentDocument;
        const sheet=doc.querySelector('[data-room-material-id]')?.getBoundingClientRect();
        const {viewport,materials}=window.clipFixture.room.getPreviewSnapshot().scene;
        const maxWidth=materials[0].width * doc.documentElement.clientWidth / viewport.width;
        return sheet && sheet.width > 0 && sheet.width <= maxWidth + 1 &&
          sheet.left >= 0 && sheet.top >= 0 && sheet.right <= doc.documentElement.clientWidth &&
          sheet.bottom <= doc.documentElement.clientHeight;
      },undefined,{timeout:3000});
      await page.evaluate(appState=>window.clipFixture.api.updateScene({appState}),sharedCamera);
      await page.keyboard.press('1');
      await page.waitForFunction(() => window.clipFixture.room.state.target.clip?.number === 1);
      await page.getByRole('button',{name:'Stift',exact:true}).click();
      await page.getByRole('button',{name:'Marker',exact:true}).click();
      for (const dy of [0,45]) {
        if (dy) {
          await page.keyboard.press('2');
          await page.waitForFunction(() => window.clipFixture.room.state.target.clip?.number === 2);
        }
        const y = sheetCenter.y + dy;
        await page.mouse.move(sheetCenter.x, y);
        await page.mouse.down();
        await page.mouse.move(sheetCenter.x + 95, y, {steps:8});
        await page.mouse.up();
        await page.waitForFunction(({id,x,y}) => {
          const {api} = window.clipFixture;
          const s = api.getAppState();
          const sheet = api.getSceneElements().find(e => e.id === id);
          const mark = api.getSceneElements().filter(e => e.customData?.role === 'marker-ribbon').at(-1);
          if (!mark || !sheet.groupIds.some(group => mark.groupIds.includes(group))) return false;
          const cx = (mark.x + mark.width / 2 + s.scrollX) * s.zoom.value + s.offsetLeft;
          const cy = (mark.y + mark.height / 2 + s.scrollY) * s.zoom.value + s.offsetTop;
          return mark.backgroundColor === '#ffff00' && Math.abs(mark.height - 85) < 0.1
            && Math.abs(cy - y) < 1 && Math.abs(cx - (x + 47.5)) < 2;
        },{id:pdf.id,x:sheetCenter.x,y});
      }
      assert.deepEqual(errors,[]);
      results.push({engine,checks:'clip controls, Room gestures and recovery, PDF clip binding, stable HTML scroll in active Room clip, manual Room scroll and clip movement',errors});
    } finally {await browser.close();}
  }
  await writeFile(out + 'checks.json',JSON.stringify(results,null,2));
  console.log('PASS: clip actions, 48px hit targets, Room hand gestures and blank startup recovery');
} finally {
  await server.close();
  await rm(archiveRoot,{recursive:true,force:true});
}
