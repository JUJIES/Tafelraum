import {clearRoomVideoStatus,getRoomVideoStatus,reportRoomVideoStatus,sendRoomVideoCommand} from './room-video-status.ts';
import assert from 'node:assert/strict';
import test, {mock} from 'node:test';
import type {ExcalidrawElement} from '@excalidraw/excalidraw/element/types';
import type {RoomTarget} from './room-canvas-host';
import {roomTargetContainsMedia,roomTargetMedia} from './room-media-presentation.ts';
const video={id:'video-1',type:'rectangle',version:1,isDeleted:false,x:100,y:100,width:640,height:360,angle:0,groupIds:[],
  customData:{materialKind:'video',sourceTitle:'Test',sourceLessonId:'lesson-1',sourceMaterialPath:'material/test.mp4'}} as unknown as ExcalidrawElement;
const crop:RoomTarget={kind:'clip',clip:{id:'clip-2',number:2,x:250,y:120,width:300,height:220}};
test('paused video snapshots stay stable until a change or a new command receipt', t=>{
  t.after(clearRoomVideoStatus);
  const paused={playing:false,position:13,volume:.4,duration:20};
  const get=()=>getRoomVideoStatus(video.id);
  reportRoomVideoStatus(video.id,paused,4);
  reportRoomVideoStatus(video.id,{...paused},4);
  assert.equal(get(),paused);
  reportRoomVideoStatus(video.id,{...paused},5);
  assert.notEqual(get(),paused);
  for(const field of [{duration:22},{volume:.3},{position:12},{playing:true}]){
    const changed={...paused,...field};
    reportRoomVideoStatus(video.id,changed,5);
    assert.equal(get(),changed);
    reportRoomVideoStatus(video.id,paused,5);
    assert.equal(get(),paused);
  }
  clearRoomVideoStatus();
  assert.equal(get(),null);
});

