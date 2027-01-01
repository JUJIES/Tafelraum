import { materialPreviewScale } from "./material-preview";
// No document or archive access. Transfer pixels only to a caller that
// needs a preview. An in-app drag already owns its own thumbnail.
self.onmessage = async ({data}: MessageEvent<{file: Blob; preview: "dimensions" | "placement" | "thumbnail"}>) => {
  if (typeof createImageBitmap !== "function") return self.postMessage(null);
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(data.file);
    if (data.preview === "thumbnail") {
      const scale = materialPreviewScale(bitmap.width, bitmap.height);
      if (scale < 1) {
        const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
        const context = canvas.getContext("2d");
        if (!context) return self.postMessage(null);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        bitmap = canvas.transferToImageBitmap();
      }
    }
    if (data.preview !== "dimensions") {
      self.postMessage(bitmap, {transfer: [bitmap]});
    } else {
      self.postMessage({width: bitmap.width, height: bitmap.height});
    }
  } catch {
    self.postMessage(null);
  } finally {
    bitmap?.close();
  }
};
export {};
