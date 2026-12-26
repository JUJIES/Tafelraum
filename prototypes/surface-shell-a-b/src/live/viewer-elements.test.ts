import assert from "node:assert/strict";
import test from "node:test";
import { applyInkPreviewPatch, type InkPreviewPatch, type PublicElement } from "../../../../shared/live-canvas/protocol.ts";
import { discardCommittedInkPreviews, incrementalLinearElementIndex, reuseViewerElements } from "./viewer-elements.ts";

const rectangle = (id: string): PublicElement => ({ id, type: "rectangle", x: 0, y: 0, width: 10, height: 10 });
const line = (id: string, points: [number,number][]): PublicElement => ({ id, type: "line", x: 0, y: 0, width: 10, height: 10, points });

test("viewer isolates a single changed linear delta while retaining the rest of the scene", () => {
  const paper = rectangle("paper"), before = line("ink", [[0,0],[1,1]]), after = line("ink", [[0,0],[1,1],[2,2]]);
  assert.equal(incrementalLinearElementIndex([paper,before],[paper,after],[{id:"paper"},{id:"ink"}]),1);
});

test("switching a polygon cover finish must restore its native opacity and metadata", () => {
  const solid = line("mask", [[0,0],[10,0],[10,10],[0,10],[0,0]]);
  const glass = {...solid, roomGlass:true};
  assert.equal(incrementalLinearElementIndex([glass], [solid], [glass]), null);
  assert.equal(incrementalLinearElementIndex([solid], [glass], [solid]), null);
});

test("viewer falls back for snapshots, order changes, multiple changes and bound lines", () => {
  const a = rectangle("a"), b = line("b", [[0,0],[1,1]]), changedA = {...a,x:1}, changedB = line("b", [[0,0],[2,2]]);
  assert.equal(incrementalLinearElementIndex([a,b],[changedA,changedB],[{id:"a"},{id:"b"}]),null);
  assert.equal(incrementalLinearElementIndex([a,b],[b,a],[{id:"a"},{id:"b"}]),null);
  assert.equal(incrementalLinearElementIndex([a,b],[{...a},{...b}],[{id:"a"},{id:"b"}]),null);
  assert.equal(incrementalLinearElementIndex([a,b],[a,{...changedB,boundElements:[{id:"label",type:"text"}]}],[{id:"a"},{id:"b"}]),null);
  assert.equal(incrementalLinearElementIndex([a,b],[line('a',[[0,0],[1,1]]),b],[{id:'a'},{id:'b'}]),null,'type changes need full restoration');
  assert.equal(incrementalLinearElementIndex([a,{...b,boundElements:[{id:'label',type:'text'}]}],[a,changedB],[{id:'a'},{id:'b'}]),null,'removing a binding needs full restoration');
  assert.equal(incrementalLinearElementIndex([a,b],[a,line('b',[[2,3],[5,6]])],[{id:'a'},{id:'b'}]),null,'unnormalized line origins need import normalization');
});

test("canonical content clears only superseded transient ink previews", () => {
  const previews=new Map([["committed",1],["active",3]]);
  discardCommittedInkPreviews(previews,[rectangle("committed")]);
  assert.deepEqual([...previews],[['active',3]]);
});

test("Room ink deltas keep point and pressure ranges aligned and reject stale updates", () => {
  const previous = { revision:1, element:{...line("ink",[[0,0],[1,1]]),type:"freedraw" as const,pressures:[0.1,0.2]} };
  const patch:InkPreviewPatch = {
    type:"patch",channel:"ink",generation:1,id:"ink",operation:"upsert",baseRevision:1,revision:2,
    pointStart:1,pointDeleteCount:1,element:{...previous.element,points:[[2,2],[3,3]],pressures:[0.4,0.8]},
  };
  const result=applyInkPreviewPatch(previous,patch);
  assert.deepEqual(result?.element.points,[[0,0],[2,2],[3,3]]);
  assert.deepEqual(result?.element.pressures,[0.1,0.4,0.8]);
  assert.throws(()=>applyInkPreviewPatch(result!,patch),/conflict/);
  assert.throws(()=>applyInkPreviewPatch(previous,{...patch,pointStart:3}),/conflict/);
  assert.throws(()=>applyInkPreviewPatch(previous,{...patch,element:{...patch.element,pressures:[0.4]}}),/conflict/);
  assert.equal(applyInkPreviewPatch(result!,{...patch,operation:"end",baseRevision:2,revision:3}),null);
});

test("viewer keeps unchanged restored content through an ink commit, never across a reset", () => {
  const page = { ...rectangle("page"), updated: 1, versionNonce: 8, groupIds: ["g"] };
  const imported = { ...page, updated: 2, versionNonce: 42, groupIds: ["g"] };
  const ink = line("ink", [[0, 0], [1, 1]]);
  const next = reuseViewerElements<PublicElement>([page], [imported, ink]);
  assert.equal(next[0], page);
  assert.equal(next[1], ink);
  assert.equal(reuseViewerElements(null, [imported])[0], imported);
  assert.equal(page.updated, 1);
});

test("restored geometry, bindings, assets and cover state override existing viewer rasters", () => {
  const before = {
    ...line("ink", [[0, 0], [3, 5]]), version: 3, versionNonce: 4, fileId: "page",
    boundElements: [{ id: "label", type: "text" }], pressures: [0.2, 0.3],
    customData: {roomGlass: true, roomPigment: {width: 1, x: 0}},
  };
  for (const change of [
    { points: [[0, 0], [3, 6]] }, { pressures: [0.2, 0.4] }, { version: 4 },
    { boundElements: [] }, { fileId: "other" }, { opacity: 0 }, { x: 1 },
    { customData: {roomGlass: true, roomPigment: {width: 1, x: 0.1}} },
    { customData: {roomGlass: false, roomPigment: {width: 1, x: 0}} },
  ]) {
    const changed = { ...before, ...change };
    assert.equal(reuseViewerElements<{id:string}>([before], [changed])[0], changed);
  }
  const b = rectangle("b");
  const reordered = [{...b}, {...before}];
  const result = reuseViewerElements<{id:string}>([before,b], reordered);
  assert.notEqual(result[0], b);
  assert.notEqual(result[1], before);
});
