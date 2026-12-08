import type { ToolbarPosition } from "./toolbar-docking";
import type { MaterialPosition } from "./useMaterialPosition";

export type WorkspaceRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type WorkspaceChromeLayout = {
  historyLeft: number;
  historyTop: number;
  materialHeight: number;
  materialRight: number;
  materialTop: number;
  materialWidth: number;
};

export type WorkspaceChromeLayoutInput = {
  centerHistory?: boolean;
  historyHeight: number;
  historyWidth: number;
  materialOpen: boolean;
  materialPosition?: MaterialPosition;
  materialWidth?: number;
  toolbarRect: WorkspaceRect;
  toolbarSide: ToolbarPosition;
  workspaceHeight: number;
  workspaceWidth: number;
};

const edgeInset = 18;
const manualInset = 8;
const dockClearance = 102;
const controlGap = 12;
const toolbarGap = 8;
const materialPreferredTop = 42;
const materialMaxHeight = 584;
const materialMaxWidth = 324;

function rectsOverlap(first: WorkspaceRect, second: WorkspaceRect, gap = 0) {
  return first.x < second.x + second.width + gap
    && first.x + first.width + gap > second.x
    && first.y < second.y + second.height + gap
    && first.y + first.height + gap > second.y;
}

function rectAt(x: number, y: number, width: number, height: number): WorkspaceRect {
  return { x, y, width, height };
}

/**
 * Places transient workspace chrome from the actual occupied rectangles instead
 * of viewport breakpoints. The preferred position is projected into the
 * available space here, so narrow layouts never change the saved position.
 */
export function planWorkspaceChromeLayout({
  centerHistory = false,
  historyHeight,
  historyWidth,
  materialOpen,
  materialPosition,
  materialWidth = materialMaxWidth,
  toolbarRect,
  toolbarSide,
  workspaceHeight,
  workspaceWidth,
}: WorkspaceChromeLayoutInput): WorkspaceChromeLayout {
  const historyRight = toolbarSide === "right" ? dockClearance : edgeInset;
  const safeLeft = toolbarSide === "left" ? dockClearance : edgeInset;
  const rightmost = workspaceWidth - historyRight - historyWidth;
  let historyLeft = centerHistory
    ? Math.max(safeLeft, Math.min(rightmost, (workspaceWidth - historyWidth) / 2))
    : rightmost;
  let historyTop = edgeInset;
  const materialInset = materialPosition ? manualInset : edgeInset;
  const minMaterialLeft = toolbarSide === "left"
    ? Math.max(materialInset, toolbarRect.x + toolbarRect.width + toolbarGap)
    : materialInset;
  const rightDockStart = toolbarRect.width > 0 ? toolbarRect.x - toolbarGap : workspaceWidth;
  const maxMaterialRight = toolbarSide === "right"
    ? Math.min(workspaceWidth - historyRight, rightDockStart)
    : workspaceWidth - materialInset;
  const visibleMaterialWidth = Math.max(0, Math.min(materialWidth, maxMaterialRight - minMaterialLeft));
  const rightmostMaterialLeft = maxMaterialRight - visibleMaterialWidth;
  const materialLeft = materialPosition
    ? Math.max(minMaterialLeft, Math.min(rightmostMaterialLeft, materialPosition.x))
    : rightmostMaterialLeft;
  const materialHeightAt = (top: number) => Math.min(
    materialMaxHeight,
    Math.max(0, workspaceHeight - top - materialInset),
  );
  const roomForMaterialTop = workspaceHeight - materialInset - materialHeightAt(materialPreferredTop);
  const preferredTop = materialPosition
    ? Math.max(materialInset, Math.min(roomForMaterialTop, materialPosition.y))
    : Math.max(materialPreferredTop, roomForMaterialTop / 2);
  const belowTopToolbar = Math.max(edgeInset, toolbarRect.y + toolbarRect.height + edgeInset);

  const materialRectAt = (top: number) => {
    const rect = rectAt(materialLeft, top, visibleMaterialWidth, materialHeightAt(top));
    if (!rectsOverlap(rect, toolbarRect, toolbarGap)) return rect;
    if (toolbarSide === "top") {
      return {...rect, y: belowTopToolbar, height: materialHeightAt(belowTopToolbar)};
    }
    if (toolbarSide === "bottom") {
      return {...rect, height: Math.max(0, Math.min(rect.height, toolbarRect.y - toolbarGap - top))};
    }
    return rect;
  };

  let historyRect = rectAt(historyLeft, historyTop, historyWidth, historyHeight);
  if (toolbarSide === "top" && rectsOverlap(historyRect, toolbarRect, toolbarGap)) {
    historyTop = belowTopToolbar;
    historyRect = {...historyRect, y: historyTop};
  }
  let materialRect = materialRectAt(preferredTop);

  // Only leave the top-right history position when the compact drawer actually
  // reaches it. Prefer the familiar position directly beside the drawer; if
  // that would hit the toolbar or the safe edge, continue the drawer below it.
  if (materialOpen && rectsOverlap(historyRect, materialRect)) {
    const besideLeft = materialLeft - controlGap - historyWidth;
    const besideRect = rectAt(besideLeft, historyTop, historyWidth, historyHeight);
    const besideIsFree = besideLeft >= safeLeft
      && !(toolbarSide === "top" && rectsOverlap(besideRect, toolbarRect, toolbarGap));
    if (!materialPosition && !centerHistory && besideIsFree) {
      historyLeft = besideLeft;
    } else {
      materialRect = materialRectAt(historyTop + historyHeight + controlGap);
    }
  }

  return {
    historyLeft,
    historyTop,
    materialHeight: materialRect.height,
    materialRight: workspaceWidth - materialLeft - visibleMaterialWidth,
    materialTop: materialRect.y,
    materialWidth: visibleMaterialWidth,
  };
}
