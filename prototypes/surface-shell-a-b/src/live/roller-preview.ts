import { rollerAxis } from "../canvas/roller-motion.ts";
import type { Scene } from "../../../../shared/live-canvas/protocol.ts";
import type { RollerScene } from "./public-projection.ts";

// Short-lived positions relative to a complete, already public Room frame.
// No local IDs, ink, assets or replacement object data cross this path.
export type RollerPreview = {
  type: "roller-preview";
  channel: string;
  generation: number;
  revision: number;
  positions: { id: string; x: number; y: number; width: number; height: number }[];
};

export function applyRollerPreview(scene: Scene & RollerScene, patch: RollerPreview) {
  if (
    scene.generation !== patch.generation ||
    scene.revision !== patch.revision ||
    !scene.rollerAnchors ||
    !Array.isArray(patch.positions) ||
    !patch.positions.length ||
    patch.positions.length > scene.elements.length
  )
    return null;
  const changes = new Map<number, RollerPreview["positions"][number]>();
  const indices = new Map(scene.elements.map((e, i) => [e.id, i]));
  for (const p of patch.positions) {
    if (!p || typeof p.id !== "string") return null;
    const i = indices.get(p.id);
    const anchor = scene.rollerAnchors[p.id];
    if (
      i === undefined ||
      changes.has(i) ||
      !anchor?.roller ||
      anchor.clippedLength !== undefined ||
      scene.elements[i].type !== "rectangle" ||
      ![p.x, p.y, p.width, p.height].every(Number.isFinite) ||
      p.width <= 0 ||
      p.height <= 0 ||
      p.width > anchor.width + 0.001 ||
      p.height > anchor.height + 0.001
    )
      return null;
    // The centre travels half the change in length along the pull axis.
    // Moving the mount or resizing across that axis needs new anchors.
    const before = scene.elements[i];
    const axis = rollerAxis(anchor.direction, before.angle ?? 0);
    const dw = p.width - before.width,
      dh = p.height - before.height;
    const horizontal = anchor.direction === "left" || anchor.direction === "right";
    const travel = (horizontal ? dw : dh) / 2;
    if (
      Math.abs(horizontal ? dh : dw) > 0.001 ||
      Math.abs(p.x - before.x + dw / 2 - travel * axis.x) > 0.001 ||
      Math.abs(p.y - before.y + dh / 2 - travel * axis.y) > 0.001
    )
      return null;
    changes.set(i, p);
  }
  const elements = scene.elements.slice();
  for (const [i, { x, y, width, height }] of changes) elements[i] = { ...elements[i], x, y, width, height };
  return { ...scene, elements };
}

// A preview shares unchanged public elements by reference. Anything else
// (including a simultaneous ink edit) goes through ordinary restoration.
export function onlyRollersMoved(previous: readonly Scene["elements"][number][] | null, next: Scene & RollerScene) {
  if (!previous || !next.rollerAnchors || previous.length !== next.elements.length) return false;
  let changed = false;
  for (let i = 0; i < previous.length; i++) {
    const a = previous[i],
      b = next.elements[i];
    if (a === b) continue;
    if (a.id !== b.id || b.type !== "rectangle" || !next.rollerAnchors[b.id]?.roller) return false;
    changed = true;
  }
  return changed;
}
