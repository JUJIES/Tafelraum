import { sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawTextElement, TextAlign } from "@excalidraw/excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import { isBasicShapeType } from "./canvas-double-click";
import type { BasicShape, ShapeBorder, ShapeFillMode } from "./canvas-port";
import { richTextAlignment } from "./rich-text";
import { bulletSelection } from "./rich-text-selection";
import { richTextOf } from "./rich-text-scene";
import { shapeToolbarHorizontalSize } from "./shape-toolbar-docking";
import { getShapeBorder, getShapeColor, getShapeFillMode } from "./shape-colors";
import { textBoxHandlePosition, textBoxResizeHandles } from "./text-box-geometry";

export type TextFormattingContext = {
  containerId: ExcalidrawTextElement["containerId"];
  elementId: ExcalidrawTextElement["id"];
  fontFamily: number;
  hasBullets: boolean;
  italic: boolean;
  placement: "above" | "below";
  strokeColor: string;
  strike: boolean;
  textAlign: TextAlign | null;
  hasTextSelection: boolean;
  underline: boolean;
  verticalAlign: ExcalidrawTextElement["verticalAlign"];
  x: number;
  y: number;
};

export type ShapeFormattingContext = {
  shape: BasicShape;
  color: string;
  elementId: ExcalidrawElement["id"];
  fillMode: ShapeFillMode;
  border: ShapeBorder;
  placement: "above" | "below";
  x: number;
  y: number;
};

// Ten 48px controls and four dividers. Bound text adds vertical alignment.
export function textFormattingToolbarWidth(bound: boolean) {
  const controls = bound ? 11 : 10;
  const dividers = bound ? 5 : 4;
  return controls * 48 + dividers * 7 + (controls + dividers - 1) * 4 + 16;
}
const shapeFormattingToolbarWidth = shapeToolbarHorizontalSize.width;
export const contextFormattingToolbarHeight = 64;
const contextFormattingToolbarGap = 12;
export const contextFormattingToolbarViewportInset = 10;

function getContextFormattingPosition(
  element: ExcalidrawElement,
  appState: AppState,
  root: HTMLDivElement | null,
  kind: "text" | "shape",
): Pick<TextFormattingContext, "placement" | "x" | "y"> | null {
  if (!root) return null;

  const rootBounds = root.getBoundingClientRect();
  const isText = kind === "text";
  const toolbarHeight = contextFormattingToolbarHeight;
  const toolbarWidth = isText
    ? Math.min(textFormattingToolbarWidth(element.type !== "text"), rootBounds.width - 2 * contextFormattingToolbarViewportInset)
    : shapeFormattingToolbarWidth;
  const topCenter = sceneCoordsToViewportCoords({
    sceneX: element.x + element.width / 2,
    sceneY: element.y,
  }, appState);
  const bottomCenter = sceneCoordsToViewportCoords({
    sceneX: element.x + element.width / 2,
    sceneY: element.y + element.height,
  }, appState);
  let localTop = topCenter.y - rootBounds.top;
  let localBottom = bottomCenter.y - rootBounds.top;
  if (isText && element.type === "text" && !element.containerId && !appState.editingTextElement) {
    // Leave the full 48px targets accessible, including on rotated text.
    const frame = {
      centerX: topCenter.x - rootBounds.left, centerY: (localTop + localBottom) / 2,
      width: element.width * appState.zoom.value, height: localBottom - localTop, angle: element.angle,
    };
    for (const handle of [...textBoxResizeHandles, "rotate"] as const) {
      const { y } = textBoxHandlePosition(frame, handle);
      localTop = Math.min(localTop, y - 24);
      localBottom = Math.max(localBottom, y + 24);
    }
  }
  const bottomReserved = isText ? 84 : 0;
  const availableAbove = localTop - contextFormattingToolbarGap;
  const availableBelow = rootBounds.height - localBottom - contextFormattingToolbarGap - bottomReserved;
  const hasSpaceAbove = availableAbove >= toolbarHeight + contextFormattingToolbarViewportInset
    || availableAbove >= availableBelow;
  const halfWidth = toolbarWidth / 2;
  const historyReserved = isText && hasSpaceAbove && localTop < 240
    ? Math.min(140, rootBounds.width - toolbarWidth - 2 * contextFormattingToolbarViewportInset) : 0;
  const x = Math.min(
    rootBounds.width - halfWidth - contextFormattingToolbarViewportInset - historyReserved,
    Math.max(halfWidth + contextFormattingToolbarViewportInset, topCenter.x - rootBounds.left),
  );

  return {
    placement: hasSpaceAbove ? "above" : "below",
    x,
    y: hasSpaceAbove
      ? Math.max(toolbarHeight + contextFormattingToolbarViewportInset, localTop - contextFormattingToolbarGap)
      : Math.min(rootBounds.height - toolbarHeight - bottomReserved - contextFormattingToolbarViewportInset, localBottom + contextFormattingToolbarGap),
  };
}

