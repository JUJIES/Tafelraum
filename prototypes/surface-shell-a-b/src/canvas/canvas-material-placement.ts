import { isWebKitCanvas } from "./webkit";
import { markOpeningImages } from "./opening-images";
import { calculatorWidth, calculatorHeight } from "../widgets/calculator/runtime.ts";
import { displaySize, interactiveHtmlMaterialSize } from "./material-drop-size";
import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith, sceneCoordsToViewportCoords, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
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
} from "./material-elements";
import { videoPlayerHeight, videoPlayerWidth } from "./video-embed";
import { youtubePlayerHeight, youtubePlayerWidth } from "./youtube-embed";

type PlacementCommands = Pick<CanvasPort, "anchorMaterialDrop" | "placeImages" | "placeTimer" | "placeWheel" | "placeCalculator" | "placeAudio" | "placeVideo"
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
  function placementViewport() {
    const state = api.getAppState();
    // Focus can scroll the shell during a lesson switch without resizing the editor.
    // Use the same live origin for both directions of a delayed placement.
    const bounds = root.current?.getBoundingClientRect();
    const { zoom, scrollX, scrollY } = state;
    return {
      zoom, scrollX, scrollY,
      offsetLeft: bounds?.left ?? state.offsetLeft,
      offsetTop: bounds?.top ?? state.offsetTop,
      width: bounds?.width ?? state.width,
      height: bounds?.height ?? state.height,
    };
  }

  function placementAnchor(point?: CanvasViewportPoint) {
    const viewport = placementViewport();
    return viewportCoordsToSceneCoords(point ?? {
      clientX: viewport.offsetLeft + viewport.width / 2,
      clientY: viewport.offsetTop + viewport.height / 2,
    }, viewport);
  }

  function placed(point: CanvasViewportPoint | undefined, element: ExcalidrawElement, waitFor?: 'html' | 'video') {
    if (!point?.onPlaced) return;
    const zoom = api.getAppState().zoom.value;
    point.onPlaced({id: element.id, width: element.width * zoom, height: element.height * zoom, waitFor});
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
    anchorMaterialDrop(point) {
      const {x, y} = placementAnchor(point);
      return () => {
        const viewport = sceneCoordsToViewportCoords({sceneX: x, sceneY: y}, placementViewport());
        return {...point, clientX: viewport.x, clientY: viewport.y};
      };
    },
    async placeImages(assets, point, signal) {
      if (!assets.length) return;
      clearFocus();
      const initialAnchor = typeof point === "function" ? undefined : placementAnchor(point);
      const files = canvasImageFiles(assets);
      await saveCanvasFiles(lessonId, files);
      signal?.throwIfAborted();
      const target = typeof point === "function" ? point() : point;
      const anchor = initialAnchor ?? placementAnchor(target);
      // Share the renderer’s one-shot decode path with lesson opening. Large
      // originals otherwise decode synchronously during the first drawImage.
      if (isWebKitCanvas()) markOpeningImages(files);
      api.addFiles(files);
      const images = createImageElements(assets, anchor.x - displaySize(assets[0]).width / 2, anchor.y, true);
      api.updateScene({
        elements: prepareCanvasAnnotationGroups([...api.getSceneElements(), ...images]).elements,
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      placed(target, images[0]);
    },
    placeTimer(point) {
      prepareTimerSound();
      placeWidget(point, timerWidth, timerHeight, {
        surfaceKind: "timer-widget", timerDurationSeconds: defaultTimerDuration, timerSoundEnabled: true, timerTickEnabled: false,
      });
    },
    placeCalculator(point) {
      placeWidget(point, calculatorWidth, calculatorHeight, { surfaceKind: "calculator-widget" });
    },
    placeWheel(point) {
      placeWidget(point, wheelWidth, wheelHeight, {
        surfaceKind: "wheel-widget", wheelEntries: [...defaultNames], wheelOnce: true, wheelSoundEnabled: false,
      });
    },
    placeAudio(asset, point) {
      clearFocus();
      const { x, y } = placementAnchor(point);
      const element = createAudioElement(asset, x - audioPlayerWidth / 2, y - audioPlayerHeight / 2);
      insertSelected([element]);
      placed(point, element);
    },
    placeVideo(asset, point) {
      clearFocus();
      const { x, y } = placementAnchor(point);
      const element = createVideoElement(asset, x - videoPlayerWidth / 2, y - videoPlayerHeight / 2);
      insertSelected([element]);
      placed(point, element, 'video');
    },
    placeInteractiveHtml(asset, point) {
      clearFocus();
      const { x, y } = placementAnchor(point);
      const size = interactiveHtmlMaterialSize(asset);
      const element = createInteractiveHtmlElement(asset, x - size.width / 2, y - size.height / 2, size);
      insertSelected([element]);
      placed(point, element, 'html');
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
      placed(point, container);
    },
    placeYouTube(asset, point) {
      clearFocus();
      const { x, y } = placementAnchor(point);
      const element = createYouTubeElement(asset, x - youtubePlayerWidth / 2, y - youtubePlayerHeight / 2);
      insertSelected([element]);
      placed(point, element);
    },
  };
}
