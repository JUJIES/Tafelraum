import { newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { audioPlayerHeight, audioPlayerRoundness, audioPlayerWidth } from "./audio-embed";
import type { CanvasAudioAsset, CanvasTheme } from "./canvas-port";
import { isDefaultLinkStyle, linkColors } from "./canvas-link";
import { penRole } from "./pen-stroke";
import { adaptiveTextColors, themeRichText } from "./rich-text";
import { richTextOf } from "./rich-text-scene";
import { annotationColorFollowsCanvas, isNeutralTextColor } from "./text-background-color";
import { getYouTubePlaceholderPatch } from "./youtube-embed";

export const foregroundColor: Record<CanvasTheme, string> = {
  light: "#1b222b",
  dark: "#f4f3ef",
};

const standardInkColors = new Set(["#1b1b1f", "#1b222b", "#26323f", "#f4f3ef"]);
const supportedAudioMimeTypes = new Set<CanvasAudioAsset["mimeType"]>([
  "audio/mpeg",
  "audio/mp4",
  "audio/aac",
  "audio/wav",
  "audio/ogg",
  "audio/webm",
  "audio/flac",
]);
const legacyAudioPlayerHeight = 124;

function refreshAudioPlayer(element: ExcalidrawElement) {
  if (element.customData?.materialKind !== "audio") return element;

  const archiveMaterialPath = element.customData.archiveMaterialPath;
  const fileName = element.customData.sourceFileName;
  const lessonId = element.customData.sourceLessonId;
  const materialPath = element.customData.sourceMaterialPath;
  const mimeType = element.customData.sourceMimeType;
  if (
    typeof archiveMaterialPath !== "string"
    || typeof fileName !== "string"
    || typeof lessonId !== "string"
    || typeof materialPath !== "string"
    || typeof mimeType !== "string"
    || !supportedAudioMimeTypes.has(mimeType as CanvasAudioAsset["mimeType"])
  ) return element;

  const hasLegacyDefaultGeometry = Math.abs(element.width - audioPlayerWidth) < 0.01
    && Math.abs(element.height - legacyAudioPlayerHeight) < 0.01;
  const hasCurrentRoundness = element.roundness?.type === audioPlayerRoundness.type
    && element.roundness.value === audioPlayerRoundness.value;
  const hasGenerationData = "generationData" in element.customData;
  const isCleanPlaceholder = element.type === "rectangle"
    && !hasLegacyDefaultGeometry
    && hasCurrentRoundness
    && element.backgroundColor === "transparent"
    && element.strokeColor === "transparent"
    && element.fillStyle === "solid"
    && element.opacity === 100
    && element.roughness === 0
    && element.strokeWidth === 2
    && !hasGenerationData;
  if (isCleanPlaceholder) return element;

  const { generationData: _generationData, ...customData } = element.customData;
  return newElementWith<ExcalidrawElement>(element, {
    type: "rectangle",
    ...(hasLegacyDefaultGeometry ? {
      height: audioPlayerHeight,
      y: element.y + (legacyAudioPlayerHeight - audioPlayerHeight) / 2,
    } : {}),
    backgroundColor: "transparent",
    customData,
    fillStyle: "solid",
    opacity: 100,
    roughness: 0,
    roundness: audioPlayerRoundness,
    strokeColor: "transparent",
    strokeWidth: 2,
  });
}

function refreshYouTubePlayer(element: ExcalidrawElement) {
  const patch = getYouTubePlaceholderPatch(element);
  return patch ? newElementWith<ExcalidrawElement>(element, patch) : element;
}

export function applyThemeInk(elements: readonly ExcalidrawElement[], theme: CanvasTheme, background?: string) {
  const links = new Map(elements.filter(e => e.type === "rectangle" && e.link).map(e => [e.id, e]));
  const recolor = new Set<string>();
  const chip = linkColors(theme, background);
  for (const text of elements) {
    if (text.type !== "text" || !text.containerId || !text.link || !text.originalText?.startsWith("↗  ")) continue;
    const box = links.get(text.containerId);
    if (!box || box.link !== text.link || !isDefaultLinkStyle(box, text.strokeColor)) continue;
    if (box.backgroundColor !== chip.backgroundColor) {
      recolor.add(box.id);
      recolor.add(text.id);
    }
  }
  const strokeColor = foregroundColor[theme];
  return elements.map((element) => {
    if (recolor.has(element.id)) return newElementWith(element, element.type === "text"
      ? { strokeColor: chip.textColor }
      : { backgroundColor: chip.backgroundColor, strokeColor: chip.strokeColor });
    if (!annotationColorFollowsCanvas(element)) return element;
    let themedElement = (standardInkColors.has(element.strokeColor)
      || (element.type === "text" && adaptiveTextColors.has(element.strokeColor.toLowerCase()))
      || (element.type === "freedraw" && element.customData?.role === penRole && isNeutralTextColor(element.strokeColor))) && element.strokeColor !== strokeColor
      ? newElementWith(element, { strokeColor })
      : element;
    const richText = richTextOf(element);
    if (richText) {
      const next = themeRichText(richText, strokeColor);
      if (next !== richText) themedElement = newElementWith(themedElement, {
        customData: { ...themedElement.customData, richText: next },
      });
    }
    return refreshYouTubePlayer(refreshAudioPlayer(themedElement));
  });
}
