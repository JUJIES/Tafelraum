// Isolated preference + real teacher/Room regression, with an empty test archive.
import assert from 'node:assert/strict';
import distribution from '../prototypes/surface-shell-a-b/distribution.json' with {type:'json'};
import {canvasAgentPlugin,teachingAgentPlugin} from '../prototypes/surface-shell-a-b/canvas-agent-server.mjs';
import {createRequire} from 'node:module';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';
import {createArchiveMiddleware} from '../prototypes/surface-shell-a-b/archive-server.mjs';
const repository=fileURLToPath(new URL('../',import.meta.url));
const app=path.join(repository,'prototypes/surface-shell-a-b');
const require=createRequire(path.join(app,'package.json'));
const {createServer}=await import(require.resolve('vite'));
const {default:react}=await import(require.resolve('@vitejs/plugin-react'));
const {chromium,webkit}=require('playwright');
const temporary=await mkdtemp(path.join(tmpdir(),'tafelraum-ui-settings-'));
const output=path.join(repository,'output/ui-settings-browser');
await mkdir(output,{recursive:true});
await initializeEmptyArchive(path.join(temporary,'archive'));
const archiveFile=path.join(temporary,'archive/archive.json');
const fixture=JSON.parse(await readFile(archiveFile,'utf8'));
fixture.classes[0].label='Stift';fixture.catalog.lessons[0].title='Marker';
fixture.catalog.lessons[0].metadata.scheduledFor='2026-10-30';
await writeFile(archiveFile,JSON.stringify(fixture));
const server=await createServer({configFile:false,root:app,cacheDir:path.join(temporary,'vite'),
 define:{__TAFELRAUM_VERSION__:JSON.stringify('settings-test')},server:{host:'127.0.0.1',port:0,watch:{ignored:['**/agent-kit/**','**/.agent-kit-*/**']}},
 plugins:[react(),canvasAgentPlugin(),teachingAgentPlugin(),{name:'isolated-language',configureServer(vite){
  vite.middlewares.use((req,res,next)=>{
   if(req.url?.startsWith('/api/')&&!req.url.startsWith('/api/archive')){
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({configured:false,supported:false}));return;
   }next();
  });
  vite.middlewares.use(createArchiveMiddleware(path.join(temporary,'archive')));
 }}]});
const checks=[],errors=[];let browser;
// Focus/hover can cancel a CSS transition; still assert the resulting computed styles.
async function assertButtonStates(page,button){
 const inspect=el=>{const s=getComputedStyle(el);return {outline:s.outlineStyle,background:s.backgroundColor,color:s.color,border:s.borderColor,filter:s.filter};};
 await page.mouse.move(0,0);await page.keyboard.press('Tab');await button.focus();await button.evaluate(el=>Promise.allSettled(el.getAnimations().map(a=>a.finished)));
 const focused=await button.evaluate(inspect);assert.equal(focused.outline,'none');
 await button.evaluate(el=>el.blur());await button.hover();await button.evaluate(el=>Promise.allSettled(el.getAnimations().map(a=>a.finished)));
 assert.deepEqual(await button.evaluate(inspect),focused,await button.textContent());
}

async function checkRoomSystemColors(room,hide) {
 await room.emulateMedia({forcedColors:'active'});
 await hide.focus();
 await room.keyboard.press('Shift+Tab');
 await room.keyboard.press('Tab');
 assert.ok(await hide.evaluate(el=>el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle==='solid'));
 await hide.screenshot({animations:'disabled',path:path.join(output,'chromium-room-forced-focus.png')});
 // The focus ring can survive while the mask itself disappears.
 const glyph=await hide.locator('.fluent-toolbar-icon').screenshot({animations:'disabled'});
 assert.ok(await room.evaluate(async encoded=>{
  const image=await createImageBitmap(new Blob([Uint8Array.fromBase64(encoded)],{type:'image/png'}));
  const ctx=new OffscreenCanvas(image.width,image.height).getContext('2d');
  ctx.drawImage(image,0,0);
  const pixels=ctx.getImageData(0,0,image.width,image.height).data;
  return pixels.some((channel,index)=>Math.abs(channel-pixels[index%4])>100);
 },glyph.toString('base64')),'The chevron must remain visible inside the focused button');
 await room.emulateMedia({forcedColors:'none'});
}

