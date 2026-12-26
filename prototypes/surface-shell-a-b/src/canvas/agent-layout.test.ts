import test from 'node:test';
import assert from 'node:assert/strict';
import {canvasLayout,sceneBox,workAnchor} from './agent-layout.ts';
import type {ExcalidrawElement} from '@excalidraw/excalidraw/element/types';
const view={scrollX:-100,scrollY:10,width:640,height:480,zoom:2};
const text=(id:string,x:number)=>({type:'text',x,y:0,id,width:36,height:32,angle:0,strokeWidth:1} as ExcalidrawElement);
test('visible scene, free space and measured text intersections at non-unit zoom',()=>{
 const empty=canvasLayout([],view)!;
 assert.deepEqual(empty.visible,{x:100,y:-10,width:320,height:240});
 assert.deepEqual(empty.free,empty.visible);
 const a=canvasLayout([text('a',90),text('b',104),text('c',500)],view)!;
 assert.deepEqual(a.clipped,['a']);
 assert.deepEqual(a.textOverlaps,[['a','b']]);
 assert.equal(a.outside,1);
 assert.ok(a.free && (a.free.x>=140||a.free.y>=32));
 const dense=canvasLayout(Array.from({length:500},(_,i)=>text(String(i),101)),view)!;
 assert.equal(dense.textOverlaps.length,12);
 assert.ok(dense.limited);
});
test('reversed strokes, rotations and a full viewport',()=>{
 const line={x:170,y:100,width:50,height:0,angle:0,points:[[0,0],[-50,0]]};
 assert.equal(sceneBox(line).x,120);
 assert.equal(sceneBox({...line,angle:Math.PI/2}).height,50);
 assert.equal(canvasLayout([{...text('all',0),y:-50,width:500,height:300}],view)?.free,undefined);
});
test('pending work uses a concrete point or an existing target, never a selection or missing key',()=>{
 const elements=[text('node',44)];
 assert.deepEqual(workAnchor([{type:'style',target:{elementId:'node'},color:'#000000'}],elements),{x:44,y:0});
 assert.deepEqual(workAnchor([{type:'arrow',key:'a',start:{key:'later'},end:{x:1,y:2}}],elements),{x:1,y:2});
 assert.equal(workAnchor([{type:'select',elementIds:['node']},{type:'move',targets:[{key:'missing'}],dx:1,dy:1}],elements),undefined);
});
