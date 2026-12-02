import { sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import { embeddedAppById, isEmbeddedAppElement } from "../embedded-apps";
import { lessonInteractiveMaterialUrl, lessonMaterialFileUrl } from "../lesson-materials";
import type { AudioCanvasPlayerFrame } from "./AudioCanvasPlayer";
import type { InteractiveHtmlCanvasFrameData } from "./InteractiveHtmlCanvasFrame";
import type { VideoCanvasPlayerFrame } from "./VideoCanvasPlayer";
import type { YouTubeCanvasPlayerFrame } from "./YouTubeCanvasPlayer";
import { coverRectForTarget } from "./canvas-cover-geometry";
import { materialAnnotationGroupIds } from "./image-annotation-selection";
import { getImageCover } from "./image-cover";
import { withoutTemporaryEraserState } from "./eraser-policy";
import { createInteractiveHtmlAnnotationScene, projectInteractiveHtmlAnnotations, type InteractiveHtmlAnnotationScene } from "./interactive-html-annotations";
import { normalizeInteractiveHtmlContentZoom, type InteractiveHtmlScrollOffset } from "./interactive-html-embed";
import { hasContentOnlyHtmlFrame } from "./interactive-html-frame-geometry";
import { readHtmlPageOrientation } from "./interactive-html-pages";
import { findTopmostMaterialAnnotationTargetAtPoint } from "./material-annotation-targets";
import { isLocalVideoMaterialElement } from "./video-embed";
import {
  getYouTubePlayerProjectionSize,
  getYouTubeProviderControlsHeight,
  getYouTubeProviderTopControlsHeight,
  isYouTubeMaterialElement,
} from "./youtube-embed";

export function getAudioPlayerFrame(
  element: ExcalidrawElement,
  appState: AppState,
  root: HTMLDivElement | null,
): AudioCanvasPlayerFrame | null {
  if (element.isDeleted || element.customData?.materialKind !== "audio") return null;
  const fileName = element.customData.sourceFileName;
  const lessonId = element.customData.sourceLessonId;
  const materialPath = element.customData.sourceMaterialPath;
  if (typeof fileName !== "string" || typeof lessonId !== "string" || typeof materialPath !== "string") return null;
  if (!root) return null;
  const center = sceneCoordsToViewportCoords({
    sceneX: element.x + element.width / 2,
    sceneY: element.y + element.height / 2,
  }, appState);
  const rootBounds = root.getBoundingClientRect();
  return {
    angle: element.angle,
    centerX: center.x - rootBounds.left,
    centerY: center.y - rootBounds.top,
    elementId: element.id,
    fileName,
    height: Math.abs(element.height) * appState.zoom.value,
    sourceUrl: lessonMaterialFileUrl(lessonId, materialPath),
    width: Math.abs(element.width) * appState.zoom.value,
  };
}

export function getVideoPlayerFrame(
  element: ExcalidrawElement,
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  root: HTMLDivElement | null,
): VideoCanvasPlayerFrame | null {
  if (!isLocalVideoMaterialElement(element) || !root) return null;
  const fileName = element.customData.sourceFileName;
  const lessonId = element.customData.sourceLessonId;
  const materialPath = element.customData.sourceMaterialPath;
  if (typeof fileName !== "string" || typeof lessonId !== "string" || typeof materialPath !== "string") return null;
  const center = sceneCoordsToViewportCoords({
    sceneX: element.x + element.width / 2,
    sceneY: element.y + element.height / 2,
  }, appState);
  const rootBounds = root.getBoundingClientRect();
  return {
    angle: element.angle,
    centerX: center.x - rootBounds.left,
    centerY: center.y - rootBounds.top,
    covered: Boolean(getImageCover(elements, element.id)),
    elementId: element.id,
    fileName,
    height: Math.abs(element.height) * appState.zoom.value,
    sourceUrl: lessonMaterialFileUrl(lessonId, materialPath),
    width: Math.abs(element.width) * appState.zoom.value,
  };
}

export function getInteractiveHtmlFrame(
  element: ExcalidrawElement,
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  root: HTMLDivElement | null,
  pendingAnnotationIds: ReadonlySet<string>,
  currentScrollOffset?: InteractiveHtmlScrollOffset,
  movingAnnotationId?: string,
  annotationScene?: InteractiveHtmlAnnotationScene,
): InteractiveHtmlCanvasFrameData | null {
  if (element.isDeleted || element.customData?.materialKind !== "interactive-html" || !root) return null;
  const materialId = element.customData.interactiveHtmlId;
  const lessonId = element.customData.sourceLessonId;
  const entry = element.customData.sourceEntry;
  const title = element.customData.sourceTitle;
  if (
    typeof materialId !== "string"
    || typeof lessonId !== "string"
    || typeof entry !== "string"
    || typeof title !== "string"
  ) return null;
  const center = sceneCoordsToViewportCoords({
    sceneX: element.x + element.width / 2,
    sceneY: element.y + element.height / 2,
  }, appState);
  const rootBounds = root.getBoundingClientRect();
  const cover = getImageCover(elements, element.id);
  const transientAnnotationIds = new Set(elements.flatMap((candidate) => {
    if (!pendingAnnotationIds.has(candidate.id) || candidate.isDeleted) return [];
    const center = { x: candidate.x + candidate.width / 2, y: candidate.y + candidate.height / 2 };
    return findTopmostMaterialAnnotationTargetAtPoint(elements, center)?.id === element.id ? [candidate.id] : [];
  }));
  const annotationProjection = projectInteractiveHtmlAnnotations(
    element,
    elements,
    materialAnnotationGroupIds(element),
    appState.selectedElementIds,
    transientAnnotationIds,
    currentScrollOffset,
    movingAnnotationId,
    annotationScene,
  );
  return {
    viewportWidth: rootBounds.width,
    viewportHeight: rootBounds.height,
    selected: Boolean(appState.selectedElementIds[element.id]),
    locked: element.locked,
    annotationKey: annotationProjection.key,
    annotations: annotationProjection.annotations,
    angle: element.angle,
    centerX: center.x - rootBounds.left,
    centerY: center.y - rootBounds.top,
    contentZoom: normalizeInteractiveHtmlContentZoom(element.customData.interactiveHtmlContentZoom),
    contentOnly: hasContentOnlyHtmlFrame(element),
    pageOrientation: readHtmlPageOrientation(element.customData.interactiveHtmlPageOrientation),
    coverRect: cover ? coverRectForTarget(element, cover) : null,
    elementId: element.id,
    height: Math.abs(element.height) * appState.zoom.value,
    sceneHeight: Math.abs(element.height),
    sceneWidth: Math.abs(element.width),
    sourceUrl: lessonInteractiveMaterialUrl(lessonId, materialId, entry),
    lessonId,
    materialId,
    entry,
    title,
    width: Math.abs(element.width) * appState.zoom.value,
    zoom: appState.zoom.value,
  };
}

export function getEmbeddedAppFrame(
  element: ExcalidrawElement,
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  root: HTMLDivElement | null,
  pendingAnnotationIds: ReadonlySet<string>,
  currentScrollOffset?: InteractiveHtmlScrollOffset,
  movingAnnotationId?: string,
  annotationScene?: InteractiveHtmlAnnotationScene,
): InteractiveHtmlCanvasFrameData | null {
  if (!isEmbeddedAppElement(element) || !root) return null;
  const app = embeddedAppById(element.customData?.embeddedAppId);
  if (!app) return null;
  const center = sceneCoordsToViewportCoords({
    sceneX: element.x + element.width / 2,
    sceneY: element.y + element.height / 2,
  }, appState);
  const rootBounds = root.getBoundingClientRect();
  const cover = getImageCover(elements, element.id);
  const transientAnnotationIds = new Set(elements.flatMap((candidate) => {
    if (!pendingAnnotationIds.has(candidate.id) || candidate.isDeleted) return [];
    const candidateCenter = { x: candidate.x + candidate.width / 2, y: candidate.y + candidate.height / 2 };
    return findTopmostMaterialAnnotationTargetAtPoint(elements, candidateCenter)?.id === element.id ? [candidate.id] : [];
  }));
  const annotationProjection = projectInteractiveHtmlAnnotations(
    element,
    elements,
    materialAnnotationGroupIds(element),
    appState.selectedElementIds,
    transientAnnotationIds,
    currentScrollOffset,
    movingAnnotationId,
    annotationScene,
  );
  return {
    viewportWidth: rootBounds.width,
    viewportHeight: rootBounds.height,
    selected: Boolean(appState.selectedElementIds[element.id]),
    locked: element.locked,
    annotationKey: annotationProjection.key,
    annotations: annotationProjection.annotations,
    angle: element.angle,
    centerX: center.x - rootBounds.left,
    centerY: center.y - rootBounds.top,
    contentZoom: normalizeInteractiveHtmlContentZoom(element.customData?.embeddedAppContentZoom),
    contentOnly: hasContentOnlyHtmlFrame(element),
    coverRect: cover ? coverRectForTarget(element, cover) : null,
    elementId: element.id,
    embeddedApp: app,
    height: Math.abs(element.height) * appState.zoom.value,
    sceneHeight: Math.abs(element.height),
    sceneWidth: Math.abs(element.width),
    sourceUrl: app.sourceUrl,
    lessonId: "",
    materialId: "",
    entry: "",
    title: app.name,
    width: Math.abs(element.width) * appState.zoom.value,
    zoom: appState.zoom.value,
  };
}

export function getYouTubePlayerFrame(
  element: ExcalidrawElement,
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  root: HTMLDivElement | null,
): YouTubeCanvasPlayerFrame | null {
  if (!isYouTubeMaterialElement(element) || !root) return null;
  const title = element.customData?.sourceTitle;
  const videoId = element.customData?.videoId;
  if (typeof title !== "string" || typeof videoId !== "string") return null;
  const center = sceneCoordsToViewportCoords({
    sceneX: element.x + element.width / 2,
    sceneY: element.y + element.height / 2,
  }, appState);
  const rootBounds = root.getBoundingClientRect();
  const projectionSize = getYouTubePlayerProjectionSize(element.width, element.height, appState.zoom.value);
  return {
    angle: element.angle,
    centerX: center.x - rootBounds.left,
    centerY: center.y - rootBounds.top,
    covered: Boolean(getImageCover(elements, element.id)),
    elementId: element.id,
    height: projectionSize.viewportHeight,
    providerControlsHeight: getYouTubeProviderControlsHeight(projectionSize.surfaceHeight),
    providerTopControlsHeight: getYouTubeProviderTopControlsHeight(projectionSize.surfaceHeight),
    surfaceHeight: projectionSize.surfaceHeight,
    surfaceScale: projectionSize.surfaceScale,
    surfaceWidth: projectionSize.surfaceWidth,
    title,
    videoId,
    width: projectionSize.viewportWidth,
  };
}

export function sameAudioPlayerFrames(previous: readonly AudioCanvasPlayerFrame[], next: readonly AudioCanvasPlayerFrame[]) {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  return previous.every((frame, index) => {
    const nextFrame = next[index];
    return frame.elementId === nextFrame.elementId
      && frame.fileName === nextFrame.fileName
      && frame.sourceUrl === nextFrame.sourceUrl
      && Math.abs(frame.angle - nextFrame.angle) < 0.001
      && Math.abs(frame.centerX - nextFrame.centerX) < 0.1
      && Math.abs(frame.centerY - nextFrame.centerY) < 0.1
      && Math.abs(frame.height - nextFrame.height) < 0.1
      && Math.abs(frame.width - nextFrame.width) < 0.1;
  });
}

export function sameVideoPlayerFrames(previous: readonly VideoCanvasPlayerFrame[], next: readonly VideoCanvasPlayerFrame[]) {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  return previous.every((frame, index) => {
    const nextFrame = next[index];
    return frame.elementId === nextFrame.elementId
      && frame.fileName === nextFrame.fileName
      && frame.sourceUrl === nextFrame.sourceUrl
      && frame.covered === nextFrame.covered
      && Math.abs(frame.angle - nextFrame.angle) < 0.001
      && Math.abs(frame.centerX - nextFrame.centerX) < 0.1
      && Math.abs(frame.centerY - nextFrame.centerY) < 0.1
      && Math.abs(frame.height - nextFrame.height) < 0.1
      && Math.abs(frame.width - nextFrame.width) < 0.1;
  });
}

export function sameInteractiveHtmlFrames(
  previous: readonly InteractiveHtmlCanvasFrameData[],
  next: readonly InteractiveHtmlCanvasFrameData[],
) {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  return previous.every((frame, index) => {
    const nextFrame = next[index];
    const sameCoverRect = frame.coverRect === nextFrame.coverRect
      || Boolean(frame.coverRect && nextFrame.coverRect
        && Math.abs(frame.coverRect.x - nextFrame.coverRect.x) < 0.0001
        && Math.abs(frame.coverRect.y - nextFrame.coverRect.y) < 0.0001
        && Math.abs(frame.coverRect.width - nextFrame.coverRect.width) < 0.0001
        && Math.abs(frame.coverRect.height - nextFrame.coverRect.height) < 0.0001);
    return frame.elementId === nextFrame.elementId
      && frame.contentOnly === nextFrame.contentOnly
      && frame.selected === nextFrame.selected
      && frame.viewportWidth === nextFrame.viewportWidth
      && frame.viewportHeight === nextFrame.viewportHeight
      && frame.pageOrientation === nextFrame.pageOrientation
      && frame.locked === nextFrame.locked
      && frame.annotationKey === nextFrame.annotationKey
      && frame.sourceUrl === nextFrame.sourceUrl
      && frame.title === nextFrame.title
      && sameCoverRect
      && Math.abs(frame.contentZoom - nextFrame.contentZoom) < 0.001
      && Math.abs(frame.angle - nextFrame.angle) < 0.001
      && Math.abs(frame.centerX - nextFrame.centerX) < 0.1
      && Math.abs(frame.centerY - nextFrame.centerY) < 0.1
      && Math.abs(frame.height - nextFrame.height) < 0.1
      && Math.abs(frame.width - nextFrame.width) < 0.1
      && Math.abs(frame.zoom - nextFrame.zoom) < 0.001;
  });
}

export function sameYouTubePlayerFrames(previous: readonly YouTubeCanvasPlayerFrame[], next: readonly YouTubeCanvasPlayerFrame[]) {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  return previous.every((frame, index) => {
    const nextFrame = next[index];
    return frame.elementId === nextFrame.elementId
      && frame.covered === nextFrame.covered
      && frame.title === nextFrame.title
      && frame.videoId === nextFrame.videoId
      && Math.abs(frame.angle - nextFrame.angle) < 0.001
      && Math.abs(frame.centerX - nextFrame.centerX) < 0.1
      && Math.abs(frame.centerY - nextFrame.centerY) < 0.1
      && Math.abs(frame.height - nextFrame.height) < 0.1
      && Math.abs(frame.providerControlsHeight - nextFrame.providerControlsHeight) < 0.1
      && Math.abs(frame.providerTopControlsHeight - nextFrame.providerTopControlsHeight) < 0.1
      && Math.abs(frame.surfaceHeight - nextFrame.surfaceHeight) < 0.1
      && Math.abs(frame.surfaceScale - nextFrame.surfaceScale) < 0.001
      && Math.abs(frame.surfaceWidth - nextFrame.surfaceWidth) < 0.1
      && Math.abs(frame.width - nextFrame.width) < 0.1;
  });
}


export function collectCanvasMediaFrames(
  elements: readonly ExcalidrawElement[], state: AppState, root: HTMLDivElement | null,
  pendingIds: ReadonlySet<string>, offsets: ReadonlyMap<string, InteractiveHtmlScrollOffset>,
  movingId: string | undefined,
) {
  const audio: AudioCanvasPlayerFrame[] = [];
  const video: VideoCanvasPlayerFrame[] = [];
  const youtube: YouTubeCanvasPlayerFrame[] = [];
  const html: InteractiveHtmlCanvasFrameData[] = [];
  let hasInteractiveFrames = false;
  for (const element of elements) {
    if (element.isDeleted) continue;
    if (element.customData?.materialKind === "interactive-html" || isEmbeddedAppElement(element)) {
      hasInteractiveFrames = true;
    } else if (isLocalVideoMaterialElement(element)) {
      const frame = getVideoPlayerFrame(element, elements, state, root);
      if (frame) video.push(frame);
    } else if (isYouTubeMaterialElement(element)) {
      const frame = getYouTubePlayerFrame(element, elements, state, root);
      if (frame) youtube.push(frame);
    } else if (element.customData?.materialKind === "audio") {
      const frame = getAudioPlayerFrame(element, state, root);
      if (frame) audio.push(frame);
    }
  }
  if (hasInteractiveFrames) {
    // Restore transient ink bindings for the material and its annotations together.
    const projection = withoutTemporaryEraserState(elements);
    const annotations = createInteractiveHtmlAnnotationScene(projection);
    for (const element of projection) {
      if (element.isDeleted) continue;
      const frame = getInteractiveHtmlFrame(element, projection, state, root, pendingIds, offsets.get(element.id), movingId, annotations)
        ?? getEmbeddedAppFrame(element, projection, state, root, pendingIds, offsets.get(element.id), movingId, annotations);
      if (frame) html.push(frame);
    }
  }
  return { audio, video, youtube, html };
}
