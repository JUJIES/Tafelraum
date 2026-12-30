import { sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawImageElement } from "@excalidraw/excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import { embeddedAppById, isEmbeddedAppElement } from "../embedded-apps";
import { lessonInteractiveMaterialUrl, lessonMaterialFileUrl } from "../lesson-materials";
import type { AudioCanvasPlayerFrame } from "./AudioCanvasPlayer";
import type { InteractiveHtmlCanvasFrameData } from "./InteractiveHtmlCanvasFrame";
import type { VideoCanvasPlayerFrame } from "./VideoCanvasPlayer";
import type { YouTubeCanvasPlayerFrame } from "./YouTubeCanvasPlayer";
import { indexImageCover } from "./image-cover";
import { isCanvasMaterialElement } from "./material-usage";
import { richTextImageSourceId } from "./rich-text-scene";
import { coverRectForTarget } from "./canvas-cover-geometry";
import { materialAnnotationGroupIds, pendingAnnotationsByTarget } from "./image-annotation-selection";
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

function getAudioPlayerFrame(
  element: ExcalidrawElement,
  appState: AppState,
): AudioCanvasPlayerFrame | null {
  if (element.isDeleted || element.customData?.materialKind !== "audio") return null;
  const fileName = element.customData.sourceFileName;
  const lessonId = element.customData.sourceLessonId;
  const materialPath = element.customData.sourceMaterialPath;
  if (typeof fileName !== "string" || typeof lessonId !== "string" || typeof materialPath !== "string") return null;
  const center = sceneCoordsToViewportCoords({
    sceneX: element.x + element.width / 2,
    sceneY: element.y + element.height / 2,
  }, appState);
  return {
    angle: element.angle,
    centerX: center.x - appState.offsetLeft,
    centerY: center.y - appState.offsetTop,
    elementId: element.id,
    fileName,
    height: Math.abs(element.height) * appState.zoom.value,
    sourceUrl: lessonMaterialFileUrl(lessonId, materialPath),
    width: Math.abs(element.width) * appState.zoom.value,
  };
}

function getVideoPlayerFrame(
  element: ExcalidrawElement,
  covered: boolean,
  appState: AppState,
): VideoCanvasPlayerFrame | null {
  if (!isLocalVideoMaterialElement(element)) return null;
  const fileName = element.customData.sourceFileName;
  const lessonId = element.customData.sourceLessonId;
  const materialPath = element.customData.sourceMaterialPath;
  if (typeof fileName !== "string" || typeof lessonId !== "string" || typeof materialPath !== "string") return null;
  const center = sceneCoordsToViewportCoords({
    sceneX: element.x + element.width / 2,
    sceneY: element.y + element.height / 2,
  }, appState);
  return {
    angle: element.angle,
    centerX: center.x - appState.offsetLeft,
    centerY: center.y - appState.offsetTop,
    covered,
    elementId: element.id,
    fileName,
    height: Math.abs(element.height) * appState.zoom.value,
    sourceUrl: lessonMaterialFileUrl(lessonId, materialPath),
    width: Math.abs(element.width) * appState.zoom.value,
  };
}

function getInteractiveHtmlFrame(
  element: ExcalidrawElement,
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  cover: ExcalidrawElement | undefined,
  transientAnnotationIds: ReadonlySet<string> | undefined,
  currentScrollOffset?: InteractiveHtmlScrollOffset,
  movingAnnotationId?: string,
  annotationScene?: InteractiveHtmlAnnotationScene,
): InteractiveHtmlCanvasFrameData | null {
  if (element.isDeleted || element.customData?.materialKind !== "interactive-html") return null;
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
    viewportWidth: appState.width,
    viewportHeight: appState.height,
    selected: Boolean(appState.selectedElementIds[element.id]),
    locked: element.locked,
    annotationKey: annotationProjection.key,
    annotations: annotationProjection.annotations,
    angle: element.angle,
    centerX: center.x - appState.offsetLeft,
    centerY: center.y - appState.offsetTop,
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
    title,
    width: Math.abs(element.width) * appState.zoom.value,
    zoom: appState.zoom.value,
  };
}

function getEmbeddedAppFrame(
  element: ExcalidrawElement,
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  cover: ExcalidrawElement | undefined,
  transientAnnotationIds: ReadonlySet<string> | undefined,
  currentScrollOffset?: InteractiveHtmlScrollOffset,
  movingAnnotationId?: string,
  annotationScene?: InteractiveHtmlAnnotationScene,
): InteractiveHtmlCanvasFrameData | null {
  if (!isEmbeddedAppElement(element)) return null;
  const app = embeddedAppById(element.customData?.embeddedAppId);
  if (!app) return null;
  const center = sceneCoordsToViewportCoords({
    sceneX: element.x + element.width / 2,
    sceneY: element.y + element.height / 2,
  }, appState);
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
    viewportWidth: appState.width,
    viewportHeight: appState.height,
    selected: Boolean(appState.selectedElementIds[element.id]),
    locked: element.locked,
    annotationKey: annotationProjection.key,
    annotations: annotationProjection.annotations,
    angle: element.angle,
    centerX: center.x - appState.offsetLeft,
    centerY: center.y - appState.offsetTop,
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
    title: app.name,
    width: Math.abs(element.width) * appState.zoom.value,
    zoom: appState.zoom.value,
  };
}

