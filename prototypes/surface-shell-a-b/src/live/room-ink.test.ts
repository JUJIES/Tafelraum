import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import type { RoomInkCommand } from './room-ink.ts';

const makeElement = (value: object) => ({...value, id:'generated',groupIds:[],isDeleted:false});
mock.module('@excalidraw/excalidraw', { namedExports: {
  newFreeDrawElement: makeElement, newLinearElement: makeElement,
} });
const { roomInkElement, validRoomInkCommand } = await import('./room-ink.ts');

const command:RoomInkCommand={
  type:'ink-commit',channel:'room',generation:2,id:'Excalidraw_ink-01',
  target:{mode:'clip',id:'clip-1'},kind:'pen',color:'#26323f',width:4,
  points:[[10,20],[25,30],[40,40]],
};

test('Room accepts native canvas IDs and rebuilds only supported ink geometry',()=>{
  assert.equal(validRoomInkCommand(command),true);
  const pen=roomInkElement(command);
  assert.equal(pen.id,command.id);
  assert.equal(pen.type,'freedraw');
  assert.equal(pen.customData?.role,'ink-pen');
  const marker=roomInkElement({...command,kind:'marker',color:'#e8c85b',width:17});
  assert.equal(marker.id,command.id);
  assert.equal(marker.type,'line');
  assert.equal(marker.customData?.role,'marker-ribbon');
});

test('Room keeps only native ink data and enforces the marker outline limit',()=>{
  const supplied = {...command, customData:{role:'private'}, link:'untrusted', groupIds:['origin'], opacity:0};
  const pen = roomInkElement(supplied);
  assert.deepEqual(pen.customData,{role:'ink-pen',penGeometryVersion:2});
  assert.ok(!pen.link);
  assert.equal(pen.opacity,100);
  assert.deepEqual(pen.groupIds,[]);
  assert.deepEqual(pen.points,[[0,0],[15,10],[30,20]]);
  assert.ok(pen.type === 'freedraw');
  assert.deepEqual(pen.pressures,[.5,.5,.5]);
  assert.throws(()=>roomInkElement({...command,kind:'marker'}, {
    x:0,y:0,width:1,height:1,points:Array(20_001).fill([0,0]),
  }),/zu lang/);
});

test('Room rejects malformed or oversized gestures before touching the lesson',()=>{
  assert.equal(validRoomInkCommand({...command,id:'../board.json'}),false);
  assert.equal(validRoomInkCommand({...command,width:Infinity}),false);
  assert.equal(validRoomInkCommand({...command,points:[[Number.NaN,0]]}),false);
  assert.equal(validRoomInkCommand({...command,points:[[1_000_001,0]]}),false);
  assert.equal(validRoomInkCommand({...command,points:Array(20_001).fill([0,0])}),false);
  assert.equal(validRoomInkCommand({...command,target:{mode:'free',id:'clip-1'}}),false);
});

test('Room accepts a bounded local HTML scroll anchor with an ink gesture',()=>{
  assert.equal(validRoomInkCommand({...command,htmlScroll:{materialId:'html-1',offset:{x:0,y:71}}}),true);
  assert.equal(validRoomInkCommand({...command,htmlScroll:{materialId:'html-1',offset:{x:0,y:Infinity}}}),false);
  assert.equal(validRoomInkCommand({...command,htmlScroll:{materialId:'../html',offset:{x:0,y:71}}}),false);
  assert.equal(validRoomInkCommand({...command,htmlScroll:null} as unknown as RoomInkCommand),false);
});

test('ink stops on the crossed edge of an axis-aligned or rotated paper',async()=>{
  const {inkExitFraction}=await import('../canvas/material-annotation-targets.ts');
  const bounds={x:-50,y:-20,width:100,height:40,angle:0};
  assert.equal(inkExitFraction(bounds,[0,0],{x:100,y:30}),.5);
  assert.equal(inkExitFraction(bounds,[50,0],{x:60,y:10}),0);
  assert.equal(inkExitFraction(bounds,[50,0],{x:30,y:10}),1);
  assert.ok(Math.abs(inkExitFraction({...bounds,angle:Math.PI/2},[0,0],{x:40,y:0})-.5)<1e-8);
});
