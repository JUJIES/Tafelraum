import { restorePenProfile } from "./pen-stroke";
import { useMemo } from "react";
import { getFreeDrawSvgPath } from "@excalidraw/excalidraw";
import type { ExcalidrawFreeDrawElement } from "@excalidraw/excalidraw/element/types";
import type { InteractiveHtmlStrokeAnnotation } from "./interactive-html-annotations";

type PenPathProps = Pick<InteractiveHtmlStrokeAnnotation,
  "x" | "y" | "angle" | "width" | "height" | "opacity" | "strokeColor"> & {
  ink: NonNullable<InteractiveHtmlStrokeAnnotation["nativeInk"]>;
};

export function NativePenPath({ ink, x, y, angle, width, height, opacity, strokeColor }: PenPathProps) {
  const path = useMemo(() => getFreeDrawSvgPath(restorePenProfile(ink) as ExcalidrawFreeDrawElement), [ink]);
  return <path d={path}
    transform={`translate(${x} ${y}) rotate(${angle * 180 / Math.PI}) translate(${-width / 2} ${-height / 2})`}
    fill={strokeColor} opacity={opacity} />;
}