test('Play retains a partially visible video crop, excluding unrelated, deleted and audio targets',()=>{
  assert.equal(roomTargetContainsMedia(crop,video),true);
  assert.equal(roomTargetContainsMedia(crop,{...video,x:900}),false);
  assert.equal(roomTargetContainsMedia(crop,{...video,isDeleted:true}),false);
  assert.equal(roomTargetContainsMedia(crop,{...video,customData:{materialKind:'audio'}}),false);
  assert.equal(roomTargetContainsMedia({kind:'canvas'},video),false);
  assert.equal(roomTargetContainsMedia({kind:'material',id:video.id,title:'Test'},video),true);
  assert.equal(roomTargetMedia([video,{...video,id:'video-2'}],crop,'video-2')?.id,'video-2');
});
mock.module('@excalidraw/excalidraw',{namedExports:{CaptureUpdateAction:{NEVER:'never'},newElementWith:(element:object,update:object)=>({...element,...update}),newFreeDrawElement:(value:object)=>value,newLinearElement:(value:object)=>value}});
let waitForProjection: (()=>Promise<void>) | undefined;
mock.module(new URL('./public-projection.ts',import.meta.url).href,{namedExports:{
  getPublicViewport:()=>({x:0,y:0,width:1000,height:800}),
  createPublicProjector:()=>({stop:()=>{},projectInk:(element:object)=>structuredClone(element),
    project:async(api:{getSceneElements:()=>object[]})=>{
      const elements=structuredClone(api.getSceneElements());
      if(waitForProjection)await waitForProjection();
      return {elements,assets:[],assetIds:[],materials:[],roomObjects:[],background:'#fff'};
    }}),
}});
mock.module(new URL('../canvas/interactive-html-live.ts',import.meta.url).href,{namedExports:{prepareHtmlPlaybackRoom:async()=>{},setHtmlPlaybackRoomActive:()=>{},showInteractiveHtmlRoomFocus:()=>{},getInteractiveHtmlFocus:()=>null,getInteractiveHtmlScroll:()=>({x:0,y:0}),getInteractiveHtmlState:()=>null,subscribeInteractiveHtmlFocus:()=>()=>{},subscribeInteractiveHtmlScroll:()=>()=>{},subscribeHtmlPlayback:()=>()=>{},reportHtmlPlayback:()=>{}}});
mock.module(new URL('../canvas/image-annotation-groups.ts',import.meta.url).href,{namedExports:{attachNewAnnotationsToCanvasTargets:(elements:unknown[])=>({elements})}});
const {RoomCanvasHost}=await import('./room-canvas-host.ts');
class Channel {
  static current:Channel;onmessage:((event:{data:any})=>void)|null=null;sent:any[]=[];
  constructor(){Channel.current=this;}postMessage(message:any){this.sent.push(message);}close(){}
  receive(message:any){this.onmessage?.({data:message});}
}
test('Room changes the display target independently of its single video output',async()=>{
  const beforeWindow=Object.getOwnPropertyDescriptor(globalThis,'window'),beforeChannel=globalThis.BroadcastChannel;
  Object.defineProperty(globalThis,'window',{configurable:true,value:{open:()=>({closed:false,close:()=>{},focus:()=>{}})}});
  globalThis.BroadcastChannel=Channel as any;
  mock.timers.enable({apis:['setTimeout','setInterval','Date']});
  const host=new RoomCanvasHost();const elements=[video];
  const api={getSceneElements:()=>elements,getSceneElementsIncludingDeleted:()=>elements,getFiles:()=>({}),
    getAppState:()=>({viewBackgroundColor:'#fff',width:1000,height:800,zoom:{value:1},scrollX:0,scrollY:0}),
    updateScene:()=>{},onChange:()=>()=>{},onScrollChange:()=>()=>{}};
  try {
    host.attach(api as any,'lesson-1');await host.start();host.setCanvas();
    const channel=Channel.current,channelId=(host as any).channelId;
    channel.receive({type:'ready',channel:channelId,width:1920,height:1080});
    const flush=async()=>{mock.timers.tick(100);await new Promise<void>(resolve=>setImmediate(resolve));};
    host.showClip(crop.clip);host.playMedia(video.id,true,12);await flush();
    assert.deepEqual(host.state.target,{...crop,scrollAnchor:undefined});assert.equal(host.state.mediaId,video.id);
    let published=channel.sent.filter(message=>message.type==='frame').at(-1);
    channel.receive({type:'shown',channel:channelId,generation:published.scene.generation,revision:published.scene.revision});
    const releases=mock.method((host as any).htmlPlayback,'clear');
    const inkClears=channel.sent.filter(message=>message.type==='ink-clear').length;
    for(let step=1;step<=8;step++){
      host.moveClip({...crop.clip,x:crop.clip.x+step,y:crop.clip.y+step});
      assert.equal(host.state.ready,true,'moving the current clip keeps the confirmed output ready');
      await flush();
    }
    assert.equal(releases.mock.callCount(),0,'camera geometry must not release HTML playback leases');
    assert.equal(channel.sent.filter(message=>message.type==='ink-clear').length,inkClears,'camera movement preserves transient ink');
    const movedFrame=channel.sent.filter(message=>message.type==='frame').at(-1);
    assert.equal(movedFrame.scene.presentation.clip.x,crop.clip.x+8);
    assert.equal(movedFrame.assets.length,0,'moving the camera does not resend assets');
    const worksheet={...crop.clip,id:'worksheet',x:950};
    const scrollAnchor={elementId:'worksheet-material',x:0,y:150};
    host.showClip(worksheet,scrollAnchor);
    assert.equal(releases.mock.callCount(),1,'a real clip switch still releases HTML playback');
    assert.equal(host.state.ready,false,'a real clip switch waits for confirmation');
    await flush();
    const worksheetFrame=channel.sent.filter(message=>message.type==='frame').at(-1);
    assert.equal(worksheetFrame.scene.presentation.clip.id,worksheet.id);
    assert.equal('scrollAnchor' in worksheetFrame.scene.presentation.clip,false);
    assert.equal(worksheetFrame.media.id,video.id);
    assert.equal(worksheetFrame.media.playing,true);
    assert.equal(worksheetFrame.media.outsideTarget,true);
    mock.timers.tick(500);
    assert.equal(channel.sent.filter(message=>message.type==='media-lease').at(-1)?.id,video.id);
    sendRoomVideoCommand(video.id,{type:'pause'});
    assert.equal(channel.sent.at(-1).action.type,'pause');
    sendRoomVideoCommand(video.id,{type:'play'});
    assert.deepEqual(host.state.target,{kind:'clip',clip:worksheet,scrollAnchor});
    assert.equal(channel.sent.at(-1).action.type,'play');
    host.showClip(crop.clip);await flush();
    releases.mock.restore();
    const latest=channel.sent.filter(message=>message.type==='frame').at(-1);
    channel.receive({type:'shown',channel:channelId,generation:latest.scene.generation,revision:latest.scene.revision});
    published=latest;
    const status={playing:true,position:13,duration:60,volume:.4};
    channel.receive({type:'media-status',sequence:0,channel:channelId,generation:published.scene.generation,revision:published.scene.revision-1,id:video.id,status});
    assert.equal(getRoomVideoStatus(video.id),null,'stale output cannot replace confirmed status');
    channel.receive({type:'media-status',sequence:2,channel:channelId,generation:published.scene.generation,revision:published.scene.revision,id:video.id,status});
    assert.deepEqual(getRoomVideoStatus(video.id),status);
    sendRoomVideoCommand(video.id,{type:'pause'});
    const pauseCommand=channel.sent.at(-1);assert.equal(pauseCommand.type,'media-command');assert.equal(pauseCommand.action.type,'pause');
    channel.receive({type:'media-status',sequence:0,channel:channelId,generation:published.scene.generation,revision:published.scene.revision,id:video.id,status:{...status,position:14}});
    assert.equal(getRoomVideoStatus(video.id)?.position,13,'an old player report cannot acknowledge a new command');
    channel.receive({type:'media-status',sequence:pauseCommand.sequence,channel:channelId,generation:published.scene.generation,revision:published.scene.revision,id:video.id,status:{...status,playing:false,position:13.1}});
    assert.equal(getRoomVideoStatus(video.id)?.playing,false);
    sendRoomVideoCommand(video.id,{type:'volume',value:.5});assert.deepEqual(channel.sent.at(-1).action,{type:'volume',value:.5});


    assert.equal(channel.sent.filter(message=>message.type==='frame').at(-1)?.media?.playing,true);
    host.setMediaFullscreen(video.id,true);await flush();
    assert.deepEqual(host.state.target,{...crop,scrollAnchor:undefined});
    const full=channel.sent.filter(message=>message.type==='frame').at(-1);
    assert.equal(full.mediaFullscreen,true);assert.equal(full.scene.presentation.clip.id,video.id);
    host.playMedia(video.id,false,21);assert.deepEqual(host.state.target,{...crop,scrollAnchor:undefined});
    channel.receive({type:'media-fullscreen-exit',channel:channelId,generation:full.scene.generation-1,id:video.id});
    assert.equal(host.state.mediaFullscreenId,video.id);
    channel.receive({type:'media-fullscreen-exit',channel:channelId,generation:full.scene.generation,id:video.id});await flush();
    const restored=channel.sent.filter(message=>message.type==='frame').at(-1);
    assert.equal(restored.mediaFullscreen,false);assert.equal(restored.scene.presentation.clip.id,crop.clip.id);
    assert.equal(restored.media.position,21);assert.equal(restored.media.playing,false);
    host.setMediaFullscreen(video.id,true);host.showMaterial(video.id,'Test');assert.equal(host.state.mediaFullscreenId,null);
    host.showClip({...crop.clip,id:'other',x:950});host.playMedia(video.id,true,22);assert.equal(host.state.target.kind,'material');
    const otherClip={...worksheet,id:'later'};host.showClip(otherClip);
    channel.receive({type:'media-status',sequence:0,channel:channelId,generation:published.scene.generation,revision:published.scene.revision,id:video.id,status:{...status,position:22.1}});assert.equal(host.state.target.kind,'clip','late output status cannot act as a Play command');
    host.setCanvas();await flush();
    assert.equal(channel.sent.filter(message=>message.type==='frame').at(-1)?.media.id,video.id);
    host.showClip(otherClip);
    host.playMedia(video.id,false,22.1);host.playMedia(video.id,true,22.1);assert.equal(host.state.target.kind,'clip');
    const secondVideo={...video,id:'video-2',x:1600};
    elements.push(secondVideo);
    sendRoomVideoCommand(secondVideo.id,{type:'play'});await flush();
    assert.equal(channel.sent.filter(message=>message.type==='frame').at(-1)?.media.id,secondVideo.id);
    assert.equal(getRoomVideoStatus(video.id)?.playing,false);
    host.attach(null,'lesson-2');
    assert.equal(host.state.mediaFullscreenId,null);
    assert.equal(host.state.mediaId,null);
    const neutral=channel.sent.filter(message=>message.type==='frame').at(-1);
    channel.receive({type:'shown',channel:channelId,generation:neutral.scene.generation,revision:neutral.scene.revision});
    assert.equal(host.state.ready,false,'an ephemeral neutral frame does not confirm the next lesson');
    host.attach(api as any,'lesson-2');await flush();
    const waiting=channel.sent.filter(message=>message.type==='frame').at(-1);
    assert.equal(waiting.roomWaiting,true);
    assert.ok(waiting.scene.revision>neutral.scene.revision);
    assert.deepEqual(waiting.scene.elements,[]);
    channel.receive({type:'shown',channel:channelId,generation:waiting.scene.generation,revision:waiting.scene.revision});
    assert.equal(host.state.ready,true);
    assert.equal(host.getPreviewSnapshot()?.roomWaiting,true);
  } finally {
    host.stop();mock.timers.reset();globalThis.BroadcastChannel=beforeChannel;
    if(beforeWindow)Object.defineProperty(globalThis,'window',beforeWindow);else Reflect.deleteProperty(globalThis,'window');
  }
});

