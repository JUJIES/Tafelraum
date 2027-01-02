import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { defaultToolStrokeSizeId, toolStrokeWidth } from "./tool-stroke-widths.ts";
import { isPlainBasicShape } from "./canvas-double-click.ts";
import type { BasicShape, ShapeBorder, ShapeFillMode } from "./canvas-port";

export type ShapeColorId = "blue" | "green" | "yellow" | "coral" | "neutral";

export type ShapeColorOption = {
  id: ShapeColorId;
  label: string;
  value: string;
};

export const shapeColorOptions: readonly ShapeColorOption[] = [
  { id: "blue", label: "Blau", value: "#5a9fc5" },
  { id: "green", label: "Grün", value: "#5b9878" },
  { id: "yellow", label: "Gelb", value: "#c79a35" },
  { id: "coral", label: "Koralle", value: "#c56f69" },
  { id: "neutral", label: "Neutral", value: "#7f8995" },
];

// Distinct from the five fills, their adaptive outlines and theme-following ink.
export const shapeBorderColors = [
  { label: "Anthrazit", value: "#293440" },
  { label: "Dunkelblau", value: "#244f80" },
  { label: "Petrol", value: "#17554e" },
  { label: "Bordeaux", value: "#903e4d" },
  { label: "Violett", value: "#674882" },
  { label: "Weiß", value: "#ffffff" },
] as const;

export const defaultShapeWidth = toolStrokeWidth("pen", defaultToolStrokeSizeId);

