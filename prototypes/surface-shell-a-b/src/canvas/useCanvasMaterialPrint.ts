import { exportToBlob } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawImageElement, NonDeleted } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n/translate";
import { lessonInteractiveMaterialUrl } from "../lesson-materials";
import { loadImageDimensions } from "./image-dimensions";
import { canPrintImageSourceDirectly, openImagePrintDialog } from "./image-print";
import { isInteractiveHtmlMaterialElement } from "./interactive-html-embed";
import { getInteractiveHtmlPrintCapability } from "./interactive-html-live";
import { openInteractiveHtmlPrintDialog } from "./interactive-html-print";

async function getImagePrintScale(image: ExcalidrawImageElement, dataUrl: string) {
  const natural = await loadImageDimensions(dataUrl);
  const sourceWidth = image.crop?.width ?? natural.width;
  const sourceHeight = image.crop?.height ?? natural.height;
  const widthScale = sourceWidth / Math.max(1, Math.abs(image.width));
  const heightScale = sourceHeight / Math.max(1, Math.abs(image.height));
  return Math.max(1, Math.min(4, widthScale, heightScale));
}

function getImagePrintTitle(image: ExcalidrawImageElement) {
  const fileName = typeof image.customData?.sourceFileName === "string"
    ? image.customData.sourceFileName
    : t("Material");
  const pageNumber = typeof image.customData?.sourcePageNumber === "number"
    ? image.customData.sourcePageNumber
    : null;
  return pageNumber ? t("{0} – Seite {1}", fileName, pageNumber) : fileName;
}

export function useCanvasMaterialPrint(api: ExcalidrawImperativeAPI | null) {
  const materialPrintPending = useRef(false);
  const [imagePrintError, setImagePrintError] = useState<string | null>(null);
  const [printingImageId, setPrintingImageId] = useState<ExcalidrawImageElement["id"] | null>(null);
  const [printingInteractiveHtmlId, setPrintingInteractiveHtmlId] = useState<ExcalidrawElement["id"] | null>(null);

  const printImage = useCallback(async (imageId: ExcalidrawImageElement["id"]) => {
    if (!api || materialPrintPending.current) return;
    const image = api.getSceneElements().find((element) => element.id === imageId && element.type === "image");
    if (!image || image.type !== "image" || image.isDeleted || !image.fileId) return;
    const file = api.getFiles()[image.fileId];
    if (!file) {
      setImagePrintError("Material konnte nicht zum Drucken vorbereitet werden.");
      return;
    }

    materialPrintPending.current = true;
    setPrintingImageId(image.id);
    setImagePrintError(null);
    try {
      if (!("__TAURI_INTERNALS__" in window)) {
        await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
      }
      if (canPrintImageSourceDirectly({
        angle: image.angle,
        cropped: image.crop !== null,
        scaleX: image.scale[0],
        scaleY: image.scale[1],
      })) {
        await openImagePrintDialog(file.dataURL, getImagePrintTitle(image));
        return;
      }

      const scale = await getImagePrintScale(image, file.dataURL);
      const blob = await exportToBlob({
        appState: {
          exportBackground: false,
          exportEmbedScene: false,
          exportScale: scale,
          exportWithDarkMode: false,
          viewBackgroundColor: "#ffffff",
        },
        elements: [image as NonDeleted<ExcalidrawImageElement>],
        exportPadding: 0,
        files: { [file.id]: file },
        getDimensions: (width: number, height: number) => ({ height: height * scale, scale, width: width * scale }),
        mimeType: "image/png",
      });
      await openImagePrintDialog(blob, getImagePrintTitle(image));
    } catch (error: unknown) {
      console.error(t("Material konnte nicht gedruckt werden."), error);
      setImagePrintError("Druckdialog konnte nicht geöffnet werden.");
    } finally {
      materialPrintPending.current = false;
      setPrintingImageId(null);
    }
  }, [api]);

  const printInteractiveHtml = useCallback(async (elementId: ExcalidrawElement["id"]) => {
    if (!api || materialPrintPending.current) return;
    const element = api.getSceneElements().find((candidate) => candidate.id === elementId);
    const print = getInteractiveHtmlPrintCapability(elementId);
    const materialId = element?.customData?.interactiveHtmlId;
    const sourceLessonId = element?.customData?.sourceLessonId;
    const title = element?.customData?.sourceTitle;
    if (
      !element
      || !isInteractiveHtmlMaterialElement(element)
      || !print
      || typeof materialId !== "string"
      || typeof sourceLessonId !== "string"
      || typeof title !== "string"
    ) return;

    materialPrintPending.current = true;
    setPrintingInteractiveHtmlId(elementId);
    setImagePrintError(null);
    try {
      await openInteractiveHtmlPrintDialog(
        lessonInteractiveMaterialUrl(sourceLessonId, materialId, print.entry),
        title,
        print.orientation,
      );
    } catch (error: unknown) {
      console.error(t("HTML-Material konnte nicht gedruckt werden."), error);
      setImagePrintError("Druckdialog konnte nicht geöffnet werden.");
    } finally {
      materialPrintPending.current = false;
      setPrintingInteractiveHtmlId(null);
    }
  }, [api]);

  useEffect(() => {
    if (!imagePrintError) return;
    const timer = window.setTimeout(() => setImagePrintError(null), 5_000);
    return () => window.clearTimeout(timer);
  }, [imagePrintError]);

  return { imagePrintError, printingImageId, printingInteractiveHtmlId, printImage, printInteractiveHtml };
}
