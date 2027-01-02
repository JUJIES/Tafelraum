import distribution from '../prototypes/surface-shell-a-b/distribution.json' with {type:'json'};
// Isolated archive and provider. No private configuration, service, login or live data.
import {localExcalidrawFonts} from '../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts';
import assert from 'node:assert/strict';
import {createTeachingClient} from './tafelraum-unterricht.mjs';
import {createRequire} from 'node:module';
import {mkdir,mkdtemp,readdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';
import {createArchiveMiddleware} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {canvasAgentPlugin,teachingAgentPlugin} from '../prototypes/surface-shell-a-b/canvas-agent-server.mjs';
const repository=fileURLToPath(new URL('../',import.meta.url));
const app=path.join(repository,'prototypes/surface-shell-a-b');
const require=createRequire(path.join(app,'package.json'));
const {createServer}=await import(require.resolve('vite'));
const {default:react}=await import(require.resolve('@vitejs/plugin-react'));
const {chromium,webkit}=require('playwright');
const temporary=await mkdtemp(path.join(tmpdir(),'tafelraum-hardening-'));
const archiveRoot=path.join(temporary,'archive');
const output=path.join(repository,'output/app-hardening-regression');
await mkdir(output,{recursive:true});
await initializeEmptyArchive(archiveRoot);
function installDesktopBridge() {
  window.isTauri=true;window.handlers={};window.ack=[];
  window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:()=>{}};
  window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'main'},currentWebview:{label:'main'}},
    transformCallback:fn=>fn,invoke:async(cmd,args)=>{
      if(cmd==='plugin:event|listen'){window.handlers[args.event]=args.handler;return 1;}
      if(cmd==='plugin:window|inner_size')return {width:innerWidth*devicePixelRatio,height:innerHeight*devicePixelRatio};
      if(cmd==='plugin:window|scale_factor')return devicePixelRatio;
      if(cmd==='confirm_desktop_persistence')window.ack.push(args);
    }};
}
const guardHtml=`<!doctype html><html><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import {DesktopPersistenceGuard} from '/src/DesktopPersistenceGuard.tsx';import '/src/styles.css';
window.flushStarted=false;
createRoot(document.getElementById('root')).render(React.createElement(React.Fragment,null,
 React.createElement('input',{'aria-label':'Draft'}),React.createElement(DesktopPersistenceGuard,{
 draftsSaved:()=>new Promise(resolve=>window.finishDrafts=()=>resolve(true)),
 flush:async()=>{
 window.focusDuringFlush=document.activeElement?.tagName;window.flushStarted=true;await new Promise((resolve,reject)=>window.finishFlush=ok=>ok?resolve():reject(Error('Synthetic disk failure')));
}})));
</script></body></html>`;
const server=await createServer({configFile:false,root:app,cacheDir:path.join(temporary,'vite'),
 define:{__TAFELRAUM_VERSION__:JSON.stringify('hardening-test')},server:{host:'127.0.0.1',port:0,hmr:false},
 plugins:[react(),localExcalidrawFonts(),canvasAgentPlugin(),teachingAgentPlugin(),{name:'isolated-hardening',configureServer(vite){
  vite.middlewares.use((req,res,next)=>{
   if(req.url==='/guard.html'){void vite.transformIndexHtml(req.url,guardHtml).then(body=>{res.setHeader('Content-Type','text/html');res.end(body);});return;}
   if(req.url?.startsWith('/api/')&&!req.url.startsWith('/api/archive')){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({configured:false,supported:false}));return;}
   next();
  });
  vite.middlewares.use(createArchiveMiddleware(archiveRoot));
 }}]});

async function checkFailedOpening(page, origin) {
  const archivePath=path.join(archiveRoot,'archive.json');
  const archive=JSON.parse(await readFile(archivePath,'utf8'));
  const [source]=archive.catalog.lessons;
  source.title='Quelle';
  const target={...source,id:'lesson-retry',title:'Leseprüfung'};
  archive.catalog.lessons.push(target);
  archive.catalog.lessonOrderBySeriesId['series-start'].push(target.id);
  await writeFile(archivePath,JSON.stringify(archive));
  await page.addInitScript(installDesktopBridge);
  const boardUrl=origin+'/api/archive/lessons/'+target.id+'/board';
  let fail=true;
  const writes=[];
  await page.route(boardUrl,route=>{
    if(route.request().method()!=='GET')writes.push(route.request().method());
    else if(fail)return route.fulfill({status:500,json:{error:'Simulated read failure /'+'a'.repeat(160)}});
    return route.continue();
  });
  await page.goto(origin+'/?dev=1');
  const toggle=page.locator('button[aria-controls="archive-navigation"]:not([inert])');
  if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
  const open=lesson=>page.locator('.lesson-link').filter({hasText:lesson.title}).click();
  const retry=page.getByRole('button',{name:'Erneut versuchen',exact:true});
  await open(target);
  await retry.waitFor();
  assert.equal(await page.locator('.canvas-engine').count(),0);
  const ack=await page.evaluate(async()=>{
    await window.handlers['tafelraum-flush-before-exit']({payload:88});
    window.handlers['tafelraum-exit-released']({});
    return window.ack;
  });
  assert.deepEqual(ack,[{id:88,saved:true}]);
  await open(source);
  await page.getByRole('heading',{name:source.title,exact:true}).waitFor();
  await open(target);
  await retry.waitFor();
  assert.deepEqual(writes,[],'A failed scene must never write an empty board');
  fail=false;
  const size=page.viewportSize();
  await page.setViewportSize({width:960,height:640});
  const failure=page.getByRole('dialog',{name:'Die Tafel konnte nicht geöffnet werden.'});
  assert.ok(await failure.evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth),'Wrap long paths in the board pane');
  const read=page.waitForResponse(response=>response.url()===boardUrl);
  await retry.click();
  await read;
  await page.setViewportSize(size);
  await page.getByRole('button',{name:'Stift',exact:true}).click();
  await page.mouse.move(650,470);await page.mouse.down();
  await page.mouse.move(820,470,{steps:10});await page.mouse.up();
  await open(source);
  await page.getByRole('heading',{name:source.title,exact:true}).waitFor();
  const saved=await page.request.get(boardUrl);
  assert.ok(saved.ok());
  assert.equal((await saved.json()).elements.filter(e=>e.type==='freedraw').length,1);
}

