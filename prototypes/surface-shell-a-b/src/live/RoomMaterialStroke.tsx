import { NativePenPath } from "../canvas/NativePenPath";
import type { RoomMaterialAnnotation } from "../canvas/interactive-html-live";

export function RoomMaterialStroke({ annotation }: { annotation: Extract<RoomMaterialAnnotation, { kind: "stroke" }> }) {
  if (annotation.nativeInk) return <NativePenPath {...annotation} ink={annotation.nativeInk} />;
  return <polyline fill={annotation.fillColor ?? "none"} opacity={annotation.opacity}
    points={annotation.points.map(point => point.join(",")).join(" ")} stroke={annotation.strokeColor}
    strokeLinecap="round" strokeLinejoin="round" strokeWidth={annotation.strokeWidth} />;
}
