import { sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawImageElement } from "@excalidraw/excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import { isEmbeddedAppElement } from "../embedded-apps";
import { getImageCover } from "./image-cover";
import { getImageQuickActionLayout, getTextEntryMinimumWidth } from "./image-quick-actions";
import { rotateAroundCenter } from "./image-rotation-handle";
import { isInteractiveHtmlMaterialElement } from "./interactive-html-embed";
import { getInteractiveHtmlControlsBounds } from "./interactive-html-frame-geometry";
import { getInteractiveHtmlPrintCapability } from "./interactive-html-live";
import { isScanEnhancementActive } from "./scan-enhancement";
import { textBoxHandleSpacing, textBoxRotationOffset } from "./text-box-geometry";
import { isYouTubeMaterialElement } from "./youtube-embed";

export type ImageQuickActions = {
  center: { x: number; y: number };
  cover: { x: number; y: number };
  crop: { x: number; y: number };
  enhance: { x: number; y: number };
  focus: { x: number; y: number };
  hasCover: boolean;
  isEnhanced: boolean;
  imageId: ExcalidrawImageElement["id"];
  isCropping: boolean;
  print: { x: number; y: number };
};

export type VideoQuickActions = {
  center: { x: number; y: number };
  cover: { x: number; y: number };
  focus: { x: number; y: number };
  hasCover: boolean;
  kind: "video" | "app";
  videoId: ExcalidrawElement["id"];
};

export type InteractiveHtmlQuickActions = {
  access?: { x: number; y: number };
  center: { x: number; y: number };
  cover: { x: number; y: number };
  focus: { x: number; y: number };
  print?: { x: number; y: number };
  persist: { x: number; y: number };
  reset: { x: number; y: number };
  hasCover: boolean;
  elementId: ExcalidrawElement["id"];
};

export type CanvasCoverQuickAction = {
  cover: { x: number; y: number };
  edit?: { x: number; y: number };
  format?: { x: number; y: number };
  hasCover: boolean;
  targetId: ExcalidrawElement["id"];
};

export type TextEditorBounds = { elementId: string; left: number; top: number; width: number; height: number };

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
  return elements.flatMap((candidate) => {
    if (
      candidate.id === elementId
      || candidate.isDeleted
      || (candidate.type !== "image" && !isYouTubeMaterialElement(candidate) && !isInteractiveHtmlMaterialElement(candidate) && !isEmbeddedAppElement(candidate))
    ) return [];
    const candidateCenter = {
      x: candidate.x + candidate.width / 2,
      y: candidate.y + candidate.height / 2,
    };
    const corners = [
      { x: candidate.x, y: candidate.y },
      { x: candidate.x + candidate.width, y: candidate.y },
      { x: candidate.x + candidate.width, y: candidate.y + candidate.height },
      { x: candidate.x, y: candidate.y + candidate.height },
    ].map((corner) => rotateAroundCenter(corner, candidateCenter, candidate.angle))
      .map((corner) => sceneCoordsToViewportCoords({ sceneX: corner.x, sceneY: corner.y }, appState))
      .map((corner) => ({ x: corner.x - rootBounds.left, y: corner.y - rootBounds.top }));
    return [{
      bottom: Math.max(...corners.map((corner) => corner.y)),
      left: Math.min(...corners.map((corner) => corner.x)),
      right: Math.max(...corners.map((corner) => corner.x)),
      top: Math.min(...corners.map((corner) => corner.y)),
    }];
  });
}

export function getImageQuickActions(
  element: ExcalidrawImageElement,
  hasCover: boolean,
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
    actionCount: 6,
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
  const [print, enhance, cover, crop, centerAction, focus] = layout.points;
  return {
    center: centerAction,
    cover,
    crop,
    enhance,
    focus,
    hasCover,
    imageId: element.id,
    isEnhanced: isScanEnhancementActive(element),
    isCropping: appState.croppingElementId === element.id,
    print,
  };
}

