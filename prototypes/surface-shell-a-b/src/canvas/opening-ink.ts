import { penRenderingProfile } from "./pen-stroke.ts";
import type { ExcalidrawFreeDrawElement } from "@excalidraw/excalidraw/element/types";

// The editor restores a new element but keeps the original points array.
// Only its first render is eligible. Never serialize a growing pen gesture.
const opening = new WeakSet<object>();
export function markOpeningStroke(points: ExcalidrawFreeDrawElement["points"]) {
  if (Array.isArray(points)) opening.add(points);
}

const paths = new Map<string, {path: Path2D; points: number}>();
let retained = 0;
const pointLimit = 96_000;
const entryLimit = 512;

export function openingInkPath(
  stroke: ExcalidrawFreeDrawElement,
  outline: (element: ExcalidrawFreeDrawElement) => string,
): Path2D {
  const {points, pressures, strokeWidth, simulatePressure, lastCommittedPoint} = stroke;
  if (!opening.delete(points) || points.length < 8 || points.length > 4096
    || !Array.isArray(pressures) || pressures.length > points.length
    || !Number.isFinite(strokeWidth) || typeof simulatePressure !== "boolean"
    || !pressures.every(Number.isFinite)
    || !points.every(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite))) {
    return new Path2D(outline(stroke));
  }

  // Match every input of getFreeDrawSvgPath. Neither an element ID nor a
  // version counter identifies geometry after restoring an older archive.
  const key = JSON.stringify([points, pressures, strokeWidth, simulatePressure, !!lastCommittedPoint, penRenderingProfile(stroke.customData)]);
  const hit = paths.get(key);
  if (hit) {
    paths.delete(key);
    paths.set(key, hit);
    return hit.path;
  }
  const path = new Path2D(outline(stroke));
  paths.set(key, {path, points: points.length});
  retained += points.length;
  while (paths.size > entryLimit || retained > pointLimit) {
    const oldest = paths.keys().next().value!;
    retained -= paths.get(oldest)!.points;
    paths.delete(oldest);
  }
  return path;
}
