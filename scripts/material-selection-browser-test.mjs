// Shared selection gesture, real Language Bite, worksheet and registered-app host.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';
import {createArchiveMiddleware} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {projectedFrameClick} from './glt-playback-controller/browser-pointer.mjs';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),out=root+'output/material-selection/';await mkdir(out,{recursive:true});
const archiveRoot=await mkdtemp(out+'archive-');await initializeEmptyArchive(archiveRoot);
const base=archiveRoot+'/faecher/subject-start/reihen/series-start/stunden/lesson-start/material/interaktiv/';
for(const id of ['plain','worksheet']){const pkg=base+id;await mkdir(pkg,{recursive:true});await writeFile(pkg+'/manifest.json',JSON.stringify({format:'tafelraum-interactive-html',schemaVersion:1,id,title:id,entry:'index.html',...(id==='worksheet'?{print:{entry:'index.html',page:'A4',orientation:'portrait',mode:'template',layout:'shared-pages'}}:{})}));await writeFile(pkg+'/index.html',`<!doctype html><style>body{margin:0;background:#fff;font:20px sans-serif}main{padding:70px;min-height:700px}button,input{font:inherit;padding:15px}p{margin-top:70px}</style><main data-tafelraum-page><button>Count</button><input aria-label="Answer"><p>Selectable text stays selectable.</p></main><script>let clicks=0;document.querySelector('button').onclick=()=>document.querySelector('button').textContent='Count '+ ++clicks;</script>`);}
const biteArchive=root+'output/language-bites-integration/test-archive';const require=createRequire(new URL('../prototypes/surface-shell-a-b/package.json',import.meta.url));const{createServer}=await import(require.resolve('vite'));const{default:react}=await import(require.resolve('@vitejs/plugin-react'));const pw=await import(process.argv[2]),engine=process.env.BROWSER_ENGINE||'chromium',touch=process.env.INPUT_TOUCH==='1';
const archive=createArchiveMiddleware(archiveRoot),bites=createArchiveMiddleware(biteArchive);
const vite=await createServer({configFile:false,cacheDir:out+'vite-cache',root:root+'prototypes/surface-shell-a-b',server:{host:'127.0.0.1',port:5195,strictPort:true,hmr:false,watch:{ignored:['**/src-tauri/target/**','**/desktop-resources/**']}},plugins:[react(),{name:'materials',configureServer(s){s.middlewares.use((req,res,next)=>req.url?.includes('lesson-language-bites-test')?bites(req,res,next):archive(req,res,next));}}]});await vite.listen();
const browser=await pw[engine].launch({headless:true,...(engine==='chromium'?{channel:'chrome'}:{})}),context=await browser.newContext({viewport:{width:1440,height:1000},hasTouch:touch});context.setDefaultTimeout(7000);
await context.route('https://lerndeck.jujies.app/teacher?*',route=>route.fulfill({contentType:'text/html',body:'<button>App button</button><input aria-label="App answer"><script>parent.postMessage({type:"tafelraum:app-ready",appId:"lerndeck"},"*")</script>'}));
const page=await context.newPage(),checks=[],touchSession=touch?await context.newCDPSession(page):null;const record=s=>{checks.push(s);console.log(s)};
const element=()=>page.evaluate(()=>window.clipFixture.api.getSceneElements().find(e=>!e.isDeleted&&e.customData?.materialKind==='interactive-html'));
const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const drag=async(x,y,dx,dy,frame=null)=>{if(frame){
 // Wait for compositor hit testing after a just-completed move/Undo. Chromium
 // can briefly target the iframe element itself while its contents repaint.
 const bounds=await(await frame.frameElement()).boundingBox(),size=await frame.evaluate(()=>({w:innerWidth,h:innerHeight}));
 await page.mouse.move(x,y);await frame.waitForFunction(({x,y})=>document.elementFromPoint(x,y)?.matches(':hover'),{x:(x-bounds.x)*size.w/bounds.width,y:(y-bounds.y)*size.h/bounds.height});
}if(touchSession){await touchSession.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});for(let i=1;i<=10;i++)await touchSession.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*i/10,y:y+dy*i/10,id:1}]});await touchSession.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await settle();return;}await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:10});await page.mouse.up();await settle();};
const undo=async(before)=>{await page.evaluate(()=>window.clipFixture.port.undo());await page.waitForFunction(({x,y})=>{const e=window.clipFixture.api.getSceneElements().find(e=>!e.isDeleted&&e.customData?.materialKind==='interactive-html');return e&&Math.abs(e.x-x)<.01&&Math.abs(e.y-y)<.01;},before)};
try{
 for(const id of ['plain','worksheet','language-bites-word-families']){
  const lesson=id==='language-bites-word-families'?'lesson-language-bites-test':'lesson-start';
  await page.goto('http://127.0.0.1:5195/src/live/clip.browser.html?lesson='+lesson);await page.waitForFunction(()=>window.clipFixture?.api&&window.clipFixture.port&&!window.clipFixture.api.getAppState().isLoading);
  await page.evaluate(({id,lesson})=>{window.clipFixture.api.updateScene({elements:[]});window.clipFixture.port.placeInteractiveHtml({id,lessonId:lesson,entry:'index.html',title:id,archiveMaterialPath:id==='language-bites-word-families'?'faecher/subject-language-bites-test/reihen/series-language-bites-test/stunden/lesson-language-bites-test/material/interaktiv/'+id:'faecher/subject-start/reihen/series-start/stunden/lesson-start/material/interaktiv/'+id,defaultViewport:{width:900,height:600},...(id==='worksheet'?{print:{entry:'index.html',page:'A4',orientation:'portrait',mode:'template',layout:'shared-pages'}}:{})})}, {id,lesson});
  await page.getByRole('button',{name:'Auswahl',exact:true}).click();const iframe=page.locator('.interactive-html-canvas-frame iframe');await iframe.waitFor();let frame=await(await iframe.elementHandle()).contentFrame();
  if(id==='language-bites-word-families'){await page.locator('iframe[src*="playback=local"]').waitFor();frame=await(await iframe.elementHandle()).contentFrame();await frame.waitForFunction(()=>window.tafelraumPlayback);}
  else await frame.locator('button').waitFor();
  if(id==='plain'){await page.evaluate(()=>{const api=window.clipFixture.api;api.updateScene({elements:api.getSceneElements().map(e=>e.customData?.materialKind==='interactive-html'?{...e,customData:{...e.customData,interactiveHtmlContentZoom:1.3}}:e)})});await settle();}
  assert.equal(await page.getByRole('group',{name:'Inhaltszoom',exact:true}).count(),0);assert.equal(await page.locator('.interactive-html-canvas-frame__floating-controls').count(),0);record(id+': no exterior content zoom or empty toolbar');
  await settle();await page.evaluate(()=>window.clipFixture.api.updateScene({appState:{selectedElementIds:{},selectedGroupIds:{}}}));
  await page.evaluate(()=>{window.gestureTrace=[];window.addEventListener('message',e=>{if(e.data?.type==='tafelraum:interactive-material-move')window.gestureTrace.push(e.data.phase)});window.addEventListener('blur',()=>window.gestureTrace.push('host-blur'));window.addEventListener('pointerdown',e=>window.gestureTrace.push('host-down:'+e.target.className),true);window.addEventListener('pointerup',()=>window.gestureTrace.push('host-end'),true)});
  const box=await iframe.boundingBox(),before=await element(),point={x:box.x+20,y:box.y+40};
  await drag(point.x,point.y,80,35,frame);await page.waitForFunction(()=>window.gestureTrace.includes('end')||window.gestureTrace.includes('host-end'));let moved=await element();assert.ok(Math.abs(moved.x-before.x)>30,id+' background must select and move');assert.equal(moved.customData.interactiveHtmlContentZoom,before.customData.interactiveHtmlContentZoom);record(id+': neutral background selects and moves in one gesture');await undo(before);
  await page.evaluate(()=>window.gestureTrace=[]);await drag(point.x,point.y,50,20,frame);await page.waitForFunction(()=>window.gestureTrace.includes('end')||window.gestureTrace.includes('host-end')); await settle();assert.ok(Math.abs((await element()).x-before.x)>25,id+': a second background gesture must work too');await undo(before);record(id+': repeated background gestures stay usable');
  await page.mouse.move(point.x,point.y);if(touch)await page.touchscreen.tap(point.x,point.y);else await page.mouse.click(point.x,point.y);await settle();await drag(point.x,point.y,50,20,frame);await settle();assert.ok(Math.abs((await element()).x-before.x)>25,id+': tap then background drag');await undo(before);record(id+': selecting by tap then dragging works too');await page.mouse.click(point.x,point.y);await settle();assert.equal(await page.locator('.interactive-html-canvas-frame__move').count(),0);const edge=page.locator('.interactive-html-canvas-frame__move-edge.at-w.is-before');await edge.waitFor();const eb=await edge.boundingBox();await drag(eb.x+eb.width/2,eb.y+eb.height/2,65,25);moved=await element();assert.ok(Math.abs(moved.x-before.x)>30);await undo(before);record(id+': selected exterior outline moves, one Undo restores');
  const keyBase=await element();await page.keyboard.press('ArrowRight');await page.waitForFunction(x=>window.clipFixture.api.getSceneElements().find(e=>!e.isDeleted&&e.customData?.materialKind==='interactive-html').x>x,keyBase.x);await settle();await undo(keyBase);record(id+': arrow-key movement uses the same one-step Undo');
  if(id!=='language-bites-word-families'){
   await frame.getByLabel('Answer').fill('Teacher');assert.equal(await frame.getByLabel('Answer').inputValue(),'Teacher');assert.equal((await element()).x,before.x);
   // Explicit buttons retain their input, rather than starting object movement.
   const button=frame.getByRole('button',{name:'Count',exact:true});await projectedFrameClick(frame,page,button);await frame.getByRole('button',{name:'Count 1',exact:true}).waitFor();assert.equal((await element()).x,before.x);record(id+': fields/buttons remain interactive while selected');
   if(!touch){const text=await frame.locator('p').evaluate(el=>{const r=document.createRange();r.setStart(el.firstChild,0);r.setEnd(el.firstChild,20);const b=r.getBoundingClientRect();return{x:b.x,y:b.y,w:b.width,h:b.height,iw:innerWidth,ih:innerHeight}}),fb=await iframe.boundingBox();await drag(fb.x+(text.x+1)*fb.width/text.iw,fb.y+(text.y+text.h/2)*fb.height/text.ih,text.w*fb.width/text.iw-2,0);assert.ok(await frame.evaluate(()=>getSelection().toString().length>0));assert.equal((await element()).x,before.x);record(id+': text drag selects text instead of moving material');}
  }else{
   await projectedFrameClick(frame,page,frame.getByRole('button',{name:'Abspielen',exact:true}));await frame.waitForFunction(()=>window.tafelraumPlayback.getStatus().playing);await frame.evaluate(()=>window.tafelraumPlayback.execute({type:'pause'}));assert.equal((await element()).x,before.x);record('Language Bite: Play remains interactive while selected');
  }
  if(id==='worksheet'&&!touch){
   await page.mouse.click(point.x,point.y);await settle();const handle=page.getByRole('button',{name:'Arbeitsblatt proportional skalieren',exact:true});await handle.waitFor();const hb=await handle.boundingBox(),base=await element();
   await page.mouse.move(hb.x+hb.width/2,hb.y+hb.height/2);
   await page.mouse.down();
   await page.mouse.move(hb.x+30,hb.y+35,{steps:4});
   const preview=await element();
   assert.ok(preview.width>base.width);
   await handle.dispatchEvent('lostpointercapture',{pointerId:9876});
   assert.equal((await element()).width,preview.width,'Another pointer cannot cancel the active resize');
   await page.evaluate(()=>window.dispatchEvent(new FocusEvent('blur')));
   await page.mouse.up();
   assert.equal((await element()).width,base.width,'Blur discards the resize before a late release');
   await drag(hb.x+hb.width/2,hb.y+hb.height/2,35,50);await page.waitForFunction(w=>window.clipFixture.api.getSceneElements().find(e=>!e.isDeleted&&e.customData?.materialKind==='interactive-html').width>w,base.width);await page.evaluate(()=>window.clipFixture.port.undo());await page.waitForFunction(w=>Math.abs(window.clipFixture.api.getSceneElements().find(e=>!e.isDeleted&&e.customData?.materialKind==='interactive-html').width-w)<.01,base.width);record('Worksheet corner still resizes proportionally, Undo restores');
  }
  const materialBounds=await page.locator('.interactive-html-canvas-frame').boundingBox();
  const actionButtons=page.locator('.interactive-material-quick-actions button');await actionButtons.first().waitFor();
  const actionBounds=await Promise.all((await actionButtons.all()).map(button=>button.boundingBox()));
  assert.ok(actionBounds.every(box=>box&&box.x>materialBounds.x+materialBounds.width),id+': actions stay alongside the material');
  assert.ok(Math.max(...actionBounds.map(box=>box.y+box.height/2))>materialBounds.y+materialBounds.height/2,id+': actions are near the lower side');
  record(id+': material actions sit alongside the lower part');
  await page.screenshot({path:out+id+'-'+engine+(touch?'-touch':'')+'.png'});
 }
 await page.evaluate(()=>{window.clipFixture.api.updateScene({elements:[]});window.clipFixture.port.placeEmbeddedApp('lerndeck')});const appFrame=page.locator('.is-embedded-app iframe');await appFrame.waitFor();await page.evaluate(()=>{const api=window.clipFixture.api,e=api.getSceneElements().find(e=>!e.isDeleted&&e.customData?.embeddedAppId);api.updateScene({appState:{selectedElementIds:{[e.id]:true}}})});
 await page.locator('.is-embedded-app .interactive-html-canvas-frame__move-edge').first().waitFor();assert.equal(await page.locator('.is-embedded-app .interactive-html-canvas-frame__move').count(),0);record('Registered apps use the same exterior outline without a move handle');
 const appBefore=await page.evaluate(()=>window.clipFixture.api.getSceneElements().find(e=>!e.isDeleted&&e.customData?.embeddedAppId));const edge=await page.locator('.is-embedded-app .interactive-html-canvas-frame__move-edge.at-w.is-before').boundingBox();await drag(edge.x+edge.width/2,edge.y+edge.height/2,65,25);await page.waitForFunction(x=>window.clipFixture.api.getSceneElements().find(e=>!e.isDeleted&&e.customData?.embeddedAppId).x>x+30,appBefore.x);await page.evaluate(()=>window.clipFixture.port.undo());await page.waitForFunction(x=>Math.abs(window.clipFixture.api.getSceneElements().find(e=>!e.isDeleted&&e.customData?.embeddedAppId).x-x)<.01,appBefore.x);record('Registered app outline moves and one Undo restores');
 assert.equal(await page.getByRole('group',{name:'Inhaltszoom',exact:true}).count(),0);const provider=await(await appFrame.elementHandle()).contentFrame();await provider.evaluate(()=>parent.postMessage({type:'tafelraum:app-content-zoom',appId:'lerndeck',action:'increase'},'*'));await page.keyboard.press('Meta+-');await settle();const appAfter=await page.evaluate(()=>window.clipFixture.api.getSceneElements().find(e=>!e.isDeleted&&e.customData?.embeddedAppId));assert.equal(appAfter.customData.embeddedAppContentZoom,appBefore.customData.embeddedAppContentZoom);record('Retired app zoom messages and shortcuts cannot mutate stored content scale');
 await page.goto('http://127.0.0.1:5195/src/live/clip.browser.html?lesson=lesson-start');await page.waitForFunction(()=>window.clipFixture?.api&&window.clipFixture.port&&!window.clipFixture.api.getAppState().isLoading);
 await page.evaluate(()=>window.clipFixture.api.updateScene({elements:[]}));await page.getByRole('button',{name:'Testbild',exact:true}).click();
 await page.waitForFunction(()=>window.clipFixture.api.getSceneElements().some(e=>!e.isDeleted&&e.type==='image'));
 await page.evaluate(()=>{const api=window.clipFixture.api,e=api.getSceneElements().find(e=>!e.isDeleted&&e.type==='image');api.updateScene({appState:{selectedElementIds:{[e.id]:true}}})});
 const imageActions=page.locator('.image-material-quick-actions button');await imageActions.first().waitFor();
 await imageActions.evaluateAll(buttons=>Promise.all(buttons.flatMap(button=>button.getAnimations()).map(animation=>animation.finished.catch(()=>{}))));
 const imageBounds=await page.evaluate(()=>{const api=window.clipFixture.api,s=api.getAppState(),e=api.getSceneElements().find(e=>!e.isDeleted&&e.type==='image');return{right:(e.x+e.width+s.scrollX)*s.zoom.value+s.offsetLeft,top:(e.y+s.scrollY)*s.zoom.value+s.offsetTop,height:e.height*s.zoom.value}});
 const imageButtons=await Promise.all((await imageActions.all()).map(button=>button.boundingBox()));
 assert.ok(imageButtons.every(box=>box&&box.x>imageBounds.right),'image actions stay next to the image');
 assert.ok(Math.max(...imageButtons.map(box=>box.y+box.height/2))>imageBounds.top+imageBounds.height/2,'image actions sit near the lower side');
 await page.screenshot({path:out+'image-actions-'+engine+(touch?'-touch':'')+'.png'});record('Image actions sit near the lower side of the image');
 await writeFile(out+engine+(touch?'-touch':'')+'-checks.json',JSON.stringify({checks},null,2));
}catch(error){console.error(error);console.log('FAIL TRACE',await page.evaluate(()=>window.gestureTrace));console.log('FAIL FRAME',await page.locator('.interactive-html-canvas-frame iframe').evaluate(e=>({inert:e.inert,src:e.src,parents:[e,e.parentElement,e.parentElement.parentElement].map(n=>({class:n.className,pointer:getComputedStyle(n).pointerEvents}))})).catch(()=>null)); await page.screenshot({path:out+'failure.png'});throw error;}finally{await browser.close();await vite.close();await rm(archiveRoot,{recursive:true,force:true});}
