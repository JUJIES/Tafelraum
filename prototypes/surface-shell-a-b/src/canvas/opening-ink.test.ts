import assert from "node:assert/strict";
import test from "node:test";
import {markOpeningStroke, openingInkPath} from "./opening-ink.ts";

type Stroke = Parameters<typeof openingInkPath>[0];
const stroke = (offset: number, length = 20) => ({
  id: "same", version: 1, strokeWidth: 2, simulatePressure: false, lastCommittedPoint: null,
  points: Array.from({length}, (_, i) => [offset + i, 3 * i]),
  pressures: Array(length).fill(0.5),
}) as unknown as Stroke;

test("opening paths follow geometry across restores and bypass subsequent live draws", t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "Path2D");
  Object.defineProperty(globalThis, "Path2D", {value: class {}, configurable: true});
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "Path2D", descriptor);
    else Reflect.deleteProperty(globalThis, "Path2D");
  });
  const createPath = t.mock.fn(() => new Path2D());
  const open = (s: Stroke) => {
    markOpeningStroke(s.points);
    return openingInkPath(s, createPath);
  };
  const path = open(stroke(0));
  const loaded = stroke(0);
  assert.equal(open(loaded), path);
  assert.equal(createPath.mock.callCount(), 1);
  assert.notEqual(openingInkPath(loaded, createPath), path);
  for (const change of [
    {customData: {role: "ink-pen", penGeometryVersion: 3}},
    {strokeWidth: 3}, {simulatePressure: true}, {lastCommittedPoint: [1, 2]},
    {pressures: [0.2, ...stroke(0).pressures.slice(1)]}, {points: stroke(1).points},
  ]) assert.notEqual(open(Object.assign(stroke(0), change)), path);
  assert.equal(open(stroke(0)), path);
  assert.notEqual(open(stroke(2, 4)), open(stroke(2, 4)));
  assert.notEqual(open(stroke(2, 4100)), open(stroke(2, 4100)));
  for (let i = 1; i <= 512; i++) open(stroke(10 + i));
  const afterEviction = open(stroke(0));
  assert.notEqual(afterEviction, path);
  for (let i = 1; i <= 24; i++) open(stroke(i, 4096));
  assert.notEqual(open(stroke(0)), afterEviction);
});
