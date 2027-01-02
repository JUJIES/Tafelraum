import { useLayoutEffect, useRef, type CSSProperties, type RefObject } from "react";
import { eraser, highlighterPaths, pencilPaths, shapeIcons, svgUrl, textFont } from "../icons/tool-art";
import { shapeStrokeColor } from "./shape-colors";
import type { CanvasTool, CanvasToolContext } from "./canvas-port";

const ink = "#192531";
const paletteColor = (value: string) => /^#[0-9a-f]{6}$/i.test(value) ? value : ink;
export const eraserRadius = 4;

// Native cursors follow the pointer without JS movement listeners. Use an
// outer white keyline so the same artwork works over photos and dark boards.
function cursor(content: string, x: number, y: number, size = 32, fallback = "crosshair") {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"
    fill="${ink}" stroke-linejoin="round" stroke-linecap="round">${content}</svg>`;
  return `url("${svgUrl(svg)}") ${x} ${y}, ${fallback}`;
}

function outline(geometry: string) {
  return `<g fill="none" stroke="white" stroke-width="3">${geometry}</g>
    <g fill="none" stroke="${ink}" stroke-width="1.25">${geometry}</g>`;
}

// The hotspot never moves. Transform only the original 24×24 artwork.
const target = { x: 5, y: 26 };
const point = `<circle cx="${target.x}" cy="${target.y}" r="2" stroke="white" stroke-width="1.25"/>`;

function badge(art: string, color = ink) {
  return `<g fill="${color}"><g stroke="white" stroke-width="3">${art}</g>
    <g stroke="${ink}" stroke-width=".4">${art}</g></g>`;
}

function uprightBadge(art: string, color = ink) {
  return `<g transform="translate(8 3) scale(.83)">${badge(art, color)}</g>`;
}

// Center the caret on the shared hotspot, leaving room below it.
const caret = outline(`<line x1="${target.x}" y1="${target.y - 8}" x2="${target.x}" y2="${target.y + 8}"/>`);
const textCursor = cursor(caret + uprightBadge(textFont), target.x, target.y, 36, "text");

// Contact points in the original Fluent artwork, before scaling and rotation.
const tips = { pen: [2.2, 21.8], marker: [8.4, 21.2], eraser: [6.2, 18.45] } as const;

function contactCursor(tool: keyof typeof tips, art: string) {
  const [x, y] = tips[tool];
  const icon = badge(art);
  function frame(gap: number) {
    const transform = `translate(${target.x + gap} ${target.y - gap}) rotate(12) scale(.83) translate(-${x} -${y})`;
    const artwork = `<g transform="${transform}">${icon}</g>`;
    if (!gap && tool === "eraser") {
      const ring = outline(`<circle cx="${target.x}" cy="${target.y}" r="${eraserRadius}"/>`);
      return cursor(`<g transform="translate(1 1)">${ring}${artwork}</g>`, target.x + 1, target.y + 1, 34);
    }
    // Keep the dot visible over the wide marker tip at contact.
    return cursor(tool === "marker" ? artwork + point : point + artwork, target.x, target.y);
  }
  return {
    "--tool-ready": frame(5),
    "--tool-lower": frame(3.5),
    "--tool-near": frame(2),
    "--tool-touch": frame(.75),
    "--tool-drawing": frame(0),
  } as CSSProperties;
}

// Reverse the same timeline, including on short taps and rapid re-presses.
// Native CSS handles the stationary endpoints and reduced motion.
export function useToolContact(root: RefObject<HTMLDivElement | null>, style?: CSSProperties) {
  const motion = useRef<Animation | null>(null);
  // Palette changes invalidate the old keyframes. Keep the release
  // listener ahead of the ink hook even when a colour changes mid-tool.
  useLayoutEffect(() => () => {
    motion.current?.cancel();
    motion.current = null;
  }, [style]);

  useLayoutEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let pointer: number | undefined;
    function reset() {
      motion.current?.cancel();
      motion.current = null;
      pointer = undefined;
    }
    function down(event: PointerEvent) {
      const canvas = event.target;
      const node = root.current;
      if (!node || !Object.hasOwn(tips, node.dataset.cursorTool ?? "") || reduced.matches
        || event.pointerType === "touch" || !event.isPrimary || event.button !== 0
        || !(canvas instanceof HTMLCanvasElement) || !node.contains(canvas)
        || !canvas.matches(".excalidraw__canvas.interactive")) return;
      pointer = event.pointerId;
      const animation = motion.current;
      if (animation && (animation.effect as KeyframeEffect).target === canvas) {
        animation.updatePlaybackRate(1);
        animation.play();
        return;
      }
      animation?.cancel();
      motion.current = canvas.animate(["ready", "lower", "near", "touch", "drawing"].map(name => ({
        "--tool-press": `var(--tool-${name})`,
      })), { id: "tool-contact", duration: 90, fill: "both" });
    }
    function up(event: PointerEvent) {
      if (pointer !== event.pointerId) return;
      pointer = undefined;
      const animation = motion.current;
      // A release before the first frame must not rewind from the far end.
      if (!animation?.currentTime) return reset();
      animation.updatePlaybackRate(-1);
      animation.play();
    }
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("blur", reset);
    reduced.addEventListener("change", reset);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("blur", reset);
      reduced.removeEventListener("change", reset);
    };
  }, [root]);
}

function nib(paths: Record<string, string>, color: string) {
  return Object.entries(paths).map(([part, d]) => {
    const fill = part === "tip" ? paletteColor(color) : part === "band" ? "#8996a2" : ink;
    return `<path d="${d}" fill="${fill}"/>`;
  }).join("");
}

const cross = outline('<path d="M2 7h10M7 2v10"/>');

export function canvasToolCursor(tool: CanvasTool, context: CanvasToolContext) {
  function styles(ready: string, drawing: string) {
    return { "--tool-ready": ready, "--tool-drawing": drawing } as CSSProperties;
  }
  switch (tool) {
    case "pen":
      return contactCursor(tool, nib(pencilPaths, context.penColor));
    case "marker":
      return contactCursor(tool, nib(highlighterPaths, context.markerColor));
    case "eraser":
      return contactCursor(tool, eraser);
    case "text":
      return styles(textCursor, "text");
    case "shape": {
      const icon = shapeIcons[context.shape];
      const fill = context.shapeFill === "empty" ? "" :
        `<g opacity="${context.shapeFill === "solid" ? 1 : .24}">${icon.filled}</g>`;
      const stroke = context.shapeBorder?.color ?? shapeStrokeColor(context.shapeFill, context.shapeColor, context.shapeBorder?.width);
      const outline = '<g fill="' + paletteColor(stroke) + '">' + icon.regular + '</g>';
      const shape = uprightBadge(fill + outline, paletteColor(context.shapeColor));
      return styles(cursor(point + shape, target.x, target.y), cursor(cross, 7, 7));
    }
  }
}
