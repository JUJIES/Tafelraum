import assert from 'node:assert/strict';
import test from 'node:test';
import { RoomMarkerPreparation, type PreparedMarker } from './room-marker.ts';
import type { RoomInkCommand } from './room-ink.ts';

const marker:RoomInkCommand={
  type:'ink-commit',kind:'marker',id:'test',channel:'room',generation:2,target:{mode:'free',id:null},
  color:'#114422',width:12,points:[[15,20],[30,40],[70,30]],
};

test('a late marker worker cannot unblock a subsequent gesture or stall the queue indefinitely', t=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'Worker');
  const job=new RoomMarkerPreparation();
  const replies:PreparedMarker[]=[];
  const workers:StubWorker[]=[];
  class StubWorker {
    onmessage?: (event:unknown)=>void;
    onerror?: (event:Event)=>void;
    stopped=false;
    postMessage(){ workers.push(this); }
    terminate(){ this.stopped=true; }
  }
  Object.defineProperty(globalThis,'Worker',{configurable:true,value:StubWorker});
  t.after(()=>{
    job.stop();
    if(original)Object.defineProperty(globalThis,'Worker',original);
    else delete (globalThis as any).Worker;
  });
  t.mock.timers.enable({apis:['setTimeout']});
  const done=(value:PreparedMarker)=>replies.push(value);
  assert.equal(job.start({...marker,points:marker.points.slice(0,2)},done),false);
  assert.equal(workers.length,0);
  assert.equal(job.start(marker,done),true);
  const late=workers[0].onmessage!;
  assert.ok(job.busy);
  t.mock.timers.tick(5000);
  assert.ok(!job.busy&&workers[0].stopped);
  assert.deepEqual(replies,[null]);
  assert.ok(job.start(marker,done));
  late({data:{points:[[10,10]]}});
  assert.ok(job.busy);
  workers[1].onerror!(new Event('error'));
  assert.ok(!job.busy&&workers[1].stopped);
  assert.deepEqual(replies,[null,'fallback']);
  assert.ok(job.start(marker,done));
  job.stop();
  t.mock.timers.tick(10000);
  assert.ok(workers[2].stopped);
  assert.equal(replies.length,2);
});
