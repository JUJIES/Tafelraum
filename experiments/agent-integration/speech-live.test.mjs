import test from 'node:test';
import assert from 'node:assert/strict';
import {recordSpeech} from './speech-live.mjs';

test('Live abort, invalid format, early close and provider errors never retry or expose provider content',async t=>{
  let active, opens=0;
  t.mock.method(globalThis,'WebSocket',function(){
    opens++;
    active={send(){},close(){this.closed=true}};
    return active;
  });
  for (const event of [null,{type:'session.started',session:{audio:{format:{rate:8000}}}},
    {type:'session.closed'},{type:'error',message:'private'}, {type:'session.output_audio.delta',delta:'!'}]) {
    const controller=new AbortController();
    const result=recordSpeech({signal:controller.signal,text:'Test',voice:'flitz',apiKey:'synthetic'});
    active.onopen();
    if(event) active.onmessage({data:JSON.stringify(event)});
    else controller.abort();
    await assert.rejects(result,event?/Live-Aufnahme unvollständig/:{name:'AbortError'});
    assert.ok(active.closed);
  }
  assert.equal(opens,5);
});