test('Room retains a queued full projection until teacher ink finishes or cancels',async()=>{
  const beforeWindow=Object.getOwnPropertyDescriptor(globalThis,'window'),beforeChannel=globalThis.BroadcastChannel;
  Object.defineProperty(globalThis,'window',{configurable:true,value:{open:()=>({closed:false,close:()=>{},focus:()=>{}})}});
  globalThis.BroadcastChannel=Channel as any;
  mock.timers.enable({apis:['setTimeout','setInterval','Date']});
  const host=new RoomCanvasHost();
  const api={getSceneElements:()=>[video],getSceneElementsIncludingDeleted:()=>[video],getFiles:()=>({}),getAppState:()=>({viewBackgroundColor:'#fff',width:1000,height:800}),onChange:()=>()=>{},onScrollChange:()=>()=>{}};
  const flush=async()=>{mock.timers.tick(100);await new Promise<void>(resolve=>setImmediate(resolve));};
  try {
    host.attach(api as any,'lesson');await host.start();host.setCanvas();
    const channel=Channel.current,channelId=(host as any).channelId;
    channel.receive({type:'ready',channel:channelId,width:1440,height:1000});await flush();
    const first=channel.sent.filter(message=>message.type==='frame').at(-1);
    channel.receive({type:'shown',channel:channelId,generation:first.scene.generation,revision:first.scene.revision});
    const count=channel.sent.filter(message=>message.type==='frame').length;
    host.retry();host.setInkPreview('draft');await flush();await flush();
    assert.equal(channel.sent.filter(message=>message.type==='frame').length,count,'queued work cannot publish during an unfinished gesture');
    host.setInkPreview(null);await flush();await flush();
    assert.equal(channel.sent.filter(message=>message.type==='frame').length,count+1,'cancel also resumes dirty work when the canonical scene did not change');
  } finally {
    host.stop();mock.timers.reset();globalThis.BroadcastChannel=beforeChannel;
    if(beforeWindow)Object.defineProperty(globalThis,'window',beforeWindow);else Reflect.deleteProperty(globalThis,'window');
  }
});

