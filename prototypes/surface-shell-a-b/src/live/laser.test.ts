import assert from 'node:assert/strict';
import {test} from 'node:test';
import {trailDrift,trailStrength,visibleTrail,withinClip} from './laser-trail.ts';
import {boundedCamera} from './viewer-camera.ts';
import {parseHostPointer} from '../../../../shared/live-canvas/protocol.ts';

test('Room clip camera preserves local zoom, clamps panning and fits on reset',()=>{
  const clip={x:150,y:250,width:300,height:600};
  const start={width:820,height:1180,scrollX:999,scrollY:-999,zoom:{value:4}};
  const next=boundedCamera(start,clip,false,0);
  assert.deepEqual(next,{zoom:{value:4},scrollX:-150,scrollY:-555});
  const fit=boundedCamera(start,clip,true,0);
  assert.equal(fit.zoom.value,1180/600);
  assert.deepEqual(boundedCamera({...start,...fit},clip,false,0),fit);
});
test('ephemeral trails expire while annotation trails briefly survive and buffers stay bounded',()=>{
  const point={x:0,y:0,at:0,sequence:0,stroke:0,style:'comet' as const,pressed:false};
  assert.equal(visibleTrail([point,{...point,pressed:true}],500).length,1);
  assert.equal(visibleTrail([point,{...point,pressed:true}],1300).length,0);
  assert.equal(visibleTrail(Array.from({length:1000},()=>point),100).length,180);
});
test('laser styles and clip boundary are explicit; private properties never enter wire',()=>{
  const pointer={x:20,y:30,tool:'laser' as const,style:'spark',color:'#e39722',pressed:true};
  const parsed=parseHostPointer({...pointer,archivePath:'secret'});
  assert.deepEqual(parsed,pointer);
  assert.throws(()=>parseHostPointer({...pointer,style:'arbitrary-script'}));
  assert.equal(withinClip({...pointer,style:'spark'},{x:0,y:0,width:100,height:100}),true);
  assert.equal(withinClip({...pointer,x:200,style:'spark'},{x:0,y:0,width:100,height:100}),false);
});

test('laser taper stays continuous through a hold and expires without a residual edge', () => {
  const point = {x: 0, y: 0, at: 100, sequence: 4, stroke: 1, style: 'comet' as const, pressed: true};
  assert.equal(trailStrength(point, 99), 1);
  assert.equal(trailStrength(point, 725), .5);
  assert.equal(trailStrength({...point, pressed: false}, 725), 0);
  assert.ok(trailStrength(point, 1334) < .001);
  assert.equal(trailStrength(point, 1350), 0);
  const next = {...point, sequence: 5, at: 140};
  assert.equal(visibleTrail([point, next], 1351)[0].sequence, 5);
});

test('light motes require a moving held comet and remain sparse at any zoom', () => {
  const start = {x: 0, y: 0, at: 0, sequence: 0, stroke: 1, style: 'comet' as const, pressed: true};
  const point = {...start, x: 32, at: 125, sequence: 8};
  const drift = trailDrift(point, start, 1);
  assert.ok(drift && Math.abs(drift.y) <= 15 && Math.abs(drift.y) >= 7);
  assert.deepEqual(trailDrift(point, start, 1), drift);
  assert.equal(trailDrift(point, start, .5), undefined);
  assert.equal(trailDrift({...point, at: 124}, start, 1), undefined);
  assert.equal(trailDrift({...point, x: 0}, start, 1), undefined);
  assert.equal(trailDrift({...point, stroke: 2}, start, 1), undefined);
  assert.equal(trailDrift({...point, pressed: false}, start, 1), undefined);
  assert.equal(trailDrift({...point, style: 'ribbon'}, start, 1), undefined);
  assert.ok(trailDrift({...point, style: 'spark', pressed: false, at: 65}, start, 1));
});
