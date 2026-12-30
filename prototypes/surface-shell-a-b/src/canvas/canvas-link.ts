import { canvasBackgrounds } from "../theme-preferences.ts";
import type { CanvasTheme } from "./canvas-port";

const canvasLinkFontSize = 22;
const canvasLinkMinWidth = 168;
const canvasLinkMaxWidth = 520;

// Native Excalidraw elements persist literal colours. Match the shell's surface,
// border (composited over the surface) and text for each canvas variant.
function palette(backgroundColor: string, strokeColor: string, textColor: string) {
  return { backgroundColor, strokeColor, textColor };
}
const colors = new Map([
  [canvasBackgrounds.light.calm, palette("#f9f5ec", "#c9c7c3", "#302c24")],
  [canvasBackgrounds.light.clear, palette("#f5f8fa", "#c4c9cd", "#1b2936")],
  [canvasBackgrounds.light.tinted, palette("#f2f6ef", "#c3c9c2", "#202e24")],
  [canvasBackgrounds.dark.calm, palette("#211e1d", "#484746", "#f4eee8")],
  [canvasBackgrounds.dark.clear, palette("#1d1e20", "#46484a", "#f3f3f2")],
  [canvasBackgrounds.dark.tinted, palette("#101e31", "#3a4859", "#edf4fa")],
]);
const defaults = [...colors.values(),
  palette("#dcebf3", "#3f82a6", "#244f66"),
  palette("#263d4b", "#76b6d2", "#e0f1f8"),
];

export function linkColors(theme: CanvasTheme, background?: string) {
  return colors.get(background ?? "") ?? colors.get(canvasBackgrounds[theme].calm)!;
}

// Only update complete default pairs. Preserve user-styled shapes and text.
export function isDefaultLinkStyle(box: { backgroundColor: string; strokeColor: string }, textColor: string) {
  return defaults.some(p => p.backgroundColor === box.backgroundColor && p.strokeColor === box.strokeColor && p.textColor === textColor);
}

export function canvasLinkSize(labelLength: number) {
  const estimatedTextWidth = (labelLength + 3) * canvasLinkFontSize * 0.57; // arrow and spaces
  return {
    height: 50,
    width: Math.round(Math.min(canvasLinkMaxWidth, Math.max(canvasLinkMinWidth, estimatedTextWidth + 44))),
  };
}

export function canvasLinkPresentation(label: string, theme: CanvasTheme, background?: string) {
  return {
    ...linkColors(theme, background),
    ...canvasLinkSize([...label.trim()].length),
    fontSize: canvasLinkFontSize,
    text: `↗  ${label.trim()}`,
  };
}
