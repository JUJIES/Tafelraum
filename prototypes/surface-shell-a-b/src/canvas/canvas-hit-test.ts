import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { markerContainsPoint, markerRole } from "./marker-stroke";

function pointToUnrotatedElementSpace(element: ExcalidrawElement, point: { x: number; y: number }) {
  let pivotX = element.width / 2;
  let pivotY = element.height / 2;
  if (element.angle && (element.type === "line" || element.type === "arrow" || element.type === "freedraw")) {
    // Points are relative to the first point and can extend left or above it.
    let minX = 0, minY = 0, maxX = 0, maxY = 0;
    for (const [x, y] of element.points) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    pivotX = (minX + maxX) / 2;
    pivotY = (minY + maxY) / 2;
  }
  const centerX = element.x + pivotX;
  const centerY = element.y + pivotY;
  const deltaX = point.x - centerX;
  const deltaY = point.y - centerY;
  const cos = Math.cos(element.angle);
  const sin = Math.sin(element.angle);
  return {
    centerX: deltaX * cos + deltaY * sin,
    centerY: -deltaX * sin + deltaY * cos,
    x: deltaX * cos + deltaY * sin + pivotX,
    y: -deltaX * sin + deltaY * cos + pivotY,
  };
}

function distanceToSegment(point: { x: number; y: number }, start: readonly [number, number], end: readonly [number, number]) {
  const segmentX = end[0] - start[0];
  const segmentY = end[1] - start[1];
  const lengthSquared = segmentX * segmentX + segmentY * segmentY;
  if (lengthSquared === 0) return Math.hypot(point.x - start[0], point.y - start[1]);
  const progress = Math.max(0, Math.min(1, (
    (point.x - start[0]) * segmentX + (point.y - start[1]) * segmentY
  ) / lengthSquared));
  return Math.hypot(
    point.x - (start[0] + progress * segmentX),
    point.y - (start[1] + progress * segmentY),
  );
}

export function elementContainsPoint(element: ExcalidrawElement, point: { x: number; y: number }, padding: number) {
  if (element.isDeleted || element.type === "selection") return false;
  const local = pointToUnrotatedElementSpace(element, point);
  const strokePadding = padding + element.strokeWidth / 2;

  if (element.type === "freedraw" || element.type === "line" || element.type === "arrow") {
    if (element.points.length === 0) return false;
    if (element.customData?.role === markerRole && markerContainsPoint(element.points, local)) return true;
    if (element.points.length === 1) {
      return Math.hypot(local.x - element.points[0][0], local.y - element.points[0][1]) <= strokePadding;
    }
    return element.points.some((pointEntry, index) => (
      index > 0 && distanceToSegment(local, element.points[index - 1], pointEntry) <= strokePadding
    ));
  }

  const halfWidth = Math.abs(element.width) / 2;
  const halfHeight = Math.abs(element.height) / 2;
  if (element.type === "ellipse") {
    if (halfWidth === 0 || halfHeight === 0) return false;
    return (local.centerX / (halfWidth + padding)) ** 2 + (local.centerY / (halfHeight + padding)) ** 2 <= 1;
  }
  if (element.type === "diamond") {
    if (halfWidth === 0 || halfHeight === 0) return false;
    return Math.abs(local.centerX) / (halfWidth + padding) + Math.abs(local.centerY) / (halfHeight + padding) <= 1;
  }

  return local.x >= Math.min(0, element.width) - padding
    && local.x <= Math.max(0, element.width) + padding
    && local.y >= Math.min(0, element.height) - padding
    && local.y <= Math.max(0, element.height) + padding;
}

export function topmostElementAtPoint(elements: readonly ExcalidrawElement[], point: { x: number; y: number }, padding: number) {
  for (let index = elements.length - 1; index >= 0; index--) {
    if (elementContainsPoint(elements[index], point, padding)) return elements[index];
  }
  return null;
}
