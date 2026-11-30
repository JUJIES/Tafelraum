import { isIndependentCanvasShape } from "./image-annotation-selection.ts";

type MaterialAnnotationTarget = {
  angle: number;
  customData?: Record<string, unknown>;
  height: number;
  id: string;
  isDeleted?: boolean;
  type: string;
  width: number;
  x: number;
  y: number;
};

export function isMaterialAnnotationTarget(element: MaterialAnnotationTarget) {
  return !element.isDeleted
    && ((element.type === "image" && element.customData?.role !== "rich-text-rendition-v1")
      || element.customData?.materialKind === "interactive-html"
      || element.customData?.surfaceKind === "embedded-app");
}

export type InkBounds = Pick<MaterialAnnotationTarget, "x" | "y" | "width" | "height" | "angle">;

function localPoint(element: InkBounds, point: { x: number; y: number }) {
  const centerX = element.x + element.width / 2;
  const centerY = element.y + element.height / 2;
  const deltaX = point.x - centerX;
  const deltaY = point.y - centerY;
  const cos = Math.cos(element.angle);
  const sin = Math.sin(element.angle);
  const localX = deltaX * cos + deltaY * sin;
  const localY = -deltaX * sin + deltaY * cos;

  return [localX, localY] as const;
}

export function materialContainsPoint(element: InkBounds, point: { x: number; y: number }, margin = 0) {
  const [localX,localY] = localPoint(element, point);
  return Math.abs(localX) <= Math.abs(element.width) / 2 + margin
    && Math.abs(localY) <= Math.abs(element.height) / 2 + margin;
}

/** Fraction of the segment inside the target, starting at the previous in-bounds tip. */
export function inkExitFraction(bounds: InkBounds, from: readonly [number, number], to: {x:number;y:number}) {
  const end = localPoint(bounds, to);
  const half = [Math.abs(bounds.width)/2, Math.abs(bounds.height)/2];
  if (end.every((coordinate, axis) => Math.abs(coordinate) <= half[axis])) return 1;
  const start = localPoint(bounds, {x:from[0], y:from[1]});
  let fraction = 1;
  for (const [axis, coordinate] of end.entries()) {
    if (Math.abs(coordinate) > half[axis]) {
      const edge = Math.sign(coordinate) * half[axis];
      fraction = Math.min(fraction, (edge - start[axis]) / (coordinate - start[axis]));
    }
  }
  return Math.max(0, fraction);
}

export function findTopmostMaterialAnnotationTargetAtPoint(
  elements: readonly MaterialAnnotationTarget[],
  point: { x: number; y: number },
) {
  for (let index = elements.length - 1; index >= 0; index -= 1) {
    const element = elements[index];
    if (isMaterialAnnotationTarget(element) && materialContainsPoint(element, point)) return element;
  }
  return null;
}

export function shapeContainsPoint(element: MaterialAnnotationTarget, point: { x: number; y: number }) {
  if (!isIndependentCanvasShape(element) || element.isDeleted) return false;
  const centerX = element.x + element.width / 2;
  const centerY = element.y + element.height / 2;
  const deltaX = point.x - centerX;
  const deltaY = point.y - centerY;
  const cos = Math.cos(element.angle);
  const sin = Math.sin(element.angle);
  const localX = deltaX * cos + deltaY * sin;
  const localY = -deltaX * sin + deltaY * cos;
  const halfWidth = Math.abs(element.width) / 2;
  const halfHeight = Math.abs(element.height) / 2;
  if (halfWidth === 0 || halfHeight === 0) return false;
  if (element.type === "ellipse") return (localX / halfWidth) ** 2 + (localY / halfHeight) ** 2 <= 1;
  if (element.type === "diamond") return Math.abs(localX) / halfWidth + Math.abs(localY) / halfHeight <= 1;
  return Math.abs(localX) <= halfWidth && Math.abs(localY) <= halfHeight;
}

export function findTopmostCanvasAnnotationTargetAtPoint(
  elements: readonly MaterialAnnotationTarget[],
  point: { x: number; y: number },
) {
  for (let index = elements.length - 1; index >= 0; index -= 1) {
    const element = elements[index];
    if (shapeContainsPoint(element, point) || (isMaterialAnnotationTarget(element) && materialContainsPoint(element, point))) return element;
  }
  return null;
}
