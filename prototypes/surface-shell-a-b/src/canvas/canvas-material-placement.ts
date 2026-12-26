import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { embeddedAppById } from "../embedded-apps";
import { defaultNames, wheelHeight, wheelWidth } from "../widgets/wheel/runtime";
import { defaultTimerDuration, timerHeight, timerWidth } from "../widgets/timer";
import { audioPlayerHeight, audioPlayerWidth } from "./audio-embed";
import { saveCanvasFiles } from "./canvas-persistence";
import type { CanvasPort, CanvasTheme, CanvasViewportPoint } from "./canvas-port";
import { prepareCanvasAnnotationGroups } from "./image-annotation-groups";
import {
  canvasImageFiles, createAudioElement, createCanvasLinkElements, createEmbeddedAppElement,
  createImageElements, createInteractiveHtmlElement, createVideoElement, createYouTubeElement,
  displaySize, interactiveHtmlMaterialSize,
} from "./material-elements";
import { videoPlayerHeight, videoPlayerWidth } from "./video-embed";
import { youtubePlayerHeight, youtubePlayerWidth } from "./youtube-embed";

type PlacementCommands = Pick<CanvasPort, "placeImages" | "placeTimer" | "placeWheel" | "placeAudio" | "placeVideo"
  | "placeInteractiveHtml" | "placeEmbeddedApp" | "placeLink" | "placeYouTube">;

export function canvasMaterialPlacement({
  api, root, lessonId, theme, clearFocus, prepareTimerSound, onSelectionTool, onError,
}: {
  api: ExcalidrawImperativeAPI;
  root: { readonly current: HTMLElement | null };
  lessonId: string;
  theme: CanvasTheme;
  clearFocus(): void;
  prepareTimerSound(): void;
  onSelectionTool(): void;
  onError(message: string | null): void;
}): PlacementCommands {
  function placementAnchor(point?: CanvasViewportPoint) {
    const state = api.getAppState();
    const bounds = root.current?.getBoundingClientRect();
    return viewportCoordsToSceneCoords(point ?? {
      clientX: bounds ? bounds.left + bounds.width / 2 : state.offsetLeft + state.width / 2,
      clientY: bounds ? bounds.top + bounds.height / 2 : state.offsetTop + state.height / 2,
    }, state);
  }

  function insertSelected(elements: readonly ExcalidrawElement[], includeDeleted = false) {
    api.setActiveTool({ type: "selection" });
    const scene = includeDeleted ? api.getSceneElementsIncludingDeleted() : api.getSceneElements();
    api.updateScene({
      elements: [...scene, ...elements],
      appState: { selectedElementIds: { [elements[0].id]: true } },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    onSelectionTool();
  }

  function placeWidget(point: CanvasViewportPoint | undefined, width: number, height: number, customData: Record<string, unknown>) {
    clearFocus();
    const { x, y } = placementAnchor(point);
    const [element] = convertToExcalidrawElements([{
      type: "rectangle", x: x - width / 2, y: y - height / 2, width, height,
      backgroundColor: "transparent", strokeColor: "transparent",
      strokeWidth: 0, roughness: 0, roundness: null, fillStyle: "solid",
    }]);
    insertSelected([{ ...element, customData }], true);
  }

  return {
    async placeImages(assets, point, signal) {
      if (!assets.length) return;
      clearFocus();
      const anchor = placementAnchor(point);
      const files = canvasImageFiles(assets);
      await saveCanvasFiles(lessonId, files);
      signal?.throwIfAborted();
      api.addFiles(files);
      const images = createImageElements(assets, anchor.x - displaySize(assets[0]).width / 2, anchor.y, true);
      api.updateScene({
        elements: prepareCanvasAnnotationGroups([...api.getSceneElements(), ...images]).elements,
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    },
    placeTimer(point) {
      prepareTimerSound();
      placeWidget(point, timerWidth, timerHeight, {
        surfaceKind: "timer-widget", timerDurationSeconds: defaultTimerDuration, timerSoundEnabled: false,
      });
    },
    placeWheel(point) {
      placeWidget(point, wheelWidth, wheelHeight, {
        surfaceKind: "wheel-widget", wheelEntries: [...defaultNames], wheelOnce: true, wheelSoundEnabled: false,
      });
    },
    placeAudio(asset, point) {
      clearFocus();
      const { x, y } = placementAnchor(point);
      insertSelected([createAudioElement(asset, x - audioPlayerWidth / 2, y - audioPlayerHeight / 2)]);
    },
    placeVideo(asset, point) {
      clearFocus();
      const { x, y } = placementAnchor(point);
      insertSelected([createVideoElement(asset, x - videoPlayerWidth / 2, y - videoPlayerHeight / 2)]);
    },
    placeInteractiveHtml(asset, point) {
      clearFocus();
      const { x, y } = placementAnchor(point);
      const size = interactiveHtmlMaterialSize(asset);
      insertSelected([createInteractiveHtmlElement(asset, x - size.width / 2, y - size.height / 2, size)]);
    },
    placeEmbeddedApp(appId, point) {
      const app = embeddedAppById(appId);
      if (!app) {
        onError("Diese App ist nicht für Tafelraum freigegeben.");
        return;
      }
      clearFocus();
      onError(null);
      const { x, y } = placementAnchor(point);
      const { width, height } = app.defaultViewport;
      insertSelected([createEmbeddedAppElement(app.id, x - width / 2, y - height / 2, width, height)]);
    },
    placeLink(link, point) {
      clearFocus();
      const { x, y } = placementAnchor(point);
      const elements = createCanvasLinkElements(link, x, y, theme);
      const [container] = elements;
      insertSelected(elements.map(element => newElementWith(element, {
        x: element.x - container.width / 2, y: element.y - container.height / 2,
      })));
    },
    placeYouTube(asset, point) {
      clearFocus();
      const { x, y } = placementAnchor(point);
      insertSelected([createYouTubeElement(asset, x - youtubePlayerWidth / 2, y - youtubePlayerHeight / 2)]);
    },
  };
}
