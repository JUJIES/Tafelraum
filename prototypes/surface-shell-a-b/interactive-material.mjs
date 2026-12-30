import { readFile, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import {sentenceCheckCapability} from './sentence-check-contract.mjs';
import {playbackCapability} from './interactive-html-playback.mjs';

export const interactiveMaterialFormat = "tafelraum-interactive-html";
export const interactiveMaterialFolderName = "interaktiv";
export const interactiveMaterialManifestName = "manifest.json";
export const interactiveMaterialMaxFiles = 256;
export const interactiveMaterialMaxBytes = 64 * 1024 * 1024;
// Local media are streamed, never loaded into a Remote Canvas bundle by implication.
export const interactiveMaterialMaxMediaBytes = 512 * 1024 * 1024;

const mimeTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".md", "text/markdown; charset=utf-8"],
  [".txt", "text/plain; charset=utf-8"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".gif", "image/gif"],
  [".svg", "image/svg+xml"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
  [".mp3", "audio/mpeg"],
  [".m4a", "audio/mp4"],
  [".aac", "audio/aac"],
  [".wav", "audio/wav"],
  [".ogg", "audio/ogg"],
  [".oga", "audio/ogg"],
  [".opus", "audio/ogg"],
  [".webm", "video/webm"],
  [".mp4", "video/mp4"],
  [".flac", "audio/flac"],
]);