export function isFormattableText(element: ExcalidrawElement | undefined): element is ExcalidrawTextElement {
  return element?.type === "text" && !element.isDeleted && !element.locked;
}

export function getTextFormattingContext(
  element: ExcalidrawTextElement,
  appState: AppState,
  root: HTMLDivElement | null,
  container: ExcalidrawElement | null,
): TextFormattingContext | null {
  if (!root || !isFormattableText(element)) return null;

  const position = getContextFormattingPosition(container ?? element, appState, root, "text");
  if (!position) return null;

  const richText = richTextOf(element);
  const editor = appState.editingTextElement?.id === element.id
    ? root.querySelector<HTMLTextAreaElement>("textarea.excalidraw-wysiwyg") : null;
  const selectedOffset = editor?.selectionStart ?? 0;
  const firstStyle = richText?.runs.find(run => run.start <= selectedOffset && selectedOffset < run.end)?.style
    ?? richText?.runs.at(-1)?.style;
  const hasTextSelection = Boolean(editor && editor.selectionEnd > editor.selectionStart);
  const selectedAlign = richText ? richTextAlignment(richText,
    hasTextSelection ? editor!.selectionStart : 0, hasTextSelection ? editor!.selectionEnd : 0) : element.textAlign;

  return {
    containerId: element.containerId,
    elementId: element.id,
    fontFamily: firstStyle?.fontFamily ?? element.fontFamily,
    hasBullets: bulletSelection(editor?.value ?? element.originalText ?? element.text, editor?.selectionStart, editor?.selectionEnd).active,
    italic: firstStyle?.italic ?? false,
    strokeColor: firstStyle?.color ?? element.strokeColor,
    strike: firstStyle?.strike ?? false,
    textAlign: selectedAlign,
    hasTextSelection,
    underline: firstStyle?.underline ?? false,
    verticalAlign: element.verticalAlign,
    ...position,
  };
}

export function getShapeFormattingContext(
  element: ExcalidrawElement,
  appState: AppState,
  root: HTMLDivElement | null,
): ShapeFormattingContext | null {
  if (element.locked || element.isDeleted || !isBasicShapeType(element.type)) return null;
  const position = getContextFormattingPosition(element, appState, root, "shape");
  if (!position) return null;
  return {
    shape: element.type,
    color: getShapeColor(element),
    elementId: element.id,
    fillMode: getShapeFillMode(element),
    border: getShapeBorder(element),
    ...position,
  };
}

export function sameTextFormattingContext(previous: TextFormattingContext | null, next: TextFormattingContext | null) {
  if (previous === next) return true;
  if (!previous || !next) return false;
  return previous.elementId === next.elementId
    && previous.containerId === next.containerId
    && previous.fontFamily === next.fontFamily
    && previous.hasBullets === next.hasBullets
    && previous.italic === next.italic
    && previous.placement === next.placement
    && previous.strokeColor === next.strokeColor
    && previous.strike === next.strike
    && previous.textAlign === next.textAlign
    && previous.hasTextSelection === next.hasTextSelection
    && previous.underline === next.underline
    && previous.verticalAlign === next.verticalAlign
    && Math.abs(previous.x - next.x) < 0.1
    && Math.abs(previous.y - next.y) < 0.1;
}

export function sameShapeFormattingContext(previous: ShapeFormattingContext | null, next: ShapeFormattingContext | null) {
  if (previous === next) return true;
  if (!previous || !next) return false;
  return previous.elementId === next.elementId
    && previous.shape === next.shape
    && previous.color === next.color
    && previous.border.width === next.border.width
    && previous.border.color === next.border.color
    && previous.fillMode === next.fillMode
    && previous.placement === next.placement
    && Math.abs(previous.x - next.x) < 0.1
    && Math.abs(previous.y - next.y) < 0.1;
}
