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
      if(command==='room_display_inventory')return {boardBlockedChannel:qa.blocked,mirrorRoute:[qa.triple?'3':'1','2'],disconnectedChannel:qa.disconnectedChannel,pair:qa.currentPair??'pair-a',selected:'monitor',devices:[{id:'beamer',nativeID:2,name:'LED Monitor'},{id:'monitor',nativeID:1,name:'Lehrermonitor'},...(qa.triple?[{id:'builtin',nativeID:3,name:'MacBook'}]:[])]};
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
      if(args.action==='confirm')return !qa.manual;
      if(args.action==='recover'){
        if(args.channel!==qa.disconnectedChannel)return false;
        qa.disconnectedChannel=null;
        if(qa.failRecovery)throw new Error('Das Vollbild konnte nicht verlassen werden.');
        return true;
      }
      if(args.action==='start'){
        qa.selection=args.selection;
        if(qa.cancelStart){qa.cancelStart=false;throw 'Bildschirmauswahl abgebrochen.';}
        if(qa.blockEntry){qa.blockEntry=false;await new Promise(r=>qa.enter=r);}
        if(qa.reserved!==args.channel)throw new Error('Room-Start wurde beendet.');
        if(qa.fail){qa.fail=false;throw new Error('Zielbildschirm getrennt.');}
        let frame=document.querySelector('#display-test-room');
        if(!frame){frame=document.createElement('iframe');frame.id='display-test-room';document.body.append(frame);}
        frame.src=qa.noContent ? 'about:blank' : '/room.html?channel='+args.channel;
        if(qa.delay)await new Promise(r=>qa.release=r);
        return qa.manual!=='start';
      }
      if(args.action.startsWith('close')||args.action==='abort'){
        if(qa.reserved===args.channel)qa.reserved=null;
        if(qa.failClose){qa.failClose=false;throw new Error('Schließen des Raumfensters wurde nicht bestätigt.');}
      }
      if(args.action.startsWith('close')||args.action==='abort')document.querySelector('#display-test-room')?.remove();
      if(args.action==='closeAndMirror' && qa.failMirror){qa.failMirror=false;throw new Error('Spiegelung fehlgeschlagen.');}
      if(args.action==='closeAndMirror')qa.mirrorSelection=args.selection;
      if(args.action==='closeAndMirror')qa.mirrored=(qa.mirrored??0)+1;
      return true;
    },{shouldMockEvents:true});
    void window.clipFixture.room.start();
  });
  await page.waitForFunction(()=>window.displayTest.release && window.clipFixture.room.state.screen);
  assert.equal(await page.evaluate(()=>window.clipFixture.room.state.ready),false);
  const trigger=page.locator('.live-host-trigger.has-session');
  const prompt=trigger.locator('.live-host-mode');
  assert.equal(await trigger.locator('.live-host-screen').count(),0);
  assert.equal(await trigger.getAttribute('data-waiting-for-clip'),null);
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
  const receiver=page.frameLocator('#display-test-room');
  await receiver.getByText('Gleich geht’s weiter',{exact:true}).waitFor();
  assert.equal(await trigger.locator('.live-host-screen').count(),1);
  assert.equal(await prompt.innerText(),'Clip auswählen');
  const screen=trigger.locator('.live-host-screen');
  const powerUp=await screen.evaluate(node=>{
    const style=getComputedStyle(node);
    return [style.animationName.split(',')[0],style.animationDuration.split(',')[0],style.animationTimingFunction.split(',')[0]];
  });
  assert.equal(powerUp[0],'room-screen-on');
  const waitingColor=await trigger.evaluate(node=>getComputedStyle(node).color);
  assert.equal(await prompt.evaluate(node=>getComputedStyle(node).animationName),'room-clip-pulse');
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await trigger.evaluate(node=>node.getAnimations({subtree:true}).length),0);
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert.equal(await receiver.locator('.live-view-canvas,.room-tools').count(),0);
  // A new clip needs a frame acknowledgement, not a new display assignment.
  const pendingLabel=await page.evaluate(async()=>{
    const room=window.clipFixture.room;
    room.showClip({id:'first',number:1,x:0,y:0,width:400,height:300});
    await Promise.resolve();
    return [room.canMirror,room.state.ready,document.querySelector('.live-host-end').innerText];
  });
  assert.deepEqual(pendingLabel,[true,false,'Beenden und Monitor spiegeln']);
  await page.waitForFunction(()=>window.clipFixture.room.state.ready && window.clipFixture.room.state.target.kind==='clip');
  await trigger.locator('[data-mode="clip"]').waitFor();
  assert.equal(await trigger.locator('.live-host-screen').count(),1);
  assert.equal(await prompt.evaluate(node=>getComputedStyle(node).animationName),'none');
  assert.equal(await trigger.evaluate(node=>getComputedStyle(node).color),waitingColor);
  await page.getByRole('button',{name:'Inhalt ausblenden',exact:true}).click();
  await receiver.getByText('Gleich geht’s weiter',{exact:true}).waitFor();
  await page.waitForFunction(()=>window.clipFixture.room.getPreviewSnapshot()?.roomWaiting===true);
  await page.locator('.live-host-trigger[data-waiting-for-clip]').waitFor();
  assert.equal(await page.evaluate(()=>window.clipFixture.room.getPreviewSnapshot().scene.elements.length),0);
  await page.getByRole('button',{name:/^Room Canvas,/}).click();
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
  await page.evaluate(async()=>{
    window.displayTest.failClose=true;
    const room=window.clipFixture.room;
    room.showClip({id:'review-clip',number:2,x:40,y:50,width:400,height:300});
    await Promise.resolve();
    document.querySelector('.live-host-end').click();
  });
  await page.getByRole('alert').getByText(/Schließen des Raumfensters/).waitFor();
  assert.equal(await page.getByRole('button',{name:'Starten',exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>window.clipFixture.room.state.ready &&
    document.querySelector('#display-test-room').contentDocument===window.displayTest.receiver),true);
  await page.evaluate(()=>{
    window.displayTest.failMirror=true;
    // Capture the short transition at mount, even on a slow test runner.
    const observer=new MutationObserver(()=>{
      const screen=document.querySelector('.live-host-screen-off');
      if(!screen)return;
      observer.disconnect();
      const style=getComputedStyle(screen);
      window.displayTest.powerDown=[style.animationName,style.animationDuration,style.animationTimingFunction,style.animationDirection];
    });
    observer.observe(document.body,{childList:true,subtree:true});
  });
  await page.getByRole('alert').getByRole('button',{name:'Beenden und Monitor spiegeln',exact:true}).click();
  await page.waitForFunction(()=>!window.clipFixture.room.state.active);
  await page.locator('.live-host-trigger .live-host-screen').waitFor({state:'detached'});
  const idleScreen=page.locator('.live-host-screen-off');
  await idleScreen.waitFor({state:'attached'});
  assert.deepEqual(await page.evaluate(()=>window.displayTest.powerDown),[...powerUp,'reverse']);
  await idleScreen.evaluate(node=>Promise.all(node.getAnimations().map(animation=>animation.finished)));
  assert.equal(await idleScreen.evaluate(node=>getComputedStyle(node).opacity),'0');
  await page.getByRole('alert').getByRole('button',{name:'Beenden und Monitor spiegeln'}).click();
  await page.waitForFunction(()=>!window.clipFixture.room.canRetryMirroring);
  await page.waitForFunction(()=>!window.clipFixture.room.state.active);
  assert.equal(await page.evaluate(()=>window.displayTest.actions.at(-1)),'closeAndMirror');
  for(const manual of ['start','confirm']){
    await page.evaluate(stage=>{window.displayTest.manual=stage;return window.clipFixture.room.start();},manual);
    await page.waitForFunction(()=>window.clipFixture.room.state.ready);
    assert.equal(await page.evaluate(()=>window.clipFixture.room.canMirror),false);
    assert.equal(await page.locator('#display-test-room').count(),1);
    await page.evaluate(()=>window.clipFixture.room.stop());
    assert.equal(await page.evaluate(()=>window.displayTest.actions.at(-1)),'close');
  }
  await page.evaluate(()=>{window.displayTest.manual=null;});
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
  const reconnected=await page.evaluate(async()=>{
    const room=window.clipFixture.room;
    const player=room.htmlPlayback;
    // Simulate a visible player and an iframe reload after the rejected close.
    const material={instanceId:'video',roomLocalId:'local',roomPlayback:true,x:0,y:0,width:20,height:20,angle:0};
    player.getScene=()=>({generation:1,materials:[material],viewport:{x:0,y:0,width:100,height:100}});
    const ready={type:'html-playback',channel:window.displayTest.channel,generation:1,instanceId:'video'};
    player.receive(ready);
    window.displayTest.failClose=true;
    await room.stop();
    player.clear();
    player.receive(ready);
    return player.hasOutputs;
  });
  assert.equal(reconnected,true,'An open Room must accept the player again after a failed close');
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
  const startButton=page.getByRole('button',{name:'Raumansicht starten',exact:true});
  assert.equal(await page.locator('.live-host-trigger').count(),1);
  await page.evaluate(()=>window.displayTest.cancelStart=true);
  await startButton.click();
  await page.waitForFunction(()=>!window.displayTest.cancelStart && !window.clipFixture.room.state.active);
  assert.equal(await page.evaluate(()=>Boolean(window.clipFixture.room.state.error)),false);
  assert.equal(await page.locator('.live-host-trigger').count(),1);
  await startButton.click();
  await page.waitForFunction(()=>window.clipFixture.room.state.ready);
  assert.equal(await page.evaluate(()=>window.displayTest.selection),undefined);
  await page.getByRole('button',{name:/^Room Canvas,/}).click();
  assert.equal(await page.getByRole('combobox',{name:'Bildschirm für die Klasse'}).count(),0);
  // A short loss followed by the same pair must keep the original receiver alive.
  await page.evaluate(async()=>{
    const qa=window.displayTest;
    qa.oldRoom=qa.channel;qa.disconnectedChannel=qa.oldRoom;qa.beforeChange=qa.actions.length;
    qa.notifyDisplays=async()=>{const {emit}=await import('/node_modules/@tauri-apps/api/event.js');await emit('room-displays-changed');};
    await qa.notifyDisplays();
  });
  await page.waitForTimeout(600);
  await page.evaluate(async()=>{window.displayTest.disconnectedChannel=null;await window.displayTest.notifyDisplays();});
  await page.waitForTimeout(1750);
  assert.equal(await page.evaluate(()=>window.clipFixture.room.state.ready),true);
  // Losing the display preserves the same receiver, clip and session, even with the panel closed.
  await page.evaluate(()=>{
    window.clipFixture.room.showClip({id:'recover-clip',number:1,x:40,y:50,width:400,height:300});
    window.displayTest.receiver=document.querySelector('#display-test-room').contentDocument;
  });
  await page.waitForFunction(()=>window.clipFixture.room.state.ready && window.clipFixture.room.state.target.kind==='clip');
  await page.getByRole('button',{name:/Room Canvas,|Präsentieren/}).first().click();
  await page.evaluate(async()=>{
    const qa=window.displayTest;qa.currentPair='pair-b';qa.disconnectedChannel=qa.oldRoom;
    await qa.notifyDisplays();
  });
  await page.waitForFunction(()=>!window.clipFixture.room.canMirror);
  assert.deepEqual(await page.evaluate(()=>window.displayTest.actions.slice(window.displayTest.beforeChange)),['recover']);
  assert.equal(await page.evaluate(()=>{
    const qa=window.displayTest,room=window.clipFixture.room;
    return room.state.ready && room.state.target.clip.id==='recover-clip' && qa.channel===qa.oldRoom &&
      document.querySelector('#display-test-room').contentDocument===qa.receiver;
  }),true);
  await page.evaluate(()=>window.displayTest.notifyDisplays());
  await page.getByRole('button',{name:/Room Canvas,|Präsentieren/}).first().click();
  await page.getByText('Raumfenster manuell platzieren.').waitFor();
  await page.getByRole('button',{name:'Bildschirm wechseln',exact:true}).click();
  await page.waitForFunction(()=>window.clipFixture.room.canMirror);
  await page.evaluate(async()=>{
    const qa=window.displayTest,room=window.clipFixture.room;
    qa.failRecovery=true;qa.disconnectedChannel=qa.oldRoom;
    await room.recoverDisconnected(qa.oldRoom);
  });
  assert.equal(await page.evaluate(()=>window.clipFixture.room.state.ready && !window.clipFixture.room.canMirror),true);
  await page.evaluate(()=>window.clipFixture.room.stop());
  await page.evaluate(()=>window.clipFixture.room.start());
  await page.waitForFunction(()=>window.clipFixture.room.state.ready);
  await page.evaluate(async()=>{const qa=window.displayTest;await window.clipFixture.room.recoverDisconnected(qa.oldRoom);});
  assert.equal(await page.evaluate(()=>window.clipFixture.room.state.ready && window.clipFixture.room.canMirror),true);
  assert.equal(await page.evaluate(()=>window.displayTest.selection),undefined);
  await page.evaluate(async()=>{window.displayTest.triple=true;await window.displayTest.notifyDisplays();});
  await page.getByRole('button',{name:'Beenden und MacBook auf LED Monitor spiegeln',exact:true}).click();
  await page.waitForFunction(()=>!window.clipFixture.room.state.active);
  assert.deepEqual(await page.evaluate(()=>window.displayTest.mirrorSelection),['3','2']);
  console.log('Drei Anzeigen: beschriftete Spiegelrichtung und IPC-Ziel geprüft.');

  // A denied board only affects the teacher, once per confirmed Room session.
  await page.evaluate(()=>{window.displayTest.blocked=window.displayTest.oldRoom;return window.clipFixture.room.start();});
  await page.waitForFunction(()=>window.clipFixture.room.state.ready);
  const boardDialog=page.getByRole('dialog',{name:'Touchboard gesperrt'});
  const settings=boardDialog.getByRole('button',{name:'Eingabeüberwachung öffnen'});
  assert.equal(await settings.count(),0);
  await page.evaluate(async()=>{const qa=window.displayTest;qa.blocked=qa.channel;await qa.notifyDisplays();});
  await settings.waitFor({timeout:5000});
  assert.equal(await prompt.innerText(),'Touchboard gesperrt');
  assert.equal(await trigger.getAttribute('data-waiting-for-clip'),null);
  assert.equal(await page.frameLocator('#display-test-room').getByText('Touchboard gesperrt').count(),0);
  assert.ok(await boardDialog.evaluate(el=>el.matches(':modal') && el.contains(document.activeElement)));
  await page.mouse.click(5,5);
  assert.ok(await boardDialog.isVisible());
  await boardDialog.getByRole('button',{name:'Ohne Touch fortfahren'}).click();
  await page.evaluate(()=>window.displayTest.notifyDisplays());
  await page.waitForTimeout(500);
  assert.equal(await boardDialog.count(),0);
  assert.equal(await page.evaluate(()=>window.displayTest.actions.includes('boardSettings')),false);
  await page.getByRole('button',{name:/^Room Canvas, Touchboard gesperrt/}).click();
  await page.getByRole('button',{name:'Touchboard freigeben'}).click();
  await settings.click();
  await page.waitForFunction(()=>window.displayTest.actions.includes('boardSettings'));
  await boardDialog.waitFor({state:'hidden'});
  await page.evaluate(async()=>{window.displayTest.blocked=null;await window.displayTest.notifyDisplays();});
  await page.locator('.live-host-mode').filter({hasText:'Touchboard gesperrt'}).waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>window.clipFixture.room.state.ready),true);
  await page.evaluate(()=>window.clipFixture.room.stop());

  // Compare stop requests with a macOS window open and its first frame still pending.
  await page.evaluate(()=>window.displayTest.noContent=true);
  for(const stop of ['button','beforeunload','destroyed']){
    const before=await page.evaluate(()=>window.displayTest.actions.length);
    await page.evaluate(()=>window.clipFixture.room.start());
    await page.locator('#display-test-room').waitFor();
    assert.equal(await page.evaluate(()=>window.clipFixture.room.state.startup),'waiting');
    if(stop==='button'){
      const panelToggle=page.getByRole('button',{name:/^Room Canvas,/});
      if(await panelToggle.getAttribute('aria-expanded')==='false')await panelToggle.click();
      await page.getByRole('button',{name:'Beenden',exact:true}).click();
    }else if(stop==='beforeunload'){
      await page.evaluate(()=>window.dispatchEvent(new Event('beforeunload')));
    }else{
      await page.evaluate(async()=>{
        const {emit}=await import('/node_modules/@tauri-apps/api/event.js');
        document.querySelector('#display-test-room').remove();
        await emit('room-display-closed',window.displayTest.channel);
      });
    }
    await page.waitForFunction(()=>!window.clipFixture.room.state.active);
    const expected=stop==='button'?['abort']:stop==='beforeunload'?['close']:[];
    assert.deepEqual(await page.evaluate(from=>window.displayTest.actions.slice(from),before),
      ['reserve','start',...expected],stop);
  }

  const windows=await browser.newPage({userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36'});
  await windows.goto(page.url());
  await windows.waitForFunction(()=>window.clipFixture?.port && !window.clipFixture.api.getAppState().isLoading);
  await windows.evaluate(async()=>{
    const {mockIPC}=await import('/node_modules/@tauri-apps/api/mocks.js');
    window.isTauri=true;
    window.roomCommands=[];
    mockIPC(async(command,args)=>{
      window.roomCommands.push(command);
      if(command==='open_room_canvas'){
        if(window.delayRoomOpen){
          window.delayRoomOpen=false;
          await new Promise(resolve=>window.releaseRoomOpen=resolve);
        }
        if(document.querySelector('#windows-room'))return;
        const receiver=document.createElement('iframe');
        receiver.id='windows-room';
        receiver.src='/room.html?channel='+args.channel;
        document.body.append(receiver);
      }
      if(command==='close_room_canvas')document.querySelector('#windows-room')?.remove();
    },{shouldMockEvents:true});
  });
  await windows.getByRole('button',{name:'Raumansicht starten',exact:true}).click();
  await windows.frameLocator('#windows-room').getByText('Gleich geht’s weiter',{exact:true}).waitFor();
  await windows.getByRole('button',{name:/^Room Canvas,/}).click();
  assert.equal(await windows.getByRole('button',{name:'Bildschirm wechseln',exact:true}).count(),0);
  assert.equal(await windows.getByRole('combobox',{name:'Bildschirm für die Klasse'}).count(),0);
  await windows.getByRole('button',{name:'Beenden',exact:true}).click();
  await windows.locator('#windows-room').waitFor({state:'detached'});
  assert.deepEqual(await windows.evaluate(()=>window.roomCommands.filter(command=>command.includes('room'))),
    ['open_room_canvas','close_room_canvas']);
  for(const action of ['start','showWindow']){
    if(action==='showWindow'){
      await windows.evaluate(()=>window.clipFixture.room.start());
      await windows.waitForFunction(()=>window.clipFixture.room.state.ready);
    }
    await windows.evaluate(action=>{
      window.roomCommands=[];
      window.releaseRoomOpen=null;
      window.delayRoomOpen=true;
      window.pendingRoomOpen=window.clipFixture.room[action]();
    },action);
    await windows.waitForFunction(()=>Boolean(window.releaseRoomOpen));
    const stopped=await windows.evaluate(async action=>{
      const room=window.clipFixture.room;
      const stopping=room.stop();
      const lateShow=action==='showWindow'?room.showWindow():undefined;
      window.releaseRoomOpen();
      await Promise.all([window.pendingRoomOpen,lateShow,stopping]);
      return {
        active:room.state.active,
        windowOpen:Boolean(document.querySelector('#windows-room')),
        commands:window.roomCommands.filter(command=>command.includes('_room_canvas')),
      };
    },action);
    assert.deepEqual(stopped,{
      active:false,windowOpen:false,commands:['open_room_canvas','close_room_canvas'],
    },`Windows stop during delayed ${action}`);
  }
  await windows.close();
  console.log('Windows-IPC-Simulation: Wartebild und Stopp bei verzögertem Start und erneutem Anzeigen geprüft.');
  console.log('Bestanden: Clip bei Auswahlabbruch und Wechsel, Spiegelsperre bei fehlgeschlagener Rücknahme, erneute Wahl, Stopp vor Workerstart, offenes Fenster nach Schließfehler, Retry und verspätete Bestätigung.');
} finally {
  await browser?.close();
  await server.close();
  await rm(dir,{recursive:true,force:true});
}