export function getCanvasCoverQuickAction(
  element: ExcalidrawElement,
  hasCover: boolean,
  appState: AppState,
  root: HTMLDivElement | null,
  actionCount = 1,
  obstacles: readonly { bottom: number; left: number; right: number; top: number }[] = [],
  editorBounds?: TextEditorBounds | null,
): CanvasCoverQuickAction | null {
  if (!root) return null;
  const center = { x: element.x + element.width / 2, y: element.y + element.height / 2 };
  const centerViewport = sceneCoordsToViewportCoords({ sceneX: center.x, sceneY: center.y }, appState);
  const rootBounds = root.getBoundingClientRect();
  const coarsePointer = root.ownerDocument.defaultView?.matchMedia("(pointer: coarse)").matches ?? false;
  const actionBounds = actionCount === 3 && element.type === "text" && !element.containerId
    && element.angle === 0 && editorBounds?.elementId === element.id ? editorBounds : null;
  const actionWidth = actionBounds ? Math.max(actionBounds.width, getTextEntryMinimumWidth(1,
    coarsePointer ? coarseMaterialQuickActionSize : desktopMaterialQuickActionSize,
    coarsePointer ? coarseMaterialQuickActionGap : desktopMaterialQuickActionGap)) : null;
  const layout = getImageQuickActionLayout({
    actionCount,
    angle: element.angle,
    buttonSize: coarsePointer ? coarseMaterialQuickActionSize : desktopMaterialQuickActionSize,
    centerX: (actionBounds ? actionBounds.left + actionWidth! / 2 : centerViewport.x) - rootBounds.left,
    centerY: (actionBounds ? actionBounds.top + actionBounds.height / 2 : centerViewport.y) - rootBounds.top,
    gap: coarsePointer ? coarseMaterialQuickActionGap : desktopMaterialQuickActionGap,
    height: actionBounds ? actionBounds.height : Math.abs(element.height) * appState.zoom.value,
    obstacles,
    sidePreference: actionCount === 3 ? ["bottom", "top"] : undefined,
    sideInsets: actionCount === 3 && element.type === "text" && !element.containerId && !appState.editingTextElement
      ? {top:textBoxRotationOffset+24,bottom:textBoxHandleSpacing+24}:undefined,
    viewportHeight: rootBounds.height,
    viewportWidth: rootBounds.width,
    width: actionWidth ?? Math.abs(element.width) * appState.zoom.value,
  });
  return {
    cover: layout.points[actionCount === 3 ? 2 : 0],
    ...(actionCount === 3 ? { edit: layout.points[0], format: layout.points[1] } : {}),
    hasCover,
    targetId: element.id,
  };
}

export function getVideoQuickActions(
  element: ExcalidrawElement,
  hasCover: boolean,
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
    actionCount: 3,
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
  const [cover, centerAction, focus] = layout.points;
  return {
    center: centerAction,
    cover,
    focus,
    hasCover,
    kind: isEmbeddedAppElement(element) ? "app" : "video",
    videoId: element.id,
  };
}

function getInteractiveHtmlQuickActions(
  element: ExcalidrawElement,
  hasCover: boolean,
  showLiveAccess: boolean,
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
    actionCount: 5 + Number(showLiveAccess) + Number(showPrint),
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
  const access = showLiveAccess ? layout.points[2 + Number(showPrint)]! : undefined;
  const actionOffset = Number(showPrint) + Number(showLiveAccess);
  const cover = layout.points[2 + actionOffset]!;
  const centerAction = layout.points[3 + actionOffset]!;
  const focus = layout.points[4 + actionOffset]!;
  return {
    ...(access ? { access } : {}),
    ...(print ? { print } : {}),
    center: centerAction,
    cover,
    elementId: element.id,
    focus,
    hasCover,
    persist,
    reset,
  };
}

export function getSelectedInteractiveHtmlQuickActions(
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  root: HTMLDivElement | null,
  showLiveAccess: boolean,
) {
  const selectedIds = Object.keys(appState.selectedElementIds).filter((id) => appState.selectedElementIds[id]);
  const selectedElements = selectedIds.flatMap((id) => {
    const element = elements.find((candidate) => candidate.id === id);
    return element ? [element] : [];
  });
  const selectedGroupId = Object.keys(appState.selectedGroupIds).find((groupId) => (
    elements.some((element) => isInteractiveHtmlMaterialElement(element) && element.groupIds.includes(groupId))
  ));
  const groupedSelection = selectedGroupId
    ? elements.find((element) => isInteractiveHtmlMaterialElement(element) && element.groupIds.includes(selectedGroupId))
    : null;
  const selected = groupedSelection && isInteractiveHtmlMaterialElement(groupedSelection)
    ? groupedSelection
    : selectedElements.length === 1 && isInteractiveHtmlMaterialElement(selectedElements[0])
      ? selectedElements[0]
      : null;
  if (appState.activeTool.type !== "selection" || !selected) return null;
  return getInteractiveHtmlQuickActions(
    selected,
    Boolean(getImageCover(elements, selected.id)),
    showLiveAccess,
    Boolean(getInteractiveHtmlPrintCapability(selected.id)),
    elements,
    appState,
    root,
  );
}

