import type { HostPointer, LaserStyle } from '../../../../shared/live-canvas/protocol.ts';

export type TrailPoint = { x: number; y: number; at: number; sequence: number; drift?: {x: number; y: number}; stroke: number; pressed: boolean; style: LaserStyle };
export const laserStyles = [
  { id: 'comet', label: 'Komet', color: '#08a9da' },
  { id: 'ribbon', label: 'Band', color: '#8d69ee' },
  { id: 'spark', label: 'Funken', color: '#e39722' },
] as const;
export function trailLifetime(point: TrailPoint) { return point.pressed ? 1250 : 460; }
// Taper by sample age. A spatial gradient between endpoints reverses on loops.
export function trailStrength(point: TrailPoint, now: number) {
  const life = Math.min(1, Math.max(0, 1 - (now - point.at) / trailLifetime(point)));
  return life * life * (3 - 2 * life);
}
// Emit by distance and elapsed time, not by frame count. A fixed normal
// keeps the mote attached to its original path even after older samples expire.
export function trailDrift(point: TrailPoint, anchor: TrailPoint | null, zoom: number) {
  const spark = point.style === 'spark';
  if (!anchor || anchor.stroke !== point.stroke) return;
  if (!spark && !(point.pressed && point.style === 'comet')) return;
  if (point.at - anchor.at < (spark ? 65 : 125)) return;
  const dx = point.x - anchor.x, dy = point.y - anchor.y;
  const length = Math.hypot(dx, dy);
  if (length * zoom < (spark ? 12 : 32)) return;
  const phase = point.sequence * 2.39996;
  const offset = Math.sign(Math.sin(phase)) * (11 + 4 * Math.cos(phase)) * (spark ? 1.4 : 1);
  return {x: -dy / length * offset, y: dx / length * offset};
}
export const maxTrailPoints = 180;
export function visibleTrail(points: TrailPoint[], now: number) {
  return points.filter(point => now - point.at < trailLifetime(point)).slice(-maxTrailPoints);
}
export function withinClip(pointer: HostPointer | null, clip: { x: number; y: number; width: number; height: number } | null) {
  return !pointer || !clip || (pointer.x >= clip.x && pointer.y >= clip.y && pointer.x <= clip.x + clip.width && pointer.y <= clip.y + clip.height);
}
