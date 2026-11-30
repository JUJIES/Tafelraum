import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createArchiveMiddleware} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const engine=process.argv[2]??'chromium';
const out=root+'output/room-text-input/'+engine+'/';
await mkdir(out, {recursive:true});
const require = createRequire(root + 'prototypes/surface-shell-a-b/package.json');
const {createServer} = await import(require.resolve('vite'));
const {default:react} = await import(require.resolve('@vitejs/plugin-react'));
const pw = require('playwright');
const archiveRoot = await mkdtemp(out + 'archive-');
let archive;
const server = await createServer({
  configFile:false, root:root + 'prototypes/surface-shell-a-b', cacheDir:root + 'output/room-text-input/chromium/vite-cache',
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
  await writeFile(htmlPath + '/index.html','<!doctype html><meta charset="utf-8"><title>Scrolltest</title><style>body{background:white;color:black}</style><main style="height:1600px">Scrollbares Testblatt<label>Antwort <input id="answer" value="Alpha Beta"></label><p><textarea id="notes">Zeile eins</textarea></p><div id="free" contenteditable="true">Freitext</div></main>');
  archive = createArchiveMiddleware(engineArchive);
  const browser = await pw[engine].launch({headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1920,height:1050}, hasTouch:true, deviceScaleFactor:2});
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/src/live/clip.browser.html?lesson=lesson-start&theme=dark');
    await page.waitForFunction(() => window.clipFixture?.api && window.clipFixture.port && !window.clipFixture.api.getAppState().isLoading);
    await page.getByRole('button',{name:'Lange Textbox',exact:true}).click();
    const template=await page.evaluate(()=>window.clipFixture.api.getSceneElements().find(e=>e.type==='text'));
    await page.evaluate(()=>window.clipFixture.port.placeInteractiveHtml({archiveMaterialPath:'material/interaktiv/scroll-test',id:'scroll-test',lessonId:'lesson-start',entry:'index.html',title:'Eingabeprüfung',print:null,defaultViewport:{width:600,height:448}},{clientX:800,clientY:460}));
    await page.frameLocator('.interactive-html-canvas-frame iframe').locator('#answer').waitFor();
    await page.evaluate(template=>{
      const api=window.clipFixture.api,sheet=api.getSceneElements().find(e=>e.customData?.materialKind==='interactive-html');
      const note={...template,id:'answer-note',x:sheet.x+70,y:sheet.y+230,width:220,height:32,fontSize:24,text:'Notiz auf Papier',originalText:'Notiz auf Papier',strokeColor:'#171717',angle:0,customData:{interactiveHtmlScrollAnchor:{materialId:sheet.id,x:0,y:0}},groupIds:['tafelraum-image-annotations:'+sheet.id]};
      api.updateScene({elements:[sheet,note],appState:{selectedElementIds:{},selectedGroupIds:{},editingGroupId:null}});
    },template);
    const popup=page.waitForEvent('popup');await page.evaluate(()=>window.clipFixture.room.start());const room=await popup;room.setDefaultTimeout(15000);
    room.on('pageerror',e=>errors.push(e.message));
    const teacher=await (await page.locator('.interactive-html-canvas-frame iframe').elementHandle()).contentFrame();
    const sheet=room.locator('[data-room-material-id]');await sheet.waitFor();
    const front=await (await sheet.locator('iframe').elementHandle()).contentFrame();
    const field=front.locator('#answer');await field.waitFor();
    const tool=async name=>room.getByRole('button',{name,exact:true}).click();
    const toggle=room.getByRole('button',{name:'Werkzeugleiste einblenden'});if(await toggle.isVisible())await toggle.click();
    const editor=p=>p.getByRole('dialog').getByRole('textbox');
    const saved=text=>page.waitForFunction(t=>window.clipFixture.api.getSceneElements().find(e=>e.id==='answer-note')?.originalText===t,text);
    await tool('Hand');
    await teacher.evaluate(()=>scrollTo(0,115));
    await teacher.waitForFunction(()=>scrollY===115);
    await front.waitForFunction(()=>scrollY===115);
    // The iframe scroll event and the SVG annotation update cross a window boundary.
    await room.waitForFunction(()=>Number(document.querySelector('[data-room-text-note]')?.parentElement
      ?.getAttribute('transform')?.match(/translate\([^ ]+ ([-.0-9]+)/)?.[1])===-115);
    for(const mode of ['Hand','Auswahl']){
      await tool(mode);const rect=await room.locator('[data-room-text-note]').boundingBox();
      const x=rect.x+25,y=rect.y+rect.height/2;
      if(mode==='Hand'){
        const note=room.locator('[data-room-text-note]');
        await note.tap();await note.tap();
      }else{
        await room.touchscreen.tap(x,y);await room.waitForTimeout(65);await room.touchscreen.tap(x,y);
      }
      await editor(room).waitFor();
      assert.deepEqual(await editor(room).evaluate(e=>[document.activeElement===e,getComputedStyle(e).caretColor]),[true,'rgb(23, 23, 23)']);
      if(mode==='Hand'){
        const samples=new Set();
        for(let i=0;i<9;i++){
          samples.add((await editor(room).screenshot({caret:'initial'})).toString('base64'));
          await room.waitForTimeout(140);
        }
        assert.ok(samples.size>1,'Der fokussierte Schreibcursor muss sichtbar blinken');
      }
      await editor(room).fill('Vorne '+mode);await room.getByRole('button',{name:'Übernehmen',exact:true}).click();
      await saved('Vorne '+mode);await editor(room).waitFor({state:'hidden'});console.log('Room',mode,'OK');
    }
    await page.bringToFront();await page.getByRole('button',{name:'Auswahl',exact:true}).click();
    const rect=await page.locator('[data-canvas-text-note]').first().boundingBox();
    await page.mouse.dblclick(rect.x+20,rect.y+rect.height/2);
    await editor(page).fill('Lehrer korrigiert');await page.getByRole('button',{name:'Übernehmen',exact:true}).click();await saved('Lehrer korrigiert');
    await room.getByText('Lehrer korrigiert',{exact:true}).waitFor();
    await room.bringToFront();
    await tool('Hand');
    await room.locator('[data-room-text-note]').dblclick();
    await editor(room).fill('Entwurf vor dem Clipwechsel');
    await page.evaluate(()=>{
      const s=window.clipFixture.api.getSceneElements().find(e=>e.customData?.materialKind==='interactive-html');
      window.clipFixture.room.showClip({id:'draft-clip',number:1,x:s.x,y:s.y,width:s.width,height:s.height});
    });
    await editor(room).waitFor({state:'hidden'});
    await saved('Lehrer korrigiert');
    await page.evaluate(()=>window.clipFixture.room.setCanvas());
    await room.locator('.live-view-canvas.is-clip').waitFor({state:'hidden'});
    await room.locator('[data-room-text-note]').dblclick();
    assert.equal(await editor(room).inputValue(),'Entwurf vor dem Clipwechsel');
    await room.getByRole('button',{name:'Übernehmen',exact:true}).click();
    await saved('Entwurf vor dem Clipwechsel');
    await editor(room).waitFor({state:'hidden'});
    await room.locator('[data-room-text-note]').dblclick();
    await editor(room).fill('x'.repeat(50001));
    await room.getByRole('alert').filter({hasText:'50.000 Zeichen'}).waitFor();
    assert.equal(await room.getByRole('button',{name:'Übernehmen',exact:true}).isDisabled(),true);
    await editor(room).fill('Entwurf aus dem Raum');
    await page.evaluate(()=>{
      const api=window.clipFixture.api;
      api.updateScene({elements:api.getSceneElements().map(e=>e.id==='answer-note'
        ?{...e,text:'Zeitgleich geändert',originalText:'Zeitgleich geändert',version:e.version+1,versionNonce:e.versionNonce+1}:e)});
    });
    await room.getByRole('button',{name:'Übernehmen',exact:true}).click();
    await room.getByRole('dialog').getByRole('alert').waitFor();
    assert.equal(await editor(room).inputValue(),'Entwurf aus dem Raum');
    await saved('Zeitgleich geändert');
    await room.getByRole('button',{name:'Abbrechen',exact:true}).click();
    await page.evaluate(()=>window.clipFixture.port.flushPersistence());
    const board=await page.evaluate(async()=>await (await fetch('/api/archive/lessons/lesson-start/board')).text());
    assert.ok(board.includes('Zeitgleich geändert'),'Die bearbeitete Notiz fehlt im gespeicherten Stundenstand');
    // The worksheet fields are at the top. Bring that part of the paper back
    // into view before exercising form input independently of annotation editing.
    await teacher.evaluate(()=>scrollTo(0,0));
    await front.evaluate(()=>scrollTo(0,0));
    await front.waitForFunction(()=>scrollY===0);
    await tool('Hand');await front.locator('#free').click();await room.keyboard.press('End');await room.keyboard.press('Enter');await room.keyboard.type('Zwei');
    await teacher.waitForFunction(()=>document.querySelector('#free').innerText==='Freitext\nZwei');
    console.log('Lehrer + Room, Scrollstand 115, mehrzeiliger Freitext OK');
    const notes=front.locator('#notes');
    await notes.fill('ä'.repeat(36000));
    await room.getByRole('alert').filter({hasText:'Eingabe zu groß'}).waitFor();
    assert.equal(await teacher.locator('#notes').inputValue(),'Zeile eins');
    await notes.fill('Gekürzt');
    await teacher.waitForFunction(()=>document.querySelector('#notes').value==='Gekürzt');
    await room.getByRole('alert').filter({hasText:'Eingabe zu groß'}).waitFor({state:'hidden'});
    console.log('Clipwechsel mit wiederhergestelltem Entwurf und UTF-8-Größenwarnung OK');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}finally{await server.close();await rm(archiveRoot,{recursive:true,force:true});}
