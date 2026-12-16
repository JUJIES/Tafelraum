import { useCanvasTextMove } from "./useCanvasTextMove";
import { ImageCoverControls, useImageCoverGrips } from "./ImageCoverControls";
import {
  type ImageCoverFrame,
  getImageCoverFrame,
  isCoverTarget,
  isVideoMaterialElement,
  reconcileCanvasCoverContours,
  sameImageCoverFrame,
  sameImageCoverFrames,
} from "./canvas-cover-scene";
import { useCanvasCovers } from "./useCanvasCovers";
import {
  getContextFormattingPosition,
  getShapeFormattingContext, getTextFormattingContext, sameShapeFormattingContext, sameTextFormattingContext,
  textFormattingToolbarHeight, textFormattingToolbarWidth, type ShapeFormattingContext, type TextFormattingContext,
} from "./canvas-formatting-context";
import { createCanvasToolCommands } from "./canvas-tool-command";
import { applyCanvasZoom, canvasCameraCommands, centerCameraOnMaterial } from "./canvas-camera-commands";
import { TextFormattingToolbar } from "./TextFormattingToolbar";
import { ShapeFormattingToolbar } from "./ShapeFormattingToolbar";
import { useCanvasTextFormatting } from "./useCanvasTextFormatting";
import { buildInitialData } from "./canvas-initial-data";
import { applyThemeInk, foregroundColor } from "./canvas-scene-theme";
import { CanvasMediaLayers, type CanvasMediaControls } from "./CanvasMediaLayers";
import { CanvasFocusLayer, CanvasShadowLayer } from "./CanvasVisualLayers";
import {
  collectCanvasMediaFrames,
  sameAudioPlayerFrames,
  sameVideoPlayerFrames,
  sameInteractiveHtmlFrames,
  sameYouTubePlayerFrames,
} from "./canvas-media-frames";
import { t, useUiLocale, uiLanguageTag } from "../i18n";
import { canvasMaterialPlacement } from "./canvas-material-placement";
import { canvasImageFiles, interactiveHtmlMaterialSize, createImageElements, createAudioElement, createVideoElement, createInteractiveHtmlElement, createYouTubeElement, createCanvasLinkElements } from "./material-elements";
import {previewAgentMaterials} from "./agent-material-preview";
import { createCanvasAgent } from "./canvas-agent";
import {
  getElementFocusFrame,
  getImageAppearanceFrame,
  getShapeShadowFrames,
  sameElementFocusFrames,
  sameImageAppearanceFrames,
  sameShapeShadowFrames,
  type ElementFocusFrame,
  type ImageAppearanceFrame,
  type ShapeShadowFrame,
} from "./canvas-element-frames";
import type { AgentMaterial } from "./agent-materials";
import { resolveAnnotationSelectionIntent, annotationAfterIndependentMove, annotationScrollProjection, independentAnnotationMovePatch, isIndependentMaterialAnnotation } from "./annotation-move";
import { coverSweepPath } from "./cover-sweep-geometry";
import {normalizeHtmlPageFrames} from "./material-transform";
import {HtmlPageSelection} from "./HtmlPageSelection";
import { readHtmlPageOrientation } from "./interactive-html-pages";
import { dispatchWheelToCanvas } from "./projected-media-gestures";
import { TextBoxSelection } from "./TextBoxSelection";
import { TimerRuntime, timerConfig, isTimerWidget } from "../widgets/timer";
import { TimerWidgetLayer } from "../widgets/TimerWidgetLayer";
import { TimerSound } from "../widgets/timer-sound";
import { normalizeInteractiveHtmlFrameGeometry } from "./interactive-html-frame-geometry";
import { pruneRemovedMaterials, type MaterialRemoval } from "../../material-removal.mjs";
import type { LaserToolState } from "../live/LaserTool";
import { HostPointerOverlay } from "../live/HostPointerOverlay";
import { ClipLayer, type ClipControls } from "../live/ClipLayer";
import { readClipFrames, type PresentationClip } from "./clip-frames";
import { TextNoteEditor } from "./TextNoteEditor";
import { editedTextNote } from "./text-box-transform";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";
import {
  CaptureUpdateAction,
  Excalidraw,
  getCommonBounds,
  getSceneVersion,
  newElementWith,
  sceneCoordsToViewportCoords,
  viewportCoordsToSceneCoords,
} from "@excalidraw/excalidraw";
import { ALargeSmall, ChevronDown, ChevronUp, Crop, Eye, EyeOff, LoaderCircle, LocateFixed, MonitorUp, Printer, RotateCcw, Save, TextCursorInput, TriangleAlert, WandSparkles } from "lucide-react";
import type {
  AppState,
  BinaryFileData,
  ExcalidrawImperativeAPI,
  ExcalidrawProps,
} from "@excalidraw/excalidraw/types";
import type {
  ExcalidrawElement,
  ExcalidrawImageElement,
  ExcalidrawTextElement,
  NonDeleted,
} from "@excalidraw/excalidraw/element/types";
import type {
  BasicShape,
  CanvasPort,
  CanvasTheme,
  CanvasTool,
  ShapeFillMode,
} from "./canvas-port";
import { rotateElementAroundSelectionCenter } from "./selection-rotation";
import {
  resolvePlainCanvasCoverTarget,
} from "./canvas-cover-target";

import { elementContainsPoint, topmostElementAtPoint } from "./canvas-hit-test";
import { isMarkerRibbonElement } from "./marker-stroke";
import { useInkInput } from "./useInkInput";
import type { AudioCanvasPlayerFrame } from "./AudioCanvasPlayer";
import type { VideoCanvasPlayerFrame } from "./VideoCanvasPlayer";
import type { InteractiveHtmlCanvasFrameData } from "./InteractiveHtmlCanvasFrame";
import type { YouTubeCanvasPlayerFrame } from "./YouTubeCanvasPlayer";

import { getInteractiveHtmlCanvasZoom, isInteractiveHtmlMaterialElement, type InteractiveHtmlScrollOffset, type InteractiveHtmlWheelPanMessage, type InteractiveHtmlZoomMessage } from "./interactive-html-embed";
import { resolveCanvasDoubleClick, editableShapeAboveImageAtPoint, existingTextSelectionTarget } from "./canvas-double-click";
import type { LessonSeed } from "../lesson-catalog";
import { useCanvasPan } from "./useCanvasPan";
import {
  nextElementFocusIds,
  shouldRetargetElementFocus,
} from "./element-focus";
import {
  saveCanvasFiles,
  saveCanvasSnapshot,
  cacheCanvasRecoveryDraft,
  type StoredCanvasSnapshot,
} from "./canvas-persistence";
import { acceptMaterialCleanupRevision, fileCanvasSaveStatus, flushFileCanvasSnapshot, loadFileCanvasSnapshot } from "../archive-file-persistence";
import { sameCanvasElementOutsideEraser, withoutTemporaryEraserState } from "./eraser-policy";
import { CanvasRecoveryDialog } from "./CanvasRecoveryDialog";
import type { CanvasRecoveryChoice, ResolveCanvasRecovery } from "./canvas-persistence";
import {
  attachNewAnnotationsToCanvasTargets,
  constrainImageCoversToImages,
  findTopmostImageAtPoint,
  getCanvasAnnotationSelectionIntent,
  getCanvasAnnotationEditingGroupId,
  imageAnnotationGroupId,
  isImageAnnotationGroupId,
  isShapeAnnotationGroupId,
  preservesIndependentImageAnnotationMultiSelection,
  gateMarkerEraserHits,
  shapeAnnotationGroupPrefix,
} from "./image-annotation-groups";
import { useCanvasElementContextMenu } from "./useCanvasElementContextMenu";
import { useCoveredMaterialMove } from "./useCoveredMaterialMove";
import { getMaterialMoveSelection, movesWithMaterialAnnotations, translateMaterialBundleElements } from "./material-bundle-drag";
import { subscribeInteractiveHtmlPrintCapabilities } from "./interactive-html-live";
import type { StoredInteractiveHtmlStates } from "./interactive-html-persistence";
import { useInteractiveHtmlSession } from "./useInteractiveHtmlSession";
import { openExternalWebUrl } from "./external-link";
import { findTopmostMaterialAnnotationTargetAtPoint } from "./material-annotation-targets";
import { useCanvasMaterialPrint } from "./useCanvasMaterialPrint";
import { useImageCropEditor } from "./useImageCropEditor";

import { useProjectedMediaMove } from "./useProjectedMediaMove";
import { useAnnotationMove } from "./useAnnotationMove";
import { useImageRotation } from "./useImageRotation";
import { pointerHitsNativeRotationHandle } from "./image-rotation-handle";
import {
  getImageControls,
  sameImageControls,
  type ImageControls,
} from "./image-selection-geometry";
import {
  getCanvasCoverQuickAction,
  getImageQuickActions,
  getSelectedInteractiveHtmlQuickActions,
  getVideoQuickActions,
  sameCanvasCoverQuickAction,
  sameImageQuickActions,
  sameInteractiveHtmlQuickActions,
  sameVideoQuickActions,
  type CanvasCoverQuickAction,
  type ImageQuickActions,
  type InteractiveHtmlQuickActions,
  type TextEditorBounds,
  type VideoQuickActions,
} from "./canvas-quick-actions";
import { useDocumentImageEnhancement } from "./useDocumentImageEnhancement";
import { updateOneShotCreation, type PendingOneShotCreation } from "./one-shot-creation";
import {
  archiveMaterialElements,
  nextArchiveMaterialElement,
  canvasMaterialUsageFromElements,
  emptyCanvasMaterialUsage,
  sameCanvasMaterialUsage,
  type CanvasMaterialUsage,
} from "./material-usage";
import { canvasBackgrounds, defaultThemeVariants } from "../theme-preferences";
import { automaticTextColor, canvasBackgroundAtPoint, isNeutralTextColor } from "./text-background-color";
import { getShapeColor, getShapeFillMode, isBasicShapeElement, shapeTextColor } from "./shape-colors";
import { layoutRichText, rebaseRichText, richTextFromNative } from "./rich-text";
import { applyRichTextScene, clearRichTextRasterCache, reconcileRichTextScene, richTextOf, richTextImageSourceId } from "./rich-text-scene";
import { RichTextSelectionOverlay } from "./RichTextSelectionOverlay";
import { richTextOffsetAtPoint, richTextParagraphRange, richTextWordRange } from "./rich-text-selection";
import {
  shouldPreserveBrowserPlusShortcut,
  isEmbeddedAppElement,
} from "../embedded-apps";
import {
  getProjectedMediaWheelIntent,
  hasCanvasZoomModifier,
} from "./projected-media-gestures";
import { isExternalTextPaste } from "../clipboard-import";
import {
  getImageCover,
  isImageCoverElement,
  isImageCoverFull,
} from "./image-cover";
import { coverRectForTarget } from "./canvas-cover-geometry";

type CanvasSurfaceProps = {
  canvasBackgroundColor?: string;
  clipControls?: ClipControls;
  materialControls?: CanvasMediaControls & {
    showTimer?(id: string): void;
    active: boolean;
    show(elementId: string): void;
  };
  laserControls?: LaserToolState;
  activeShape: BasicShape;
  activeTool: CanvasTool;
  markerColor: string;
  markerStrokeWidth: number;
  materialShadows: boolean;
  lessonId: string;
  lessonSeed: LessonSeed;
  onMaterialUsageChange(usage: CanvasMaterialUsage): void;
  onMaterialFocusChange?(usage: CanvasMaterialUsage): void;
  getFocusViewport?(): { left: number; top: number; width: number; height: number } | undefined;
  onPortReady(port: CanvasPort | null): void;
  onTimerRuntimeReady?(runtime: TimerRuntime | null): void;
  onLiveApiReady?(api: ExcalidrawImperativeAPI | null): void;
  onLiveInkPreviewChange?(elementId: string | null): void;
  onShapeColorChange(color: string): void;
  onShapeFillChange(fillMode: ShapeFillMode): void;
  onTemporaryPanChange(active: boolean): void;
  onToolChange(tool: CanvasTool): void;
  onZoomChange(zoomPercent: number): void;
  penColor: string;
  penStrokeWidth: number;
  shapeColor: string;
  shapeFill: ShapeFillMode;
  theme: CanvasTheme;
};


const persistenceDelay = 160;
const transformDragThreshold = 2;

function dispatchHistoryShortcut(root: HTMLDivElement | null, redo: boolean) {
  dispatchCanvasKeyboardCommand(root, {
    code: "KeyZ",
    key: "z",
    shiftKey: redo,
    withPrimaryModifier: true,
  });
}

function dispatchCanvasKeyboardCommand(
  root: HTMLDivElement | null,
  command: {
    code: string;
    key: string;
    shiftKey?: boolean;
    withPrimaryModifier?: boolean;
  },
) {
  const editor = root?.querySelector<HTMLElement>(".excalidraw");
  editor?.focus();
  const isMac = navigator.userAgent.includes("Mac");
  const event = new KeyboardEvent("keydown", {
    key: command.key,
    code: command.code,
    bubbles: true,
    cancelable: true,
    ctrlKey: Boolean(command.withPrimaryModifier && !isMac),
    metaKey: Boolean(command.withPrimaryModifier && isMac),
    shiftKey: command.shiftKey,
  });
  (editor ?? document).dispatchEvent(event);
}

function nativeTextDoubleClickRange(
  element: ExcalidrawTextElement,
  value: string,
  appState: AppState,
  clientX: number,
  clientY: number,
  wordOnly: boolean,
) {
  const document = rebaseRichText(richTextFromNative(element), value);
  const layout = layoutRichText(document, element.width, Boolean(element.containerId) || !element.autoResize, element.lineHeight);
  const point = viewportCoordsToSceneCoords({ clientX, clientY }, appState);
  const centerX = element.x + layout.width / 2, centerY = element.y + layout.height / 2;
  const dx = point.x - centerX, dy = point.y - centerY;
  const cos = Math.cos(-element.angle), sin = Math.sin(-element.angle);
  const offset = richTextOffsetAtPoint(layout,
    dx * cos - dy * sin + layout.width / 2,
    dx * sin + dy * cos + layout.height / 2);
  return wordOnly ? richTextWordRange(value, offset) : richTextParagraphRange(value, offset);
}

function isVideoOrAppElement(element: ExcalidrawElement | null | undefined): element is ExcalidrawElement {
  return isVideoMaterialElement(element) || isEmbeddedAppElement(element);
}