async function checkCatalogTitles(page, origin, engine) {
  const archivePath = path.join(archiveRoot, 'archive.json');
  const readArchive = async () => JSON.parse(await readFile(archivePath, 'utf8'));
  const archive = await readArchive();
  const [active] = archive.catalog.lessons;
  active.title = 'Neuer Archivtitel';
  const inactive = {...active, id:'lesson-confirmed', title:'Zweiter Archivtitel'};
  const confirmedDemo = {...active, id:'english-means-2026-08-27', title:'Private and public transport'};
  archive.catalog.lessons.push(inactive, confirmedDemo);
  await writeFile(archivePath, JSON.stringify(archive));

  const legacyDemo = {...active, id:'means-of-transport', title:'Alter Demotitel'};
  const legacyOther = {...active, id:'lesson-browser-only', title:'Alter Browserkatalogtitel'};
  const legacyKeys = {
    'surface-lab-lesson-title:lesson-start': 'Veralteter separater Titel',
    'surface-lab-lesson-title:lesson-confirmed': 'Veralteter zweiter Titel',
    'surface-lab-lesson-title:english-means-2026-08-27': 'Alter separater Titel zur Demo-ID',
    'surface-lab-lesson-title:english-means-2026-08-31-plan': 'Eigener Titel der Browser-Startstunde',
    'surface-lab-lesson-title': 'Eigener alter Demotitel',
    'surface-lab-lesson-title:lesson-browser-only': 'Eigener alter Browsertitel',
  };
  await page.addInitScript(({catalog, legacyKeys}) => {
    if (sessionStorage.getItem('synthetic-catalog-seeded')) return;
    sessionStorage.setItem('synthetic-catalog-seeded', 'true');
    for (const [key, title] of Object.entries(legacyKeys)) localStorage.setItem(key, title);
    localStorage.setItem('surface-lab-active-lesson', 'lesson-start');
    localStorage.setItem('surface-lab-local-lesson-catalog-v1', JSON.stringify(catalog));
  }, {catalog:{...archive.catalog, lessons:[{...active, title:'Veralteter Katalogtitel'}, inactive, legacyDemo, legacyOther]}, legacyKeys});

  const dirtyKey = 'surface-lab-local-archive-dirty-v1';
  const catalogPut = response => response.url() === origin + '/api/archive' && response.request().method() === 'PUT';
  const topbarTitle = page.locator('.topbar-lesson-title');
  const lessonRow = title => page.getByRole('button', {name:title, exact:true});
  const readSavedTitles = async () => Object.fromEntries((await readArchive()).catalog.lessons.map(({id, title}) => [id, title]));
  const openAndSave = async navigate => {
    const saved = page.waitForResponse(catalogPut);
    await navigate();
    assert.equal((await saved).status(), 200);
    return readSavedTitles();
  };
  const expectTitles = async (activeTitle, inactiveTitle) => {
    await page.getByRole('heading', {name:activeTitle, exact:true}).waitFor();
    assert.equal(await topbarTitle.textContent(), activeTitle);
    for (const title of [activeTitle, inactiveTitle, confirmedDemo.title, legacyKeys['surface-lab-lesson-title'], legacyKeys['surface-lab-lesson-title:lesson-browser-only']]) {
      await lessonRow(title).waitFor();
    }
  };
  const expected = {
    [active.id]: active.title,
    [inactive.id]: inactive.title,
    [confirmedDemo.id]: confirmedDemo.title,
    [legacyDemo.id]: legacyKeys['surface-lab-lesson-title'],
    [legacyOther.id]: legacyKeys['surface-lab-lesson-title:lesson-browser-only'],
  };

  const releaseProfile = Promise.withResolvers();
  const holdProfile = async route => {
    if (route.request().method() === 'GET') await releaseProfile.promise;
    await route.continue();
  };
  await page.route('**/api/archive', holdProfile);
  const firstSave = await openAndSave(async () => {
    try {
      await page.goto(origin);
      await page.getByRole('heading', {name:legacyKeys['surface-lab-lesson-title:english-means-2026-08-31-plan'], exact:true}).waitFor();
    } finally {
      releaseProfile.resolve();
    }
  });
  await page.unroute('**/api/archive', holdProfile);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), dirtyKey), null);
  assert.deepEqual(firstSave, expected, `${engine}: startup must keep the confirmed titles in archive.json`);
  await expectTitles(active.title, inactive.title);
  // Simulate restoring a snapshot from before another confirmed lesson.
  await page.evaluate(() => {
    const key = 'surface-lab-local-lesson-catalog-v1';
    const cache = JSON.parse(localStorage.getItem(key));
    cache.lessons.push({...cache.lessons[0], id:'later-only', title:'Later only'});
    localStorage.setItem(key, JSON.stringify(cache));
  });
  const cleanReload = async () => {
    const writes = [];
    const observe = response => { if (catalogPut(response)) writes.push(response.status()); };
    page.on('response', observe);
    await page.reload();
    await page.waitForFunction(() => !localStorage.getItem('surface-lab-local-lesson-catalog-v1').includes('later-only'));
    await page.locator('.canvas-engine canvas.interactive').first().waitFor({state:'attached'});
    page.off('response', observe);
    assert.deepEqual(writes, [], 'clean cache must not write back into the restored archive');
    return readSavedTitles();
  };
  assert.deepEqual(await cleanReload(), expected, `${engine}: reload must keep confirmed and migrated titles`);
  await expectTitles(active.title, inactive.title);

  const draftTitle = 'Unbestätigter neuer Unterrichtstitel';
  await page.route('**/api/archive', route => route.request().method() === 'PUT'
    ? route.fulfill({status:503, contentType:'application/json', body:'{"error":"Synthetic archive failure"}'})
    : route.continue());
  const rejected = page.waitForResponse(catalogPut);
  await lessonRow(active.title).click({button:'right'});
  await page.getByRole('menuitem', {name:'Umbenennen', exact:true}).click();
  const input = page.getByRole('textbox', {name:'Unterricht umbenennen', exact:true});
  await input.fill(draftTitle);
  await input.press('Enter');
  assert.equal((await rejected).status(), 503);
  assert.deepEqual(await readSavedTitles(), expected, 'a rejected rename must leave the archive untouched');
  assert.ok(await page.evaluate(key => localStorage.getItem(key), dirtyKey), 'the rename must leave a pending catalog');
  await expectTitles(draftTitle, inactive.title);
  await page.unroute('**/api/archive');
  page.on('dialog', dialog => dialog.accept());

  // A new window shares the browser cache but cannot claim the live window's draft.
  const pending = await page.evaluate(key => localStorage.getItem(key), dirtyKey);
  const peer = await page.context().newPage();
  try {
    await peer.goto(origin);
    await peer.getByRole('heading', {name:active.title, exact:true}).waitFor();
    await peer.getByRole('button', {name:confirmedDemo.title, exact:true}).click({button:'right'});
    await peer.getByRole('menuitem', {name:'Umbenennen', exact:true}).click();
    const peerInput = peer.getByRole('textbox', {name:'Unterricht umbenennen', exact:true});
    const peerTitle = 'Im zweiten Fenster gespeichert';
    await peerInput.fill(peerTitle);
    const saved = peer.waitForResponse(catalogPut);
    await peerInput.press('Enter');
    assert.equal((await saved).status(), 200);
    await peer.evaluate(async () => (await import('/src/archive-file-persistence.ts')).waitForCatalogWrites());
    confirmedDemo.title = peerTitle;
    expected[confirmedDemo.id] = peerTitle;
    assert.deepEqual(await readSavedTitles(), expected, 'only the peer rename may reach the archive');
    assert.equal(await peer.evaluate(key => localStorage.getItem(key), dirtyKey), pending,
      'saving in the peer must preserve the original draft unchanged');
  } finally {
    await peer.close();
  }

  // Another view confirms a different lesson title while our rename is pending.
  const concurrent = (await readArchive()).catalog;
  const remoteTitle = 'In der zweiten Ansicht bestätigt';
  concurrent.lessons.find(lesson => lesson.id === inactive.id).title = remoteTitle;
  assert.ok((await page.request.put(origin + '/api/archive', {data: {catalog: concurrent}})).ok());
  expected[inactive.id] = remoteTitle;
  expected[active.id] = draftTitle;
  assert.deepEqual(await openAndSave(() => page.reload()), expected, `${engine}: retry must save the pending catalog title`);
  await expectTitles(draftTitle, remoteTitle);
  await page.waitForFunction(key => localStorage.getItem(key) === null, dirtyKey);
  assert.deepEqual(await cleanReload(), expected, `${engine}: confirmed rename must survive another reload`);
  await expectTitles(draftTitle, remoteTitle);
  assert.deepEqual(await page.evaluate(keys => Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])), Object.keys(legacyKeys)),
    legacyKeys, 'startup and modern renames must leave historical title keys untouched');

  // A second tab already mounted with the old cache before the failed rename.
  const second = await page.context().newPage();
  const release = Promise.withResolvers();
  await second.route('**/api/archive', async route => {
    if (route.request().method() === 'GET') await release.promise;
    await route.continue();
  });
  const latest = 'Entwurf während des zweiten Starts';
  try {
    await Promise.all([second.waitForRequest(origin + '/api/archive'), second.goto(origin)]);
    await page.route('**/api/archive', route => route.fulfill({status:503, json:{error:'Synthetic archive failure'}}), {times:1});
    const failed = page.waitForResponse(catalogPut);
    await lessonRow(draftTitle).click({button:'right'});
    await page.getByRole('menuitem', {name:'Umbenennen', exact:true}).click();
    await input.fill(latest);
    await input.press('Enter');
    assert.equal((await failed).status(), 503);
    const pending = await page.evaluate(key => localStorage.getItem(key), dirtyKey);
    assert.ok(pending);
    release.resolve();
    await second.getByRole('heading', {name:draftTitle, exact:true}).waitFor();
    assert.equal(await second.evaluate(key => localStorage.getItem(key), dirtyKey), pending,
      'delayed startup must leave the live owner’s draft intact');
    assert.deepEqual(await readSavedTitles(), expected);
    await page.unroute('**/api/archive');
    expected[active.id] = latest;
    assert.deepEqual(await openAndSave(() => page.reload()), expected, 'the owner must recover its draft');
    await expectTitles(latest, remoteTitle);
    await page.waitForFunction(key => localStorage.getItem(key) === null, dirtyKey);
  } finally {
    release.resolve();
    await second.close();
  }
}

