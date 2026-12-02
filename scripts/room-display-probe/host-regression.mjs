// Real Room host and receiver with a controllable native display transition.
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {createArchiveMiddleware} from '../../prototypes/surface-shell-a-b/archive-server.mjs';
import {initializeEmptyArchive} from '../../prototypes/surface-shell-a-b/desktop-server.mjs';

const root=fileURLToPath(new URL('../../prototypes/surface-shell-a-b/',import.meta.url));
const require=createRequire(root+'package.json');
const {createServer}=await import(require.resolve('vite'));
const {default:react}=await import(require.resolve('@vitejs/plugin-react'));
const dir=await mkdtemp(join(tmpdir(),'room-display-regression-'));
await initializeEmptyArchive(dir);
const middleware=createArchiveMiddleware(dir);
const server=await createServer({root,configFile:false,cacheDir:dir+'/vite',
  define:{__TAFELRAUM_VERSION__:JSON.stringify('display-test')},
  server:{host:'127.0.0.1',port:0,hmr:false},
  plugins:[react(),{name:'synthetic-display-archive',configureServer(s){s.middlewares.use(middleware);}}]});
let browser;
try {
  await server.listen();
  browser=await require('playwright').chromium.launch();
  const page=await browser.newPage({userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/537.36 Chrome/131 Safari/537.36'});
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/src/live/clip.browser.html?lesson=lesson-start');
  await page.waitForFunction(()=>window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await page.getByText('Testinhalt',{exact:true}).click();
  await page.evaluate(async()=>{
    const {mockIPC}=await import('/node_modules/@tauri-apps/api/mocks.js');
    window.isTauri=true;
    const qa=window.displayTest={actions:[],delay:true,fail:false};
    mockIPC(async(command,args)=>{
      if(command!=='room_display_transition')return;
      qa.actions.push(args.action); qa.channel=args.channel;
      if(args.action==='reserve'){qa.reserved=args.channel;return true;}
      if(args.action==='isOpen')return Boolean(document.querySelector('#display-test-room'));
      if(args.action==='choose'){
        if(qa.cancelChoice){qa.cancelChoice=false;return {paired:true,error:null};}
        if(qa.choiceFailure){
          const failure=qa.choiceFailure;qa.choiceFailure=null;
          if(failure==='ipc')throw new Error('Vollbild nicht bestätigt');
          return {paired:failure==='restored',error:'Vollbild nicht bestätigt'};
        }
        qa.display=2;return {paired:true,error:null};
      }
      if(args.action==='start'){
        if(qa.blockEntry){qa.blockEntry=false;await new Promise(r=>qa.enter=r);}
        if(qa.reserved!==args.channel)throw new Error('Room-Start wurde beendet.');
        if(qa.fail){qa.fail=false;throw new Error('Zielbildschirm getrennt.');}
        let frame=document.querySelector('#display-test-room');
        if(!frame){frame=document.createElement('iframe');frame.id='display-test-room';document.body.append(frame);}
        frame.src=qa.noContent ? 'about:blank' : '/room.html?channel='+args.channel;
        if(qa.delay)await new Promise(r=>qa.release=r);
        return true;
      }
      if(args.action.startsWith('close')||args.action==='abort'){
        if(qa.reserved===args.channel)qa.reserved=null;
        if(qa.failClose){qa.failClose=false;throw new Error('Schließen des Raumfensters wurde nicht bestätigt.');}
      }
      if(args.action.startsWith('close')||args.action==='abort')document.querySelector('#display-test-room')?.remove();
      if(args.action==='closeAndMirror' && qa.failMirror){qa.failMirror=false;throw new Error('Spiegelung fehlgeschlagen.');}
      if(args.action==='closeAndMirror')qa.mirrored=(qa.mirrored??0)+1;
      return true;
    },{shouldMockEvents:true});
    void window.clipFixture.room.start();
  });
  await page.waitForFunction(()=>window.displayTest.release && window.clipFixture.room.state.screen);
  assert.equal(await page.evaluate(()=>window.clipFixture.room.state.ready),false);
  await page.evaluate(()=>{window.displayTest.delay=false;window.displayTest.release();});
  await page.waitForFunction(()=>window.clipFixture.room.state.ready);
  await page.evaluate(async()=>{
    const room=window.clipFixture.room;
    const oldChannel=window.displayTest.channel;
    await room.showWindow();
    await Promise.all([room.stop(),room.start()]);
    const {emit}=await import('/node_modules/@tauri-apps/api/event.js');
    await emit('room-display-closed',oldChannel);
  });
  await page.waitForFunction(()=>window.clipFixture.room.state.ready);
  assert.deepEqual(await page.evaluate(()=>window.displayTest.actions),['reserve','start','confirm','show','close','reserve','start','confirm']);
  await page.getByRole('button',{name:/Room Canvas,|Präsentieren/}).first().click();
  // Keep the receiver document and its confirmed clip across both picker outcomes.
  await page.evaluate(()=>{
    const room=window.clipFixture.room;
    room.showClip({id:'review-clip',number:1,x:40,y:50,width:400,height:300});
    window.displayTest.cancelChoice=true;
    window.displayTest.receiver=document.querySelector('#display-test-room').contentDocument;
    window.displayTest.originalChannel=window.displayTest.channel;
  });
  await page.waitForFunction(()=>window.clipFixture.room.state.ready && window.clipFixture.room.state.target.kind==='clip');
  for(const changed of [false,true]){
    await page.getByRole('button',{name:'Bildschirm wechseln',exact:true}).click();
    await page.waitForFunction(n=>window.displayTest.actions.filter(a=>a==='choose').length===n,changed?2:1);
    const stable=await page.evaluate(()=>{
      const qa=window.displayTest, state=window.clipFixture.room.state;
      return state.active && state.ready && !state.error && state.target.clip.id==='review-clip' &&
        qa.originalChannel===qa.channel && document.querySelector('#display-test-room').contentDocument===qa.receiver;
    });
    assert.equal(stable,true);
  }
  assert.equal(await page.evaluate(()=>window.displayTest.display),2);
  // The chosen clip stays connected even when the OS rejects fullscreen after moving the teacher.
  const mirror=page.getByRole('button',{name:'Beenden und Monitor spiegeln',exact:true});
  for(const outcome of ['restored','disconnected','ipc']){
    await page.evaluate(outcome=>{window.displayTest.choiceFailure=outcome;},outcome);
    await page.getByRole('button',{name:'Bildschirm wechseln',exact:true}).click();
    await page.getByRole('alert').getByText(/Vollbild/).waitFor();
    assert.equal(await mirror.count(),outcome==='restored'?1:0);
    const kept=await page.evaluate(()=>{
      const qa=window.displayTest,room=window.clipFixture.room;
      return room.state.active && room.state.ready && room.state.target.clip?.id==='review-clip' &&
        qa.originalChannel===qa.channel && document.querySelector('#display-test-room').contentDocument===qa.receiver;
    });
    assert.equal(kept,true);
    if(outcome!=='restored'){
      assert.equal(await page.getByRole('button',{name:'Beenden',exact:true}).count(),1);
      const actions=await page.evaluate(async()=>{
        const qa=window.displayTest,before=qa.actions.length;
        await window.clipFixture.room.endAndMirror();
        return qa.actions.slice(before);
      });
      assert.deepEqual(actions,[]);
    }
  }
  await page.getByRole('alert').getByRole('button',{name:'Erneut versuchen'}).click();
  await mirror.waitFor();
  assert.equal(await page.evaluate(()=>window.clipFixture.room.state.target.clip.id),'review-clip');
  // A timeout before destruction preserves the session and lets the same intent retry.
  await page.evaluate(()=>window.displayTest.failClose=true);
  await page.getByRole('button',{name:'Beenden und Monitor spiegeln',exact:true}).click();
  await page.getByRole('alert').getByText(/Schließen des Raumfensters/).waitFor();
  assert.equal(await page.getByRole('button',{name:'Starten',exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>window.clipFixture.room.state.ready &&
    document.querySelector('#display-test-room').contentDocument===window.displayTest.receiver),true);
  await page.evaluate(()=>window.displayTest.failMirror=true);
  await page.getByRole('alert').getByRole('button',{name:'Beenden und Monitor spiegeln',exact:true}).click();
  await page.waitForFunction(()=>!window.clipFixture.room.state.active);
  await page.getByRole('alert').getByRole('button',{name:'Beenden und Monitor spiegeln'}).click();
  await page.waitForFunction(()=>!window.clipFixture.room.canRetryMirroring);
  await page.waitForFunction(()=>!window.clipFixture.room.state.active);
  assert.equal(await page.evaluate(()=>window.displayTest.actions.at(-1)),'closeAndMirror');
  await page.evaluate(async()=>{window.displayTest.fail=true;await window.clipFixture.room.start();});
  assert.match(await page.evaluate(()=>window.clipFixture.room.state.error),/getrennt/);
  await page.evaluate(()=>window.clipFixture.room.retry());
  await page.waitForFunction(()=>window.clipFixture.room.state.ready);
  await page.evaluate(async()=>{
    const {emit}=await import('/node_modules/@tauri-apps/api/event.js');
    await emit('room-display-closed',window.displayTest.channel);
  });
  await page.waitForFunction(()=>!window.clipFixture.room.state.active);
  assert.equal(await page.evaluate(()=>window.displayTest.actions.filter(a=>a==='closeAndMirror').length),3);
  await page.evaluate(()=>{window.displayTest.noContent=true;return window.clipFixture.room.start();});
  await page.waitForFunction(()=>window.displayTest.actions.includes('abort')&&!window.clipFixture.room.state.active);
  assert.match(await page.evaluate(()=>window.clipFixture.room.state.error),/starten/);
  await page.evaluate(()=>{window.displayTest.noContent=false;return window.clipFixture.room.retry();});
  await page.waitForFunction(()=>window.clipFixture.room.state.ready);
  await page.evaluate(()=>window.clipFixture.room.stop());
  await page.evaluate(()=>{window.displayTest.blockEntry=true;window.displayTest.beforeStopActions=window.displayTest.actions.length;window.displayTest.lateStart=window.clipFixture.room.start();});
  await page.waitForFunction(()=>Boolean(window.displayTest.enter));
  await page.evaluate(async()=>{
    await window.clipFixture.room.stop();
    window.displayTest.enter();
    await window.displayTest.lateStart;
  });
  assert.equal(await page.evaluate(()=>window.clipFixture.room.state.active || Boolean(document.querySelector('#display-test-room'))),false);
  assert.deepEqual(await page.evaluate(()=>window.displayTest.actions.slice(window.displayTest.beforeStopActions)),['reserve','start','close']);
  await page.evaluate(()=>window.clipFixture.room.start());
  await page.waitForFunction(()=>window.clipFixture.room.state.ready);
  await page.evaluate(async()=>{
    window.displayTest.failClose=true;
    await window.clipFixture.room.stop();
  });
  assert.equal(await page.evaluate(()=>window.clipFixture.room.state.active && Boolean(document.querySelector('#display-test-room'))),true);
  await page.evaluate(()=>window.clipFixture.room.retry());
  await page.waitForFunction(()=>!window.clipFixture.room.state.active);
  // The native destroyed notification may arrive after the close deadline.
  await page.evaluate(()=>window.clipFixture.room.start());
  await page.waitForFunction(()=>window.clipFixture.room.state.ready);
  await page.evaluate(async()=>{
    const qa=window.displayTest;
    qa.failClose=true;qa.beforeMirror=qa.mirrored;
    await window.clipFixture.room.endAndMirror();
  });
  assert.equal(await page.evaluate(()=>window.clipFixture.room.state.active &&
    Boolean(document.querySelector('#display-test-room')) && window.displayTest.beforeMirror===window.displayTest.mirrored),true);
  await page.evaluate(async()=>{
    const {emit}=await import('/node_modules/@tauri-apps/api/event.js');
    document.querySelector('#display-test-room').remove();
    await emit('room-display-closed',window.displayTest.channel);
  });
  await page.waitForFunction(()=>!window.clipFixture.room.state.active);
  assert.equal(await page.evaluate(()=>window.displayTest.mirrored-window.displayTest.beforeMirror),1);
  await page.evaluate(()=>window.clipFixture.room.start());
  await page.waitForFunction(()=>window.clipFixture.room.state.ready);
  await page.evaluate(()=>window.displayTest.choiceFailure='disconnected');
  await page.getByRole('button',{name:'Bildschirm wechseln',exact:true}).click();
  await page.getByRole('alert').getByText(/Vollbild/).waitFor();
  await page.getByRole('button',{name:'Beenden',exact:true}).click();
  await page.waitForFunction(()=>!window.clipFixture.room.state.active);
  assert.equal(await page.evaluate(()=>window.displayTest.actions.at(-1)),'close');
  console.log('Bestanden: Clip bei Auswahlabbruch und Wechsel, Spiegelsperre bei fehlgeschlagener Rücknahme, erneute Wahl, Stopp vor Workerstart, offenes Fenster nach Schließfehler, Retry und verspätete Bestätigung.');
} finally {
  await browser?.close();
  await server.close();
  await rm(dir,{recursive:true,force:true});
}
