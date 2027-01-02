import { withoutRetiredCovers } from "./retired-covers";
import { matchOpeningImages } from "./neighbor-images";
import { markOpeningImages } from "./opening-images";
import {markOpeningStroke} from "./opening-ink";
import { convertToExcalidrawElements, FONT_FAMILY } from "@excalidraw/excalidraw";
import type { FileId } from "@excalidraw/excalidraw/element/types";
import type { BinaryFileData, DataURL, ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import { pruneRemovedMaterials, type MaterialRemoval } from "../../material-removal.mjs";
import transportImage from "../assets/demo/transport-set.png";
import { fileCanvasRevision } from "../archive-file-persistence";
import { t } from "../i18n/translate";
import type { LessonSeed } from "../lesson-catalog";
import { loadMaterialRemovals } from "../lesson-materials";
import { beginSnapshotRead, loadCanvasFiles, loadCanvasSnapshot, type ResolveCanvasRecovery } from "./canvas-persistence";
import type { CanvasTheme } from "./canvas-port";
import { applyThemeInk, foregroundColor } from "./canvas-scene-theme";
import { isMaterialClip, readClipFrames, restoreAreaClip, type PresentationClip } from "./clip-frames";
import { prepareCanvasAnnotationGroups, restoreCanvasAnnotationsAfterEraser } from "./image-annotation-groups";
import { normalizeInteractiveHtmlFrameGeometry } from "./interactive-html-frame-geometry";
import { readStoredInteractiveHtmlStates, type StoredInteractiveHtmlStates } from "./interactive-html-persistence";
import { cachedRichTextScene, richTextImageSourceId } from "./rich-text-scene";
import { referencedImageFileIds } from "./scan-enhancement";

const transportFileId = "tafelraum-transport-set" as FileId;
export const defaultTextSize = 28;

let transportFilePromise: Promise<BinaryFileData> | null = null;

async function blobToDataUrl(blob: Blob) {
  return new Promise<DataURL>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result as DataURL), { once: true });
    reader.addEventListener("error", () => reject(reader.error), { once: true });
    reader.readAsDataURL(blob);
  });
}

async function loadTransportFile(): Promise<BinaryFileData> {
  if (!transportFilePromise) {
    transportFilePromise = (async (): Promise<BinaryFileData> => {
      const response = await fetch(transportImage);
      if (!response.ok) throw new Error(t("Transportmaterial konnte nicht geladen werden ({0}).", response.status));

      const blob = await response.blob();
      return {
        id: transportFileId,
        mimeType: "image/png",
        dataURL: await blobToDataUrl(blob),
        created: Date.now(),
      };
    })().catch((error: unknown) => {
      transportFilePromise = null;
      throw error;
    });
  }
  return transportFilePromise!;
}

function createSeedElements(theme: CanvasTheme, seed: LessonSeed) {
  const elements = convertToExcalidrawElements([
    ...(seed.prompt.trim() ? [{
      type: "text",
      x: 110,
      y: 80,
      text: seed.prompt,
      fontFamily: FONT_FAMILY.Nunito,
      fontSize: 42,
      strokeColor: foregroundColor[theme],
      customData: { role: "lesson-prompt" },
    } as const, {
      type: "line",
      x: 110,
      y: 205,
      points: [[0, 0], [76, 0]],
      strokeColor: "#f0b800",
      strokeWidth: 4,
      roughness: 0,
      customData: { role: "lesson-prompt-accent" },
    } as const] : []),
    ...(seed.notes ? [{
      type: "text" as const,
      x: 110,
      y: 260,
      text: seed.notes,
      fontFamily: FONT_FAMILY.Nunito,
      fontSize: 26,
      strokeColor: foregroundColor[theme],
      customData: { role: "lesson-notes" },
    }] : []),
    ...(seed.showTransportImage ? [{
      type: "image",
      x: 760,
      y: 240,
      width: 640,
      height: 427,
      fileId: transportFileId,
      status: "saved",
      customData: { assetId: "transport-set" },
    } as const] : []),
  ]);
  return prepareCanvasAnnotationGroups(elements).elements;
}

