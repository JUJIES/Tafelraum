// Isolated real React frames over a synthetic canvas hit target. No archive or app services.
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {installInteractiveHtmlStateBridge, mergeMaterialEdit} from '../prototypes/surface-shell-a-b/interactive-html-state-bridge.mjs';

const root = fileURLToPath(new URL('../prototypes/surface-shell-a-b/',import.meta.url));
const require = createRequire(path.join(root,'package.json'));
const {createServer} = await import(require.resolve('vite'));
const {default:react} = await import(require.resolve('@vitejs/plugin-react'));
const {chromium,webkit} = require('playwright');
const cacheDir = await mkdtemp(path.join(tmpdir(),'html-cover-'));
const entry = path.join(root,'cover-check.tsx');
const fixture = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {LiveInteractiveMaterialLayer} from '/src/live/LiveInteractiveMaterialLayer.tsx';
import {InteractiveHtmlCanvasFrame} from '/src/canvas/InteractiveHtmlCanvasFrame.tsx';
import '/src/styles.css';
import '/src/live/live-viewer.css';
import '/src/live/room-view.css';
const root=createRoot(document.getElementById('root')), noop=()=>{};
const api={getAppState:()=>({scrollX:0,scrollY:0,zoom:{value:1}}),onScrollChange:()=>noop};
const sourceUrl='/pkg/index.html';
const data={title:'Worksheet',materialId:'test',instanceId:'test',width:400,height:320,angle:0,
  zoom:1,contentZoom:1.25,roomContentZoom:1.25,entry:'index.html',sourceUrl,roomSourceUrl:sourceUrl,
  access:{mode:'all'},elementId:'t',lessonId:'l',annotations:[],state:null};
window.hits=0;
window.draw=(height,ready=true)=>{
  const cover=height?{x:0,y:0,width:1,height}:null;
  root.render(<div className="room-view is-camera-independent"><div className="live-view-canvas canvas-engine" style={{position:"absolute",inset:0,opacity:1}}>
    <canvas id="native" width={950} height={400} onPointerDown={()=>window.hits++}/>
    <InteractiveHtmlCanvasFrame frame={{...data,centerX:220,centerY:180,coverRect:cover}} onScrollChange={noop}/>
    <LiveInteractiveMaterialLayer api={api} room inputReady={ready} materials={[{...data,x:500,y:20,cover}]}/>
  </div></div>);
};
window.draw(0);`;
const sheet = `<!doctype html><style>input{position:absolute;left:10px;width:120px;height:24px}</style>
  <input aria-label="Top" style="top:12px"><input aria-label="Bottom" style="top:150px">
  <script>(${installInteractiveHtmlStateBridge})(${mergeMaterialEdit})</script>`;
const server = await createServer({configFile:false,root,cacheDir,server:{host:'127.0.0.1',port:0,hmr:false},
  plugins:[react(),{name:'cover-fixture',
    resolveId(id){if(id==='/cover-check.tsx')return entry;},
    load(id){if(id===entry)return fixture;},
    configureServer(vite){vite.middlewares.use(async(req,res,next)=>{
      if(req.url==='/pkg'){res.setHeader('Content-Type','application/json');res.end('{}');return;}
      if(req.url.startsWith('/pkg/index.html')){res.setHeader('Content-Type','text/html');res.end(sheet);return;}
      if(req.url!=='/cover.html')return next();
      res.setHeader('Content-Type','text/html');
      res.end(await vite.transformIndexHtml('/cover.html','<div id="root"></div><script type="module" src="/cover-check.tsx"></script>'));
    });},
  }]});
try {
  await server.listen();
  for(const engine of [chromium,webkit]){
    const browser=await engine.launch();
    try {
      const page=await browser.newPage({hasTouch:true,viewport:{width:1000,height:600},reducedMotion:'reduce'});
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      page.setDefaultTimeout(5000);
      await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/cover.html');
      const draw=(height,ready=true)=>page.evaluate(([height,ready])=>window.draw(height,ready),[height,ready]);
      for (const [selector,x] of [['.interactive-html-canvas-frame',60],['.live-interactive-material',540]]) {
        const frame=page.locator(selector), child=frame.frameLocator('iframe');
        const top=child.getByLabel('Top'), bottom=child.getByLabel('Bottom');
        await top.tap();
        await page.keyboard.type('A');
        await draw(0.5);
        await page.waitForFunction(x=>document.elementFromPoint(x,95)?.id==='native',x);
        await page.keyboard.type('X');
        assert.equal(await top.inputValue(),'A');
        await top.evaluate(el=>el.focus());
        await page.keyboard.type('B');
        assert.equal(await top.inputValue(),'A');
        await bottom.tap();
        await page.keyboard.type('C');
        assert.equal(await bottom.inputValue(),'C');
        await draw(1);
        await page.waitForFunction(s=>document.querySelector(s)?.inert,selector);
        assert.equal(await frame.getAttribute('aria-hidden'),'true');
        assert.equal(await page.evaluate(()=>document.activeElement.tagName==='IFRAME'),false);
        await page.keyboard.type('D');
        assert.equal(await bottom.inputValue(),'C');
        const before=await page.evaluate(()=>window.hits);
        await page.touchscreen.tap(x,270);
        assert.equal(await page.evaluate(()=>window.hits),before+1);
        await draw(0);
        await top.tap();
        await page.keyboard.press('End');
        await page.keyboard.type('E');
        assert.equal(await top.inputValue(),'AE');
        assert.equal(await bottom.inputValue(),'C');
      }
      await draw(1,false);
      await draw(0,false);
      await page.locator('.live-interactive-material:not(.is-fully-covered) .live-interactive-material__surface[inert]').waitFor();
      await draw(0,true);
      await page.locator('.live-interactive-material__surface:not([inert])').waitFor();
      assert.deepEqual(errors,[]);
      console.log(engine.name()+': partial and full covers, native hits, focus, input gate and reveal passed');
    } finally { await browser.close(); }
  }
} finally {
  await server.close();
  await rm(cacheDir,{recursive:true,force:true});
}
