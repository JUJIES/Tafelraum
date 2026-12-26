import assert from 'node:assert/strict';
import test from 'node:test';
import { WheelRuntime, available, validEntries, type WheelConfig } from './wheel/runtime.ts';
import { validRoomWheelCommand } from '../live/room-timer.ts';

const carrier = {id:'wheel',type:'rectangle',customData:{surfaceKind:'wheel-widget',wheelEntries:['A','A','B']}};

test('draws are transient, revision checked and cannot overlap or repeat a slot',()=>{
  const runtime=new WheelRuntime(()=>assert.fail('draws must never save'));
  runtime.reconcile([carrier]);
  const state=()=>runtime.get('wheel')!;
  const used=new Set<number>();
  for(let i=0;i<3;i++){
    const revision=state().revision;
    const now=i*10000;
    assert.ok(runtime.apply('wheel',{type:'spin'},revision,now));
    assert.equal(runtime.apply('wheel',{type:'spin'},revision,now+9000),false);
    assert.equal(runtime.apply('wheel',{type:'spin'},state().revision,now+1000),false);
    used.add(state().draw!.index);
    runtime.reconcile([structuredClone(carrier)]);
    assert.equal(available(state()).length,2-i);
  }
  assert.equal(used.size,3);
  assert.equal(runtime.apply('wheel',{type:'spin'},state().revision,30000),false);
  assert.ok(runtime.apply('wheel',{type:'reset'},state().revision,30000));
  assert.deepEqual(available(state()),[0,1,2]);
  assert.equal(state().draw,null);
});

test('editing preserves duplicate occurrences, removing and restoring a carrier clears run state',()=>{
  const saves:WheelConfig[]=[];
  const runtime=new WheelRuntime(config=>saves.push(config));
  runtime.reconcile([carrier]);
  const state=()=>runtime.get('wheel')!;
  runtime.apply('wheel',{type:'spin'},state().revision,0);
  const old=state().draw!.index;
  const names=['A','B','A','C'];
  assert.ok(runtime.apply('wheel',{type:'list',names,once:true,replace:false},state().revision,10000));
  assert.deepEqual(state().history,[[0,2,1][old]]);
  assert.equal(saves.length,1);
  assert.deepEqual(Object.keys(saves[0]).sort(),['id','names','once','sound']);
  assert.deepEqual(saves[0].names,names);
  const revision=state().revision;
  runtime.reconcile([]);
  runtime.reconcile([carrier]);
  assert.deepEqual(state().history,[]);
  assert.equal(runtime.apply('wheel',{type:'spin'},revision),false);
});

test('only bounded entries and current Room draw controls are accepted',()=>{
  for(const entries of [[],['A'],['A','  '],['A','B\nC'],['A','x'.repeat(61)],Array(33).fill('X')])
    assert.equal(validEntries(entries),false);
  assert.ok(validEntries(Array(32).fill('X')));
  const cmd={type:'wheel-action',generation:1,revision:1,channel:'x',id:'opaque',action:{type:'spin'}};
  assert.ok(validRoomWheelCommand(cmd));
  assert.equal(validRoomWheelCommand({...cmd,revision:-1}),false);
  assert.equal(validRoomWheelCommand({...cmd,action:{type:'list',names:['A','B']}}),false);
});
