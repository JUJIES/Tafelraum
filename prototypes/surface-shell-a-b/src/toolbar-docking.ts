export type ToolbarPosition = "top" | "right" | "bottom" | "left";

export type DockBounds = Pick<DOMRect, "top" | "right" | "bottom" | "left">;

export function nearestDock(x: number, y: number, bounds: DockBounds): ToolbarPosition {
  const distances: Record<ToolbarPosition, number> = {
    top: Math.abs(y - bounds.top),
    right: Math.abs(bounds.right - x),
    bottom: Math.abs(bounds.bottom - y),
    left: Math.abs(x - bounds.left),
  };

  return (Object.entries(distances) as Array<[ToolbarPosition, number]>).reduce(
    (nearest, current) => current[1] < nearest[1] ? current : nearest,
  )[0];
}

// Keep a stable target when a live preview moves the board beneath the pointer.
// Returning to the middle retains the last side that actually took its place.
export function previewDock(x: number, y: number, bounds: DockBounds,
    current: ToolbarPosition, previous: ToolbarPosition): ToolbarPosition {
  const horizontal = Math.min(bounds.right, Math.max(bounds.left, x));
  const vertical = Math.min(bounds.bottom, Math.max(bounds.top, y));
  const closest = nearestDock(horizontal, vertical, bounds);
  const distance = (side: ToolbarPosition) =>
    Math.abs(bounds[side] - (side === "left" || side === "right" ? horizontal : vertical));
  const candidate = distance(previous) < distance(closest) + 18 ? previous : closest;
  return distance(candidate) < 78 ? candidate : current;
}
