// Shared by external transfers and chat file offers. The archive still validates every upload.
const fileTypes = new Map([
  ['image/png','png'], ['image/jpeg','jpg'], ['image/webp','webp'], ['application/pdf','pdf'],
  ['video/mp4','mp4'], ['audio/mpeg','mp3'], ['audio/mp4','m4a'], ['audio/aac','aac'],
  ['audio/wav','wav'], ['audio/ogg','ogg'], ['audio/webm','webm'], ['audio/flac','flac'],
]);

export function materialFileKind(name: string, type = '') {
  const ext = name.includes('.') ? name.split('.').pop()?.toLowerCase() : fileTypes.get(type);
  if (!ext) return;
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'mp4') return 'video';
  if (['mp3','m4a','aac','wav','ogg','oga','opus','webm','flac'].includes(ext)) return 'audio';
}

/** Only new external text takes the current surface color. Scene copies retain styling. */
export function isExternalTextPaste(data: { text?: unknown; elements?: unknown; spreadsheet?: unknown }) {
  return typeof data.text === "string" && data.text.length > 0 && !data.elements && !data.spreadsheet;
}

type ClipboardFileItem = Pick<DataTransferItem, "getAsFile" | "kind" | "type">;
type ClipboardFileSource = {
  files?: ArrayLike<File>;
  items: ArrayLike<ClipboardFileItem>;
};

type ClipboardTextSource = {
  getData(type: string): string;
};

const youtubeHosts = new Set([
  "youtube.com",
  "m.youtube.com",
  "www.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
  "www.youtu.be",
]);

export function materialFilesFromClipboard(data: ClipboardFileSource) {
  function supported(file: File | null, type = '') {
    if (!file) return [];
    const mime = file.type || type;
    if (!materialFileKind(file.name, mime)) return [];
    if (file.name.includes('.')) return [file];
    // Browsers sometimes expose a clipboard blob without the extension required by the archive.
    return [new File([file], (file.name || 'Clipboard') + '.' + fileTypes.get(mime), {type: mime})];
  }
  const files = Array.from(data.files ?? []).flatMap(file => supported(file));
  return files.length ? files : Array.from(data.items).flatMap(item =>
    item.kind === 'file' ? supported(item.getAsFile(), item.type) : []);
}

export function youtubeLinkFromClipboard(clipboardData: ClipboardTextSource) {
  const value = webLinkFromClipboard(clipboardData);
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!youtubeHosts.has(url.hostname.toLowerCase())) return null;
    return value;
  } catch {
    return null;
  }
}

export function webLinkFromClipboard(clipboardData: ClipboardTextSource) {
  const value = (clipboardData.getData("text/uri-list") || clipboardData.getData("text/plain")).trim();
  if (!value || /[\r\n]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? value : null;
  } catch {
    return null;
  }
}

/** Only the known engine formats take precedence over their PNG representation. */
export function hasCanvasClipboardData(text: string): boolean {
  try {
    const data = JSON.parse(text);
    return (data?.type === "excalidraw" || data?.type === "excalidraw/clipboard")
      && Array.isArray(data.elements) && data.elements.length > 0;
  } catch { return false; }
}
