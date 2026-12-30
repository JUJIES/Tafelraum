import { readCanvasSelection, selectedMaterialTarget } from "./image-annotation-selection";
import { hasSharedSelectionBox, sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawImageElement } from "@excalidraw/excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import { isEmbeddedAppElement } from "../embedded-apps";
import { getImageQuickActionLayout } from "./image-quick-actions";
import { rotateAroundCenter } from "./image-rotation-handle";
import { isInteractiveHtmlMaterialElement } from "./interactive-html-embed";
import { getInteractiveHtmlControlsBounds } from "./interactive-html-frame-geometry";
import { getInteractiveHtmlPrintCapability } from "./interactive-html-live";
import { isScanEnhancementActive } from "./scan-enhancement";
import { isYouTubeMaterialElement } from "./youtube-embed";

export type ImageQuickActions = {
  center: { x: number; y: number };
  crop: { x: number; y: number };
  enhance: { x: number; y: number };
  focus: { x: number; y: number };
  isEnhanced: boolean;
  imageId: ExcalidrawImageElement["id"];
  isCropping: boolean;
  print: { x: number; y: number };
};

export type VideoQuickActions = {
  center: { x: number; y: number };
  focus: { x: number; y: number };
  kind: "video" | "app";
  videoId: ExcalidrawElement["id"];
};

export type InteractiveHtmlQuickActions = {
  center: { x: number; y: number };
  focus: { x: number; y: number };
  print?: { x: number; y: number };
  persist: { x: number; y: number };
  reset: { x: number; y: number };
  elementId: ExcalidrawElement["id"];
};

const desktopMaterialQuickActionSize = 32;
const desktopMaterialQuickActionGap = 7;
const coarseMaterialQuickActionSize = 48;
const coarseMaterialQuickActionGap = 8;

function getMaterialQuickActionObstacles(
  elementId: ExcalidrawElement["id"],
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  rootBounds: DOMRect,
) {
  const obstacles = [];
  for (const candidate of elements) {
    if (
      candidate.id === elementId
      || candidate.isDeleted
      || (candidate.type !== "image" && !isYouTubeMaterialElement(candidate) && !isInteractiveHtmlMaterialElement(candidate) && !isEmbeddedAppElement(candidate))
    ) continue;
    // Most worksheets are axis-aligned. Project only the two bounds of
    // the scene rectangle, keeping all four corners for rotated materials.
    const { x, y, width, height, angle } = candidate;
    let left = Math.min(x, x + width);
    let top = Math.min(y, y + height);
    let right = Math.max(x, x + width);
    let bottom = Math.max(y, y + height);
    if (angle) {
      const center = { x: x + width / 2, y: y + height / 2 };
      const a = rotateAroundCenter({ x, y }, center, angle);
      const b = rotateAroundCenter({ x: x + width, y }, center, angle);
      const c = rotateAroundCenter({ x: x + width, y: y + height }, center, angle);
      const d = rotateAroundCenter({ x, y: y + height }, center, angle);
      left = Math.min(a.x, b.x, c.x, d.x);
      top = Math.min(a.y, b.y, c.y, d.y);
      right = Math.max(a.x, b.x, c.x, d.x);
      bottom = Math.max(a.y, b.y, c.y, d.y);
    }
    const min = sceneCoordsToViewportCoords({ sceneX: left, sceneY: top }, appState);
    const max = sceneCoordsToViewportCoords({ sceneX: right, sceneY: bottom }, appState);
    obstacles.push({
      left: min.x - rootBounds.left, top: min.y - rootBounds.top,
      right: max.x - rootBounds.left, bottom: max.y - rootBounds.top,
    });
  }
  return obstacles;
}