function nonEmptyString(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} fehlt.`);
  return value.trim();
}

function safeRelativePath(value, label) {
  const normalized = nonEmptyString(value, label).replaceAll("\\", "/");
  if (
    normalized.startsWith("/")
    || normalized.split("/").some((segment) => !segment || segment === "." || segment === "..")
  ) throw new Error(`${label} ist ungültig.`);
  return normalized;
}

function viewportDimension(value, fallback, minimum, maximum) {
  return Number.isInteger(value) && value >= minimum && value <= maximum ? value : fallback;
}

function printCapability(value) {
  if (value === undefined || value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Druckfähigkeit ist ungültig.");
  }
  const entry = safeRelativePath(value.entry, "Druck-Einstiegspunkt");
  if (path.posix.extname(entry).toLowerCase() !== ".html") {
    throw new Error("Druck-Einstiegspunkt muss eine HTML-Datei sein.");
  }
  if (value.page !== "A4" || !["portrait", "landscape"].includes(value.orientation) || value.mode !== "template") {
    throw new Error("Druckfähigkeit muss A4, Hoch- oder Querformat und den Vorlagenmodus verwenden.");
  }
  if (value.layout !== undefined && value.layout !== "shared-pages") throw new Error("Seitenlayout wird nicht unterstützt.");
  return { entry, page: "A4", orientation: value.orientation, mode: "template", ...(value.layout ? {layout:value.layout} : {}) };
}

export function parseInteractiveMaterialManifest(value, directoryName) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Manifest ist ungültig.");
  if (value.format !== interactiveMaterialFormat || value.schemaVersion !== 1) {
    throw new Error("Manifestformat wird nicht unterstützt.");
  }
  const id = nonEmptyString(value.id, "Material-ID");
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(id) || id !== directoryName) {
    throw new Error("Material-ID muss dem Paketordner entsprechen.");
  }
  const title = nonEmptyString(value.title, "Materialtitel");
  if (title.length > 160) throw new Error("Materialtitel ist zu lang.");
  const entry = safeRelativePath(value.entry, "Einstiegspunkt");
  if (path.posix.extname(entry).toLowerCase() !== ".html") {
    throw new Error("Einstiegspunkt muss eine HTML-Datei sein.");
  }
  const viewport = value.defaultViewport && typeof value.defaultViewport === "object"
    ? value.defaultViewport
    : {};
  const displayDensity = value.displayDensity;
  if (displayDensity !== undefined && !["native", "v1"].includes(displayDensity)) {
    throw new Error("displayDensity muss native oder v1 sein.");
  }
  const print = printCapability(value.print);
  if (print?.layout === "shared-pages" && print.entry !== entry) throw new Error("Gemeinsame Seiten benötigen denselben Bildschirm- und Druck-Einstiegspunkt.");
  return {
    format: interactiveMaterialFormat,
    schemaVersion: 1,
    id,
    title,
    entry,
    ...(displayDensity ? { displayDensity } : {}),
    live: value.live?.state === "v1" ? { state: "v1" } : null,
    print,
    playback: playbackCapability(value.playback),
    sentenceCheck: sentenceCheckCapability(value.sentenceCheck),
    defaultViewport: {
      width: viewportDimension(viewport.width, 960, 320, 3840),
      height: viewportDimension(viewport.height, 640, 240, 2160),
    },
  };
}

export function interactiveMaterialMimeType(filePath) {
  return mimeTypes.get(path.extname(filePath).toLowerCase()) ?? null;
}

export async function resolveInteractiveMaterialFile(packageRoot, resourcePath) {
  const relativePath = safeRelativePath(resourcePath, "Ressourcenpfad");
  if (!interactiveMaterialMimeType(relativePath)) throw new Error("Dateityp wird nicht unterstützt.");
  const resolvedRoot = path.resolve(packageRoot);
  const resolvedPath = path.resolve(resolvedRoot, relativePath);
  if (!resolvedPath.startsWith(`${resolvedRoot}${path.sep}`)) throw new Error("Ressourcenpfad liegt außerhalb des Pakets.");
  const [realRoot, realFile] = await Promise.all([realpath(resolvedRoot), realpath(resolvedPath)]);
  if (!realFile.startsWith(`${realRoot}${path.sep}`)) throw new Error("Ressourcenpfad liegt außerhalb des Pakets.");
  if (!(await stat(realFile)).isFile()) throw new Error("Ressource ist keine Datei.");
  return realFile;
}

async function packageInventory(packageRoot, forListing = false, {entries: list = readdir, attributes = stat} = {}) {
  const root = path.resolve(packageRoot);
  const files = [];
  let contentBytes = 0, mediaBytes = 0, modifiedAt = 0;
  async function visit(directory) {
    const entries = await list(directory, { withFileTypes: true });
    if (forListing) entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) {
        if (forListing) throw new Error("Ungültige Paketdatei.");
        throw new Error(entry.name.startsWith(".") ? "Versteckte Paketdateien werden nicht unterstützt."
          : "Symbolische Links sind in HTML-Paketen nicht erlaubt.");
      }
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) { await visit(entryPath); continue; }
      const mimeType = interactiveMaterialMimeType(entry.name);
      if (!entry.isFile() || !mimeType) throw new Error(`Dateityp im HTML-Paket wird nicht unterstützt: ${entry.name}`);
      if (files.length >= interactiveMaterialMaxFiles) throw new Error("HTML-Paket enthält zu viele Dateien.");
      const { size, mtimeMs } = await attributes(entryPath);
      if (/^(audio|video)\//.test(mimeType)) mediaBytes += size;
      else contentBytes += size;
      if (contentBytes > interactiveMaterialMaxBytes || mediaBytes > interactiveMaterialMaxMediaBytes) {
        throw new Error("HTML-Paket überschreitet das lokale Inhalts- oder Medienbudget.");
      }
      modifiedAt = Math.max(modifiedAt, mtimeMs);
      files.push({ path: path.relative(root, entryPath).split(path.sep).join("/"), mimeType, size });
    }
  }
  await visit(root);
  return { files, size: contentBytes + mediaBytes, modifiedAt: new Date(modifiedAt || Date.now()).toISOString() };
}

export async function listInteractiveMaterialFiles(packageRoot) {
  return (await packageInventory(packageRoot, true)).files;
}

// Static authoring check only. Never execute package code in the archive process.
// Keep string contents out of the evidence, retaining literal module specifiers
// separately so imports can only lead to files in the validated package inventory.
function scriptSource(text, module, enqueue) {
  const strings = [];
  // Advance past each quoted region once, including an unfinished string at EOF.
  const tokens = /\\\/|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|["'`]/g;
  const parts = [];
  let start = 0, match;
  while ((match = tokens.exec(text))) {
    const token = match[0];
    if (token.startsWith("\\")) continue; // Escaped slash in a regular expression.
    parts.push(text.slice(start, match.index));
    if (token.startsWith("/")) {
      parts.push(" ");
    } else {
      let end = tokens.lastIndex;
      while (end < text.length && text[end] !== token) end += text[end] === "\\" ? 2 : 1;
      const specifier = module && token !== "`" && end < text.length;
      parts.push(specifier ? `"${strings.push(text.slice(tokens.lastIndex, end)) - 1}"` : '""');
      tokens.lastIndex = Math.min(end + 1, text.length);
    }
    start = tokens.lastIndex;
  }
  const code = parts.join("") + text.slice(start);
  if (module) {
    for (const [, index] of code.matchAll(/\b(?:import|from)\s*"(\d+)"/g)) {
      const specifier = strings[Number(index)];
      if (/^\.{1,2}\//.test(specifier)) enqueue(specifier, true);
    }
  }
  return code;
}

