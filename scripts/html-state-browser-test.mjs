import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {installInteractiveMaterial} from './install-interactive-material.mjs';
import {localExcalidrawFonts} from '../prototypes/surface-shell-a-b/excalidraw-fonts-plugin.ts';
import {createArchiveMiddleware} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';

const root=fileURLToPath(new URL('../prototypes/surface-shell-a-b/',import.meta.url));
const require=createRequire(path.join(root,'package.json'));
const {createServer}=await import(require.resolve('vite'));
const {default:react}=await import(require.resolve('@vitejs/plugin-react'));
const temporary=await mkdtemp(path.join(tmpdir(),'html-state-'));
const archive=path.join(temporary,'archive');
await initializeEmptyArchive(archive);
const catalogPath=path.join(archive,'archive.json');
const catalog=JSON.parse(await readFile(catalogPath,'utf8'));
catalog.catalog.lessons.push({...catalog.catalog.lessons[0],id:'lesson-next',title:'Zweite Stunde'});
catalog.catalog.lessons.at(-1).materialBasis={scope:'lesson',archivePath:'next-material',archiveSeriesId:'series-start'};
catalog.catalog.lessonOrderBySeriesId['series-start'].push('lesson-next');
catalog.catalog.lessons[0].materialBasis={scope:'lesson',archivePath:'material',archiveSeriesId:'series-start'};
await writeFile(catalogPath,JSON.stringify(catalog));
const asset={id:'points',title:'Punkte',entry:'index.html',defaultViewport:{width:360,height:280}};
const pkg=path.join(archive,'material/interaktiv/points');
await mkdir(pkg,{recursive:true});
await writeFile(path.join(pkg,'manifest.json'),JSON.stringify({format:'tafelraum-interactive-html',schemaVersion:1,...asset}));
await writeFile(path.join(pkg,'index.html'),`<!doctype html><button>0</button><script>
  const button=document.querySelector('button'); let points=0, notify=()=>{};
  window.tafelraumLive={getState:()=>points,applyState:value=>{points=value;button.textContent=JSON.stringify(value)},
    subscribe:fn=>{notify=fn;return ()=>{}}};
  button.onclick=()=>{if (typeof points === 'object') window.tafelraumLive.applyState({answers:{page:{room:'B'}}});
    else {points++;button.textContent=points}
    notify()};
</script>`);
// Two identically named fields exercise the form bridge's occurrence keys.
const worksheetEntry='Übung 1.html';
const worksheetSource=path.join(temporary,'two-pages');
await mkdir(worksheetSource);
await writeFile(path.join(worksheetSource,'manifest.json'),JSON.stringify({
  format:'tafelraum-interactive-html',schemaVersion:1,id:'two-pages',title:'Zwei Seiten',entry:worksheetEntry,
  print:{entry:worksheetEntry,page:'A4',orientation:'portrait',mode:'template',layout:'shared-pages'},
}));
await writeFile(path.join(worksheetSource,worksheetEntry),`<!doctype html><meta charset="utf-8">
  <style>body{margin:0}section{min-height:297mm;break-after:page}@page{size:A4;margin:10mm 13mm}
  @media print{section{min-height:0}section:last-child{break-after:auto}}</style>
  <section data-tafelraum-page><label>Seite 1<textarea name="answer"></textarea></label>
    <input name="a"><input name="a"><input name="a:2"><input name="a">
    <input data-tafelraum-state-key="b:2"><input name="b"><input name="b"></section>
  <section data-tafelraum-page><label>Seite 2<textarea name="answer"></textarea></label></section>`);
const {material:worksheet}=await installInteractiveMaterial({
  archiveRoot:archive,lessonId:'lesson-next',sourceDirectory:worksheetSource,requirePrint:true,
});
const revisionAsset = id => ({...asset,id,title:id,lessonId:'lesson-next',archiveMaterialPath:'next-material/interaktiv/'+id});
for(const id of ['original','revision','incompatible']){
  const dir=path.join(archive,revisionAsset(id).archiveMaterialPath);
  await mkdir(dir,{recursive:true});
  await writeFile(path.join(dir,'manifest.json'),JSON.stringify({format:'tafelraum-interactive-html',schemaVersion:1,...asset,id,title:id}));
  await writeFile(path.join(dir,'index.html'),`<!doctype html><h1>${id}</h1><textarea name="${id==='incompatible'?'other':'response'}"></textarea>`);
}
const filmDir=path.join(archive,revisionAsset('film').archiveMaterialPath);
await mkdir(filmDir,{recursive:true});
await writeFile(path.join(filmDir,'manifest.json'),JSON.stringify({format:'tafelraum-interactive-html',schemaVersion:1,
  ...asset,id:'film',title:'Film',playback:{protocol:'room-v1',initialState:{version:1,position:0}}}));
await writeFile(path.join(filmDir,'index.html'),`<!doctype html><h1>Film</h1><output>0</output><button>Seek</button><script>
  let position=0;
  function render(){document.querySelector('output').textContent=String(position)}
  window.tafelraumLive={getState:()=>({version:1,position}),applyState(s){position=s.position;render()}};
  document.querySelector('button').onclick=()=>{position=17;render();window.dispatchEvent(new CustomEvent('tafelraum:statechange'))};
</script>`);
const server=await createServer({configFile:false,root,cacheDir:path.join(temporary,'vite'),
  define:{__TAFELRAUM_VERSION__:JSON.stringify('state-test')},server:{host:'127.0.0.1',port:0,hmr:false},
  plugins:[react(),localExcalidrawFonts(),{name:'test-archive',configureServer(vite){vite.middlewares.use(createArchiveMiddleware(archive));}}]});