export function getImageQuickActions(
  element: ExcalidrawImageElement,
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  root: HTMLDivElement | null,
): ImageQuickActions | null {
  if (!root) return null;

  const center = {
    x: element.x + element.width / 2,
    y: element.y + element.height / 2,
  };
  const centerViewport = sceneCoordsToViewportCoords({ sceneX: center.x, sceneY: center.y }, appState);
  const rootBounds = root.getBoundingClientRect();
  const coarsePointer = root.ownerDocument.defaultView?.matchMedia("(pointer: coarse)").matches ?? false;
  const layout = getImageQuickActionLayout({
    actionCount: 5,
    angle: element.angle,
    buttonSize: coarsePointer ? coarseMaterialQuickActionSize : desktopMaterialQuickActionSize,
    centerX: centerViewport.x - rootBounds.left,
    centerY: centerViewport.y - rootBounds.top,
    gap: coarsePointer ? coarseMaterialQuickActionGap : desktopMaterialQuickActionGap,
    height: Math.abs(element.height) * appState.zoom.value,
    alignToVisibleEnd: true,
    sidePreference: ["right", "left", "bottom", "top"],
    obstacles: getMaterialQuickActionObstacles(element.id, elements, appState, rootBounds),
    viewportHeight: rootBounds.height,
    viewportWidth: rootBounds.width,
    width: Math.abs(element.width) * appState.zoom.value,
  });
  const [print, enhance, crop, centerAction, focus] = layout.points;
  return {
    center: centerAction,
    crop,
    enhance,
    focus,
    imageId: element.id,
    isEnhanced: isScanEnhancementActive(element),
    isCropping: appState.croppingElementId === element.id,
    print,
  };
}

export function getVideoQuickActions(
  element: ExcalidrawElement,
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  root: HTMLDivElement | null,
): VideoQuickActions | null {
  if (!root) return null;
  const center = { x: element.x + element.width / 2, y: element.y + element.height / 2 };
  const centerViewport = sceneCoordsToViewportCoords({ sceneX: center.x, sceneY: center.y }, appState);
  const rootBounds = root.getBoundingClientRect();
  const coarsePointer = root.ownerDocument.defaultView?.matchMedia("(pointer: coarse)").matches ?? false;
  const layout = getImageQuickActionLayout({
    actionCount: 2,
    angle: element.angle,
    buttonSize: coarsePointer ? coarseMaterialQuickActionSize : desktopMaterialQuickActionSize,
    centerX: centerViewport.x - rootBounds.left,
    centerY: centerViewport.y - rootBounds.top,
    gap: coarsePointer ? coarseMaterialQuickActionGap : desktopMaterialQuickActionGap,
    height: Math.abs(element.height) * appState.zoom.value,
    alignToVisibleEnd: true,
    sidePreference: ["right", "left", "bottom", "top"],
    obstacles: getMaterialQuickActionObstacles(element.id, elements, appState, rootBounds),
    viewportHeight: rootBounds.height,
    viewportWidth: rootBounds.width,
    width: Math.abs(element.width) * appState.zoom.value,
  });
  const [centerAction, focus] = layout.points;
  return {
    center: centerAction,
    focus,
    kind: isEmbeddedAppElement(element) ? "app" : "video",
    videoId: element.id,
  };
}

function getInteractiveHtmlQuickActions(
  element: ExcalidrawElement,
  showPrint: boolean,
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  root: HTMLDivElement | null,
): InteractiveHtmlQuickActions | null {
  if (!root || !isInteractiveHtmlMaterialElement(element)) return null;
  const center = { x: element.x + element.width / 2, y: element.y + element.height / 2 };
  const centerViewport = sceneCoordsToViewportCoords({ sceneX: center.x, sceneY: center.y }, appState);
  const rootBounds = root.getBoundingClientRect();
  const coarsePointer = root.ownerDocument.defaultView?.matchMedia("(pointer: coarse)").matches ?? false;
  const layout = getImageQuickActionLayout({
    actionCount: 4 + Number(showPrint),
    angle: element.angle,
    buttonSize: coarsePointer ? coarseMaterialQuickActionSize : desktopMaterialQuickActionSize,
    centerX: centerViewport.x - rootBounds.left,
    centerY: centerViewport.y - rootBounds.top,
    gap: coarsePointer ? coarseMaterialQuickActionGap : desktopMaterialQuickActionGap,
    height: Math.abs(element.height) * appState.zoom.value,
    alignToVisibleEnd: true,
    sidePreference: ["right", "left", "bottom", "top"],
    obstacles: [
      ...getMaterialQuickActionObstacles(element.id, elements, appState, rootBounds),
      ...(element.locked ? [getInteractiveHtmlControlsBounds(centerViewport.x - rootBounds.left, centerViewport.y - rootBounds.top,
        Math.abs(element.width) * appState.zoom.value, Math.abs(element.height) * appState.zoom.value,
        element.angle, appState.zoom.value)] : []),
    ],
    viewportHeight: rootBounds.height,
    viewportWidth: rootBounds.width,
    width: Math.abs(element.width) * appState.zoom.value,
  });
  const persist = layout.points[0]!;
  const reset = layout.points[1]!;
  const print = showPrint ? layout.points[2]! : undefined;
  const actionOffset = Number(showPrint);
  const centerAction = layout.points[2 + actionOffset]!;
  const focus = layout.points[3 + actionOffset]!;
  return {
    ...(print ? { print } : {}),
    center: centerAction,
    elementId: element.id,
    focus,
    persist,
    reset,
  };
}