export function sameImageQuickActions(previous: ImageQuickActions | null, next: ImageQuickActions | null) {
  if (previous === next) return true;
  if (!previous || !next || previous.imageId !== next.imageId) return false;
  return previous.hasCover === next.hasCover
    && previous.isCropping === next.isCropping
    && Math.abs(previous.focus.x - next.focus.x) < 0.1
    && Math.abs(previous.focus.y - next.focus.y) < 0.1
    && Math.abs(previous.center.x - next.center.x) < 0.1
    && Math.abs(previous.center.y - next.center.y) < 0.1
    && Math.abs(previous.crop.x - next.crop.x) < 0.1
    && Math.abs(previous.crop.y - next.crop.y) < 0.1
    && previous.isEnhanced === next.isEnhanced
    && Math.abs(previous.enhance.x - next.enhance.x) < 0.1
    && Math.abs(previous.enhance.y - next.enhance.y) < 0.1
    && Math.abs(previous.cover.x - next.cover.x) < 0.1
    && Math.abs(previous.cover.y - next.cover.y) < 0.1
    && Math.abs(previous.print.x - next.print.x) < 0.1
    && Math.abs(previous.print.y - next.print.y) < 0.1;
}

export function sameCanvasCoverQuickAction(previous: CanvasCoverQuickAction | null, next: CanvasCoverQuickAction | null) {
  if (previous === next) return true;
  if (!previous || !next || previous.targetId !== next.targetId) return false;
  return previous.hasCover === next.hasCover
    && Math.abs(previous.cover.x - next.cover.x) < 0.1
    && Math.abs(previous.cover.y - next.cover.y) < 0.1;
}

export function sameVideoQuickActions(previous: VideoQuickActions | null, next: VideoQuickActions | null) {
  if (previous === next) return true;
  if (!previous || !next || previous.videoId !== next.videoId) return false;
  return previous.kind === next.kind
    && previous.hasCover === next.hasCover
    && Math.abs(previous.focus.x - next.focus.x) < 0.1
    && Math.abs(previous.focus.y - next.focus.y) < 0.1
    && Math.abs(previous.center.x - next.center.x) < 0.1
    && Math.abs(previous.center.y - next.center.y) < 0.1
    && Math.abs(previous.cover.x - next.cover.x) < 0.1
    && Math.abs(previous.cover.y - next.cover.y) < 0.1;
}

export function sameInteractiveHtmlQuickActions(previous: InteractiveHtmlQuickActions | null, next: InteractiveHtmlQuickActions | null) {
  if (previous === next) return true;
  if (!previous || !next || previous.elementId !== next.elementId) return false;
  const sameOptionalPoint = (first: {x:number;y:number}|undefined, second: {x:number;y:number}|undefined) => (
    first === second || Boolean(first && second && Math.abs(first.x-second.x)<0.1 && Math.abs(first.y-second.y)<0.1)
  );
  return previous.hasCover === next.hasCover
    && sameOptionalPoint(previous.access,next.access)
    && sameOptionalPoint(previous.print,next.print)
    && Math.abs(previous.persist.x - next.persist.x) < 0.1
    && Math.abs(previous.persist.y - next.persist.y) < 0.1
    && Math.abs(previous.reset.x - next.reset.x) < 0.1
    && Math.abs(previous.reset.y - next.reset.y) < 0.1
    && Math.abs(previous.focus.x - next.focus.x) < 0.1
    && Math.abs(previous.focus.y - next.focus.y) < 0.1
    && Math.abs(previous.center.x - next.center.x) < 0.1
    && Math.abs(previous.center.y - next.center.y) < 0.1
    && Math.abs(previous.cover.x - next.cover.x) < 0.1
    && Math.abs(previous.cover.y - next.cover.y) < 0.1;
}
