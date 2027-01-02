import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { SceneChangeTracker } from './scene-change-tracker.ts';

test('Room detects native mutations, ordering, deletion, image geometry and background without serializing ink', () => {
  const tracker = new SceneChangeTracker();
  const ink = {id:'ink',type:'freedraw',version:1,versionNonce:1,isDeleted:false,x:0,y:0,width:10,height:10,angle:0,points:[[0,0],[10,10]],pressures:[.5,.8]};
  const image = {...ink,id:'image',type:'image',status:'saved',crop:{x:0,y:0,width:10,height:10},scale:[1,1]};
  const scene = [ink,image] as unknown as ExcalidrawElement[];
  assert.equal(tracker.changed(scene,'white'),true);
  assert.equal(tracker.changed(scene,'white'),false);
  for (const mutate of [() => {ink.points[1][0]=12;}, () => {ink.pressures[0]=.7;}, () => {ink.x=5;},
    () => {ink.y=2;}, () => {ink.angle=.25;}, () => {ink.width++;}, () => {ink.height++;},
    () => {ink.points.push([11,11]);}, () => {ink.pressures.push(.9);}, () => {ink.version++;},
    () => {image.status='error';}, () => {image.crop.width=5;}, () => {image.scale[0]=-1;}, () => {ink.versionNonce++;}, () => {ink.isDeleted=true;},
    () => {scene.reverse();}, () => {scene.pop();}]) {
    mutate(); assert.equal(tracker.changed(scene,'white'),true); assert.equal(tracker.changed(scene,'white'),false);
  }
  assert.equal(tracker.changed(scene,'black'),true);
  assert.equal(tracker.changed(structuredClone(scene),'black'),false,'equivalent new references are not scene changes');
});

test('Room only collects isolated motion within a stable scene layout', () => {
  const tracker = new SceneChangeTracker();
  const scene = ['a','b'].map(id=>({id,x:0,angle:0,isDeleted:false})) as unknown as ExcalidrawElement[];
  const changes: ExcalidrawElement[] = [];
  tracker.changed(scene,'white',changes);
  assert.deepEqual(changes,[]);
  Object.assign(scene[0],{x:1});
  tracker.changed(scene,'white',changes);
  assert.deepEqual(changes,[scene[0]]);
  changes.length=0;
  tracker.changed(scene.reverse(),'white',changes);
  assert.deepEqual(changes,[]);
  Object.assign(scene[0],{angle:1});
  tracker.changed(scene,'white',changes);
  assert.deepEqual(changes,[]);
});
