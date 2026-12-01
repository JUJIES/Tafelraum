import { sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawTextElement, TextAlign } from "@excalidraw/excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import type { ShapeFillMode } from "./canvas-port";
import { getImageCover } from "./image-cover";
import { richTextAlignment } from "./rich-text";
import { richTextOf } from "./rich-text-scene";
import { getShapeColor, getShapeFillMode } from "./shape-colors";

export type TextFormattingContext = {
  containerId: ExcalidrawTextElement["containerId"];
  elementId: ExcalidrawTextElement["id"];
  fontFamily: number;
  fontSize: number;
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
  hasCover: boolean;
  color: string;
  elementId: ExcalidrawElement["id"];
  fillMode: ShapeFillMode;
  placement: "above" | "below";
  x: number;
  y: number;
};

export const textFormattingToolbarWidth = 550;
const shapeFormattingToolbarWidth = 550;
export const contextFormattingToolbarHeight = 64;
export const textFormattingToolbarHeight = 116;
const contextFormattingToolbarGap = 12;
export const contextFormattingToolbarViewportInset = 10;

export function getContextFormattingPosition(
  element: ExcalidrawElement,
  appState: AppState,
  root: HTMLDivElement | null,
  toolbarWidth: number,
  toolbarHeight = contextFormattingToolbarHeight,
): Pick<TextFormattingContext, "placement" | "x" | "y"> | null {
  if (!root) return null;

  const rootBounds = root.getBoundingClientRect();
  const topCenter = sceneCoordsToViewportCoords({
    sceneX: element.x + element.width / 2,
    sceneY: element.y,
  }, appState);
  const bottomCenter = sceneCoordsToViewportCoords({
    sceneX: element.x + element.width / 2,
    sceneY: element.y + element.height,
  }, appState);
  const localTop = topCenter.y - rootBounds.top;
  const localBottom = bottomCenter.y - rootBounds.top;
  const bottomReserved = toolbarHeight === textFormattingToolbarHeight ? 84 : 0;
  const availableAbove = localTop - contextFormattingToolbarGap;
  const availableBelow = rootBounds.height - localBottom - contextFormattingToolbarGap - bottomReserved;
  const hasSpaceAbove = availableAbove >= toolbarHeight + contextFormattingToolbarViewportInset
    || availableAbove >= availableBelow;
  const halfWidth = toolbarWidth / 2;
  const historyReserved = toolbarHeight === textFormattingToolbarHeight && hasSpaceAbove && localTop < 240 ? 140 : 0;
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

  const position = getContextFormattingPosition(container ?? element, appState, root, textFormattingToolbarWidth, textFormattingToolbarHeight);
  if (!position) return null;

  const sourceText = element.originalText || element.text;
  const nonEmptyLines = sourceText.split("\n").filter((line) => line.trim().length > 0);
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
    fontSize: firstStyle?.fontSize ?? element.fontSize,
    hasBullets: nonEmptyLines.length > 0 && nonEmptyLines.every((line) => /^\s*•\s/.test(line)),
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
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  root: HTMLDivElement | null,
): ShapeFormattingContext | null {
  const position = getContextFormattingPosition(element, appState, root, shapeFormattingToolbarWidth);
  if (!position) return null;
  return {
    hasCover: Boolean(getImageCover(elements, element.id)),
    color: getShapeColor(element),
    elementId: element.id,
    fillMode: getShapeFillMode(element),
    ...position,
  };
}

export function sameTextFormattingContext(previous: TextFormattingContext | null, next: TextFormattingContext | null) {
  if (previous === next) return true;
  if (!previous || !next) return false;
  return previous.elementId === next.elementId
    && previous.containerId === next.containerId
    && previous.fontFamily === next.fontFamily
    && previous.fontSize === next.fontSize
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
    && previous.color === next.color
    && previous.fillMode === next.fillMode
    && previous.hasCover === next.hasCover
    && previous.placement === next.placement
    && Math.abs(previous.x - next.x) < 0.1
    && Math.abs(previous.y - next.y) < 0.1;
}
