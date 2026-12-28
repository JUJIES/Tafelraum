export function distanceToSegment(point: { x: number; y: number }, start: readonly [number, number], end: readonly [number, number]) {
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

type Point = readonly [number, number];

function side([x, y]: Point, [ax, ay]: Point, [bx, by]: Point) {
  return Math.sign((x - ax) * (by - ay) - (y - ay) * (bx - ax));
}

/** Crossing segments have zero distance. Otherwise the closest pair
 * includes at least one endpoint, also for parallel or zero-length paths. */
export function segmentsWithinRadius(a: Point, b: Point, c: Point, d: Point, radius: number) {
  if (side(a, c, d) * side(b, c, d) < 0 && side(c, a, b) * side(d, a, b) < 0) return true;
  return distanceToSegment({ x: a[0], y: a[1] }, c, d) <= radius
    || distanceToSegment({ x: b[0], y: b[1] }, c, d) <= radius
    || distanceToSegment({ x: c[0], y: c[1] }, a, b) <= radius
    || distanceToSegment({ x: d[0], y: d[1] }, a, b) <= radius;
}
