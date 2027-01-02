import assert from "node:assert/strict";
import test from "node:test";
import type { ShapeShadowFrame } from "./canvas-element-frames";
import { planShadowBatch, planShadowLayers } from "./shape-shadow-batch.ts";

const cards: ShapeShadowFrame[] = Array.from({length: 120}, (_, i) => ({
  elementId: String(i), fillColor: "#fff", shapeType: "rectangle", width: 42, height: 36, strokeWidth: 4, cornerRadius: 9,
  viewportWidth: 1200, viewportHeight: 800, centerX: i * 10, centerY: 120,
  opacity: (i % 5 + 1) / 5, angle: 0, origin: { x: 0, y: 0 },
}));

test("the sheet reuses matching silhouettes and keeps each position and opacity", () => {
  const ordinary = planShadowBatch(cards);
  assert.deepEqual(ordinary, [cards]);
  const mixed = cards.map((card, index) => index % 2 ? card : {...card, shapeType:"ellipse" as const});
  const groups = planShadowBatch(mixed);
  assert.deepEqual(groups?.map(group => group.length), [60, 60]);
  assert.equal(new Set(groups?.flat()).size, mixed.length);
});

test("unique, large, sparse and rotated shapes use the normal renderer", () => {
  assert.equal(planShadowBatch(cards.slice(0, 10)), null);
  for (const change of [{width:800}, {height:750}, {angle:.01}]) {
    assert.equal(planShadowBatch([{...cards[0], ...change}, ...cards.slice(1)]), null);
  }
  assert.equal(planShadowBatch(cards.map((card,i) => ({...card, width:card.width+i/100}))), null);
});

test("occlusion follows scene order even when the front shape starts further left", () => {
  const back = cards[3], front = cards[0], far = cards[11];
  const frames = [back, far, front];
  const plan = planShadowLayers(frames, false);
  assert.deepEqual(plan?.occluders, new Map([[back, [front]]]));
  assert.deepEqual(planShadowLayers([front, back], true)?.occluders, new Map([[front, [back]]]));
  assert.deepEqual(frames, [back, far, front]);
  assert.equal(planShadowLayers([far, front], true), null);
});

test("rotated bounds and multiple front shapes mask only lower shadows", () => {
  const back = {...cards[0], width:10, height:120, angle:Math.PI / 2};
  const middle = cards[6], top = cards[7];
  const plan = planShadowLayers([back, middle, top], false);
  assert.deepEqual(plan?.occluders, new Map([[back, [middle, top]], [middle, [top]]]));
  assert.equal(planShadowLayers([{...back, angle:0}, middle], false), null);
});

test("repeated overlaps use the ordered sheet while disjoint Chromium cards keep CSS", () => {
  assert.deepEqual(planShadowLayers(cards, false), {batch: [cards]});
  const grid = cards.map((frame, i) => ({...frame, centerX:i*60}));
  assert.equal(planShadowLayers(grid, false), null);
  assert.deepEqual(planShadowLayers(grid, true), {batch:[grid]});
});

test("deep zoom skips a cutout only while the higher shape cannot reach a visible edge", () => {
  const large = {...cards[0], centerX:1000,centerY:800,width:2000,height:1600,
    mask:{path:{} as Path2D,zoom:8,roundness:null}};
  const front = {...cards[1], centerX:1500,centerY:800,width:1400,height:1200};
  assert.equal(planShadowLayers([large, front], false), null);
  for (const change of [{viewportWidth:2200}, {angle:.1}, {shapeType:"ellipse" as const}]) {
    assert.ok(planShadowLayers([{...large, ...change}, front], false)?.occluders);
  }
  assert.ok(planShadowLayers([large, {...front,centerX:701}], false)?.occluders);
});
