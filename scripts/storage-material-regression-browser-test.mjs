// Isolated real React/IndexedDB regression check. Every archive request is synthetic.
// From the app directory: npm run test:storage-material-browser [-- webkit]
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(new URL('../prototypes/surface-shell-a-b/package.json', import.meta.url));
const {createServer} = await import(require.resolve('vite'));
const {default: react} = await import(require.resolve('@vitejs/plugin-react'));
const target = process.argv[2] ?? 'chromium';
// Existing external adapters export their launcher as chromium.
const engine = ['chromium', 'webkit'].includes(target)
  ? require('playwright')[target]
  : (await import(pathToFileURL(path.resolve(target)).href)).chromium;
const cacheDir = await mkdtemp(path.join(tmpdir(), 'tafelraum-storage-material-'));
const output = path.join(root, 'output/storage-material-regression', target === 'webkit' ? 'webkit' : '');
await mkdir(output, {recursive: true});

const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>
<script type="module">
import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {LessonMaterialPanel} from '/src/LessonMaterialPanel.tsx';
import {CanvasRecoveryDialog} from '/src/canvas/CanvasRecoveryDialog.tsx';
import {CanvasSurface} from '/src/canvas/CanvasSurface.tsx';
import '@excalidraw/excalidraw/index.css';
import * as persistence from '/src/canvas/canvas-persistence.ts';
import * as archive from '/src/archive-file-persistence.ts';
import '/src/styles.css';
import {setUiLocale} from '/src/i18n/index.ts';
window.setUiLocale=setUiLocale;
document.documentElement.dataset.theme='light';
const root=createRoot(document.getElementById('root'));
const usage={archivePaths:[],legacyFileNames:[]};
window.actions=[];window.persistence=persistence;window.archive=archive;
window.mountLesson=lessonId=>flushSync(()=>root.render(React.createElement(LessonMaterialPanel,{
 lessonId,open:true,importing:false,countPlacements:()=>0,materialUsage:usage,focusedMaterialUsage:usage,refreshRevision:0,
 onAddLink:async()=>{},onRemove:async material=>{
  const response=await fetch('/api/archive/lessons/'+lessonId+'/materials',{method:'DELETE',body:JSON.stringify({path:material.path})});
  if(!response.ok)throw Error('Entfernen fehlgeschlagen');
 },onClose:()=>{},onLocate:()=>{},onInsert:(material,archivePath)=>window.actions.push({lessonId,path:material.path,archivePath}),
 onPickDevice:()=>{},style:{position:'fixed',top:20,right:20,bottom:20,width:360}
})));
window.mountRecovery=resolve=>flushSync(()=>root.render(React.createElement(CanvasRecoveryDialog,{resolve:choice=>{root.render(null);resolve(choice);}})));
const noop=()=>{};
window.mountCanvas=lessonId=>flushSync(()=>root.render(React.createElement(CanvasSurface,{
 key:lessonId,lessonId,lessonSeed:{prompt:'',showTransportImage:false},theme:'light',materialShadows:false,
 activeShape:'rectangle',activeTool:'hand',markerColor:'#ffff00',markerStrokeWidth:20,
 penColor:'#000000',penStrokeWidth:2,shapeColor:'#000000',shapeFill:'empty',
 onMaterialUsageChange:noop,onShapeColorChange:noop,onShapeFillChange:noop,onTemporaryPanChange:noop,onToolChange:noop,
 onPortReady:port=>window.port=port,onLiveApiReady:api=>window.api=api
})));
window.unmountCanvas=()=>flushSync(()=>root.render(null));
window.ready=true;
</script></body></html>`;
const server = await createServer({
  configFile: false, root: path.join(root, 'prototypes/surface-shell-a-b'), cacheDir,
  define: {__TAFELRAUM_VERSION__: JSON.stringify('regression')},
  server: {host: '127.0.0.1', port: 0, watch: {ignored: ['**/src-tauri/**', '**/desktop-resources/**']}},
  plugins: [react(), {name: 'isolated-regression', configureServer(vite) {
    vite.middlewares.use((req, res, next) => {
      if (req.url === '/regression.html') {
        void vite.transformIndexHtml(req.url, html).then(body => {res.setHeader('Content-Type','text/html');res.end(body);});
      } else if (req.url?.startsWith('/api/')) { res.statusCode=404;res.end('No real archive in this fixture'); }
      else next();
    });
  }}],
});
let browser;
const checks = [], errors = [];
const record = label => {checks.push(label);console.log(label);};
const longName='Hoerverstehen_Englisch_Jahrgangsstufe_08_Uebungsmaterial_TheLondonUnderground_Aufgabe_03';
const material = lesson => ({kind:'audio',mimeType:'audio/mpeg',path:'shared.mp3',name:lesson==='long'?longName:`${lesson} material`,folder:null,size:1,modifiedAt:'2026-10-29'});
const collection = lesson => ({lessonId:lesson,basis:{archiveSeriesId:'series',archivePath:`lessons/${lesson}/material`,label:`Stunde ${lesson}`,scope:lesson==='legacy'?'series':'lesson'},materials:[material(lesson)]});
const reply = (route, body, status=200) => route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
const held = new Map();
let holdLoad = null, holdRemoval = false, failAssets = false;
const writes = [];
const boards = new Map();
const archiveAssets = new Map();
const failBoards = new Set();
let boardRevision = 0;
const archiveRoute = async route => {
    const request = route.request(), url = new URL(request.url());
    const lesson = url.pathname.split('/')[4], resource = url.pathname.split('/').at(-1);
    if (resource === 'material-removals') return reply(route,{removals:[]});
    if (resource === 'materials') {
      if (request.method() === 'DELETE' && holdRemoval) {held.set('remove', route);return;}
      if (request.method() === 'GET' && holdLoad === lesson) {held.set(lesson, route);return;}
      return reply(route, collection(lesson));
    }
    if (resource === 'assets' && request.method() === 'PUT') {
      writes.push({lesson,resource,files:request.postDataJSON().files});
      if(!failAssets)archiveAssets.set(lesson,new Map([...(archiveAssets.get(lesson)??[]),...request.postDataJSON().files.map(file=>[file.id,file])]));
      return reply(route, failAssets ? {error:'Simulated disk failure'} : {saved:true}, failAssets ? 500 : 200);
    }
    if(resource==='assets' && request.method()==='POST')return reply(route,{files:request.postDataJSON().fileIds.flatMap(id=>archiveAssets.get(lesson)?.has(id)?[archiveAssets.get(lesson).get(id)]:[])});
    if(request.method()==='DELETE') {if(resource==='board')boards.delete(lesson);else archiveAssets.delete(lesson);return reply(route,{saved:true});}
    if (resource === 'board' && request.method() === 'GET') {
      const saved = boards.get(lesson);
      return saved ? route.fulfill({status:200,contentType:'application/json',headers:{ETag:saved.revision,
        ...(['no-cache','projected','rewind'].includes(lesson) ? {'X-Tafelraum-Archive-Session': 'archive-test'} : {})},body:JSON.stringify(saved.snapshot)}) : reply(route,{},404);
    }
    if (resource === 'board') {
      const entry={lesson,resource,headers:request.headers(),snapshot:request.postDataJSON()};writes.push(entry);
      if(failBoards.has(lesson))return reply(route,{error:'Simulated board failure'},500);
      const previous=boards.get(lesson);
      if(previous ? entry.headers['if-match']!==previous.revision : entry.headers['if-none-match']!=='*')return reply(route,{error:'Conflict'},409);
      if (request.method() === 'POST') {
        if (entry.snapshot.viewport) previous.snapshot.viewport = entry.snapshot.viewport;
        return reply(route, {saved:true, revision:previous.revision});
      }
      const revision='"r'+(++boardRevision)+'"';boards.set(lesson,{snapshot:entry.snapshot,revision});
      if(holdLoad===lesson){held.set(lesson,{route,revision});return;}
      return reply(route,{saved:true,revision});
    }
    return reply(route, {files:[]});
};
try {
  await server.listen();
  browser = await engine.launch({headless:true});
  const page = await browser.newPage({viewport:{width:1100,height:800}});
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/archive/**', archiveRoute);
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(origin+'/regression.html');
  await page.waitForFunction(()=>window.ready);
  const asset={id:'regression-image',mimeType:'image/png',dataURL:'data:image/png;base64,AA==',created:1};
  const original={schemaVersion:1,elements:[],viewport:{scrollX:11,scrollY:0,zoom:{value:1}}};
  const draft={...original,elements:[{type:'image',id:'draft-image',fileId:asset.id}],viewport:{...original.viewport,scrollX:22}};
  // Start with a real v3 database. Both generations must survive upgrade
  // even when a different lesson is the first one opened.
  await page.evaluate(async snapshot=>{
    const db=await new Promise((resolve,reject)=>{
      const r=indexedDB.open('tafelraum-surface-lab',3);
      r.onupgradeneeded=()=>r.result.createObjectStore('canvas-snapshots');
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
    });
    const tx=db.transaction('canvas-snapshots','readwrite');
    const store=tx.objectStore('canvas-snapshots');
    store.put(snapshot,'legacy-draft');
    store.put({snapshot,pending:true,sequence:'v3',baseRevision:'"v3"',preservePrevious:true},'upgrade');
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
    db.close();
  },draft);
  const mount = lesson => page.evaluate(lesson=>window.mountLesson(lesson),lesson);
  await mount('A');
  await page.getByRole('button',{name:'A material auf die Fläche',exact:true}).waitFor();
  holdLoad='B';
  const requestedB = page.waitForRequest(request=>request.url().endsWith('/B/materials'));
  await mount('B');
  await requestedB;
  assert.equal(await page.locator('.lesson-material-item').count(),0,'old lesson rows must disappear before the new request finishes');
  await page.getByText('Material wird geladen',{exact:true}).waitFor();
  await page.locator('aside').evaluate(element=>Promise.all(element.getAnimations().map(animation=>animation.finished)));
  await page.screenshot({path:path.join(output,'lesson-loading.png')});
  assert.ok(held.has('B'));
  holdLoad=null;await reply(held.get('B'),collection('B'));held.delete('B');
  await page.getByRole('button',{name:'B material auf die Fläche',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>window.actions),[{lessonId:'B',path:'shared.mp3',archivePath:'lessons/B/material/shared.mp3'}]);
  record('Slow lesson switch hides old rows and inserts only the new lesson material');

  await page.setViewportSize({width:640,height:360});
  await mount('long');
  for (const locale of ['en','de']) {
    await page.evaluate(locale=>window.setUiLocale(locale),locale);
    await page.locator('.lesson-material-remove').click();
    const confirmation=page.locator('.lesson-material-remove-dialog[open]');
    assert.ok((await confirmation.innerText()).includes(longName));
    await page.screenshot({path:path.join(output,'lesson-remove-'+locale+'.png')});
    const {content,width}=await confirmation.evaluate(el=>({content:el.scrollWidth,width:el.clientWidth}));
    assert.equal(content,width,locale+' removal confirmation must show the full material name without horizontal scrolling');
    await page.keyboard.press('Escape');
    await confirmation.waitFor({state:'hidden'});
  }
  await page.setViewportSize({width:1100,height:800});
  record('Long material names wrap in the removal confirmation in English and German');

  await mount('legacy');
  await page.getByRole('button',{name:'legacy material aus dem Materialarchiv entfernen',exact:true}).click();
  const legacyDialog=page.getByRole('dialog',{name:'Material aus dem Reihenarchiv löschen?'});
  assert.match(await legacyDialog.innerText(),/gemeinsamen Reihenarchiv und von allen Tafeln/);
  await legacyDialog.getByRole('button',{name:'Abbrechen'}).click();

  // A removal started in A may finish after navigation to B and call its captured refresh.
  await mount('A');
  await page.getByRole('button',{name:'A material aus dem Materialarchiv entfernen',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Material aus dieser Stunde löschen?'});
  assert.equal(await dialog.locator('#material-remove-description').innerText(),'„A material“ wird aus dem Materialarchiv dieser Stunde entfernt.');
  assert.equal(await dialog.getByRole('button',{name:'Abbrechen'}).evaluate(el=>document.activeElement===el),true);
  record('Unplaced lesson material has a short confirmation and only legacy entries warn about shared use');
  holdRemoval=true;
  await page.getByRole('button',{name:'Löschen',exact:true}).click();
  await page.getByRole('button',{name:'Wird gelöscht…',exact:true}).waitFor();
  await mount('B');
  await page.getByRole('button',{name:'B material auf die Fläche',exact:true}).waitFor();
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.ok(held.has('remove'));
  holdRemoval=false;
  const oldRefresh = page.waitForResponse(response=>response.url().endsWith('/A/materials')&&response.request().method()==='GET');
  await reply(held.get('remove'),{});held.delete('remove');await oldRefresh;
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.locator('.lesson-material-item strong').textContent(),'B material');
  assert.equal(await page.getByRole('button',{name:'B material auf die Fläche',exact:true}).isEnabled(),true);
  await page.getByRole('button',{name:'Material neu laden',exact:true}).click();
  await page.getByRole('button',{name:'B material auf die Fläche',exact:true}).waitFor();
  await page.screenshot({path:path.join(output,'lesson-ready.png')});
  record('Late removal completion and refresh from the old lesson cannot replace the current list');

  failAssets=true;
  const result=await page.evaluate(async asset=>{
    try {await window.persistence.saveCanvasFiles('storage',[asset]);return 'unexpected success';}
    catch(error){return error.message;}
  },asset);
  assert.equal(result,'Simulated disk failure');
  const cached=await page.evaluate(async()=>window.persistence.loadCanvasFiles('storage',['regression-image']));
  assert.deepEqual(cached['regression-image'],asset);
  await page.evaluate(async()=>window.archive.saveFileCanvasSnapshot('unrelated',{schemaVersion:1,elements:[],viewport:{scrollX:0,scrollY:0,zoom:{value:1}}}));
  assert.equal(await page.evaluate(()=>window.archive.fileCanvasSaveStatus('storage').state),'error');
  failAssets=false;
  await page.evaluate(()=>window.archive.flushFileCanvasSnapshot('storage'));
  assert.equal(await page.evaluate(()=>window.archive.fileCanvasSaveStatus('storage').state),'saved');
  assert.deepEqual(writes.filter(write=>write.lesson==='storage').map(write=>write.files),[[asset],[asset]]);
  record('Real IndexedDB cache survives failed asset upload; facade rejects, warning persists, retry confirms original bytes');

  // Copy must not queue a target snapshot before its images have been confirmed.
  await page.evaluate(async asset=>{
    await window.persistence.saveCanvasFiles('copy-source',[asset]);
    await window.persistence.saveCanvasSnapshot('copy-source',{schemaVersion:1,elements:[{type:'image',fileId:asset.id}],viewport:{scrollX:0,scrollY:0,zoom:{value:1}}});
    await window.archive.flushFileCanvasSnapshot('copy-source');
  },asset);
  failAssets=true;
  assert.equal(await page.evaluate(async()=>{
    try {await window.persistence.copyCanvasLessonState('copy-source','copy-target');return false;}catch{return true;}
  }),true);
  assert.equal(writes.some(write=>write.lesson==='copy-target'&&write.resource==='board'),false);
  failAssets=false;
  await page.evaluate(async()=>{
    await window.persistence.copyCanvasLessonState('copy-source','copy-target');
    await window.archive.flushFileCanvasSnapshot('copy-target');
  });
  assert.deepEqual(writes.filter(write=>write.lesson==='copy-target').map(write=>write.resource),['assets','assets','assets','board']);
  record('Lesson copy waits for assets, rejects failures, and retries assets before its target board');

  // Same revision and element versions, but the GET projection can change.
  const projected = {...original, elements:[{id:'p', type:'rectangle', x:12, version:1}]};
  const readProjected = () => page.evaluate(async () => {
    const put = IDBObjectStore.prototype.put;
    let writes = 0;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'canvas-snapshots' && args[1] === 'projected') writes++;
      return put.apply(this, args);
    };
    try {
      const snapshot = await window.persistence.loadCanvasSnapshot('projected');
      return {snapshot, writes};
    } finally { IDBObjectStore.prototype.put = put; }
  });
  boards.set('projected', {snapshot:projected, revision:'"fixed"'});
  assert.deepEqual(await readProjected(), {snapshot:projected, writes:1});
  const moved = {...projected, viewport:draft.viewport};
  boards.get('projected').snapshot = moved;
  assert.deepEqual(await readProjected(), {snapshot:moved, writes:0});
  const changed = {...moved, elements:[{...projected.elements[0], x:31}]};
  boards.get('projected').snapshot = changed;
  assert.deepEqual(await readProjected(), {snapshot:changed, writes:1});
  assert.deepEqual(await readProjected(), {snapshot:changed, writes:0});
  record('A clean replica reuses its content after a pan and replaces a changed projection at the same revision');

  boards.set('recovery',{snapshot:original,revision:'"original"'});
  await page.evaluate(()=>window.persistence.loadCanvasSnapshot('recovery'));
  failAssets=true;
  await page.evaluate(async asset=>{try{await window.persistence.saveCanvasFiles('recovery',[asset]);}catch{}},asset);
  failAssets=false;failBoards.add('recovery');
  await page.evaluate(async draft=>{
    await window.persistence.saveCanvasSnapshot('recovery',draft);
    try{await window.archive.flushFileCanvasSnapshot('recovery');}catch{}
  },draft);
  await page.reload();await page.waitForFunction(()=>window.ready);
  assert.deepEqual(await page.evaluate(()=>window.persistence.loadCanvasSnapshot('recovery')),draft);
  failBoards.delete('recovery');
  const recoveryStart=writes.length;
  await page.evaluate(async draft=>{await window.persistence.saveCanvasSnapshot('recovery',draft);await window.archive.flushFileCanvasSnapshot('recovery');},draft);
  assert.deepEqual(writes.slice(recoveryStart).map(write=>write.resource),['assets','board']);
  await page.reload();await page.waitForFunction(()=>window.ready);
  assert.deepEqual(await page.evaluate(()=>window.persistence.loadCanvasSnapshot('recovery')),draft);
  record('Failed board survives reload; recovered cached images commit before the draft; acknowledged draft reloads cleanly');

  for(const choice of ['draft','archive']) {
    const lesson='conflict-'+choice;
    boards.set(lesson,{snapshot:original,revision:'"initial"'});
    await page.evaluate(lesson=>window.persistence.loadCanvasSnapshot(lesson),lesson);
    failBoards.add(lesson);
    await page.evaluate(async({lesson,draft})=>{await window.persistence.saveCanvasSnapshot(lesson,draft);try{await window.archive.flushFileCanvasSnapshot(lesson);}catch{}},{lesson,draft});
    boards.set(lesson,{snapshot:original,revision:'"external"'});
    failBoards.delete(lesson);
    await page.reload();await page.waitForFunction(()=>window.ready);
    await page.evaluate(theme=>document.documentElement.dataset.theme=theme,choice==='draft'?'light':'dark');
    const loading=page.evaluate(lesson=>window.persistence.loadCanvasSnapshot(lesson,()=>new Promise(resolve=>window.mountRecovery(resolve))),lesson);
    await page.getByRole('heading',{name:'Welche Fassung öffnen?'}).waitFor();
    assert.equal(writes.filter(write=>write.lesson===lesson&&write.headers?.['x-tafelraum-recovery']).length,0);
    await page.screenshot({path:path.join(output,'recovery-'+choice+'.png')});
    await page.getByRole('button',{name:choice==='draft'?'Entwurf wiederherstellen':'Archiv öffnen',exact:true}).click();
    assert.deepEqual(await loading,choice==='draft'?draft:original);
    if(choice==='draft') {
      await page.evaluate(async({lesson,draft})=>{await window.persistence.saveCanvasSnapshot(lesson,draft);await window.archive.flushFileCanvasSnapshot(lesson);},{lesson,draft});
      const last=writes.filter(write=>write.lesson===lesson&&write.resource==='board').at(-1);
      assert.equal(last.headers['x-tafelraum-recovery'],'1');assert.equal(last.headers['if-match'],'"external"');
    }
  }
  record('Conflicting archive revisions require explicit choice; restore preserves history and still binds If-Match');

  // A slow acknowledgement may only confirm its own sequence, never a newer edit.
  await page.reload();await page.waitForFunction(()=>window.ready);
  boards.set('race',{snapshot:original,revision:'"race0"'});
  await page.evaluate(()=>window.persistence.loadCanvasSnapshot('race'));
  holdLoad='race';
  await page.evaluate(async snapshot=>{await window.persistence.saveCanvasSnapshot('race',snapshot);window.raceFlush=window.archive.flushFileCanvasSnapshot('race');},draft);
  for(let attempt=0;!held.has('race')&&attempt<100;attempt++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.ok(held.has('race'));
  const latest={...draft,viewport:{...draft.viewport,scrollX:33}};
  await page.evaluate(snapshot=>window.persistence.saveCanvasSnapshot('race',snapshot),latest);
  const delayed=held.get('race');holdLoad=null;held.delete('race');
  await reply(delayed.route,{saved:true,revision:delayed.revision});
  await page.evaluate(()=>window.raceFlush);
  failBoards.add('race');
  await page.evaluate(async()=>{try{await window.archive.flushFileCanvasSnapshot('race');}catch{}});
  await page.reload();await page.waitForFunction(()=>window.ready);
  assert.deepEqual(await page.evaluate(()=>window.persistence.loadCanvasSnapshot('race')),latest);
  failBoards.delete('race');
  await page.evaluate(async snapshot=>{await window.persistence.saveCanvasSnapshot('race',snapshot);await window.archive.flushFileCanvasSnapshot('race');},latest);
  record('A late ACK advances the newer draft revision without discarding it or causing a false recovery conflict');

  // A cache from an older app has no acknowledgement metadata: never assume
  // that a differing raw snapshot was already committed.
  boards.set('legacy-draft',{snapshot:original,revision:'"legacy-base"'});
  let legacyChoices=await page.evaluate(async()=>{
    let asked=0;const snapshot=await window.persistence.loadCanvasSnapshot('legacy-draft',async()=>{asked++;return 'draft';});return {asked,snapshot};
  });
  assert.equal(legacyChoices.asked,1);assert.deepEqual(legacyChoices.snapshot,draft);
  boards.set('legacy-draft',{snapshot:draft,revision:'"lost-ack"'});
  assert.deepEqual(await page.evaluate(()=>window.persistence.loadCanvasSnapshot('legacy-draft')),draft);
  record('Legacy raw cache prompts before overwrite; identical archive bytes resolve a lost acknowledgement without a false conflict');
  boards.delete('legacy-draft');
  assert.equal(await page.evaluate(()=>window.persistence.loadCanvasSnapshot('legacy-draft')),null,'confirmed cache must not resurrect an authoritative archive reset');

  const readPair=lesson=>page.evaluate(async lesson=>{
    const db=await new Promise((resolve,reject)=>{
      const r=indexedDB.open('tafelraum-surface-lab');
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
    });
    const tx=db.transaction(['canvas-snapshots','canvas-snapshot-status']);
    const get=name=>new Promise((resolve,reject)=>{
      const r=tx.objectStore(name).get(lesson);
      r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(r.error);
    });
    const pair=await Promise.all([get('canvas-snapshots'),get('canvas-snapshot-status')]);
    db.close();
    return pair;
  },lesson);
  boards.set('upgrade',{snapshot:original,revision:'"v3"'});
  assert.deepEqual(await page.evaluate(()=>window.persistence.loadCanvasSnapshot('upgrade')),draft);
  assert.equal((await readPair('upgrade'))[0].sequence,'v3');
  const richer={...draft,clips:[{id:"area",number:1,x:1,y:2,width:200,height:100}],interactiveHtmlStates:{demo:{state:{answer:'Grüße 🖊️'}}}};
  await page.evaluate(snapshot=>window.persistence.cacheCanvasRecoveryDraft('upgrade',snapshot),richer);
  const [body,status]=await readPair('upgrade');
  assert.deepEqual(JSON.parse(body),richer);
  assert.ok(status.pending && status.preservePrevious && !('snapshot' in status));
  await page.reload();await page.waitForFunction(()=>window.ready);
  assert.deepEqual(await page.evaluate(()=>window.persistence.loadCanvasSnapshot('upgrade')),richer);
  const accesses=await page.evaluate(async snapshot=>{
    await window.persistence.saveCanvasSnapshot('upgrade',snapshot);
    const proto=IDBObjectStore.prototype, {get,put}=proto;
    const calls=[];
    for(const method of [get,put])proto[method.name]=function(...args){
      calls.push([method.name,this.name]);
      return method.apply(this,args);
    };
    try {await window.archive.flushFileCanvasSnapshot('upgrade');}
    finally {Object.assign(proto,{get,put});}
    return calls;
  },richer);
  assert.deepEqual(accesses,[['get','canvas-snapshot-status'],['put','canvas-snapshot-status']]);
  assert.equal(writes.filter(w=>w.lesson==='upgrade').at(-1).headers['x-tafelraum-recovery'],'1');
  assert.equal((await readPair('upgrade'))[1].pending,false);
  await page.evaluate(()=>window.persistence.clearCanvasSnapshot('upgrade'));
  assert.deepEqual(await readPair('upgrade'),[null,null]);
  record('v3 pending recovery survives lazy conversion and reload, confirmation touches status alone and clear removes both');

  // Mutate the caller's nested objects while IndexedDB is still pending.
  // The queued PUT must use exactly the string committed for that sequence.
  const sent=await page.evaluate(async snapshot=>{
    const id='prepared';
    await window.persistence.loadCanvasSnapshot(id);
    const put=IDBObjectStore.prototype.put,fetch=window.fetch,stringify=JSON.stringify;
    const observed={encodings:0};
    IDBObjectStore.prototype.put=function(...args){
      if(this.name==='canvas-snapshots' && args[1]===id)observed.local=args[0];
      return put.apply(this,args);
    };
    window.fetch=function(path,init){
      if(init?.method==='PUT' && String(path).endsWith('/prepared/board'))observed.remote=init.body;
      return fetch.call(this,path,init);
    };
    JSON.stringify=function(value,...args){
      if(value?.elements===snapshot.elements)observed.encodings++;
      return stringify.call(this,value,...args);
    };
    try {
      const saving=window.persistence.saveCanvasSnapshot(id,snapshot);
      snapshot.elements[0].x=468;
      snapshot.clips[0].x=12;
      snapshot.interactiveHtmlStates.demo.state.answer='edited';
      snapshot.viewport.zoom.value=2;
      await saving;
      await window.archive.flushFileCanvasSnapshot(id);
    } finally {
      IDBObjectStore.prototype.put=put;
      window.fetch=fetch;
      JSON.stringify=stringify;
    }
    await window.persistence.saveCanvasSnapshot(id,snapshot);
    await window.archive.flushFileCanvasSnapshot(id);
    return observed;
  },richer);
  assert.equal(sent.encodings,1);
  assert.equal(sent.local,sent.remote);
  assert.deepEqual(JSON.parse(sent.remote),richer);
  assert.deepEqual(await readPair('prepared').then(([body])=>JSON.parse(body)),boards.get('prepared').snapshot);
  assert.equal(boards.get('prepared').snapshot.elements[0].x,468);
  record('One encoding per draft reaches both stores even during edits, and the next save captures those edits');

  boards.set('atomic',{snapshot:original,revision:'"before"'});
  await page.evaluate(async snapshot=>{
    await window.persistence.loadCanvasSnapshot('atomic');
    await window.persistence.cacheCanvasRecoveryDraft('atomic',snapshot);
  },draft);
  const before=await readPair('atomic');
  await assert.rejects(page.evaluate(async snapshot=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      const request=put.apply(this,args);
      if(this.name==='canvas-snapshot-status')this.transaction.abort();
      return request;
    };
    try {await window.persistence.cacheCanvasRecoveryDraft('atomic',snapshot);}
    catch {throw Error('Draft transaction aborted');}
    finally {IDBObjectStore.prototype.put=put;}
  },latest),/Draft transaction aborted/);
  assert.deepEqual(await readPair('atomic'),before);
  const failSecondPut=recovery=>page.evaluate(async ({snapshot,recovery})=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      if(this.name==='canvas-snapshot-status')throw new DOMException('Storage full','QuotaExceededError');
      return put.apply(this,args);
    };
    try {
      if(recovery)await window.persistence.cacheCanvasRecoveryDraft('atomic',snapshot);
      else await window.persistence.saveCanvasSnapshot('atomic',snapshot);
      return 'saved';
    } catch(error){return error.name;}
    finally {IDBObjectStore.prototype.put=put;}
  },{snapshot:latest,recovery});
  assert.equal(await failSecondPut(true),'QuotaExceededError');
  assert.deepEqual(await readPair('atomic'),before);
  assert.equal(await failSecondPut(false),'saved');
  assert.deepEqual(boards.get('atomic').snapshot,latest);
  assert.deepEqual(await readPair('atomic'),before);
  await page.reload();await page.waitForFunction(()=>window.ready);
  await assert.rejects(page.evaluate(()=>window.persistence.loadCanvasSnapshot('atomic')),/ungespeicherter Entwurf/);
  assert.deepEqual(await page.evaluate(()=>window.persistence.loadCanvasSnapshot('atomic',async()=> 'archive')),latest);
  record('Second put failure rolls back both stores and archive fallback never rebases the older draft');

  await page.evaluate(async snapshot=>{
    await window.persistence.loadCanvasSnapshot('lost-status');
    await window.persistence.saveCanvasSnapshot('lost-status',snapshot);
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      if(this.name==='canvas-snapshot-status')throw Error('Missing local confirmation');
      return put.apply(this,args);
    };
    try {await window.archive.flushFileCanvasSnapshot('lost-status');}
    finally {IDBObjectStore.prototype.put=put;}
  },richer);
  assert.equal((await readPair('lost-status'))[1].pending,true);
  assert.deepEqual(boards.get('lost-status').snapshot,richer);
  await page.reload();await page.waitForFunction(()=>window.ready);
  assert.deepEqual(await page.evaluate(()=>window.persistence.loadCanvasSnapshot('lost-status')),richer);
  assert.equal((await readPair('lost-status'))[1].pending,false);
  assert.equal(writes.filter(w=>w.lesson==='lost-status').length,1);
  record('A failed local acknowledgement is reconciled on reload without repeating the archive write');

  await page.evaluate(async snapshot=>{
    for (const id of ['damaged','missing-status','missing-body']) {
      await window.persistence.cacheCanvasRecoveryDraft(id,snapshot);
    }
    const db=await new Promise(resolve=>{
      const r=indexedDB.open('tafelraum-surface-lab');r.onsuccess=()=>resolve(r.result);
    });
    const tx=db.transaction(['canvas-snapshots','canvas-snapshot-status'],'readwrite');
    tx.objectStore('canvas-snapshots').put('{','damaged');
    tx.objectStore('canvas-snapshots').delete('missing-body');
    tx.objectStore('canvas-snapshot-status').delete('missing-status');
    await new Promise(resolve=>{tx.oncomplete=resolve;});
    db.close();
  },draft);
  for (const id of ['damaged','missing-status','missing-body']) {
    boards.set(id,{snapshot:original,revision:'"ok"'});
    const pair=await readPair(id);
    await assert.rejects(page.evaluate(id=>window.persistence.loadCanvasSnapshot(id),id),/beschädigt/);
    assert.deepEqual(await readPair(id),pair);
  }
  record('An unreadable local draft blocks archive adoption without replacing its bytes');

  for (const prior of ['empty','clean','pending','missing-board']) {
    const id='opening-'+prior;
    if (prior!=='missing-board') boards.set(id,{snapshot:original,revision:'"opening"'});
    await assert.rejects(page.evaluate(async ({id,prior,draft,latest})=>{
      if (prior!=='empty') await window.persistence.loadCanvasSnapshot(id);
      if (prior==='pending') await window.persistence.cacheCanvasRecoveryDraft(id,draft);
      const opening=window.persistence.beginSnapshotRead(id);
      await opening.local;
      await window.persistence.cacheCanvasRecoveryDraft(id,latest);
      await window.persistence.loadCanvasSnapshot(id,undefined,undefined,opening);
    },{id,prior,draft,latest}),/zwischenzeitlich geändert/,prior);
    const [body,status]=await readPair(id);
    assert.deepEqual(JSON.parse(body),latest);
    assert.equal(status.pending,true);
  }
  record('A stale opening cannot replace or skip a newer draft, even with a clean replica or an absent board');

  for (const choice of ['draft','archive']) {
    const id='stale-choice-'+choice;
    boards.set(id,{snapshot:original,revision:'"initial"'});
    await page.evaluate(async ({id,draft})=>{
      await window.persistence.loadCanvasSnapshot(id);
      await window.persistence.cacheCanvasRecoveryDraft(id,draft);
    },{id,draft});
    boards.set(id,{snapshot:original,revision:'"external"'});
    await assert.rejects(page.evaluate(({id,latest,choice})=>window.persistence.loadCanvasSnapshot(id,async()=>{
      await window.persistence.cacheCanvasRecoveryDraft(id,latest);
      return choice;
    }),{id,latest,choice}),/zwischenzeitlich geändert/,choice);
    assert.deepEqual(JSON.parse((await readPair(id))[0]),latest);
    await page.evaluate(({id,latest})=>window.persistence.cacheCanvasRecoveryDraft(id,latest),{id,latest});
    assert.equal((await readPair(id))[1].preservePrevious,false,'A stale choice must not arm a future recovery write');
  }
  record('A draft changed while the recovery choice was pending invalidates either choice');

  // The editor catches a rejected initialData promise and emits a normal
  // onChange for an empty scene. That scene must never become a save source.
  const failedOpen='failed-open';
  boards.set(failedOpen,{snapshot:original,revision:'"initial"'});
  await page.evaluate(async ({id,draft})=>{
    await window.persistence.loadCanvasSnapshot(id);
    await window.persistence.cacheCanvasRecoveryDraft(id,draft);
  },{id:failedOpen,draft});
  boards.set(failedOpen,{snapshot:original,revision:'"external"'});
  await page.evaluate(id=>window.mountCanvas(id),failedOpen);
  await page.getByRole('heading',{name:'Welche Fassung öffnen?'}).waitFor();
  await page.evaluate(({id,latest})=>window.persistence.cacheCanvasRecoveryDraft(id,latest),{id:failedOpen,latest});
  const beforeFailure=await readPair(failedOpen);
  await page.getByRole('button',{name:'Entwurf wiederherstellen',exact:true}).click();
  await page.waitForFunction(()=>window.port && window.api && !window.api.getAppState().isLoading);
  const failedScene=await page.evaluate(()=>({
    error:window.api.getAppState().errorMessage,ready:window.port.initialScene.ready,
    busy:window.port.inspectAgentCanvas().busy,pending:window.port.inspectAgentCanvas().persistence.pending,
  }));
  assert.match(failedScene.error,/zwischenzeitlich geändert/);
  assert.equal(failedScene.ready,false);
  assert.equal(failedScene.pending,false);
  assert.equal(failedScene.busy,true);
  await assert.rejects(page.evaluate(()=>window.port.flushPersistence()),/noch nicht geladen/);
  await assert.rejects(page.evaluate(()=>window.port.cacheRecoveryDraft()),/noch nicht geladen/);
  await page.evaluate(()=>window.unmountCanvas());
  assert.deepEqual(await readPair(failedOpen),beforeFailure);
  await page.evaluate(id=>window.archive.flushFileCanvasSnapshot(id),failedOpen);
  assert.equal(writes.some(write=>write.lesson===failedOpen),false);
  record('A failed initial load cannot autosave, flush or cache an empty scene, including on unmount');

  boards.set('rewind',{snapshot:original,revision:'"rewind"'});
  await page.evaluate(async ({original,draft})=>{
    await window.persistence.loadCanvasSnapshot('rewind');
    await Promise.all([window.persistence.saveCanvasSnapshot('rewind',draft),
      window.persistence.saveCanvasSnapshot('rewind',original)]);
    await window.archive.flushFileCanvasSnapshot('rewind');
  },{original,draft});
  assert.deepEqual(boards.get('rewind').snapshot,original);
  assert.deepEqual(JSON.parse((await readPair('rewind'))[0]),original);
  assert.equal((await readPair('rewind'))[1].pending,false);
  record('A return to the initial board supersedes a draft still entering IndexedDB');

  const broken=await browser.newPage();
  broken.on('pageerror',error=>errors.push(error.message));
  await broken.route('**/api/archive/**',archiveRoute);
  await broken.addInitScript(()=>{IDBFactory.prototype.open=function(){throw new DOMException('Unavailable cache','QuotaExceededError');};});
  await broken.goto(origin+'/regression.html');await broken.waitForFunction(()=>window.ready);
  boards.set('no-cache',{snapshot:original,revision:'"cache0"'});
  assert.deepEqual(await broken.evaluate(()=>window.persistence.loadCanvasSnapshot('no-cache')),original);
  await broken.evaluate(async({draft,asset})=>{await window.persistence.saveCanvasFiles('no-cache',[asset]);await window.persistence.saveCanvasSnapshot('no-cache',draft);},{draft,asset});
  assert.deepEqual(boards.get('no-cache').snapshot,draft);
  assert.deepEqual(await broken.evaluate(()=>window.persistence.loadCanvasFiles('no-cache',['regression-image'])),{[asset.id]:asset});
  failBoards.add('no-cache');
  assert.equal(await broken.evaluate(async snapshot=>{try{await window.persistence.saveCanvasSnapshot('no-cache',snapshot);return false;}catch{return true;}},latest),true);
  assert.equal(await broken.evaluate(()=>window.archive.fileCanvasSaveStatus('no-cache').state),'error');
  assert.deepEqual(writes.at(-1).snapshot, {viewport:latest.viewport});
  assert.deepEqual(boards.get('no-cache').snapshot,draft);
  failBoards.delete('no-cache');
  await broken.evaluate(() => window.archive.flushFileCanvasSnapshot('no-cache'));
  assert.deepEqual(boards.get('no-cache').snapshot, latest);
  await broken.evaluate(async()=>{await window.persistence.clearCanvasSnapshot('no-cache');await window.persistence.clearCanvasFiles('no-cache');});
  assert.equal(boards.has('no-cache'),false);assert.equal(archiveAssets.has('no-cache'),false);
  await broken.close();
  record('Unavailable IndexedDB does not block archive load, image save or confirmed board writes; double failure rejects visibly');
  assert.deepEqual(errors,[]);
  await writeFile(path.join(output,'verification.json'),JSON.stringify({checks,errors},null,2)+'\n');
} finally {
  await browser?.close();
  await server.close();
  await rm(cacheDir,{recursive:true,force:true});
}
