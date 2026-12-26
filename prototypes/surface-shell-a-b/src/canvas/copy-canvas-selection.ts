import { isTranslucentCover } from "./image-cover";
import { exportToBlob, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { rememberInternalImageCopy } from "./internal-image-clipboard";
import { richTextImageSourceId } from "./rich-text-scene";
import { referencedImageFileIds } from "./scan-enhancement";

export async function copyCanvasSelection(api: ExcalidrawImperativeAPI, lessonId: string) {
  const { selectedElementIds } = api.getAppState();
  const elements = api.getSceneElements().filter(element => selectedElementIds[element.id]);
  if (elements.length === 0) return;

  const fileIds = new Set<string>(elements.flatMap(element => {
    const ids = referencedImageFileIds(element);
    if (ids.length > 0) return ids;
    return element.type === "image" && element.fileId ? [element.fileId] : [];
  }));
  const files = Object.fromEntries(Object.entries(api.getFiles()).filter(([id]) => fileIds.has(id)));
  const sceneText = serializeAsJSON(elements, {}, files, "local");
  const hasImage = elements.some(element => element.type === "image" && !richTextImageSourceId(element));
  if (!hasImage) {
    await navigator.clipboard.writeText(sceneText);
    return;
  }

  // WebKit requires write() during the user gesture. Pass the pending PNG directly.
  const png = exportToBlob({
    elements: elements.map(element => isTranslucentCover(element) ? { ...element, opacity: 100 } : element), files,
    appState: { exportBackground: false, exportEmbedScene: false, exportWithDarkMode: false },
    exportPadding: 0,
    mimeType: "image/png",
  });
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);

  // Keep the editable scene in memory, including alternate renditions for improved images.
  rememberInternalImageCopy({ lessonId, sceneText: JSON.stringify({ ...JSON.parse(sceneText), files }) }, png);
}
