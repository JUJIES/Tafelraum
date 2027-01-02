type Roundness = { type: 1 | 2 | 3; value?: number } | null | undefined;

/** Native Excalidraw radii are defined in scene units, before zoom. */
export function shapeRadius(edge: number, roundness: Roundness) {
  if (!roundness) return 0;
  return roundness.type === 3 ? Math.min(edge / 4, roundness.value ?? 32) : edge / 4;
}

/** Match the midpoint of the quadratic corner with a circular CSS arc.
 * Use this fast path only for subpixel differences at the current zoom. */
export function rectangleShadowRadius(width: number, height: number, roundness: Roundness) {
  return shapeRadius(Math.min(width, height), roundness) * (2 + Math.SQRT2) / 4;
}

// A midpoint-matched circular arc deviates from the native quadratic by
// at most 1.49% of the CSS radius. Below 32 CSS px that is under half a
// pixel. Larger corners need the actual contour to avoid a visible halo.
export function needsExactRectangleShadow(projectedRadius: number) {
  return projectedRadius > 32;
}
