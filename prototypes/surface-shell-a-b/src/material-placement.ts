import { archiveImagePaste, readImageClipboardScene, type ImageClipboardScene } from "./canvas/archive-image-paste";
import { internalSceneForPastedImage } from "./canvas/internal-image-clipboard";
import { pasteEditableScene } from "./canvas/editable-image-paste";
import type { CanvasImageAsset, CanvasPort, CanvasViewportPoint } from "./canvas/canvas-port";
import { t } from "./i18n/translate";
import { lessonMaterialToFile, loadMaterialRemovals, saveLessonMaterialLink, uploadLessonMaterial, type LessonMaterial } from "./lesson-materials";
import { materialFilesToCanvasImages, type ImportPreview, type ImportProgress } from "./material-import";

type ArchivePlacement = {
  sourceLessonId: string;
  material: LessonMaterial;
  archiveMaterialPath?: string;
};

export type PlacementInput = { files: readonly File[]; archiveOnly?: boolean } | { url: string; label?: string } | ArchivePlacement
  | {target: Element; image: File | ImageClipboardScene};

// Keep both the archive write and the placement on the original lesson and port.
export async function placeLessonMaterial(canvasPort: CanvasPort, lessonId: string, input: PlacementInput,
  point: CanvasViewportPoint | undefined, signal: AbortSignal, preview?: ImportPreview, onPage?: ImportProgress["onPage"]) {
  const anchor = point && canvasPort.anchorMaterialDrop(point);
  if ("image" in input) {
    // Register the entire paste before fingerprinting, including the ordinary file fallback.
    const {target, image} = input;
    const prepare = async () => {
      const copy = image instanceof File ? await internalSceneForPastedImage(image) : null;
      signal.throwIfAborted();
      const scene = image instanceof File ? copy && readImageClipboardScene(copy.sceneText) : image;
      if (!scene || copy?.lessonId === lessonId) return scene;
      const archived = await archiveImagePaste(scene, lessonId, copy?.lessonId, signal);
      await applyRemovals(canvasPort, signal);
      return archived;
    };
    if (await pasteEditableScene(target, prepare(), point, signal)) return;
    if (!(image instanceof File)) throw new Error(t("Die Bilddaten sind nicht verfügbar."));
    return placeFiles(canvasPort, lessonId, [image], anchor, signal, false, preview, onPage);
  }

  if ("material" in input) return placeArchivedMaterial(canvasPort, input, anchor, signal, onPage);
  if ("url" in input) {
    const saved = await saveLessonMaterialLink(lessonId, input.url, signal);
    await applyRemovals(canvasPort, signal);
    placeLink(canvasPort, saved.material, saved.archiveMaterialPath, anchor?.(), input.label);
    return;
  }

  return placeFiles(canvasPort, lessonId, input.files, anchor, signal, input.archiveOnly, preview, onPage);
}

async function placeFiles(canvasPort: CanvasPort, lessonId: string, files: readonly File[],
  anchor: (() => CanvasViewportPoint) | undefined, signal: AbortSignal, archiveOnly = false, preview?: ImportPreview, onPage?: ImportProgress["onPage"]) {
  const visualAssets: CanvasImageAsset[] = [];
  let mediaIndex = 0;
  for (const file of files) {
    signal.throwIfAborted();
    const uploaded = await uploadLessonMaterial(lessonId, file, signal);
    await applyRemovals(canvasPort, signal);
    if (archiveOnly) continue;
    if (uploaded.material.kind === "audio" || uploaded.material.kind === "video") {
      const target = anchor?.();
      const offset = mediaIndex++ * 28;
      placeMedia(canvasPort, uploaded.material, uploaded.archiveMaterialPath, lessonId,
        target && {...target, clientX: target.clientX + offset, clientY: target.clientY + offset});
      continue;
    }
    if (uploaded.material.kind !== "image" && uploaded.material.kind !== "pdf") {
      throw new Error(t("Die Datei wurde nicht als unterstütztes Material erkannt."));
    }
    const archivedFile = new File([file], uploaded.material.name, {
      type: uploaded.material.mimeType,
      lastModified: file.lastModified,
    });
    const assets = await materialFilesToCanvasImages([archivedFile], files.length === 1 ? preview : undefined, {signal,onPage});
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
  if (visualAssets.length > 0) await canvasPort.placeImages(visualAssets, anchor, signal);
}

async function applyRemovals(port: CanvasPort, signal?: AbortSignal) {
  const removals = await loadMaterialRemovals(signal);
  signal?.throwIfAborted();
  await port.applyArchiveMaterialRemovals(removals);
  signal?.throwIfAborted();
}

export async function placeArchivedMaterial(canvasPort: CanvasPort,
  {sourceLessonId, material, archiveMaterialPath}: ArchivePlacement,
  point: CanvasViewportPoint | (() => CanvasViewportPoint | undefined) | undefined, signal?: AbortSignal, onPage?: ImportProgress["onPage"]) {
  await applyRemovals(canvasPort, signal);
  const placementPoint = () => typeof point === "function" ? point() : point;
  if (material.kind === "audio" || material.kind === "video") {
    if (!archiveMaterialPath) throw new Error(material.kind === "audio"
      ? t("Dem Audiomaterial fehlt der Archivpfad.") : t("Dem Videomaterial fehlt der Archivpfad."));
    placeMedia(canvasPort, material, archiveMaterialPath, sourceLessonId, placementPoint());
    return;
  }
  if (material.kind === "interactive") {
    if (!archiveMaterialPath) throw new Error(t("Dem interaktiven Material fehlt der Archivpfad."));
    canvasPort.placeInteractiveHtml({
      archiveMaterialPath,
      id: material.id,
      title: material.name,
      lessonId: sourceLessonId,
      entry: material.entry,
      print: material.print,
      defaultViewport: material.defaultViewport,
    }, placementPoint());
    return;
  }
  if (material.kind === "link") {
    if (!archiveMaterialPath) throw new Error(t("Dem Link fehlt der Archivpfad."));
    placeLink(canvasPort, material, archiveMaterialPath, placementPoint());
    return;
  }
  const file = await lessonMaterialToFile(sourceLessonId, material, signal);
  const assets = await materialFilesToCanvasImages([file],undefined,{signal,onPage});
  signal?.throwIfAborted();
  await canvasPort.placeImages(assets.map((asset) => ({
    ...asset,
    source: {
      ...asset.source,
      ...(archiveMaterialPath ? { archiveMaterialPath } : {}),
    },
  })), point, signal);
}

function placeMedia(port: CanvasPort, material: Extract<LessonMaterial, {kind: "audio" | "video"}>,
  archiveMaterialPath: string, lessonId: string, point?: CanvasViewportPoint) {
  const asset = {archiveMaterialPath, fileName: material.name, lessonId, materialPath: material.path};
  if (material.kind === "audio") port.placeAudio({...asset, mimeType: material.mimeType}, point);
  else port.placeVideo({...asset, mimeType: material.mimeType}, point);
}

function placeLink(port: CanvasPort, material: Extract<LessonMaterial, {kind: "link"}>,
  archiveMaterialPath: string, point?: CanvasViewportPoint, label?: string) {
  const source = {archiveMaterialPath, url: material.url};
  if (material.provider === "youtube") {
    port.placeYouTube({...source, title: material.name, videoId: material.videoId}, point);
  } else {
    port.placeLink({...source, label: label?.trim() || material.name}, point);
  }
}