async function entryScripts(packageRoot, entry, inventory, displayDensity) {
  const files = new Set(inventory.map(file => file.path));
  const html = await readFile(path.join(packageRoot, entry), "utf8");
  const sources = [];
  const pending = new Map();
  function enqueueFrom(parent) {
    return (src, module) => {
      const relative = decodeURIComponent(src.trim().split(/[?#]/, 1)[0]);
      const file = path.posix.join(path.posix.dirname(parent), relative);
      if (/^(?:\/|[a-z]+:)/i.test(relative) || !files.has(file) || !/\.m?js$/i.test(file)) {
        throw new Error(`HTML-Skript fehlt oder ist nicht paketlokal: ${src}`);
      }
      pending.set(file, module || pending.get(file) === true);
    };
  }
  const enqueue = enqueueFrom(entry);
  // Consume inert text and comments through their closing tag or EOF, even
  // when an unfinished example contains many more apparent opening tags.
  // Consume ordinary opening tags too: quoted attributes can contain script examples.
  const elements = /<!--[\s\S]*?(?:-->|$)|<(\/?[a-z][^\s/><]*)(?=[\s/>])((?:"[^"]*"|'[^']*'|[^'"><])*)>/gi;
  let canvas = false, paint = false, surface = false;
  let templateDepth = 0, element;
  while ((element = elements.exec(html))) {
    const tag = element[1]?.toLowerCase();
    if (tag === "template") templateDepth++;
    if (tag === "/template") templateDepth = Math.max(0, templateDepth - 1);
    if (!tag || tag.startsWith("/")) continue;
    if (tag === "canvas") canvas = true;
    const rawText = ["script", "textarea", "style", "title", "noscript"].includes(tag);
    if (!rawText && (!displayDensity || !/data-tafelraum-(?:paint|surface)/i.test(element[2]))) continue;
    const attributes = element[2];
    const attrs = new Map();
    for (const [, key, double, single, bare] of attributes.matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?/g)) {
      if (!attrs.has(key.toLowerCase())) attrs.set(key.toLowerCase(), double ?? single ?? bare ?? "");
    }
    if (!rawText) {
      if (!templateDepth && attrs.has("data-tafelraum-surface")) {
        if (surface || tag !== "div" || attrs.has("data-tafelraum-paint"))
          throw new Error("data-tafelraum-surface benötigt genau einen eigenen div-Container.");
        surface = true;
      }
      if (!templateDepth && attrs.has("data-tafelraum-paint")) {
        if (["html", "body", "canvas", "button", "input", "select", "a"].includes(tag) ||
          attrs.has("data-tafelraum-interactive") || attrs.has("contenteditable")) {
          throw new Error("data-tafelraum-paint benötigt eine separate passive Ebene.");
        }
        paint = true;
      }
      continue;
    }
    const close = new RegExp(`</${tag}\\s*>`, "gi");
    close.lastIndex = elements.lastIndex;
    const end = close.exec(html);
    const body = html.slice(elements.lastIndex, end?.index);
    elements.lastIndex = end ? close.lastIndex : html.length;
    if (templateDepth || tag !== "script") continue;
    const type = attrs.get("type")?.trim().toLowerCase();
    if (attrs.has("nomodule") && type !== "module") continue;
    if (type && type !== "module" && !/^(?:(?:application|text)\/(?:x-)?(?:java|ecma)script|text\/(?:javascript1\.[0-5]|jscript|livescript))$/.test(type)) continue;
    if (attrs.has("src")) enqueue(attrs.get("src"), type === "module");
    else sources.push(scriptSource(body, type === "module", enqueue));
  }
  // Map iteration visits newly discovered imports once, including cyclic graphs.
  for (const [file, module] of pending) {
    sources.push(scriptSource(await readFile(path.join(packageRoot, file), "utf8"), module, enqueueFrom(file)));
  }
  return { sources, paint, canvas, surface };
}

