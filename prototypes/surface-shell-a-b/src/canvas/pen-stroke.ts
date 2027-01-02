import type { StrokePoint } from "./stroke-sampling";

export const penRole = "ink-pen";
export const penProfile = { role: penRole, penGeometryVersion: 3 } as const;

// Reconstruct only the recognized rendering profile for public surfaces.
// Never forward an element's private custom data.
export function penRenderingProfile(data?: Record<string, unknown> | null) {
  return data?.role === penRole && data.penGeometryVersion === penProfile.penGeometryVersion
    ? { penGeometryVersion: penProfile.penGeometryVersion } : {};
}

export function restorePenProfile<T extends object>(element: T) {
  if ("penGeometryVersion" in element && element.penGeometryVersion === penProfile.penGeometryVersion) {
    const { penGeometryVersion, ...native } = element;
    return { ...native, customData: { ...penProfile } };
  }
  return element;
}

export const penPressure = 0.5;
// Excalidraw 0.18.1 uses size=strokeWidth*4.25 and a sine pressure easing.
// A fixed .5 pressure has radius=size*sin(pi/4). Calibrate physical diameter,
// not the engine's pressure-dependent strokeWidth setting.
const fixedPressureScale = 8.5 * Math.sin(Math.PI / 4);
export const penEngineWidth = (diameter: number) => diameter / fixedPressureScale;
export const penRenderedDiameter = (engineWidth: number) => engineWidth * fixedPressureScale;
export const penDiameter = (toolWidth: number) => toolWidth * 2;

/** Native freedraw centerline. No custom outline, polygon union or second paint
 * path. The engine already supplies local smoothing and round joins/caps. */
export function penGeometry(input: readonly StrokePoint[], tip = input[input.length - 1]) {
  if (!input.length) throw new Error("A pen needs at least one point.");
  const last = input[input.length - 1];
  const appendTip = last[0] !== tip[0] || last[1] !== tip[1];
  let minX = tip[0], minY = tip[1], maxX = tip[0], maxY = tip[1];
  for (const [x, y] of input) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const points = input.map(([x, y]): [number, number] => [x - minX, y - minY]);
  if (appendTip) points.push([tip[0] - minX, tip[1] - minY]);
  // Native freehand needs two endpoints even for a tap. A zero-length stroke
  // produces a round cap at the actual contact, not an artificial diagonal.
  if (points.length === 1) points.push([...points[0]]);
  return {
    x: minX, y: minY, width: maxX - minX, height: maxY - minY,
    points, pressures: new Array<number>(points.length).fill(penPressure), simulatePressure: false,
    // Excalidraw clears this transient flag on restore. Keeping it null during
    // BOTH drawing and commit makes native preview/export/reload identical.
    // The v3 renderer always includes the tip, independent of this flag.
    lastCommittedPoint: null,
  };
}
