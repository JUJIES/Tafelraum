import type { ExcalidrawElement as Element } from "@excalidraw/excalidraw/element/types";
import { isPlainCanvasCoverTarget } from "./canvas-cover-target.ts";
import { recallImageCover } from "./image-cover.ts";

// Only ordinary drawing groups own one shared roller. Material and annotation
// bindings have namespaced IDs and keep their own selection rules.
export function rollerGroups(scene: readonly Element[]) {
  const groups = new Map<string, Element[]>();
  const masked = new Set<string>();
  for (const e of scene) {
    if (e.isDeleted) continue;
    if (e.customData?.role === "image-cover") {
      if (e.customData.imageId) masked.add(e.customData.imageId);
      continue;
    }
    const key = e.groupIds?.filter((id) => !id.includes(":")).at(-1);
    if (!key) continue;
    const members = groups.get(key) ?? [];
    members.push(e);
    groups.set(key, members);
  }
  const byMember = new Map<string, { owner: Element; members: Element[]; id: string }>();
  for (const [id, members] of groups) {
    if (
      members.length < 2 ||
      members.some(
        (e) =>
          e.customData?.materialKind ||
          e.customData?.freeFrame ||
          !["rectangle", "ellipse", "diamond", "text", "arrow", "line", "freedraw"].includes(e.type),
      )
    )
      continue;
    const existing = members.filter((e) => masked.has(e.id) || recallImageCover(e)?.roller);
    if (existing.length > 1) continue;
    const owner = existing[0] ?? members.find(isPlainCanvasCoverTarget);
    if (!owner) continue;
    const group = { owner, members, id };
    for (const member of members) byMember.set(member.id, group);
  }
  return byMember;
}

// The frame is derived, never written back onto the shape that owns the roller.
export function rollerFrame(owner: Element, groups: ReturnType<typeof rollerGroups>) {
  const group = groups.get(owner.id);
  if (!group) return owner;
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const e of group.members) {
    const c = Math.abs(Math.cos(e.angle)),
      s = Math.abs(Math.sin(e.angle));
    const pad = e.type === "text" ? 6 : e.strokeWidth / 2 + 1;
    const w = (c * e.width + s * e.height) / 2 + pad,
      h = (s * e.width + c * e.height) / 2 + pad;
    const x = e.x + e.width / 2,
      y = e.y + e.height / 2;
    left = Math.min(left, x - w);
    right = Math.max(right, x + w);
    top = Math.min(top, y - h);
    bottom = Math.max(bottom, y + h);
  }
  return { ...group.owner, x: left, y: top, width: right - left, height: bottom - top, angle: 0 as Element["angle"] };
}