for (const lessonChanged of [true, false]) {
  test(lessonChanged ? 'Room ignores a late projection failure after the next lesson is shown'
    : 'Room reports a projection failure for the current lesson', async t => {
    const beforeWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const beforeChannel = globalThis.BroadcastChannel;
    Object.defineProperty(globalThis, 'window', {configurable:true, value:{open:()=>({closed:false, close(){}, focus(){}})}});
    globalThis.BroadcastChannel = Channel as any;
    t.mock.timers.enable({apis:['setTimeout','setInterval','Date']});
    const logError = t.mock.method(console, 'error', () => {});
    const host = new RoomCanvasHost();
    t.after(() => {
      waitForProjection = undefined;
      host.stop();
      globalThis.BroadcastChannel = beforeChannel;
      if (beforeWindow) Object.defineProperty(globalThis, 'window', beforeWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    });
    const api = {getSceneElements:()=>[], getSceneElementsIncludingDeleted:()=>[], getFiles:()=>({}),
      getAppState:()=>({viewBackgroundColor:'#fff', width:1000, height:800}),
      onChange:()=>()=>{}, onScrollChange:()=>()=>{}};
    let rejectProjection: ((error: Error) => void) | undefined;
    waitForProjection = () => new Promise<void>((_resolve, reject) => { rejectProjection = reject; });
    host.attach(api as any, 'lesson-a');
    await host.start();
    host.setCanvas();
    const channel = Channel.current, channelId = (host as any).channelId;
    channel.receive({type:'ready', channel:channelId, width:1440, height:1000});
    t.mock.timers.tick(100);
    assert.ok(rejectProjection, 'the first lesson projection is in flight');

    if (lessonChanged) {
      host.attach({...api} as any, 'lesson-b');
      host.waitForClip();
      const waiting = channel.sent.filter(message => message.type==='frame').at(-1);
      assert.equal(waiting.roomWaiting, true);
      channel.receive({type:'shown', channel:channelId, generation:waiting.scene.generation, revision:waiting.scene.revision});
      assert.equal(host.state.ready, true, 'the next lesson has confirmed its waiting frame');
    }

    const messageCount = channel.sent.length;
    const failure = new Error('Synthetic projection failure');
    rejectProjection(failure);
    await new Promise<void>(resolve => setImmediate(resolve));
    const inputReady = channel.sent.slice(messageCount).filter(message => message.type==='input-ready');
    if (lessonChanged) {
      assert.equal(host.state.ready, true, 'the old failure must not revoke the confirmed Room');
      assert.equal(host.state.error, null);
      assert.deepEqual(inputReady, []);
      assert.equal(logError.mock.callCount(), 0);
    } else {
      assert.equal(host.state.ready, false);
      assert.equal(host.state.error, failure.message);
      assert.deepEqual(inputReady.map(message => message.ready), [false]);
      assert.equal(logError.mock.callCount(), 1);
    }
  });
}

for (const timing of ['retry', 'queued', 'in flight'] as const) {
  for (const outcome of ['commit', 'cancel'] as const) {
    test(`Room teacher ink: ${timing} projection, ${outcome}`, async t => {
      const beforeWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
      Object.defineProperty(globalThis, 'window', {configurable:true, value:{open:()=>({closed:false, close(){}, focus(){}})}});
      const beforeChannel = globalThis.BroadcastChannel;
      globalThis.BroadcastChannel = Channel as any;
      t.mock.timers.enable({apis:['setTimeout','setInterval','Date']});
      const host = new RoomCanvasHost();
      t.after(() => {
        waitForProjection = undefined;
        host.stop();
        globalThis.BroadcastChannel = beforeChannel;
        if (beforeWindow) Object.defineProperty(globalThis, 'window', beforeWindow);
        else Reflect.deleteProperty(globalThis, 'window');
      });
      const base = {...video, id:'board-object', customData:{}};
      const draft = {id:'stroke', type:'freedraw', version:1, x:0, y:0, width:20, height:20, angle:0,
        isDeleted:false, groupIds:[], points:[[0,0],[10,10]], pressures:[0.5,0.5]};
      let elements: object[] = [base];
      let changed: () => void;
      const api = {getSceneElements:()=>elements, getSceneElementsIncludingDeleted:()=>elements, getFiles:()=>({}),
        getAppState:()=>({viewBackgroundColor:'#fff', width:1000, height:800}),
        onChange:(listener:()=>void)=>{changed=listener; return ()=>{};}, onScrollChange:()=>()=>{}};
      const tick = async (ms=100) => {
        t.mock.timers.tick(ms);
        await new Promise<void>(resolve => setImmediate(resolve));
      };
      host.attach(api as any, 'lesson');
      await host.start();host.setCanvas();
      changed!();
      await tick();
      const channel = Channel.current, channelId = (host as any).channelId;
      const frames = () => channel.sent.filter(message => message.type==='frame');
      const patches = () => channel.sent.filter(message => message.type==='ink').map(message=>message.patch);
      channel.receive({type:'ready', channel:channelId, width:1440, height:1000});
      await tick();
      assert.equal(frames().length, 1);
      const first = frames()[0].scene;
      assert.deepEqual(first.elements, [base]);
      channel.receive({type:'shown', channel:channelId, generation:first.generation, revision:first.revision});

      let releaseProjection: (()=>void) | undefined;
      if (timing==='retry') {
        host.retry();
      } else {
        elements = [{...base, x:20, version:2}];
        changed!();
        await tick(35); // Inspect the change and queue the canonical projection.
        if (timing==='in flight') {
          waitForProjection = () => new Promise<void>(resolve => {releaseProjection=resolve;});
          await tick(50);
          assert.ok(releaseProjection, 'the projector has taken its snapshot and is awaiting completion');
        }
      }
      host.setInkPreview(draft.id);
      const background = [...elements];
      elements = [...background, draft];
      changed!();
      waitForProjection = undefined;
      releaseProjection?.();
      await tick();
      await tick();
      const finished = {...draft, version:2, points:[...draft.points,[20,20]], pressures:[...draft.pressures,0.5]};
      elements = [...background, finished];
      changed!();
      await tick();
      await tick();
      assert.deepEqual(frames().map(message=>message.scene), [first], 'only the acknowledged frame during ink');
      const incremental = timing!=='retry';
      assert.deepEqual(patches().map(patch=>[patch.operation,patch.revision,patch.element.points]),
        incremental ? [['upsert',1,draft.points],['upsert',2,[[20,20]]]] : []);

      if (outcome==='cancel') elements = background;
      host.setInkPreview(null);
      await tick();
      await tick();
      await tick();
      assert.equal(frames().length, 2, 'resume queued work exactly once');
      assert.deepEqual(frames()[1].scene.elements, outcome==='cancel' ? background : [...background, finished]);
      const cancel = patches().filter(patch=>patch.operation==='cancel');
      assert.deepEqual(cancel.map(patch=>[patch.id,patch.baseRevision,patch.revision]),
        incremental && outcome==='cancel' ? [[draft.id,2,3]] : []);
    });
  }
}

test('Room forwards camera motion immediately, bounds source checks and gives real edits priority',async()=>{
  const beforeWindow=Object.getOwnPropertyDescriptor(globalThis,'window'),beforeChannel=globalThis.BroadcastChannel;
  Object.defineProperty(globalThis,'window',{configurable:true,value:{open:()=>({closed:false,close:()=>{},focus:()=>{}})}});
  globalThis.BroadcastChannel=Channel as any;
  mock.timers.enable({apis:['setTimeout','setInterval','Date']});
  const host=new RoomCanvasHost();
  const elements=[{...video}];
  let notify:(hint?:'camera')=>void=()=>{},scroll=()=>{};
  let checks=0;
  let active=false;
  const api={
    getSceneElements:()=>elements,getSceneElementsIncludingDeleted:()=>elements,
    getFiles:()=>{checks++;return {};},
    getAppState:()=>({viewBackgroundColor:'#fff',width:1000,height:800,isResizing:active}),
    onChange:(cb:(...args:unknown[])=>void)=>{notify=hint=>cb(elements,{}, {},hint);return ()=>{};},
    onScrollChange:(cb:()=>void)=>{scroll=cb;return ()=>{};},
  };
  const advance=async(ms:number)=>{mock.timers.tick(ms);await new Promise<void>(resolve=>setImmediate(resolve));};
  try {
    host.attach(api as any,'lesson-1');await host.start();host.setCanvas();
    const channel=Channel.current,channelId=(host as any).channelId;
    channel.receive({type:'ready',channel:channelId,width:1920,height:1080});
    await advance(100);
    const first=channel.sent.filter(message=>message.type==='frame').at(-1).scene;
    channel.receive({type:'shown',channel:channelId,generation:first.generation,revision:first.revision});
    notify();await advance(33);checks=0;
    const cameras=()=>channel.sent.filter(message=>message.type==='camera').length;
    const start=cameras();
    for(let i=0;i<10;i++){scroll();notify('camera');await advance(10);}
    assert.equal(cameras()-start,10);
    assert.equal(checks,0);
    await advance(100);
    assert.equal(checks,1,'even the last pan is checked');
    notify('camera');await advance(10);
    elements[0].x+=20;
    notify();notify('camera');await advance(23);
    assert.equal(checks,2,'a real edit preempts the camera timer');
    await advance(100);
    const latest=channel.sent.filter(message=>message.type==='frame').at(-1).scene;
    assert.ok(latest.revision>first.revision);
    assert.equal(latest.elements[0].x,elements[0].x);
    active=true;notify('camera');await advance(33);
    assert.equal(checks,3,'active editing takes the full path');
    active=false;notify('camera');host.attach(null,'next');await advance(250);
    assert.equal(checks,3,'detaching the editor cancels pending checks');
  } finally {
    host.stop();mock.timers.reset();globalThis.BroadcastChannel=beforeChannel;
    if(beforeWindow)Object.defineProperty(globalThis,'window',beforeWindow);else Reflect.deleteProperty(globalThis,'window');
  }
});
