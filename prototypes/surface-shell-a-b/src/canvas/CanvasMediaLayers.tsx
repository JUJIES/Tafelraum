import type { ComponentProps, MouseEvent as ReactMouseEvent } from "react";
import type { CanvasTool } from "./canvas-port";
import { AudioCanvasPlayer, type AudioCanvasPlayerFrame } from "./AudioCanvasPlayer";
import { VideoCanvasPlayer, type VideoCanvasPlayerFrame } from "./VideoCanvasPlayer";
import { YouTubeCanvasPlayer, type YouTubeCanvasPlayerFrame } from "./YouTubeCanvasPlayer";
import { InteractiveHtmlCanvasFrame, type InteractiveHtmlCanvasFrameData } from "./InteractiveHtmlCanvasFrame";
import { interactiveHtmlDefersToCanvasTool } from "./interactive-html-embed";
import type { VideoFullscreenControls } from "./useVideoFullscreen";

type HtmlFrameProps = ComponentProps<typeof InteractiveHtmlCanvasFrame>;

export type CanvasMediaControls = {
  activeId: string | null;
  mediaId?: string | null;
  fullscreen?: VideoFullscreenControls;
  playback(elementId: string, playing: boolean, position: number, volume?: number): void;
};

type CanvasMediaLayersProps = Pick<HtmlFrameProps, "onMoveStart"> & {
  onContextMenu(event: ReactMouseEvent<HTMLElement>, elementId: string): void;
  audioPlayerFrames: readonly AudioCanvasPlayerFrame[];
  videoPlayerFrames: readonly VideoCanvasPlayerFrame[];
  interactiveHtmlFrames: readonly InteractiveHtmlCanvasFrameData[];
  youtubePlayerFrames: readonly YouTubeCanvasPlayerFrame[];
  materialShadows: boolean;
  materialControls?: CanvasMediaControls;
  activeTool: CanvasTool;
  spacePanReady: boolean;
  projectedAnnotationDragId: string | null;
  activeYouTubePlayerId: string | null;
  onActivateYouTube: ComponentProps<typeof YouTubeCanvasPlayer>["onActivate"];
  htmlInteractions: Pick<HtmlFrameProps, "onUnlock" | "onAnnotationPointerDown" |
    "onBackgroundPan" | "onMaterialMove" | "onPanWheel" | "onScrollChange" | "onZoomWheel">;
};

export function CanvasMediaLayers({
  audioPlayerFrames, videoPlayerFrames, interactiveHtmlFrames, youtubePlayerFrames,
  materialShadows, materialControls, activeTool, spacePanReady, projectedAnnotationDragId,
  activeYouTubePlayerId, onActivateYouTube, onContextMenu, onMoveStart, htmlInteractions,
}: CanvasMediaLayersProps) {
  return (
    <>
      {audioPlayerFrames.length > 0 && (
        <div className="audio-canvas-player-layer">
          {audioPlayerFrames.map((frame) => (
            <AudioCanvasPlayer
              frame={frame}
              key={frame.elementId}
              materialShadow={materialShadows}
              presentedId={materialControls?.activeId}
              onPlayback={materialControls?.playback}
              onContextMenu={onContextMenu}
              onMoveStart={onMoveStart}
            />
          ))}
        </div>
      )}
      {videoPlayerFrames.length > 0 && (
        <div className="local-video-canvas-player-layer">
          {videoPlayerFrames.map((frame) => (
            <VideoCanvasPlayer
              frame={frame}
              key={frame.elementId}
              materialShadow={materialShadows}
              presentedId={materialControls?.mediaId}
              fullscreenControls={materialControls?.fullscreen}
              onPlayback={materialControls?.playback}
              onContextMenu={onContextMenu}
              onMoveStart={onMoveStart}
            />
          ))}
        </div>
      )}
      {interactiveHtmlFrames.length > 0 && (
        <div className="interactive-html-canvas-layer">
          {interactiveHtmlFrames.map((frame) => (
            <InteractiveHtmlCanvasFrame
              annotationDragActive={Boolean(
                projectedAnnotationDragId
                && frame.annotations.some((annotation) => annotation.id === projectedAnnotationDragId)
              )}
              canvasPanActive={activeTool === "hand" || spacePanReady}
              canvasSelectionActive={activeTool === "selection" && !spacePanReady}
              canvasToolActive={interactiveHtmlDefersToCanvasTool(activeTool)}
              frame={frame}
              key={frame.elementId}
              materialShadow={materialShadows}
              {...htmlInteractions}
              onContextMenu={onContextMenu}
              onMoveStart={onMoveStart}
            />
          ))}
        </div>
      )}
      {youtubePlayerFrames.length > 0 && (
        <div className="youtube-canvas-player-layer">
          {youtubePlayerFrames.map((frame) => (
            <YouTubeCanvasPlayer
              active={activeYouTubePlayerId === frame.elementId}
              frame={frame}
              key={frame.elementId}
              presentedId={materialControls?.mediaId}
              fullscreenControls={materialControls?.fullscreen}
              onActivate={onActivateYouTube}
              onPlayback={materialControls?.playback}
              onContextMenu={onContextMenu}
              onMoveStart={onMoveStart}
            />
          ))}
        </div>
      )}
    </>
  );
}
