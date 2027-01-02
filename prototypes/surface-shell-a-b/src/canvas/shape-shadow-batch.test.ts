import assert from "node:assert/strict";
import test from "node:test";
import type { ShapeShadowFrame } from "./canvas-element-frames";
import { planShadowBatch } from "./shape-shadow-batch.ts";

const cards: ShapeShadowFrame[] = Array.from({length: 120}, (_, i) => ({
  elementId: String(i), shapeType: "rectangle", width: 42, height: 36, strokeWidth: 4, cornerRadius: 9,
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