const checks=[],errors=[],outbound=[];
let browser;
try{
 await server.listen();const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
 for(const [name,engine] of [['chromium',chromium],['webkit',webkit]]){
  await rm(archiveRoot,{recursive:true,force:true});await initializeEmptyArchive(archiveRoot);
  browser=await engine.launch({headless:true});const context=await browser.newContext({viewport:{width:1440,height:1000}});
  await context.route('**/*',route=>{
   const url=route.request().url();if(url.startsWith(origin)||url.startsWith('data:')||url.startsWith('blob:'))return route.continue();
   outbound.push({engine:name,url});
   if(url.startsWith('https://lerndeck.jujies.app/teacher'))return route.fulfill({contentType:'text/html',body:`<body style="font:20px system-ui;background:#fff;color:#222"><h1>Synthetic Lerndeck</h1><script>parent.postMessage({type:'tafelraum:app-ready',appId:'lerndeck'},'*')</script></body>`});
   return route.abort();
  });
  const personalApiRequests=[];
  context.on('page',page=>page.on('websocket',socket=>{
   if(socket.url().includes('/api/live/'))personalApiRequests.push(socket.url());
  }));
  context.on('request',request=>{
   if(/\/api\/(?:live\/|settings\/sentence-check)/.test(request.url()))personalApiRequests.push(request.url());
  });
  const page=await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror',error=>errors.push({engine:name,error:error.message}));
  // A previous version may have left a host session. Room must not read or erase it.
  await page.addInitScript(()=>{
   const key='tafelraum.live-canvas.host.v1';
   for (const method of ['getItem','setItem','removeItem']) {
    const original=Storage.prototype[method];
    Storage.prototype[method]=function(name,...args) {
     if(name===key) window.observedLiveStorage=true;
     return original.call(this,name,...args);
    };
   }
  });
  await page.goto(origin+'/?dev=1');
  await page.getByRole('button',{name:'Widgets',exact:true}).waitFor();
  const materialButton=page.getByRole('button',{name:'Material hinzufügen',exact:true});
  const settingsButton=page.getByRole('button',{name:'Einstellungen',exact:true});
  const switchTheme=async light=>{
   await settingsButton.click();
   await page.getByRole('switch',{name:light?'Helles Design aktivieren':'Dunkles Design aktivieren',exact:true}).click();
   await settingsButton.click();
  };
  for(const theme of ['light','dark']){
   if(theme==='dark')await switchTheme(false);
   await materialButton.click();
   await page.getByRole('button',{name:'Link hinzufügen',exact:true}).click();
   const input=page.getByRole('textbox',{name:'Link einfügen',exact:true});
   await input.fill('https://example.org/arbeitsblatt');
   await input.press('End');
   const contrast=await input.evaluate(element=>{
    const luminance=color=>color.match(/[0-9.]+/g).slice(0,3).map(Number).map(value=>{
     const channel=value/255;
     return channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4;
    }).reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
    const foreground=luminance(getComputedStyle(element).color);
    const background=luminance(getComputedStyle(element.parentElement).backgroundColor);
    return (Math.max(foreground,background)+.05)/(Math.min(foreground,background)+.05);
   });
   assert.ok(contrast>=4.5,`${theme} link input contrast: ${contrast}`);
   await page.locator('.lesson-material-link-form').screenshot({path:path.join(output,name+'-link-input-'+theme+'.png')});
   checks.push(name+': '+theme+' unselected link text contrast '+contrast.toFixed(2)+':1');
   await page.getByRole('button',{name:'Linkeingabe schließen',exact:true}).click();
   await materialButton.click();
  }
  await switchTheme(true);
  assert.ok(await page.getByRole('button',{name:'Raumansicht starten',exact:true}).isEnabled());
  assert.equal(await page.getByRole('button',{name:'Präsentieren',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:/Remote Canvas|Room Canvas|Link kopieren|QR-Code/}).count(),0);
  checks.push(name+': presentation starts Room directly without an output selector or invitations');
  assert.deepEqual(outbound.filter(entry=>entry.engine===name),[],'empty canvas must not contact providers');
  if(distribution.embeddedApps.length){
  const appSaved=page.waitForResponse(response=>response.url().endsWith('/lesson-start/board')&&response.request().method()==='PUT'&&response.status()===200).then(()=>true,error=>error.message);
  await page.getByRole('button',{name:'Apps',exact:true}).click();
  await page.getByRole('menuitem',{name:'Lerndeck auf der Fläche öffnen',exact:true}).click();
  await page.frameLocator('.is-embedded-app iframe').getByText('Synthetic Lerndeck').waitFor();
  await page.waitForFunction(()=>!document.querySelector('.is-embedded-app .is-overlay'));
  assert.equal(await appSaved,true);
  // A previous opt-out must not keep the removed preference alive.
  await page.evaluate(()=>localStorage.setItem('tafelraum-lerndeck-connected-v1','false'));
  page.on('dialog',dialog=>dialog.accept());
  await page.reload();
  await page.frameLocator('.is-embedded-app iframe').getByText('Synthetic Lerndeck').waitFor();
  assert.equal(await page.locator('.is-embedded-app').count(),1,'reload preserves the saved carrier');
  await page.getByRole('button',{name:'Einstellungen',exact:true}).click();
  assert.equal(await page.getByRole('switch',{name:'Lerndeck verbinden',exact:true}).count(),0);
  await page.screenshot({path:path.join(output,name+'-settings.png'),animations:'disabled'});
  checks.push(name+': Lerndeck loads on placement and restored references without a connection switch or old preference gate');

  }else{
   assert.equal(await page.getByRole('button',{name:'Apps',exact:true}).count(),0);
   await page.getByRole('button',{name:'Einstellungen',exact:true}).click();
   await page.getByRole('group',{name:'Einstellungen',exact:true}).waitFor();
   assert.equal(await page.getByText('Medien-API',{exact:true}).count(),0);
   assert.equal(await page.getByRole('switch',{name:'Lerndeck verbinden',exact:true}).count(),0);
   await page.screenshot({path:path.join(output,name+'-public-settings.png'),animations:'disabled'});
   await page.getByRole('switch',{name:'Dunkles Design aktivieren',exact:true}).click();
   await page.getByRole('switch',{name:'Helles Design aktivieren',exact:true}).waitFor();
   await page.screenshot({path:path.join(output,name+'-public-settings-dark.png'),animations:'disabled'});
   await page.getByRole('switch',{name:'Helles Design aktivieren',exact:true}).click();
   await page.getByRole('button',{name:'Einstellungen',exact:true}).click();
   const saved=page.waitForResponse(r=>r.url().endsWith('/lesson-start/board')&&r.request().method()==='PUT'&&r.status()===200);
   await page.getByRole('button',{name:'Stift',exact:true}).click();
   await page.mouse.move(600,400);await page.mouse.down();await page.mouse.move(700,450,{steps:12});await page.mouse.up();await saved;
   assert.equal(outbound.filter(entry=>entry.engine===name).length,0);
   await page.getByRole('button',{name:'Einstellungen',exact:true}).click();
   await page.getByRole('button',{name:'Über Tafelraum',exact:true}).click();
   await page.getByRole('dialog',{name:'Über Tafelraum',exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Nach Updates suchen',exact:true}).count(),0);
   await page.getByRole('dialog',{name:'Über Tafelraum',exact:true}).getByRole('button',{name:'Schließen',exact:true}).click();
   const popup=page.waitForEvent('popup');
   await page.getByRole('button',{name:'Raumansicht starten',exact:true}).click();
   const room=await popup;
   await room.getByText('Gleich geht’s weiter',{exact:true}).waitFor();
   assert.equal(await room.locator('canvas').count(),0);
   await page.getByRole('button',{name:/^Room Canvas,/}).click();
   await page.getByRole('region',{name:'Präsentieren',exact:true})
     .getByRole('button',{name:'Tafelfläche live zeigen',exact:true}).click();
   await room.locator('canvas').first().waitFor();
   await page.getByRole('button',{name:'Fenster anzeigen',exact:true}).waitFor();
   await room.screenshot({path:path.join(output,name+'-public-room.png')});
   const closed=room.waitForEvent('close');
   await page.getByRole('button',{name:'Beenden',exact:true}).click();
   await closed;
   assert.equal(await page.evaluate(()=>Boolean(window.observedLiveStorage)),false);
   assert.deepEqual(personalApiRequests,[],'Public UI and Room must never ask for personal services');
   checks.push(name+': public settings in light/dark, version without updater, confirmed save and actual Room window');
  }

  // Exercise the actual StrictMode Canvas initial-data path, not only the dialog.
  await page.goto(origin+'/guard.html');
  await page.evaluate(async()=>{
    const snapshot=await (await fetch('/api/archive/lessons/lesson-start/board')).json();
    snapshot.viewport.scrollX+=75;
    const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('tafelraum-surface-lab');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
    await new Promise((resolve,reject)=>{const tx=db.transaction(['canvas-snapshots','canvas-snapshot-status'],'readwrite');tx.objectStore('canvas-snapshot-status').delete('lesson-start');tx.objectStore('canvas-snapshots').put(snapshot,'lesson-start');tx.oncomplete=resolve;tx.onerror=reject;});db.close();
  });
  await page.goto(origin+'/?dev=1');
  await page.getByRole('heading',{name:'Welche Fassung öffnen?',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.activeElement?.id),'canvas-recovery-title','opening the dialog must not focus the discard action');
  await page.screenshot({path:path.join(output,name+'-real-canvas-recovery.png')});
  await page.getByRole('button',{name:'Entwurf wiederherstellen',exact:true}).click();
  await page.getByRole('button',{name:'Material hinzufügen',exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Welche Fassung öffnen?',exact:true}).isVisible(),false);
  checks.push(name+': actual StrictMode Canvas recovery resolves once and loads the saved elements');

  // Keep the old tool and its palette together until the next click commits.
  const markerTool=page.getByRole('button',{name:'Marker',exact:true});
  const selectionTool=page.getByRole('button',{name:'Auswahl',exact:true});
  await markerTool.click();
  await selectionTool.hover();
  await page.mouse.down();
  assert.equal(await markerTool.getAttribute('aria-expanded'),'true');
  await page.mouse.up();
  assert.equal(await selectionTool.getAttribute('aria-pressed'),'true');
  assert.equal(await markerTool.getAttribute('aria-expanded'),'false');
  await markerTool.click();
  await page.keyboard.press('Escape');
  assert.equal(await markerTool.getAttribute('aria-expanded'),'false');
  assert.equal(await markerTool.getAttribute('aria-pressed'),'true');

  // A second writer changes the board after this teacher loaded its revision.
  const otherRead=await page.request.get(origin+'/api/archive/lessons/lesson-start/board');
  const otherBoard=await otherRead.json();otherBoard.viewport.scrollX+=133;
  const oldInkIds=otherBoard.elements.map(element=>element.id);
  const otherWrite=await page.request.put(origin+'/api/archive/lessons/lesson-start/board',{
   headers:{'If-Match':otherRead.headers().etag},data:otherBoard});
  assert.equal(otherWrite.status(),200);
  const rejected=page.waitForResponse(response=>response.url().endsWith('/lesson-start/board')&&response.request().method()==='PUT'&&response.status()===409);
  await page.getByRole('button',{name:'Stift',exact:true}).click();
  // Use an explicit colour; neutral ink deliberately follows the theme on load.
  await page.getByRole('option',{name:'Stift: Tafelblau',exact:true}).click();
  const canvas=await page.locator('.excalidraw canvas').first().boundingBox();
  await page.mouse.move(canvas.x+500,canvas.y+350);await page.mouse.down();
  await page.mouse.move(canvas.x+550,canvas.y+400,{steps:8});await page.mouse.up();
  await rejected;
  await page.getByRole('button',{name:'Konflikt lösen',exact:true}).waitFor();
  // A 409 can belong to a queued save from before this gesture. Wait for this
  // stroke, identified against the previous board, in the durable draft.
  const readDraft=()=>page.evaluate(async oldIds=>{
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('tafelraum-surface-lab');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   const tx=db.transaction(['canvas-snapshots','canvas-snapshot-status']);
   const read=name=>new Promise((resolve,reject)=>{const r=tx.objectStore(name).get('lesson-start');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   const [body,status]=await Promise.all([read('canvas-snapshots'),read('canvas-snapshot-status')]);db.close();
   const record=status && {...status,snapshot:JSON.parse(body)};
   return record?.pending && record.snapshot.elements.some(element=>
    element.type==='freedraw' && !element.isDeleted && !oldIds.includes(element.id) &&
    element.customData?.penGeometryVersion===3 && element.width>=49 && element.height>=49) ? record : null;
  },oldInkIds);
  let savedDraft;
  const draftDeadline=Date.now()+10000;
  while (!(savedDraft=await readDraft()) && Date.now()<draftDeadline) {
   await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.ok(savedDraft?.pending,'the new stroke must reach the durable draft');
  await page.screenshot({path:path.join(output,name+'-save-conflict.png'),animations:'disabled'});
  await page.setViewportSize({width:960,height:800});
  await page.screenshot({path:path.join(output,name+'-save-conflict-960.png'),animations:'disabled'});
  const warning=await page.locator('.save-status').boundingBox();
  const dock=await page.locator('nav.toolbar').boundingBox();
  assert(warning.y + warning.height <= dock.y || warning.y >= dock.y + dock.height
    || warning.x + warning.width <= dock.x || warning.x >= dock.x + dock.width,
    'the conflict action must not cover the integrated toolbar at minimum width');
  // A failed safety copy must leave the current scene and the action available.
  await page.evaluate(()=>{window.originalTransaction=IDBDatabase.prototype.transaction;IDBDatabase.prototype.transaction=function(...args){if([args[0]].flat().includes('canvas-snapshots')&&args[1]==='readwrite')throw Error('Synthetic recovery cache failure');return window.originalTransaction.apply(this,args);};});
  if(!distribution.embeddedApps.length)page.on('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Konflikt lösen',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Konflikt lösen',exact:true}).isVisible(),true);
  await page.evaluate(()=>{IDBDatabase.prototype.transaction=window.originalTransaction;});
  await page.getByRole('button',{name:'Konflikt lösen',exact:true}).click();
  await page.getByRole('heading',{name:'Welche Fassung öffnen?',exact:true}).waitFor();
  // The chosen draft is cached before its first recovery PUT. Simulate a disk
  // failure and a fresh app start while the archive still holds the other edit.
  const boardPattern='**/lessons/lesson-start/board';
  const failedRecovery=page.waitForResponse(response=>response.url().endsWith('/lesson-start/board')&&response.status()===503);
  await page.route(boardPattern,route=>route.request().method()==='PUT'
    ? route.fulfill({status:503,json:{error:'Archive temporarily unavailable'}}) : route.continue());
  await page.getByRole('button',{name:'Entwurf wiederherstellen',exact:true}).click();
  assert.equal((await failedRecovery).request().headers()['x-tafelraum-recovery'],'1');
  await page.unroute(boardPattern);
  const recovered=page.waitForResponse(response=>response.url().endsWith('/lesson-start/board')&&response.request().method()==='PUT'&&response.status()===200);
  await page.reload();
  await recovered;
  const history=(await readdir(archiveRoot,{recursive:true}))
    .filter(file=>file.includes(path.join('.history','board','scene-')));
  const previous=await Promise.all(history.map(file=>readFile(path.join(archiveRoot,file),'utf8')));
  assert.ok(previous.some(text=>JSON.stringify(JSON.parse(text))===JSON.stringify(otherBoard)),
    'the first successful recovery write must preserve the replaced archive version even after reload');
  const restored=await (await page.request.get(origin+'/api/archive/lessons/lesson-start/board')).json();
  // Excalidraw hydration normalizes absent bindings from null to an empty list.
  const bindings=elements=>elements.map(element=>({...element,boundElements:element.boundElements??[]}));
  assert.deepEqual(bindings(restored.elements),bindings(savedDraft.snapshot.elements),'the local stroke survives conflict recovery');
  assert.equal(await page.getByRole('button',{name:'Konflikt lösen',exact:true}).count(),0);
  await page.setViewportSize({width:1440,height:1000});
  checks.push(name+': live board conflict, failed draft backup, explicit reload recovery and confirmed commit without losing the stroke');


  const guard=await context.newPage();await guard.addInitScript(installDesktopBridge);await guard.goto(origin+'/guard.html');
  await guard.waitForFunction(()=>window.handlers?.['tafelraum-flush-before-exit']);
  await guard.getByRole('textbox',{name:'Draft'}).fill('unsaved');
  async function beginExit(id) {
    const acknowledgements = await guard.evaluate(id => {
      window.flushStarted = false;
      void window.handlers['tafelraum-flush-before-exit']({payload:id});
      return window.ack.length;
    }, id);
    await guard.waitForFunction(()=>window.finishDrafts);
    assert.equal(await guard.evaluate(()=>window.ack.length), acknowledgements, 'chat draft still pending');
    assert.equal(await guard.evaluate(()=>window.flushStarted), false, 'chat drafts precede the final snapshot');
    await guard.evaluate(()=>{window.finishDrafts();window.finishDrafts=null;});
    await guard.waitForFunction(()=>window.flushStarted);
  }
  await beginExit(17);
  assert.equal(await guard.locator('dialog[open]').count(),1);
  assert.notEqual(await guard.evaluate(()=>window.focusDuringFlush),'INPUT');
  assert.deepEqual(await guard.evaluate(()=>window.ack),[],'close cannot be acknowledged before the write completes');
  await guard.screenshot({path:path.join(output,name+'-saving.png')});
  await guard.evaluate(()=>window.finishFlush(false));
  await guard.waitForFunction(()=>window.ack.length===1);
  assert.deepEqual(await guard.evaluate(()=>window.ack),[{id:17,saved:false,error:'Synthetic disk failure'}]);
  assert.equal(await guard.locator('dialog[open]').count(),0);
  await beginExit(18);
  await guard.evaluate(()=>window.finishFlush(true));
  await guard.waitForFunction(()=>window.ack.length===2);
  assert.deepEqual(await guard.evaluate(()=>window.ack[1]),{id:18,saved:true});
  assert.equal(await guard.locator('dialog[open]').count(),1,'keep input blocked until native exit or release');
  await guard.evaluate(()=>window.handlers['tafelraum-exit-released']({}));
  await guard.waitForFunction(()=>!document.querySelector('dialog[open]'));
  await beginExit(19);
  await guard.evaluate(()=>{window.oldFinish=window.finishFlush;window.handlers['tafelraum-exit-released']({});});
  await beginExit(20);
  await guard.evaluate(()=>window.oldFinish(true));
  assert.equal(await guard.locator('dialog[open]').count(),1);
  assert.equal(await guard.evaluate(()=>window.ack.length),2,'expired completion cannot approve a new exit');
  await guard.evaluate(()=>window.finishFlush(true));
  await guard.waitForFunction(()=>window.ack.length===3);
  assert.deepEqual(await guard.evaluate(()=>window.ack[2]),{id:20,saved:true});
  checks.push(name+': desktop handshake blocks edits, waits for commit, rejects errors and releases after cancelled update');
  await guard.close();
  // The archive remains authoritative when the teacher's localStorage is full or disabled.
  const limited=await browser.newContext({viewport:{width:1440,height:1000}});
  await limited.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  const limitedPage=await limited.newPage();
  limitedPage.on('pageerror',error=>errors.push({engine:name,error:error.message}));
  await limitedPage.addInitScript(denyReads=>{
    Storage.prototype.setItem=()=>{throw new DOMException('Synthetic quota','QuotaExceededError');};
    if(denyReads) Storage.prototype.getItem=()=>{throw new DOMException('Synthetic policy','SecurityError');};
  },name==='webkit');
  const host = limitedPage.waitForResponse(response => response.url() === origin + '/api/teaching-agent/hosts');
  await limitedPage.goto(origin);
  const {id: sessionId} = await (await host).json();
  const teacher = createTeachingClient(origin);
  const refresh = () => teacher.command({type: 'refresh'}, {sessionId});
  const createSubject = async label => {
    await limitedPage.getByRole('button', {name: /^Fach in .+ anlegen$/}).click();
    const input = limitedPage.getByRole('textbox', {name: 'Name des Fachs', exact: true});
    await input.fill(label);
    await input.press('Enter');
  };
  const catalogPut = (request, label) => request.url() === origin + '/api/archive' &&
    request.method() === 'PUT' && request.postData().includes(label);
  const first = 'Cache test ' + name;
  await limitedPage.route('**/api/archive', route => route.request().method() === 'PUT'
    ? route.fulfill({status: 503, contentType: 'application/json', body: '{"error":"Synthetic archive failure"}'})
    : route.continue());
  const catalogRejected = limitedPage.waitForResponse(response => catalogPut(response.request(), first));
  await createSubject(first);
  assert.equal((await catalogRejected).status(), 503);
  await limitedPage.getByText('Änderungen nicht gespeichert', {exact: true}).first().waitFor();
  await limitedPage.unroute('**/api/archive');

  const retry = first + ' retry', newest = first + ' final';
  const retryAck = Promise.withResolvers(), newestAck = Promise.withResolvers();
  await limitedPage.route('**/api/archive', async route => {
    if (!catalogPut(route.request(), retry)) return route.continue();
    const response = await route.fetch();
    await (catalogPut(route.request(), newest) ? newestAck : retryAck).promise;
    await route.fulfill({response});
  });
  const retrySent = limitedPage.waitForRequest(request => catalogPut(request, retry));
  await createSubject(retry);
  await retrySent;
  const newestSent = limitedPage.waitForRequest(request => catalogPut(request, newest));
  await createSubject(newest);
  retryAck.resolve();
  await newestSent; // The write queue can advance only after the older acknowledgement.
  await assert.rejects(refresh(), /Archivnavigation wird gerade geändert/);
  const newestConfirmed = limitedPage.waitForResponse(response => catalogPut(response.request(), newest));
  newestAck.resolve();
  assert.equal((await newestConfirmed).status(), 200);
  const committed = await (await limitedPage.request.get(origin + '/api/archive')).json();
  assert.ok([first, retry, newest].every(label => committed.catalog.subjects.some(subject => subject.label === label)));

  const refreshWrites = [];
  limitedPage.on('request', request => {
    if (catalogPut(request, '')) refreshWrites.push(request.url());
  });
  assert.equal((await refresh()).refreshed, true);
  assert.equal((await refresh()).refreshed, true);
  assert.deepEqual(refreshWrites, [], 'reading a confirmed catalog must not enqueue another write');
  const reloadSaved = limitedPage.waitForResponse(response => catalogPut(response.request(), newest));
  await limitedPage.reload();
  assert.equal((await reloadSaved).status(), 200);
  for (const label of [first, retry, newest]) {
    await limitedPage.getByRole('button', {name: 'Neue Reihe in ' + label, exact: true}).waitFor();
  }
  await limited.close();
  await context.close();
  checks.push(name+': unavailable localStorage keeps teacher usable, late ACK preserves the pending catalog, read-only agent refresh and durable retry');
  await rm(archiveRoot,{recursive:true,force:true});await initializeEmptyArchive(archiveRoot);
  const failed=await browser.newPage({viewport:{width:1440,height:1000}});
  await failed.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  failed.on('pageerror',error=>errors.push({engine:name,error:error.message}));
  await checkFailedOpening(failed,origin);
  await failed.close();
  checks.push(name+': failed initial load allows desktop exit, lesson switch and retry without an empty write');
  await rm(archiveRoot,{recursive:true,force:true});await initializeEmptyArchive(archiveRoot);
  const titleContext=await browser.newContext({viewport:{width:1440,height:1000}});
  await titleContext.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  const titlePage=await titleContext.newPage();
  titlePage.on('pageerror',error=>errors.push({engine:name,error:error.message}));
  await checkCatalogTitles(titlePage,origin,name);
  await titleContext.close();
  checks.push(name+': archive.json and teacher labels preserve confirmed titles, migrate browser-only titles and retain a pending rename after reload');
  await browser.close();browser=null;
 }
 await writeFile(path.join(output,'verification.json'),JSON.stringify({checks,errors,outbound},null,2)+'\n');
 assert.deepEqual(errors,[]);console.log(checks.join('\n'));
}catch(error){console.error('Browser regression failed:',error);throw error;}finally{await browser?.close();await server.close();await rm(temporary,{recursive:true,force:true});}
