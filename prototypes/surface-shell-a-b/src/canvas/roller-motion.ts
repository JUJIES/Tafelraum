import type { ImageCoverEdge } from "./image-cover.ts";

// Only the moving teacher canvas gets the shorter Room sampling interval.
export const movingRollers = new WeakSet<object>();

// Single pulls and batch commands share one interruptible animation per board.
// Finish the current history entry before another input or a programmatic undo.
export const rollerAnimations = new WeakMap<object, { finish(): void; stop(): void }>();

export function freeRollerEdge(dx: number, dy: number): ImageCoverEdge {
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "left" : "right";
  return dy > 0 ? "top" : "bottom";
}

export function cordTravel(axis: { x: number; y: number }, length: number, x: number, y: number, current: number) {
  const axial = axis.x * x + axis.y * y;
  const cross = Math.min(length, Math.abs(axis.y * x - axis.x * y));
  const reach = Math.sqrt((length + 1) ** 2 - cross ** 2);
  const gap = axial - current;
  const travel = current + Math.sign(gap) * Math.max(0, Math.abs(gap) - reach);
  return { travel, taut: gap >= reach - 1 && gap > 0 };
}

export function rollerAxis(edge: ImageCoverEdge, angle: number) {
  const x = edge === "left" ? 1 : edge === "right" ? -1 : 0;
  const y = edge === "top" ? 1 : edge === "bottom" ? -1 : 0;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return { x: x * c - y * s, y: y * c + x * s };
}

export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

const turns = { top: 0, bottom: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };
export function rig(width: number, height: number, edge: ImageCoverEdge) {
  const horizontal = edge === "left" || edge === "right";
  const across = horizontal ? height : width,
    span = horizontal ? width : height;
  const hardware = Math.min(1, Math.max(0.58, 0.42 + Math.min(width, height) / 840));
  const radius = (length: number, thickness: number) =>
    Math.sqrt(36 + (thickness * Math.max(0, length)) / Math.PI) * hardware;
  const axle = radius(span, 1.06) + 3 * hardware;
  return { across, span, hardware, radius, axle, turn: turns[edge], horizontal };
}

export function rollerProgress(elapsed: number) {
  const p = Math.max(0, Math.min(1, elapsed / 330));
  return p * p * (3 - 2 * p);
}