export async function validateRoomStateContract(packageRoot) {
  const manifest = parseInteractiveMaterialManifest(
    JSON.parse(await readFile(path.join(packageRoot, interactiveMaterialManifestName), "utf8")),
    path.basename(packageRoot),
  );
  await checkRoomScripts(packageRoot, manifest, await listInteractiveMaterialFiles(packageRoot));
}

async function checkRoomScripts(packageRoot, manifest, files) {
  const { sources, paint, canvas, surface } = await entryScripts(packageRoot, manifest.entry, files, manifest.displayDensity);
  // Assignments and implementations may live in different linked scripts.
  const has = pattern => sources.some(source => pattern.test(source));
  if (manifest.displayDensity) {
    const raster = canvas || has(/\.\s*getContext\s*\(|\bOffscreenCanvas\b/);
    const redraw = has(/\bwindow\s*\.\s*tafelraumDisplay\s*=(?!=)/) && has(/\bredraw\s*[:(]/);
    if (manifest.displayDensity === "native" && (raster || paint || surface || redraw)) {
      throw new Error("Canvas und Zeichenebenen benötigen displayDensity v1.");
    }
    if (raster && !redraw) throw new Error("Canvas benötigt window.tafelraumDisplay mit redraw(density).");
    if (manifest.displayDensity === "v1" && !paint && !surface) {
      throw new Error("displayDensity v1 benötigt data-tafelraum-surface oder data-tafelraum-paint.");
    }
  }
  if (manifest.playback && (!has(/\bwindow\s*\.\s*tafelraumPlayback\s*=(?!=)/)
    || !has(/\bgetStatus\s*[:(]/) || !has(/\bexecute\s*[:(]/))) {
    throw new Error("HTML-Wiedergabe benötigt window.tafelraumPlayback mit getStatus und execute.");
  }
  if (sources.length && (!has(/\bwindow\s*\.\s*tafelraumLive\s*=(?!=)/)
    || !has(/\bgetState\s*[:(]/) || !has(/\bapplyState\s*[:(]/))) {
    throw new Error("HTML-Pakete mit Skripten benötigen window.tafelraumLive mit getState und applyState für Room Canvas.");
  }
}

export async function readInteractiveMaterialPackage(packageRoot, relativePath, options = {}) {
  const { requirePrint = false, requireDensity = false, checkRoom = false, readText = readFile } = options;
  const manifestPath = path.join(packageRoot, interactiveMaterialManifestName);
  const manifest = parseInteractiveMaterialManifest(
    JSON.parse(await readText(manifestPath, "utf8")),
    path.basename(packageRoot),
  );
  if (requireDensity && !manifest.displayDensity) {
    throw new Error("Neue HTML-Pakete benötigen displayDensity (native oder v1) für --require-density.");
  }
  if (requirePrint && !manifest.print) {
    throw new Error("Arbeitsblatt benötigt eine deklarierte A4-Druckvorlage (manifest.print); --require-print ist nicht erfüllt.");
  }
  const entryPath = await resolveInteractiveMaterialFile(packageRoot, manifest.entry);
  if (path.extname(entryPath).toLowerCase() !== ".html") throw new Error("Einstiegspunkt ist keine HTML-Datei.");
  // Legacy controllerEntry is readable metadata; HTML always uses its original entry.
  if (manifest.print) await resolveInteractiveMaterialFile(packageRoot, manifest.print.entry);
  // Strict authoring/import gate; ordinary runtime reads retain legacy compatibility.
  if (requirePrint && manifest.print.layout !== "shared-pages") {
    throw new Error("Neue Arbeitsblätter benötigen gemeinsame A4-Seiten (print.layout: shared-pages). Eine reine Druckvorlage reicht für --require-print nicht aus; Altmaterial vor dem Import gezielt umstellen.");
  }
  if (manifest.print?.layout === "shared-pages" && !/\bdata-tafelraum-page(?:\s|=|>)/.test(await readText(entryPath,"utf8"))) {
    throw new Error("Gemeinsame A4-Seiten benötigen explizite data-tafelraum-page-Seiten.");
  }
  const { files, size, modifiedAt } = await packageInventory(packageRoot, false, options);
  if (checkRoom || requireDensity) await checkRoomScripts(packageRoot, manifest, files);
  return {
    ...manifest,
    path: relativePath.replaceAll(path.sep, "/"),
    fileCount: files.length, size, modifiedAt,
  };
}
