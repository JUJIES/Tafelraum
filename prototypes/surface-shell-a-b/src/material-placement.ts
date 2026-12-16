import type { CanvasImageAsset, CanvasPort, CanvasViewportPoint } from "./canvas/canvas-port";
import { t } from "./i18n/translate";
import { loadMaterialRemovals, saveLessonMaterialLink, uploadLessonMaterial, type LessonMaterial } from "./lesson-materials";
import { materialFilesToCanvasImages } from "./material-import";

export type PlacementInput = { files: readonly File[] } | { url: string; label?: string };

// Keep both the archive write and the placement on the original lesson and port.
export async function placeLessonMaterial(canvasPort: CanvasPort, lessonId: string, input: PlacementInput,
  point: CanvasViewportPoint | undefined, signal: AbortSignal) {
  async function applyRemovals() {
    const removals = await loadMaterialRemovals(signal);
    signal.throwIfAborted();
    await canvasPort.applyArchiveMaterialRemovals(removals);
    signal.throwIfAborted();
  }

  if ("url" in input) {
    const saved = await saveLessonMaterialLink(lessonId, input.url, signal);
    await applyRemovals();
    placeLink(canvasPort, saved.material, saved.archiveMaterialPath, point, input.label);
    return;
  }

  const visualAssets: CanvasImageAsset[] = [];
  let mediaIndex = 0;
  for (const file of input.files) {
    signal.throwIfAborted();
    const uploaded = await uploadLessonMaterial(lessonId, file, signal);
    await applyRemovals();
    if (uploaded.material.kind === "audio" || uploaded.material.kind === "video") {
      const offset = mediaIndex++ * 28;
      placeMedia(canvasPort, uploaded.material, uploaded.archiveMaterialPath, lessonId,
        point && {clientX: point.clientX + offset, clientY: point.clientY + offset});
      continue;
    }
    if (uploaded.material.kind !== "image" && uploaded.material.kind !== "pdf") {
      throw new Error(t("Die Datei wurde nicht als unterstütztes Material erkannt."));
    }
    const archivedFile = new File([file], uploaded.material.name, {
      type: uploaded.material.mimeType,
      lastModified: file.lastModified,
    });
    const assets = await materialFilesToCanvasImages([archivedFile]);
    visualAssets.push(...assets.map((asset) => ({
      ...asset,
      source: {
        ...asset.source,
        archiveMaterialPath: uploaded.archiveMaterialPath,
        fileName: uploaded.material.name,
      },
    })));
  }
  signal.throwIfAborted();
  if (visualAssets.length > 0) await canvasPort.placeImages(visualAssets, point, signal);
}

export function placeMedia(port: CanvasPort, material: Extract<LessonMaterial, {kind: "audio" | "video"}>,
  archiveMaterialPath: string, lessonId: string, point?: CanvasViewportPoint) {
  const asset = {archiveMaterialPath, fileName: material.name, lessonId, materialPath: material.path};
  if (material.kind === "audio") port.placeAudio({...asset, mimeType: material.mimeType}, point);
  else port.placeVideo({...asset, mimeType: material.mimeType}, point);
}

export function placeLink(port: CanvasPort, material: Extract<LessonMaterial, {kind: "link"}>,
  archiveMaterialPath: string, point?: CanvasViewportPoint, label?: string) {
  const source = {archiveMaterialPath, url: material.url};
  if (material.provider === "youtube") {
    port.placeYouTube({...source, title: material.name, videoId: material.videoId}, point);
  } else {
    port.placeLink({...source, label: label?.trim() || material.name}, point);
  }
}
