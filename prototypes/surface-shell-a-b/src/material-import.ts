import { pdfJsWasmDirectory } from "./pdfjs-assets.ts";
import { t } from "./i18n/translate.ts";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { CanvasImageAsset } from "./canvas/canvas-port";

const maxPdfPages = 20;
const pdfRenderScale = 2;
const supportedImageTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
let pdfJsPromise: Promise<typeof import("pdfjs-dist")> | null = null;

export class MaterialImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MaterialImportError";
  }
}

function assetId() {
  return `tafelraum-import-${crypto.randomUUID()}`;
}

async function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result)), { once: true });
    reader.addEventListener("error", () => reject(reader.error), { once: true });
    reader.readAsDataURL(blob);
  });
}

async function canvasToPngDataUrl(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => {
      if (value) resolve(value);
      else reject(new MaterialImportError("Die PDF-Seite konnte nicht als PNG gespeichert werden."));
    }, "image/png");
  });
  return blobToDataUrl(blob);
}

async function loadPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = import("pdfjs-dist").then((pdfJs) => {
      // Version the URL as well: 0.1.9 cached the worker with an invalid MIME type.
      const worker = new URL(import.meta.env.DEV ? "/pdfjs-worker/pdf.worker.min.mjs" : pdfWorkerUrl, window.location.href);
      worker.searchParams.set("v", __TAFELRAUM_VERSION__);
      pdfJs.GlobalWorkerOptions.workerSrc = worker.href;
      return pdfJs;
    }).catch((error: unknown) => {
      pdfJsPromise = null;
      throw error;
    });
  }
  return pdfJsPromise;
}

export type ImportPixels = ImageBitmap | HTMLCanvasElement;
// Borrowed pixels. Copy them synchronously if the preview outlives this call.
export type ImportPreview = (pixels: ImportPixels) => void;

// WebKit can block animation frames even while awaiting createImageBitmap.
async function decodeImage(file: Blob, preview: "dimensions" | "placement" | "thumbnail") {
  const worker = new Worker(new URL("./image-decode.worker.ts", import.meta.url), {type: "module"});
  try {
    return await new Promise<ImageBitmap | {width: number; height: number} | null>(resolve => {
      worker.onmessage = event => resolve(event.data);
      worker.onerror = event => { event.preventDefault(); resolve(null); };
      worker.onmessageerror = () => resolve(null);
      worker.postMessage({file, preview});
    });
  } finally {
    worker.terminate();
  }
}

export async function decodeThumbnail(blob: Blob, signal: AbortSignal) {
  const decoded = await decodeImage(blob, "thumbnail");
  if (!decoded || !("close" in decoded)) throw new Error("No preview bitmap");
  try {
    signal.throwIfAborted();
    const canvas = document.createElement("canvas");
    canvas.width = decoded.width;
    canvas.height = decoded.height;
    const context = canvas.getContext("bitmaprenderer");
    if (!context) throw new Error("No bitmap renderer");
    context.transferFromImageBitmap(decoded);
    return canvas;
  } finally {
    decoded.close();
  }
}

async function imageSize(file: File, preview?: ImportPreview) {
  // Worker creation, File cloning or ImageBitmap transfer may be unavailable.
  const decoded = typeof Worker === "undefined" ? null : await decodeImage(file, preview ? "placement" : "dimensions").catch(() => null);
  if (decoded && !("close" in decoded)) return decoded;
  const bitmap = decoded ?? await createImageBitmap(file);
  try {
    const {width, height} = bitmap;
    preview?.(bitmap);
    return {width, height};
  } finally {
    // The archive uses the original file. Release decoded pixels before FileReader runs.
    bitmap.close();
  }
}

async function imageFileToAsset(file: File, preview?: ImportPreview): Promise<CanvasImageAsset> {
  const {width: pixelWidth, height: pixelHeight} = await imageSize(file, preview);
  return {
    id: assetId(),
    dataUrl: await blobToDataUrl(file),
    mimeType: file.type as CanvasImageAsset["mimeType"],
    pixelHeight,
    pixelWidth,
    source: {
      fileName: file.name,
      kind: "image",
    },
  };
}

// The worker exists before PDF.js can tell us whether the document is readable.
async function withPdfDocument<T>(
  data: ArrayBuffer,
  read: (pdf: import("pdfjs-dist").PDFDocumentProxy) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const { getDocument } = await loadPdfJs();
  signal?.throwIfAborted();
  const task = getDocument({
    data: new Uint8Array(data),
    wasmUrl: new URL(import.meta.env.BASE_URL + pdfJsWasmDirectory, window.location.origin).href,
  });
  let destruction: Promise<void> | undefined;
  const destroy = () => destruction ??= task.destroy();
  const cancel = () => { void destroy().catch(() => {}); };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const pdf = await task.promise;
    signal?.throwIfAborted();
    return await read(pdf);
  } finally {
    signal?.removeEventListener("abort", cancel);
    await destroy();
  }
}

