import { materialRaster } from "../material-preview";
import { audioPlayerHeight, audioPlayerWidth } from './audio-embed';
import { videoPlayerHeight, videoPlayerWidth } from './video-embed';
import { youtubePlayerHeight, youtubePlayerWidth } from './youtube-embed';
import { getInteractiveHtmlPlacementSize } from './interactive-html-embed';
import type { CanvasImageAsset, CanvasInteractiveHtmlAsset } from './canvas-port';
import { htmlPagePlacement } from './interactive-html-pages';
import { canvasLinkSize } from './canvas-link';
import type { LessonMaterial } from '../lesson-materials';

const importedImageMaxHeight = 720;
const importedImageMaxWidth = 920;

export function interactiveHtmlMaterialSize(asset: Pick<CanvasInteractiveHtmlAsset, "defaultViewport" | "print">) {
  return asset.print?.layout === "shared-pages"
    ? htmlPagePlacement(asset.print.orientation)
    : getInteractiveHtmlPlacementSize(asset.defaultViewport, asset.print);
}

export function displaySize(asset: Pick<CanvasImageAsset, "pixelWidth" | "pixelHeight">) {
  const scale = Math.min(
    importedImageMaxWidth / asset.pixelWidth,
    importedImageMaxHeight / asset.pixelHeight,
    1,
  );
  return {
    height: asset.pixelHeight * scale,
    width: asset.pixelWidth * scale,
  };
}

type Size = { width: number; height: number };
export type MaterialSizeHint = {
  provider?: 'youtube';
  linkLabelLength?: number;
  orientation?: 'portrait' | 'landscape';
  defaultViewport?: Size;
};
type Source = MaterialSizeHint & { kind: string; name: string; pdf?: boolean };

// Resolve once at pickup. Never decode, open a document or measure text during dragover.
export function materialDropSize(source: LessonMaterial | Source, row: Element): Size | undefined {
  const {kind} = source;
  if (kind === 'audio') return {width: audioPlayerWidth, height: audioPlayerHeight};
  if (kind === 'video') return {width: videoPlayerWidth, height: videoPlayerHeight};
  if (kind === 'link') {
    if (source.provider === 'youtube') return {width: youtubePlayerWidth, height: youtubePlayerHeight};
    const length = 'linkLabelLength' in source ? source.linkLabelLength : undefined;
    return canvasLinkSize(length ?? [...source.name.trim()].length);
  }
  if (kind === 'interactive' && 'print' in source) return interactiveHtmlMaterialSize(source);
  const image = row.querySelector('img');
  const pixels = materialRaster(row) ?? (image?.naturalWidth && image.naturalHeight
    ? {width: image.naturalWidth, height: image.naturalHeight} : undefined);
  if (kind === 'worksheet') return htmlPagePlacement(source.orientation ?? (pixels && pixels.width > pixels.height ? 'landscape' : 'portrait'));
  if (kind === 'interactive') {
    const viewport = source.defaultViewport ?? pixels;
    return viewport && interactiveHtmlMaterialSize({defaultViewport: viewport, print: null});
  }
  // The drop point anchors the first page, with later pages laid out to its right.
  if (pixels && (kind === 'image' || kind === 'pdf' || ('pdf' in source && source.pdf))) {
    return displaySize({pixelWidth: pixels.width, pixelHeight: pixels.height});
  }
}
