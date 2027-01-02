// Synthetic Room popup with Chromium pen and touch input through the DevTools protocol.
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createArchiveMiddleware} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';

// The green worksheet extends beyond the square clip on all four sides.
// Sample the composited output so a leaking iframe also fails the test.
async function checkSquareClip(viewer) {
  await viewer.locator('.live-view-canvas.is-clip.is-ready').waitFor();
  const screenshot = await viewer.screenshot({ scale: 'css' });
  const samples = await viewer.evaluate(async (_, png) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + png;
    await image.decode();
    const canvas = document.createElement('canvas');
    const width = canvas.width = image.width;
    const height = canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const side = Math.min(width, height);
    const left = (width - side) / 2, top = (height - side) / 2;
    const right = left + side, bottom = top + side;
    const horizontal = Math.floor(left + side * .24);
    const vertical = Math.floor(top + side * .31);
    const points = [
      [left + 1, vertical], [right - 2, vertical],
      [horizontal, top + 1], [horizontal, bottom - 2],
      [left - 3, vertical], [right + 2, vertical],
      [horizontal, top - 3], [horizontal, bottom + 2],
    ];
    if (width === height) points.push([0,vertical],[width-1,vertical],[horizontal,0],[horizontal,height-1]);
    return points.filter(([x,y]) => x >= 0 && y >= 0 && x < width && y < height)
      .map(([x,y]) => ({
        x, y, expected: x >= left && x < right && y >= top && y < bottom ? [68,187,102] : [0,0,0],
        actual: [...context.getImageData(x,y,1,1).data].slice(0,3),
      }));
  }, screenshot.toString('base64'));
  for (const {x,y,actual,expected} of samples) {
    // Composited iframe pixels can differ by one RGB level at fractional scales.
    const tolerance = expected[0] === 0 ? 0 : 2;
    assert.ok(actual.every((channel,i) => Math.abs(channel-expected[i]) <= tolerance),
      JSON.stringify({x,y,actual,expected}));
  }
}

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
  await writeFile(htmlPath + '/index.html','<!doctype html><meta charset="utf-8"><title>Scrolltest</title><style>html{background:#44bb66}</style><main style="height:1600px">Scrollbares Testblatt</main>');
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
    const popup=page.waitForEvent('popup');await page.evaluate(()=>{
      const {room}=window.clipFixture;
      room.setCanvas();
      return room.start();
    });const room=await popup;room.setDefaultTimeout(10000);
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
    // The local surface owns a held stroke even outside the HTML frames.
    // Crossing two overlapping worksheets must not darken the marker twice.
    const startX=Math.round(box.x)-110;
    assert.ok(startX>0);
    for(const name of ['Stift','Marker']){
      await choose(name);
      await touch('touchStart',startX,y);
      await touch('touchMove',x+40,y);
      await room.waitForFunction(({startX,x,y,marker})=>{
        const canvas=document.querySelector('.room-ink-input canvas');
        const rect=canvas.getBoundingClientRect(),scale=canvas.width/rect.width;
        const alpha=px=>canvas.getContext('2d').getImageData(Math.round((px-rect.left)*scale),
          Math.round((y-rect.top)*scale),1,1).data[3];
        const expected=marker?82:255;
        return [startX+40,x].every(px=>Math.abs(alpha(px)-expected)<=2);
      },{startX,x,y,marker:name==='Marker'});
      assert.equal(await count(),0);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
      await room.waitForFunction(({x,y})=>{
        const canvas=document.querySelector('.room-ink-input canvas');
        const rect=canvas.getBoundingClientRect(),scale=canvas.width/rect.width;
        return canvas.getContext('2d').getImageData(Math.round((x-rect.left)*scale),
          Math.round((y-rect.top)*scale),1,1).data[3]===0;
      },{x,y});
    }
    // A real marker uses the teacher's geometry worker on release. Until then
    // it stays local. Undo removes just that single confirmed stroke.
    const markerCount=()=>window.clipFixture.api.getSceneElements()
      .filter(e=>e.customData?.role==='marker-ribbon').length;
    await choose('Marker');
    await touch('touchStart',x-40,y);
    await touch('touchMove',x,y);
    await touch('touchMove',x+40,y);
    assert.equal(await page.evaluate(markerCount),0);
    // Keep the command in transit for one paint. The pending stroke must
    // have the same opacity even where the two HTML sheets overlap.
    const release=await room.evaluateHandle(()=>{
      const post=BroadcastChannel.prototype.postMessage;
      let send;
      BroadcastChannel.prototype.postMessage=function(message){
        if(message.type==='ink-commit')send=()=>post.call(this,message);
        else post.call(this,message);
      };
      return ()=>{BroadcastChannel.prototype.postMessage=post;send();};
    });
    try {
      await touch('touchEnd');
      const alpha=await room.locator('.room-ink-input canvas').evaluate(async(c,{x,y})=>{
        await new Promise(requestAnimationFrame);
        const rect=c.getBoundingClientRect(),scale=c.width/rect.width;
        return c.getContext('2d').getImageData(Math.round((x-rect.left)*scale),
          Math.round((y-rect.top)*scale),1,1).data[3];
      },{x,y});
      assert.ok(Math.abs(alpha-82)<=2,'pending marker alpha '+alpha);
    } finally { await release.evaluate(send=>send());await release.dispose(); }
    await page.waitForFunction(()=>window.clipFixture.api.getSceneElements()
      .some(e=>e.customData?.role==='marker-ribbon'));
    assert.equal(await page.evaluate(markerCount),1);
    assert.ok(page.workers().some(worker=>worker.url().includes('room-marker.worker')));
    await choose('Rückgängig');
    await page.waitForFunction(()=>!window.clipFixture.api.getSceneElements()
      .some(e=>e.customData?.role==='marker-ribbon'));
    await choose('Stift');
    await touch('touchStart',x-40,y+50);await input('mousePressed',x,y);await input('mouseMoved',x+60,y);await input('mouseReleased',x+60,y);await touch('touchEnd');
    await drawn.first().waitFor();
    const first=await drawn.first().boundingBox();
    assert.ok(first.width>50 && Math.abs(first.y+first.height/2-y)<2);
    assert.equal(await count(),1);
    // A native stroke is erased as one unit. Cover just its right half,
    // then try erasing the exposed end and starting fresh ink on the cloth.
    const rollerId=await page.evaluate(async()=>{
      const {api}=window.clipFixture;
      const {convertToExcalidrawElements}=await import('/@id/@excalidraw/excalidraw');
      const ink=api.getSceneElements().find(e=>e.type==='freedraw');
      const frame={x:ink.x+ink.width/2,y:ink.y-70,width:170,height:140,angle:0};
      const [mask]=convertToExcalidrawElements([{type:'rectangle',...frame,roughness:0,
        fillStyle:'solid',backgroundColor:'#2d695c',strokeWidth:0,roundness:null,
        customData:{role:'image-cover',roller:1,coverEdge:'left',freeFrame:frame,
          coverRect:{x:0,y:0,width:1,height:1}}}]);
      api.updateScene({elements:[...api.getSceneElements(),mask]});
      return mask.id;
    });
    const fabric=room.locator('.roller-cloth');
    await fabric.waitFor();
    const sheetBox=await fabric.boundingBox();
    const observe=await room.evaluateHandle(()=>{
      const post=BroadcastChannel.prototype.postMessage, attempts=[];
      BroadcastChannel.prototype.postMessage=function(message){
        if(message.type==='ink-commit'||message.action==='erase')attempts.push(message.type);
        return post.call(this,message);
      };
      return ()=>{BroadcastChannel.prototype.postMessage=post;return attempts;};
    });
    for(const name of ['Stift','Marker']){
      await choose(name);
      const px=sheetBox.x+sheetBox.width/2;
      await input('mousePressed',px,y);
      await input('mouseMoved',px+12,y);
      await input('mouseReleased',px+12,y);
    }
    await choose('Radierer');
    await room.mouse.click(x+4,y);
    assert.deepEqual(await observe.evaluate(stop=>stop()),[]);
    await observe.dispose();
    await page.evaluate(id=>{
      const {api}=window.clipFixture;
      api.updateScene({elements:api.getSceneElements().filter(e=>e.id!==id)});
    },rollerId);
    await fabric.waitFor({state:'detached'});
    assert.equal(await count(),1);
    assert.equal(await page.evaluate(markerCount),0);
    await choose('Stift');
    console.log('Room blocks new ink and preserves partly covered strokes');
    // AppKit sends a mouse contact to the Room view. Device loss has no pointerup.
    await room.mouse.move(x,y+30);
    await room.mouse.down();
    await room.mouse.move(x+60,y+30);
    await room.evaluate(()=>window.dispatchEvent(new Event('tafelraum-board-disconnect')));
    await room.mouse.up();
    await choose('Radierer');
    const eraser=room.locator('.room-object-input.is-eraser');
    await eraser.waitFor();
    for(const interruption of ['tafelraum-board-disconnect','blur','Escape','lostcapture']){
      await room.mouse.move(x+30,y);
      if(interruption==='lostcapture'){
        await eraser.evaluate(element=>element.addEventListener('gotpointercapture',
          event=>element.releasePointerCapture(event.pointerId),{once:true}));
      }
      await room.mouse.down();
      await drawn.first().waitFor({state:'hidden',timeout:2000});
      if(interruption==='blur'||interruption==='tafelraum-board-disconnect')await room.evaluate(name=>window.dispatchEvent(new Event(name)),interruption);
      else if(interruption==='Escape')await room.keyboard.press('Escape');
      else {
        await room.mouse.move(x+30.5,y);
        await room.mouse.move(x+31,y);
      }
      await drawn.first().waitFor({timeout:2000});
      await room.mouse.up();
      assert.equal(await count(),1,interruption);
    }
    await room.mouse.click(x+30,y);
    await page.waitForFunction(()=>!window.clipFixture.api.getSceneElements().some(e=>e.type==='freedraw'));
    await choose('Rückgängig');
    await drawn.first().waitFor();
    assert.equal(await count(),1);
    await choose('Stift');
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
      // The confirmed stroke belongs to the worksheet. No duplicate preview
      // should remain on the input canvas after the acknowledgement.
      await room.waitForFunction(({x,y}) => {
        const canvas = document.querySelector('.room-ink-input canvas');
        const rect = canvas.getBoundingClientRect(), scale = canvas.width / rect.width;
        const pixels = canvas.getContext('2d').getImageData(
          Math.round((x-rect.left)*scale), Math.round((y-rect.top-4)*scale),
          Math.round(60*scale), Math.round(8*scale)).data;
        return !pixels.some((value, i) => i % 4 === 3 && value);
      }, {x,y});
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
    await page.locator('.live-host-trigger').click();
    await page.getByRole('button', {name:'Raumvorschau',exact:true}).click();
    const preview = page.locator('.student-preview.is-room .live-view');
    for (const [width, height] of [[800,480],[480,480],[480,800]]) {
      await room.setViewportSize({width,height});
      await room.waitForFunction(({width,height}) => innerWidth === width && innerHeight === height, {width,height});
      await page.waitForFunction(({width,height}) => document.querySelector('.student-preview-caption')?.textContent.includes(width+' × '+height), {width,height});
      await checkSquareClip(room.locator('.live-view'));
      await checkSquareClip(preview);
    }
    console.log('Clipfläche und schwarze Restflächen in Room und Vorschau in drei Fensterformaten bestätigt');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}finally{await server.close();await rm(archiveRoot,{recursive:true,force:true});}
