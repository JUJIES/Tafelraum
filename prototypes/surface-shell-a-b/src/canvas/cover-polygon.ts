/** Native line coordinates start at a contour vertex; overlays use its bounds. */
export function coverPolygonBounds(points: readonly (readonly [number, number])[]) {
  const x = Math.min(...points.map((point) => point[0]));
  const y = Math.min(...points.map((point) => point[1]));
  return { x, y, points: points.map((point) => [point[0] - x, point[1] - y] as [number, number]) };
}