// Solid shapes historically have a same-colour edge. Only an explicit border
// changes that tone. Both colours remain native and travel with the scene.
export function shapeStrokeColor(fill: ShapeFillMode, color: string, width?: number) {
  if (fill !== "solid" || width === undefined || !/^#[0-9a-f]{6}$/i.test(color)) return color;
  return "#" + color.slice(1).replace(/../g, channel =>
    Math.round(parseInt(channel, 16) * 0.62).toString(16).padStart(2, "0"));
}

type ShapeColors = Pick<ExcalidrawElement, "strokeColor" | "backgroundColor">;

// A transparent native colour retains the chosen fill while the outline is
// independent. Plain empty shapes continue to use Excalidraw's "transparent".
function emptyBackground(color: string, border: ShapeBorder) {
  return border.color && /^#[0-9a-f]{6}$/i.test(color) ? color + "00" : "transparent";
}

export function shapePaint(fill: ShapeFillMode, color: string, border: ShapeBorder = {}) {
  return {
    backgroundColor: fill === "empty" ? emptyBackground(color, border) : shapeBackgroundColor(fill, color),
    strokeColor: border.color ?? shapeStrokeColor(fill, color, border.width),
    strokeWidth: border.width ?? defaultShapeWidth,
  };
}

/** A width-only edit preserves imported colours and arbitrary fill formats. */
export function shapeBorderPatch(element: ShapeColors, fill: ShapeFillMode, width?: number) {
  let strokeColor = element.strokeColor;
  if (fill === "solid") {
    if (width === undefined) strokeColor = element.backgroundColor;
    else if (strokeColor === element.backgroundColor) strokeColor = shapeStrokeColor(fill, element.backgroundColor, width);
  }
  return { strokeWidth: width ?? defaultShapeWidth, strokeColor };
}

export function shapeBackgroundColor(fillMode: ShapeFillMode, color: string) {
  if (fillMode === "empty") return "transparent";
  if (fillMode === "solid") return color;

  const normalized = color.replace("#", "");
  const expanded = normalized.length === 3
    ? normalized.split("").map((part) => `${part}${part}`).join("")
    : normalized;
  if (!/^[0-9a-f]{6}$/i.test(expanded)) return color;

  const red = Number.parseInt(expanded.slice(0, 2), 16);
  const green = Number.parseInt(expanded.slice(2, 4), 16);
  const blue = Number.parseInt(expanded.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, 0.24)`;
}

function relativeLuminance(color: string) {
  const normalized = color.replace("#", "");
  const expanded = normalized.length === 3
    ? normalized.split("").map((part) => `${part}${part}`).join("")
    : normalized;
  if (!/^[0-9a-f]{6}$/i.test(expanded)) return null;

  const channels = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(expanded.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

export function shapeTextColor(fillMode: ShapeFillMode, shapeColor: string, canvasColor: string) {
  const backgroundLuminance = relativeLuminance(fillMode === "solid" ? shapeColor : canvasColor);
  if (backgroundLuminance === null) return "#111111";

  const darkLuminance = relativeLuminance("#111111") ?? 0;
  const lightLuminance = relativeLuminance("#fffdf8") ?? 1;
  const darkContrast = (backgroundLuminance + 0.05) / (darkLuminance + 0.05);
  const lightContrast = (lightLuminance + 0.05) / (backgroundLuminance + 0.05);
  return darkContrast >= lightContrast ? "#111111" : "#fffdf8";
}

const legacyTranslucentShapeColor = "rgba(98, 177, 230, 0.24)";
const legacySolidShapeColor = "#6aa6c5";

export function isBasicShapeElement(element: ExcalidrawElement | null | undefined): element is Extract<ExcalidrawElement, { type: BasicShape }> {
  return isPlainBasicShape(element);
}

const tint = /^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*0\.24\s*\)$/i;
const transparentHex = /^#[0-9a-f]{6}00$/i;

export function getShapeColor({backgroundColor, strokeColor}: ShapeColors) {
  if (backgroundColor === legacyTranslucentShapeColor || backgroundColor === legacySolidShapeColor) {
    return shapeColorOptions[0].value;
  }
  if (backgroundColor === "transparent") return strokeColor;
  if (transparentHex.test(backgroundColor)) return backgroundColor.slice(0, 7);
  const match = backgroundColor.match(tint);
  return match ? "#" + match.slice(1).map(channel => Number(channel).toString(16).padStart(2, "0")).join("") : backgroundColor;
}

export function getShapeFillMode({backgroundColor}: Pick<ShapeColors, "backgroundColor">): ShapeFillMode {
  if (backgroundColor === "transparent" || transparentHex.test(backgroundColor)) return "empty";
  return tint.test(backgroundColor) ? "translucent" : "solid";
}

// Derive selection state from the scene. The next tool's settings must
// never decide whether a saved shape has an independent outline.
export function getShapeBorder(element: ShapeColors & { strokeWidth: number }): ShapeBorder {
  const fill = getShapeFillMode(element);
  const color = getShapeColor(element);
  const {strokeColor, strokeWidth} = element;
  if (fill === "solid" && element.backgroundColor === strokeColor) return {};
  if (strokeColor.toLowerCase() !== shapeStrokeColor(fill, color, strokeWidth).toLowerCase()) {
    return { width: strokeWidth, color: strokeColor };
  }
  return fill === "solid" || strokeWidth !== defaultShapeWidth ? {width: strokeWidth} : {};
}

export type ShapeStyleChange = { color: string } | { fillMode: ShapeFillMode } | { border: ShapeBorder };

export function shapeStylePatch(element: Pick<ExcalidrawElement, "strokeWidth" | "strokeColor" | "backgroundColor">, change: ShapeStyleChange) {
  const fill = "fillMode" in change ? change.fillMode : getShapeFillMode(element);
  const color = "color" in change ? change.color : getShapeColor(element);
  const current = getShapeBorder(element);
  if ("border" in change) {
    const { width, color: outline } = change.border;
    if (current.color === outline || width === undefined) return shapeBorderPatch(element, fill, width);
    const paint = shapePaint(fill, color, change.border);
    if (fill === "empty") return paint;
    return { strokeWidth: paint.strokeWidth, strokeColor: paint.strokeColor };
  }
  // With no visible fill the main swatches control the only visible colour.
  const border = "color" in change && fill === "empty" ? {width: current.width} : current;
  return { ...shapePaint(fill, color, border), fillStyle: "solid" as const, roughness: 0 };
}