async function checkNotesToggle(page,engine) {
 const trigger=page.getByRole('button',{name:'Stundennotizen',exact:true});
 const notes=page.getByRole('dialog',{name:'Stundennotizen'});
 let reads=0;
 const count=request=>{if(request.url().endsWith('/lesson-notes')&&request.method()==='GET')reads++;};
 page.on('request',count);
 await trigger.click();
 await notes.getByRole('textbox',{name:'Stundennotizen'}).waitFor();
 const initial=reads;
 assert.ok(initial>0);
 await trigger.locator('svg').click();
 assert.equal(await trigger.getAttribute('aria-expanded'),'false',engine+' second click must close notes');
 assert.equal(await notes.count(),0);
 assert.equal(reads,initial);
 page.off('request',count);
 await trigger.press('Enter');
 await notes.waitFor();
 await page.keyboard.press('Escape');
 await notes.waitFor({state:'detached'});
 assert.ok(await trigger.evaluate(el=>el===document.activeElement));
 await trigger.click();
 await notes.getByRole('textbox',{name:'Stundennotizen'}).waitFor();
 await page.mouse.click(5,5);
 await notes.waitFor({state:'detached'});
}

try {
 await server.listen();const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
 // Import once. WebKit reopens that archive and places the same entry a second time.
 let placements = 0;
 for (const [name,engine] of [['chromium',chromium],['webkit',webkit]]) {
  browser=await engine.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  await context.route('**/*',route=>route.request().url().startsWith(origin)||/^(data:|blob:)/.test(route.request().url())?route.continue():route.abort());
  await context.addInitScript(()=>{
   localStorage.setItem('surface-lab-material-shadows','off');
   localStorage.setItem('surface-lab-theme-variants-v1', JSON.stringify({light:'tinted',dark:'calm'}));
  });
  const page=await context.newPage();page.setDefaultTimeout(20000);
  page.on('pageerror',error=>errors.push(name+': '+error.message));
  await page.goto(origin+'/?dev=1');
  const settings=page.getByRole('button',{name:'Einstellungen',exact:true});await settings.waitFor();
  assert.equal(await page.locator('.topbar-utility-group > .desktop-update-menu, .topbar-utility-group > .desktop-update-trigger').count(),0);
  // Check the actual collapsed controls, including hover away from the label.
  await page.locator('.toolbar-visibility-button').click();
  const recall=page.locator('.toolbar-recall:not([inert])');
  await recall.waitFor();
  const railPaint=async rail=>{
   await rail.hover({position:{x:12,y:12}});
   return rail.evaluate(async el=>{
    await Promise.allSettled(el.getAnimations().map(a=>a.finished));
    const label=getComputedStyle(el,'::before');
    return [getComputedStyle(el).backgroundColor,label.backgroundColor,label.blockSize,label.inlineSize];
   });
  };
  await page.locator('.archive-toggle').click();
  const archiveEdge=page.locator('.archive-edge:not([inert])');
  const paint=await railPaint(archiveEdge);
  assert.equal(paint[0],'rgba(0, 0, 0, 0)');
  assert.notEqual(paint[1],paint[0]);
  assert.deepEqual(await railPaint(recall),paint,'Only the label gets hover feedback');
  await recall.screenshot({path:path.join(output,name+'-toolbar-hover.png')});
  await archiveEdge.click();
  await recall.click({position:{x:12,y:12}});
  const wordmark=page.locator('.header-wordmark');
  await page.waitForSelector('.header-wordmark[data-fits]');
  assert.equal(await wordmark.getAttribute('aria-hidden'),'true');
  assert.ok(await wordmark.evaluate(mark=>{
   const bar=mark.parentElement.getBoundingClientRect(),box=mark.getBoundingClientRect();
   return Math.abs(box.left+box.width/2-bar.left-bar.width/2)<1 && getComputedStyle(mark).pointerEvents==='none';
  }),'The wordmark stays centered and lets input through');
  // Font metrics put 1024px right at the 28px clearance threshold.
  // Check the actual title and action bounds, including overlap and recovery.
  let sawOverlap=false;
  for(const width of [1024,900,1440]){
   await page.setViewportSize({width,height:width===1440?1000:800});
   const gap=await wordmark.evaluate(async mark=>{
    await document.fonts.ready;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const box=mark.getBoundingClientRect();
    const bounds=selector=>mark.parentElement.querySelector(selector).getBoundingClientRect();
    return Math.min(box.left-bounds('.topbar-lesson-title').right,bounds('.topbar-actions').left-box.right);
   });
   if(gap<=0){
    sawOverlap=true;
    assert.equal(await wordmark.evaluate(mark=>getComputedStyle(mark).visibility),'hidden');
   }
   await page.waitForFunction(opacity=>getComputedStyle(document.querySelector('.header-wordmark')).opacity===opacity,gap>=28?'1':'0');
   if(width===1440)assert.ok(gap>=28,'The restored header has room for the wordmark');
  }
  assert.ok(sawOverlap,'Exercise the immediate overlap guard on a narrow header');
  await checkNotesToggle(page,name);
  // Resizing can save the viewport before the asynchronous image import finishes.
  const placementSaved=expected=>page.waitForResponse(response=>{
   const request=response.request();
   return response.url().endsWith('/lesson-start/board')&&request.method()==='PUT'&&response.status()===200
    &&request.postDataJSON().elements.filter(e=>e.type==='image'&&!e.isDeleted).length===expected;
  });
  const shadow=page.locator('.material-shadow-frame.has-material-shadow').first();
  if(!placements){
   const saved=placementSaved(placements+1);
   await page.getByLabel('Material auswählen',{exact:true}).setInputFiles(path.join(app,'src/assets/demo/transport-set.png'));
   await saved;placements++;
  }
  await shadow.waitFor();
  assert.notEqual(await shadow.evaluate(el=>getComputedStyle(el).boxShadow),'none');
  await page.reload();await settings.waitFor();await shadow.waitFor();
  assert.notEqual(await shadow.evaluate(el=>getComputedStyle(el).boxShadow),'none','old off preference must not disable restored image shadows');
  const versionLabel='Über Tafelraum';
  // WebKit can present a Macintosh user agent on a Linux runner.
  const agent=await page.evaluate(()=>navigator.userAgent);
  const platform=agent.match(/Macintosh|Windows|Linux/)?.[0];
  assert.ok(platform,'Expected a desktop browser user agent: '+agent);
  const system=platform==='Macintosh'?'macOS':platform;
  const feedbackHref=`mailto:mail@jujies.app?subject=Tafelraum%20Feedback%20settings-test%20(${system})`;
  // Escape returns through the two layers, preserving a usable keyboard path.
  await settings.focus();
  await page.keyboard.press('Enter');
  const help=page.getByRole('button',{name:'Tastenkürzel',exact:true});
  await help.press('Enter');
  const shortcuts=page.getByRole('dialog',{name:'Tastenkürzel',exact:true});
  await shortcuts.waitFor();
  await page.keyboard.press('Escape');
  await shortcuts.waitFor({state:'hidden'});
  assert.equal(await help.evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Escape');
  await page.locator('.settings-popover').waitFor({state:'hidden'});
  assert.equal(await settings.evaluate(el=>el===document.activeElement),true,'Escape returns keyboard focus to Settings');

  for(const [theme,width,height] of [['light',1440,1000],['dark',800,1000],['dark',800,320],['light',320,700]]) {
   await page.setViewportSize({width,height});await settings.click();
   if(await page.locator('html').getAttribute('data-theme')!==theme)await page.getByRole('switch',{name:theme==='dark'?'Dunkles Design aktivieren':'Helles Design aktivieren',exact:true}).click();
   await page.getByRole('heading',{name:'Darstellung',exact:true}).waitFor();
   assert.equal(await page.getByRole('switch',{name:'Objektschatten',exact:true}).count(),0);
   assert.notEqual(await shadow.evaluate(el=>getComputedStyle(el).boxShadow),'none');
   assert.equal(await page.getByRole('heading',{name:'Unterrichtsassistent',exact:true}).count(),0);
   assert.equal(await page.getByRole('button',{name:'Lokalen Agenten verbinden',exact:true}).count(),0);
   await page.locator('html[data-theme="'+theme+'"]').waitFor();
   assert.equal(await page.locator('html').evaluate(el=>getComputedStyle(el).getPropertyValue('--canvas').trim()),
    theme==='dark'?'#27292c':'#efe8da');
   assert.equal(await page.locator('html').getAttribute('data-theme-variant'),null);
   assert.equal(await page.locator('.settings-theme-variant').count(),0);
   await page.locator('.settings-popover').evaluate(el=>Promise.allSettled(el.getAnimations().map(animation=>animation.finished)));
   const language=page.getByRole('combobox',{name:'Sprache',exact:true});
   const languageTarget=await language.boundingBox();assert.ok(languageTarget.height>=48,JSON.stringify(languageTarget));
   for(const control of [language]) assert.equal(await control.evaluate(el=>{
    const wrapper=el.parentElement,box=wrapper.getBoundingClientRect(),visual=getComputedStyle(wrapper,'::before');
    return box.height-parseFloat(visual.top)-parseFloat(visual.bottom);
   }),36,'visible dropdown face is flatter while the native input retains its touch height');
   assert.ok(languageTarget.width<=128,'dropdowns remain compact');
   const appearance=page.locator('.settings-section').first();
   assert.deepEqual(await appearance.locator('.settings-select-row > span:first-child').allTextContents(),['Sprache']);
   for(const control of [language]){
    assert.equal(await control.evaluate(el=>{
     const box=el.getBoundingClientRect(),row=el.closest('.settings-select-row').getBoundingClientRect(),menu=el.closest('.settings-popover').getBoundingClientRect();
     return box.left>=row.left&&box.right<=row.right&&box.left>=menu.left&&box.right<=menu.right;
    }),true,'dropdown stays inside its row and popover');
   }

   assert.equal(await language.inputValue(),'de');
   assert.equal(await language.evaluate(el=>el.selectedOptions[0].label),'Deutsch 🇩🇪');
   const menu=await page.locator('.settings-popover').boundingBox();assert.ok(menu.x>=0&&menu.y+menu.height<=height);
   if(height===320)assert.ok(await page.locator('.settings-popover').evaluate(el=>el.scrollHeight>el.clientHeight),'short viewport must scroll within settings');
   if(width>320&&height>320){
    await settings.click();
    await page.getByRole('button',{name:'Material hinzufügen',exact:true}).click();
    const panel=page.locator('.lesson-material-panel[data-state="open"]');await panel.waitFor();
    const row=panel.locator('.lesson-material-item[data-used="true"]').first();await row.waitFor();
    // Exercise the source's real payload writer and the host's validated drop;
    // cross-engine native drag mechanics are outside this button-state check.
    const transfer=await page.evaluateHandle(()=>new DataTransfer());
    await row.dispatchEvent('dragstart',{dataTransfer:transfer});
    assert.ok(await transfer.evaluate(value=>value.types.length>0));
    await page.locator('.workspace').dispatchEvent('drop',{dataTransfer:transfer,clientX:500,clientY:300});
    await row.dispatchEvent('dragend',{dataTransfer:transfer});await transfer.dispose();
    const duplicate=page.locator('dialog[open]').filter({has:page.locator('#material-duplicate-title')});await duplicate.waitFor();
    for(const button of await duplicate.getByRole('button').all())await assertButtonStates(page,button);
    if(name==='webkit'&&placements===1){
     const saved=placementSaved(placements+1);
     await duplicate.getByRole('button',{name:'Nochmal hinzufügen',exact:true}).click();
     await saved;placements++;
    }else await duplicate.getByRole('button',{name:'Abbrechen',exact:true}).click();
    await row.locator('.lesson-material-remove').click();
    const removal=page.getByRole('dialog',{name:'Material aus dieser Stunde löschen?',exact:true});await removal.waitFor();
    const placementText=placements===1?'Die Platzierung auf der Tafel wird ebenfalls entfernt.'
      :`Die ${placements} Platzierungen auf der Tafel werden ebenfalls entfernt.`;
    assert.equal(await removal.getByText(placementText,{exact:true}).count(),1);
    assert.ok(await removal.getByRole('button',{name:'Löschen',exact:true}).isEnabled());
    for(const button of await removal.getByRole('button').all())await assertButtonStates(page,button);
    await page.screenshot({path:path.join(output,`${name}-${theme}-material-removal-states.png`),animations:'disabled'});
    await removal.getByRole('button',{name:'Abbrechen',exact:true}).click();
    await page.getByRole('button',{name:'Material hinzufügen',exact:true}).click();await settings.click();

   }
   if(width===320){
    await language.selectOption('en');
    for(const control of await appearance.locator('select').all()) assert.equal(await control.evaluate(el=>{
     const box=el.getBoundingClientRect(),row=el.closest('.settings-select-row').getBoundingClientRect();return box.left>=row.left&&box.right<=row.right;
    }),true,'English dropdowns stay within their rows');
    await page.screenshot({path:path.join(output,`${name}-english-compact-settings.png`),animations:'disabled'});
    await page.getByRole('button',{name:'About Tafelraum',exact:true}).press('Enter');
    const about=page.getByRole('dialog',{name:'About Tafelraum'});
    assert.equal(await about.getByRole('link',{name:'Feedback',exact:true}).getAttribute('href'),feedbackHref);
    await about.getByText('© 2026 JUJIES and contributors').waitFor();
    await page.screenshot({path:path.join(output,`${name}-english-compact-about.png`),animations:'disabled'});
    const news=about.getByRole('button',{name:'What’s new'});
    await news.press('Enter');
    const history=page.getByRole('region',{name:'What’s new'});
    await history.getByText('Version 1.0.0',{exact:true}).waitFor();
    await history.getByText(/Tafelraum 1.0 for Apple silicon/).waitFor();
    assert.equal(await history.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    await history.press('End');
    await page.waitForFunction(()=>document.querySelector('.about-history')?.scrollTop>0);
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await page.waitForFunction(()=>document.activeElement?.classList.contains('about-history-link'));
    await about.getByRole('button',{name:'License',exact:true}).click();
    await page.getByRole('dialog',{name:'License',exact:true}).locator('pre').filter({hasText:'GNU GENERAL PUBLIC LICENSE'}).waitFor();
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await about.getByRole('button',{name:'Third-party licenses'}).click();
    const notices=page.getByRole('dialog',{name:'Third-party licenses'});
    await notices.getByRole('combobox',{name:'Select license'}).selectOption('pdfjs-dist/LICENSE');
    await notices.locator('pre').filter({hasText:'Apache License'}).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Settings',exact:true}).click();
    await page.locator('.settings-language select').selectOption('de');await page.keyboard.press('Escape');continue;
   }
   await page.getByRole('button',{name:versionLabel,exact:true}).focus();await page.keyboard.press('Enter');
   const dialog=page.getByRole('dialog',{name:versionLabel,exact:true});await dialog.waitFor();
   assert.equal(await page.locator('.settings-popover').count(),0);
   assert.equal(await dialog.getByRole('button',{name:'Nach Updates suchen',exact:true}).count(),distribution.officialUpdates?1:0);
   if(distribution.officialUpdates)assert.equal(await dialog.getByRole('button',{name:'Nach Updates suchen',exact:true}).isDisabled(),true);
   await dialog.getByText('Open Source · GPLv3',{exact:true}).waitFor();
   assert.equal(await dialog.getByRole('link',{name:'Feedback'}).getAttribute('href'),feedbackHref);
   assert.equal(await dialog.getByRole('link',{name:'GitHub'}).getAttribute('href'),'https://github.com/JUJIES/Tafelraum');
   const rect=await dialog.boundingBox();assert.ok(rect.y+rect.height<=height);assert.ok(rect.x>=0&&rect.x+rect.width<=width);
   await page.screenshot({path:path.join(output,`${name}-${theme}-${width}x${height}-version.png`),animations:'disabled'});
   await dialog.getByRole('button',{name:'Was ist neu?'}).click();
   const history=page.getByRole('region',{name:'Was ist neu?'});
   await history.getByText(/Tafelraum 1.0 für Macs/).waitFor();
   assert.equal(await history.getByText('Version 0.2.14',{exact:true}).count(),0);
   await page.screenshot({path:path.join(output,`${name}-${theme}-${width}x${height}-history.png`),animations:'disabled'});
   await page.keyboard.press('Escape');assert.equal(await dialog.count(),0);assert.equal(await settings.evaluate(el=>el===document.activeElement),true);
   await settings.click();await page.screenshot({path:path.join(output,`${name}-${theme}-${width}x${height}-settings.png`),animations:'disabled'});await page.keyboard.press('Escape');
  }
  await page.setViewportSize({width:1440,height:1000});
  await page.locator('.toolbar .drag-handle').press('ArrowUp');
  await page.locator('html[data-toolbar="top"]').waitFor();
  const popup=page.waitForEvent('popup');
  await page.getByRole('button',{name:'Raumansicht starten',exact:true}).click();
  const room=await popup;
  room.on('pageerror',error=>errors.push(name+' Room: '+error.message));
  await room.getByText('Gleich geht’s weiter',{exact:true}).waitFor();
  await page.getByRole('button',{name:/^Room Canvas,/}).click();
  // The presentation panel is available during a session, above the top dock.
  const panel=page.locator('.live-host-panel');
  await panel.locator('h2').waitFor();
  const overlap=await panel.evaluate(el=>{
   const bar=document.querySelector('.toolbar').getBoundingClientRect();
   const heading=el.querySelector('h2').getBoundingClientRect();
   const x=Math.max(bar.left,heading.left),right=Math.min(bar.right,heading.right);
   const y=Math.max(bar.top,heading.top),bottom=Math.min(bar.bottom,heading.bottom);
   return x<right && y<bottom && el.contains(document.elementFromPoint((x+right)/2,(y+bottom)/2));
  });
  assert.ok(overlap,'Presentation heading must be in front of the top toolbar');
  await page.getByRole('region',{name:'Präsentieren',exact:true})
    .getByRole('button',{name:'Tafelfläche live zeigen',exact:true}).click();
  await room.getByRole('button',{name:'Werkzeugleiste einblenden',exact:true}).click();
  const hide=room.getByRole('button',{name:'Werkzeugleiste ausblenden',exact:true});await hide.waitFor();
  await hide.focus();assert.equal(await hide.evaluate(el=>getComputedStyle(el).outlineStyle),'none','Room shares the ring-free button focus');
  // Room keeps its floating chevron while the teacher controls use the panel icon.
  const glyph=await hide.locator('.fluent-toolbar-icon').evaluate(async el=>{
    const url=getComputedStyle(el).maskImage.match(/^url\(["']?(.+?)["']?\)$/)[1];
    const svg=await (await fetch(url)).text();
    return new DOMParser().parseFromString(svg,'image/svg+xml').querySelector('path').getAttribute('d');
  });
  const expected=await readFile(path.join(app,'node_modules/@fluentui/svg-icons/icons/chevron_down_24_regular.svg'),'utf8');
  assert.equal(glyph,expected.match(/<path[^>]* d="([^"]+)"/)[1]);
  assert.equal(await page.locator('.toolbar-visibility-button .lucide-panel-right-close').count(),1);
  assert.equal(await hide.evaluate(el=>getComputedStyle(el).color),await room.locator('.room-tools__drag').evaluate(el=>getComputedStyle(el).color));
  for (const [mode, label] of [['dark','Dunkles Design aktivieren'],['light','Helles Design aktivieren']]) {
   await settings.click();
   await page.getByRole('switch',{name:label,exact:true}).click();
   await page.keyboard.press('Escape');
   await room.locator('.room-view[data-theme="'+mode+'"]').waitFor({timeout:8000});
  }
  const position=await room.locator('.room-tools').boundingBox();
  await room.screenshot({path:path.join(output,name+'-room-toolbar.png'),animations:'disabled'});
  await hide.click();await room.getByRole('button',{name:'Werkzeugleiste einblenden',exact:true}).click();
  assert.deepEqual(await room.locator('.room-tools').boundingBox(),position);
  if(name==='chromium')await checkRoomSystemColors(room,hide);
  if(!await page.getByRole('region',{name:'Präsentieren',exact:true}).isVisible())await page.locator('.live-host-trigger').click();
  await page.getByRole('button',{name:'Beenden',exact:true}).click();
  await context.close();

  // Mock only the native IPC boundary; exercise the real settings, hook and dialog.
  const native=await browser.newContext({viewport:{width:1440,height:1000}});
  await native.addInitScript(updatesEnabled=>{
   window.isTauri=true;window.testHandlers={};window.testCommands=[];
   window.testOverview={currentVersion:'settings-test',operatingSystem:'macOS 26.2.1',availableVersion:null,phase:'idle',updateChannel:'colleagues',updatesEnabled};
   window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'main'},currentWebview:{label:'main'}},transformCallback:fn=>fn,invoke:async(cmd,args)=>{
    window.testCommands.push(cmd);
    if(cmd==='plugin:window|inner_size')return {width:innerWidth*2,height:innerHeight*2};
    if(cmd==='plugin:window|scale_factor')return 2;
    if(cmd==='set_interface_zoom'){window.testZoom=args.percent;return;}
    if(cmd==='plugin:event|listen'){window.testHandlers[args.event]=args.handler;return 1;}
    if(cmd==='room_display_inventory')return {pair:'test',selected:'2',devices:[{id:'1',name:'Pult'},{id:'2',name:'Klasse'}]};
    if(cmd==='plugin:app|version')return 'settings-test';
    if(cmd==='desktop_update_overview')return window.testOverview;
    if(cmd==='request_desktop_update_check'&&window.testUpdateError)throw Error('Synthetic update failure');
    return null;
   }};
   window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:()=>{}};
   window.testEmitUpdate=payload=>{payload={...window.testOverview,...payload};window.testOverview=payload;window.testHandlers['tafelraum-update-overview']?.({payload});};
  },distribution.officialUpdates);
  const nativePage=await native.newPage();nativePage.setDefaultTimeout(20000);
  nativePage.on('pageerror',error=>errors.push(name+' native boundary: '+error.message));
  await nativePage.goto(origin+'/?dev=1');
  const nativeSettings=nativePage.getByRole('button',{name:'Einstellungen',exact:true});await nativeSettings.waitFor();
  if(process.platform==='darwin'){
   // The canvas takes initial focus on mount, which can interrupt the grip keypress in WebKit.
   await nativePage.locator('.excalidraw canvas').first().waitFor();
   await nativePage.getByRole('button',{name:'Inhalt finden',disabled:false}).waitFor();
   const grip=nativePage.locator('.toolbar .drag-handle');
   await grip.hover();
   await grip.press('ArrowUp');
   await nativePage.locator('html[data-toolbar="top"]').waitFor();
   assert.equal(await nativePage.locator('.live-host-trigger').count(),1);
   await nativePage.getByRole('button',{name:'Raumansicht starten',exact:true}).waitFor();
  }
  // Emulate the smaller CSS viewport produced by page zoom, including a
  // switch to paged tools while the user is editing a note.
  const large={width:1440,height:1000}, small={width:760,height:600};
  await nativePage.locator('.lesson-notes-trigger').click();
  const notes=nativePage.locator('.lesson-notes-popup');
  await notes.locator('textarea').focus();
  await nativePage.setViewportSize(small);
  await nativePage.locator('.toolbar[data-pages]').waitFor();
  const inside=el=>{
   const box=el.getBoundingClientRect();
   return box.left>=0 && box.top>=0 && box.right<=innerWidth && box.bottom<=innerHeight;
  };
  assert.ok(await notes.evaluate(inside),'notes stay inside the zoomed viewport');
  assert.ok(await notes.locator('textarea').evaluate(el=>el===document.activeElement));
  await nativePage.keyboard.press('Escape');
  await nativePage.setViewportSize(large);
  await nativePage.locator('.archive-toggle').click();
  await nativePage.getByRole('button',{name:'Stift',exact:true}).click();
  await nativePage.setViewportSize(small);
  await nativePage.locator('.toolbar[data-pages]').waitFor();
  assert.ok(await nativePage.locator('.tool-ink-options').evaluate(inside),'all pen colors remain reachable');
  await nativePage.keyboard.press('Escape');
  await nativePage.setViewportSize(large);
  await nativeSettings.click();
  const zoom=nativePage.getByRole('combobox',{name:'App-Zoom'});
  const expectZoom=async percent=>{
   await nativePage.waitForFunction(value=>window.testZoom===value,percent);
   // React commits the controlled selection after the native promise resolves.
   await zoom.locator(`option[value="${percent}"]:checked`).waitFor({state:'attached'});
   assert.equal(await zoom.inputValue(),String(percent));
  };
  const modifier=await nativePage.evaluate(()=>/Mac|iPhone|iPad/.test(navigator.platform)?'Meta':'Control');
  await expectZoom(100);
  await nativePage.keyboard.press(modifier+'+=');
  await expectZoom(110);
  await nativePage.keyboard.press(modifier+'+-');
  await expectZoom(100);
  await zoom.selectOption('150');
  await expectZoom(150);
  await nativePage.reload();await nativeSettings.click();await expectZoom(150);
  await nativePage.setViewportSize({width:960,height:640});await expectZoom(100);
  await nativePage.setViewportSize({width:1440,height:1000});await expectZoom(150);
  await nativePage.keyboard.press(modifier+'+0');await expectZoom(100);
  if(process.platform==='darwin'){
   await nativePage.getByRole('region',{name:'Unterrichtsassistent',exact:true}).getByRole('button',{name:'Medien-API',exact:true}).waitFor();
   await nativePage.getByRole('combobox',{name:'Sprache',exact:true}).selectOption('en');
   await nativePage.getByRole('region',{name:'Teaching assistant',exact:true}).getByRole('button',{name:'Media API',exact:true}).waitFor();
   await nativePage.getByRole('combobox',{name:'Language',exact:true}).selectOption('de');
  }
  await nativePage.getByRole('button',{name:versionLabel,exact:true}).click();
  const nativeDialog=nativePage.getByRole('dialog',{name:versionLabel,exact:true});await nativeDialog.waitFor();
  await nativeDialog.getByText('Version settings-test · macOS 26.2.1',{exact:true}).waitFor();
  const feedback=nativeDialog.getByRole('link',{name:'Feedback',exact:true});
  assert.equal(decodeURIComponent(await feedback.getAttribute('href')),'mailto:mail@jujies.app?subject=Tafelraum Feedback settings-test (macOS 26.2.1)');
  await feedback.click();
  await nativePage.waitForFunction(()=>window.testCommands.includes('open_feedback_email'));
  await nativeDialog.getByRole('link',{name:'GitHub',exact:true}).click();
  await nativePage.waitForFunction(()=>window.testCommands.includes('open_external_web_url'));
  if(distribution.officialUpdates){
   const subscriptions=await nativePage.evaluate(()=>window.testCommands.filter(cmd=>cmd==='desktop_update_overview').length);assert.ok(subscriptions>=1);
   await nativePage.evaluate(()=>window.testUpdateError=true);
   await nativeDialog.getByRole('button',{name:'Nach Updates suchen',exact:true}).click();await nativeDialog.getByText('Synthetic update failure',{exact:true}).waitFor();
   await nativeDialog.getByRole('button',{name:'Schließen',exact:true}).click();
   await nativePage.evaluate(()=>window.testEmitUpdate({currentVersion:'settings-test',availableVersion:'0.2.0',phase:'idle',updateChannel:'colleagues'}));
   await nativeDialog.waitFor();await nativePage.locator('.settings-update-dot').waitFor();
   await nativePage.screenshot({path:path.join(output,name+'-available-update.png'),animations:'disabled'});
   await nativeDialog.getByRole('button',{name:'Später',exact:true}).click();
   await nativePage.evaluate(()=>window.testEmitUpdate({currentVersion:'settings-test',availableVersion:'0.2.0',phase:'idle',updateChannel:'colleagues'}));
   await nativeSettings.click();await nativePage.getByRole('button',{name:versionLabel,exact:true}).click();await nativeDialog.waitFor();
   assert.equal(await nativePage.evaluate(()=>window.testCommands.filter(cmd=>cmd==='desktop_update_overview').length),subscriptions,'settings toggles must not restart the native subscription');
   await nativePage.keyboard.press('Escape');
  }else{
   await nativePage.evaluate(()=>window.testEmitUpdate({availableVersion:'0.2.0'}));
   assert.equal(await nativeDialog.getByRole('button',{name:'Nach Updates suchen',exact:true}).count(),0);
   assert.equal(await nativePage.evaluate(()=>window.testCommands.some(cmd=>cmd==='request_desktop_update_check')),false);
   assert.equal(await nativePage.locator('.settings-update-dot').count(),0);
  }
  await native.close();
  // Native automatic hints must wait for presentations and appear once afterwards.
  if(distribution.officialUpdates){
   const fixture=await browser.newContext();await fixture.addInitScript(()=>{
    window.isTauri=true;window.testHandlers={};window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:()=>{}};
    window.__TAURI_INTERNALS__={transformCallback:fn=>fn,invoke:async(cmd,args)=>{
     if(cmd==='plugin:event|listen'){window.testHandlers[args.event]=args.handler;return 1;}
     if(cmd==='plugin:app|version')return 'settings-test';
     if(cmd==='desktop_update_overview')return {currentVersion:'settings-test',availableVersion:null,phase:'idle',updateChannel:'colleagues',updatesEnabled:true};
    }};
   });
   const test=await fixture.newPage();await test.goto(origin+'/src/desktop-update-prompt.browser.html');
   await test.waitForFunction(()=>window.setPresenting&&window.emitUpdate);
   await test.evaluate(()=>window.setPresenting(true));
   await test.evaluate(()=>window.emitUpdate({currentVersion:'settings-test',availableVersion:'0.3.0',phase:'idle',updateChannel:'colleagues',updatesEnabled:true}));
   assert.equal(await test.getByRole('dialog').count(),0);
   assert.equal(await test.evaluate(()=>window.updateCheckRequests??0),0);
   await test.evaluate(()=>window.setPresenting(false));await test.waitForFunction(()=>window.lastOfferedVersion==='0.3.0');
   await test.evaluate(()=>{window.setPresenting(true);});await test.evaluate(()=>window.setPresenting(false));
   assert.equal(await test.evaluate(()=>window.updateCheckRequests),1);
   await test.evaluate(()=>window.emitUpdate({currentVersion:'settings-test',availableVersion:'0.4.0',phase:'idle',updateChannel:'colleagues',updatesEnabled:true}));
   await test.waitForFunction(()=>window.lastOfferedVersion==='0.4.0' && window.updateCheckRequests===2);await fixture.close();
  }
  checks.push(`${name}: ${distribution.profile}, grouped settings, theme control, light/dark and narrow/short windows, keyboard return, Room collapse/reopen, native update lifecycle or public absence`);
  await browser.close();browser=null;
 }
 assert.deepEqual(errors,[]);await writeFile(path.join(output,'report.json'),JSON.stringify({profile:distribution.profile,checks,errors},null,2));console.log(checks.join('\n'));
} finally {await browser?.close();await server.close();await rm(temporary,{recursive:true,force:true});}