// WebKit can encode the entire PNG synchronously inside canvas.toBlob.
// Reuse a worker for the sequential pages and keep the original canvas for fallback.
function encodePage(worker: Worker, bitmap: ImageBitmap) {
  return new Promise<Blob>((resolve, reject) => {
    worker.onmessage = ({data}) => data instanceof Blob && data.type === "image/png" ? resolve(data) : reject();
    worker.onerror = event => { event.preventDefault(); reject(); };
    worker.onmessageerror = () => reject();
    worker.postMessage(bitmap, [bitmap]);
  });
}

export type ImportProgress = {signal?: AbortSignal; onPage?(page:number,total:number):void};
async function pdfFileToAssets(file: File, preview?: ImportPreview, progress?: ImportProgress): Promise<CanvasImageAsset[]> {
  let worker: Worker | undefined;
  let supported = typeof OffscreenCanvas !== "undefined" && typeof Worker !== "undefined";
  async function encode(canvas: HTMLCanvasElement) {
    preview?.(canvas);
    preview = undefined;
    if (supported) {
      let bitmap: ImageBitmap | undefined;
      try {
        bitmap = await createImageBitmap(canvas);
        worker ??= new Worker(new URL("./pdf-page-encoder.worker.ts", import.meta.url), {type: "module"});
        return blobToDataUrl(await encodePage(worker, bitmap));
      } catch {
        supported = false;
      } finally {
        bitmap?.close();
      }
    }
    return canvasToPngDataUrl(canvas);
  }
  try {
    return await renderPdfPages(file, encode, progress);
  } finally {
    worker?.terminate();
  }
}

async function renderPdfPages(file: File, encode: (canvas: HTMLCanvasElement) => Promise<string>, progress?: ImportProgress): Promise<CanvasImageAsset[]> {
  return withPdfDocument(await file.arrayBuffer(), async (document) => {
    if (document.numPages > maxPdfPages) {
      throw new MaterialImportError(t("Das PDF hat {0} Seiten. Bitte höchstens {1} Seiten auf einmal importieren.", document.numPages, maxPdfPages));
    }

    const assets: CanvasImageAsset[] = [];
    // Overlap one PNG encode with rendering the next page. The worker has
    // one message slot. Drain it before submitting another page or exiting.
    let pending: Promise<void> | undefined;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      let page: Awaited<ReturnType<typeof document.getPage>> | undefined;
      try {
        progress?.signal?.throwIfAborted();
        progress?.onPage?.(pageNumber,document.numPages);
        page = await document.getPage(pageNumber);
        const viewport = page.getViewport({ scale: pdfRenderScale });
        const canvas = window.document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new MaterialImportError("Die PDF-Seite konnte nicht als Bild gerendert werden.");

        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: context, viewport }).promise;

        await pending;
        pending = encode(canvas).then(dataUrl => {
          assets.push({
            id: assetId(),
            dataUrl,
            mimeType: "image/png",
            pixelHeight: canvas.height,
            pixelWidth: canvas.width,
            source: {
              fileName: file.name,
              kind: "pdf-page",
              pageNumber,
            },
          });
        });
        // Observe a rejection immediately while the next render is in flight.
        // Awaiting pending still propagates the original error.
        void pending.catch(() => {});
        if (canvas.width * canvas.height > 4_000_000) await pending;
      } catch (error) {
        await pending;
        throw error;
      } finally {
        page?.cleanup();
      }
    }
    await pending;
    return assets;
  });
}

function isPdf(file: File) {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

export async function materialFilesToCanvasImages(files: readonly File[], preview?: ImportPreview, progress?: ImportProgress) {
  const assets: CanvasImageAsset[] = [];

  for (const file of files) {
    if (isPdf(file)) {
      assets.push(...await pdfFileToAssets(file, preview, progress));
      continue;
    }
    if (supportedImageTypes.has(file.type)) {
      assets.push(await imageFileToAsset(file, preview));
      continue;
    }
    throw new MaterialImportError(t("„{0}“ ist kein unterstütztes Bild oder PDF.", file.name));
  }

  return assets;
}

/** First-page rendition for a transient material preview without importing canvas assets. */
export async function renderPdfPreviewCanvas(data: ArrayBuffer, signal: AbortSignal) {
  return withPdfDocument(data, async (pdf) => {
    const page = await pdf.getPage(1);
    const original = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(2, 960 / Math.max(original.width, original.height)) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new MaterialImportError("PDF-Vorschau konnte nicht gerendert werden.");
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    signal.throwIfAborted();
    return { canvas, width: original.width, height: original.height, pages: pdf.numPages };
  }, signal);
}

export async function renderPdfMaterialPreview(data: ArrayBuffer, signal: AbortSignal) {
  const {canvas, ...info} = await renderPdfPreviewCanvas(data, signal);
  signal.throwIfAborted();
  return {...info, src: await canvasToPngDataUrl(canvas)};
}
