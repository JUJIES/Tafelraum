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
  for (const mode of ['bitmap','native','native','bitmap']) {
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
        if (action === 'pan') {
          api.updateScene({appState:{zoom:{value:12}}});
          await wait(350);
        }
        const times = [];
        let last = await frame();
        for (let i=0;i<36;i++) {
          if (action==='wheel') {
            input.dispatchEvent(new WheelEvent('wheel',{clientX:bounds.left+25,clientY:bounds.top+25,
              ctrlKey:true,bubbles:true,cancelable:true,deltaY:-12}));
          } else if (action === 'pan') {
            api.updateScene({appState:{scrollX:Math.sin(i/6)*10,scrollY:Math.cos(i/6)*10}});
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
          p95:Math.round(times.sort((a,b)=>a-b)[34]),median:Math.round(times[17]),
          over25:times.filter(t=>t>25).length,max:Math.round(times[35]),settle:Math.round(performance.now()-settle)});
      };
      for (const type of types) {
        await measure(type,[make(type,0)],'wheel');
        await measure(type,[make(type,0)],'steps');
        await measure(type,[make(type,0)],'pan');
      }
      for (const [count,columns] of [[100,12],[300,20],[1000,40]]) {
        const dx = Math.min(1200,bounds.width) / columns;
        const dy = Math.min(720,bounds.height) / Math.ceil(count/columns);
        await measure(count+' rectangles',Array.from({length:count},(_,i)=>({...make('rectangle',i),
          width:dx * 0.65,height:dy * 0.65,strokeWidth:2,
          x:dx * (i%columns + 0.17), y:dy * (Math.floor(i/columns) + 0.17)})),'wheel');
      }

      await measure('1000 varied',Array.from({length:1000},(_,i)=>({...make('rectangle',i),
        width:30 * (0.33 + (i*27%163)/300),height:28.8 * (0.47+(i*9%99)/300),strokeWidth:1+i%3,
        x:30 * (i%40 + 0.17), y:28.8 * (Math.floor(i/40) + 0.17)})),'wheel');
      await measure('120 mixed',Array.from({length:120},(_,i)=>({...make(types[i%3],i),
        width:70,height:46,strokeWidth:2,x:12+100*(i%12),y:12+72*Math.floor(i/12)})),'wheel');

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
      // Near t=.18 the old circular shadow visibly separated from the
      // quadratic corner. Check the real mask just inside and outside the
      // wide stroke, independently of the shape renderer under test.
      const shadow = document.querySelector('canvas.shape-shadow-frame');
      if (!shadow || Math.max(shadow.width, shadow.height)>2048) throw Error('Missing or unbounded shadow mask');
      const box = shadow.getBoundingClientRect();
      const alpha = (t,offset) => {
        const d = (7/2*12+offset)/Math.hypot(t,1-t);
        const x = bounds.x + (10+48*t*t)*12 - (1-t)*d;
        const y = bounds.y + (10+48*(1-t)*(1-t))*12 - t*d;
        return shadow.getContext('2d').getImageData(
          Math.floor((x-box.left)*shadow.width/box.width),Math.floor((y-box.top)*shadow.height/box.height),1,1
        ).data[3];
      };
      for (const t of [.18,.5,.82]) {
        if (alpha(t,-3)>1 || alpha(t,2)<3) throw Error('Shadow leaves a halo or covers the border at '+t);
      }
      // The rectangle ends at x=360, the ellipse starts at x=190.
      // Each probe is inside one fill, just beyond the other edge.
      // Only the upper shape can cast onto the lower.
      const rectangle = make('rectangle',0);
      const ellipse = {...make('ellipse',1),x:190};
      const probe = async elements => {
        await reset(elements);
        const masks = [...document.querySelectorAll('canvas.shape-shadow-frame')];
        if (!masks.length) throw Error('Missing shape shadows');
        const read = x => Math.max(...masks.map(mask => {
          const box = mask.getBoundingClientRect();
          return mask.getContext('2d').getImageData(
            Math.floor((bounds.left+x-box.left)*mask.width/box.width),
            Math.floor((bounds.top+120-box.top)*mask.height/box.height),1,1
          ).data[3];
        }));
        return [read(183), read(367)];
      };
      const [left, right] = await probe([rectangle,ellipse]);
      if (left < 5 || right > 1) throw Error('Rear rectangle shadow leaked through ellipse: '+[left,right]);
      const [otherLeft, otherRight] = await probe([ellipse,rectangle]);
      if (otherRight < 5 || otherLeft > 1) throw Error('Reordering did not reverse shadows: '+[otherLeft,otherRight]);
      const [,tint] = await probe([rectangle,{...ellipse,backgroundColor:'rgba(197, 111, 105, 0.24)',version:2}]);
      if (!(tint > 1 && tint < otherRight)) throw Error('Unexpected shadow through tint: '+[tint,otherRight]);
      const [,rotated] = await probe([rectangle,{...ellipse,angle:.4,version:3}]);
      if (rotated > 1) throw Error('Rotated ellipse did not cover lower shadow');
      // Start the rectangle group first but finish with a rectangle on top.
      // Drawing all stamps by group would reverse the two probe shadows.
      const fillers = Array.from({length:34}, (_,i) => ({
        ...make(i%2 ? 'ellipse' : 'rectangle',i+2), x:650, y:280,
      }));
      const [batchLeft,batchRight] = await probe([...fillers,ellipse,rectangle]);
      if (batchLeft > 1 || batchRight < 5) throw Error('Batch lost scene order: '+[batchLeft,batchRight]);
      // Exercise the real path query and clip at a magnification where
      // only the left edge of the rectangle is visible.
      await reset([{...rectangle,x:12,y:-90}]);
      api.updateScene({appState:{zoom:{value:20}}});
      await wait(350);
      const edge = document.querySelector('canvas.shape-shadow-frame');
      if (!edge || edge.getBoundingClientRect().width >= bounds.width) throw Error('Clear interior was not trimmed');
      const edgeBox = edge.getBoundingClientRect();
      const sample = edge.getContext('2d').getImageData(
        Math.floor((bounds.left+166-edgeBox.left)*edge.width/edgeBox.width),
        Math.floor((bounds.top+200-edgeBox.top)*edge.height/edgeBox.height),1,1
      ).data[3];
      if (sample < 3) throw Error('Visible shadow lost after trimming');
      const small = {...rectangle,x:230,y:120};
      const cover = {...make('rectangle',2),x:15,y:12,width:810,height:476};
      await reset([small,cover]);
      if (document.querySelectorAll('canvas.shape-shadow-frame').length !== 1) throw Error('Covered shadow still allocated');
      await reset([small,{...cover,opacity:65,version:2}]);
      if (document.querySelectorAll('canvas.shape-shadow-frame').length !== 2) throw Error('Covered shadow did not return');
      // The wheel anchor in a synthetic event can move a stack offscreen.
      // Keep these edges in the viewport for every step and check the same
      // camera once more when the wider pan tiles return.
      await reset(Array.from({length:10}, (_,i) => ({
        ...make(types[i%3],i),x:9+i*1.6,y:-90+i%3*3,width:320+i%4*3,
      })));
      const stackMasks = () => [...document.querySelectorAll('canvas.shape-shadow-frame')];
      const pixels = () => stackMasks().reduce((sum,c) => sum + c.width*c.height, 0);
      const samples = [];
      for (const zoom of [2,4,6,8,12,16,20]) {
        api.updateScene({appState:{zoom:{value:zoom},shouldCacheIgnoreZoom:true}});
        await frame(); await frame();
        if (stackMasks().length !== 10) throw Error('Zoom stack lost a visible edge at '+zoom);
        samples.push(pixels());
      }
      const readEdge = () => {
        const c = stackMasks()[0], box = c.getBoundingClientRect();
        // x = (9 - 7/2) * 20 - 4, just outside the rear rectangle.
        return c.getContext('2d').getImageData(
          Math.floor((bounds.left+106-box.left)*c.width/box.width),
          Math.floor((bounds.top+200-box.top)*c.height/box.height),1,1
        ).data[3];
      };
      const previewAlpha = readEdge();
      api.updateScene({appState:{shouldCacheIgnoreZoom:false}});
      await frame(); await frame();
      if (previewAlpha < 3 || Math.abs(previewAlpha-readEdge()) > 2) throw Error('Stack shadow shifted on settle');
      if (samples.at(-1) >= pixels()) throw Error('Zoom did not trim the pan tiles');
      return {paths,timings,images};
    });
    console.log(JSON.stringify({engine,mode,paths:data.paths,timings:data.timings}));
    if (mode === 'native') assert.ok(data.images.preview === data.images.settled,
      'Identical camera positions should give identical shape pixels during and after zoom');
    assert.equal(data.paths >= 3, mode==='native','Check the lab build and renderer selection');
    assert.ok(data.timings.every(t=>t.zoom>10));
    assert.deepEqual(errors,[]);
    if (output) for (const [phase,url] of Object.entries(data.images)) {
      await writeFile(join(output,[engine,mode,phase].join('-')+'.png'),Buffer.from(url.split(',')[1],'base64'));
    }
  }
} finally {
  await browser.close();
}