let browser;
try {
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await require('playwright')[process.argv[2]??'chromium'].launch();
  const context=await browser.newContext({viewport:{width:1800,height:1000}});
  const page=await context.newPage();
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(30000);
  await page.context().route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const openFixture=async lessonId=>{
    await page.goto(origin+'/src/live/clip.browser.html?lesson='+lessonId);
    await page.waitForFunction(()=>window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  };
  await openFixture('lesson-next');
  await page.evaluate(async()=>{
    const {planHtmlReplacement:plan}=await import('/src/canvas/agent-html-replacement.ts');
    const check=(test,label)=>{if(!test)throw new Error(label)};
    const value=value=>({kind:'value',value});
    const form=fields=>({version:1,fields});
    const html='<input id="a" value="default"><textarea id="b"></textarea><input type="checkbox" checked id="c">'
      +'<select id="d"><option>A</option><option>B</option></select>';
    const fields={'input:text:a':value('default'),'textarea:textarea:b':value(''),
      'input:checkbox:c':{kind:'checked',value:true},'select:select:d':value('A')};
    const script='<script>window.unexpectedExecution=true</script>';
    check(!plan(html,script,form(fields)).risk && !window.unexpectedExecution,'Untouched form, inert scripts');
    fields['input:text:a']=value('');
    check(plan(html,script,form(fields)).risk,'Clearing a default is an edit');
    fields['select:select:d']=value('B');
    const next=plan(html,script+'<input id="a" value="new"><select id="d"><option>B</option></select><textarea id="new">Hello</textarea>',form(fields));
    check(!next.risk && next.state.fields['input:text:a'].value==='' &&
      next.state.fields['select:select:d'].value==='B' && next.state.fields['textarea:textarea:new'].value==='Hello','Carry only edits');
    const partial=plan(html,'<input id="a"><select id="d"><option>C</option></select>',form(fields));
    check(partial.risk && partial.state.fields['input:text:a'].value==='' &&
      partial.state.fields['select:select:d'].value==='C','Deleted option and retained edits');
    const position={version:1,position:12};
    check(!plan(script,'<p>New film</p>',position,true).risk,'Playback position only');
    check(plan(script,'<p>New film</p>',position).risk,'Game position is not playback');
    check(plan(script,'<p>New film</p>',{...position,responses:{answer:'B'}},true).risk,'Player with answers');
    const pkg={points:2};
    check(plan(script,'<style>body{color:red}</style>'+script,pkg).state===pkg &&
      plan(script,'<p>Hello</p>',pkg).risk,'Custom state');
    const anonymous=form({'textarea:textarea:textarea-textarea-1':value('A')});
    check(!plan('<textarea></textarea>','<textarea style="color:red"></textarea>',anonymous).risk,'Anonymous CSS change');
  });
  // The frame URL encodes the entry name. The descriptor still belongs to the package root.
  const descriptor=page.waitForResponse(response=>response.request().resourceType()==='fetch'
    &&response.url().includes('/materials/interactive/two-pages'));
  const worksheetId=await page.evaluate(async material=>{
    const {api,port}=window.clipFixture;
    await port.placeInteractiveHtml({...material,lessonId:'lesson-next',archiveMaterialPath:'next-material/interaktiv/two-pages'},
      {clientX:900,clientY:490});
    await port.flushPersistence();
    return api.getSceneElements().find(e=>e.customData?.interactiveHtmlId===material.id).id;
  },worksheet);
  const response=await descriptor;
  assert.equal(response.status(),200,response.url());
  assert.equal((await response.json()).print.entry,worksheetEntry);
  await openFixture('lesson-start');
  const place=x=>page.evaluate(async ({asset,x})=>{
    const {api,port}=window.clipFixture;
    await port.placeInteractiveHtml({...asset,lessonId:'lesson-start',archiveMaterialPath:'material/interaktiv/points'},
      {clientX:x,clientY:440});
    return api.getSceneElements().filter(e=>e.customData?.interactiveHtmlId==='points').at(-1).id;
  },{asset,x});
  const first=await place(620);
  const sheet=id=>page.locator(`.interactive-html-canvas-frame[data-canvas-element-id="${id}"]`);
  const counter=id=>sheet(id).frameLocator('iframe').getByRole('button');
  await page.waitForFunction(()=>document.querySelector('.interactive-reset-button:enabled'));
  await counter(first).click();
  assert.equal(await counter(first).innerText(),'1');
  await page.locator('.interactive-reset-button').click();
  await page.getByRole('dialog').getByRole('button',{name:'Zurücksetzen',exact:true}).click();
  await counter(first).filter({hasText:/^0$/}).waitFor();
  console.log('Reset von 1 auf 0 bestanden.');
  const second=await place(1250);
  assert.notEqual(first, second);
  await counter(second).waitFor();
  await page.evaluate(()=>window.clipFixture.port.flushPersistence());
  const boardUrl = origin + '/api/archive/lessons/lesson-start/board';
  let boardReads = 0;
  let checkingInitialMount = true;
  const releaseDuplicate = Promise.withResolvers();
  await page.route(boardUrl, async route => {
    if (route.request().method() === 'GET') {
      boardReads++;
      if (checkingInitialMount && boardReads > 1) {
        // Deliver a duplicate snapshot only after the two mounted frames have reported.
        const response = await route.fetch();
        await releaseDuplicate.promise;
        await route.fulfill({response});
        return;
      }
    }
    await route.continue();
  });
  await page.goto(origin+'/?dev=1');
  await counter(first).filter({hasText:/^0$/}).waitFor();
  await page.getByRole('button',{name:'Auswahl',exact:true}).click();
  const next=page.locator('.lesson-link').filter({hasText:'Zweite Stunde'});
  if (!await next.isVisible()) await page.getByRole('button',{name:'Unterricht öffnen',exact:true}).click();
  const current=page.locator('.lesson-link').filter({hasText:'Erster Unterricht'});
  const select=async id=>{
    await sheet(id).frameLocator('iframe').locator('html').click({position:{x:140,y:110}});
    await page.locator(`.interactive-html-canvas-frame.is-selected[data-canvas-element-id="${id}"]`).waitFor();
  };
  const remember = page.locator('.interactive-persist-button');
  try {
    for (const id of [first, second]) {
      await select(id);
      await remember.and(page.locator(':enabled')).waitFor();
      assert.equal(await page.getByRole('button',{name:/Für Schüler (freigeben|sperren)/}).count(),0);
    }
  } finally {
    checkingInitialMount = false;
    releaseDuplicate.resolve();
  }
  if (boardReads > 1) {
    // Reapplying the duplicate snapshot clears the engine selection. Select B again
    // so the assertion tests B's readiness, independently of selection loss.
    await sheet(second).and(page.locator('.is-selected')).waitFor({state:'detached'});
    await select(second);
  }
  assert.equal(await remember.isEnabled(), true,
    `Merken auf dem zweiten Blatt nach ${boardReads} Boardabruf(en): ${await remember.getAttribute('title')}`);
  assert.equal(boardReads, 1, 'Eine gemountete Stundenfläche lädt ihre Anfangsdaten nur einmal');
  await remember.click();
  assert.equal(await remember.getAttribute('aria-pressed'),'false');
  await counter(first).click();
  assert.equal(await counter(first).innerText(), '1', 'Erster Klick auf Blatt A');
  const prompts=[];
  let allowSwitch=false;
  page.on('dialog',async dialog=>{
    prompts.push(dialog.message());
    if (allowSwitch) await dialog.accept(); else await dialog.dismiss();
  });
  // An answer with persistence disabled may first arrive while the switch
  // is waiting for its source board. Cancellation must retain the answer.
  const write=Promise.withResolvers();
  await page.route(boardUrl, route=>write.resolve(route),{times:1});
  await next.click();
  const held=await write.promise;
  assert.equal(held.request().method(),'PUT');
  await counter(second).click();
  assert.equal(await counter(second).innerText(), '1', 'Erster Klick auf Blatt B');
  await page.waitForFunction(async id=>(await import('/src/canvas/interactive-html-live.ts')).getInteractiveHtmlState(id)===1,second);
  const warning=page.waitForEvent('dialog').then(()=>true);
  const switched=sheet(second).waitFor({state:'detached'}).then(()=>false);
  await held.fallback();
  assert.equal(await Promise.race([warning, switched]),true,'late unsaved answers need a decision');
  assert.equal(prompts.length,1);
  assert.match(prompts[0],/Ungespeicherte Inhalte in einem interaktiven Material/);
  const assertScores = async (firstScore, secondScore) => {
    assert.equal(await sheet(first).count(), 1, 'Das erste Blatt muss auf der Fläche bleiben.');
    assert.equal(await sheet(second).count(), 1, 'Das zweite Blatt muss auf der Fläche bleiben.');
    assert.equal(await counter(first).innerText(), String(firstScore));
    assert.equal(await counter(second).innerText(), String(secondScore));
  };
  await counter(second).click();
  await assertScores(1, 2);
  await select(first);
  const openReset = page.getByRole('button', {name:'Inhalte zurücksetzen', exact:true});
  const resetDialog = page.getByRole('dialog', {name:'Inhalte zurücksetzen?'});
  const cancelReset = resetDialog.getByRole('button', {name:'Abbrechen', exact:true});
  const toolButton = name => page.getByRole('button', {name, exact:true});
  const toolKeys = [['m','Marker'], ['r','Radierer'], ['t','Text'], ['s','Stift'], ['a','Auswahl']];
  const selection = toolButton('Auswahl');
  const dragOnBlankCanvas = async (x, y) => {
    await page.mouse.move(1000, 740);
    await page.mouse.down();
    await page.mouse.move(x, y, {steps:10});
    await page.mouse.up();
  };
  await page.mouse.click(1000, 740);
  for (const [key, name] of toolKeys) {
    await page.keyboard.press(key);
    assert.equal(await toolButton(name).getAttribute('aria-pressed'), 'true', key + ' auf der Arbeitsfläche');
  }
  await select(first);
  await openReset.click();
  await resetDialog.waitFor();
  await page.keyboard.press('s');
  assert.equal(await selection.getAttribute('aria-pressed'), 'true', 'S beim Öffnen des Reset-Dialogs');
  const cancelHasFocus = await cancelReset.evaluate(button => button === document.activeElement);
  await page.keyboard.press('Delete');
  if (!cancelHasFocus) {
    await cancelReset.focus();
    await page.keyboard.press('Delete');
  }
  await cancelReset.focus();
  for (const [key] of toolKeys) {
    await page.keyboard.press(key);
    assert.equal(await selection.getAttribute('aria-pressed'), 'true', key + ' mit Fokus auf Abbrechen');
  }
  await page.keyboard.press('Enter');
  await resetDialog.waitFor({state:'detached'});
  await assertScores(1, 2);
  assert.equal(await selection.getAttribute('aria-pressed'), 'true');
  await dragOnBlankCanvas(1080, 740);
  await page.keyboard.press('s');
  assert.equal(await toolButton('Stift').getAttribute('aria-pressed'), 'true');
  await dragOnBlankCanvas(1000, 820);
  await selection.click();
  await select(first);

  await openReset.click();
  await page.keyboard.press('Escape');
  await resetDialog.waitFor({state:'detached'});
  await assertScores(1, 2);
  await openReset.click();
  await resetDialog.getByRole('button', {name:'Zurücksetzen', exact:true}).click();
  await counter(first).filter({hasText:/^0$/}).waitFor();
  await assertScores(0, 2);
  await counter(first).click();
  await counter(first).filter({hasText:/^1$/}).waitFor();
  allowSwitch=true;
  await next.click();
  await sheet(first).waitFor({state:'detached'});
  assert.deepEqual(prompts,[prompts[0],prompts[0]]);
  const board=await (await page.request.get(origin+'/api/archive/lessons/lesson-start/board')).json();
  const strokes = board.elements.filter(element => element.type === 'freedraw' && !element.isDeleted);
  assert.equal(strokes.length, 1, 'Nur der Stiftzug nach der erneuten Werkzeugwahl wird gespeichert.');
  // The selection drag was horizontal. Only the subsequent vertical pen stroke may survive.
  const [dx, dy] = strokes[0].points.at(-1);
  assert.ok(Math.abs(dx) < 1 && dy > 10, 'Der gespeicherte Strich stammt vom vertikalen Stiftzug.');
  assert.equal(board.interactiveHtmlStates[first].state,1);
  assert.equal(board.interactiveHtmlStates[second],undefined);
  const answers=sheet(worksheetId).frameLocator('iframe').locator('[data-tafelraum-page] textarea');
  const inputs=sheet(worksheetId).frameLocator('iframe').locator('input');
  const values=['A','B','C','D','E','F','G'];
  for (const [index,value] of values.entries()) await inputs.nth(index).fill(value);
  await answers.nth(0).fill('Erste Antwort');
  await answers.nth(1).fill('Zweite Antwort');
  // Switch with the last field still focused, before a periodic autosave is needed.
  await current.click();
  await sheet(worksheetId).waitFor({state:'detached'});
  const saved=await (await page.request.get(origin+'/api/archive/lessons/lesson-next/board')).json();
  const fields=saved.interactiveHtmlStates[worksheetId].state.fields;
  assert.equal(fields['textarea:textarea:answer'].value,'Erste Antwort');
  assert.equal(fields['textarea:textarea:answer:2'].value,'Zweite Antwort');
  const keys=['a','a:4','a:2','a:3','b:2','b','b:3'];
  assert.deepEqual(keys.map(key=>fields['input:text:'+key].value),values);
  await counter(first).filter({hasText:/^1$/}).waitFor();
  await counter(second).filter({hasText:/^0$/}).waitFor();
  assert.equal(boardReads, 2, 'Rückkehr zur Stunde liest das gespeicherte Board neu');
  await next.click();
  await sheet(first).waitFor({state:'detached'});
  assert.equal(prompts.length,2,'A clean revisit must not warn');
  const restored=await (await answers.first().elementHandle()).ownerFrame();
  await restored.waitForFunction(()=>document.querySelectorAll('textarea')[1]?.value==='Zweite Antwort');
  assert.equal(await answers.first().inputValue(),'Erste Antwort');
  assert.equal(await answers.nth(1).inputValue(),'Zweite Antwort');
  assert.deepEqual(await inputs.evaluateAll(nodes=>nodes.map(node=>node.value)),values);
  console.log('Zwei Formularseiten mit gleichnamigen Feldern nach direktem Stundenwechsel wiederhergestellt.');
  console.log('Zwei Instanzen, Merken, Abbruch, bestätigter Stundenwechsel, Archiv und Wiederöffnen bestanden.');
  await current.click();
  await counter(first).filter({hasText:/^1$/}).waitFor();
  assert.equal(boardReads, 3, 'Jede erneut geöffnete Tafel hat einen eigenen Ladevorgang');
  await page.reload();
  await counter(first).filter({hasText:/^1$/}).waitFor();
  await counter(second).filter({hasText:/^0$/}).waitFor();
  assert.equal(boardReads, 4, 'Reload liest das Board mit neuen Frame-Instanzen neu');
  await page.getByRole('button',{name:'Auswahl',exact:true}).click();
  await counter(first).click();
  await counter(first).filter({hasText:/^2$/}).waitFor();
  await select(first);
  await toolButton('Interaktives Material fokussieren').click();
  const spotlight = page.locator('.element-focus-layer').first();
  await spotlight.waitFor();
  await openReset.click();
  await resetDialog.waitFor();
  assert.ok(await spotlight.isVisible(), 'Opening the reset dialog keeps material focus');
  await page.keyboard.press('Escape');
  await resetDialog.waitFor({state:'detached'});
  assert.ok(await spotlight.isVisible(), 'Escape cancels reset without exiting material focus');
  await page.keyboard.press('Escape');
  await spotlight.waitFor({state:'detached'});
  await select(first);
  await openReset.click();
  await cancelReset.click();
  await page.keyboard.press('Delete');
  await sheet(first).waitFor({state:'detached'});
  assert.equal(await counter(second).innerText(), '0');
  console.log('Tastatur im Reset-Dialog und normales Löschen nach Schließen bestanden.');

  // Delay one genuine Room submission until both windows have edited the same branch.
  const teacher={answers:{page:{teacher:'A'}}};
  const merged={answers:{page:{teacher:'A',room:'B'}}};
  const apply = state => sheet(second).locator('iframe').evaluate((frame,value)=>{
    frame.contentWindow.postMessage({type:'tafelraum:interactive-apply',state:value},'*');
  },state);
  await apply({});
  await counter(second).filter({hasText:'{}'}).waitFor();
  const opened = page.waitForEvent('popup');
  await page.getByRole('button',{name:'Raumansicht starten'}).click();
  const room = await opened;
  await page.getByRole('button',{name:/^Room Canvas,/}).click();
  await page.getByRole('button',{name:'Tafelfläche live zeigen'}).click();
  const output=room.locator(`[data-room-material-id="${second}"]`).frameLocator('iframe').getByRole('button');
  await output.filter({hasText:'{}'}).waitFor({timeout:15000});
  await room.evaluate(() => {
    const send = BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage = function(message) {
      if (message.type !== 'material-state') return send.call(this,message);
      BroadcastChannel.prototype.postMessage = send;
      window.releaseRoomEdit = () => send.call(this,message);
    };
  });
  await output.click();
  await output.filter({hasText:'"room":"B"'}).waitFor({timeout:5000});
  await room.waitForFunction(()=>Boolean(window.releaseRoomEdit),null,{timeout:5000});
  await apply(teacher);
  await counter(second).filter({hasText:JSON.stringify(teacher)}).waitFor();
  await output.filter({hasText:JSON.stringify(teacher)}).waitFor();
  await room.evaluate(()=>window.releaseRoomEdit());
  await counter(second).filter({hasText:JSON.stringify(merged)}).waitFor();
  await output.filter({hasText:JSON.stringify(merged)}).waitFor();
  await room.close();
  const deadline=Date.now()+10000;
  let persisted;
  do {
    persisted=(await (await page.request.get(boardUrl)).json()).interactiveHtmlStates?.[second]?.state;
    if (persisted?.answers?.page?.room==='B') break;
    await new Promise(resolve=>setTimeout(resolve,100));
  } while (Date.now()<deadline);
  assert.deepEqual(persisted,merged);
  await page.reload();
  await counter(second).filter({hasText:JSON.stringify(merged)}).waitFor();
  console.log('Gleichzeitig angelegte verschachtelte Antworten nach Archivspeicherung und Reload erhalten.');

  if (!await next.isVisible()) await page.getByRole('button',{name:'Unterricht öffnen',exact:true}).click();
  await next.click();
  const teacherAnswer=answers.first(), teacherOtherAnswer=answers.nth(1);
  await teacherAnswer.fill('');
  const roomOpened=page.waitForEvent('popup');
  await page.getByRole('button',{name:'Raumansicht starten'}).click();
  const worksheetRoom=await roomOpened;
  await page.getByRole('button',{name:/^Room Canvas,/}).click();
  await page.getByRole('button',{name:'Tafelfläche live zeigen'}).click();
  const roomSheet=worksheetRoom.locator(`[data-room-material-id="${worksheetId}"]`).frameLocator('iframe');
  const roomAnswers=roomSheet.locator('textarea');
  const roomAnswer=roomAnswers.first();
  const waitForValue=async (field,value)=>{
    const node=await field.elementHandle();
    const frame=await node.ownerFrame();
    await frame.waitForFunction(({node,value})=>node.value===value,{node,value});
  };
  // Initial values can render before the host acknowledges Room input.
  // Wait for this worksheet to accept edits before withholding teacher frames.
  await worksheetRoom.locator(`[data-room-material-id="${worksheetId}"] .live-interactive-material__surface:not([inert])`).waitFor();
  await waitForValue(roomAnswers.nth(1),'Zweite Antwort');
  assert.equal(await roomAnswer.inputValue(),'');
  const holdRoomFrames=()=>page.evaluate(()=>{
    const send=BroadcastChannel.prototype.postMessage;
    const frames=[];
    BroadcastChannel.prototype.postMessage=function(message){
      if(message.type==='frame') frames.push([this,message]);
      else send.call(this,message);
    };
    window.heldRoomFrames=frames;
    window.sendHeldRoomFrame=index=>{
      const [channel,message]=frames[index];
      send.call(channel,message);
    };
    window.releaseRoomFrames=(latestOnly=false)=>{
      BroadcastChannel.prototype.postMessage=send;
      const outgoing=latestOnly?frames.slice(-1):frames;
      for(const [channel,message] of outgoing)send.call(channel,message);
    };
  });
  const firstKey='textarea:textarea:answer', secondKey='textarea:textarea:answer:2';
  const otherEdit='Parallel auf der Lehrerfläche';
  await holdRoomFrames();
  try {
    await worksheetRoom.bringToFront();
    await roomAnswer.fill('x');
    await waitForValue(teacherAnswer,'x');
    await page.waitForFunction(({worksheetId,firstKey})=>window.heldRoomFrames.some(([,message])=>
      message.scene.materials?.some(({roomLocalId,state})=>roomLocalId===worksheetId&&state.fields?.[firstKey]?.value==='x')),
      {worksheetId,firstKey});
    await teacherOtherAnswer.fill(otherEdit);
    await worksheetRoom.bringToFront();
    await roomAnswer.fill('');
    assert.equal(await roomAnswer.inputValue(),'');
    assert.equal(await roomAnswer.evaluate(node=>node===document.activeElement),true);
    // Leaving the field before the echo must not resurrect the deleted text.
    await roomAnswer.blur();
  } finally {
    await page.evaluate(()=>window.releaseRoomFrames());
  }
  await waitForValue(roomAnswers.nth(1),otherEdit);
  const lesson=catalog.catalog.lessons.find(({id})=>id==='lesson-next');
  const boardFile=path.join(archive,'faecher',lesson.subjectId,'reihen',lesson.seriesId,'stunden',lesson.id,'board','scene.json');
  const readFields=snapshot=>{
    const fields=snapshot.interactiveHtmlStates?.[worksheetId]?.state?.fields;
    return [fields?.[firstKey]?.value,fields?.[secondKey]?.value];
  };
  const expected=['',otherEdit];
  const waitForBoard=async (readValues,wanted)=>{
    const deadline=Date.now()+5000;
    let actual;
    do {
      actual=readValues(JSON.parse(await readFile(boardFile,'utf8')));
      if(actual.every((value,index)=>value===wanted[index]))break;
      await new Promise(resolve=>setTimeout(resolve,100));
    } while(Date.now()<deadline);
    return actual;
  };
  const onDisk=await waitForBoard(readFields,expected);
  const apiFields=readFields(await (await page.request.get(origin+'/api/archive/lessons/lesson-next/board')).json());
  // Read the saved board in a fresh teacher page while the existing Room stays live for the burst.
  const reopenedPage=await page.context().newPage();
  reopenedPage.setDefaultTimeout(10000);
  await reopenedPage.goto(page.url());
  const reopenedAnswers=reopenedPage.locator(`.interactive-html-canvas-frame[data-canvas-element-id="${worksheetId}"]`)
    .frameLocator('iframe').locator('textarea');
  const reopenedLesson=reopenedPage.locator('.lesson-link').filter({hasText:'Zweite Stunde'});
  await reopenedPage.getByRole('button',{name:/^Unterricht (öffnen|schließen)$/}).waitFor();
  const openArchive=reopenedPage.getByRole('button',{name:'Unterricht öffnen',exact:true});
  if (await openArchive.isVisible()) await openArchive.click();
  await reopenedLesson.click();
  await waitForValue(reopenedAnswers.nth(1),otherEdit);
  const reopened=await reopenedAnswers.evaluateAll(fields=>fields.map(field=>field.value));
  await reopenedPage.close();
  assert.deepEqual({onDisk,apiFields,reopened},{onDisk:expected,apiFields:expected,reopened:expected},
    'Room leert das Feld vor dem verzögerten Echo. Archivdatei, Board-API und Reload müssen den letzten Stand enthalten.');
  await waitForValue(roomAnswer,'');
  console.log('Room-Leerung vor dem Echo und paralleles Lehrerfeld in Archivdatei, Board-API und beim erneuten Öffnen erhalten.');

  await worksheetRoom.evaluate(()=>{
    const send=BroadcastChannel.prototype.postMessage;
    window.sentRoomEdits=0;
    BroadcastChannel.prototype.postMessage=function(message){
      if(message.type==='material-state')window.sentRoomEdits++;
      send.call(this,message);
    };
  });
  const parallelValue='Lehrereingabe im Nebenfeld', parallelKey='input:text:a:4';
  await holdRoomFrames();
  try {
    await worksheetRoom.bringToFront();
    await roomAnswer.fill('x');
    await waitForValue(teacherAnswer,'x');
    await inputs.nth(1).fill(parallelValue);
    const mixedFrame=await (await page.waitForFunction(({worksheetId,firstKey,parallelKey,parallelValue})=>
      window.heldRoomFrames.findIndex(([,message])=>message.scene.materials?.some(({roomLocalId,state})=>
        roomLocalId===worksheetId&&state.fields?.[firstKey]?.value==='x'&&state.fields?.[parallelKey]?.value===parallelValue))+1,
      {worksheetId,firstKey,parallelKey,parallelValue})).jsonValue()-1;
    await worksheetRoom.bringToFront();
    await roomAnswer.fill('');
    await waitForValue(teacherAnswer,'');
    await page.evaluate(index=>window.sendHeldRoomFrame(index),mixedFrame);
    await waitForValue(roomSheet.locator('input').nth(1),parallelValue);
    assert.deepEqual(await roomAnswer.evaluate(node=>[node===document.activeElement,node.value]),[true,'']);
    assert.equal(await worksheetRoom.evaluate(()=>window.sentRoomEdits),2,
      'Die Bestätigung eines älteren Mischstands darf aus dem geschützten Fokuswert keine dritte Room-Eingabe erzeugen.');
  } finally {
    await page.evaluate(()=>window.releaseRoomFrames(true));
  }
  console.log('Verspäteter Mischstand übernimmt das Lehrerfeld und erzeugt keine dritte Room-Eingabe.');

  // Hold the teacher iframe's apply receipts until all successive Room edits have reached the host.
  await sheet(worksheetId).locator('iframe').evaluate(iframe=>{
    const [channel]=window.heldRoomFrames[0];
    const source=iframe.contentWindow;
    const receipts=[];
    window.receivedRoomEdits=[];
    const countEdits=({data})=>{
      if(data.type==='material-state')window.receivedRoomEdits.push(data);
    };
    const hold=event=>{
      if(event.source!==source||event.data?.type!=='tafelraum:interactive-state'||event.data.origin!=='apply')return;
      event.stopImmediatePropagation();
      receipts.push(event);
    };
    channel.addEventListener('message',countEdits);
    window.addEventListener('message',hold,true);
    window.heldTeacherReceipts=receipts;
    window.releaseTeacherReceipts=()=>{
      window.removeEventListener('message',hold,true);
      channel.removeEventListener('message',countEdits);
      for(const {data,source,origin} of receipts)window.dispatchEvent(new MessageEvent('message',{data,source,origin}));
    };
  });
  const enterBurst=(roomAnswer,edits)=>roomAnswer.evaluate((answer,edits)=>{
    const other=document.querySelector('input');
    for(const [target,value] of edits){
      const field=target==='answer'?answer:other;
      field.value=value;
      field.dispatchEvent(new InputEvent('input',{bubbles:true}));
    }
  },edits);
  const burstValue='Room-Burst';
  try {
    await worksheetRoom.bringToFront();
    await roomAnswer.click();
    await enterBurst(roomAnswer,[['answer','a'],['input',burstValue],['answer','ab'],['answer','a'],['answer','']]);
    await page.waitForFunction(()=>window.receivedRoomEdits.length===5&&window.heldTeacherReceipts.length>0);
  } finally {
    await page.evaluate(()=>window.releaseTeacherReceipts());
  }
  const readBurst=snapshot=>[...readFields(snapshot),snapshot.interactiveHtmlStates[worksheetId].state.fields['input:text:a'].value];
  assert.deepEqual(await waitForBoard(readBurst,['',otherEdit,burstValue]),['',otherEdit,burstValue],
    'Fünf Room-Eingaben vor der ersten Lehrerbestätigung müssen in Eingabereihenfolge gespeichert werden.');
  await waitForValue(roomSheet.locator('input').first(),burstValue);
  assert.deepEqual(await roomAnswer.evaluate(node=>[node===document.activeElement,node.value,node.selectionStart]),[true,'',0]);
  console.log('Fünf Room-Eingaben vor der Lehrerbestätigung mit Fokus und Archiv bestanden.');

  const heldStateRevision=(value,after=0)=>page.waitForFunction(({worksheetId,firstKey,value,after})=>
    window.heldRoomFrames.at(-1)?.[1].scene.materials?.find(({roomLocalId,stateRevision,state})=>
      roomLocalId===worksheetId&&stateRevision>=after&&state.fields?.[firstKey]?.value===value)?.stateRevision,
    {worksheetId,firstKey,value,after});
  await roomAnswer.blur();
  await holdRoomFrames();
  let initialRevision;
  try {
    await page.bringToFront();
    await teacherAnswer.fill('A');
    await teacherAnswer.blur();
    initialRevision=await (await heldStateRevision('A')).jsonValue();
  } finally {
    await page.evaluate(()=>window.releaseRoomFrames());
  }
  await waitForValue(roomAnswer,'A');
  await holdRoomFrames();
  try {
    await worksheetRoom.bringToFront();
    await enterBurst(roomAnswer,[['answer','B'],['answer','A'],['answer','B']]);
    await heldStateRevision('B',initialRevision+3);
  } finally {
    // Coalesce the three real host projections into the last B delivered to Room.
    await page.evaluate(()=>window.releaseRoomFrames(true));
  }
  await page.bringToFront();
  await teacherAnswer.fill('A');
  await teacherAnswer.blur();
  await waitForValue(roomAnswer,'A');
  assert.deepEqual(await waitForBoard(readBurst,['A',otherEdit,burstValue]),['A',otherEdit,burstValue]);
  await worksheetRoom.close();
  await page.reload();
  await waitForValue(inputs.first(),burstValue);
  await waitForValue(teacherAnswer,'A');
  assert.deepEqual(await answers.evaluateAll(fields=>fields.map(field=>field.value)),['A',otherEdit]);
  console.log('Auf das zusammengefasste Echo A → B → A → B folgt ein echtes Lehrer-A, auch nach Reload.');
  // Same native placement, new source. Hold a real Room edit until its
  // originating frame is gone, then verify both replacement and undo.
  await openFixture('lesson-next');
  const placement=await page.evaluate(async asset=>{
    const {api,port}=window.clipFixture;
    await port.placeInteractiveHtml(asset,{clientX:440,clientY:440});
    return api.getSceneElements().find(e=>e.customData?.interactiveHtmlId===asset.id).id;
  },revisionAsset('original'));
  const teacherFrame=sheet(placement).frameLocator('iframe');
  const revisionPopup=page.waitForEvent('popup');
  await page.getByRole('button',{name:'Raumansicht starten'}).click();
  const revisionRoom=await revisionPopup;
  await page.getByRole('button',{name:/^Room Canvas,/}).click();
  await page.getByRole('button',{name:'Tafelfläche live zeigen'}).click();
  const roomFrame=revisionRoom.locator(`[data-room-material-id="${placement}"]`).frameLocator('iframe');
  const replace=id=>page.evaluate(({placement,asset})=>{
    const {port}=window.clipFixture;
    return port.executeAgentCommand({type:'apply',expectedRevision:port.inspectAgentCanvas().revision,
      operations:[{type:'material',key:'updated',path:asset.id,replaceElementId:placement}]},
      new Map([[asset.id,{kind:'interactive',asset}]]));
  },{placement,asset:revisionAsset(id)});
  await teacherFrame.locator('textarea').fill('Antwort');
  await teacherFrame.locator('textarea').blur();
  await waitForValue(roomFrame.locator('textarea'),'Antwort');
  const dialog=page.locator('dialog.html-replacement-dialog');
  const undoSwap=page.getByRole('button',{name:'Austausch rückgängig',exact:true});
  await page.evaluate(()=>{document.documentElement.dataset.theme='dark'});
  const pending=replace('incompatible');
  await dialog.waitFor();
  assert.ok((await dialog.boundingBox()).height<340);
  for (const button of await dialog.getByRole('button').all()) {
    const {height}=await button.boundingBox();
    assert.ok(height>=40 && height<70, 'dialog button height '+height);
  }
  if(process.env.DIALOG_SCREENSHOT)await dialog.screenshot({path:process.env.DIALOG_SCREENSHOT});
  await dialog.getByRole('button',{name:'Abbrechen'}).click();
  const incompatible=await pending;
  assert.equal(incompatible.applied,false);
  assert.match(incompatible.error,/Austausch abgebrochen/);
  await waitForValue(teacherFrame.locator('textarea'),'Antwort');
  await revisionRoom.evaluate(()=>{
    const send=BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage=function(message){
      if(message.type!=='material-state')return send.call(this,message);
      BroadcastChannel.prototype.postMessage=send;
      this.addEventListener('message',event=>{
        if(event.data.type==='material-error'&&event.data.instanceId===message.instanceId)window.staleEditRejected=true;
      });
      window.releaseStaleEdit=()=>send.call(this,message);
    };
  });
  await revisionRoom.bringToFront();
  await roomFrame.locator('textarea').fill('Verspätet');
  await revisionRoom.waitForFunction(()=>!!window.releaseStaleEdit);
  const updated=await replace('revision');
  assert.ok(updated.persisted&&updated.undo,JSON.stringify(updated));
  for(const frame of [teacherFrame,roomFrame]){
    await frame.locator('h1',{hasText:'revision'}).waitFor();
    await waitForValue(frame.locator('textarea'),'Antwort');
  }
  await revisionRoom.evaluate(()=>window.releaseStaleEdit());
  await revisionRoom.waitForFunction(()=>window.staleEditRejected);
  const undone=await page.evaluate(({revision,id})=>window.clipFixture.port.executeAgentCommand({
    type:'undo',expectedRevision:revision,undoId:id}),updated.undo);
  assert.ok(undone.persisted,JSON.stringify(undone));
  for(const frame of [teacherFrame,roomFrame]){
    await frame.locator('h1',{hasText:'original'}).waitFor();
    await waitForValue(frame.locator('textarea'),'Antwort');
  }
  const [changed]=await Promise.all([replace('incompatible'),
    dialog.getByRole('button',{name:'Trotzdem austauschen'}).click()]);
  assert.ok(changed.persisted,JSON.stringify(changed));
  for(const frame of [teacherFrame,roomFrame]){
    await frame.locator('h1',{hasText:'incompatible'}).waitFor();
    await waitForValue(frame.locator('textarea'),'');
  }
  await undoSwap.click();
  for(const frame of [teacherFrame,roomFrame]){
    await frame.locator('h1',{hasText:'original'}).waitFor();
    await waitForValue(frame.locator('textarea'),'Antwort');
  }
  await teacherFrame.locator('textarea').fill('');
  await teacherFrame.locator('textarea').blur();
  await waitForValue(roomFrame.locator('textarea'),'');
  assert.ok((await replace('incompatible')).persisted);
  await teacherFrame.locator('h1',{hasText:'incompatible'}).waitFor();
  const empty=await replace('original');
  assert.ok(empty.persisted,JSON.stringify(empty));
  await teacherFrame.locator('h1',{hasText:'original'}).waitFor();
  await waitForValue(teacherFrame.locator('textarea'),'');
  await page.evaluate(id=>window.clipFixture.port.executeAgentCommand({type:'apply',
    expectedRevision:window.clipFixture.port.inspectAgentCanvas().revision,
    operations:[{type:'select',elementIds:[id]}]}),placement);
  await remember.click();
  assert.equal(await remember.getAttribute('aria-pressed'),'false');
  await teacherFrame.locator('textarea').fill('Nur temporär');
  await teacherFrame.locator('textarea').blur();
  await waitForValue(roomFrame.locator('textarea'),'Nur temporär');
  const temporaryEdit=await replace('revision');
  assert.ok(temporaryEdit.persisted,JSON.stringify(temporaryEdit));
  await teacherFrame.locator('h1',{hasText:'revision'}).waitFor();
  await waitForValue(teacherFrame.locator('textarea'),'Nur temporär');
  await page.evaluate(()=>window.clipFixture.port.flushPersistence());
  await undoSwap.click();
  for(const frame of [teacherFrame,roomFrame]){
    await frame.locator('h1',{hasText:'original'}).waitFor();
    await waitForValue(frame.locator('textarea'),'Nur temporär');
  }
  await page.evaluate(()=>window.clipFixture.port.flushPersistence());
  const finalBoard=await (await page.request.get(origin+'/api/archive/lessons/lesson-next/board')).text();
  assert.ok(finalBoard.includes(placement) && !finalBoard.includes('Nur temporär'));
  await revisionRoom.close();
  // Closing the window precedes the host handing playback back to the teacher.
  await page.waitForFunction(()=>!window.clipFixture.room.state.active);
  await teacherFrame.locator('textarea').fill('');
  await teacherFrame.locator('textarea').blur();
  await page.waitForFunction(async id=>{
    const live=await import('/src/canvas/interactive-html-live.ts');
    return Object.values(live.getInteractiveHtmlState(id)?.fields??{}).some(field=>field.value==='');
  },placement);
  const toFilm=await replace('film');
  assert.ok(toFilm.persisted,JSON.stringify(toFilm));
  await teacherFrame.getByRole('button',{name:'Seek'}).click();
  await page.waitForFunction(async id=>{
    const live=await import('/src/canvas/interactive-html-live.ts');
    return live.isHtmlPlayback(id)&&live.getInteractiveHtmlState(id)?.position===17;
  },placement);
  const filmSwap=await replace('revision');
  assert.ok(filmSwap.persisted && filmSwap.undo,JSON.stringify(filmSwap));
  await teacherFrame.locator('textarea').waitFor();
  await undoSwap.click();
  await teacherFrame.locator('output',{hasText:'17'}).waitFor();
  await page.waitForFunction(async id=>{
    const live=await import('/src/canvas/interactive-html-live.ts');
    return live.isHtmlPlayback(id)&&live.getInteractiveHtmlState(id)?.position===17&&!live.interactiveHtmlApplyPending(id);
  },placement);
  const stale=await replace('revision');
  assert.ok(stale.undo,JSON.stringify(stale));
  await teacherFrame.locator('textarea').fill('Neue Antwort');
  await teacherFrame.locator('textarea').blur();
  await page.waitForFunction(revision=>window.clipFixture.port.inspectAgentCanvas().revision!==revision,stale.undo.revision);
  const refused=await page.evaluate(({revision,id})=>window.clipFixture.port.executeAgentCommand({
    type:'undo',expectedRevision:revision,undoId:id}),stale.undo);
  assert.equal(refused.applied,false);
  await waitForValue(teacherFrame.locator('textarea'),'Neue Antwort');
  console.log('HTML-Quellenwechsel und Undo in Regie und Room, Nachfrage nur bei drohendem Eingabeverlust.');
} finally {
  await browser?.close();
  await server.close();
  await rm(temporary,{recursive:true,force:true});
}
