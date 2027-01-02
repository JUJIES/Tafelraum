import assert from 'node:assert/strict';
import test from 'node:test';
import {shadowRaster, intersectsShadowViewport, shapeShadowRegion, usesFullShadowRegion} from './shape-shadow-region.ts';
test('a huge zoomed shape has a viewport-sized filter, not a shape-sized bitmap',()=>{
 const r=shapeShadowRegion({centerX:700,centerY:450,width:30000,height:20000,angle:0},{width:1400,height:900});
 assert.equal(r.width,1496);assert.equal(r.height,996);
});
test('an ordinary fully visible shape keeps the full blur support',()=>{
 assert.deepEqual(shapeShadowRegion({centerX:400,centerY:300,width:200,height:100,angle:0},{width:1400,height:900}),{x:-48,y:-48,width:296,height:196});
});
test('fully offscreen shadows do not allocate a filter',()=>{
 const r=shapeShadowRegion({centerX:-2000,centerY:-2000,width:200,height:100,angle:0},{width:1400,height:900});
 assert.equal(r.width,0);assert.equal(r.height,0);
});
test('rotation conservatively covers all viewport corners with blur padding',()=>{
 const f={centerX:700,centerY:450,width:30000,height:20000,angle:Math.PI/4};
 const r=shapeShadowRegion(f,{width:1400,height:900});
 for(const [x,y] of [[0,0],[1400,0],[0,900],[1400,900]]){
  const dx=x-f.centerX,dy=y-f.centerY,c=Math.cos(f.angle),s=Math.sin(f.angle);
  const px=dx*c+dy*s+f.width/2,py=-dx*s+dy*c+f.height/2;
  assert.ok(px>=r.x+47.99&&px<=r.x+r.width-47.99);
  assert.ok(py>=r.y+47.99&&py<=r.y+r.height-47.99);
 }
 assert.ok(r.width<1800&&r.height<1800);
});

test('shadow culling accounts for rotation, overscan and re-entry', () => {
  const box = {centerX: -180, centerY: 100, width: 20, height: 420, angle: 0,
    viewportWidth: 800, viewportHeight: 600};
  assert.equal(intersectsShadowViewport(box), false);
  assert.equal(intersectsShadowViewport(box, true), true);
  assert.equal(intersectsShadowViewport({...box, centerX: -203}, true), false);
  assert.equal(intersectsShadowViewport({...box, angle: Math.PI / 2}), true);
  assert.equal(intersectsShadowViewport({...box, centerX: 880}), true);
  assert.equal(intersectsShadowViewport({...box, centerX: 400, centerY: 960}), false);
  assert.equal(intersectsShadowViewport({...box, centerX: 400}), true);
  assert.equal(intersectsShadowViewport({...box, viewportWidth: 0}), true);
});

test('only reuse full shadow filters away from every viewport edge', () => {
  const box = {centerX: 100, centerY: 100, width: 120, height: 90, viewportWidth: 175, viewportHeight: 175};
  assert.equal(usesFullShadowRegion(box), true);
  for (const change of [{viewportWidth: 174}, {viewportHeight: 174}, {centerX: 74}, {centerY: 74}]) {
    assert.equal(usesFullShadowRegion({...box, ...change}), false);
  }
  for (const angle of [0, Math.PI / 4, Math.PI / 2, Math.PI, -0.3]) {
    assert.deepEqual(shapeShadowRegion({...box, angle}, {width: 175, height: 175}),
      {x: -48, y: -48, width: 216, height: 186});
  }
});

test('shadow backing stores follow CSS pixels and stay bounded on large displays', () => {
  assert.deepEqual(shadowRaster(1536, 996), {width:1536, height:996, scale:1});
  assert.deepEqual(shadowRaster(4096, 2700), {width:2048, height:1350, scale:0.5});
  const rotated = shadowRaster(5001, 6127);
  assert.ok(rotated.width <= 2048 && rotated.height <= 2048);
  assert.ok(Math.abs(rotated.width / rotated.height - 5001 / 6127) < 1 / 2048);
});

test('panning inside a tile reuses the same clipped mask and never loses blur support',()=>{
 const viewport={width:1400,height:900};
 const frame={centerX:700,centerY:450,width:8000,height:4000,angle:0};
 const first=shapeShadowRegion(frame,viewport,192);
 assert.deepEqual(first,shapeShadowRegion({...frame,centerX:703,centerY:451},viewport,192));
 for(const angle of [0,0.42,Math.PI/2]){
  const rect={...frame, angle};
  const tight=shapeShadowRegion(rect,viewport);
  const tiled=shapeShadowRegion(rect,viewport,192);
  assert.ok(tiled.x<=tight.x&&tiled.y<=tight.y);
  assert.ok(tiled.x+tiled.width>=tight.x+tight.width&&tiled.y+tiled.height>=tight.y+tight.height);
  assert.ok(tiled.width<=tight.width+384&&tiled.height<=tight.height+384);
 }
});

test("individual blur resolution tapers without resizing the visible contour or shared sheet", () => {
  assert.deepEqual(shadowRaster(768, 430, "single"), {width:768, height:430, scale:1});
  assert.deepEqual(shadowRaster(1024, 600, "single"), {width:768, height:450, scale:0.75});
  assert.deepEqual(shadowRaster(901, 1581, "single"), {width:451, height:791, scale:0.5});
  assert.deepEqual(shadowRaster(901, 1581, "sheet"), {width:901, height:1581, scale:1});
  assert.equal(shadowRaster(6000, 3500, "single").width, 2048);
});
