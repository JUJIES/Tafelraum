import { CaptureUpdateAction, FONT_FAMILY } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { CanvasTool, CanvasToolContext } from "./canvas-port";
import { foregroundColor } from "./canvas-scene-theme";
import {
  prepareCanvasAnnotationGroups,
  prepareCanvasAnnotationsForEraser,
  restoreCanvasAnnotationsAfterEraser,
} from "./image-annotation-groups";
import { markerOpacity } from "./marker-stroke";
import { shapePaint } from "./shape-colors";

/** Explicit selections take effect immediately, including a deliberate re-selection.
 * Consume their matching React update once, within this engine instance. */
export function createCanvasToolCommands(
  api: ExcalidrawImperativeAPI,
  finishInkBeforeToolChange: (tool: CanvasTool) => void,
) {
  let pending: { tool: CanvasTool; context: CanvasToolContext } | "selection" | undefined;

  function activate(tool: CanvasTool, context: CanvasToolContext) {
    finishInkBeforeToolChange(tool);
    applyTool(api, tool, context);
  }

  return {
    selectTool(tool: CanvasTool, context: CanvasToolContext) {
      activate(tool, context);
      pending = { tool, context: { ...context } };
    },
    // The agent already switched tools while committing its validated scene.
    adoptSelection() {
      pending = "selection";
    },
    syncTool(tool: CanvasTool, context: CanvasToolContext) {
      const explicit = pending;
      pending = undefined;
      if (explicit === "selection" ? tool === "selection"
        : explicit?.tool === tool && sameToolContext(explicit.context, context)) return;
      activate(tool, context);
    },
  };
}

function sameToolContext(a: CanvasToolContext, b: CanvasToolContext) {
  return a.theme === b.theme && a.shape === b.shape && a.shapeFill === b.shapeFill
    && a.shapeBorder?.width === b.shapeBorder?.width && a.shapeBorder?.color === b.shapeBorder?.color
    && a.shapeColor === b.shapeColor && a.penColor === b.penColor && a.penStrokeWidth === b.penStrokeWidth
    && a.markerColor === b.markerColor && a.markerStrokeWidth === b.markerStrokeWidth;
}

function applyTool(api: ExcalidrawImperativeAPI, tool: CanvasTool, context: CanvasToolContext) {
  const shape = shapePaint(context.shapeFill, context.shapeColor, context.shapeBorder);
  const standardStyle = {
    currentItemStrokeColor: tool === "shape"
      ? shape.strokeColor
      : foregroundColor[context.theme],
    currentItemStrokeWidth: tool === "shape" ? shape.strokeWidth : 2,
    currentItemOpacity: 100,
    currentItemBackgroundColor: tool === "shape" ? shape.backgroundColor : "transparent",
    currentItemFillStyle: "solid" as const,
    currentItemFontFamily: FONT_FAMILY.Nunito,
    currentItemRoughness: tool === "shape" ? 0 : api.getAppState().currentItemRoughness,
  };

  // A tool change must preserve deleted entries retained for history and revision checks.
  if (tool === "eraser") {
    api.setActiveTool({ type: tool, locked: true });
    const prepared = prepareCanvasAnnotationsForEraser(api.getSceneElementsIncludingDeleted());
    if (prepared.changed) {
      api.updateScene({
        elements: prepared.elements,
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    }
    return;
  }

  const restored = restoreCanvasAnnotationsAfterEraser(api.getSceneElementsIncludingDeleted());
  const prepared = prepareCanvasAnnotationGroups(restored.elements);
  if (restored.changed || prepared.changed) {
    api.updateScene({
      elements: prepared.elements,
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }

  if (tool === "hand" || tool === "selection") {
    api.setActiveTool({ type: tool });
    return;
  }

  if (tool === "marker") {
    api.updateScene({
      appState: {
        currentItemStrokeColor: context.markerColor,
        currentItemStrokeWidth: context.markerStrokeWidth,
        currentItemOpacity: markerOpacity,
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    api.setActiveTool({ type: "freedraw", locked: true });
    return;
  }

  api.updateScene({
    appState: tool === "pen"
      ? {
          ...standardStyle,
          currentItemStrokeColor: context.penColor,
          currentItemStrokeWidth: context.penStrokeWidth,
        }
      : standardStyle,
    captureUpdate: CaptureUpdateAction.NEVER,
  });

  const engineTool = tool === "pen"
    ? "freedraw"
    : tool === "shape"
      ? context.shape
      : "text";
  api.setActiveTool({ type: engineTool, locked: true });
}