function getYouTubePlayerFrame(
  element: ExcalidrawElement,
  covered: boolean,
  appState: AppState,
): YouTubeCanvasPlayerFrame | null {
  if (!isYouTubeMaterialElement(element)) return null;
  const title = element.customData?.sourceTitle;
  const videoId = element.customData?.videoId;
  if (typeof title !== "string" || typeof videoId !== "string") return null;
  const center = sceneCoordsToViewportCoords({
    sceneX: element.x + element.width / 2,
    sceneY: element.y + element.height / 2,
  }, appState);
  const projectionSize = getYouTubePlayerProjectionSize(element.width, element.height, appState.zoom.value);
  return {
    angle: element.angle,
    centerX: center.x - appState.offsetLeft,
    centerY: center.y - appState.offsetTop,
    covered,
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

type MediaBounds = Pick<AudioCanvasPlayerFrame, "angle" | "centerX" | "centerY" | "height" | "width">;

function sameMediaBounds(frame: MediaBounds, nextFrame: MediaBounds) {
  return Math.abs(frame.angle - nextFrame.angle) < 0.001
    && Math.abs(frame.centerX - nextFrame.centerX) < 0.1
    && Math.abs(frame.centerY - nextFrame.centerY) < 0.1
    && Math.abs(frame.height - nextFrame.height) < 0.1
    && Math.abs(frame.width - nextFrame.width) < 0.1;
}

export function sameAudioPlayerFrames(previous: readonly AudioCanvasPlayerFrame[], next: readonly AudioCanvasPlayerFrame[]) {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  return previous.every((frame, index) => {
    const nextFrame = next[index];
    return frame.elementId === nextFrame.elementId
      && frame.fileName === nextFrame.fileName
      && frame.sourceUrl === nextFrame.sourceUrl
      && sameMediaBounds(frame, nextFrame);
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
      && sameMediaBounds(frame, nextFrame);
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
      && sameMediaBounds(frame, nextFrame)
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
      && sameMediaBounds(frame, nextFrame)
      && Math.abs(frame.providerControlsHeight - nextFrame.providerControlsHeight) < 0.1
      && Math.abs(frame.providerTopControlsHeight - nextFrame.providerTopControlsHeight) < 0.1
      && Math.abs(frame.surfaceHeight - nextFrame.surfaceHeight) < 0.1
      && Math.abs(frame.surfaceScale - nextFrame.surfaceScale) < 0.001
      && Math.abs(frame.surfaceWidth - nextFrame.surfaceWidth) < 0.1;
  });
}


export function isSceneImage(element: ExcalidrawElement): element is ExcalidrawImageElement {
  return element.type === "image" && !element.isDeleted && !richTextImageSourceId(element);
}

// Keep only the current scene's membership and annotation lookup. Positions,
// selection, pending ink, scroll offsets and covers are projected on every move.
export function indexCanvasMedia(elements: readonly ExcalidrawElement[], knownIds: Set<string>) {
  const materials: ExcalidrawElement[] = [];
  const media: ExcalidrawElement[] = [];
  const covers = new Map<string, ExcalidrawElement>();
  const images: ExcalidrawImageElement[] = [];
  let hasInteractiveFrames = false;
  let hasNewImage = false;
  for (const element of elements) {
    indexImageCover(covers, element);
    if (isCanvasMaterialElement(element)) materials.push(element);
    if (!element.isDeleted && (element.customData?.materialKind || isEmbeddedAppElement(element))) {
      if (element.customData?.materialKind === "interactive-html" || isEmbeddedAppElement(element)) {
        hasInteractiveFrames = true;
      } else {
        media.push(element);
      }
    }
    const isImage = isSceneImage(element);
    if (isImage) images.push(element);
    if (!knownIds.has(element.id)) {
      knownIds.add(element.id);
      hasNewImage ||= isImage;
    }
  }
  // Restore transient ink bindings for the material and its annotations together.
  const projection = hasInteractiveFrames ? withoutTemporaryEraserState(elements) : null;
  const interactive = projection && {
    projection,
    annotations: createInteractiveHtmlAnnotationScene(projection),
    frames: projection.filter(element => !element.isDeleted &&
      (element.customData?.materialKind === "interactive-html" || isEmbeddedAppElement(element))),
  };
  return { elements, materials, media, covers, images, interactive, hasNewImage };
}

export function collectCanvasMediaFrames(
  { media, covers, interactive }: ReturnType<typeof indexCanvasMedia>,
  state: AppState, root: HTMLDivElement | null,
  pendingIds: ReadonlySet<string>, offsets: ReadonlyMap<string, InteractiveHtmlScrollOffset>,
  movingId: string | undefined,
) {
  const audio: AudioCanvasPlayerFrame[] = [];
  const video: VideoCanvasPlayerFrame[] = [];
  const youtube: YouTubeCanvasPlayerFrame[] = [];
  const html: InteractiveHtmlCanvasFrameData[] = [];
  if (!root) return { audio, video, youtube, html };
  for (const element of media) {
    if (isLocalVideoMaterialElement(element)) {
      const frame = getVideoPlayerFrame(element, covers.has(element.id), state);
      if (frame) video.push(frame);
    } else if (isYouTubeMaterialElement(element)) {
      const frame = getYouTubePlayerFrame(element, covers.has(element.id), state);
      if (frame) youtube.push(frame);
    } else if (element.customData?.materialKind === "audio") {
      const frame = getAudioPlayerFrame(element, state);
      if (frame) audio.push(frame);
    }
  }
  if (interactive) {
    const { projection, annotations } = interactive;
    const pending = pendingAnnotationsByTarget(annotations.liveElements, pendingIds,
      center => findTopmostMaterialAnnotationTargetAtPoint(projection, center));
    for (const element of interactive.frames) {
      const cover = covers.get(element.id);
      const transientIds = pending.get(element.id);
      const offset = offsets.get(element.id);
      const frame = getInteractiveHtmlFrame(element, projection, state, cover, transientIds, offset, movingId, annotations)
        ?? getEmbeddedAppFrame(element, projection, state, cover, transientIds, offset, movingId, annotations);
      if (frame) html.push(frame);
    }
  }
  return { audio, video, youtube, html };
}
