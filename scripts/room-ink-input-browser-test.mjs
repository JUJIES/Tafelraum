// Synthetic Room popup with Chromium pen and touch input through the DevTools protocol.
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createArchiveMiddleware} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';

const root = fileURLToPath(new URL('../',import.meta.url));
const out = root + 'output/room-ink-input/';
await mkdir(out, {recursive:true});
const require = createRequire(root + 'prototypes/surface-shell-a-b/package.json');
const {createServer} = await import(require.resolve('vite'));
const {default:react} = await import(require.resolve('@vitejs/plugin-react'));
const pw = require('playwright');
const archiveRoot = await mkdtemp(out + 'archive-');
let archive;
const server = await createServer({
  configFile:false, root:root + 'prototypes/surface-shell-a-b', cacheDir:out + 'vite-cache',
  define:{__TAFELRAUM_VERSION__:JSON.stringify('room-ink-input-check')},
  server:{host:'127.0.0.1', port:0, hmr:false, watch:{ignored:['**/src-tauri/**','**/desktop-resources/**']}},
  plugins:[react(), {name:'synthetic-room-ink-archive', configureServer(s) {
    s.middlewares.use((request,response,next) => archive(request,response,next));
  }}],
});
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const engineArchive = archiveRoot;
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
  const browser = await pw.chromium.launch({headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1920,height:1050}, hasTouch:true, deviceScaleFactor:2});
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/src/live/clip.browser.html?lesson=lesson-start');
    await page.waitForFunction(() => window.clipFixture?.api && window.clipFixture.port && !window.clipFixture.api.getAppState().isLoading);
    await page.evaluate(()=>window.clipFixture.port.placeInteractiveHtml({archiveMaterialPath:'material/interaktiv/scroll-test',id:'scroll-test',lessonId:'lesson-start',entry:'index.html',title:'Scrolltest',print:null,defaultViewport:{width:600,height:448}},{clientX:700,clientY:400}));
    await page.evaluate(()=>window.clipFixture.port.placeInteractiveHtml({archiveMaterialPath:'material/interaktiv/scroll-test',id:'scroll-test',lessonId:'lesson-start',entry:'index.html',title:'Scrolltest vorne',print:null,defaultViewport:{width:600,height:448}},{clientX:710,clientY:405}));
    await page.frameLocator('.interactive-html-canvas-frame iframe').last().locator('main').waitFor();
    const popup=page.waitForEvent('popup');await page.evaluate(()=>window.clipFixture.room.start());const room=await popup;room.setDefaultTimeout(10000);
    await room.locator('[data-room-material-id]').nth(1).waitFor();
    const toggle=room.getByRole('button',{name:'Werkzeugleiste einblenden'});if(await toggle.isVisible())await toggle.click();
    const cdp = await room.context().newCDPSession(room);
    const count = () => page.evaluate(() => window.clipFixture.api.getSceneElements().filter(e=>e.type==='freedraw').length);
    const input = (type,x,y) => cdp.send('Input.dispatchMouseEvent',{type,x,y,pointerType:'pen',button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
    const touch = (type,x,y) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1,radiusX:8,radiusY:8}]});
    const sheet=room.locator('[data-room-material-id]').last();
    const choose=async name=>{await room.getByRole('button',{name,exact:true}).click();};
    const drawn=room.locator('.live-interactive-material__annotations path');
    await choose('Stift');
    let box=await sheet.boundingBox(),x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
    await touch('touchStart',x-40,y+50);await input('mousePressed',x,y);await input('mouseMoved',x+60,y);await input('mouseReleased',x+60,y);await touch('touchEnd');
    await drawn.first().waitFor();
    const first=await drawn.first().boundingBox();
    assert.ok(first.width>50 && Math.abs(first.y+first.height/2-y)<2);
    assert.equal(await count(),1);
    await touch('touchStart',x,y+25);await touch('touchMove',x+55,y+25);await touch('touchEnd');
    await drawn.nth(1).waitFor();assert.ok((await drawn.nth(1).boundingBox()).width>45);assert.equal(await count(),2);
    await input('mousePressed',x,y-25);
    await touch('touchStart',x-40,y+50);
    await input('mouseMoved',x+60,y-25);
    await touch('touchEnd');
    await input('mouseReleased',x+60,y-25);
    await drawn.nth(2).waitFor();
    assert.ok((await drawn.nth(2).boundingBox()).width>50);
    assert.equal(await count(),3);
    console.log('Stiftvorrang in beiden Kontaktfolgen und reines Fingerzeichnen bestätigt');
    for(const angle of [0,Math.PI/2]){
      await choose('Hand');
      await page.evaluate(angle=>{
        const api=window.clipFixture.api;
        const top=api.getSceneElements().filter(e=>e.customData?.materialKind==='interactive-html').at(-1);
        api.updateScene({elements:api.getSceneElements().map(e=>e.id===top.id?{...e,angle,version:e.version+1,versionNonce:e.versionNonce+1}:e)});
      },angle);
      await room.waitForFunction(a=>{const m=[...document.querySelectorAll('[data-room-material-id]')].at(-1);return m && Math.abs(parseFloat(m.style.transform.slice(7))-a)<.0001;},angle);
      // Wait until Hand actually exposes the loaded front worksheet to pointer input.
      const iframe = sheet.locator('.live-interactive-material__surface:not([inert]):not([aria-busy="true"]) iframe');
      const worksheet = iframe.contentFrame().locator('main');
      await worksheet.waitFor();
      await iframe.hover();
      const frame = await (await iframe.elementHandle()).contentFrame();
      const oldScroll = await frame.evaluate(() => scrollY);
      await room.mouse.wheel(0,180);
      const scrollY=await (await frame.waitForFunction(old=>scrollY>old && scrollY,oldScroll)).jsonValue();
      await choose('Stift');
      box=await sheet.boundingBox();
      x=Math.round(box.x+box.width*.42);y=Math.round(box.y+box.height*(angle?.08:.45));
      const before=await count();
      await input('mousePressed',x,y);await input('mouseMoved',x+30,y);await input('mouseMoved',x+60,y);
      // Compare the full painted footprint in Room CSS pixels at device scale 2.
      const preview=await room.locator('.room-ink-input canvas').evaluate(async(c,{x,y})=>{
        const rect=c.getBoundingClientRect(),scale=c.width/rect.width;
        const left=x-12,top=y-12,width=Math.round(84*scale),height=Math.round(24*scale);
        for(let attempt=0;attempt<30;attempt++){
          await new Promise(requestAnimationFrame);
          const data=c.getContext('2d').getImageData(Math.round((left-rect.left)*scale),
            Math.round((top-rect.top)*scale),width,height).data;
          const xs=[],ys=[];
          for(let i=0;i<width*height;i++)if(data[i*4+3]>=128){
            xs.push(left+(i%width+.5)/scale);
            ys.push(top+(Math.floor(i/width)+.5)/scale);
          }
          if(xs.length && Math.max(...xs)>x+52)
            return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
        }
        throw Error('Die vollständige Strichvorschau fehlt');
      },{x,y});
      await input('mouseReleased',x+60,y);
      await drawn.nth(before).waitFor();
      const anchor=await page.evaluate(()=>window.clipFixture.api.getSceneElements().filter(e=>e.type==='freedraw').at(-1).customData.interactiveHtmlScrollAnchor);
      assert.equal(anchor?.y,scrollY);
      assert.equal(anchor?.materialId,await sheet.getAttribute('data-room-material-id'));
      const confirmed=await drawn.nth(before).evaluate((path,{x,y})=>{
        const inverse=path.getScreenCTM().inverse(),xs=[],ys=[];
        for(let py=y-12;py<=y+12;py+=.5)for(let px=x-12;px<=x+72;px+=.5){
          if(path.isPointInFill(new DOMPoint(px,py).matrixTransform(inverse))){
            xs.push(px);ys.push(py);
          }
        }
        return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
      },{x,y});
      const deviation=Math.max(...preview.map((edge,i)=>Math.abs(edge-confirmed[i])));
      assert.ok(deviation<=1,JSON.stringify({preview,confirmed,deviation}));
      console.log({angle,scrollY,preview,confirmed,deviation});

    }
    const clip=await page.evaluate(()=>{
      const s=window.clipFixture.api.getSceneElements().filter(e=>e.customData?.materialKind==='interactive-html').at(-1);
      const clip={id:'edge-clip',number:1,x:s.x+s.width/2-120,y:s.y+s.height/2-120,width:240,height:240};
      window.clipFixture.room.showClip(clip);
      return clip;
    });
    await room.locator('.live-view-canvas.is-clip').waitFor();
    await choose('Stift');
    await room.locator('.room-ink-input canvas').waitFor();
    // Use the actual SVG-to-viewport transform, including camera zoom and sheet rotation.
    const edge=await sheet.evaluate((element,clip)=>{
      const svg=element.querySelector('svg.live-interactive-material__annotations');
      const center=new DOMPoint(svg.viewBox.baseVal.width/2,svg.viewBox.baseVal.height/2).matrixTransform(svg.getScreenCTM());
      const m=svg.getScreenCTM(),zoom=Math.hypot(m.a,m.b);
      return {x:center.x+clip.width/2*zoom,y:center.y,zoom};
    },clip);
    for(const exit of ['move','up']){
      const before=await count(),y=edge.y+(exit==='up'?25:0);
      await input('mousePressed',edge.x-50*edge.zoom,y);
      await input('mouseMoved',edge.x-(exit==='up'?10:-5)*edge.zoom,y);
      await input('mouseReleased',edge.x+8*edge.zoom,y);
      await page.waitForFunction(n=>window.clipFixture.api.getSceneElements().filter(e=>e.type==='freedraw').length===n,before+1);
      const end=await page.evaluate(()=>{
        const e=window.clipFixture.api.getSceneElements().filter(e=>e.type==='freedraw').at(-1);
        return e.x+e.points.at(-1)[0];
      });
      assert.ok(Math.abs(end-clip.x-clip.width)<.01,'Der gespeicherte Endpunkt liegt am Cliprand');
    }
    console.log('Cliprand bei Bewegung und Loslassen bestätigt');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}finally{await server.close();await rm(archiveRoot,{recursive:true,force:true});}
