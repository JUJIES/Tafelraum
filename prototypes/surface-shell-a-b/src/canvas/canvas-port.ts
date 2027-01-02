import type { AgentCanvasState, AgentCanvasResult } from "./canvas-agent";
import type { AgentMaterial, PendingMaterial } from "./agent-materials";
import type { MaterialRemoval } from "../../material-removal.mjs";
import type { InteractiveHtmlSessionStates } from "./interactive-html-persistence";
export type CanvasTheme = "light" | "dark";

export type CanvasTool =
  | "hand"
  | "selection"
  | "pen"
  | "marker"
  | "eraser"
  | "text"
  | "shape";

export type BasicShape = "rectangle" | "ellipse" | "diamond";
export type ShapeBorder = { width?: number; color?: string };
export type ShapeFillMode = "empty" | "translucent" | "solid";
export type CanvasRotationDirection = "left" | "right";

export type CanvasToolContext = {
  markerColor: string;
  markerStrokeWidth: number;
  penColor: string;
  penStrokeWidth: number;
  shape: BasicShape;
  shapeColor: string;
  shapeFill: ShapeFillMode;
  shapeBorder?: ShapeBorder;
  theme: CanvasTheme;
};

export type CanvasImageAsset = {
  id: string;
  dataUrl: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  pixelHeight: number;
  pixelWidth: number;
  source: {
    archiveMaterialPath?: string;
    fileName: string;
    kind: "image" | "pdf-page";
    pageNumber?: number;
  };
};

export type CanvasAudioAsset = {
  archiveMaterialPath: string;
  fileName: string;
  lessonId: string;
  materialPath: string;
  mimeType: "audio/mpeg" | "audio/mp4" | "audio/aac" | "audio/wav" | "audio/ogg" | "audio/webm" | "audio/flac";
};

export type CanvasVideoAsset = {
  archiveMaterialPath: string;
  fileName: string;
  lessonId: string;
  materialPath: string;
  mimeType: "video/mp4";
};

export type CanvasYouTubeAsset = {
  archiveMaterialPath: string;
  title: string;
  url: string;
  videoId: string;
};

export type CanvasInteractiveHtmlAsset = {
  archiveMaterialPath: string;
  id: string;
  title: string;
  lessonId: string;
  entry: string;
  print: {
    entry: string;
    page: "A4";
    orientation: "portrait" | "landscape";
    mode: "template";
    layout?: "shared-pages";
  } | null;
  defaultViewport: { width: number; height: number };
};

export type CanvasLink = {
  archiveMaterialPath?: string;
  label: string;
  url: string;
};

export type MaterialLanding = {id: string; width: number; height: number; waitFor?: 'html' | 'video'};

export type CanvasViewportPoint = {
  /** Transient visual acknowledgement, never copied into the scene. */
  onPlaced?: (landing: MaterialLanding) => void;
  clientX: number;
  clientY: number;
};

export interface CanvasPort {
  previewAgentMaterials(items:PendingMaterial[]):()=>void;
  inspectAgentCanvas(): AgentCanvasState;
  agentCanvasCrop(elementId?: string): {
    rect: [number, number, number, number];
    persistent: boolean;
    materialPaths: string[];
  };
  executeAgentCommand(command: unknown, materials?: Map<string, AgentMaterial>, expiresAt?: number, onSaving?: () => void): Promise<AgentCanvasResult>;
  selectTool(tool: CanvasTool, context: CanvasToolContext): void;
  rotateSelection(direction: CanvasRotationDirection): void;
  anchorMaterialDrop(point: CanvasViewportPoint): () => CanvasViewportPoint;
  placeImages(assets: readonly CanvasImageAsset[], point?: CanvasViewportPoint | (() => CanvasViewportPoint | undefined), signal?: AbortSignal): Promise<void>;
  placeAudio(asset: CanvasAudioAsset, point?: CanvasViewportPoint): void;
  placeVideo(asset: CanvasVideoAsset, point?: CanvasViewportPoint): void;
  placeInteractiveHtml(asset: CanvasInteractiveHtmlAsset, point?: CanvasViewportPoint): void;
  placeCalculator(point?: CanvasViewportPoint): void;
  placeWheel(point?: CanvasViewportPoint): void;
  placeTimer(point?: CanvasViewportPoint): void;
  placeEmbeddedApp(appId: string, point?: CanvasViewportPoint): void;
  placeLink(link: CanvasLink, point?: CanvasViewportPoint): void;
  placeYouTube(asset: CanvasYouTubeAsset, point?: CanvasViewportPoint): void;
  applyArchiveMaterialRemovals(removals: readonly MaterialRemoval[], change?: import("../archive-file-persistence").BoardRevisionChange): Promise<void>;
  undo(): void;
  redo(): void;
  zoomIn(): void;
  zoomOut(): void;
  resetZoom(): void;
  fitToContent(): void;
  countArchiveMaterial(archivePath: string, legacyFileName?: string): number;
  hasArchiveMaterial(archivePath: string, legacyFileName?: string): boolean;
  focusMaterialElement(elementId: string): boolean;
  focusArchiveMaterial(archivePath: string, legacyFileName?: string): boolean;
  getUnsavedInteractiveHtmlChanges(approved?: InteractiveHtmlSessionStates): InteractiveHtmlSessionStates;
  getInkInputState(): { active: boolean; commitRevision: number };
  /** Stable for the mounted engine even as other port commands are refreshed. */
  initialScene: {
    readonly ready: boolean;
    subscribeReady(notify: () => void): () => void;
    waitUntilReady(timeoutMs: number): Promise<boolean>;
  };
  flushPersistence(): Promise<void>;
  cacheRecoveryDraft(): Promise<void>;
}