const noCanvasActions = { selectedElements: [], selectedGroupIds: [] };

/** The marquee only previews candidates. A loose selection owns no individual
 * toolbar, even when it contains a complete annotation group. Keep the actual
 * editor selection intact for movement, keyboard commands and context menus. */
export function readCanvasActionSelection(elements: readonly ExcalidrawElement[], appState: AppState) {
  if (appState.selectionElement) return noCanvasActions;
  const selection = readCanvasSelection(elements, appState);
  const { selectedElements } = selection;
  return selectedElements.length <= 1 || hasSharedSelectionBox(appState, selectedElements)
    ? selection : noCanvasActions;
}

export function getSelectedInteractiveHtmlQuickActions(
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  root: HTMLDivElement | null,
  { selectedElements, selectedGroupIds } = readCanvasActionSelection(elements, appState),
) {
  const selected = selectedMaterialTarget(selectedElements, selectedGroupIds, isInteractiveHtmlMaterialElement);
  if (appState.activeTool.type !== "selection" || !selected) return null;
  return getInteractiveHtmlQuickActions(
    selected,
    Boolean(getInteractiveHtmlPrintCapability(selected.id)),
    elements,
    appState,
    root,
  );
}

export function sameImageQuickActions(previous: ImageQuickActions | null, next: ImageQuickActions | null) {
  if (previous === next) return true;
  if (!previous || !next || previous.imageId !== next.imageId) return false;
  return previous.isCropping === next.isCropping
    && Math.abs(previous.focus.x - next.focus.x) < 0.1
    && Math.abs(previous.focus.y - next.focus.y) < 0.1
    && Math.abs(previous.center.x - next.center.x) < 0.1
    && Math.abs(previous.center.y - next.center.y) < 0.1
    && Math.abs(previous.crop.x - next.crop.x) < 0.1
    && Math.abs(previous.crop.y - next.crop.y) < 0.1
    && previous.isEnhanced === next.isEnhanced
    && Math.abs(previous.enhance.x - next.enhance.x) < 0.1
    && Math.abs(previous.enhance.y - next.enhance.y) < 0.1
    && Math.abs(previous.print.x - next.print.x) < 0.1
    && Math.abs(previous.print.y - next.print.y) < 0.1;
}

export function sameVideoQuickActions(previous: VideoQuickActions | null, next: VideoQuickActions | null) {
  if (previous === next) return true;
  if (!previous || !next || previous.videoId !== next.videoId) return false;
  return previous.kind === next.kind
    && Math.abs(previous.focus.x - next.focus.x) < 0.1
    && Math.abs(previous.focus.y - next.focus.y) < 0.1
    && Math.abs(previous.center.x - next.center.x) < 0.1
    && Math.abs(previous.center.y - next.center.y) < 0.1;
}

export function sameInteractiveHtmlQuickActions(previous: InteractiveHtmlQuickActions | null, next: InteractiveHtmlQuickActions | null) {
  if (previous === next) return true;
  if (!previous || !next || previous.elementId !== next.elementId) return false;
  const sameOptionalPoint = (first: {x:number;y:number}|undefined, second: {x:number;y:number}|undefined) => (
    first === second || Boolean(first && second && Math.abs(first.x-second.x)<0.1 && Math.abs(first.y-second.y)<0.1)
  );
  return sameOptionalPoint(previous.print,next.print)
    && Math.abs(previous.persist.x - next.persist.x) < 0.1
    && Math.abs(previous.persist.y - next.persist.y) < 0.1
    && Math.abs(previous.reset.x - next.reset.x) < 0.1
    && Math.abs(previous.reset.y - next.reset.y) < 0.1
    && Math.abs(previous.focus.x - next.focus.x) < 0.1
    && Math.abs(previous.focus.y - next.focus.y) < 0.1
    && Math.abs(previous.center.x - next.center.x) < 0.1
    && Math.abs(previous.center.y - next.center.y) < 0.1;
}
