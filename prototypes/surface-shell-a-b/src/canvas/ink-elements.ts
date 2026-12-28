import { newFreeDrawElement, newLinearElement } from "@excalidraw/excalidraw";
import type { ExcalidrawFreeDrawElement, ExcalidrawLinearElement } from "@excalidraw/excalidraw/element/types";
import { markerOpacity, markerRole, type markerGeometry } from "./marker-stroke.ts";
import { penEngineWidth, penRole, type penGeometry } from "./pen-stroke.ts";

// Both surfaces build native ink from local geometry. Never spread a Room
// command into an element. The host validates its ID and gesture separately.
export function penElement(color: string, width: number, geometry: ReturnType<typeof penGeometry>) {
  return newFreeDrawElement({
    type: "freedraw", ...geometry, points: geometry.points as ExcalidrawFreeDrawElement["points"],
    strokeColor: color, strokeWidth: penEngineWidth(width), backgroundColor: "transparent",
    roughness: 0, roundness: null, opacity: 100,
    customData: { role: penRole, penGeometryVersion: 2 },
  });
}

export function markerElement(color: string, geometry: ReturnType<typeof markerGeometry>) {
  return newLinearElement({
    type: "line", ...geometry, points: geometry.points as ExcalidrawLinearElement["points"],
    backgroundColor: color, fillStyle: "solid", strokeColor: "transparent", strokeWidth: 0,
    roughness: 0, roundness: null, opacity: markerOpacity,
    customData: { role: markerRole, markerGeometryVersion: 4 },
  });
}
