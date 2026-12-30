// One PDF import at a time per worker. No archive or document access.
self.onmessage = async ({data}: MessageEvent<ImageBitmap>) => {
  try {
    const canvas = new OffscreenCanvas(data.width, data.height);
    const context = canvas.getContext("2d", {alpha: false});
    if (!context) throw Error();
    context.drawImage(data, 0, 0);
    self.postMessage(await canvas.convertToBlob({type: "image/png"}));
  } catch {
    self.postMessage(null);
  } finally {
    data.close();
  }
};
export {};
