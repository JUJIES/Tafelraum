import type { MaterialPosition } from "./useMaterialPosition";

type WorkspaceRect = MaterialPosition & {width: number; height: number};

export type WorkspaceChromeLayout = {
  materialHeight: number;
  materialRight: number;
  materialTop: number;
  materialWidth: number;
};

// The workspace already excludes the dock. Only the recall button and temporary
// agent feedback can occupy part of the remaining area. Never persist a clamp.
export function planWorkspaceChromeLayout({
  workspaceWidth, workspaceHeight, materialPosition, obstacles,
}: {
  workspaceWidth: number;
  workspaceHeight: number;
  materialPosition?: MaterialPosition;
  obstacles: WorkspaceRect[];
}): WorkspaceChromeLayout {
  const inset = materialPosition ? 8 : 18;
  const width = Math.max(0, Math.min(324, workspaceWidth - 2 * inset));
  const rightmost = workspaceWidth - inset - width;
  const left = Math.max(inset, Math.min(rightmost, materialPosition?.x ?? rightmost));
  const preferredTop = 42;
  const height = Math.min(584, Math.max(0, workspaceHeight - inset - preferredTop));
  const lastTop = workspaceHeight - inset - height;
  let top = materialPosition
    ? Math.max(inset, Math.min(lastTop, materialPosition.y))
    : Math.max(preferredTop, lastTop / 2);
  let bottom = workspaceHeight - inset;
  for (const rect of obstacles) {
    if (left + width <= rect.x - 8 || left >= rect.x + rect.width + 8) continue;
    if (rect.y > workspaceHeight / 2) bottom = Math.min(bottom, rect.y - 8);
    else top = Math.max(top, rect.y + rect.height + 8);
  }
  return {
    materialHeight: Math.max(0, Math.min(584, bottom - top)),
    materialRight: workspaceWidth - left - width,
    materialTop: top,
    materialWidth: width,
  };
}
