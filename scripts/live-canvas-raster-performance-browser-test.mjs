#!/usr/bin/env node
// Isolated browser-check runner. Synthetic high-resolution worksheet and growing
// native stroke; source-load counts are asserted, machine-dependent timings recorded.
import { blockBrowserTestArchive } from './browser-test-archive.mjs';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {localExcalidrawFonts} from '../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts';

const root=fileURLToPath(new URL('../prototypes/surface-shell-a-b/',import.meta.url));
const require=createRequire(root+'package.json');
const {createServer}=await import(require.resolve('vite'));
const {default:react}=await import(require.resolve('@vitejs/plugin-react'));
const {chromium}=process.argv[2]?await import(pathToFileURL(process.argv[2]).href):require('playwright');
const cacheDir=await mkdtemp(join(tmpdir(),'room-projection-'));
let browser,server;
try {
  server=await createServer({root,configFile:false,cacheDir,plugins:[react(),localExcalidrawFonts()],
    define:{__TAFELRAUM_VERSION__:JSON.stringify('room-projection')},
    server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:820,height:1180},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.context().setDefaultTimeout(15000);
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===origin&&url.pathname==='/pdfjs-worker/pdf.worker.min.mjs')
      return route.fulfill({path:require.resolve('pdfjs-dist/build/pdf.worker.min.mjs'),contentType:'text/javascript'});
    if(url.origin===origin&&!url.pathname.startsWith('/api/'))return route.continue();
    errors.push(url.pathname);
    return route.abort();
  });
  await blockBrowserTestArchive(page.context());
  await page.goto(origin+'/src/live/public-projection.browser.html');
  await page.waitForFunction(()=>window.projectionChecks);
  const projection=await page.evaluate(()=>window.projectionChecks);
  assert.ok(projection.ok,projection.error);
  console.log(projection.checks.length+' native projection checks passed');
  await page.goto(origin+'/src/live/cover.browser.html');
  const opened=page.waitForEvent('popup');
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('Raumansicht starten').click();
  const room=await opened;
  room.on('pageerror',error=>errors.push(error.message));
  await button(/^Room Canvas,/).click();
  await button('Tafelfläche live zeigen').click();
  await room.locator('.live-view-canvas.is-ready canvas.static').waitFor();
  // Observe the actual renderer during reveal and re-cover. The other blue
  // object must stay painted and the same native canvas must remain mounted.
  await room.evaluate(()=>{
    const source=document.querySelector('canvas.static');
    const sample=document.createElement('canvas');
    sample.width=sample.height=100;
    const ctx=sample.getContext('2d',{willReadFrequently:true});
    window.framesSeen=[];
    const observe=()=>{
      ctx.drawImage(source,0,0,100,100);
      const pixels=ctx.getImageData(0,0,100,100).data;
      let red=0,blue=0;
      for(let i=0;i<pixels.length;i+=4){
        if(pixels[i]>180&&pixels[i+1]<70&&pixels[i+2]<70)red++;
        if(pixels[i]<50&&pixels[i+1]<50&&pixels[i+2]>180)blue++;
      }
      window.framesSeen.push({red,blue,connected:source.isConnected});
      requestAnimationFrame(observe);
    };
    observe();
  });
  await room.waitForFunction(()=>window.framesSeen.at(-1).blue>20);
  assert.equal(await room.evaluate(()=>window.framesSeen.at(-1).red),0);
  await button('Abdeckung A').click();
  await room.waitForFunction(()=>window.framesSeen.at(-1).red>20);
  await button('Kamera bewegen').click();
  await button('Abdeckung A').click();
  await room.waitForFunction(()=>window.framesSeen.at(-1).red===0);
  const frames=await room.evaluate(()=>window.framesSeen);
  assert.ok(frames.slice(frames.findIndex(f=>f.blue>20)).every(f=>f.connected&&f.blue>20),
    'revealing a cover remounted the canvas or blanked the unchanged object');
  await room.close();
  console.log('Room reveal, camera movement and re-cover passed');
  await page.goto(origin+'/src/live/quality.browser.html');
  await page.waitForFunction(()=>window.qualityFixture);
  // A truncated download can be retried in the same lesson. Its PDF worker
  // must be released even when opening the document fails before page one.
  const workerClosed=page.waitForEvent('worker',{predicate:worker=>worker.url().includes('/pdfjs-worker/')})
    .then(worker=>worker.waitForEvent('close',{timeout:3000}));
  await Promise.all([workerClosed,assert.rejects(page.evaluate(async()=>{
    const {materialFilesToCanvasImages}=await import('/src/material-import.ts');
    const broken=new File(['%PDF-1.7\n1 0 obj\n'], 'incomplete.pdf', {type:'application/pdf'});
    await materialFilesToCanvasImages([broken]);
  }),/InvalidPDFException/)]);

  for(const mode of ['free','free-cover','clip','clip-cover','clip-edge','free-pdf','clip-cover-pdf']){
    await page.evaluate(mode=>{window.sample=null;window.qualityFixture.prepare(mode).then(
      result=>window.sample=result,error=>window.sample={error:error.stack});},mode);
    await page.waitForFunction(()=>window.sample);
    const result=await page.evaluate(()=>window.sample);
    assert.ifError(result.error);
    assert.ok(result.reused,mode+': unchanged worksheet rerasterized');
    assert.ok(result.contrast>75,mode+': fine source lines lost ('+result.contrast+')');
    const canvas=page.locator('.live-view-canvas.is-ready');
    await canvas.waitFor();
    await page.waitForTimeout(200);
    const first=await canvas.screenshot();
    await page.waitForTimeout(550);
    assert.ok(first.equals(await canvas.screenshot()),mode+': static Room image changed after 500ms');
    console.log(mode+' contrast '+result.contrast.toFixed(1)+', stable image and cache');
  }
  const result=await page.evaluate(async()=>{
    const {createPublicProjector}=await import('/src/live/public-projection.ts');
    const {native}=window.qualityFixture;
    const c=document.createElement('canvas');
    c.width=1600;c.height=2240;
    const ctx=c.getContext('2d');
    ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
    ctx.fillStyle='black';ctx.font='32px sans-serif';
    for(let y=40;y<c.height;y+=45)ctx.fillText('Worksheet: explain the details 123456789',20,y);
    const file={id:'sheet',dataURL:c.toDataURL(),mimeType:'image/png',created:1};
    const image=native({type:'image',id:'sheet',fileId:'sheet',x:100,y:100,width:400,height:560,status:'saved'});
    let elements=[image];
    const api={getSceneElements:()=>elements,getFiles:()=>({sheet:file}),
      getAppState:()=>({width:1000,height:900,scrollX:0,scrollY:0,zoom:{value:1},viewBackgroundColor:'#fff'})};
    const results=[];
    for(const mode of ['center','edge','stroke']){
      const projector=createPublicProjector();
      const times=[];
      let encodes=0,sourceLoads=0;
      const src=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');
      const old=HTMLCanvasElement.prototype.toBlob;
      Object.defineProperty(HTMLImageElement.prototype,'src',{...src,set(value){
        if(value===file.dataURL)sourceLoads++;
        src.set.call(this,value);
      }});
      HTMLCanvasElement.prototype.toBlob=function(...args){encodes++;return old.apply(this,args)};
      try {
        for(let i=0;i<25;i++){
          elements=[{...image,x:mode==='center'?100+i:mode==='edge'?-100+i:100}];
          if(mode==='stroke'){
            const points=Array.from({length:300+i*80},(_,j)=>[j*.15,60*Math.sin(j*.03)]);
            const shape=native({type:'rectangle',id:'ink',x:20,y:300,width:points.at(-1)[0],height:120,strokeWidth:2});
            elements.push({...shape,type:'freedraw',points,pressures:points.map(()=>.5),simulatePressure:false,lastCommittedPoint:null});
          }
          const start=performance.now();
          await projector.project(api);
          times.push(performance.now()-start);
        }
      } finally {
        HTMLCanvasElement.prototype.toBlob=old;
        Object.defineProperty(HTMLImageElement.prototype,'src',src);
        projector.stop();
      }
      results.push({mode,encodes,sourceLoads,first:times[0],mean:times.slice(1).reduce((a,b)=>a+b)/24,
        last:times.slice(-5),max:Math.max(...times.slice(1))});
    }
    return results;
  });
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify(result));
  for(const sample of result){
    assert.ok(sample.sourceLoads<=3,sample.mode+': repeatedly decoded worksheet');
    assert.equal(sample.encodes,1,sample.mode+': repeatedly encoded worksheet');
  }
  const out='output/live-canvas-raster-lifetime';
  await mkdir(out,{recursive:true});
  await writeFile(join(out,'projection.json'),JSON.stringify(result,null,2));
} finally {
  await browser?.close();
  await server?.close();
  await rm(cacheDir,{recursive:true,force:true});
}
