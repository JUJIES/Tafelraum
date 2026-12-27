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
  configFile:false, root:root + 'prototypes/surface-shell-a-b', cacheDir:out + 'vite-cache',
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
  await writeFile(htmlPath + '/index.html','<!doctype html><meta charset="utf-8"><title>Scrolltest</title><style>body{background:white;color:black}</style><main style="height:1600px;padding-top:160px">Scrollbares Testblatt<label>Antwort <input id="answer" value="Alpha Beta"></label><p><textarea id="notes">Zeile eins</textarea></p><div id="free" contenteditable="true">Freitext</div><button type="button">Fertig</button></main>');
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
      const angle = Math.PI / 6;
      // A normal canvas note uses Nunito (engine font 6) with its 1.35 line height.
      const note={...template,id:'answer-note',x:sheet.x+70,y:sheet.y+230,width:220,height:32.4,fontSize:24,fontFamily:6,lineHeight:1.35,text:'Notiz auf Papier',originalText:'Notiz auf Papier',strokeColor:'#171717',angle,customData:{interactiveHtmlScrollAnchor:{materialId:sheet.id,x:0,y:0}},groupIds:['tafelraum-image-annotations:'+sheet.id]};
      api.updateScene({elements:[{...sheet,angle,version:sheet.version+1},note],appState:{selectedElementIds:{},selectedGroupIds:{},editingGroupId:null}});
    },template);
    const popup=page.waitForEvent('popup');await page.evaluate(()=>{
      const {room}=window.clipFixture;
      room.setCanvas();
      return room.start();
    });const room=await popup;room.setDefaultTimeout(15000);
    room.on('pageerror',e=>errors.push(e.message));
    const teacher=await (await page.locator('.interactive-html-canvas-frame iframe').elementHandle()).contentFrame();
    const sheet=room.locator('[data-room-material-id]');await sheet.waitFor();
    const roomFrame=async()=> (await sheet.locator('iframe').elementHandle()).contentFrame();
    let front=await roomFrame();
    const field=front.locator('#answer');await field.waitFor();
    const tool=async name=>room.getByRole('button',{name,exact:true}).click();
    const toggle=room.getByRole('button',{name:'Werkzeugleiste einblenden'});if(await toggle.isVisible())await toggle.click();
    const editor=p=>p.getByRole('dialog').getByRole('textbox');
    // A visible SVG note can precede the HTML frame's scene acknowledgement.
    // Selection and noteAt both require roomReady after a presentation reset.
    const readyForNotes = () => room.locator('.room-tools button[aria-label="Auswahl"]:enabled').waitFor();
    const saved=text=>page.waitForFunction(t=>window.clipFixture.api.getSceneElements().find(e=>e.id==='answer-note')?.originalText===t,text);
    await tool('Hand');
    await teacher.evaluate(()=>scrollTo(0,115));
    await teacher.waitForFunction(()=>scrollY===115);
    await front.waitForFunction(()=>scrollY===115);
    await front.evaluate(() => {
      window.scrollProbe = [];
      window.addEventListener('message', event => {
        if (event.source === parent && event.data?.type === 'tafelraum:interactive-room-scroll')
          window.scrollProbe.push(event.data.scrollY);
      });
    });
    const channel = new URL(room.url()).searchParams.get('channel');
    await page.evaluate(channel => {
      const { scene } = window.clipFixture.room.getPreviewSnapshot();
      const localId = scene.materials[0].roomLocalId;
      const wire = new BroadcastChannel('tafelraum-room-' + channel);
      const send = (y, frame = {}) => wire.postMessage({ type: 'html-scroll', channel, localId, offset: { x: 0, y }, ...frame });
      send(201);
      send(202, { generation: scene.generation - 1, revision: scene.revision });
      send(203, { generation: scene.generation, revision: scene.revision - 1 });
      send(116, { generation: scene.generation, revision: scene.revision });
      send(115, { generation: scene.generation, revision: scene.revision });
      wire.close();
    }, channel);
    await front.waitForFunction(() => window.scrollProbe.includes(116) && scrollY === 115);
    assert.deepEqual(await front.evaluate(() => window.scrollProbe.filter(y => y >= 201)), []);
    // The iframe scroll event and the SVG annotation update cross a window boundary.
    await room.waitForFunction(()=>Number(document.querySelector('[data-room-text-note]')?.parentElement
      ?.getAttribute('transform')?.match(/translate\([^ ]+ ([-.0-9]+)/)?.[1])===-115);
    const teacherText = page.locator('.interactive-html-canvas-frame__annotation-text');
    const roomText = room.locator('.live-interactive-material__annotation-text');
    // Measure the rendered top-left corner in sheet coordinates. Each window
    // has its own camera. The SVG matrices include paper rotation and scroll.
    const noteStart = locator => locator.evaluate(text => {
      const box = text.closest('foreignObject');
      const toSheet = box.ownerSVGElement.getScreenCTM().inverse().multiply(box.getScreenCTM());
      const point = new DOMPoint(box.x.baseVal.value, box.y.baseVal.value).matrixTransform(toSheet);
      return {x:point.x, y:point.y};
    });
    const checkStart = (actual, expected, view) => {
      const distance = Math.hypot(actual.x - expected.x, actual.y - expected.y);
      assert.ok(distance < 1, `${view}: Erste Zeile um ${distance.toFixed(2)} Papierpixel verschoben`);
    };
    const start = await noteStart(teacherText);
    checkStart(await noteStart(roomText), start, 'Room vor Bearbeitung');
    async function checkNote(expected) {
      for (const [view, text] of [['Lehrer', teacherText], ['Room', roomText]]) {
        await text.filter({hasText:expected.split('\n').at(-1)}).waitFor();
        assert.equal(await text.innerText(), expected, view + ': sichtbare Zeilenumbrüche');
        const box = await text.evaluate(e => ({visible:e.clientHeight, required:e.scrollHeight}));
        assert.ok(box.visible + 1 >= box.required,
          `${view}: ${box.required}px Text werden in einer ${box.visible}px hohen Notiz abgeschnitten`);
        checkStart(await noteStart(text), start, view);
      }
    }
    for(const mode of ['Hand','Auswahl']){
      await tool(mode);const rect=await room.locator('[data-room-text-note]').boundingBox();
      const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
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
      const original = await editor(room).inputValue();
      assert.deepEqual(await editor(room).evaluate(e => [e.selectionStart, e.selectionEnd]), [original.length, original.length]);
      await room.keyboard.press('Enter');
      await room.keyboard.type(mode);
      const expected = original + '\n' + mode;
      assert.equal(await editor(room).inputValue(), expected, 'Die erste Eingabe muss am Cursor ankommen');
      await room.getByRole('button',{name:'Übernehmen',exact:true}).click();
      await saved(expected);
      await editor(room).waitFor({state:'hidden'});
      await checkNote(expected);
      console.log('Room',mode,'Doppeltipp, Einfügestelle und mehrzeilige Notiz auf gedrehtem Papier OK');
    }
    await page.bringToFront();await page.getByRole('button',{name:'Auswahl',exact:true}).click();
    const rect=await page.locator('[data-canvas-text-note]').first().boundingBox();
    await page.mouse.dblclick(rect.x+rect.width/2,rect.y+rect.height/2);
    const noteEditor = editor(page);
    const originalText = await noteEditor.inputValue();
    await noteEditor.press('End');
    await page.keyboard.type('Z');
    const changedText = await noteEditor.inputValue();
    assert.notEqual(changedText, originalText);
    await noteEditor.press('ControlOrMeta+z');
    assert.equal(await noteEditor.inputValue(), originalText, 'Undo belongs to the active note editor');
    await noteEditor.press('ControlOrMeta+Shift+z');
    assert.equal(await noteEditor.inputValue(), changedText, 'Redo stays in the note editor');
    await editor(page).fill('Lehrer korrigiert');await page.getByRole('button',{name:'Übernehmen',exact:true}).click();await saved('Lehrer korrigiert');
    await checkNote('Lehrer korrigiert');
    await room.bringToFront();
    await tool('Hand');
    await room.locator('[data-room-text-note]').dblclick();
    await editor(room).fill('Entwurf vor dem Ausblenden');
    await page.evaluate(()=>window.clipFixture.room.waitForClip());
    await room.getByText('Gleich geht’s weiter',{exact:true}).waitFor();
    assert.equal(await editor(room).isVisible(),false,'Das Wartebild muss auch den offenen Notizentwurf ausblenden');
    await saved('Lehrer korrigiert');
    await page.evaluate(()=>window.clipFixture.room.setCanvas());
    await readyForNotes();
    await room.locator('[data-room-text-note]').dblclick();
    assert.equal(await editor(room).inputValue(),'Entwurf vor dem Ausblenden');
    assert.ok(front.isDetached());
    front=await roomFrame();
    await editor(room).fill('Entwurf vor dem Clipwechsel');
    await page.evaluate(()=>{
      const s=window.clipFixture.api.getSceneElements().find(e=>e.customData?.materialKind==='interactive-html');
      window.clipFixture.room.showClip({id:'draft-clip',number:1,x:s.x,y:s.y,width:s.width,height:s.height});
    });
    await editor(room).waitFor({state:'hidden'});
    await saved('Lehrer korrigiert');
    await page.evaluate(()=>window.clipFixture.room.setCanvas());
    await room.locator('.live-view-canvas.is-clip').waitFor({state:'hidden'});
    await readyForNotes();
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
    await teacher.evaluate(()=>scrollTo(0,115));
    await teacher.waitForFunction(()=>scrollY===115);
    await front.waitForFunction(()=>scrollY===115);
    await tool('Hand');
    await front.locator('#free').click();
    await front.waitForFunction(()=>document.getSelection()?.focusOffset === 'Freitext'.length);
    await room.keyboard.press('Enter');
    await room.keyboard.type('Zwei');
    await front.getByRole('button',{name:'Fertig'}).click();
    for (const frame of [teacher, front]) {
      await frame.waitForFunction(()=>document.querySelector('#free').innerText==='Freitext\nZwei' && scrollY===115);
    }
    console.log('Lehrer + Room, gedrehtes Blatt, Scrollstand 115, mehrzeiliger HTML-Freitext OK');
    const notes=front.locator('#notes');
    await notes.fill('ä'.repeat(36000));
    await room.getByRole('alert').filter({hasText:'Eingabe zu groß'}).waitFor();
    assert.equal(await teacher.locator('#notes').inputValue(),'Zeile eins');
    await notes.fill('Gekürzt');
    await teacher.waitForFunction(()=>document.querySelector('#notes').value==='Gekürzt');
    await room.getByRole('alert').filter({hasText:'Eingabe zu groß'}).waitFor({state:'hidden'});
    console.log('Clipwechsel mit wiederhergestelltem Entwurf und UTF-8-Größenwarnung OK');

    // Compare the actual composite with the same frame minus the note. This
    // excludes worksheet ink, handles and the native canvas below the iframe.
    async function visibleNotePixels(view, note, paintSelector) {
      const clip = await note.boundingBox();
      const options = {clip, scale:'css', caret:'hide'};
      const visible = await view.screenshot(options);
      const hidden = await view.screenshot({...options, style:paintSelector + '{visibility:hidden!important}'});
      return view.evaluate(async ([before, after]) => {
        async function pixels(encoded) {
          const image = new Image();
          image.src = 'data:image/png;base64,' + encoded;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.width; canvas.height = image.height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(image, 0, 0);
          return ctx.getImageData(0, 0, image.width, image.height).data;
        }
        const [painted, background] = await Promise.all([pixels(before), pixels(after)]);
        let count = 0;
        for (let i = 0; i < painted.length; i += 4) {
          if (background[i] - painted[i] > 64 && background[i+1] - painted[i+1] > 64) count++;
        }
        return count;
      }, [visible.toString('base64'), hidden.toString('base64')]);
    }
    const roomHit = room.locator('[data-room-text-note]');
    const teacherHit = page.locator('[data-canvas-text-note]');
    await tool('Hand');
    async function scrollSheet(y) {
      await teacher.evaluate(offset => scrollTo(0, offset), y);
      await teacher.waitForFunction(offset => scrollY === offset, y);
      await front.waitForFunction(offset => scrollY === offset, y);
      await room.waitForFunction(offset => document.querySelector('[data-room-text-note]')
        ?.parentElement?.transform.baseVal.getItem(0).matrix.f === -offset, y);
    }
    async function checkPaint(y) {
      const counts = [];
      for (const [view, hit, paint, text] of [
        [page, teacherHit, '.interactive-html-canvas-frame__annotation-text', teacherText],
        [room, roomHit, '.live-interactive-material__annotation-text', roomText],
      ]) {
        const pos = await noteStart(text);
        checkStart(pos, {x:start.x, y:start.y + 115 - y}, paint);
        const pixels = await visibleNotePixels(view, hit, paint);
        counts.push(pixels);
        assert.ok(pixels > 40,
          paint + ': Aufzählung muss sichtbar auf dem Blatt gezeichnet sein');
      }
      return counts;
    }
    await scrollSheet(115);
    await roomHit.tap(); await roomHit.tap();
    const bullet = '• Schreibe einen Satz. Schreibe einen Satz. Schreibe einen Satz.';
    await editor(room).fill(bullet);
    await room.getByRole('button',{name:'Übernehmen',exact:true}).click();
    await saved(bullet);
    await editor(room).waitFor({state:'hidden'});
    await page.waitForFunction(() => window.clipFixture.api.getSceneElements()
      .some(e => e.id === 'answer-note' && e.strokeColor === 'transparent' && e.customData?.richText));
    await checkPaint(115);
    await scrollSheet(145);
    const firstLinePixels = await checkPaint(145);
    await roomHit.tap(); await roomHit.tap();
    assert.equal(await editor(room).inputValue(), bullet);
    await room.keyboard.press('Enter');
    await room.keyboard.type('Zweite Zeile');
    await room.getByRole('button',{name:'Übernehmen',exact:true}).click();
    await saved(bullet + '\nZweite Zeile');
    await editor(room).waitFor({state:'hidden'});
    const twoLinePixels = await checkPaint(145);
    // Compare the painted line breaks and glyphs with the host's canonical
    // rendition as well as checking that the composite above the iframe is visible.
    const expectedBitmap = await page.waitForFunction(() => {
      const api = window.clipFixture.api;
      const image = api.getSceneElements().find(e => e.customData?.richTextSourceId === 'answer-note');
      const png = api.getFiles()[image?.fileId]?.dataURL;
      const drawn = document.querySelector('canvas.interactive-html-canvas-frame__annotation-text');
      return png && drawn?.toDataURL() === png ? png : false;
    });
    await room.waitForFunction(png => document.querySelector('canvas.live-interactive-material__annotation-text')
      ?.toDataURL() === png, await expectedBitmap.jsonValue());
    await expectedBitmap.dispose();
    assert.ok(twoLinePixels.every((pixels, i) => pixels > firstLinePixels[i] + 30),
      'Die zusätzliche Zeile muss in beiden Ansichten neue Schriftpixel zeichnen');

    await tool('Stift');
    const mark = await roomHit.evaluate(hit => {
      const x = hit.x.baseVal.value + hit.width.baseVal.value + 20;
      const y = hit.y.baseVal.value + hit.height.baseVal.value / 2;
      const point = new DOMPoint(x, y).matrixTransform(hit.getScreenCTM());
      return {x:point.x, y:point.y};
    });
    await room.mouse.move(mark.x, mark.y);
    await room.mouse.down();
    await room.mouse.move(mark.x + 25, mark.y, {steps:4});
    await room.mouse.up();
    await room.locator('.live-interactive-material__annotations path').first().waitFor();
    await page.waitForFunction(() => window.clipFixture.api.getSceneElements().some(e => e.type === 'freedraw'));
    await checkPaint(145);
    console.log('Aufzählung sichtbar, Scrollanker, neue Zeile und Stiftstrich neben der Notiz bestätigt');
    await tool('Hand');
    await front.evaluate(() => document.querySelector('main').dispatchEvent(new WheelEvent('wheel', {
      bubbles: true, cancelable: true, clientX: 60, clientY: 60, deltaY: 45,
    })));
    await front.waitForFunction(() => scrollY === 190);
    await teacher.evaluate(() => scrollTo(0, 170));
    await teacher.waitForFunction(() => scrollY === 170);
    // Wait for that host scroll and the next frame before reading Room's local offset.
    const hostRevision = await page.evaluate(() => window.clipFixture.room.getPreviewSnapshot().scene.revision);
    await page.evaluate(() => {
      const { api } = window.clipFixture;
      const note = api.getSceneElements().find(e => e.id === 'answer-note');
      api.updateScene({ elements: api.getSceneElements().map(e => e === note ? { ...e, version: e.version + 1 } : e) });
    });
    await page.waitForFunction(revision => window.clipFixture.room.getPreviewSnapshot().scene.revision > revision, hostRevision);
    assert.equal(await front.evaluate(() => scrollY), 190, 'Room keeps its own scroll after a teacher update and frame ACK');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}finally{await server.close();await rm(archiveRoot,{recursive:true,force:true});}