// Start the two archive requests together after the source save and target
// checks. Only the matching mounted editor may consume this pair, once.
export function beginSceneRead(lessonId: string) {
  const revision = fileCanvasRevision(lessonId);
  let pending: {board: ReturnType<typeof beginSnapshotRead>; removals: Promise<MaterialRemoval[]>} | undefined = {
    board: beginSnapshotRead(lessonId),
    removals: loadMaterialRemovals(),
  };
  // An abandoned mount must not produce an unhandled rejection. The original
  // promise still rejects before board adoption when the editor takes it.
  void pending.removals.catch(() => {});
  return {
    take(target: string) {
      const current = pending;
      pending = undefined;
      return target === lessonId && fileCanvasRevision(target) === revision ? current : undefined;
    },
  };
}

export type OpeningScene = ReturnType<typeof beginSceneRead>;

export async function buildInitialData(
  theme: CanvasTheme,
  canvasBackgroundColor: string,
  lessonId: string,
  seed: LessonSeed,
  receiveRemovals: (removals: MaterialRemoval[]) => void,
  receiveStoredState: (clips: PresentationClip[], interactiveHtmlStates: StoredInteractiveHtmlStates) => void,
  resolveRecovery?: ResolveCanvasRecovery,
  opening?: OpeningScene,
  onDraft?: () => void,
): Promise<ExcalidrawInitialDataState> {
  const prepared = opening?.take(lessonId);
  const removalRead = prepared?.removals ?? loadMaterialRemovals();
  const loadedSnapshot = await loadCanvasSnapshot(lessonId, resolveRecovery, removalRead.then(receiveRemovals), prepared?.board, onDraft);
  const removals = await removalRead;
  const snapshot = loadedSnapshot ? pruneRemovedMaterials(loadedSnapshot, removals, lessonId) : null;
  const snapshotElements = snapshot?.elements
    ? normalizeInteractiveHtmlFrameGeometry(withoutRetiredCovers(restoreCanvasAnnotationsAfterEraser(snapshot.elements).elements))
    : null;
  const elements = (snapshotElements ? applyThemeInk(snapshotElements, theme) : createSeedElements(theme, seed))
    .filter(element => !richTextImageSourceId(element));
  receiveStoredState(
    readClipFrames(snapshot?.clips).map(clip => isMaterialClip(clip) ? clip : restoreAreaClip(clip,elements)),
    readStoredInteractiveHtmlStates(snapshot?.interactiveHtmlStates),
  );
  const referencedFileIds = [...new Set(elements.flatMap((element) => (
    referencedImageFileIds(element).filter((fileId) => fileId !== transportFileId)
  )))];
  const needsTransportFile = elements.some((element) => (
    element.type === "image" && !element.isDeleted && element.fileId === transportFileId
  ));
  const [storedFiles, transportFile] = await Promise.all([
    loadCanvasFiles(lessonId, referencedFileIds, (files, caching) => {
      const openingFiles = Object.values(files);
      matchOpeningImages(lessonId, openingFiles);
      markOpeningImages(openingFiles, caching && import.meta.env?.PROD);
    }),
    needsTransportFile ? loadTransportFile() : Promise.resolve(null),
  ]);

  const preparedElements = prepareCanvasAnnotationGroups(elements).elements;
  for (const element of preparedElements) {
    if (element.type === "freedraw" && !element.isDeleted) markOpeningStroke(element.points);
  }
  const warm = snapshotElements && cachedRichTextScene(preparedElements, snapshotElements, document.fonts);
  const files = warm?.files.length || transportFile ? { ...storedFiles } : storedFiles;
  if (transportFile) files[transportFileId] = transportFile;
  if (warm) for (const file of warm.files) files[file.id] = file;
  return {
    elements: warm?.elements ?? preparedElements,
    appState: {
      ...snapshot?.viewport,
      activeTool: {
        type: "hand",
        customType: null,
        lastActiveTool: null,
        locked: false,
      },
      currentItemFontSize: defaultTextSize,
      viewBackgroundColor: canvasBackgroundColor,
    },
    files,
    scrollToContent: !snapshot,
  };
}
