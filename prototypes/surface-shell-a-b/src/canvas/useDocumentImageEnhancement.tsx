import { useCallback, useEffect, useRef, useState } from "react";
import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { BinaryFileData, DataURL, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawImageElement, FileId } from "@excalidraw/excalidraw/element/types";
import { t } from "../i18n";
import { saveCanvasFiles } from "./canvas-persistence";
import type { NormalizedImageCropRect } from "./image-crop";
import { createScanEnhancedImage, readScanEnhancement, scanEnhancementKind, docResEnhancementKind, docResPerspectiveKind } from "./scan-enhancement";
import { DocumentImageEditor, requestDocumentImage, wholeDocumentPhoto, type DocumentImageResult, type DocumentImageSelection } from "./DocumentImageEditor";
import { documentImageCropAllowed, documentImageTargetUnchanged, centeredDocumentPerspective } from "./document-image-state";

export function useDocumentImageEnhancement(
  api: ExcalidrawImperativeAPI | null,
  lessonId: string,
  setCanvasActionError: (message: string | null) => void,
) {
  const scanEnhancementPending = useRef(false);
  const documentImageJob = useRef<{ controller: AbortController; image: ExcalidrawImageElement; cropAllowed: boolean } | null>(null);
  const [documentImageEditor, setDocumentImageEditor] = useState<{
    source: DataURL; result: DocumentImageResult | null; fixedRect: NormalizedImageCropRect | null; angle: number; mirrorX: boolean; mirrorY: boolean; saving: boolean; error: string | null;
  } | null>(null);
  useEffect(() => () => { documentImageJob.current?.controller.abort(); documentImageJob.current = null; }, []);
  const [enhancingImageId, setEnhancingImageId] = useState<ExcalidrawImageElement["id"] | null>(null);

  const closeDocumentImageEditor = useCallback(() => {
    documentImageJob.current?.controller.abort();
    documentImageJob.current = null;
    scanEnhancementPending.current = false;
    setDocumentImageEditor(null); setEnhancingImageId(null);
  }, []);

  useEffect(() => {
    if (!api) return;
    return api.onChange(() => {
      const job = documentImageJob.current;
      if (job && !documentImageTargetUnchanged(job.image, api.getSceneElements().find(element => element.id === job.image.id))) {
        closeDocumentImageEditor();
        setCanvasActionError("Das Bild wurde während der Verarbeitung verändert. Bitte erneut öffnen.");
      }
    });
  }, [api, closeDocumentImageEditor, setCanvasActionError]);

  const applyDocumentImage = useCallback(async (selection: DocumentImageSelection) => {
    const job = documentImageJob.current;
    const result = selection.image;
    if (!api || !job || !documentImageEditor || documentImageEditor.saving) return;
    setDocumentImageEditor(previous => previous ? { ...previous, saving: true, error: null } : previous);
    try {
      const validTarget = () => !job.controller.signal.aborted && documentImageJob.current === job
        && documentImageTargetUnchanged(job.image, api.getSceneElements().find(element => element.id === job.image.id))
        && (!job.cropAllowed || documentImageCropAllowed(job.image, api.getSceneElements()));
      if (!validTarget()) throw new Error(t("Das Bild oder seine Annotationen wurden verändert. Bitte erneut öffnen."));
      if (selection.originalDataURL && !job.cropAllowed) throw new Error(t("Dieses Bild besitzt gebundene Annotationen oder einen vorhandenen Zuschnitt."));
      const id = `tafelraum-scan-${crypto.randomUUID()}` as FileId;
      const file: BinaryFileData = { id, dataURL: result.dataURL, mimeType: 'image/png', created: Date.now() };
      const originalFile: BinaryFileData | null = selection.originalDataURL ? {id:`tafelraum-scan-${crypto.randomUUID()}` as FileId,
        dataURL:selection.originalDataURL,mimeType:'image/png',created:Date.now()} : null;
      const files = originalFile ? [file,originalFile] : [file];
      await saveCanvasFiles(lessonId, files);
      if (!validTarget()) throw new Error(t("Das Bild wurde verändert. Die Verbesserung wurde nicht angewandt."));
      api.addFiles(files);
      const image = job.image;
      const geometry = originalFile ? centeredDocumentPerspective(image,result) : {};
      documentImageJob.current = null; // This commit must not invalidate itself.
      api.updateScene({ elements: api.getSceneElementsIncludingDeleted().map(element => element.id === image.id
        ? newElementWith(image, { ...geometry, fileId: id, customData: { ...image.customData, assetId: id,
          scanEnhancement: originalFile ? {kind:docResPerspectiveKind,originalAssetId:originalFile.id,originalFileId:originalFile.id,
            enhancedFileId:id,sourceOriginalFileId:image.fileId}
            : { kind: docResEnhancementKind, originalAssetId: typeof image.customData?.assetId === 'string' ? image.customData.assetId : image.fileId,
            originalFileId: image.fileId } } }) : element), captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      closeDocumentImageEditor();
    } catch (error) {
      if (documentImageJob.current === job) setDocumentImageEditor(previous => previous ? { ...previous, saving: false,
        error: error instanceof Error ? error.message : t("Das Bild konnte nicht gespeichert werden.") } : previous);
    }
  }, [api, documentImageEditor, lessonId, closeDocumentImageEditor]);

  const toggleScanEnhancement = useCallback(async (imageId: ExcalidrawImageElement["id"]) => {
    if (!api || scanEnhancementPending.current) return;
    const target = api.getSceneElements().find((element) => element.id === imageId && element.type === "image");
    if (!target || target.type !== "image" || target.isDeleted || !target.fileId) return;

    // Excalidraw updates revisions in place during native drags. Keep the
    // starting revision independent for every asynchronous validation.
    const image = { ...target, fileId: target.fileId };
    scanEnhancementPending.current = true;
    setEnhancingImageId(image.id);
    setCanvasActionError(null);
    const job = { controller: new AbortController(), image, cropAllowed: documentImageCropAllowed(image, api.getSceneElements()) };
    documentImageJob.current = job;
    let editorOpened = false;
    try {
      const currentEnhancement = readScanEnhancement(image);
      if (currentEnhancement) {
        const targetFileId = currentEnhancement.kind === docResPerspectiveKind && image.fileId === currentEnhancement.originalFileId
          ? currentEnhancement.enhancedFileId : currentEnhancement.originalFileId;
        if (!api.getFiles()[targetFileId]) {
          throw new Error(t("Die Originaldarstellung ist nicht mehr verfügbar."));
        }
        const { scanEnhancement: _scanEnhancement, ...customData } = image.customData ?? {};
        documentImageJob.current = null;
        api.updateScene({
          elements: api.getSceneElements().map((element) => element.id === image.id
            ? newElementWith(image, {
                customData: {
                  ...customData,
                  assetId: currentEnhancement.kind === docResPerspectiveKind ? targetFileId : currentEnhancement.originalAssetId,
                  ...(currentEnhancement.kind === docResPerspectiveKind ? {scanEnhancement:currentEnhancement} : {}),
                },
                fileId: targetFileId,
              })
            : element),
          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
        });
        return;
      }

      const file = api.getFiles()[image.fileId];
      if (!file) throw new Error(t("Die Bilddaten sind nicht verfügbar."));
      const statusResponse = await fetch('/api/document-image/status', { signal: job.controller.signal });
      if (!statusResponse.ok) throw new Error(t("Die lokale Bildverbesserung ist nicht erreichbar."));
      const status = await statusResponse.json();
      if (job.controller.signal.aborted) return;
      if (status.configured) {
        const crop = image.crop;
        const fixedRect = job.cropAllowed ? null : crop ? { x: image.scale[0] === -1 ? 1-(crop.x+crop.width)/crop.naturalWidth : crop.x/crop.naturalWidth,
          y: image.scale[1] === -1 ? 1-(crop.y+crop.height)/crop.naturalHeight : crop.y/crop.naturalHeight,
          width: crop.width/crop.naturalWidth, height: crop.height/crop.naturalHeight } : wholeDocumentPhoto;
        setDocumentImageEditor({ source: file.dataURL, fixedRect, angle: image.angle, mirrorX: image.scale[0] === -1, mirrorY: image.scale[1] === -1, result: null, saving: false, error: null });
        editorOpened = true;
        const result = await requestDocumentImage(file.dataURL, job.controller.signal);
        if (documentImageJob.current === job && !job.controller.signal.aborted) {
          setDocumentImageEditor(previous => previous ? { ...previous, result } : previous);
        }
        return;
      }
      const enhanced = await createScanEnhancedImage(file.dataURL);
      if (job.controller.signal.aborted || !documentImageTargetUnchanged(image, api.getSceneElements().find(element => element.id === image.id))) return;
      const enhancedFileId = `tafelraum-scan-${crypto.randomUUID()}` as FileId;
      const enhancedFile: BinaryFileData = {
        created: Date.now(),
        dataURL: enhanced.dataURL,
        id: enhancedFileId,
        mimeType: "image/png",
      };
      await saveCanvasFiles(lessonId, [enhancedFile]);
      if (job.controller.signal.aborted || !documentImageTargetUnchanged(image, api.getSceneElements().find(element => element.id === image.id))) return;
      api.addFiles([enhancedFile]);
      documentImageJob.current = null;
      api.updateScene({
        elements: api.getSceneElements().map((element) => element.id === image.id
          ? newElementWith(image, {
              customData: {
                ...image.customData,
                assetId: enhancedFileId,
                scanEnhancement: {
                  kind: scanEnhancementKind,
                  originalAssetId: typeof image.customData?.assetId === "string" ? image.customData.assetId : image.fileId,
                  originalFileId: image.fileId,
                },
              },
              fileId: enhancedFileId,
            })
          : element),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    } catch (error: unknown) {
      if (job.controller.signal.aborted) return;
      if (editorOpened) {
        setDocumentImageEditor(previous => previous ? { ...previous, error: error instanceof Error ? error.message : t("Bild konnte nicht verbessert werden.") } : previous);
        return;
      }
      console.error(t("Scan konnte nicht optimiert werden."), error);
      setCanvasActionError(error instanceof Error ? error.message : "Scan konnte nicht optimiert werden.");
    } finally {
      if (!editorOpened && (documentImageJob.current === job || !documentImageJob.current)) {
        documentImageJob.current = null;
        scanEnhancementPending.current = false;
        setEnhancingImageId(null);
      }
    }
  }, [api, lessonId, setCanvasActionError]);

  const enhancementDialog = documentImageEditor && (
    <DocumentImageEditor
      {...documentImageEditor}
      onCancel={closeDocumentImageEditor}
      onApply={selection => void applyDocumentImage(selection)}
    />
  );
  return { enhancementDialog, enhancingImageId, toggleScanEnhancement };
}