export function CanvasSurface({ onMaterialFocusChange, getFocusViewport, onTimerRuntimeReady, laserControls, clipControls, materialControls, activeShape, activeTool, canvasBackgroundColor: requestedCanvasBackgroundColor, lessonId, lessonSeed, markerColor, markerStrokeWidth, materialShadows, onMaterialUsageChange, onPortReady, onLiveApiReady, onLiveInkPreviewChange, onShapeColorChange, onShapeFillChange, onTemporaryPanChange, onToolChange, onZoomChange, penColor, penStrokeWidth, shapeColor, shapeFill, theme }: CanvasSurfaceProps) {
  useUiLocale();
  const [recoveryResolver, setRecoveryResolver] = useState<((choice: CanvasRecoveryChoice) => void) | null>(null);
  const recoveryRequest = useRef<{ lessonId: string; choice: Promise<CanvasRecoveryChoice> } | null>(null);
  const resolveRecovery = useCallback<ResolveCanvasRecovery>(() => {
    // All callers resolving this lesson’s recovery must share the same user decision.
    if (recoveryRequest.current?.lessonId === lessonId) return recoveryRequest.current.choice;
    const choice = new Promise<CanvasRecoveryChoice>(resolve => {
      setRecoveryResolver(() => (value: CanvasRecoveryChoice) => { setRecoveryResolver(null); resolve(value); });
    });
    recoveryRequest.current = { lessonId, choice };
    return choice;
  }, [lessonId]);
  const resolvedCanvasBackgroundColor = requestedCanvasBackgroundColor ?? canvasBackgrounds[theme][defaultThemeVariants[theme]];
  const [clips, setClips] = useState<PresentationClip[]>([]);
  const clipsRef = useRef<PresentationClip[]>([]);
  const agentClipCommit = useRef<((clips: PresentationClip[]) => void) | null>(null);
  const agentActive = useRef(true);
  const committedAgentPort = useRef<CanvasPort | null>(null);
  useEffect(() => { agentActive.current = true; return () => { agentActive.current = false; }; }, []);
  const archiveRemovalClipControls = useRef(clipControls);
  archiveRemovalClipControls.current = clipControls;
  const removedArchiveMaterials = useRef<readonly MaterialRemoval[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const markerEraserPointer = useRef<{ id: number; point: { x: number; y: number } } | null>(null);
  const persistenceTimer = useRef<number | null>(null);
  const latestSnapshot = useRef<StoredCanvasSnapshot | null>(null);
  const interactiveHtmlScrollOffsets = useRef(new Map<ExcalidrawElement["id"], InteractiveHtmlScrollOffset>());

  const pageTransformActive = useRef(false);
  const textBoxTransformActive = useRef(false);
  const [selectedPageId,setSelectedPageId] = useState<string|null>(null);
  const pendingBoundTextColor = useRef<{
    containerId: ExcalidrawTextElement["containerId"];
    elementId: ExcalidrawTextElement["id"] | null;
    strokeColor: string;
  } | null>(null);
  const pendingOneShotCreation = useRef<PendingOneShotCreation | null>(null);
  const snapshotSceneVersion = useRef<number | null>(null);
  const imageGroupUpdateScheduled = useRef(false);
  const imageCoverRepairScheduled = useRef(false);
  const markerSelectionCleanupScheduled = useRef(false);
  const knownElementIds = useRef(new Set<ExcalidrawElement["id"]>());
  const pendingNewAnnotationIds = useRef(new Set<ExcalidrawElement["id"]>());
  const inkPreviewId = useRef<string | null>(null);
  const sceneImages = useRef<ExcalidrawImageElement[]>([]);
  const materialUsage = useRef<CanvasMaterialUsage>(emptyCanvasMaterialUsage);
  const onToolChangeRef = useRef(onToolChange);
  const hoveredImageId = useRef<ExcalidrawImageElement["id"] | null>(null);
  const selectedImageId = useRef<ExcalidrawImageElement["id"] | null>(null);
  const focusedElementIds = useRef<ExcalidrawElement["id"][]>([]);

  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  useEffect(() => {
    onLiveApiReady?.(api);
    return () => onLiveApiReady?.(null);
  }, [api, onLiveApiReady]);
  const [canvasActionError, setCanvasActionError] = useState<string | null>(null);
  const [imageQuickActions, setImageQuickActions] = useState<ImageQuickActions | null>(null);
  const { cropFrame, cropMenu, imageCropMenuImageId, activeCropImageId, closeImageCropMenu,
    toggleImageCropMenu, syncCropFrame, getCropImageId, isCropDragging } = useImageCropEditor(
    api, rootRef, imageQuickActions, setCanvasActionError, transformDragThreshold,
  );
  const [imageCoverFrame, setImageCoverFrame] = useState<ImageCoverFrame | null>(null);
  const { startCoveredMaterialDrag, startCoveredMaterialDragFromFrame, isCoveredMaterialMoving } =
    useCoveredMaterialMove(api, imageCoverFrame, transformDragThreshold);
  const { startImageCoverDrag, isCoverDragging } = useImageCoverGrips(api, imageCoverFrame, transformDragThreshold);
  const [textFormattingContext, setTextFormattingContext] = useState<TextFormattingContext | null>(null);
  const textFormatting = useCanvasTextFormatting(api, rootRef, textFormattingContext, setCanvasActionError);
  const { keepTextEditorFocused } = textFormatting;
  const { movingTextId, startActiveTextMove, isTextMoving } = useCanvasTextMove(
    api, textFormattingContext?.elementId, transformDragThreshold, keepTextEditorFocused,
  );
  const [imageControls, setImageControls] = useState<ImageControls | null>(null);
  const { startImageRotation, isImageRotating, rotationPreview } = useImageRotation(
    api, rootRef, imageControls?.imageId, transformDragThreshold,
  );
  const { beginAnnotationMove, getMovingAnnotationId, projectedAnnotationDragId } = useAnnotationMove(
    api, interactiveHtmlScrollOffsets, transformDragThreshold,
  );
  const [elementFocusFrames, setElementFocusFrames] = useState<ElementFocusFrame[]>([]);
  const clearImageFocus = useCallback(() => {
    focusedElementIds.current = [];
    setElementFocusFrames([]);
  }, []);

  const [activeYouTubePlayerId, setActiveYouTubePlayerId] = useState<ExcalidrawElement["id"] | null>(null);
  const { spacePanReadyRef, spacePanReady, panCursorDragging, setPanCursorDragging, routeInteractiveHtmlBackgroundPan } =
    useCanvasPan(api, rootRef, activeTool, activeYouTubePlayerId, onTemporaryPanChange);
  const { startProjectedMediaMove, routeInteractiveHtmlMaterialMove, projectedMediaMoveActive, isProjectedMediaMoving } =
    useProjectedMediaMove(api, rootRef, activeTool, spacePanReadyRef, clearImageFocus, onToolChange, transformDragThreshold);
  const timerApiRef = useRef(api); timerApiRef.current = api;
  const [timerSound] = useState(() => new TimerSound());
  const [timerRuntime] = useState(() => new TimerRuntime({
    onPrepareSound: () => { void timerSound.activate(); },
    isConfigurationBusy: () => {
      const state = timerApiRef.current?.getAppState();
      return Boolean(inkPreviewId.current || isProjectedMediaMoving() || getMovingAnnotationId()
        || pageTransformActive.current || textBoxTransformActive.current || isCoverDragging() || isCoveredMaterialMoving() || isImageRotating() || isTextMoving()
        || isCropDragging() || state?.newElement || state?.editingTextElement
        || state?.selectedElementsAreBeingDragged || state?.isResizing || state?.isRotating);
    },
    onConfig: (config, origin) => {
      const currentApi = timerApiRef.current;
      if (!currentApi) return;
      currentApi.updateScene({ elements: currentApi.getSceneElementsIncludingDeleted().map(element => element.id === config.id && isTimerWidget(element)
        ? newElementWith(element, { customData: { ...element.customData, timerDurationSeconds: config.durationSeconds, timerSoundEnabled: config.soundEnabled } }) : element),
        captureUpdate: origin === 'room' ? CaptureUpdateAction.NEVER : CaptureUpdateAction.IMMEDIATELY });
    },
    onAlarm: id => {
      // Native deletion can precede its onChange notification by one frame.
      if (!timerApiRef.current?.getSceneElements().some(element => element.id === id && isTimerWidget(element))) return;
      if (!timerSound.play()) setCanvasActionError("Ton am Lehrergerät aktivieren");
    },
  }));
  useLayoutEffect(() => {
    onTimerRuntimeReady?.(timerRuntime);
    const wake = () => timerRuntime.checkDeadlines();
    window.addEventListener("focus", wake); document.addEventListener("visibilitychange", wake);
    return () => {
      onTimerRuntimeReady?.(null); timerRuntime.dispose(); timerSound.dispose();
      window.removeEventListener("focus", wake); document.removeEventListener("visibilitychange", wake);
    };
  }, [onTimerRuntimeReady, timerRuntime, timerSound]);
  useEffect(() => {
    if (!api) return;
    const sync = () => timerRuntime.reconcile(api.getSceneElements().flatMap(element => { const config = timerConfig(element); return config ? [config] : []; }));
    sync(); const stop = api.onChange(sync);
    const protectText = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.target instanceof Element && event.target.closest("button, input, textarea, [contenteditable=true]")) return;
      if (api.getSceneElements().some(element => isTimerWidget(element) && api.getAppState().selectedElementIds[element.id])) {
        event.preventDefault(); event.stopImmediatePropagation();
      }
    };
    window.addEventListener("keydown", protectText, true);
    return () => { stop(); window.removeEventListener("keydown", protectText, true); };
  }, [api, timerRuntime]);
  const [projectedMaterialCoverFrames, setProjectedMaterialCoverFrames] = useState<ImageCoverFrame[]>([]);


  const [canvasCoverQuickAction, setCanvasCoverQuickAction] = useState<CanvasCoverQuickAction | null>(null);
  const { enhancementDialog, enhancingImageId, toggleScanEnhancement } =
    useDocumentImageEnhancement(api, lessonId, setCanvasActionError);
  const [materialShadowFrames, setMaterialShadowFrames] = useState<ImageAppearanceFrame[]>([]);
  const [shapeShadowFrames, setShapeShadowFrames] = useState<ShapeShadowFrame[]>([]);
  const [audioPlayerFrames, setAudioPlayerFrames] = useState<AudioCanvasPlayerFrame[]>([]);
  const [videoPlayerFrames, setVideoPlayerFrames] = useState<VideoCanvasPlayerFrame[]>([]);
  const [interactiveHtmlFrames, setInteractiveHtmlFrames] = useState<InteractiveHtmlCanvasFrameData[]>([]);
  const [interactiveHtmlQuickActions, setInteractiveHtmlQuickActions] = useState<InteractiveHtmlQuickActions | null>(null);
  const [interactiveHtmlPrintCapabilityRevision, setInteractiveHtmlPrintCapabilityRevision] = useState(0);
  const [youtubePlayerFrames, setYouTubePlayerFrames] = useState<YouTubeCanvasPlayerFrame[]>([]);
  const { toggleCanvasCover, coverAnimations } = useCanvasCovers(api, rootRef, setActiveYouTubePlayerId);
  const [projectedMediaZoomModifierActive, setProjectedMediaZoomModifierActive] = useState(false);
  const [videoQuickActions, setVideoQuickActions] = useState<VideoQuickActions | null>(null);

  const [textFormattingExpanded, setTextFormattingExpanded] = useState(false);
  const [noteError,setNoteError]=useState<string|null>(null);
  const [noteDraft,setNoteDraft]=useState<ExcalidrawTextElement|null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [textEditorBounds, setTextEditorBounds] = useState<TextEditorBounds | null>(null);
  const [editingRichText, setEditingRichText] = useState(false);
  const [richEditorFrame, setRichEditorFrame] = useState<{ element: ExcalidrawTextElement; appState: AppState } | null>(null);
  const [richEditorSelectionRevision, setRichEditorSelectionRevision] = useState(0);
  const [richFontSourcesSeen, setRichFontSourcesSeen] = useState(false);
  const [richFontRevision, setRichFontRevision] = useState(0);
  const pendingTextDoubleClick = useRef<{ textId: string; clientX: number; clientY: number; altKey: boolean } | null>(null);
  const richReconcileScheduled = useRef(false);
  const richFontsReady = useRef(false);
  const richPreviewPaintedId = useRef<string | null>(null);
  const lastRichEditingId = useRef<string | null>(null);
  const lastRichResizingId = useRef<string | null>(null);
  const richHandoff = useRef<{ id: string; generation: number; phase: "loading" | "revealing" } | null>(null);
  const richHandoffGeneration = useRef(0);
  useEffect(() => {
    const pending = pendingTextDoubleClick.current;
    if (!pending || !api) return;
    let frame = 0;
    let attempts = 0;
    const apply = () => {
      const editing = api.getAppState().editingTextElement;
      const textarea = rootRef.current?.querySelector<HTMLTextAreaElement>("textarea.excalidraw-wysiwyg");
      if (editing?.type === "text" && editing.id === pending.textId && !richTextOf(editing) && textarea) {
        const range = nativeTextDoubleClickRange(editing, textarea.value, api.getAppState(),
          pending.clientX, pending.clientY, pending.altKey);
        textarea.focus({ preventScroll: true });
        textarea.setSelectionRange(range.start, range.end);
        pendingTextDoubleClick.current = null;
      } else if (attempts++ < 2 && pendingTextDoubleClick.current === pending) {
        frame = window.requestAnimationFrame(apply);
      } else if (pendingTextDoubleClick.current === pending) {
        pendingTextDoubleClick.current = null;
      }
    };
    apply();
    return () => window.cancelAnimationFrame(frame);
  }, [api, richEditorSelectionRevision]);
  const [textToolbarPosition, setTextToolbarPosition] = useState<{ x: number; y: number } | null>(null);
  const [shapeFormattingContext, setShapeFormattingContext] = useState<ShapeFormattingContext | null>(null);
  const [simpleMarkerSelection, setSimpleMarkerSelection] = useState(false);
  const surfaceBackgroundAtPoint = useCallback((clientX: number, clientY: number) => {
    if (!api) return resolvedCanvasBackgroundColor;
    const point = viewportCoordsToSceneCoords({clientX, clientY}, api.getAppState());
    const elements = api.getSceneElements();
    const hit = topmostElementAtPoint(elements, point, 0);
    const material = findTopmostMaterialAnnotationTargetAtPoint(elements, point);
    const htmlPaper = material?.customData?.materialKind === "interactive-html"
      && material.customData?.surfaceKind !== "embedded-app" && hit?.id === material.id;
    return htmlPaper ? "#ffffff" : canvasBackgroundAtPoint(
      rootRef.current?.querySelector<HTMLCanvasElement>("canvas.excalidraw__canvas.static") ?? null,
      clientX, clientY, resolvedCanvasBackgroundColor,
    );
  }, [api, resolvedCanvasBackgroundColor]);
  const resolvePenStartColor = useCallback((event: ReactPointerEvent<HTMLDivElement>, color: string) =>
    automaticTextColor(color, surfaceBackgroundAtPoint(event.clientX, event.clientY)), [surfaceBackgroundAtPoint]);
  const { startInkStroke, finishInkBeforeToolChange, getInkInputState } = useInkInput(api, !laserControls?.active && !clipControls?.creating && (activeTool === "pen" || activeTool === "marker") ? activeTool : null,
    activeTool === "marker" ? markerColor : penColor, activeTool === "marker" ? markerStrokeWidth : penStrokeWidth, inkPreviewId, onLiveInkPreviewChange,
    interactiveHtmlScrollOffsets, undefined, undefined, resolvePenStartColor);
  onToolChangeRef.current = onToolChange;
  useEffect(() => {
    if (
      activeYouTubePlayerId
      && !youtubePlayerFrames.some((frame) => frame.elementId === activeYouTubePlayerId && !frame.covered)
    ) {
      setActiveYouTubePlayerId(null);
    }
  }, [activeYouTubePlayerId, youtubePlayerFrames]);

  const withoutInkPreview = useCallback((elements: StoredCanvasSnapshot["elements"]) => {
    // The engine renders the preview in its scene until useInkInput commits or withdraws it.
    const previewId = inkPreviewId.current;
    return previewId ? elements.filter(element => element.id !== previewId) : elements;
  }, []);

  const persistLatestSnapshot = useCallback(() => {
    persistenceTimer.current = null;
    const snapshot = latestSnapshot.current;
    if (!snapshot) return;
    void saveCanvasSnapshot(lessonId, snapshot).catch((error: unknown) => {
      console.error(t("Canvas-Snapshot konnte nicht gespeichert werden."), error);
    });
  }, [lessonId]);

  const scheduleHtmlSnapshot = useCallback((states: StoredInteractiveHtmlStates) => {
    if (!latestSnapshot.current) return;
    latestSnapshot.current = {
      ...latestSnapshot.current,
      interactiveHtmlStates: Object.keys(states).length > 0 ? states : undefined,
    };
    if (persistenceTimer.current !== null) window.clearTimeout(persistenceTimer.current);
    persistenceTimer.current = window.setTimeout(persistLatestSnapshot, persistenceDelay);
  }, [persistLatestSnapshot]);

  const [lossPrompt, setLossPrompt] = useState<{titles: string[]; finish(accepted: boolean): void} | null>(null);
  const pendingLoss = useRef<((accepted: boolean) => void) | null>(null);
  const lossDialog = useRef<HTMLDialogElement>(null);
  const confirmHtmlLoss = useCallback((titles: string[], expiresAt: number) => new Promise<boolean>(resolve => {
    if (pendingLoss.current || Date.now() >= expiresAt) return resolve(false);
    const finish = (accepted: boolean) => {
      if (pendingLoss.current !== finish) return;
      clearTimeout(timer);
      pendingLoss.current = null;
      lossDialog.current?.close();
      setLossPrompt(null);
      resolve(accepted);
    };
    const timer = window.setTimeout(() => finish(false), expiresAt - Date.now());
    pendingLoss.current = finish;
    setLossPrompt({titles, finish});
  }), []);
  useLayoutEffect(() => { if (lossPrompt) lossDialog.current?.showModal(); }, [lossPrompt]);
  useEffect(() => () => pendingLoss.current?.(false), [lessonId]);

  const {
    getAgentStates, commitHtml, canSwapHtml, getStoredStates, replaceStoredStates, loadStoredStates, getUnsavedInteractiveHtmlChanges, canReplaceHtml,
    isHtmlReady, isHtmlRemembered, toggleInteractiveHtmlPersistence,
    interactiveHtmlResetTarget, setInteractiveHtmlResetTarget, confirmInteractiveHtmlReset,
  } = useInteractiveHtmlSession(api, lessonId, scheduleHtmlSnapshot, setCanvasActionError);
  const initialDataLoaded = useRef(false);
  const initialData = useMemo(() => {
    // StrictMode can request the same mounted scene twice. Hydrate its clips and HTML session once.
    let initialLoad: ReturnType<typeof buildInitialData> | undefined;
    return () => {
      initialLoad ??= buildInitialData(theme, resolvedCanvasBackgroundColor, lessonId, lessonSeed,
        removals => { removedArchiveMaterials.current = removals; },
        (loadedClips, loadedInteractiveHtmlStates) => {
          clipsRef.current = loadedClips;
          loadStoredStates(loadedInteractiveHtmlStates);
          setClips(loadedClips);
        }, resolveRecovery).then(data => {
          initialDataLoaded.current = true;
          return data;
        });
      return initialLoad;
    };
  }, [lessonId, loadStoredStates, resolveRecovery]);

  useEffect(() => subscribeInteractiveHtmlPrintCapabilities(() => {
    setInteractiveHtmlPrintCapabilityRevision((revision) => revision + 1);
  }), []);

  useEffect(() => {
    if (!api) return;
    const next = getSelectedInteractiveHtmlQuickActions(
      api.getSceneElements(),
      api.getAppState(),
      rootRef.current,
    );
    setInteractiveHtmlQuickActions((previous) => (
      sameInteractiveHtmlQuickActions(previous, next) ? previous : next
    ));
  }, [api, interactiveHtmlPrintCapabilityRevision]);

  useEffect(() => {
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (getUnsavedInteractiveHtmlChanges().size === 0 && persistenceTimer.current === null
        && !fileCanvasSaveStatus(lessonId).pending) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [getUnsavedInteractiveHtmlChanges, lessonId]);

  const handleRichPreviewPainted = useCallback((textId: string) => {
    if (!api || (api.getAppState().editingTextElement?.id !== textId && lastRichResizingId.current !== textId)) return;
    if (richPreviewPaintedId.current === textId) return;
    richPreviewPaintedId.current = textId;
    queueMicrotask(() => {
      if (api.getAppState().editingTextElement?.id !== textId && lastRichResizingId.current !== textId) return;
      const scene = reconcileRichTextScene(api.getSceneElements(), textId, null, (api.getAppState().isResizing || textBoxTransformActive.current) ? textId : null);
      applyRichTextScene(api,scene,CaptureUpdateAction.NEVER);
    });
  }, [api]);

  const syncFocusedElements = useCallback((
    ids: readonly string[], elementsById: ReadonlyMap<string, ExcalidrawElement>, appState: AppState,
  ) => {
    const focused = ids.flatMap(id => {
      const element = elementsById.get(id);
      return element && !element.isDeleted ? [element] : [];
    });
    focusedElementIds.current = focused.map(element => element.id);
    const frames = focused.flatMap(element => {
      const frame = getElementFocusFrame(element, appState, rootRef.current);
      return frame ? [frame] : [];
    });
    setElementFocusFrames(previous => sameElementFocusFrames(previous, frames) ? previous : frames);
  }, []);

  const selectedMaterialCoverFrame = useRef<ImageCoverFrame | null>(null);
  const syncImageActions = useCallback((elements: readonly ExcalidrawElement[], state: AppState) => {
    const images = sceneImages.current;
    const enabled = state.activeTool.type === "hand" || state.activeTool.type === "selection";
    const hovered = enabled && hoveredImageId.current ? images.find(image => image.id === hoveredImageId.current) : null;
    if (!hovered) hoveredImageId.current = null;
    const target = enabled ? hovered || images.find(image => image.id === selectedImageId.current) : null;
    const cover = target ? getImageCover(elements, target.id) : null;
    const actions = target ? getImageQuickActions(target, Boolean(cover), elements, state, rootRef.current) : null;
    const frame = target && cover && state.croppingElementId !== target.id && getCropImageId() !== target.id
      ? getImageCoverFrame(target, cover, state, rootRef.current)
      : selectedMaterialCoverFrame.current;
    setImageQuickActions(previous => sameImageQuickActions(previous, actions) ? previous : actions);
    setImageCoverFrame(previous => sameImageCoverFrame(previous, frame) ? previous : frame);
  }, [getCropImageId]);

  const handleChange: NonNullable<ExcalidrawProps["onChange"]> = useCallback((elements, appState) => {
    const selected=elements.filter(element=>!element.isDeleted&&appState.selectedElementIds[element.id]);
    const page=selected.find(element=>!element.locked&&readHtmlPageOrientation(element.customData?.interactiveHtmlPageOrientation));
    const pageOnly=page&&selected.every(element=>element.id===page.id||element.groupIds.includes(imageAnnotationGroupId(page.id)));
    setSelectedPageId(pageOnly&&!appState.selectionElement&&appState.activeTool.type==='selection'?page.id:null);
    const normalizedHtml = normalizeHtmlPageFrames(normalizeInteractiveHtmlFrameGeometry(elements));
    if (normalizedHtml !== elements && api) {
      api.updateScene({ elements: normalizedHtml, captureUpdate: CaptureUpdateAction.NEVER });
      return;
    }
    const cleaned = pruneRemovedMaterials({elements, clips: clipsRef.current, interactiveHtmlStates: getStoredStates()}, removedArchiveMaterials.current, lessonId);
    if (cleaned.elements !== elements) {
      clipsRef.current = cleaned.clips;
      setClips(cleaned.clips);
      replaceStoredStates(cleaned.interactiveHtmlStates);
      api?.updateScene({elements: cleaned.elements, captureUpdate: CaptureUpdateAction.NEVER});
      return;
    }
    if (elements.some(element => richTextOf(element))) setRichFontSourcesSeen(true);
    const editingRichId = appState.editingTextElement?.type === "text"
      && elements.some(element => element.id === appState.editingTextElement?.id && richTextOf(element))
      ? appState.editingTextElement.id : null;
    const resizingRichTextCandidate = (appState.isResizing || textBoxTransformActive.current) && !editingRichId
      ? elements.find((element) => element.type === "text"
        && !element.isDeleted && richTextOf(element) !== null
        && (Boolean(appState.selectedElementIds[element.id])
          || Boolean(element.containerId && appState.selectedElementIds[element.containerId])))
      : null;
    const resizingRichText = resizingRichTextCandidate?.type === "text" ? resizingRichTextCandidate : null;
    const resizingRichId = resizingRichText?.id ?? null;
    const activeRichPreviewId = editingRichId ?? resizingRichId;
    if (richPreviewPaintedId.current !== activeRichPreviewId) richPreviewPaintedId.current = null;
    if (editingRichId) {
      lastRichEditingId.current = editingRichId;
      richHandoff.current = null;
    } else if (resizingRichId) {
      lastRichResizingId.current = resizingRichId;
      richHandoff.current = null;
    } else if ((lastRichEditingId.current || lastRichResizingId.current) && api && richFontsReady.current) {
      const id = lastRichEditingId.current ?? lastRichResizingId.current!;
      lastRichEditingId.current = null;
      lastRichResizingId.current = null;
      if (elements.some(element => element.id === id && richTextOf(element))) {
        const generation = ++richHandoffGeneration.current;
        richHandoff.current = { id, generation, phase: "loading" };
        queueMicrotask(() => {
          void (async () => {
            const hidden = reconcileRichTextScene(api.getSceneElements(), id);
            const rendition = hidden.elements.find(element => richTextImageSourceId(element) === id);
            const file = hidden.files.find(candidate => candidate.id === (rendition?.type === "image" ? rendition.fileId : null));
            applyRichTextScene(api,hidden,CaptureUpdateAction.NEVER);
            if (file) {
              const image = new Image();
              image.src = file.dataURL;
              await image.decode();
            }
            await new Promise<void>(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve())));
            if (richHandoff.current?.generation !== generation || api.getAppState().editingTextElement?.id === id) return;
            richHandoff.current.phase = "revealing";
            const visible = reconcileRichTextScene(api.getSceneElements());
            applyRichTextScene(api,visible,CaptureUpdateAction.NEVER);
            window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
              if (richHandoff.current?.generation !== generation) return;
              richHandoff.current = null;
              setRichEditorFrame(previous => previous?.element.id === id ? null : previous);
            }));
          })().catch(error => {
            if (richHandoff.current?.generation !== generation) return;
            // Keep the direct text visible if decoding fails. A later edit or
            // lesson reload can regenerate the derived image from the source.
            setCanvasActionError(error instanceof Error ? error.message : "Textdarstellung fehlgeschlagen.");
          });
        });
      }
    }
    const hiddenRichId = (richPreviewPaintedId.current === activeRichPreviewId ? activeRichPreviewId : null)
      ?? (richHandoff.current?.phase === "loading" ? richHandoff.current.id : null);
    const deferredRichId = resizingRichId && richPreviewPaintedId.current !== resizingRichId ? resizingRichId : null;
    if (api && richFontsReady.current && !richReconcileScheduled.current && elements.some(element => richTextOf(element) || richTextImageSourceId(element))) {
      try {
        const candidate = reconcileRichTextScene(elements, hiddenRichId, deferredRichId, resizingRichId);
        if (candidate.changed || candidate.files.some(file=>!api.getFiles()[file.id])) {
          richReconcileScheduled.current = true;
          queueMicrotask(() => {
            richReconcileScheduled.current = false;
            const latestAppState = api.getAppState();
            const editingId = latestAppState.editingTextElement?.id;
            const resizingId = (latestAppState.isResizing || textBoxTransformActive.current) ? lastRichResizingId.current : null;
            const previewId = editingId ?? resizingId;
            const hiddenId = (richPreviewPaintedId.current === previewId ? previewId : null)
              ?? (richHandoff.current?.phase === "loading" ? richHandoff.current.id : null);
            const deferredId = resizingId && richPreviewPaintedId.current !== resizingId ? resizingId : null;
            const latest = reconcileRichTextScene(api.getSceneElements(), hiddenId, deferredId, resizingId);
            applyRichTextScene(api,latest,CaptureUpdateAction.EVENTUALLY);
          });
        }
      } catch (error: unknown) {
        setCanvasActionError(error instanceof Error ? error.message : "Textdarstellung fehlgeschlagen.");
      }
    }
    const transientAnnotationIds = new Set([
      ...pendingNewAnnotationIds.current,
      ...(inkPreviewId.current ? [inkPreviewId.current] : []),
    ]);
    const activeCreationElements = [appState.newElement, appState.editingTextElement].filter(
      (element): element is ExcalidrawElement => element !== null,
    );
    const oneShotCreation = updateOneShotCreation({
      activeCreationElements,
      activeTool,
      elements,
      knownElementIds: knownElementIds.current,
      pending: pendingOneShotCreation.current,
    });
    pendingOneShotCreation.current = oneShotCreation.pending;
    for (const element of activeCreationElements) {
      if (!knownElementIds.current.has(element.id)) pendingNewAnnotationIds.current.add(element.id);
    }
    let hasNewImage = false;
    const elementsById = new Map<ExcalidrawElement["id"], ExcalidrawElement>();
    const images: ExcalidrawImageElement[] = [];
    for (const element of elements) {
      elementsById.set(element.id, element);
      if (element.type === "image" && !element.isDeleted && !richTextImageSourceId(element)) images.push(element);
      if (!knownElementIds.current.has(element.id)) {
        knownElementIds.current.add(element.id);
        hasNewImage ||= element.type === "image" && !element.isDeleted && !richTextImageSourceId(element);
      }
    }
    sceneImages.current = images;
    const frames = collectCanvasMediaFrames(elements, appState, rootRef.current,
      transientAnnotationIds, interactiveHtmlScrollOffsets.current, getMovingAnnotationId());
    setAudioPlayerFrames(previous => sameAudioPlayerFrames(previous, frames.audio) ? previous : frames.audio);
    setVideoPlayerFrames(previous => sameVideoPlayerFrames(previous, frames.video) ? previous : frames.video);
    setInteractiveHtmlFrames(previous => sameInteractiveHtmlFrames(previous, frames.html) ? previous : frames.html);
    setYouTubePlayerFrames(previous => sameYouTubePlayerFrames(previous, frames.youtube) ? previous : frames.youtube);
    const nextMaterialShadowFrames = images.flatMap((image) => {
      if (!materialShadows && !image.roundness) return [];
      const frame = getImageAppearanceFrame(image, appState, rootRef.current);
      return frame ? [frame] : [];
    });
    setMaterialShadowFrames((previous) => (
      sameImageAppearanceFrames(previous, nextMaterialShadowFrames) ? previous : nextMaterialShadowFrames
    ));
    const nextShapeShadowFrames = materialShadows ? getShapeShadowFrames(elements, appState, rootRef.current) : [];
    setShapeShadowFrames(previous => sameShapeShadowFrames(previous, nextShapeShadowFrames) ? previous : nextShapeShadowFrames);
    const nextProjectedMaterialCoverFrames = elements.flatMap((element) => {
      if (!isVideoMaterialElement(element) && !isInteractiveHtmlMaterialElement(element) && !isEmbeddedAppElement(element)) return [];
      const cover = getImageCover(elements, element.id);
      if (!cover) return [];
      const frame = getImageCoverFrame(element, cover, appState, rootRef.current, true);
      return frame ? [frame] : [];
    });
    setProjectedMaterialCoverFrames((previous) => (
      sameImageCoverFrames(previous, nextProjectedMaterialCoverFrames) ? previous : nextProjectedMaterialCoverFrames
    ));
    const nextMaterialUsage = canvasMaterialUsageFromElements(elements);
    if (!sameCanvasMaterialUsage(materialUsage.current, nextMaterialUsage)) {
      materialUsage.current = nextMaterialUsage;
      onMaterialUsageChange(nextMaterialUsage);
    }

    const nextZoomPercent = Math.round(appState.zoom.value * 100);
    onZoomChange(nextZoomPercent);

    const previousSnapshot = latestSnapshot.current;
    const snapshotElements = withoutInkPreview(elements);
    // Native transforms mutate elements inside the existing scene array.
    // Array identity alone misses resize/rotation changes and their final save.
    const sceneVersion = getSceneVersion(snapshotElements);
    const snapshotChanged = !previousSnapshot
      || snapshotSceneVersion.current !== sceneVersion
      || (previousSnapshot.elements !== snapshotElements
        && (previousSnapshot.elements.length !== snapshotElements.length
          || snapshotElements.some((element, index) => !sameCanvasElementOutsideEraser(element, previousSnapshot.elements[index]))))
      || previousSnapshot.viewport.scrollX !== appState.scrollX
      || previousSnapshot.viewport.scrollY !== appState.scrollY
      || previousSnapshot.viewport.zoom.value !== appState.zoom.value;
    if (snapshotChanged) {
      snapshotSceneVersion.current = sceneVersion;
      latestSnapshot.current = {
        schemaVersion: 1,
        clips: clipsRef.current,
        interactiveHtmlStates: Object.keys(getStoredStates()).length > 0
          ? getStoredStates()
          : undefined,
        elements: snapshotElements,
        viewport: {
          scrollX: appState.scrollX,
          scrollY: appState.scrollY,
          zoom: appState.zoom,
        },
      };

      if (persistenceTimer.current !== null) window.clearTimeout(persistenceTimer.current);
      persistenceTimer.current = window.setTimeout(persistLatestSnapshot, persistenceDelay);
    }

    const selectedIds = Object.keys(appState.selectedElementIds).filter((id) => appState.selectedElementIds[id]);
    const selectedElements = selectedIds.flatMap((id) => {
      const element = elementsById.get(id);
      return element ? [element] : [];
    });
    setSimpleMarkerSelection(selectedElements.length === 1 && isMarkerRibbonElement(selectedElements[0]));
    const selectedLinearElementId = appState.selectedLinearElement?.elementId;
    const selectedLinearElement = selectedLinearElementId
      ? elementsById.get(selectedLinearElementId)
      : null;
    if (api && selectedLinearElementId && isMarkerRibbonElement(selectedLinearElement)
      && !markerSelectionCleanupScheduled.current) {
      markerSelectionCleanupScheduled.current = true;
      queueMicrotask(() => {
        markerSelectionCleanupScheduled.current = false;
        const currentState = api.getAppState();
        if (currentState.selectedLinearElement?.elementId !== selectedLinearElementId) return;
        const currentElement = api.getSceneElements().find((element) => element.id === selectedLinearElementId);
        if (!isMarkerRibbonElement(currentElement)) return;
        api.updateScene({
          appState: {
            selectedLinearElement: null,
            editingLinearElement: currentState.editingLinearElement?.elementId === selectedLinearElementId
              ? null
              : currentState.editingLinearElement,
          },
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      });
    }
    const editingText = appState.editingTextElement?.type === "text"
      ? elementsById.get(appState.editingTextElement.id) ?? appState.editingTextElement
      : null;
    setEditingTextId(editingText?.id ?? null);
    const pendingTextColor = pendingBoundTextColor.current;
    if (
      api
      && editingText?.type === "text"
      && pendingTextColor
      && editingText.containerId === pendingTextColor.containerId
      && (!pendingTextColor.elementId || editingText.id === pendingTextColor.elementId)
    ) {
      pendingBoundTextColor.current = null;
      if (!richTextOf(editingText) && editingText.strokeColor.toLowerCase() !== pendingTextColor.strokeColor.toLowerCase()) {
        window.requestAnimationFrame(() => {
          const currentElements = api.getSceneElements();
          const currentText = currentElements.find((element) => element.id === editingText.id);
          if (currentText?.type !== "text") return;
          const nextText = newElementWith(currentText, { strokeColor: pendingTextColor.strokeColor });
          api.updateScene({
            elements: currentElements.map((element) => element.id === nextText.id ? nextText : element),
            appState: {
              currentItemStrokeColor: pendingTextColor.strokeColor,
              editingTextElement: nextText,
            },
            captureUpdate: CaptureUpdateAction.NEVER,
          });
        });
      }
    }
    setEditingRichText(editingText?.type === "text" && richTextOf(editingText) !== null);
    const handoffElement = richHandoff.current
      ? elementsById.get(richHandoff.current.id) : null;
    const nextRichEditorElement = editingText?.type === "text" && richTextOf(editingText) ? editingText
      : resizingRichText ?? (handoffElement?.type === "text" && richTextOf(handoffElement) ? handoffElement : null);
    setRichEditorFrame(previous => {
      if (!nextRichEditorElement) return null;
      if (previous?.element === nextRichEditorElement
        && previous.appState.zoom.value === appState.zoom.value
        && previous.appState.scrollX === appState.scrollX
        && previous.appState.scrollY === appState.scrollY
        && previous.appState.editingTextElement?.id === appState.editingTextElement?.id) return previous;
      return { element: nextRichEditorElement, appState };
    });
    const selectedText = selectedElements.length === 1 && selectedElements[0].type === "text"
      ? selectedElements[0] : null;
    const activeText = editingText?.type === "text" ? editingText : selectedText;
    const nextTextFormattingContext = activeText?.type === "text"
      ? getTextFormattingContext(
        activeText,
        appState,
        rootRef.current,
        activeText.containerId ? elementsById.get(activeText.containerId) ?? null : null,
      )
      : null;
    setTextFormattingContext((previous) => (
      sameTextFormattingContext(previous, nextTextFormattingContext) ? previous : nextTextFormattingContext
    ));
    const selectedShapeGroupId = Object.keys(appState.selectedGroupIds).find((groupId) => (
      isShapeAnnotationGroupId(groupId) && appState.selectedGroupIds[groupId]
    ));
    const groupedShape = selectedShapeGroupId
      ? elementsById.get(selectedShapeGroupId.slice(shapeAnnotationGroupPrefix.length)) ?? null : null;
    const selectedShape = selectedElements.length === 1 && isBasicShapeElement(selectedElements[0])
      ? selectedElements[0]
      : isBasicShapeElement(groupedShape) ? groupedShape : null;
    const creatingShape = isBasicShapeElement(appState.newElement) ? appState.newElement : null;
    const nextShapeFormattingContext = !nextTextFormattingContext && (selectedShape || creatingShape)
      ? getShapeFormattingContext(selectedShape ?? creatingShape!, elements, appState, rootRef.current)
      : null;
    setShapeFormattingContext((previous) => (
      sameShapeFormattingContext(previous, nextShapeFormattingContext) ? previous : nextShapeFormattingContext
    ));
    const plainCanvasCoverTarget = appState.activeTool.type === "selection"
      ? resolvePlainCanvasCoverTarget(
        elements,
        selectedIds,
        Object.keys(appState.selectedGroupIds).filter((groupId) => appState.selectedGroupIds[groupId]),
      )
      : null;
    const plainCanvasCover = plainCanvasCoverTarget
      ? getImageCover(elements, plainCanvasCoverTarget.id)
      : null;
    const nextCanvasCoverQuickAction = plainCanvasCoverTarget
      ? getCanvasCoverQuickAction(
        plainCanvasCoverTarget,
        Boolean(plainCanvasCover),
        appState,
        rootRef.current,
      )
      : null;
    setCanvasCoverQuickAction((previous) => (
      sameCanvasCoverQuickAction(previous, nextCanvasCoverQuickAction)
        ? previous
        : nextCanvasCoverQuickAction
    ));
    const selectedImageGroupId = Object.keys(appState.selectedGroupIds).find((groupId) => isImageAnnotationGroupId(groupId));
    const groupedSelectedImage = selectedImageGroupId
      ? images.find((element) => element.groupIds.includes(selectedImageGroupId))
      : null;
    let selectedImage: ExcalidrawImageElement | null = groupedSelectedImage?.type === "image" ? groupedSelectedImage : null;
    if (!selectedImage && selectedElements.length === 1 && selectedElements[0].type === "image" && !richTextImageSourceId(selectedElements[0])) {
      selectedImage = selectedElements[0];
    }
    selectedImageId.current = selectedImage?.id ?? null;
    const selectingCropImageId = getCropImageId();
    const nextImageControls = appState.activeTool.type === "selection" && selectedImage
      && appState.croppingElementId !== selectedImage.id
      && selectingCropImageId !== selectedImage.id
      ? getImageControls(selectedImage, selectedElements, appState, rootRef.current)
      : null;
    setImageControls((previous) => sameImageControls(previous, nextImageControls) ? previous : nextImageControls);

    const selectedVideoGroupId = Object.keys(appState.selectedGroupIds).find((groupId) => (
      elements.some((element) => isVideoOrAppElement(element) && element.groupIds.includes(groupId))
    ));
    const groupedSelectedVideo = selectedVideoGroupId
      ? elements.find((element) => isVideoOrAppElement(element) && element.groupIds.includes(selectedVideoGroupId))
      : null;
    const selectedVideo = groupedSelectedVideo && isVideoOrAppElement(groupedSelectedVideo)
      ? groupedSelectedVideo
      : selectedElements.length === 1 && isVideoOrAppElement(selectedElements[0])
        ? selectedElements[0]
        : null;
    const selectedVideoCover = selectedVideo ? getImageCover(elements, selectedVideo.id) : null;
    const nextVideoQuickActions = appState.activeTool.type === "selection" && selectedVideo
      ? getVideoQuickActions(selectedVideo, Boolean(selectedVideoCover), elements, appState, rootRef.current)
      : null;
    setVideoQuickActions((previous) => (
      sameVideoQuickActions(previous, nextVideoQuickActions) ? previous : nextVideoQuickActions
    ));

    const nextInteractiveHtmlQuickActions = getSelectedInteractiveHtmlQuickActions(
      elements,
      appState,
      rootRef.current,
    );
    setInteractiveHtmlQuickActions((previous) => (
      sameInteractiveHtmlQuickActions(previous, nextInteractiveHtmlQuickActions)
        ? previous
        : nextInteractiveHtmlQuickActions
    ));

    const selectedInteractive = nextInteractiveHtmlQuickActions
      ? elementsById.get(nextInteractiveHtmlQuickActions.elementId) ?? null
      : null;
    const selectedInteractiveCover = selectedInteractive ? getImageCover(elements, selectedInteractive.id) : null;

    const nextVideoCoverFrame = selectedVideo && selectedVideoCover
      ? getImageCoverFrame(selectedVideo, selectedVideoCover, appState, rootRef.current)
      : null;
    const nextInteractiveCoverFrame = selectedInteractive && selectedInteractiveCover
      ? getImageCoverFrame(selectedInteractive, selectedInteractiveCover, appState, rootRef.current)
      : null;
    const nextCanvasObjectCoverFrame = plainCanvasCoverTarget && plainCanvasCover
      ? getImageCoverFrame(plainCanvasCoverTarget, plainCanvasCover, appState, rootRef.current)
      : null;
    selectedMaterialCoverFrame.current = nextVideoCoverFrame ?? nextInteractiveCoverFrame ?? nextCanvasObjectCoverFrame;
    syncImageActions(elements, appState);

    syncCropFrame(elementsById, appState);

    if (focusedElementIds.current.length > 0) {
      syncFocusedElements(focusedElementIds.current, elementsById, appState);
    }

    const canUpdateImageGroups = appState.activeTool.type !== "eraser"
      && !textBoxTransformActive.current
      && !appState.newElement
      && !inkPreviewId.current
      && !appState.editingTextElement
      && !appState.selectedElementsAreBeingDragged
      && !appState.isResizing
      && !appState.isRotating
      && !appState.isCropping
      && !appState.croppingElementId
      && !selectingCropImageId;
    if (api && canUpdateImageGroups && !isCoverDragging() && !isCoveredMaterialMoving() && !imageCoverRepairScheduled.current) {
      const materialPreview = constrainImageCoversToImages(elements);
      const preview = reconcileCanvasCoverContours(materialPreview.elements);
      if (materialPreview.changed || preview.changed) {
        imageCoverRepairScheduled.current = true;
        queueMicrotask(() => {
          imageCoverRepairScheduled.current = false;
          const constrained = constrainImageCoversToImages(api.getSceneElements());
          const repaired = reconcileCanvasCoverContours(constrained.elements);
          if (!constrained.changed && !repaired.changed) return;
          api.updateScene({
            elements: repaired.elements,
            captureUpdate: CaptureUpdateAction.NEVER,
          });
        });
      }
    }
    if (
      api
      && canUpdateImageGroups
      && !imageGroupUpdateScheduled.current
      && (hasNewImage || pendingNewAnnotationIds.current.size > 0)
    ) {
      const annotationIds = new Set(pendingNewAnnotationIds.current);
      const scrollOffsets = new Map(interactiveHtmlScrollOffsets.current);
      const preview = attachNewAnnotationsToCanvasTargets(elements, annotationIds, scrollOffsets);
      if (preview.changed) {
        pendingNewAnnotationIds.current.clear();
        imageGroupUpdateScheduled.current = true;
        queueMicrotask(() => {
          imageGroupUpdateScheduled.current = false;
          const updated = attachNewAnnotationsToCanvasTargets(api.getSceneElements(), annotationIds, scrollOffsets);
          if (!updated.changed) return;
          api.updateScene({
            elements: updated.elements,
            captureUpdate: CaptureUpdateAction.NEVER,
          });
        });
      } else if (annotationIds.size > 0) {
        pendingNewAnnotationIds.current.clear();
      }
    }
    if (api && oneShotCreation.completed) {
      const completed = oneShotCreation.completed;
      queueMicrotask(() => {
        const currentElement = api.getSceneElements().find((element) => (
          element.id === completed.elementId && !element.isDeleted
        ));
        if (!currentElement) return;

        const editingGroupId = getCanvasAnnotationEditingGroupId(currentElement);
        api.setActiveTool({ type: "selection" });
        api.updateScene({
          appState: {
            editingGroupId,
            editingTextElement: null,
            selectedElementIds: { [currentElement.id]: true },
            selectedGroupIds: {},
            selectedLinearElement: null,
          },
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        onToolChangeRef.current("selection");
      });
    }
  }, [activeTool, api, getCropImageId, getMovingAnnotationId, isCoverDragging, isCoveredMaterialMoving, syncCropFrame, syncFocusedElements, syncImageActions, getStoredStates, replaceStoredStates, materialShadows, onMaterialUsageChange, onToolChange, onZoomChange, persistLatestSnapshot, withoutInkPreview]);

  const updateMarkerEraserHit = useCallback((event: ReactPointerEvent<HTMLDivElement>, phase: "down" | "move" | "up") => {
    if (!api || api.getAppState().activeTool.type !== "eraser") {
      markerEraserPointer.current = null;
      return;
    }
    const state = api.getAppState();
    const point = viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, state);
    const previous = phase !== "down" && markerEraserPointer.current?.id === event.pointerId
      ? markerEraserPointer.current.point : point;
    const gated = gateMarkerEraserHits(api.getSceneElements(), point, 4 / state.zoom.value, previous);
    if (gated.changed) api.updateScene({ elements: gated.elements, captureUpdate: CaptureUpdateAction.NEVER });
    markerEraserPointer.current = phase === "up" || !event.buttons ? null : { id: event.pointerId, point };
  }, [api]);

  const handleCanvasPointerMoveCapture = useCallback((event?: ReactPointerEvent<HTMLDivElement>) => {
    if (!api) return;
    if (isCoverDragging()) return;
    if (event?.target instanceof Element && event.target.closest(".image-quick-action, .image-crop-mode-menu, .image-crop-selection-frame")) return;
    const appState = api.getAppState();
    const image = event && (appState.activeTool.type === "selection" || appState.activeTool.type === "hand")
      ? findTopmostImageAtPoint(sceneImages.current, viewportCoordsToSceneCoords(event, appState)) : null;
    if (hoveredImageId.current === (image?.id ?? null)) return;
    hoveredImageId.current = image?.id ?? null;
    syncImageActions(api.getSceneElements(), appState);
  }, [api, isCoverDragging, syncImageActions]);

  const setFocusedElements = useCallback((elementIds: readonly ExcalidrawElement["id"][]) => {
    if (!api) return;
    const uniqueIds = [...new Set(elementIds)];
    const elementsById = new Map(api.getSceneElements().map((element) => [element.id, element]));
    syncFocusedElements(uniqueIds, elementsById, api.getAppState());
  }, [api, syncFocusedElements]);

  const focusViewportRef = useRef(getFocusViewport);
  focusViewportRef.current = getFocusViewport;
  const reportedMaterialFocus = useRef<CanvasMaterialUsage | null>(null);
  useEffect(() => {
    const ids = new Set(elementFocusFrames.map(frame => frame.elementId));
    const usage = canvasMaterialUsageFromElements(api?.getSceneElements().filter(element => ids.has(element.id)) ?? []);
    if (!reportedMaterialFocus.current || !sameCanvasMaterialUsage(reportedMaterialFocus.current, usage)) {
      reportedMaterialFocus.current = usage;
      onMaterialFocusChange?.(usage);
    }
  }, [api, elementFocusFrames, onMaterialFocusChange]);

  const focusMaterial = useCallback((elementId: ExcalidrawElement["id"]) => {
    if (!api) return;
    // Keyboard/browser focus may have scrolled the shell without resizing it.
    // Re-measure before sharing one geometry between the camera and spotlight.
    flushSync(() => api.refresh());
    const target = api.getSceneElements().find(element => element.id === elementId && !element.isDeleted);
    if (!target) return;
    api.setActiveTool({ type: "selection" });
    api.updateScene({ appState: { selectedElementIds: { [target.id]: true }, selectedGroupIds: {}, editingGroupId: null, selectedLinearElement: null, croppingElementId: null }, captureUpdate: CaptureUpdateAction.NEVER });
    onToolChangeRef.current("selection");
    setFocusedElements([target.id]);
    centerCameraOnMaterial(api, target, focusViewportRef.current?.());
  }, [api, setFocusedElements]);

  const toggleMaterialFocus = useCallback((elementId: string) => {
    if (focusedElementIds.current.length === 1 && focusedElementIds.current[0] === elementId) clearImageFocus();
    else focusMaterial(elementId);
  }, [clearImageFocus, focusMaterial]);

  const {
    imagePrintError, printingImageId, printingInteractiveHtmlId, printImage, printInteractiveHtml,
  } = useCanvasMaterialPrint(api);

  useEffect(() => {
    if (!canvasActionError) return;
    const timer = window.setTimeout(() => setCanvasActionError(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [canvasActionError]);

  const handleCanvasPointerDownCapture = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (!api || (event.target instanceof Element && event.target.closest(".text-box-selection, .html-page-selection, .interactive-html-canvas-frame__floating-controls, input, textarea, [contenteditable='true']"))) return;
    if (startInkStroke(event, spacePanReadyRef.current)) return;
    const targetsInteractiveCanvas = event.target instanceof HTMLCanvasElement
      && event.target.classList.contains("interactive");
    if (
      event.button === 0
      && targetsInteractiveCanvas
      && (activeTool === "hand" || spacePanReadyRef.current)
    ) {
      setPanCursorDragging(true);
    }
    if (targetsInteractiveCanvas && event.button === 0 && !spacePanReadyRef.current
      && !event.altKey && !event.ctrlKey && !event.metaKey
      && activeTool === "text" && api.getAppState().activeTool.type === "text"
      && !api.getAppState().editingTextElement) {
      const state = api.getAppState();
      const point = viewportCoordsToSceneCoords({clientX: event.clientX, clientY: event.clientY}, state);
      const elements = api.getSceneElements();
      const hit = topmostElementAtPoint(elements, point, 0);
      // Reopening an existing text (including a rich-text rendition) retains its formatting.
      if (hit?.type !== "text" && !(hit && richTextImageSourceId(hit))) {
        const material = findTopmostMaterialAnnotationTargetAtPoint(elements, point);
        const background = surfaceBackgroundAtPoint(event.clientX, event.clientY);
        const color = material || isBasicShapeElement(hit)
          ? automaticTextColor(state.currentItemStrokeColor, background)
          : isNeutralTextColor(state.currentItemStrokeColor) ? foregroundColor[theme] : state.currentItemStrokeColor;
        // The native pointer handler creates the text immediately after capture.
        flushSync(() => api.updateScene({appState: {currentItemStrokeColor: color}, captureUpdate: CaptureUpdateAction.NEVER}));
      }
    }
    const targetsImageQuickAction = event.target instanceof Element && event.target.closest(".image-quick-action");
    const targetsImageCoverControl = event.target instanceof Element && event.target.closest(".image-cover-controls");
    const targetsImageCropControl = event.target instanceof Element && event.target.closest(".image-crop-mode-menu, .image-crop-selection-frame");
    const targetsElementContextMenu = event.target instanceof Element && event.target.closest(".canvas-element-context-menu");
    if (targetsElementContextMenu) return;
    if (imageCropMenuImageId && !targetsImageQuickAction && !targetsImageCropControl) closeImageCropMenu();

    const focusAppState = api.getAppState();
    if (focusAppState.croppingElementId) {
      const croppingImage = api.getSceneElements().find((element) => (
        element.id === focusAppState.croppingElementId && element.type === "image" && !element.isDeleted
      ));
      const cropPoint = viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, focusAppState);
      if (!croppingImage || !elementContainsPoint(croppingImage, cropPoint, 12 / focusAppState.zoom.value)) {
        api.updateScene({
          appState: { croppingElementId: null },
          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
        });
      }
      return;
    }
    const rootBounds = rootRef.current?.getBoundingClientRect();
    if (
      imageControls
      && rootBounds
      && event.button === 0
      && activeTool === "selection"
      && focusAppState.activeTool.type === "selection"
      && pointerHitsNativeRotationHandle({
        clientX: event.clientX,
        clientY: event.clientY,
        handleClientX: rootBounds.left + imageControls.rotate.x,
        handleClientY: rootBounds.top + imageControls.rotate.y,
        pointerType: event.pointerType,
      })
    ) {
      startImageRotation(event);
      return;
    }
    const retargetsFocus = shouldRetargetElementFocus(
      focusAppState.activeTool.type,
      spacePanReadyRef.current,
    );
    if (focusedElementIds.current.length > 0 && !targetsImageQuickAction && !targetsImageCoverControl && event.button === 0 && retargetsFocus) {
      const focusPoint = viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, focusAppState);
      const focusTarget = topmostElementAtPoint(api.getSceneElements(), focusPoint, 8 / focusAppState.zoom.value);
      const nextFocusedIds = nextElementFocusIds(focusedElementIds.current, focusTarget?.id ?? null, event.shiftKey);
      if (nextFocusedIds.length === 0) clearImageFocus();
      else setFocusedElements(nextFocusedIds);
    }

    if (
      targetsImageQuickAction
      || targetsImageCoverControl
      || targetsImageCropControl
      || event.button !== 0
      || event.altKey
      || event.ctrlKey
      || event.metaKey
      || event.shiftKey
    ) return;

    const appState = api.getAppState();
    if (activeTool !== "selection" || appState.activeTool.type !== "selection") return;

    const point = viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, appState);
    const elements = api.getSceneElements();
    const target = topmostElementAtPoint(elements, point, 8 / appState.zoom.value);
    if (!target) return;
    if (isImageCoverElement(target)) {
      const imageId = target.customData?.imageId;
      const image = typeof imageId === "string"
        ? elements.find((element) => element.id === imageId)
        : null;
      if (
        image
        && isCoverTarget(image)
        && isImageCoverFull(coverRectForTarget(image, target))
      ) {
        startCoveredMaterialDrag(event, image, target, elements);
        return;
      }
    }
    const selectionIntent = getCanvasAnnotationSelectionIntent(target);
    const independentAnnotation = !selectionIntent && isIndependentMaterialAnnotation(target)
      && target.groupIds.length === 0 && !target.locked
      && (Object.values(appState.selectedElementIds).filter(Boolean).length <= 1 || !appState.selectedElementIds[target.id]);
    if (!selectionIntent && !independentAnnotation) return;

    if (selectionIntent && preservesIndependentImageAnnotationMultiSelection(
      target.id,
      selectionIntent.groupId,
      appState.editingGroupId,
      appState.selectedElementIds,
      appState.selectedGroupIds,
      elements,
    )) return;

    if (selectionIntent?.mode === "annotation" || independentAnnotation) {
      const groupId = selectionIntent?.groupId ?? null;
      if (target.locked) return;
      rootRef.current?.querySelector<HTMLElement>(".excalidraw")?.focus();
      const editingGroupId = getCanvasAnnotationEditingGroupId(target);
      const isIndividuallySelected = appState.editingGroupId === editingGroupId
        && appState.selectedElementIds[target.id]
        && (!groupId || !appState.selectedGroupIds[groupId]);
      if (isIndividuallySelected) {
        const textContainer = target.type === "text" && target.containerId
          ? elements.find((element) => element.id === target.containerId) ?? null
          : null;
        const preservesNativeClick = Boolean(existingTextSelectionTarget(target, textContainer, elements));
        if (!preservesNativeClick) event.preventDefault();
        // Keep the gesture in the parent document while crossing an HTML iframe.
        event.currentTarget.setPointerCapture(event.pointerId);
        event.stopPropagation();
        beginAnnotationMove(event, target, point, { preservesNativeClick });
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      beginAnnotationMove(event, target, point);
      api.updateScene({
        appState: {
          editingGroupId,
          selectedElementIds: { [target.id]: true },
          selectedGroupIds: {},
          selectedLinearElement: null,
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      return;
    }

    if (!selectionIntent || appState.editingGroupId !== selectionIntent.groupId) return;
    const selectedElementIds: Record<string, true> = Object.fromEntries(api.getSceneElements()
      .filter((element) => !element.isDeleted && element.groupIds.includes(selectionIntent.groupId))
      .map((element) => [element.id, true as const]));
    api.updateScene({
      appState: {
        editingGroupId: null,
        selectedElementIds,
        selectedGroupIds: { [selectionIntent.groupId]: true },
        selectedLinearElement: null,
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, [activeTool, api, clearImageFocus, beginAnnotationMove, closeImageCropMenu, imageControls, imageCropMenuImageId, setFocusedElements, startCoveredMaterialDrag, startImageRotation, startInkStroke, resolvedCanvasBackgroundColor, theme, surfaceBackgroundAtPoint]);

  const deleteSelection = useCallback(() => {
    dispatchCanvasKeyboardCommand(rootRef.current, { code: "Delete", key: "Delete" });
  }, []);
  const { contextMenu, openElementContextMenu, closeElementContextMenu, handleProjectedMediaContextMenu } =
    useCanvasElementContextMenu(api, lessonId, clearImageFocus, onToolChange, setCanvasActionError, deleteSelection);

  const handleCanvasContextMenu = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    if (!api) return;
    if (event.target instanceof Element && event.target.closest("button, input, textarea, .context-formatting-toolbar, .image-cover-controls, .image-crop-selection-frame")) return;

    event.preventDefault();
    event.stopPropagation();
    const appState = api.getAppState();
    const elements = api.getSceneElements();
    const projectedId = event.target instanceof Element
      ? event.target.closest("[data-canvas-context-target]")?.getAttribute("data-canvas-context-target")
      : null;
    const target = projectedId
      ? elements.find(element => element.id === projectedId && !element.isDeleted)
      : topmostElementAtPoint(elements, viewportCoordsToSceneCoords(event, appState), 8 / appState.zoom.value);
    if (!target) {
      closeElementContextMenu();
      return;
    }
    openElementContextMenu(event, target);
  }, [api, closeElementContextMenu, openElementContextMenu]);

  const startProjectedAnnotationMove = useCallback((event: ReactPointerEvent<SVGElement>, elementId: string) => {
    if (!api || activeTool !== "selection" || (event.pointerType === "mouse" && event.button !== 0)) return;
    const elements = api.getSceneElements();
    const target = elements.find((element) => element.id === elementId && !element.isDeleted);
    if (!target || target.locked) return;
    const selectionIntent = resolveAnnotationSelectionIntent(target, elements);
    if (selectionIntent?.mode !== "annotation") return;
    const {groupId} = selectionIntent;
    const state = api.getAppState();
    if (preservesIndependentImageAnnotationMultiSelection(
      target.id, groupId, state.editingGroupId, state.selectedElementIds, state.selectedGroupIds, elements,
    )) {
      event.preventDefault();
      startProjectedMediaMove(event, target.id);
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    rootRef.current?.querySelector<HTMLElement>(".excalidraw")?.focus();
    clearImageFocus();
    api.setActiveTool({ type: "selection" });
    onToolChange("selection");
    const appState = api.getAppState();
    const editingGroupId = getCanvasAnnotationEditingGroupId(target);
    const isIndividuallySelected = appState.editingGroupId === editingGroupId
      && appState.selectedElementIds[target.id]
      && !appState.selectedGroupIds[groupId];
    const captureTarget = event.currentTarget.ownerSVGElement ?? event.currentTarget;
    captureTarget.setPointerCapture(event.pointerId);
    beginAnnotationMove(event, target, viewportCoordsToSceneCoords(event, appState), { projected: true });
    if (!isIndividuallySelected) {
      api.updateScene({
        appState: {
          editingGroupId,
          selectedElementIds: { [target.id]: true },
          selectedGroupIds: {},
          selectedLinearElement: null,
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    }
  }, [activeTool, api, beginAnnotationMove, clearImageFocus, onToolChange, startProjectedMediaMove]);

  useEffect(() => {
    if (!api) return;
    const routeAnnotationBackspace = (event: KeyboardEvent) => {
      if (
        event.key !== "Backspace"
        || event.defaultPrevented
        || event.altKey
        || event.ctrlKey
        || event.metaKey
        || event.shiftKey
        || (event.target instanceof Element && Boolean(event.target.closest("input, textarea, [contenteditable='true']")))
      ) return;
      const appState = api.getAppState();
      if (appState.editingTextElement) return;
      const selected = api.getSceneElements().filter((element) => appState.selectedElementIds[element.id]);
      if (selected.length !== 1) return;
      const selectionIntent = getCanvasAnnotationSelectionIntent(selected[0]);
      if (selectionIntent?.mode !== "annotation" || appState.editingGroupId !== getCanvasAnnotationEditingGroupId(selected[0])) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchCanvasKeyboardCommand(rootRef.current, { code: "Delete", key: "Delete" });
    };
    window.addEventListener("keydown", routeAnnotationBackspace, true);
    return () => window.removeEventListener("keydown", routeAnnotationBackspace, true);
  }, [api]);

  useEffect(() => {
    if (!activeYouTubePlayerId) return;
    const deactivateOutsidePlayer = (event: PointerEvent) => {
      if (
        event.target instanceof Element
        && event.target.closest(`[data-canvas-element-id="${CSS.escape(activeYouTubePlayerId)}"]`)
      ) return;
      setActiveYouTubePlayerId(null);
    };
    const deactivateOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActiveYouTubePlayerId(null);
    };
    window.addEventListener("pointerdown", deactivateOutsidePlayer, true);
    window.addEventListener("keydown", deactivateOnEscape, true);
    return () => {
      window.removeEventListener("pointerdown", deactivateOutsidePlayer, true);
      window.removeEventListener("keydown", deactivateOnEscape, true);
    };
  }, [activeYouTubePlayerId]);

  useEffect(() => {
    const syncZoomModifier = (event: KeyboardEvent) => {
      // App-owned Undo/Redo dispatches a command, not a held physical modifier.
      if (!event.isTrusted) return;
      setProjectedMediaZoomModifierActive(hasCanvasZoomModifier(event));
    };
    const resetZoomModifier = () => setProjectedMediaZoomModifierActive(false);

    window.addEventListener("keydown", syncZoomModifier, true);
    window.addEventListener("keyup", syncZoomModifier, true);
    window.addEventListener("blur", resetZoomModifier);
    return () => {
      window.removeEventListener("keydown", syncZoomModifier, true);
      window.removeEventListener("keyup", syncZoomModifier, true);
      window.removeEventListener("blur", resetZoomModifier);
    };
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const routeProjectedMediaWheel = (event: WheelEvent) => {
      const fixedProjectedMediaTarget = event.target instanceof Element
        && Boolean(event.target.closest(".audio-canvas-player, .local-video-canvas-player, .youtube-canvas-player, .timer-widget"));
      const interactiveHtmlTarget = event.target instanceof Element
        && Boolean(event.target.closest(".interactive-html-canvas-frame"));
      const laserTarget = event.target instanceof Element && Boolean(event.target.closest(".laser-surface"));
      const intent = getProjectedMediaWheelIntent({
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        projectedMediaTarget: fixedProjectedMediaTarget || interactiveHtmlTarget || laserTarget,
      });
      if (!intent || (interactiveHtmlTarget && intent === "pan")) return;

      if (!dispatchWheelToCanvas(root, event)) return;
      event.preventDefault();
      event.stopPropagation();
    };

    root.addEventListener("wheel", routeProjectedMediaWheel, { capture: true, passive: false });
    return () => root.removeEventListener("wheel", routeProjectedMediaWheel, true);
  }, []);

  const routeInteractiveHtmlWheelPan = useCallback((
    message: InteractiveHtmlWheelPanMessage,
    viewportPoint: { x: number; y: number },
  ) => {
    const root = rootRef.current;
    if (!root) return;
    const rootBounds = root.getBoundingClientRect();
    dispatchWheelToCanvas(root, {
      clientX: rootBounds.left + viewportPoint.x,
      clientY: rootBounds.top + viewportPoint.y,
      deltaMode: message.deltaMode,
      deltaX: message.deltaX,
      deltaY: message.deltaY,
      shiftKey: message.shiftKey,
    });
  }, []);

  const rememberInteractiveHtmlScroll = useCallback((
    elementId: ExcalidrawElement["id"],
    offset: InteractiveHtmlScrollOffset,
  ) => {
    interactiveHtmlScrollOffsets.current.set(elementId, offset);
  }, []);

  useEffect(() => {
    const preserveBrowserPlus = (event: KeyboardEvent) => {
      if (shouldPreserveBrowserPlusShortcut(event)) {
        // Stop Excalidraw's global Cmd+] layer action without canceling Chrome's page zoom.
        // Content zoom, when offered, belongs to the embed itself.
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", preserveBrowserPlus, true);
    return () => window.removeEventListener("keydown", preserveBrowserPlus, true);
  }, []);

  const routeInteractiveHtmlZoom = useCallback((
    message: InteractiveHtmlZoomMessage,
    viewportPoint: { x: number; y: number },
  ) => {
    const root = rootRef.current;
    if (!api || !root) return;
    const rootBounds = root.getBoundingClientRect();
    const clientX = rootBounds.left + viewportPoint.x;
    const clientY = rootBounds.top + viewportPoint.y;
    const zoomState = getInteractiveHtmlCanvasZoom(message, { clientX, clientY }, api.getAppState());
    applyCanvasZoom(api, zoomState);
  }, [api]);

  useEffect(() => {
    if(!api)return;
    const nudge=(event:KeyboardEvent)=>{
      const delta=event.key==='ArrowLeft'?{x:-1,y:0}:event.key==='ArrowRight'?{x:1,y:0}
        :event.key==='ArrowUp'?{x:0,y:-1}:event.key==='ArrowDown'?{x:0,y:1}:null;
      if(!delta||event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey
        ||(event.target instanceof Element&&event.target.closest('input,textarea,[contenteditable="true"],button,select'))
        ||!rootRef.current?.contains(event.target as Node))return;
      const state=api.getAppState();
      if(state.activeTool.type!=='selection'||state.editingTextElement||getMovingAnnotationId())return;
      const elements=api.getSceneElements(), selected=elements.filter(e=>!e.isDeleted&&state.selectedElementIds[e.id]);
      const material = selected.find(movesWithMaterialAnnotations);
      if(material&&!material.locked){
        const {members: bundle} = getMaterialMoveSelection(elements, material);
        const ids=new Set(bundle.map(element=>element.id));
        if(!selected.every(element=>ids.has(element.id)))return;
        // Match pointer movement: carrier and bound annotations form one commit.
        // Native arrow previews alone do not create an API history increment.
        const step=event.shiftKey?10:1;
        event.preventDefault();event.stopImmediatePropagation();
        api.updateScene({elements:translateMaterialBundleElements(elements,bundle,delta.x*step,delta.y*step,
          (element,x,y)=>newElementWith(element,{x,y})),captureUpdate:CaptureUpdateAction.IMMEDIATELY});
        return;
      }
      if(selected.length!==1||selected[0].locked||!isIndependentMaterialAnnotation(selected[0])
        ||Object.values(state.selectedGroupIds).some(Boolean))return;
      const original=selected[0],projection=annotationScrollProjection(original,elements,interactiveHtmlScrollOffsets.current);
      const step=event.shiftKey?10:1;
      const moved=newElementWith(original,independentAnnotationMovePatch(original,{x:delta.x*step,y:delta.y*step},projection.translation,projection.currentScrollAnchor));
      const settled=annotationAfterIndependentMove(moved,elements,{x:0,y:0},interactiveHtmlScrollOffsets.current);
      const updated=settled===moved?moved:newElementWith(moved,{x:settled.x,y:settled.y,groupIds:[...settled.groupIds],customData:settled.customData});
      event.preventDefault();event.stopPropagation();
      api.updateScene({elements:elements.map(e=>e.id===original.id?updated:e),
        appState:{editingGroupId:getCanvasAnnotationEditingGroupId(updated),selectedGroupIds:{}},captureUpdate:CaptureUpdateAction.IMMEDIATELY});
    };
    window.addEventListener('keydown',nudge,true);
    return()=>window.removeEventListener('keydown',nudge,true);
  },[api, getMovingAnnotationId]);

  const handleCanvasDoubleClickCapture = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    if (!api || event.button !== 0) return;
    const textarea = event.target instanceof Element
      ? event.target.closest<HTMLTextAreaElement>("textarea.excalidraw-wysiwyg") : null;
    if (textarea) {
      const editing = api.getAppState().editingTextElement;
      if (editing?.type === "text" && !richTextOf(editing)) {
        event.preventDefault();
        event.stopPropagation();
        const range = nativeTextDoubleClickRange(editing, textarea.value, api.getAppState(),
          event.clientX, event.clientY, event.altKey);
        textarea.setSelectionRange(range.start, range.end);
      }
      return;
    }
    if (event.target instanceof Element && event.target.closest("button, input")) return;
    const appState = api.getAppState();
    const isLaserMode = Boolean(laserControls?.active && event.target instanceof Element && event.target.closest(".laser-surface"));
    const isHandMode = !isLaserMode && activeTool === "hand" && appState.activeTool.type === "hand";
    const isSelectionMode = !isLaserMode && activeTool === "selection" && appState.activeTool.type === "selection";
    if (!isHandMode && !isSelectionMode && !isLaserMode) return;

    const point = viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, appState);
    const elements = api.getSceneElements();
    const hitNote=document.elementsFromPoint(event.clientX,event.clientY).find(node=>node.hasAttribute("data-canvas-text-note"));
    const note=hitNote && elements.find(element=>element.id===hitNote.getAttribute("data-canvas-text-note"));
    const hitTarget = topmostElementAtPoint(elements, point, 8 / appState.zoom.value);
    const richSourceId = hitTarget ? richTextImageSourceId(hitTarget) : null;
    const target = richSourceId
      ? elements.find((element) => element.id === richSourceId) ?? hitTarget
      : hitTarget?.type === "image"
      ? editableShapeAboveImageAtPoint(elements, hitTarget.id, point) ?? hitTarget
      : hitTarget;
    const action = resolveCanvasDoubleClick(isLaserMode ? "laser" : isHandMode ? "hand" : "selection",
      target, note?.type === "text" ? note : null, elements);
    if (action.kind === "edit-note") {
      event.preventDefault();
      event.stopPropagation();
      setNoteError(null);
      setNoteDraft(action.text);
      return;
    }
    const clickedText = action.kind === "edit-text" || action.kind === "native-edit" ? action.text : null;
    pendingTextDoubleClick.current = clickedText
      ? { textId: clickedText.id, clientX: event.clientX, clientY: event.clientY, altKey: event.altKey } : null;
    if (pendingTextDoubleClick.current) {
      window.requestAnimationFrame(() => setRichEditorSelectionRevision(revision => revision + 1));
    }

    if (action.kind === "hand") {
      event.preventDefault();
      event.stopPropagation();
      clearImageFocus();
      api.setActiveTool({ type: "hand" });
      api.updateScene({
        appState: {
          editingGroupId: null,
          selectedElementIds: {},
          selectedGroupIds: {},
          selectedLinearElement: null,
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      onToolChange("hand");
      return;
    }

    if (isHandMode && (action.kind === "edit-text" || action.kind === "native-edit")) {
      clearImageFocus();
      api.setActiveTool({ type: "selection" });
      onToolChange("selection");
    }

    if (action.kind === "edit-text") {
      // Projected annotations and grouped shapes do not deliver a native canvas
      // double click. Open the same editor as the existing Text action.
      event.preventDefault();
      event.stopPropagation();
      api.updateScene({
        appState: {
          editingGroupId: getCanvasAnnotationEditingGroupId(action.text),
          selectedElementIds: { [action.text.id]: true },
          selectedGroupIds: {},
          selectedLinearElement: null,
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      window.requestAnimationFrame(() => dispatchCanvasKeyboardCommand(rootRef.current, { code: "Enter", key: "Enter" }));
      return;
    }

    if (action.kind === "block") {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (action.kind === "native-edit") {
      if (isBasicShapeElement(target)) {
        const boundTextId = target.boundElements?.find((binding) => binding.type === "text")?.id;
        const boundText = boundTextId
          ? elements.find((element) => element.id === boundTextId && element.type === "text")
          : null;
        if (!boundText || boundText.strokeColor.toLowerCase() === getShapeColor(target).toLowerCase()) {
          const strokeColor = shapeTextColor(
            getShapeFillMode(target),
            getShapeColor(target),
            resolvedCanvasBackgroundColor,
          );
          pendingBoundTextColor.current = {
            containerId: target.id,
            elementId: boundText?.id ?? null,
            strokeColor,
          };
          api.updateScene({
            appState: { currentItemStrokeColor: strokeColor },
            captureUpdate: CaptureUpdateAction.NEVER,
          });
        }
      }
      if (target?.type === "text" && target.containerId) {
        const container = elements.find((element) => element.id === target.containerId);
        if (isBasicShapeElement(container) && target.strokeColor.toLowerCase() === getShapeColor(container).toLowerCase()) {
          const strokeColor = shapeTextColor(
            getShapeFillMode(container),
            getShapeColor(container),
            resolvedCanvasBackgroundColor,
          );
          pendingBoundTextColor.current = {
            containerId: target.containerId,
            elementId: target.id,
            strokeColor,
          };
          api.updateScene({
            appState: { currentItemStrokeColor: strokeColor },
            captureUpdate: CaptureUpdateAction.NEVER,
          });
        }
      }
      return;
    }
    if (action.kind !== "select") return;

    event.preventDefault();
    event.stopPropagation();
    if (isLaserMode) laserControls?.cancel();
    clearImageFocus();
    const groupId = action.target.groupIds.at(-1);
    const groupElements = groupId
      ? elements.filter((element) => !element.isDeleted && element.groupIds.includes(groupId))
      : [action.target];
    const selectsGroup = Boolean(groupId && groupElements.length > 1);
    const selectedElements = selectsGroup ? groupElements : [action.target];
    api.setActiveTool({ type: "selection" });
    api.updateScene({
      appState: {
        editingGroupId: null,
        selectedElementIds: Object.fromEntries(selectedElements.map((element) => [element.id, true])),
        selectedGroupIds: selectsGroup && groupId ? { [groupId]: true } : {},
        selectedLinearElement: null,
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    onToolChange("selection");
  }, [activeTool, api, clearImageFocus, onToolChange, resolvedCanvasBackgroundColor, laserControls]);

  const openCanvasLink = useCallback((link: string) => {
    setCanvasActionError(null);
    void openExternalWebUrl(link).catch(() => {
      setCanvasActionError("Link konnte nicht geöffnet werden.");
    });
  }, []);

  const handleCanvasClickCapture = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    if (!api || event.button !== 0 || event.detail !== 1) return;
    if (event.target instanceof Element && event.target.closest("button, input, textarea")) return;

    const appState = api.getAppState();
    if (activeTool !== "hand" || appState.activeTool.type !== "hand") return;

    const point = viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, appState);
    const elements = api.getSceneElements();
    const target = topmostElementAtPoint(elements, point, 8 / appState.zoom.value);
    if (!target) return;
    const textContainer = target.type === "text" && target.containerId
      ? elements.find((element) => element.id === target.containerId) ?? null
      : null;
    const link = target.link ?? textContainer?.link;
    if (link) {
      event.preventDefault();
      event.stopPropagation();
      openCanvasLink(link);
      return;
    }
    const selectionTarget = existingTextSelectionTarget(target, textContainer, elements);
    if (!selectionTarget) return;
    clearImageFocus();
    api.setActiveTool({ type: "selection" });
    api.updateScene({
      appState: {
        editingGroupId: null,
        selectedElementIds: { [selectionTarget.id]: true },
        selectedGroupIds: {},
        selectedLinearElement: null,
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    onToolChange("selection");
  }, [activeTool, api, clearImageFocus, onToolChange, openCanvasLink]);

  const handleCanvasLinkOpen: NonNullable<ExcalidrawProps["onLinkOpen"]> = useCallback((element, event) => {
    event.preventDefault();
    if (!element.link) return;
    openCanvasLink(element.link);
  }, [openCanvasLink]);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || !focusedElementIds.current.length) return;
      if (event.target instanceof Element && event.target.closest(
        "input, textarea, [contenteditable='true'], form, dialog[open], [role='dialog'][aria-modal='true']",
      )) return;
      clearImageFocus();
    };
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [clearImageFocus]);

  useEffect(() => {
    setTextToolbarPosition(null);
    setTextFormattingExpanded(false);
  }, [textFormattingContext?.elementId]);

  useLayoutEffect(() => {
    if (!editingTextId || !rootRef.current) {
      setTextEditorBounds(null);
      return;
    }
    const root = rootRef.current;
    let resizeObserver: ResizeObserver | null = null;
    const attach = () => {
      const editor = root.querySelector<HTMLTextAreaElement>("textarea.excalidraw-wysiwyg");
      if (!editor) return;
      mutationObserver.disconnect();
      const measure = () => {
        const { left, top, width, height } = editor.getBoundingClientRect();
        setTextEditorBounds(previous => previous?.elementId === editingTextId && previous.left === left
          && previous.top === top && previous.width === width && previous.height === height
          ? previous : { elementId: editingTextId, left, top, width, height });
      };
      resizeObserver = new ResizeObserver(measure);
      resizeObserver.observe(editor);
      resizeObserver.observe(root);
      measure();
    };
    const mutationObserver = new MutationObserver(attach);
    mutationObserver.observe(root, { childList: true, subtree: true });
    attach();
    return () => { mutationObserver.disconnect(); resizeObserver?.disconnect(); };
  }, [editingTextId, textFormattingContext?.x, textFormattingContext?.y]);

  const editActiveText = useCallback(() => {
    if (!api || !textFormattingContext) return;
    if (api.getAppState().editingTextElement?.id === textFormattingContext.elementId) {
      keepTextEditorFocused();
      return;
    }
    dispatchCanvasKeyboardCommand(rootRef.current, { code: "Enter", key: "Enter" });
  }, [api, keepTextEditorFocused, textFormattingContext]);

  const toggleTextFormatting = useCallback(() => {
    setTextFormattingExpanded(expanded => !expanded);
    keepTextEditorFocused();
  }, [keepTextEditorFocused]);

  const toolCommands = useMemo(() => api ? createCanvasToolCommands(api, finishInkBeforeToolChange) : null, [api, finishInkBeforeToolChange]);

  const initialScene = useMemo<CanvasPort["initialScene"] | null>(() => {
    if (!api) return null;
    const ready = () => initialDataLoaded.current && !api.getAppState().isLoading;
    return {
      get ready() { return ready(); },
      waitUntilReady(timeoutMs) {
        if (!api.getAppState().isLoading) return Promise.resolve(ready());
        return new Promise(resolve => {
          // Excalidraw emits onChange after it applies initialData and clears isLoading.
          const finish = (loaded: boolean) => {
            unsubscribe();
            window.clearTimeout(timeout);
            resolve(loaded);
          };
          const unsubscribe = api.onChange(() => finish(ready()));
          const timeout = window.setTimeout(() => finish(false), timeoutMs);
        });
      },
    };
  }, [api]);

  const port = useMemo<CanvasPort | null>(() => {
    if (!api || !toolCommands || !initialScene) return null;

    const readCurrentSnapshot = (state = api.getAppState()): StoredCanvasSnapshot => {
      const html = getStoredStates();
      return {
        schemaVersion: 1,
        elements: withoutInkPreview(api.getSceneElementsIncludingDeleted()),
        clips: clipsRef.current,
        interactiveHtmlStates: Object.keys(html).length ? html : undefined,
        viewport: { scrollX: state.scrollX, scrollY: state.scrollY, zoom: state.zoom },
      };
    };
    const flushPersistence = async () => {
      if (persistenceTimer.current !== null) { window.clearTimeout(persistenceTimer.current); persistenceTimer.current = null; }
      const state = api.getAppState();
      if (state.isLoading) throw new Error(t("Canvas ist noch nicht geladen."));
      const snapshot = readCurrentSnapshot(state);
      latestSnapshot.current = snapshot;
      snapshotSceneVersion.current = getSceneVersion(snapshot.elements);
      await saveCanvasSnapshot(lessonId, snapshot);
      await flushFileCanvasSnapshot(lessonId);
    };
    const agent = createCanvasAgent({api, theme, flush:flushPersistence,
      onSelectionTool: () => {
        toolCommands.adoptSelection();
        clearImageFocus();
        onToolChangeRef.current("selection");
      },
      revealCreated:elements=>{
        const root=rootRef.current;
        if(!root || window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
        const [x,y,right,bottom]=getCommonBounds(elements);
        const state=api.getAppState(),rect=root.getBoundingClientRect();
        const a=sceneCoordsToViewportCoords({sceneX:x,sceneY:y},state);
        const b=sceneCoordsToViewportCoords({sceneX:right,sceneY:bottom},state);
        const mark=document.createElement('div');
        mark.className='agent-placement-outline';
        mark.setAttribute('aria-hidden','true');
        Object.assign(mark.style,{left:a.x-rect.left-5+'px',top:a.y-rect.top-5+'px',width:b.x-a.x+10+'px',height:b.y-a.y+10+'px'});
        root.appendChild(mark);
        const clear=()=>mark.remove();
        mark.animate([{opacity:0},{opacity:.8,offset:.25},{opacity:0}],{duration:560}).finished.then(clear,clear);
      },
      persistence:() => ({...fileCanvasSaveStatus(lessonId),pending:fileCanvasSaveStatus(lessonId).pending || persistenceTimer.current !== null}),
      active:() => agentActive.current && committedAgentPort.current === port,
      busy:() => { const state=api.getAppState(); return Boolean(state.isLoading || state.editingTextElement || state.newElement
        || state.selectedElementsAreBeingDragged || state.selectionElement || state.isResizing || state.isRotating || inkPreviewId.current
        || (state.activeTool.type === "eraser" && state.cursorButton === "down")
        || pageTransformActive.current || textBoxTransformActive.current || isCoverDragging() || isCoveredMaterialMoving()
        || isImageRotating() || isTextMoving() || isProjectedMediaMoving() || getMovingAnnotationId()
        || isCropDragging() || rootRef.current?.querySelector("textarea:focus, input:focus, [contenteditable=true]:focus")); },
      getClips:() => clipsRef.current, getHtmlState:getAgentStates, commitHtml, canSwapHtml, confirmHtmlLoss, canReplaceHtml,
      commitClips:next => {if(!agentClipCommit.current)throw new Error(t("Clipsteuerung noch nicht bereit.")); agentClipCommit.current(next);},
      buildMaterial:(material:AgentMaterial,x,y) => {
        switch(material.kind){
          case 'audio':return [createAudioElement(material.asset,x,y)];
          case 'video':return [createVideoElement(material.asset,x,y)];
          case 'youtube':return [createYouTubeElement(material.asset,x,y)];
          case 'link':return [...createCanvasLinkElements(material.asset,x,y,theme)];
          case 'images':return createImageElements(material.assets,x,y);
          case 'interactive':{const a=material.asset;const size=interactiveHtmlMaterialSize(a);return [createInteractiveHtmlElement(a,x,y,size)];}
        }
      },
      saveMaterials:async materials => {
        const files:BinaryFileData[]=materials.flatMap(m=>m.kind==='images'?canvasImageFiles(m.assets):[]);
        if(files.length){await saveCanvasFiles(lessonId,files);api.addFiles(files);}
      },
    });
    return {
      previewAgentMaterials:items=>previewAgentMaterials(api,rootRef.current,items),
      inspectAgentCanvas:agent.inspect,
      agentCanvasCrop(elementId) {
        const root = rootRef.current;
        if (!root || root.closest("[inert]")) throw new Error("Die sichtbare Tafel ist nicht verfügbar. Öffne die Lehreransicht.");
        const bounds = root.getBoundingClientRect();
        let {left, top, right, bottom} = bounds;
        const scene = agent.inspect();
        const state = api.getAppState();
        function objectBounds(object: typeof scene.objects[number]) {
          const frame = root?.querySelector(`[data-canvas-element-id="${CSS.escape(object.id)}"]`);
          if (frame) return frame.getBoundingClientRect();
          const {x, y, width, height, angle} = object;
          const halfWidth = (width * Math.abs(Math.cos(angle)) + height * Math.abs(Math.sin(angle))) / 2;
          const halfHeight = (width * Math.abs(Math.sin(angle)) + height * Math.abs(Math.cos(angle))) / 2;
          const first = sceneCoordsToViewportCoords({sceneX: x + width / 2 - halfWidth, sceneY: y + height / 2 - halfHeight}, state);
          const last = sceneCoordsToViewportCoords({sceneX: x + width / 2 + halfWidth, sceneY: y + height / 2 + halfHeight}, state);
          return new DOMRect(first.x, first.y, last.x - first.x, last.y - first.y);
        }
        if (elementId) {
          const object = scene.objects.find(item => item.id === elementId);
          if (!object || (!object.materialPath && !["image", "interactive", "video", "audio", "youtube", "pdf"].includes(object.type))) {
            throw new Error("Wähle die ID eines sichtbaren Materialobjekts.");
          }
          const detail = objectBounds(object);
          left = Math.max(left, detail.left);
          top = Math.max(top, detail.top);
          right = Math.min(right, detail.right);
          bottom = Math.min(bottom, detail.bottom);
        }
        left = Math.ceil(Math.max(left, 0));
        top = Math.ceil(Math.max(top, 0));
        right = Math.floor(Math.min(right, window.innerWidth));
        bottom = Math.floor(Math.min(bottom, window.innerHeight));
        if (right <= left || bottom <= top) throw new Error("Das Material liegt außerhalb der sichtbaren Tafel.");
        const intersects = (rect: DOMRect) => rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top;
        const materialPaths = [...new Set(scene.objects.flatMap(object =>
          object.materialPath && intersects(objectBounds(object)) ? [object.materialPath] : []))].sort();
        // Only ordinary local material frames are covered by the canvas grant.
        const persistent = [...root.querySelectorAll('iframe')].every(frame => {
          if (!intersects(frame.getBoundingClientRect())) return true;
          const url = new URL(frame.src, window.location.href);
          return url.origin === window.location.origin &&
            (/^\/api\/archive\/lessons\/[^/]+\/materials\/interactive\/[^/]+\/.+/.test(url.pathname) ||
              /^\/__material\/[a-f0-9]{64}\/[^/]+\/[^/]+\/.+/.test(url.pathname)) &&
            frame.classList.contains('interactive-html-canvas-frame__content') &&
            frame.getAttribute('sandbox') === 'allow-scripts';
        });
        return {rect: [left, top, right - left, bottom - top], persistent, materialPaths};
      },
      executeAgentCommand:agent.execute,
      selectTool: toolCommands.selectTool,
      rotateSelection: (direction) => {
        const elements = api.getSceneElements();
        const appState = api.getAppState();
        const explicitlySelectedIds = new Set(Object.keys(appState.selectedElementIds).filter((id) => (
          appState.selectedElementIds[id]
        )));
        if (explicitlySelectedIds.size === 0) return;

        const rotationIds = new Set(explicitlySelectedIds);
        for (const element of elements) {
          if (explicitlySelectedIds.has(element.id)) {
            for (const binding of element.boundElements ?? []) {
              if (binding.type === "text") rotationIds.add(binding.id);
            }
          }
          if (element.type === "text" && element.containerId && explicitlySelectedIds.has(element.containerId)) {
            rotationIds.add(element.id);
          }
        }
        const rotationElements = elements.filter((element) => (
          !element.isDeleted && !element.locked && rotationIds.has(element.id)
        ));
        if (rotationElements.length === 0) return;

        const [minimumX, minimumY, maximumX, maximumY] = getCommonBounds(rotationElements);
        const selectionCenter = {
          x: (minimumX + maximumX) / 2,
          y: (minimumY + maximumY) / 2,
        };
        api.updateScene({
          elements: elements.map((element) => {
            if (!rotationIds.has(element.id) || element.isDeleted || element.locked) return element;
            const centerX = element.x + element.width / 2;
            const centerY = element.y + element.height / 2;
            return newElementWith(element, rotateElementAroundSelectionCenter({
              angle: element.angle,
              center: selectionCenter,
              direction,
              elementCenter: { x: centerX, y: centerY },
              x: element.x,
              y: element.y,
            }));
          }),
          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
        });
      },
      ...canvasMaterialPlacement({
        api, root: rootRef, lessonId, theme, clearFocus: clearImageFocus,
        prepareTimerSound: () => { void timerSound.activate(); },
        onSelectionTool: () => onToolChangeRef.current("selection"),
        onError: setCanvasActionError,
      }),
      applyArchiveMaterialRemovals: async (removals, change) => {
        if (change) acceptMaterialCleanupRevision(lessonId, change);
        if (JSON.stringify(removedArchiveMaterials.current) === JSON.stringify(removals)) return;
        removedArchiveMaterials.current = removals;
        const beforeCleanup = latestSnapshot.current;
        if (!change && beforeCleanup) {
          // A different archive board must still conflict with the live scene's next write.
          const expected = pruneRemovedMaterials({
            ...beforeCleanup, elements: withoutTemporaryEraserState(beforeCleanup.elements),
          }, removals, lessonId);
          await loadFileCanvasSnapshot(lessonId, expected);
        }
        const cleaned = pruneRemovedMaterials({elements: api.getSceneElementsIncludingDeleted(), clips: clipsRef.current,
          interactiveHtmlStates: getStoredStates()}, removals, lessonId);
        for (const clip of clipsRef.current) if (!cleaned.clips.some(next => next.id === clip.id)) archiveRemovalClipControls.current?.removed(clip);
        clipsRef.current = cleaned.clips;
        setClips(cleaned.clips);
        replaceStoredStates(cleaned.interactiveHtmlStates);
        if (latestSnapshot.current) {
          latestSnapshot.current = {
            ...latestSnapshot.current, ...cleaned, elements: withoutInkPreview(cleaned.elements),
          };
        }
        const keptIds = new Set(cleaned.elements.map(element => element.id));
        const appState = api.getAppState();
        api.updateScene({elements: cleaned.elements, appState: {
          selectedElementIds: Object.fromEntries(Object.entries(appState.selectedElementIds).filter(([id]) => keptIds.has(id))),
          editingTextElement: appState.editingTextElement && keptIds.has(appState.editingTextElement.id) ? appState.editingTextElement : null,
        }, captureUpdate: CaptureUpdateAction.NEVER});
        const snapshot = latestSnapshot.current;
        if (snapshot) await saveCanvasSnapshot(lessonId, snapshot);
        await flushFileCanvasSnapshot(lessonId);
      },
      undo: () => dispatchHistoryShortcut(rootRef.current, false),
      redo: () => dispatchHistoryShortcut(rootRef.current, true),
      ...canvasCameraCommands(api, rootRef),
      countArchiveMaterial: (path, legacyFileName) => archiveMaterialElements(api.getSceneElements(), path, legacyFileName).length,
      hasArchiveMaterial: (path, legacyFileName) => archiveMaterialElements(api.getSceneElements(), path, legacyFileName).length > 0,
      focusMaterialElement: id => {
        if (!api.getSceneElements().some(element => element.id === id && !element.isDeleted)) return false;
        focusMaterial(id);
        return true;
      },
      focusArchiveMaterial: (path, legacyFileName) => {
        const target = nextArchiveMaterialElement(archiveMaterialElements(api.getSceneElements(), path, legacyFileName), focusedElementIds.current[0] ?? null);
        if (!target) return false;
        focusMaterial(target.id);
        return true;
      },
      getUnsavedInteractiveHtmlChanges,
      getInkInputState,
      initialScene,
      flushPersistence,
      cacheRecoveryDraft: async () => {
        if (api.getAppState().isLoading || agent.inspect().busy) throw new Error(t("Eine Canvasaktion läuft noch. Bitte danach erneut versuchen."));
        if (persistenceTimer.current !== null) { window.clearTimeout(persistenceTimer.current); persistenceTimer.current = null; }
        const snapshot = readCurrentSnapshot();
        const signature = JSON.stringify(snapshot);
        await cacheCanvasRecoveryDraft(lessonId, snapshot);
        if (!agentActive.current || agent.inspect().busy || signature !== JSON.stringify(readCurrentSnapshot())) {
          throw new Error(t("Der Canvas wurde inzwischen verändert. Bitte erneut versuchen."));
        }
      },
    };
  }, [api, initialScene, focusMaterial, clearImageFocus, isCoverDragging, isCoveredMaterialMoving, isImageRotating, isTextMoving, isProjectedMediaMoving, getMovingAnnotationId, getUnsavedInteractiveHtmlChanges, canReplaceHtml, canSwapHtml, commitHtml, confirmHtmlLoss, getAgentStates, getInkInputState, getStoredStates, replaceStoredStates, lessonId, theme, timerSound, toolCommands, withoutInkPreview]);

  // Publish identity only after commit. StrictMode can evaluate useMemo twice;
  // an abandoned render must never invalidate the port actually used by the host.
  useLayoutEffect(() => {
    committedAgentPort.current = port;
    return () => { if (committedAgentPort.current === port) committedAgentPort.current = null; };
  }, [port]);

  useEffect(() => {
    onPortReady(port);
    return () => onPortReady(null);
  }, [onPortReady, port]);

  useEffect(() => {
    if (!api || !richFontSourcesSeen) return;
    setRichFontRevision(0);
    let cancelled = false;
    const refreshRenditions = () => {
      if (cancelled) return;
      clearRichTextRasterCache();
      richFontsReady.current = true;
      setRichFontRevision(revision => revision + 1);
      const editingId = api.getAppState().editingTextElement?.id;
      const scene = reconcileRichTextScene(api.getSceneElements(), richPreviewPaintedId.current === editingId ? editingId : null);
      applyRichTextScene(api,scene,CaptureUpdateAction.NEVER);
    };
    const onFontsLoaded = (event: Event) => {
      const faces = (event as FontFaceSetLoadEvent).fontfaces;
      if (faces?.some(face => /^(Nunito|Excalifont|Comic Shanns)$/i.test(face.family.replaceAll('"', "")))) refreshRenditions();
    };
    // Excalidraw registers its faces after the lesson scene arrives. Loading
    // before that point silently succeeds with a fallback canvas font.
    void (async () => {
      await new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));
      await document.fonts.ready;
      await Promise.all(["Nunito", "Excalifont", "Comic Shanns"].flatMap(family => [
        document.fonts.load(`28px "${family}"`),
        document.fonts.load(`italic 28px "${family}"`),
      ]));
      await document.fonts.ready;
      refreshRenditions();
      document.fonts.addEventListener("loadingdone", onFontsLoaded);
    })().catch(error => {
      if (!cancelled) setCanvasActionError(error instanceof Error ? error.message : "Schrift konnte nicht geladen werden.");
    });
    return () => {
      cancelled = true;
      richFontsReady.current = false;
      document.fonts.removeEventListener("loadingdone", onFontsLoaded);
    };
  }, [api, richFontSourcesSeen]);

  useEffect(() => {
    if (!api) return;
    const elements = applyThemeInk(api.getSceneElements(), theme);
    const editing = api.getAppState().editingTextElement;
    const nextEditing = editing && elements.find(element => element.id === editing.id);
    api.updateScene({
      elements,
      appState: { viewBackgroundColor: resolvedCanvasBackgroundColor,
        editingTextElement: nextEditing?.type === "text" ? nextEditing as NonDeleted<ExcalidrawTextElement> : editing },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, [api, resolvedCanvasBackgroundColor, theme]);

  useEffect(() => {
    if (!api) {
      setMaterialShadowFrames([]);
      setShapeShadowFrames([]);
      return;
    }
    const appState = api.getAppState();
    const nextFrames = api.getSceneElements().flatMap((element) => {
      if (element.type !== "image" || element.isDeleted || richTextImageSourceId(element)) return [];
      if (!materialShadows && !element.roundness) return [];
      const frame = getImageAppearanceFrame(element, appState, rootRef.current);
      return frame ? [frame] : [];
    });
    setMaterialShadowFrames((previous) => (
      sameImageAppearanceFrames(previous, nextFrames) ? previous : nextFrames
    ));
    const nextShapeFrames = materialShadows ? getShapeShadowFrames(api.getSceneElements(), appState, rootRef.current) : [];
    setShapeShadowFrames(previous => sameShapeShadowFrames(previous, nextShapeFrames) ? previous : nextShapeFrames);
  }, [api, materialShadows]);

  useEffect(() => {
    toolCommands?.syncTool(activeTool, {
      markerColor,
      markerStrokeWidth,
      penColor,
      penStrokeWidth,
      shape: activeShape,
      shapeColor,
      shapeFill,
      theme,
    });
  }, [activeShape, activeTool, markerColor, markerStrokeWidth, penColor, penStrokeWidth, toolCommands, shapeColor, shapeFill, theme]);

  useEffect(() => () => {
    if (persistenceTimer.current !== null) window.clearTimeout(persistenceTimer.current);
    persistLatestSnapshot();
  }, [persistLatestSnapshot]);

  const textToolbarPlacement = textFormattingContext && textFormattingExpanded && api
    ? (() => {
      const elements = api.getSceneElements();
      const text = elements.find(element => element.id === textFormattingContext.elementId);
      const container = text?.type === "text" && text.containerId
        ? elements.find(element => element.id === text.containerId) : null;
      return text ? getContextFormattingPosition(container ?? text, api.getAppState(), rootRef.current, textFormattingToolbarWidth, textFormattingToolbarHeight)
        ?? textFormattingContext : textFormattingContext;
    })()
    : textFormattingContext;
  const textQuickActions = textFormattingContext && api
    ? (() => {
      const elements = api.getSceneElements();
      const text = elements.find(element => element.id === textFormattingContext.elementId);
      if (text?.type !== "text") return null;
      const target = text.containerId ? elements.find(element => element.id === text.containerId) ?? text : text;
      const root = rootRef.current;
      const bounds = root?.getBoundingClientRect();
      const toolbarWidth = bounds ? Math.min(textFormattingToolbarWidth, bounds.width - 20) : textFormattingToolbarWidth;
      const paletteObstacle = textFormattingExpanded && textToolbarPlacement && bounds
        ? (() => {
          const left = textToolbarPosition ? textToolbarPosition.x : textToolbarPlacement.x - toolbarWidth / 2;
          const top = textToolbarPosition ? textToolbarPosition.y : textToolbarPlacement.placement === "above"
            ? textToolbarPlacement.y - textFormattingToolbarHeight : textToolbarPlacement.y;
          return [{ left: left - 8, top: top - 8, right: left + toolbarWidth + 8, bottom: top + textFormattingToolbarHeight + 8 }];
        })()
        : [];
      const mainToolbarBounds = root?.ownerDocument.querySelector<HTMLElement>("nav.toolbar")?.getBoundingClientRect();
      const mainToolbarObstacle = bounds && mainToolbarBounds
        ? [{
          left: mainToolbarBounds.left - bounds.left - 8,
          top: mainToolbarBounds.top - bounds.top - 8,
          right: mainToolbarBounds.right - bounds.left + 8,
          bottom: mainToolbarBounds.bottom - bounds.top + 8,
        }]
        : [];
      return getCanvasCoverQuickAction(target, Boolean(getImageCover(elements, target.id)), api.getAppState(), root, 3,
        [...paletteObstacle, ...mainToolbarObstacle], textEditorBounds);
    })()
    : null;

  return (
    <>
    <CanvasRecoveryDialog resolve={recoveryResolver}/>
    {noteDraft && <TextNoteEditor initial={noteDraft.originalText??noteDraft.text} error={noteError} onClose={()=>setNoteDraft(null)} onSave={value=>{
        if(!api)return;
        const elements=api.getSceneElements(),current=elements.find(e=>e.id===noteDraft.id);
        if(current?.type!=="text"||current.version!==noteDraft.version){setNoteError("Die Textnotiz wurde inzwischen geändert. Bitte Entwurf kopieren und Notiz erneut öffnen.");return;}
        api.updateScene({elements:elements.map(e=>e===current?newElementWith(current,editedTextNote(current,value)):e),captureUpdate:CaptureUpdateAction.IMMEDIATELY});setNoteDraft(null);
      }}/>}
    <div
      className={`canvas-engine${projectedMediaMoveActive ? " is-material-moving" : ""}${textFormattingContext?.containerId ? " is-editing-bound-text" : ""}${editingRichText ? " is-editing-rich-text" : ""}${simpleMarkerSelection ? " is-simple-marker-selection" : ""}${activeTool === "hand" || spacePanReady ? " is-pan-cursor-ready" : ""}${panCursorDragging ? " is-pan-cursor-dragging" : ""}${projectedMediaZoomModifierActive ? " is-projected-media-zooming" : ""}`}
      ref={rootRef}
      onSelectCapture={() => {
        if (!api) return;
        const appState = api.getAppState();
        const editing = appState.editingTextElement;
        if (editing?.type !== "text") return;
        const current = api.getSceneElements().find(element => element.id === editing.id);
        if (current?.type !== "text") return;
        const container = current.containerId ? api.getSceneElements().find(element => element.id === current.containerId) ?? null : null;
        const next = getTextFormattingContext(current, appState, rootRef.current, container);
        setTextFormattingContext(previous => sameTextFormattingContext(previous, next) ? previous : next);
        setRichEditorSelectionRevision(revision => revision + 1);
      }}
      onClickCapture={event => { if (!(event.target instanceof Element && event.target.closest(".document-image-dialog, .clip-layer, .laser-surface, .rich-text-selection-overlay, .timer-widget"))) handleCanvasClickCapture(event); }}
      onContextMenuCapture={event => { if (!(event.target instanceof Element && event.target.closest(".document-image-dialog, .clip-layer, .laser-surface, .rich-text-selection-overlay, .timer-widget"))) handleCanvasContextMenu(event); }}
      onDoubleClickCapture={event => { if (!(event.target instanceof Element && event.target.closest(".document-image-dialog, .clip-layer, .rich-text-selection-overlay, .timer-widget"))) handleCanvasDoubleClickCapture(event); }}
      onPointerDownCapture={event => {
        // Keep a second contact out of both the native canvas and projected hit targets
        // before they can change selection or capture the pointer.
        if (getMovingAnnotationId() || isTextMoving()) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (event.target instanceof Element && event.target.closest(".document-image-dialog, .clip-layer, .laser-surface, .rich-text-selection-overlay, .timer-widget")) return;
        updateMarkerEraserHit(event, "down");
        handleCanvasPointerDownCapture(event);
      }}
      data-page-selection={selectedPageId ? "true" : undefined}
      onPointerMoveCapture={event => { if (!(event.target instanceof Element && event.target.closest(".document-image-dialog, .clip-layer, .laser-surface, .rich-text-selection-overlay, .timer-widget"))) { updateMarkerEraserHit(event, "move"); handleCanvasPointerMoveCapture(event); } }}
      onPointerUpCapture={event => { if (!(event.target instanceof Element && event.target.closest(".document-image-dialog"))) updateMarkerEraserHit(event, "up"); }}
      onPointerCancelCapture={() => { markerEraserPointer.current = null; }}
      onPointerLeave={() => handleCanvasPointerMoveCapture()}
    >
      {api && selectedPageId && <div className="html-page-selection-layer">{interactiveHtmlFrames.filter(frame=>frame.elementId===selectedPageId).map(frame=><HtmlPageSelection key={frame.elementId} api={api} frame={frame} onBusy={active=>{pageTransformActive.current=active;}}/>)}</div>}
      {api && laserControls && <HostPointerOverlay api={api} channel={laserControls.channel} generation={1} enabled local/>}
      {laserControls?.active && <div className="laser-surface" onPointerDown={event=>{event.preventDefault();event.stopPropagation();rootRef.current?.querySelector<HTMLElement>(".excalidraw")?.focus();event.currentTarget.setPointerCapture(event.pointerId);}} onPointerUp={event=>{if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);}} onContextMenu={event=>event.preventDefault()}/>}
      {api && clipControls && <ClipLayer externalCommit={agentClipCommit} api={api} clips={clips} controls={clipControls} onChange={next => {
        clipsRef.current = readClipFrames(next); setClips(clipsRef.current);
        if (latestSnapshot.current) {
          latestSnapshot.current = { ...latestSnapshot.current, clips: clipsRef.current };
          persistLatestSnapshot();
        }
      }}/>}
      <Excalidraw
        autoFocus
        excalidrawAPI={setApi}
        handleKeyboardGlobally
        initialData={initialData}
        langCode={uiLanguageTag()}
        name="Means of transport"
        onChange={handleChange}
        onPaste={data => {
          // The engine reads its tool state immediately after this callback.
          // Commit text defaults before creation, retaining native paste/undo.
          if (api && isExternalTextPaste(data)) flushSync(() => api.updateScene({
            appState: { currentItemStrokeColor: foregroundColor[theme], currentItemOpacity: 100 },
            captureUpdate: CaptureUpdateAction.NEVER,
          }));
          return true;
        }}
        onLinkOpen={handleCanvasLinkOpen}
        theme="light"
        UIOptions={{
          canvasActions: {
            changeViewBackgroundColor: false,
            clearCanvas: false,
            export: false,
            loadScene: false,
            saveAsImage: false,
            saveToActiveFile: false,
            toggleTheme: false,
          },
          tools: { image: false },
        }}
      />
      {api && rootRef.current && <TextBoxSelection api={api} root={rootRef.current} scrollOffsets={interactiveHtmlScrollOffsets.current} onError={setCanvasActionError} panReady={spacePanReady} onBusy={active=>{
        if(textBoxTransformActive.current===active)return;
        textBoxTransformActive.current=active;
        if(!active)queueMicrotask(()=>api.updateScene({appState:{selectedElementIds:{...api.getAppState().selectedElementIds}},captureUpdate:CaptureUpdateAction.NEVER}));
      }}/>}
      {richEditorFrame && rootRef.current && <RichTextSelectionOverlay
        element={richEditorFrame.element}
        appState={richEditorFrame.appState}
        root={rootRef.current}
        selectionRevision={richEditorSelectionRevision}
        initialDoubleClick={pendingTextDoubleClick.current}
        onInitialDoubleClickHandled={() => {
          if (pendingTextDoubleClick.current?.textId === richEditorFrame.element.id) pendingTextDoubleClick.current = null;
        }}
        fontRevision={richFontRevision}
        onPreviewPainted={handleRichPreviewPainted}
        onSelectionChange={() => {
          if (!api || !rootRef.current) return;
          const current = api.getSceneElements().find(element => element.id === richEditorFrame.element.id);
          if (current?.type !== "text") return;
          const container = current.containerId ? api.getSceneElements().find(element => element.id === current.containerId) ?? null : null;
          const next = getTextFormattingContext(current, api.getAppState(), rootRef.current, container);
          setTextFormattingContext(previous => sameTextFormattingContext(previous, next) ? previous : next);
        }}
      />}
      {panCursorDragging && <div className="pan-cursor-guard" aria-hidden="true" />}
      {api && <TimerWidgetLayer api={api} runtime={timerRuntime} onMoveStart={startProjectedMediaMove}
        onShow={materialControls?.active?materialControls.showTimer:undefined}
        onContextMenu={handleProjectedMediaContextMenu} onAction={(id, action, revision) => {
          if ((action.type === 'duration' || action.type === 'sound') && timerRuntime.isConfigurationBusy()) {
            setCanvasActionError("Bearbeitung der Fläche zuerst beenden."); return;
          }
          if (!timerRuntime.apply(id, action, revision)) setCanvasActionError("Der Timer wurde inzwischen geändert.");
        }}/>}
      <CanvasMediaLayers
        audioPlayerFrames={audioPlayerFrames}
        videoPlayerFrames={videoPlayerFrames}
        interactiveHtmlFrames={interactiveHtmlFrames}
        youtubePlayerFrames={youtubePlayerFrames}
        materialShadows={materialShadows}
        materialControls={materialControls}
        activeTool={activeTool}
        spacePanReady={spacePanReady}
        projectedAnnotationDragId={projectedAnnotationDragId}
        activeYouTubePlayerId={activeYouTubePlayerId}
        onActivateYouTube={setActiveYouTubePlayerId}
        onContextMenu={handleProjectedMediaContextMenu}
        onMoveStart={startProjectedMediaMove}
        htmlInteractions={{
          onUnlock: elementId => {
            api?.updateScene({
              elements: api.getSceneElements().map(element =>
                element.id === elementId ? newElementWith(element, { locked: false }) : element),
              captureUpdate: CaptureUpdateAction.IMMEDIATELY,
            });
          },
          onAnnotationPointerDown: startProjectedAnnotationMove,
          onBackgroundPan: routeInteractiveHtmlBackgroundPan,
          onMaterialMove: routeInteractiveHtmlMaterialMove,
          onPanWheel: routeInteractiveHtmlWheelPan,
          onScrollChange: rememberInteractiveHtmlScroll,
          onZoomWheel: routeInteractiveHtmlZoom,
        }}
      />
      <CanvasShadowLayer
        materialShadowFrames={materialShadowFrames}
        shapeShadowFrames={shapeShadowFrames}
        materialShadows={materialShadows}
        theme={theme}
        rootRef={rootRef}
      />
      {coverAnimations}
      <CanvasFocusLayer elementFocusFrames={elementFocusFrames} />
      {projectedMaterialCoverFrames.length > 0 && (
        <div className="projected-material-cover-display-layer" aria-hidden="true">
          {projectedMaterialCoverFrames.map((frame) => (
            <svg
              viewBox={`0 0 ${frame.geometry.width} ${frame.geometry.height}`}
              className="projected-material-cover-display-surface"
              key={`projected-cover-${frame.coverId}`}
              style={{
                height: frame.height,
                left: frame.centerX,
                top: frame.centerY,
                transform: `translate(-50%, -50%) rotate(${frame.angle}rad)`,
                width: frame.width,
              }}
            >
              <path d={coverSweepPath(frame.geometry)} fill="#3e4854"/>
            </svg>
          ))}
        </div>
      )}
      {imageCoverFrame && elementFocusFrames.length === 0 && (
        <ImageCoverControls
          frame={imageCoverFrame}
          selectionActive={activeTool === "selection"}
          onGripDown={startImageCoverDrag}
          onMoveMaterial={startCoveredMaterialDragFromFrame}
        />
      )}
      {textFormattingContext && textFormattingExpanded && textToolbarPlacement && (
        <TextFormattingToolbar
          key={textFormattingContext.elementId}
          rootRef={rootRef}
          context={textFormattingContext}
          placement={textToolbarPlacement}
          position={textToolbarPosition}
          onPositionChange={setTextToolbarPosition}
          formatting={textFormatting}
          movingTextId={movingTextId}
          onMoveText={startActiveTextMove}
        />
      )}
      <ShapeFormattingToolbar
        key={lessonId}
        api={api}
        rootRef={rootRef}
        context={shapeFormattingContext}
        onShapeColorChange={onShapeColorChange}
        onShapeFillChange={onShapeFillChange}
        onToggleCover={toggleCanvasCover}
      />
      {contextMenu}
      {rotationPreview}
      {cropFrame}
      {imagePrintError && (
        <div className="image-print-error" role="alert">
          {t(imagePrintError)}
        </div>
      )}
      {canvasActionError && (
        <div className="image-print-error" role="alert">
          {t(canvasActionError)}
        </div>
      )}
      {(printingImageId || printingInteractiveHtmlId) && (
        <div className="image-print-status" role="status" aria-live="polite">
          <LoaderCircle className="image-print-spinner" aria-hidden="true" strokeWidth={2}/>
          <span>{t("Druck wird geöffnet")}</span>
        </div>
      )}
      {textQuickActions?.edit && textQuickActions.format && textFormattingContext && (
        <div className="image-quick-actions text-quick-actions" aria-label={t("Textaktionen")}>
          <button
            className="image-quick-action"
            type="button"
            aria-label={t("Text bearbeiten")}
            title={t("Text bearbeiten")}
            style={{ left: textQuickActions.edit.x, top: textQuickActions.edit.y }}
            onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
            onClick={editActiveText}
          >
            <TextCursorInput aria-hidden="true" strokeWidth={1.9}/>
          </button>
          <button
            className="image-quick-action text-formatting-toggle"
            type="button"
            aria-label={textFormattingExpanded ? t("Textgestaltung schließen") : t("Textgestaltung öffnen")}
            aria-expanded={textFormattingExpanded}
            title={textFormattingExpanded ? t("Textgestaltung schließen") : t("Textgestaltung öffnen")}
            style={{ left: textQuickActions.format.x, top: textQuickActions.format.y }}
            onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
            onClick={toggleTextFormatting}
          >
            <ALargeSmall aria-hidden="true" strokeWidth={1.9}/>
            {textFormattingExpanded
              ? <ChevronUp className="text-formatting-toggle-chevron" aria-hidden="true" strokeWidth={2.2}/>
              : <ChevronDown className="text-formatting-toggle-chevron" aria-hidden="true" strokeWidth={2.2}/>}
          </button>
          <button
            className="image-quick-action image-cover-button"
            type="button"
            aria-label={textQuickActions.hasCover ? t("Abdeckung entfernen") : t("Abdeckung hinzufügen")}
            aria-pressed={textQuickActions.hasCover}
            title={textQuickActions.hasCover ? t("Abdeckung entfernen") : t("Abdeckung hinzufügen")}
            style={{ left: textQuickActions.cover.x, top: textQuickActions.cover.y }}
            onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
            onClick={() => toggleCanvasCover(textQuickActions.targetId)}
          >
            {textQuickActions.hasCover ? <EyeOff aria-hidden="true" strokeWidth={1.9}/> : <Eye aria-hidden="true" strokeWidth={1.9}/>}
          </button>
        </div>
      )}
      {canvasCoverQuickAction && !textQuickActions && !shapeFormattingContext && (
        <div className="image-quick-actions canvas-object-quick-actions" aria-label={t("Abdeckung für Canvasobjekt")}>
          <button
            className="image-quick-action image-cover-button"
            type="button"
            aria-label={canvasCoverQuickAction.hasCover ? t("Abdeckung entfernen") : t("Abdeckung hinzufügen")}
            aria-pressed={canvasCoverQuickAction.hasCover}
            title={canvasCoverQuickAction.hasCover ? t("Abdeckung entfernen") : t("Abdeckung hinzufügen")}
            style={{ left: canvasCoverQuickAction.cover.x, top: canvasCoverQuickAction.cover.y }}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={() => toggleCanvasCover(canvasCoverQuickAction.targetId)}
          >
            {canvasCoverQuickAction.hasCover ? <EyeOff aria-hidden="true" strokeWidth={1.9}/> : <Eye aria-hidden="true" strokeWidth={1.9}/>}
          </button>
        </div>
      )}
      {interactiveHtmlQuickActions && (
        <div className="image-quick-actions interactive-material-quick-actions" aria-label={t("Aktionen für interaktives Material")}>
          {(() => {
            const ready = isHtmlReady(interactiveHtmlQuickActions.elementId);
            const persisted = isHtmlRemembered(interactiveHtmlQuickActions.elementId);
            const label = ready
              ? persisted
                ? t("Inhalte werden beim Wiederöffnen behalten")
                : t("Inhalte beim Wiederöffnen behalten")
              : t("Inhalte werden vorbereitet");
            return <button
              className="image-quick-action interactive-persist-button"
              type="button"
              aria-label={t(label)}
              aria-pressed={persisted}
              disabled={!ready}
              title={t(label)}
              style={{left:interactiveHtmlQuickActions.persist.x,top:interactiveHtmlQuickActions.persist.y}}
              onPointerDown={event => {event.preventDefault();event.stopPropagation();}}
              onClick={() => toggleInteractiveHtmlPersistence(interactiveHtmlQuickActions.elementId)}
            >
              <Save aria-hidden="true" strokeWidth={1.9}/>
            </button>;
          })()}
          <button
            className="image-quick-action interactive-reset-button"
            type="button"
            aria-label={t("Inhalte zurücksetzen")}
            disabled={!isHtmlReady(interactiveHtmlQuickActions.elementId)}
            title={isHtmlReady(interactiveHtmlQuickActions.elementId)
              ? t("Inhalte zurücksetzen")
              : t("Inhalte werden vorbereitet")}
            style={{left:interactiveHtmlQuickActions.reset.x,top:interactiveHtmlQuickActions.reset.y}}
            onPointerDown={event => {event.preventDefault();event.stopPropagation();}}
            onClick={() => setInteractiveHtmlResetTarget(interactiveHtmlQuickActions.elementId)}
          >
            <RotateCcw aria-hidden="true" strokeWidth={1.9}/>
          </button>
          {interactiveHtmlQuickActions.print && (
            <button
              className="image-quick-action image-print-button"
              type="button"
              aria-busy={printingInteractiveHtmlId === interactiveHtmlQuickActions.elementId}
              aria-label={printingInteractiveHtmlId === interactiveHtmlQuickActions.elementId
                ? t("Druck wird vorbereitet")
                : t("Material drucken")}
              title={printingInteractiveHtmlId === interactiveHtmlQuickActions.elementId
                ? t("Druck wird vorbereitet")
                : t("Material drucken")}
              disabled={printingImageId !== null || printingInteractiveHtmlId !== null}
              style={{ left: interactiveHtmlQuickActions.print.x, top: interactiveHtmlQuickActions.print.y }}
              onPointerDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
              }}
              onClick={() => void printInteractiveHtml(interactiveHtmlQuickActions.elementId)}
            >
              {printingInteractiveHtmlId === interactiveHtmlQuickActions.elementId
                ? <LoaderCircle className="image-print-spinner" aria-hidden="true" strokeWidth={2}/>
                : <Printer aria-hidden="true" strokeWidth={1.9}/>} 
            </button>
          )}
          <button
            className="image-quick-action image-center-button"
            onKeyDown={event => { if (event.key === "Enter" || event.key === " ") event.stopPropagation(); }}
            type="button"
            aria-label={elementFocusFrames.some(frame => frame.elementId === interactiveHtmlQuickActions.elementId) ? t("Fokus beenden") : t("Interaktives Material fokussieren")}
            title={elementFocusFrames.some(frame => frame.elementId === interactiveHtmlQuickActions.elementId) ? t("Fokus beenden") : t("Interaktives Material fokussieren")}
            style={{ left: interactiveHtmlQuickActions.center.x, top: interactiveHtmlQuickActions.center.y }}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            aria-pressed={elementFocusFrames.some(frame => frame.elementId === interactiveHtmlQuickActions.elementId)}
            onClick={() => toggleMaterialFocus(interactiveHtmlQuickActions.elementId)}
          >
            <LocateFixed aria-hidden="true" strokeWidth={1.9}/>
          </button>
          <button
            className="image-quick-action image-cover-button"
            type="button"
            aria-label={interactiveHtmlQuickActions.hasCover ? t("Abdeckung entfernen") : t("Abdeckung hinzufügen")}
            aria-pressed={interactiveHtmlQuickActions.hasCover}
            title={interactiveHtmlQuickActions.hasCover ? t("Abdeckung entfernen") : t("Abdeckung hinzufügen")}
            style={{ left: interactiveHtmlQuickActions.cover.x, top: interactiveHtmlQuickActions.cover.y }}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={() => toggleCanvasCover(interactiveHtmlQuickActions.elementId)}
          >
            {interactiveHtmlQuickActions.hasCover ? <EyeOff aria-hidden="true" strokeWidth={1.9}/> : <Eye aria-hidden="true" strokeWidth={1.9}/>}
          </button>
          {materialControls?.active && <button
            className="image-quick-action image-focus-button"
            type="button"
            aria-label={materialControls.activeId===interactiveHtmlQuickActions.elementId?t("Material wird gezeigt"):t("Material zeigen")}
            aria-pressed={materialControls.activeId===interactiveHtmlQuickActions.elementId}
            disabled={materialControls.activeId===interactiveHtmlQuickActions.elementId}
            title={materialControls.activeId===interactiveHtmlQuickActions.elementId?t("Material wird gezeigt"):t("Material zeigen")}
            style={{ left: interactiveHtmlQuickActions.focus.x, top: interactiveHtmlQuickActions.focus.y }}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={() => materialControls.show(interactiveHtmlQuickActions.elementId)}
          >
            <MonitorUp aria-hidden="true" strokeWidth={1.9}/>
          </button>}
        </div>
      )}
      {lossPrompt && (
        <dialog ref={lossDialog} className="interactive-reset-dialog html-replacement-dialog"
          aria-labelledby="replacement-title" aria-describedby="replacement-description"
          onKeyDown={event => event.stopPropagation()}
          onCancel={event => {event.preventDefault(); lossPrompt.finish(false);}}>
          <TriangleAlert className="interactive-reset-dialog__icon" aria-hidden="true"/>
          <div className="interactive-reset-dialog__copy">
            <h2 id="replacement-title">{t("Material austauschen?")}</h2>
            <p id="replacement-description">{t("Beim Austausch können Eingaben oder Spielstände verloren gehen.")}</p>
            <p>{lossPrompt.titles.join(" · ")}</p>
          </div>
          <div className="interactive-reset-dialog__actions">
            <button type="button" autoFocus onClick={() => lossPrompt.finish(false)}>{t("Abbrechen")}</button>
            <button className="is-danger" type="button" onClick={() => lossPrompt.finish(true)}>{t("Trotzdem austauschen")}</button>
          </div>
        </dialog>
      )}
      {interactiveHtmlResetTarget && (
        <div
          className="interactive-reset-dialog-layer"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setInteractiveHtmlResetTarget(null);
          }}
        >
          <div
            className="interactive-reset-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="interactive-reset-dialog-title"
            aria-describedby="interactive-reset-dialog-description"
            onKeyDown={event => event.stopPropagation()}
          >
            <TriangleAlert className="interactive-reset-dialog__icon" aria-hidden="true" strokeWidth={1.8}/>
            <div className="interactive-reset-dialog__copy">
              <h2 id="interactive-reset-dialog-title">{t("Inhalte zurücksetzen?")}</h2>
              <p id="interactive-reset-dialog-description">{t("Alle Eingaben und Spielstände in diesem Material werden gelöscht.")}</p>
            </div>
            <div className="interactive-reset-dialog__actions">
              <button type="button" autoFocus onClick={() => setInteractiveHtmlResetTarget(null)}>{t("Abbrechen")}</button>
              <button className="is-danger" type="button" onClick={confirmInteractiveHtmlReset}>
                <RotateCcw aria-hidden="true" strokeWidth={1.9}/>
                {t("Zurücksetzen")}
              </button>
            </div>
          </div>
        </div>
      )}
      {videoQuickActions && (
        <div className="image-quick-actions video-material-quick-actions" aria-label={videoQuickActions.kind === "app" ? t("App-Aktionen") : t("Videoaktionen")}>
          <button
            className="image-quick-action image-center-button"
            onKeyDown={event => { if (event.key === "Enter" || event.key === " ") event.stopPropagation(); }}
            type="button"
            aria-label={elementFocusFrames.some(frame => frame.elementId === videoQuickActions.videoId) ? t("Fokus beenden") : videoQuickActions.kind === "app" ? t("App fokussieren") : t("Video fokussieren")}
            title={elementFocusFrames.some(frame => frame.elementId === videoQuickActions.videoId) ? t("Fokus beenden") : videoQuickActions.kind === "app" ? t("App fokussieren") : t("Video fokussieren")}
            style={{ left: videoQuickActions.center.x, top: videoQuickActions.center.y }}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            aria-pressed={elementFocusFrames.some(frame => frame.elementId === videoQuickActions.videoId)}
            onClick={() => toggleMaterialFocus(videoQuickActions.videoId)}
          >
            <LocateFixed aria-hidden="true" strokeWidth={1.9}/>
          </button>
          <button
            className="image-quick-action image-cover-button"
            type="button"
            aria-label={videoQuickActions.hasCover ? t("Abdeckung entfernen") : t("Abdeckung hinzufügen")}
            aria-pressed={videoQuickActions.hasCover}
            title={videoQuickActions.hasCover ? t("Abdeckung entfernen") : t("Abdeckung hinzufügen")}
            style={{ left: videoQuickActions.cover.x, top: videoQuickActions.cover.y }}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={() => toggleCanvasCover(videoQuickActions.videoId)}
          >
            {videoQuickActions.hasCover ? <EyeOff aria-hidden="true" strokeWidth={1.9}/> : <Eye aria-hidden="true" strokeWidth={1.9}/>}
          </button>
          {videoQuickActions.kind==='app'&&materialControls?.active&&<button
            className="image-quick-action image-focus-button" type="button"
            aria-label={materialControls.activeId===videoQuickActions.videoId?t("Material wird gezeigt"):t("Material zeigen")}
            aria-pressed={materialControls.activeId===videoQuickActions.videoId}
            disabled={materialControls.activeId===videoQuickActions.videoId}
            title={t("Material zeigen")} style={{left:videoQuickActions.focus.x,top:videoQuickActions.focus.y}}
            onPointerDown={event=>{event.preventDefault();event.stopPropagation();}}
            onClick={()=>materialControls.show(videoQuickActions.videoId)}><MonitorUp aria-hidden="true" strokeWidth={1.9}/></button>}
        </div>
      )}
      {enhancementDialog}
      {imageQuickActions && (
        <div className="image-quick-actions image-material-quick-actions" aria-label={t("Bildaktionen")}>
          <button
            className="image-quick-action image-print-button"
            type="button"
            aria-busy={printingImageId === imageQuickActions.imageId}
            aria-label={printingImageId === imageQuickActions.imageId ? t("Druck wird vorbereitet") : t("Material drucken")}
            title={printingImageId === imageQuickActions.imageId ? t("Druck wird vorbereitet") : t("Material drucken")}
            disabled={printingImageId !== null || printingInteractiveHtmlId !== null}
            style={{ left: imageQuickActions.print.x, top: imageQuickActions.print.y }}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={() => void printImage(imageQuickActions.imageId)}
          >
            {printingImageId === imageQuickActions.imageId
              ? <LoaderCircle className="image-print-spinner" aria-hidden="true" strokeWidth={2}/>
              : <Printer aria-hidden="true" strokeWidth={1.9}/>
            }
          </button>
          <button
            className="image-quick-action image-enhance-button"
            type="button"
            aria-busy={enhancingImageId === imageQuickActions.imageId}
            aria-label={imageQuickActions.isEnhanced ? t("Originaldarstellung verwenden") : t("Bild verbessern")}
            aria-pressed={imageQuickActions.isEnhanced}
            title={imageQuickActions.isEnhanced ? t("Originaldarstellung verwenden") : t("Bild verbessern")}
            disabled={enhancingImageId !== null}
            style={{ left: imageQuickActions.enhance.x, top: imageQuickActions.enhance.y }}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={() => void toggleScanEnhancement(imageQuickActions.imageId)}
          >
            {enhancingImageId === imageQuickActions.imageId
              ? <LoaderCircle className="image-print-spinner" aria-hidden="true" strokeWidth={2}/>
              : <WandSparkles aria-hidden="true" strokeWidth={1.9}/>
            }
          </button>
          <button
            className="image-quick-action image-center-button"
            onKeyDown={event => { if (event.key === "Enter" || event.key === " ") event.stopPropagation(); }}
            type="button"
            aria-label={elementFocusFrames.some(frame => frame.elementId === imageQuickActions.imageId) ? t("Fokus beenden") : t("Bild fokussieren")}
            title={elementFocusFrames.some(frame => frame.elementId === imageQuickActions.imageId) ? t("Fokus beenden") : t("Bild fokussieren")}
            style={{ left: imageQuickActions.center.x, top: imageQuickActions.center.y }}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            aria-pressed={elementFocusFrames.some(frame => frame.elementId === imageQuickActions.imageId)}
            onClick={() => toggleMaterialFocus(imageQuickActions.imageId)}
          >
            <LocateFixed aria-hidden="true" strokeWidth={1.9}/>
          </button>
          <button
            className="image-quick-action image-crop-button"
            type="button"
            aria-label={imageQuickActions.isCropping || activeCropImageId === imageQuickActions.imageId
              ? t("Zuschneiden beenden")
              : t("Bild zuschneiden")}
            aria-pressed={imageQuickActions.isCropping || activeCropImageId === imageQuickActions.imageId}
            aria-expanded={imageCropMenuImageId === imageQuickActions.imageId}
            aria-haspopup="menu"
            title={imageQuickActions.isCropping || activeCropImageId === imageQuickActions.imageId
              ? t("Zuschneiden beenden")
              : t("Bild zuschneiden")}
            style={{ left: imageQuickActions.crop.x, top: imageQuickActions.crop.y }}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={() => toggleImageCropMenu(imageQuickActions.imageId)}
          >
            <Crop aria-hidden="true" strokeWidth={1.9}/>
          </button>
          {cropMenu}
          <button
            className="image-quick-action image-cover-button"
            type="button"
            aria-label={imageQuickActions.hasCover ? t("Abdeckung entfernen") : t("Abdeckung hinzufügen")}
            aria-pressed={imageQuickActions.hasCover}
            title={imageQuickActions.hasCover ? t("Abdeckung entfernen") : t("Abdeckung hinzufügen")}
            style={{ left: imageQuickActions.cover.x, top: imageQuickActions.cover.y }}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={() => toggleCanvasCover(imageQuickActions.imageId)}
          >
            {imageQuickActions.hasCover ? <EyeOff aria-hidden="true" strokeWidth={1.9}/> : <Eye aria-hidden="true" strokeWidth={1.9}/>}
          </button>
          {materialControls?.active && <button
            className="image-quick-action image-focus-button"
            type="button"
            aria-label={materialControls.activeId===imageQuickActions.imageId?t("Material wird gezeigt"):t("Material zeigen")}
            aria-pressed={materialControls.activeId===imageQuickActions.imageId}
            disabled={materialControls.activeId===imageQuickActions.imageId}
            title={materialControls.activeId===imageQuickActions.imageId?t("Material wird gezeigt"):t("Material zeigen")}
            style={{ left: imageQuickActions.focus.x, top: imageQuickActions.focus.y }}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={() => materialControls.show(imageQuickActions.imageId)}
          >
            <MonitorUp aria-hidden="true" strokeWidth={1.9}/>
          </button>}
        </div>
      )}
    </div></>
  );
}
