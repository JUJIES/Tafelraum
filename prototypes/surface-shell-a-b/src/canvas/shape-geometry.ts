type Roundness = { type: 1 | 2 | 3; value?: number } | null | undefined;

/** Native Excalidraw radii are defined in scene units, before zoom. */
export function shapeRadius(edge: number, roundness: Roundness) {
  if (!roundness) return 0;
  return roundness.type === 3 ? Math.min(edge / 4, roundness.value ?? 32) : edge / 4;
}

/** Match the midpoint of the quadratic corner with a circular CSS arc.
 * Keep CSS shadows on large rectangles to avoid WebKit SVG raster stalls. */
export function rectangleShadowRadius(width: number, height: number, roundness: Roundness) {
  return shapeRadius(Math.min(width, height), roundness) * (2 + Math.SQRT2) / 4;
}

/** Native diamonds round their four vertices with two independent radii.
 * The engine snaps the axes in scene coordinates, even on unrounded diamonds. */
export function diamondShadowPath(width: number, height: number, roundness: Roundness, zoom: number) {
  const x = Math.floor(width / 2) + 1;
  const y = Math.floor(height / 2) + 1;
  const rx = shapeRadius(x, roundness);
  const ry = shapeRadius(y, roundness);
  const p = (a: number, b: number) => `${a * zoom} ${b * zoom}`;
  const corner = (a: number, b: number, dx: number, dy: number) =>
    roundness ? `C ${p(a, b)} ${p(a, b)} ${p(a + dx, b + dy)}` : "";
  return [
    `M ${p(x + rx, ry)}`,
    `L ${p(width - rx, y - ry)}`, corner(width, y, -rx, ry),
    `L ${p(x + rx, height - ry)}`, corner(x, height, -rx, -ry),
    `L ${p(rx, y + ry)}`, corner(0, y, rx, -ry),
    `L ${p(x - rx, ry)}`, corner(x, 0, rx, ry), "Z",
  ].join(" ");
}
