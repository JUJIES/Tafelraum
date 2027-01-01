// Start ink-performance-production-server.mjs with VITE_TAFELRAUM_SHAPE_LAB=1.
// Only the isolated clip fixture receives these synthetic scenes.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { bindBrowserTestArchive } from './browser-test-archive.mjs';

const require = createRequire(new URL('../prototypes/surface-shell-a-b/package.json', import.meta.url));
const engine = process.argv[2] ?? 'webkit';
assert.ok(['webkit', 'chromium'].includes(engine));
const output = process.argv[3];
if (output) await mkdir(output, {recursive:true});
const origin = 'http://127.0.0.1:' + Number(process.env.TAFELRAUM_INK_PERF_PORT ?? 5178);
const browser = await require('playwright')[engine].launch({
  executablePath: process.env.TAFELRAUM_BROWSER_EXECUTABLE || undefined,
});
try {
  const page = await browser.newPage({viewport:{width:1440,height:900}, deviceScaleFactor:2});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await bindBrowserTestArchive(page.context(), origin);
  for (const mode of ['bitmap','direct','direct','bitmap']) {
    await page.goto(origin + '/src/live/clip.browser.html?shadows&lesson=shapes-' + Date.now() + '&shapes=' + mode);
    await page.waitForFunction(() => window.clipFixture?.port?.initialScene.ready);
    await page.getByRole('button',{name:'Testinhalt',exact:true}).click();
    await page.waitForFunction(() => clipFixture.api.getSceneElements().length === 6);
    const data = await page.evaluate(async () => {
      const {api} = window.clipFixture;
      const template = api.getSceneElements().find(e => e.type === 'rectangle');
      const base = document.querySelector('.canvas-engine canvas.static');
      const input = document.querySelector('.canvas-engine canvas.interactive');
      const bounds = input.getBoundingClientRect();
      const frame = () => new Promise(requestAnimationFrame);
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      const make = (type,i) => ({
        ...template, type, id:'probe-'+i, index:null, seed:i+10, versionNonce:i+1, boundElements:[],
        x:10, y:10, width:350, height:220, strokeWidth:7, backgroundColor:'#ffe291',
        strokeColor:'#483169', roundness:type==='rectangle'?{type:3,value:48}:{type:2},
      });
      const reset = async elements => {
        api.updateScene({elements,appState:{scrollX:0,scrollY:0,zoom:{value:1},selectedElementIds:{},shouldCacheIgnoreZoom:false}});
        await wait(350);
      };
      // Count direct strokes outside the timed section, on this fixture only.
      const ctx = base.getContext('2d');
      let paths = 0;
      const stroke = ctx.stroke;
      ctx.stroke = function(...args) {
        if (args[0] instanceof Path2D) paths++;
        return stroke.apply(this,args);
      };
      const types = ['rectangle','ellipse','diamond'];
      await reset(types.map((type,i)=>({...make(type,i),x:10+i*400})));
      delete ctx.stroke;
      const timings = [];
      const measure = async (label,elements,action) => {
        await reset(elements);
        const times = [];
        let last = await frame();
        for (let i=0;i<36;i++) {
          if (action==='wheel') {
            input.dispatchEvent(new WheelEvent('wheel',{clientX:bounds.left+25,clientY:bounds.top+25,
              ctrlKey:true,bubbles:true,cancelable:true,deltaY:-12}));
          } else {
            api.updateScene({appState:{zoom:{value:1+(i+1)/3}}});
          }
          const now = await frame();
          times.push(now-last);
          last=now;
        }
        const zoom = api.getAppState().zoom.value;
        const settle = performance.now();
        while (api.getAppState().shouldCacheIgnoreZoom) {
          if (performance.now()-settle>5000) throw Error('Zoom did not settle');
          await frame();
        }
        await frame();
        timings.push({label,action,zoom,total:Math.round(times.reduce((a,b)=>a+b)),
          p95:Math.round(times.sort((a,b)=>a-b)[34]),settle:Math.round(performance.now()-settle)});
      };
      for (const type of types) {
        await measure(type,[make(type,0)],'wheel');
        await measure(type,[make(type,0)],'steps');
      }
      await measure('300 rectangles',Array.from({length:300},(_,i)=>({...make('rectangle',i),
        width:38,height:30,strokeWidth:2,x:12+60*(i%20),y:12+48*Math.floor(i/20)})),'wheel');

      // Freeze the normal preview and settled states at identical coordinates.
      // Read pixels after timing, directly from the static scene canvas.
      const images = {};
      await reset([make('rectangle',0)]);
      for (const [phase,zoom,preview] of [['normal',1,false],['preview',12,true],['settled',12,false]]) {
        api.updateScene({appState:{zoom:{value:zoom},shouldCacheIgnoreZoom:preview}});
        await frame(); await frame();
        if (api.getAppState().shouldCacheIgnoreZoom !== preview) throw Error('Unexpected zoom state');
        const crop=document.createElement('canvas');
        crop.width=crop.height=phase==='normal'?140:720;
        const start=phase==='normal'?0:180;
        crop.getContext('2d').putImageData(ctx.getImageData(start,start,crop.width,crop.height),0,0);
        images[phase]=crop.toDataURL();
      }
      return {paths,timings,images};
    });
    console.log(JSON.stringify({engine,mode,paths:data.paths,timings:data.timings}));
    assert.equal(data.paths >= 3, mode==='direct','Check the lab build and renderer selection');
    assert.ok(data.timings.every(t=>t.zoom>10));
    assert.deepEqual(errors,[]);
    if (output) for (const [phase,url] of Object.entries(data.images)) {
      await writeFile(join(output,[engine,mode,phase].join('-')+'.png'),Buffer.from(url.split(',')[1],'base64'));
    }
  }
} finally {
  await browser.close();
}
