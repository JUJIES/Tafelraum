import {youtubeLink} from "./youtube-link.mjs";
import { hostname } from 'node:os';
import { exportLessonPackage, prepareLessonPackage } from './lesson-package.mjs';
import { createLessonTransfers } from './lesson-transfer-server.mjs';
import { createLessonNotesMiddleware } from './lesson-notes-server.mjs';
import {createVideoLabSentenceGateway,createDirectSentenceGateway,sentenceCheckBridgeScript} from './interactive-html-sentence-check.mjs';
import { constants, createReadStream, createWriteStream } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import {
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  isSafeSegment, safeSegment, lessonMaterialArchivePath, ownLessonMaterialBasis, resolveLessonMaterialBasis, archiveDirectoryAvailable,
} from "./archive-material-paths.mjs";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { installInteractiveHtmlDensityBridge, installInteractiveHtmlStateBridge } from "./interactive-html-state-bridge.mjs";
import {playbackSharedScript,playbackSilentScript,playbackOutputScript} from './interactive-html-playback.mjs';
import {
  interactiveMaterialFolderName,
  interactiveMaterialMaxBytes,
  interactiveMaterialMimeType,
  listInteractiveMaterialFiles,
  readInteractiveMaterialPackage,
  resolveInteractiveMaterialFile,
} from "./interactive-material.mjs";

import { isLocalAgentRequest, normalizeScheduledFor, teachingCatalog, validMaterialDisplayName, validMaterialPaths, matchesMaterialInventory } from "./teaching-agent-protocol.mjs";
import { mergeCatalogEntries, projectCatalogEdits, catalogHierarchyIssues, mergeTrashChanges, validCatalogShape } from "./catalog-hierarchy.mjs";
import { pruneRemovedMaterials } from "./material-removal.mjs";
import { isDocxFileName, wordDocumentImportHint } from "./material-upload.mjs";

const archiveFormat = "tafelraum-unterrichtsarchiv";
const maxRequestBytes = 128 * 1024 * 1024;
const maxMaterialRequestBytes = 4 * 1024 * 1024 * 1024;
const boardHistoryIntervalMs = 5 * 60 * 1000;
const maxBoardEncodingDigests = 8;

class ArchiveHttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function jsonResponse(response, status, value) {
  sendJsonText(response, status, JSON.stringify(value));
}

function sendJsonText(response, status, text) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.end(`${text}\n`);
}

function parseByteRange(rangeHeader, size) {
  if (typeof rangeHeader !== "string") return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match || size <= 0 || (!match[1] && !match[2])) return { valid: false };

  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return { valid: false };
    return { valid: true, start: Math.max(size - suffixLength, 0), end: size - 1 };
  }

  const start = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : size - 1;
  if (
    !Number.isSafeInteger(start)
    || !Number.isSafeInteger(requestedEnd)
    || start < 0
    || requestedEnd < start
    || start >= size
  ) return { valid: false };
  return { valid: true, start, end: Math.min(requestedEnd, size - 1) };
}

// Verified in-memory chat previews and the offline film checker must support
// the same byte seeks as archived files. Keep the caller's security headers.
export function mediaByteResponse(bytes, rangeHeader) {
  const size = bytes.length;
  const range = parseByteRange(rangeHeader, size);
  const headers = {"accept-ranges": "bytes"};
  if (!range) return {status: 200, headers, body: bytes};
  if (!range.valid) {
    return {status: 416, headers: {...headers, "content-range": `bytes */${size}`}, body: Buffer.alloc(0)};
  }
  const {start, end} = range;
  return {status: 206, headers: {...headers, "content-range": `bytes ${start}-${end}/${size}`},
    body: bytes.subarray(start, end + 1)};
}

export async function streamMaterialFile(request, response, filePath, size) {
  size ??= (await stat(filePath)).size;
  const range = request.method === "HEAD" ? null : parseByteRange(request.headers.range, size);
  response.setHeader("Accept-Ranges", "bytes");
  if (range && !range.valid) {
    response.statusCode = 416;
    response.setHeader("Content-Range", `bytes */${size}`);
    response.setHeader("Content-Length", "0");
    response.end();
    return;
  }
  response.statusCode = range ? 206 : 200;
  if (range) response.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
  response.setHeader("Content-Length", String(range ? range.end - range.start + 1 : size));
  if (request.method === "HEAD") return response.end();
  const stream = createReadStream(filePath, range ? { start: range.start, end: range.end } : undefined);
  response.once("close", () => stream.destroy());
  stream.once("error", () => response.destroy());
  stream.pipe(response);
}

function extensionForMimeType(mimeType) {
  if (mimeType === "image/png") return ".png";
  if (mimeType === "image/jpeg") return ".jpg";
  if (mimeType === "image/webp") return ".webp";
  if (mimeType === "image/svg+xml") return ".svg";
  if (mimeType === "application/pdf") return ".pdf";
  return ".bin";
}

function mergeCatalog(existing, incoming, trashChanges, catalogChanges) {
  // Legacy clients send complete lists. The app identifies only deliberate trash edits.
  let trash = incoming.trash;
  if (trashChanges !== undefined) {
    if (!Array.isArray(trashChanges) || !trashChanges.every(key => typeof key === "string")) {
      throw new ArchiveHttpError(400, "invalid_catalog", "Ungültige Papierkorbänderungen.");
    }
    trash = mergeTrashChanges(existing.trash, incoming.trash, trashChanges);
  }
  return {
    version: 1,
    ...mergeCatalogEntries(existing, incoming, catalogChanges),
    hiddenLessonIds: trashChanges === undefined ? [...new Set(incoming.hiddenLessonIds)] : existing.hiddenLessonIds,
    trash,
  };
}

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, "utf8"));
}

function revisionTag(hash) {
  return `"sha256-${hash.digest("hex")}"`;
}

function contentRevision(contents) {
  return revisionTag(createHash("sha256").update(contents));
}

const viewportPath = board => path.join(path.dirname(board), "viewport.json");

function validViewport(value) {
  return Number.isFinite(value?.scrollX) && Number.isFinite(value?.scrollY)
    && Number.isFinite(value?.zoom?.value) && value.zoom.value > 0;
}

async function readBoard(filePath) {
  const contents = await readFile(filePath);
  const revision = contentRevision(contents);
  const snapshot = JSON.parse(contents.toString("utf8"));
  // Older archives and history copies are self-contained. A stale or
  // damaged view preference must never block access to the actual scene.
  const view = await readJson(viewportPath(filePath)).catch(error => {
    if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
  });
  if (view?.revision === revision && validViewport(view.viewport)) snapshot.viewport = view.viewport;
  return { snapshot, revision };
}

async function confirmBoardView(board, request, body, response) {
  if (!body || typeof body !== "object" || Array.isArray(body)
      || Object.keys(body).some(key => key !== "viewport")
      || ("viewport" in body && !validViewport(body.viewport))) {
    throw new ArchiveHttpError(400, "invalid_viewport", "Ungültiger Tafelausschnitt.");
  }
  if (!(await exists(board))) {
    throw new ArchiveHttpError(409, "board_revision_conflict", "Der geladene Canvasstand existiert nicht mehr.");
  }
  const revision = contentRevision(await readFile(board));
  requireCurrentBoardRevision(request, revision);
  // An unchanged departure only verifies its base. Leave a newer view
  // from another window alone. A pan replaces just three numbers.
  if (body.viewport) {
    const { scrollX, scrollY, zoom } = body.viewport;
    const viewport = { scrollX, scrollY, zoom: { value: zoom.value } };
    await writeAtomicJson(viewportPath(board), { revision, viewport });
    const saved = await readJson(viewportPath(board));
    if (saved.revision !== revision || JSON.stringify(saved.viewport) !== JSON.stringify(viewport)
        || contentRevision(await readFile(board)) !== revision) {
      throw new ArchiveHttpError(409, "board_revision_conflict", "Tafelausschnitt konnte nicht bestätigt werden.");
    }
  }
  return jsonResponse(response, 200, { saved: true, revision });
}

function requireCurrentBoardRevision(request, currentRevision) {
  const ifMatch = request.headers["if-match"];
  if (typeof ifMatch !== "string" && request.headers["if-none-match"] !== "*") {
    throw new ArchiveHttpError(
      428,
      "board_revision_required",
      "Canvasstand wurde nicht gespeichert: Die geladene Basisrevision fehlt.",
    );
  }
  if (ifMatch !== currentRevision) {
    throw new ArchiveHttpError(
      409,
      "board_revision_conflict",
      "Canvasstand wurde nicht gespeichert: Im Archiv liegt bereits ein neuerer Stand.",
    );
  }
}

function requireNewBoardRevision(request) {
  if (request.headers["if-none-match"] === "*") return;
  if (typeof request.headers["if-match"] === "string") {
    throw new ArchiveHttpError(
      409,
      "board_revision_conflict",
      "Canvasstand wurde nicht gespeichert: Der zuvor geladene Archivstand existiert nicht mehr.",
    );
  }
  throw new ArchiveHttpError(
    428,
    "board_revision_required",
    "Canvasstand wurde nicht gespeichert: Die Information für einen neuen Archivstand fehlt.",
  );
}

async function exists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

async function preserveCurrent(filePath, historyRoot, prefix, minimumIntervalMs = 0) {
  if (!(await exists(filePath))) return;
  await mkdir(historyRoot, { recursive: true });
  if (minimumIntervalMs > 0) {
    const entries = await readdir(historyRoot, { withFileTypes: true });
    // Newer timestamps sort first. Names are only a search hint, since a
    // restore or manual copy can give any entry a more recent modification.
    const names = entries.filter(entry => entry.isFile() && entry.name.startsWith(prefix))
      .map(entry => entry.name).sort().reverse();
    const batchSize = 16;
    for (let i = 0; i < names.length; i += batchSize) {
      const batch = await Promise.all(names.slice(i, i + batchSize).map(name => stat(path.join(historyRoot, name))));
      if (batch.some(entry => Date.now() - entry.mtimeMs < minimumIntervalMs)) return;
    }
  }
  await copyFile(filePath, path.join(historyRoot, `${prefix}-${timestamp()}-${randomUUID()}.json`), constants.COPYFILE_EXCL);
}

// A failed write rejects its caller, but cannot poison the next queued operation.
function createWriteQueue() {
  let tail = Promise.resolve();
  return operation => {
    const result = tail.then(operation);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };
}

function jsonBytes(value) {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
}

async function writeAtomicJson(filePath, value, options = {}) {
  return writeAtomicJsonBytes(filePath, jsonBytes(value), options);
}

async function writeAtomicJsonBytes(filePath, nextContents, options) {
  const currentContents = await exists(filePath) ? await readFile(filePath) : null;
  const identical = currentContents?.equals(nextContents) ?? false;
  options.checkCurrent?.(currentContents, identical);
  if (currentContents) {
    if (identical && !options.preserveIdentical) return false;
    if (options.historyRoot) {
      await preserveCurrent(
        filePath,
        options.historyRoot,
        options.historyPrefix ?? path.basename(filePath, ".json"),
        options.minimumHistoryIntervalMs ?? 0,
      );
    }
    if (identical) return false;
  }
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp-${randomUUID()}`;
  const temporary = await open(temporaryPath, "wx");
  try {
    try {
      await temporary.writeFile(nextContents);
    } finally {
      await temporary.close();
    }
    await replaceJsonFile(temporaryPath, filePath);
    return true;
  } catch (error) {
    // Drop only the file this write created, including partial data after ENOSPC.
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}

async function replaceJsonFile(temporaryPath, filePath) {
  // Windows readers/scanners can briefly deny replacement of an existing file.
  // Keep the same atomic rename inside the existing write queue: never unlink
  // the canonical file or repeat the revision/history part of the transaction.
  const retryDelays = process.platform === "win32" ? [10, 25, 50, 100, 200, 400] : [];
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(temporaryPath, filePath);
      return;
    } catch (error) {
      if (!["EPERM", "EACCES", "EBUSY"].includes(error?.code) || attempt >= retryDelays.length) throw error;
      await delay(retryDelays[attempt]);
    }
  }
}

async function readRequestBytes(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxRequestBytes) throw new Error("Archivdatensatz ist zu groß.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function readRequestJson(request) {
  return JSON.parse((await readRequestBytes(request)).toString("utf8"));
}

function lessonRoot(archiveRoot, catalog, lessonId) {
  const safeLessonId = safeSegment(lessonId);
  const lesson = catalog.lessons.find((candidate) => candidate.id === lessonId);
  if (!lesson) return path.join(archiveRoot, "_unassigned", "stunden", safeLessonId);
  return catalogLessonRoot(archiveRoot, lesson);
}

function catalogLessonRoot(archiveRoot, lesson) {
  return path.join(
    archiveRoot,
    "faecher",
    safeSegment(lesson.subjectId),
    "reihen",
    safeSegment(lesson.seriesId),
    "stunden",
    safeSegment(lesson.id),
  );
}

export function ensureLessonMaterialBases(catalog, currentCatalog = null) {
  const currentSeries = new Map((currentCatalog?.series ?? []).map(series => [series.id, series]));
  const currentLessons = new Map((currentCatalog?.lessons ?? []).map((lesson) => [lesson.id, lesson]));
  return {
    ...catalog,
    series: catalog.series.map(({materialBasis, ...series}) => {
      const previous = currentSeries.get(series.id);
      if (!previous && series.archiveRole === "material-basis") series.archiveRole = "navigation";
      return previous?.materialBasis ? {...series, materialBasis: previous.materialBasis} : series;
    }),
    lessons: catalog.lessons.map((lesson) => {
      const previous = currentLessons.get(lesson.id);
      if (previous && (previous.subjectId !== lesson.subjectId || previous.seriesId !== lesson.seriesId)) {
        throw new ArchiveHttpError(409, "lesson_path_conflict",
          "Der Speicherort einer bestehenden Stunde kann nicht über den Katalog geändert werden. Bitte die Stunde kopieren.");
      }
      // Preserve existing assignments without propagating legacy shared paths to new lessons.
      return { ...lesson, materialBasis: previous ? resolveLessonMaterialBasis(previous) : ownLessonMaterialBasis(lesson) };
    }),
  };
}

const materialMimeTypes = new Map([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".pdf", "application/pdf"],
  [".mp3", "audio/mpeg"],
  [".m4a", "audio/mp4"],
  [".aac", "audio/aac"],
  [".wav", "audio/wav"],
  [".ogg", "audio/ogg"],
  [".oga", "audio/ogg"],
  [".opus", "audio/ogg"],
  [".webm", "audio/webm"],
  [".flac", "audio/flac"],
  [".mp4", "video/mp4"],
]);

function materialMimeType(filePath) {
  return materialMimeTypes.get(path.extname(filePath).toLocaleLowerCase("en-US")) ?? null;
}

function materialKind(mimeType) {
  if (mimeType === "application/pdf") return "pdf";
  if (mimeType.startsWith("audio/")) return "audio";
  if (mimeType.startsWith("video/")) return "video";
  return "image";
}

function resolveArchiveRelativePath(archiveRoot, relativePath) {
  if (typeof relativePath !== "string" || !relativePath.trim() || path.isAbsolute(relativePath)) {
    throw new Error("Ungültiger Materialpfad.");
  }
  const normalizedArchiveRoot = path.resolve(archiveRoot);
  const resolvedPath = path.resolve(normalizedArchiveRoot, relativePath);
  if (resolvedPath !== normalizedArchiveRoot && !resolvedPath.startsWith(`${normalizedArchiveRoot}${path.sep}`)) {
    throw new Error("Materialpfad liegt außerhalb des Unterrichtsarchivs.");
  }
  return resolvedPath;
}

function lessonMaterialBasis(archiveRoot, catalog, lessonId) {
  const lesson = catalog.lessons.find((candidate) => candidate.id === lessonId);
  if (!lesson) return null;
  const series = catalog.series.find((candidate) => candidate.id === lesson.seriesId);
  return materialBasisForLesson(archiveRoot,lesson,series?.label);
}

function materialBasisForLesson(archiveRoot, lesson, seriesLabel) {
  const materialBasis = resolveLessonMaterialBasis(lesson);
  const archivePath = materialBasis.archivePath;
  const scope = materialBasis.scope
    ?? (archivePath === lessonMaterialArchivePath(lesson) ? "lesson" : "series");
  return {
    archiveSeriesId: materialBasis.archiveSeriesId ?? lesson.seriesId,
    archivePath,
    label: scope === "lesson" ? lesson.title : seriesLabel ?? "Material",
    scope,
    root: resolveArchiveRelativePath(archiveRoot, archivePath),
  };
}

const materialNamesFileName = ".material-names.json";

const materialOrderFileName = ".material-order.json";
class ArchiveChangedDuringRead extends Error {}

// Listings also reach the agent. Darwin O_NOFOLLOW_ANY (sys/fcntl.h)
// rejects a link in any path segment below the canonical archive. A
// directory listing only supplies candidate names. Every returned file
// must independently pass the handle check, including inside HTML packages.
async function checkedMetadata(file, directory, use) {
  const flags = process.platform === "darwin" ? 0x20000000 : constants.O_NOFOLLOW ?? 0;
  const before = await lstat(file, {bigint: true});
  if (directory ? !before.isDirectory() : !before.isFile() || before.nlink !== 1n) {
    throw new Error("Ungültiger Archivbestand.");
  }
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK | flags);
  try {
    const verify = async () => {
      const current = await handle.stat({bigint: true});
      if (current.dev !== before.dev || current.ino !== before.ino || current.nlink !== before.nlink ||
          current.ctimeNs !== before.ctimeNs || current.mtimeNs !== before.mtimeNs || current.size !== before.size) {
        throw new ArchiveChangedDuringRead("Archivbestand wurde während des Lesens geändert.");
      }
    };
    await verify();
    const result = await use(handle, before);
    await verify();
    return result;
  } finally { await handle.close(); }
}

const readMaterialText = file => checkedMetadata(file, false, handle => handle.readFile("utf8"));
const materialInventory = {
  readText: readMaterialText,
  entries: directory => process.platform === "darwin"
    ? checkedMetadata(directory, true, () => readdir(directory, {withFileTypes: true}))
    : readdir(directory, {withFileTypes: true}),
  attributes: file => process.platform === "darwin"
    ? checkedMetadata(file, false, handle => handle.stat())
    : lstat(file),
};

async function readMaterialJson(archiveRoot, file) {
  const canonical = path.join(await realpath(archiveRoot), path.relative(archiveRoot, file));
  return JSON.parse(await readMaterialText(canonical));
}

async function readMaterialOrder(archiveRoot, materialRoot) {
  const file = path.join(materialRoot, materialOrderFileName);
  if (!(await exists(file))) return [];
  const document = await readMaterialJson(archiveRoot, file);
  if (document.schemaVersion !== 1 || !validMaterialPaths(document.paths)) {
    throw new Error("Materialreihenfolge im Archiv ist ungültig.");
  }
  return document.paths;
}

async function readMaterialNames(archiveRoot, materialRoot) {
  const file = path.join(materialRoot, materialNamesFileName);
  if (!(await exists(file))) return { schemaVersion: 1, names: {} };
  const document = await readMaterialJson(archiveRoot, file);
  if (document.schemaVersion !== 1 || !document.names || typeof document.names !== "object"
      || Array.isArray(document.names) || Object.values(document.names).some(value => !validMaterialDisplayName(value))) {
    throw new Error("Materialnamen im Archiv sind ungültig.");
  }
  return document;
}

async function interactivePackageRoot(archiveRoot, basis, materialId) {
  const directory = path.join(basis.root, interactiveMaterialFolderName, materialId);
  if (!(await archiveDirectoryAvailable(archiveRoot, directory))) {
    throw new ArchiveHttpError(404, "not_found", "Material nicht gefunden.");
  }
  return directory;
}

// Only the stylesheet changes. HTML, field keys, assets and all board references
// retain their identity. Stage outside the package so readers never see temp files.
async function worksheetStyle(archiveRoot, lessonId, id, file, change) {
  archiveRoot = await realpath(archiveRoot);
  const archive = await readArchive(archiveRoot);
  const basis = lessonMaterialBasis(archiveRoot, archive.catalog, lessonId);
  if (!teachingCatalog(archive).lessons.some(lesson=>lesson.id===lessonId) || !basis || basis.scope !== 'lesson' || !/^[a-z0-9][a-z0-9._-]*$/i.test(id) ||
      !/^[a-z0-9][a-z0-9._-]*\.css$/i.test(file))
    throw new ArchiveHttpError(400,'invalid-style','Ungültiges Arbeitsblatt oder Stylesheet.');
  const root = await interactivePackageRoot(archiveRoot,basis,id);
  const relative = path.posix.join(interactiveMaterialFolderName,id);
  if ((await readMaterialRemovals(archiveRoot)).some(record => record.archiveMaterialPath === path.posix.join(basis.archivePath,relative)))
    throw new ArchiveHttpError(404,'missing-style','Arbeitsblatt wurde entfernt.');
  await readInteractiveMaterialPackage(root,relative,{...materialInventory,requirePrint:true,checkRoom:true});
  const readStyle = file => checkedMetadata(file, false, handle => handle.readFile());
  const files = await listInteractiveMaterialFiles(root);
  if (!files.some(item=>item.path===file)) throw new ArchiveHttpError(404,'missing-style','Stylesheet fehlt.');
  const target = path.join(root,file);
  const previous = await readStyle(target);
  const hash = data => createHash('sha256').update(data).digest('hex');
  const revision = hash(previous);
  const history = path.join(archiveRoot,'.history','worksheet-styles',hash(JSON.stringify([basis.archivePath,id,file])));
  if (change === undefined) {
    const versions = [];
    if (await archiveDirectoryAvailable(archiveRoot,history)) {
      for (const entry of await materialInventory.entries(history)) {
        if (!entry.isFile() || entry.name === revision || !/^[a-f0-9]{64}$/.test(entry.name)) continue;
        const {mtimeMs} = await materialInventory.attributes(path.join(history,entry.name));
        versions.push({revision:entry.name, savedAt:new Date(mtimeMs).toISOString()});
      }
    }
    versions.sort((a,b) => b.savedAt.localeCompare(a.savedAt));
    return {path:relative,file,revision,versions:versions.slice(0,20)};
  }
  if (change?.expectedRevision !== revision)
    throw new ArchiveHttpError(409,'style-conflict','Druckgestaltung wurde inzwischen geändert. Stand erneut prüfen.');
  if (!await archiveDirectoryAvailable(archiveRoot,history,{create:true})) throw new Error('Ungültige Materialhistorie.');
  let next;
  if (typeof change.css==='string' && change.restore===undefined && change.css.trim()) {
    next=Buffer.from(change.css);
  } else if (typeof change.restore==='string' && /^[a-f0-9]{64}$/.test(change.restore) && change.css===undefined) {
    const saved=path.join(history,change.restore);
    if (!await exists(saved)) throw new ArchiveHttpError(404,'missing-style','Gesicherter Stand fehlt.');
    if (!(await lstat(saved)).isFile()) throw new Error('Ungültige Sicherung.');
    next=await readStyle(saved);
    if (hash(next)!==change.restore)
      throw new Error('Ungültige Sicherung.');
  } else throw new ArchiveHttpError(400,'invalid-style','Stylesheet oder Wiederherstellungsstand fehlt.');
  const total=files.reduce((sum,item)=>sum+(/^(audio|video)\//.test(item.mimeType)?0:item.size),0);
  if (total-previous.length+next.length>interactiveMaterialMaxBytes)
    throw new ArchiveHttpError(400,'style-budget','Paket überschreitet das Inhaltsbudget.');
  const result={path:relative,file,revision:hash(next),previousRevision:revision,changed:!previous.equals(next)};
  if (!result.changed) return result;
  const backup=path.join(history,revision);
  try { await writeFile(backup,previous,{flag:'wx'}); }
  catch(error) {
    if(error.code!=='EEXIST'||!(await lstat(backup)).isFile()||!(await readStyle(backup)).equals(previous)) throw error;
  }
  const staged=path.join(history,randomUUID()+'.tmp');
  try {
    await writeFile(staged,next,{flag:'wx'});
    const latest=await readArchive(archiveRoot);
    const current=teachingCatalog(latest).lessons.some(lesson=>lesson.id===lessonId)
      ?lessonMaterialBasis(archiveRoot,latest.catalog,lessonId):null;
    if (current?.root!==basis.root || !await archiveDirectoryAvailable(archiveRoot,root) ||
        !(await lstat(target)).isFile() || !(await readStyle(target)).equals(previous))
      throw new ArchiveHttpError(409,'style-conflict','Materialziel wurde geändert.');
    await rename(staged,target);
  } finally { await rm(staged,{force:true}); }
  return result;
}

async function listLessonMaterials(archiveRoot, materialRoot, {strict = false, onlyPaths, matchContent, removals = []} = {}) {
  if (!(await archiveDirectoryAvailable(archiveRoot, materialRoot))) return [];
  const basisPath = path.relative(archiveRoot, materialRoot);
  archiveRoot = await realpath(archiveRoot);
  materialRoot = path.join(archiveRoot, basisPath);
  const materials = [];

  async function visit(currentRoot, relativeRoot = "") {
    const entries = await materialInventory.entries(currentRoot);
    entries.sort((left, right) => left.name.localeCompare(right.name, "de-DE", { numeric: true }));
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "_history" || entry.name === "stunden") continue;
      const relativePath = relativeRoot ? path.join(relativeRoot, entry.name) : entry.name;
      if (onlyPaths && !onlyPaths.has(relativePath.split(path.sep).join('/'))) continue;
      const absolutePath = path.join(currentRoot, entry.name);
      if (entry.isSymbolicLink()) {
        if (strict) throw new Error('Verknüpfungen im Materialordner sind nicht übertragbar.');
        continue;
      }
      if (entry.isDirectory()) {
        const portablePath = relativePath.split(path.sep).join("/");
        const packageSegments = portablePath.split("/");
        if (packageSegments.length === 2 && packageSegments[0] === interactiveMaterialFolderName) {
          try {
            const interactive = await readInteractiveMaterialPackage(absolutePath, portablePath, materialInventory);
            materials.push({
              path: interactive.path,
              name: interactive.title,
              folder: interactiveMaterialFolderName,
              kind: "interactive",
              mimeType: "text/html",
              size: interactive.size,
              modifiedAt: interactive.modifiedAt,
              id: interactive.id,
              entry: interactive.entry,
              print: interactive.print,
              defaultViewport: interactive.defaultViewport,
            });
          } catch (error) {
            if (strict) throw error;
            // Ungültige Pakete sind kein teilweise verwendbares Material und werden nicht einzeln aufgelistet.
          }
          continue;
        }
        await visit(absolutePath, relativePath);
        continue;
      }
      if (!entry.isFile()) continue;
      const mimeType = materialMimeType(entry.name);
      if (!mimeType) continue;
      // Exclude an unsafe entry without hiding unrelated classroom materials.
      if (process.platform === "darwin" && (await lstat(absolutePath)).nlink !== 1) continue;
      const metadata = await materialInventory.attributes(absolutePath);
      const portablePath = relativePath.split(path.sep).join("/");
      const folder = path.posix.dirname(portablePath);
      materials.push({
        path: portablePath,
        name: entry.name,
        folder: folder === "." ? null : folder,
        kind: materialKind(mimeType),
        mimeType,
        size: metadata.size,
        modifiedAt: metadata.mtime.toISOString(),
      });
    }
  }

  await visit(materialRoot);
  const { names } = await readMaterialNames(archiveRoot, materialRoot);
  const order = new Map((await readMaterialOrder(archiveRoot, materialRoot)).map((item, index) => [item, index]));
  const listed = [...materials, ...(onlyPaths && !onlyPaths.has("@links") ? [] : await listLessonMaterialLinks(archiveRoot, materialRoot))].map(material => ({
    ...material,
    ...(Object.hasOwn(names, material.path) ? { displayName: names[material.path] } : {}),
  })).sort((left, right) => (order.get(left.path) ?? Infinity) - (order.get(right.path) ?? Infinity));
  if (!matchContent && !removals.length) return listed;
  const removed = new Set(removals.map(record => record.archiveMaterialPath));
  const basis = basisPath.split(path.sep).join("/");
  const visible = listed.filter(item => !removed.has(path.posix.join(basis, item.path)));
  return matchContent ? matchContent(materialRoot, visible) : visible;
}

// Canonical removal records also prevent stale board/outbox saves resurrecting sources.
async function readMaterialRemovalDocument(archiveRoot) {
  const file = path.join(archiveRoot, ".material-removals.json");
  if (!(await exists(file))) return {removals: [], revoked: {}};
  const document = await readMaterialJson(archiveRoot, file);
  if (document.schemaVersion !== 1 || !Array.isArray(document.removals)
      || document.removals.some(record => typeof record.archiveMaterialPath !== "string"
        || typeof record.lessonId !== "string" || typeof record.fileName !== "string"
        || record.lessonIds !== undefined && (!Array.isArray(record.lessonIds) || record.lessonIds.some(id => typeof id !== "string"))
        || record.elementIdsByLesson !== undefined && (!record.elementIdsByLesson || typeof record.elementIdsByLesson !== "object"
          || Object.values(record.elementIdsByLesson).some(ids => !Array.isArray(ids) || ids.some(id => typeof id !== "string"))))) {
    throw new Error("Material-Entfernungen im Archiv sind ungültig.");
  }
  const revoked = document.revoked ?? {};
  if (!revoked || typeof revoked !== "object" || Array.isArray(revoked)
    || Object.values(revoked).some(value => typeof value !== "string" || !/^[a-f0-9-]{36}$/.test(value))) {
    throw new Error("Die Materialfreigaben im Archiv sind ungültig.");
  }
  return {removals: document.removals, revoked};
}
export async function readMaterialRemovals(archiveRoot) {
  return (await readMaterialRemovalDocument(archiveRoot)).removals;
}
export async function materialRevocations(archiveRoot) {
  return new Map(Object.entries((await readMaterialRemovalDocument(archiveRoot)).revoked));
}
async function writeMaterialRemovals(archiveRoot, removals, revokePath) {
  const {revoked} = await readMaterialRemovalDocument(archiveRoot);
  const next = revokePath ? {...revoked, [revokePath]: randomUUID()} : revoked;
  await writeAtomicJson(path.join(archiveRoot, ".material-removals.json"), {schemaVersion: 1, removals, revoked: next}, {
    historyRoot: path.join(archiveRoot, "_history", "material-removals"),
  });
}
async function reactivateMaterial(archiveRoot, archiveMaterialPath) {
  const removals = await readMaterialRemovals(archiveRoot);
  if (removals.some(record => record.archiveMaterialPath === archiveMaterialPath))
    await writeMaterialRemovals(archiveRoot, removals.filter(record => record.archiveMaterialPath !== archiveMaterialPath));
}

// A fresh file/package at a removed path is an explicit additive reimport.
async function reactivateRestoredSources(archiveRoot, {persist = true} = {}) {
  const removals = await readMaterialRemovals(archiveRoot);
  const retained = [];
  for (const record of removals) {
    if (record.archiveMaterialPath.includes("/@links/")
      || !(await exists(resolveArchiveRelativePath(archiveRoot, record.archiveMaterialPath)))) retained.push(record);
  }
  if (persist && retained.length !== removals.length) await writeMaterialRemovals(archiveRoot, retained);
  return retained;
}

// A sandboxed document has an opaque origin. WebKit needs the explicit
// package URL for relative resources. Both sources come from the serving
// host, never from the material. Practice has an additional embedding window.
function interactiveMaterialCsp(assetSource, practiceHost) {
  const sources = practiceHost ? assetSource : assetSource ? `'self' ${assetSource}` : "'self'";
  return [
    "default-src 'none'",
    "base-uri 'none'",
    "connect-src 'none'",
    `font-src ${sources} data:`,
    "form-action 'none'",
    practiceHost ? `frame-ancestors 'self' ${practiceHost}` : "frame-ancestors 'self'",
    "frame-src 'none'",
    `img-src ${sources} data: blob:`,
    `media-src ${sources} blob:`,
    "object-src 'none'",
    `script-src ${sources} 'unsafe-inline'`,
    `style-src ${sources} 'unsafe-inline'`,
  ].join("; ");
}

const interactiveMaterialBridge = `<script data-tafelraum-bridge>(()=>{
  if(window.__tafelraumBridge)return;
  window.__tafelraumBridge=true;
  const interactiveSelector=[
    "a[href]","button","input","label","select","summary","textarea",
    "[contenteditable='true']","[draggable='true']","[data-tafelraum-interactive]",
    "[role='button']","[role='checkbox']","[role='combobox']","[role='link']",
    "[role='listbox']","[role='option']","[role='radio']","[role='slider']",
    "[role='spinbutton']","[role='switch']","[role='tab']"
  ].join(",");
  let backgroundPanEnabled=false;
  let materialMoveEnabled=false;
  let movingMaterial=false;
  let roomInputEnabled=false;
  let roomTouch=null;
  let roomDrag=null;
  let panPointerId=null;
  let panTarget=null;
  let lastPoint={clientX:0,clientY:0,screenX:0,screenY:0};
  let lastRootScroll={x:-1,y:-1};
  const roomInnerScroll=new Map();
  const roomScrollPath=node=>{
    const path=[];let current=node;
    while(current&&current!==document.documentElement&&path.length<24){
      const parent=current.parentElement;if(!parent)return null;
      path.push(Array.prototype.indexOf.call(parent.children,current));current=parent;
    }
    return current===document.documentElement?path.reverse():null;
  };
  const contentOwnsPointer=target=>target instanceof Element&&Boolean(target.closest(interactiveSelector));
  const scrollRoot=()=>document.querySelector("body > div[data-tafelraum-surface]")||document.scrollingElement;
  // At high zoom a native WebKit scroll layer can rasterize even sibling
  // text. Keep DOM scroll positions and the previous gutter, and use the same
  // scroll chain as Room. Normal zoom restores the browser's own controls.
  const managed=new Set();
  const fractions=new WeakMap();
  const setScrollMode=enabled=>{
    if(!enabled){
      for(const node of managed){
        fractions.delete(node);
        node.removeAttribute("data-tafelraum-scroll");
        node.style.removeProperty("--tafelraum-gutter-padding");
      }
      managed.clear();
      return;
    }
    const root=scrollRoot();
    const candidates=[root,...document.querySelectorAll("textarea")];
    const plan=[];
    for(const node of candidates){
      if(!node||managed.has(node))continue;
      const style=getComputedStyle(node);
      if(!/^(auto|scroll|overlay|visible)$/.test(style.overflowY))continue;
      const gutter=node===document.scrollingElement?innerWidth-node.clientWidth:
        node.offsetWidth-node.clientWidth-parseFloat(style.borderLeftWidth)-parseFloat(style.borderRightWidth);
      if(gutter>1&&style.boxSizing!=="border-box"&&node!==document.scrollingElement)continue;
      plan.push([node,gutter>1?parseFloat(style.paddingRight)+gutter:0]);
    }
    for(const [node,padding] of plan){
      managed.add(node);
      node.setAttribute("data-tafelraum-scroll",padding?"gutter":"plain");
      if(padding)node.style.setProperty("--tafelraum-gutter-padding",padding+"px");
    }
  };
  const scrollableAxis=(node,root,axis)=>{
    if(node===root||managed.has(node))return true;
    const style=getComputedStyle(node);
    return /^(auto|scroll|overlay)$/.test(axis==="x"?style.overflowX:style.overflowY);
  };
  const canScrollToward=(target,deltaX,deltaY)=>{
    const vertical=Math.abs(deltaY)>=Math.abs(deltaX);
    const delta=vertical?deltaY:deltaX;
    if(delta===0)return null;
    const root=scrollRoot();
    for(let node=target instanceof Element?target:null;node;node=node.parentElement){
      const viewport=vertical?node.clientHeight:node.clientWidth;
      const extent=vertical?node.scrollHeight:node.scrollWidth;
      const position=vertical?node.scrollTop:node.scrollLeft;
      if(extent>viewport+1&&scrollableAxis(node,root,vertical?"y":"x")
        &&(delta<0?position>0.5:position<extent-viewport-0.5))return node;
    }
    return null;
  };
  const scrollMaterial=(target,deltaX,deltaY)=>{
    const root=scrollRoot();
    let changed=false;
    for(const axis of ["x","y"]){
      let remainder=axis==="x"?deltaX:deltaY;
      if(!remainder)continue;
      for(let node=target instanceof Element?target:null;node;node=node.parentElement){
        if(!scrollableAxis(node,root,axis))continue;
        const extent=axis==="x"?node.scrollWidth:node.scrollHeight;
        const viewport=axis==="x"?node.clientWidth:node.clientHeight;
        if(extent<=viewport+1)continue;
        const before=axis==="x"?node.scrollLeft:node.scrollTop;
        // Preserve precise wheel deltas on WebKit builds that round scrollTop.
        const offsets=fractions.get(node)||{};
        const previous=offsets[axis];
        if(previous?.position===before)remainder+=previous.error;
        const after=Math.max(0,Math.min(extent-viewport,before+remainder));
        if(axis==="x")node.scrollLeft=after;else node.scrollTop=after;
        const position=axis==="x"?node.scrollLeft:node.scrollTop;
        offsets[axis]={position,error:Math.abs(after-position)<1?after-position:0};
        fractions.set(node,offsets);
        if(position!==before){
          changed=true;
          if(roomInputEnabled&&node!==root&&roomInnerScroll.size<64){
            const path=roomScrollPath(node);
            if(path)roomInnerScroll.set(path.join("."),{path,x:node.scrollLeft,y:node.scrollTop});
          }
        }
        remainder-=after-before;
        if(!roomInputEnabled||Math.abs(remainder)<=.1)break;
      }
    }
    postRootScroll();
    if(changed&&roomInputEnabled){
      window.parent.postMessage({type:"tafelraum:interactive-room-user-scroll"},"*");
      window.parent.postMessage({type:"tafelraum:interactive-room-scroll-state",entries:[...roomInnerScroll.values()]},"*");
    }
  };
  const roomPan=(x,y,dx,dy)=>scrollMaterial(document.elementFromPoint(x,y),dx,dy);
  const postRootScroll=()=>{
    const root=scrollRoot();
    const x=Math.max(0,root?.scrollLeft||0),y=Math.max(0,root?.scrollTop||0);
    if(x===lastRootScroll.x&&y===lastRootScroll.y)return;
    lastRootScroll={x,y};
    window.parent.postMessage({type:"tafelraum:interactive-scroll",scrollX:x,scrollY:y},"*");
  };
  const pointerPoint=event=>({clientX:event.clientX,clientY:event.clientY,screenX:event.screenX,screenY:event.screenY});
  const textOwnsPoint=event=>{
    // Hit the rendered character, not the bounding box of an entire paragraph.
    const caret=document.caretPositionFromPoint?.(event.clientX,event.clientY);
    const range=caret?document.createRange():document.caretRangeFromPoint?.(event.clientX,event.clientY);
    if(caret)range.setStart(caret.offsetNode,caret.offset);
    if(!range||range.startContainer.nodeType!==Node.TEXT_NODE)return false;
    const node=range.startContainer,offset=range.startOffset;
    if(getComputedStyle(node.parentElement).userSelect==="none")return false;
    for(const index of [offset-1,offset]){
      if(index<0||index>=node.textContent.length||/[\\r\\n\\t]/.test(node.textContent[index]))continue;
      const character=document.createRange();character.setStart(node,index);character.setEnd(node,index+1);
      for(const rect of character.getClientRects()){
        if(event.clientX>=rect.left&&event.clientX<=rect.right&&event.clientY>=rect.top&&event.clientY<=rect.bottom)return true;
      }
    }
    return false;
  };
  const scrollbarOwnsPoint=event=>{
    for(let node=event.target instanceof Element?event.target:null;node;node=node.parentElement){
      const rect=node.getBoundingClientRect();
      if(node===document.documentElement){
        if(event.clientX>=node.clientWidth||event.clientY>=node.clientHeight)return true;
      }else if((node.scrollHeight>node.clientHeight&&event.clientX>=rect.left+node.clientLeft+node.clientWidth)
        ||(node.scrollWidth>node.clientWidth&&event.clientY>=rect.top+node.clientTop+node.clientHeight))return true;
    }
    return false;
  };
  const materialContentOwnsPointer=event=>contentOwnsPointer(event.target)||textOwnsPoint(event)||scrollbarOwnsPoint(event)
    ||event.target instanceof Element&&Boolean(event.target.closest("canvas,video,audio,[role='textbox'],[contenteditable]:not([contenteditable='false'])"))
    ||event.target instanceof Element&&getComputedStyle(event.target).cursor==="pointer";
  const postPan=(phase,point=lastPoint)=>window.parent.postMessage({
    type:movingMaterial?"tafelraum:interactive-material-move":"tafelraum:interactive-pan",phase,pointerId:panPointerId,
    clientX:point.clientX,clientY:point.clientY,screenX:point.screenX,screenY:point.screenY
  },"*");
  const finishPan=(phase,event)=>{
    if(panPointerId===null||event&&event.pointerId!==panPointerId)return;
    if(event){lastPoint=pointerPoint(event);event.preventDefault();event.stopImmediatePropagation()}
    postPan(phase);
    const id=panPointerId,target=panTarget;panPointerId=null;panTarget=null;
    if(target?.hasPointerCapture?.(id))target.releasePointerCapture(id);
  };
  window.addEventListener("message",event=>{
    if(event.source!==window.parent)return;
    if(event.data?.type==="tafelraum:interactive-scroll-mode"){
      setScrollMode(event.data.enlarged===true);
      return;
    }
    if(event.data?.type==="tafelraum:interactive-room-input"){
      roomInputEnabled=true;backgroundPanEnabled=false;materialMoveEnabled=false;finishPan("cancel");
      document.documentElement.dataset.tafelraumRoomInput="true";
      return;
    }
    if(event.data?.type==="tafelraum:interactive-room-scroll"){
      const x=event.data.scrollX,y=event.data.scrollY;
      if([x,y].every(value=>typeof value==="number"&&Number.isFinite(value)&&value>=0&&value<=1000000)){
        const root=scrollRoot();if(root){root.scrollLeft=x;root.scrollTop=y;}
      }
      return;
    }
    if(event.data?.type==="tafelraum:interactive-room-pan"){
      const {clientX,clientY,deltaX,deltaY}=event.data;
      if([clientX,clientY,deltaX,deltaY].every(value=>typeof value==="number"&&Number.isFinite(value)&&Math.abs(value)<=100000)){
        roomPan(clientX,clientY,deltaX,deltaY);
      }
      return;
    }
    if(event.data?.type==="tafelraum:interactive-room-restore"&&Array.isArray(event.data.entries)){
      for(const entry of event.data.entries.slice(0,64)){
        if(!Array.isArray(entry.path)||entry.path.length>24||!entry.path.every(index=>Number.isInteger(index)&&index>=0&&index<1000))continue;
        if(![entry.x,entry.y].every(value=>typeof value==="number"&&Number.isFinite(value)&&value>=0&&value<=1000000))continue;
        let node=document.documentElement;
        for(const index of entry.path){node=node.children[index];if(!node)break;}
        if(node){node.scrollLeft=entry.x;node.scrollTop=entry.y;roomInnerScroll.set(entry.path.join("."),entry);}
      }
      return;
    }
    if(event.data?.type==="tafelraum:interactive-material-move-mode"){
      const enabled=event.data.enabled===true;
      if(materialMoveEnabled&&!enabled&&movingMaterial)finishPan("cancel");
      materialMoveEnabled=enabled;
      return;
    }
    if(event.data?.type!=="tafelraum:interactive-pan-mode")return;
    backgroundPanEnabled=event.data.enabled===true;
    if(!backgroundPanEnabled&&!materialMoveEnabled)finishPan("cancel");
  });
  window.addEventListener("pointerdown",event=>{
    if((!backgroundPanEnabled&&!materialMoveEnabled)||panPointerId!==null||!event.isPrimary||event.button!==0)return;
    movingMaterial=materialMoveEnabled&&!backgroundPanEnabled;
    if(movingMaterial?materialContentOwnsPointer(event):contentOwnsPointer(event.target))return;
    panPointerId=event.pointerId;
    panTarget=event.target instanceof Element?event.target:document.documentElement;
    lastPoint=pointerPoint(event);
    // A material gesture moves this iframe itself. Its host takes over pointer
    // routing; iframe capture would become stale as the browsing context moves.
    if(!movingMaterial)panTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
    event.stopImmediatePropagation();
    postPan("start");
  },{capture:true});
  // Cancelling pointerdown alone does not prevent native touch scrolling.
  // Cancel only a neutral canvas/material gesture; controls and text keep their
  // native touch handling, without a blanket touch-action rule on the iframe.
  window.addEventListener("touchstart",event=>{
    if((!backgroundPanEnabled&&!materialMoveEnabled)||event.touches.length!==1)return;
    const touch=event.touches[0];
    const point={target:event.target,clientX:touch.clientX,clientY:touch.clientY};
    if(materialMoveEnabled&&!backgroundPanEnabled?materialContentOwnsPointer(point):contentOwnsPointer(event.target))return;
    event.preventDefault();
  },{capture:true,passive:false});
  window.addEventListener("pointermove",event=>{
    if(event.pointerId!==panPointerId)return;
    lastPoint=pointerPoint(event);
    event.preventDefault();
    event.stopImmediatePropagation();
    postPan("move");
  },{capture:true});
  window.addEventListener("pointerup",event=>finishPan("end",event),{capture:true});
  window.addEventListener("pointercancel",event=>finishPan("cancel",event),{capture:true});
  window.addEventListener("lostpointercapture",event=>finishPan("cancel",event),{capture:true});
  window.addEventListener("blur",()=>finishPan("cancel"));
  window.addEventListener("keydown",event=>{
    if(event.key==="Escape"&&movingMaterial&&panPointerId!==null){finishPan("cancel");event.preventDefault();event.stopImmediatePropagation();}
  },{capture:true});
  window.addEventListener("pointerdown",event=>{
    if(!roomInputEnabled||event.pointerType==="touch"||!event.isPrimary||event.button!==0||contentOwnsPointer(event.target))return;
    roomDrag={id:event.pointerId,x:event.clientX,y:event.clientY};
    event.target?.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  },{capture:true});
  window.addEventListener("pointermove",event=>{
    if(!roomDrag||event.pointerId!==roomDrag.id)return;
    const deltaX=roomDrag.x-event.clientX,deltaY=roomDrag.y-event.clientY;
    roomDrag={id:event.pointerId,x:event.clientX,y:event.clientY};
    event.preventDefault();roomPan(event.clientX,event.clientY,deltaX,deltaY);
  },{capture:true});
  window.addEventListener("pointerup",event=>{if(roomDrag?.id===event.pointerId)roomDrag=null;},{capture:true});
  window.addEventListener("pointercancel",event=>{if(roomDrag?.id===event.pointerId)roomDrag=null;},{capture:true});
  window.addEventListener("touchstart",event=>{
    roomTouch=null;
    if(event.defaultPrevented||event.touches.length!==1||(!roomInputEnabled&&!managed.size))return;
    if(contentOwnsPointer(event.target)&&!managed.has(event.target))return;
    const touch=event.touches[0];roomTouch={id:touch.identifier,x:touch.clientX,y:touch.clientY};
  },{capture:true,passive:true});
  window.addEventListener("touchmove",event=>{
    if(!roomTouch||event.touches.length!==1)return;
    const touch=event.touches[0];if(touch.identifier!==roomTouch.id)return;
    const deltaX=roomTouch.x-touch.clientX,deltaY=roomTouch.y-touch.clientY;
    roomTouch={id:touch.identifier,x:touch.clientX,y:touch.clientY};
    const owner=roomInputEnabled?event.target:canScrollToward(event.target,deltaX,deltaY);
    if(!roomInputEnabled&&!managed.has(owner))return;
    event.preventDefault();scrollMaterial(owner,deltaX,deltaY);
  },{capture:true,passive:false});
  window.addEventListener("touchend",()=>{roomTouch=null;},{capture:true});
  window.addEventListener("touchcancel",()=>{roomTouch=null;},{capture:true});
  // Hidden native bars also remove WebKit's default page key handling.
  window.addEventListener("keydown",event=>{
    if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
    if(event.target!==document.body&&event.target!==document.documentElement)return;
    const root=scrollRoot();
    if(!managed.has(root)||event.target.isContentEditable)return;
    const page=root.clientHeight*.9;
    const dy={ArrowDown:40,ArrowUp:-40,PageDown:page,PageUp:-page," ":page,Home:-root.scrollHeight,End:root.scrollHeight}[event.key];
    if(typeof dy!=="number"||!canScrollToward(root,0,dy))return;
    event.preventDefault();
    scrollMaterial(root,0,dy);
  });
  window.addEventListener("scroll",postRootScroll,{capture:true,passive:true});
  window.addEventListener("wheel",event=>{
    if(roomInputEnabled&&!event.ctrlKey&&!event.metaKey){
      event.preventDefault();
      const factor=event.deltaMode===1?16:event.deltaMode===2?window.innerHeight:1;
      roomPan(event.clientX,event.clientY,event.deltaX*factor,event.deltaY*factor);
      return;
    }
    if(event.ctrlKey||event.metaKey){
      event.preventDefault();
      window.parent.postMessage({type:"tafelraum:interactive-zoom",clientX:event.clientX,clientY:event.clientY,deltaMode:event.deltaMode,deltaX:event.deltaX,deltaY:event.deltaY},"*");
      return;
    }
    const owner=canScrollToward(event.target,event.deltaX,event.deltaY);
    if(owner){
      if(managed.has(owner)){
        event.preventDefault();
        const factor=event.deltaMode===1?16:event.deltaMode===2?window.innerHeight:1;
        scrollMaterial(owner,event.deltaX*factor,event.deltaY*factor);
      }
      return;
    }
    event.preventDefault();
    window.parent.postMessage({type:"tafelraum:interactive-wheel-pan",clientX:event.clientX,clientY:event.clientY,deltaMode:event.deltaMode,deltaX:event.deltaX,deltaY:event.deltaY,shiftKey:event.shiftKey},"*");
  },{capture:true,passive:false});
  postRootScroll();
})()</script>`;

// Native bars by default. Keep the same text width when the Mac host takes over.
const interactiveMaterialScrollbarStyle = `<style data-tafelraum-scrollbars>@media screen {
  [data-tafelraum-scroll] { overflow:hidden !important; }
  [data-tafelraum-scroll="gutter"] { padding-right:var(--tafelraum-gutter-padding) !important; }
  @layer tafelraum-material-base { :root { color-scheme: light; } }
  @supports not selector(::-webkit-scrollbar) {
    :root, * { scrollbar-color: #92999f Canvas; scrollbar-width: thin; }
  }
  ::-webkit-scrollbar { width: 10px; height: 10px; }
  ::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: Canvas; }
  ::-webkit-scrollbar-thumb { background: #92999f; border: 2px solid transparent; background-clip: padding-box; border-radius: 999px; }
  ::-webkit-scrollbar-thumb:hover { background-color: #737d85; }
}</style>`;

// Full viewport and isolated detail share one density signal. Keep scrolling
// inside the logical viewport so the transformed backing size cannot leak out.
export const interactiveDensityStyle = `
    body:has(> [data-tafelraum-surface]) { margin: 0; width: 100vw; height: 100dvh; overflow: clip; }
    body > [data-tafelraum-surface] {
      box-sizing: border-box; width: var(--tafelraum-width, 100vw);
      height: var(--tafelraum-height, 100dvh); overflow: auto;
    }
    :root[data-tafelraum-density="2"] body > [data-tafelraum-surface],
    :root[data-tafelraum-density="2"] [data-tafelraum-paint] {
      zoom: 2; transform-origin: 0 0; transform: scale(.5);
    }
    :root[data-tafelraum-density="2"] [data-tafelraum-surface] [data-tafelraum-paint] {
      zoom: 1; transform: none;
    }`;

function injectInteractiveMaterialBridge(html, playbackOutput = false, playbackLocal = false, sentenceCheck = false, density = false) {
  // Apply scrollbar chrome before the first paint; package colors remain its own.
  // Packages may omit an explicit head; insert before body content in that case.
  const insertionPoint = html.search(/<\/head\s*>|<body\b/i);
  const doctypeEnd = html.match(/^\s*<!doctype[^>]*>/i)?.[0].length ?? 0;
  const styleOffset = insertionPoint >= 0 ? insertionPoint : doctypeEnd;
  html = `${html.slice(0, styleOffset)}${interactiveMaterialScrollbarStyle}${html.slice(styleOffset)}`;
  const display = density ? `<style media="screen">
${interactiveDensityStyle}</style><script data-tafelraum-bridge>(${installInteractiveHtmlDensityBridge.toString()})()</script>` : "";
  const bridge = interactiveMaterialBridge + display
    + `<script data-tafelraum-bridge>(${installInteractiveHtmlStateBridge.toString()})()</script>`
    + (playbackOutput || playbackLocal ? playbackOutputScript(playbackLocal) : '')
    + (sentenceCheck ? sentenceCheckBridgeScript() : '');
  const bodyEnd = html.toLowerCase().lastIndexOf("</body>");
  return bodyEnd >= 0
    ? `${html.slice(0, bodyEnd)}${bridge}${html.slice(bodyEnd)}`
    : `${html}${bridge}`;
}

// Use the same state and playback bridges for archived HTML and the frozen
// exercise copy. The caller owns resource access and frame policy.
export function renderInteractiveMaterialHtml(response, html, interactive, resourcePath, requestUrl) {
  const params = requestUrl.searchParams;
  if (params.get("chat-preview") === "workspace") return Buffer.from(html, "utf8");
  const playback = resourcePath === interactive.entry ? interactive.playback : null;
  const mode = params.get("tafelraum-playback");
  const output = Boolean(playback && mode === "output");
  const local = Boolean(playback && mode === "local");
  if (output || local) {
    response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), display-capture=(), fullscreen=*");
  }
  const passive = !playback && mode === "passive";
  if ((playback && !output && !local) || passive) {
    const at = html.search(/<script\b|<\/head\s*>|<body\b/i);
    const offset = at < 0 ? (html.match(/^\s*<!doctype[^>]*>/i)?.[0].length ?? 0) : at;
    html = html.slice(0, offset) + (passive ? playbackSilentScript() : playbackSharedScript()) + html.slice(offset);
  }
  return Buffer.from(injectInteractiveMaterialBridge(html, output, local, Boolean(interactive.sentenceCheck),
    resourcePath === interactive.entry && interactive.displayDensity === "v1"), "utf8");
}

function escapeHtml(value) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function interactiveMaterialErrorResponse(response, status, detail = "Das interaktive Material wurde im Unterrichtsarchiv nicht gefunden.") {
  const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Material nicht verfügbar</title><style>html{color-scheme:light dark}body{box-sizing:border-box;display:grid;min-height:100vh;margin:0;padding:32px;place-items:center;background:#f4f3ef;color:#1b222b;font:16px/1.45 system-ui,sans-serif;text-align:center}main{max-width:520px}h1{margin:0 0 8px;font-size:24px}p{margin:0;color:#65717b}</style></head><body><main><h1>Material nicht verfügbar</h1><p>${escapeHtml(detail)}</p></main></body></html>`;
  response.statusCode = status;
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Security-Policy", interactiveMaterialCsp());
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.end(html);
}

export function setInteractiveMaterialHeaders(response, mimeType, assetSource, practiceHost) {
  response.setHeader("Content-Type", mimeType);
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Security-Policy", interactiveMaterialCsp(assetSource, practiceHost));
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), display-capture=(), fullscreen=()");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");
}

const lessonMaterialLinksFileName = "links.json";

function normalizedMaterialLink(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("Link fehlt.");
  let parsed;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new Error("Bitte einen vollständigen Link einfügen.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Nur http- und https-Links werden unterstützt.");
  }

  const host = parsed.hostname.toLocaleLowerCase("en-US").replace(/^www\./, "");
  if (["youtu.be", "youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(host)) {
    return youtubeLink(parsed.toString());
  }
  return {
    provider: "web",
    url: parsed.toString(),
  };
}

function webLinkTitle(value) {
  const parsed = new URL(value);
  const host = parsed.hostname.replace(/^www\./i, "");
  const rawLeaf = parsed.pathname.split("/").filter(Boolean).at(-1) ?? "";
  let leaf = rawLeaf;
  try {
    leaf = decodeURIComponent(rawLeaf);
  } catch {
    // Keep the encoded path segment when it cannot be decoded safely.
  }
  return leaf ? `${host} · ${leaf.slice(0, 64)}` : host;
}

// Only disclose sizing hints to the chat UI. The URL stays with the private result.
export function linkPlacementHint(value) {
  try {
    const link = normalizedMaterialLink(value);
    return link.provider === "youtube" ? {provider: "youtube"} : {linkLabelLength: [...webLinkTitle(link.url).trim()].length};
  } catch {
    return {};
  }
}

async function readLessonMaterialLinkDocument(archiveRoot, materialRoot) {
  const filePath = path.join(materialRoot, lessonMaterialLinksFileName);
  if (!(await exists(filePath))) return { schemaVersion: 1, links: [] };
  const document = await readMaterialJson(archiveRoot, filePath);
  if (document?.schemaVersion !== 1 || !Array.isArray(document.links)) {
    throw new Error("Unbekanntes Materiallink-Format.");
  }
  return document;
}

function lessonMaterialLinkEntry(link) {
  return {
    path: `@links/${link.id}`,
    name: link.title,
    folder: null,
    kind: "link",
    mimeType: "text/uri-list",
    size: Buffer.byteLength(link.url, "utf8"),
    modifiedAt: link.updatedAt,
    provider: link.provider,
    url: link.url,
    ...(link.provider === "youtube" ? { videoId: link.videoId } : {}),
  };
}

export async function listLessonMaterialLinks(archiveRoot, materialRoot) {
  const document = await readLessonMaterialLinkDocument(archiveRoot, materialRoot);
  return document.links.map(lessonMaterialLinkEntry);
}

async function saveLessonMaterialLink(archiveRoot, materialRoot, value) {
  const normalized = normalizedMaterialLink(value);
  await mkdir(materialRoot, { recursive: true });
  const current = await readLessonMaterialLinkDocument(archiveRoot, materialRoot);
  const existing = current.links.find((link) => (
    link.provider === normalized.provider
    && (normalized.provider === "youtube"
      ? link.videoId === normalized.videoId
      : link.url === normalized.url)
  ));
  if (existing) return { created: false, material: lessonMaterialLinkEntry(existing) };

  const now = new Date().toISOString();
  const link = {
    id: randomUUID(),
    kind: "link",
    provider: normalized.provider,
    url: normalized.url,
    ...(normalized.provider === "youtube" ? { videoId: normalized.videoId } : {}),
    title: normalized.provider === "youtube"
      ? `YouTube · ${normalized.videoId}`
      : webLinkTitle(normalized.url),
    createdAt: now,
    updatedAt: now,
  };
  await writeAtomicJson(path.join(materialRoot, lessonMaterialLinksFileName), {
    schemaVersion: 1,
    links: [...current.links, link],
  }, {
    historyRoot: path.join(materialRoot, "_history", "links"),
    historyPrefix: "links",
  });
  return { created: true, material: lessonMaterialLinkEntry(link) };
}

function safeMaterialFileName(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("Materialname fehlt.");
  const fileName = value.trim();
  if (fileName !== path.basename(fileName) || fileName.startsWith(".") || fileName.includes("\0")) {
    throw new Error("Ungültiger Materialname.");
  }
  if (!materialMimeType(fileName)) throw new Error("Materialformat wird nicht unterstützt.");
  return fileName;
}

function copyFileName(fileName, copyNumber) {
  const extension = path.extname(fileName);
  const stem = path.basename(fileName, extension);
  return `${stem} – Kopie${copyNumber > 1 ? ` ${copyNumber}` : ""}${extension}`;
}

// Group only visible single-file materials within one inventory response.
// Keep digests private and reuse in-flight reads across concurrent chat previews.
function createContentMatcher() {
  const cache = new Map();
  async function digest(file) {
    return checkedMetadata(file, false, async handle => {
      const stat = await handle.stat({bigint: true});
      const version = [stat.dev, stat.ino, stat.size, stat.ctimeNs, stat.mtimeNs].join(":");
      const cached = cache.get(file);
      if (cached?.version === version) return cached.value;
      const value = sha256Stream(handle.createReadStream({autoClose: false}));
      if (cache.size >= 512) cache.delete(cache.keys().next().value);
      cache.set(file, {version, value});
      try { return await value; }
      catch (error) {
        if (cache.get(file)?.value === value) cache.delete(file);
        throw error;
      }
    });
  }

  return async (root, materials) => {
    const candidates = new Map();
    for (const material of materials) {
      if (!["image", "pdf", "audio", "video"].includes(material.kind) || !material.size) continue;
      const key = material.mimeType + ":" + material.size;
      if (!candidates.has(key)) candidates.set(key, []);
      candidates.get(key).push(material);
    }
    for (const files of candidates.values()) {
      if (files.length < 2) continue;
      const first = new Map();
      for (const material of files) {
        const hash = await digest(path.join(root, material.path)).catch(() => undefined);
        if (!hash) continue; // An unreadable or changing file retains only its own identity.
        if (first.has(hash)) material.sameContentAs = first.get(hash);
        else first.set(hash, material.path);
      }
    }
    return materials;
  };
}

async function sha256Stream(stream) {
  const hash = createHash("sha256");
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest("hex");
}

async function saveLessonMaterialStream(archiveRoot, basis, requestedName, request, queueMaterialWrite) {
  const materialRoot = basis.root;
  const contentLength = Number(request.headers["content-length"]);
  if (Number.isFinite(contentLength) && contentLength > maxMaterialRequestBytes) {
    throw new ArchiveHttpError(413, "material_too_large", "Materialdatei ist zu groß.");
  }

  await mkdir(materialRoot, { recursive: true });
  const temporaryPath = path.join(materialRoot, `.upload-${randomUUID()}`);
  const hash = createHash("sha256");
  let size = 0;
  const checksumStream = new Transform({
    transform(chunk, _encoding, callback) {
      size += chunk.length;
      if (size > maxMaterialRequestBytes) {
        callback(new ArchiveHttpError(413, "material_too_large", "Materialdatei ist zu groß."));
        return;
      }
      hash.update(chunk);
      callback(null, chunk);
    },
  });

  try {
    await pipeline(request, checksumStream, createWriteStream(temporaryPath, { flags: "wx" }));
    if (size === 0) throw new Error("Materialdatei ist leer.");
    const checksum = hash.digest("hex");
    // Only the complete upload needs the shared material queue. A slow sender
    // must not stall unrelated lessons while writing its hidden temporary file.
    return await queueMaterialWrite(async () => {
      const saved = await publishMaterialFile(materialRoot, requestedName, temporaryPath, size, checksum);
      const archiveMaterialPath = path.posix.join(basis.archivePath, saved.fileName);
      await reactivateMaterial(archiveRoot, archiveMaterialPath);
      const materials = await listLessonMaterials(archiveRoot, materialRoot);
      const material = materials.find(candidate => candidate.path === saved.fileName);
      if (!material) throw new Error("Gespeichertes Material konnte nicht gelesen werden.");
      return { material, created: saved.created, archiveMaterialPath };
    });
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}

async function publishMaterialFile(materialRoot, requestedName, temporaryPath, size, checksum) {
  let fileName = requestedName;
  for (let copyNumber = 1; ; copyNumber += 1) {
    const filePath = path.join(materialRoot, fileName);
    if (await exists(filePath)) {
      const metadata = await lstat(filePath);
      if (metadata.isFile() && metadata.size === size && await sha256Stream(createReadStream(filePath)) === checksum) {
        // A case-insensitive lookup may have matched a differently spelled inventory key.
        const storedName = path.basename(await realpath(filePath));
        await unlink(temporaryPath);
        return { created: false, fileName: storedName };
      }
      fileName = copyFileName(requestedName, copyNumber);
      continue;
    }
    try {
      await link(temporaryPath, filePath);
      await unlink(temporaryPath);
      return { created: true, fileName };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      fileName = copyFileName(requestedName, copyNumber);
    }
  }
}

function resolveMaterialFile(materialRoot, relativePath) {
  if (typeof relativePath !== "string" || !relativePath.trim() || path.isAbsolute(relativePath)) return null;
  const segments = relativePath.split(/[\\/]/);
  if (segments.some((segment) => !segment || segment.startsWith(".") || segment === "_history" || segment === "stunden")) return null;
  const normalizedMaterialRoot = path.resolve(materialRoot);
  const resolvedPath = path.resolve(normalizedMaterialRoot, relativePath);
  if (resolvedPath !== normalizedMaterialRoot && !resolvedPath.startsWith(`${normalizedMaterialRoot}${path.sep}`)) return null;
  return resolvedPath;
}

function withoutUpdatedAt(value) {
  const { updatedAt: _updatedAt, ...rest } = value;
  return rest;
}

async function materializedEntityMatches(filePath, nextDocument) {
  try {
    const current = await readJson(filePath);
    return typeof current?.updatedAt === "string"
      && isDeepStrictEqual(withoutUpdatedAt(current), withoutUpdatedAt(nextDocument));
  } catch (error) {
    // Repair missing or malformed projections, but propagate filesystem failures.
    if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
    return false;
  }
}

async function writeMaterializedEntity(filePath, nextDocument, changedAt, historyOptions) {
  if (await materializedEntityMatches(filePath, nextDocument)) return false;
  return writeAtomicJson(filePath, { ...nextDocument, updatedAt: changedAt }, historyOptions);
}

async function materializeCatalog(archiveRoot, archiveDocument, catalog = archiveDocument.catalog) {
  for (const subject of catalog.subjects) {
    const subjectPath = path.join(archiveRoot, "faecher", safeSegment(subject.id), "subject.json");
    await writeMaterializedEntity(subjectPath, {
      schemaVersion: 1,
      ...subject,
    }, archiveDocument.updatedAt, {
      historyRoot: path.join(archiveRoot, "_history", "subjects", safeSegment(subject.id)),
      historyPrefix: "subject",
    });
  }
  for (const series of catalog.series) {
    const seriesPath = path.join(
      archiveRoot,
      "faecher",
      safeSegment(series.subjectId),
      "reihen",
      safeSegment(series.id),
      "series.json",
    );
    await writeMaterializedEntity(seriesPath, {
      schemaVersion: 1,
      ...series,
    }, archiveDocument.updatedAt, {
      historyRoot: path.join(archiveRoot, "_history", "series", safeSegment(series.id)),
      historyPrefix: "series",
    });
  }
  // Startup reconciles the entire catalog. Overlap independent filesystem
  // checks, but keep repairs and history writes in catalog order. Settle the
  // whole batch before the catalog queue can advance, even on an I/O error.
  const batchSize = 8;
  for (let i = 0; i < catalog.lessons.length; i += batchSize) {
    const checks = await Promise.allSettled(catalog.lessons.slice(i, i + batchSize).map(async lesson => {
      const root = catalogLessonRoot(archiveRoot, lesson);
      await mkdir(path.join(root, "material"), { recursive: true });
      const file = path.join(root, "lesson.json");
      const document = { schemaVersion: 1, ...lesson };
      if (await materializedEntityMatches(file, document)) return null;
      return { root, file, document };
    }));
    for (const check of checks) {
      if (check.status === "rejected") throw check.reason;
      if (!check.value) continue;
      const { root, file, document } = check.value;
      await writeAtomicJson(file, { ...document, updatedAt: archiveDocument.updatedAt }, {
        historyRoot: path.join(root, ".history"),
        historyPrefix: "lesson",
      });
    }
  }
}

// Conditional agent reads still verify all bytes. One small scratch buffer
// avoids allocating a full catalog for every poll. Positional reads keep the
// handle at byte zero in case a change requires parsing the document.
async function catalogRevision(handle, size) {
  const hash = createHash("sha256");
  const block = Buffer.allocUnsafe(Math.min(256 * 1024, size));
  for (let offset = 0; offset < size;) {
    const {bytesRead} = await handle.read(block, 0, Math.min(block.length, size - offset), offset);
    if (!bytesRead) throw new ArchiveChangedDuringRead("Archivbestand wurde während des Lesens geändert.");
    hash.update(block.subarray(0, bytesRead));
    offset += bytesRead;
  }
  return revisionTag(hash);
}

async function readCatalogFile(archiveRoot, {previous, expectedRevision} = {}) {
  // A warm lookup still opens the canonical file and checks the handle before
  // and after use. Replacement changes its identity, in-place edits its times.
  const read = async () => checkedMetadata(path.join(await realpath(archiveRoot), "archive.json"), false,
    async (handle, stat) => {
      const version = [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join("/");
      if (previous?.version === version) return previous;
      if (expectedRevision && await catalogRevision(handle, Number(stat.size)) === expectedRevision) {
        return {version, unchanged: true};
      }
      return {version, text: await handle.readFile("utf8")};
    });
  // An atomic catalog replacement can overlap a board load. Discard the
  // interrupted read and reopen once with all path and handle checks intact.
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof ArchiveChangedDuringRead)) throw error;
    return read();
  }
}

function parseArchive(text) {
  const document = JSON.parse(text);
  if (document.format !== archiveFormat || document.schemaVersion !== 1) {
    throw new Error("Unbekanntes Unterrichtsarchivformat.");
  }
  return document;
}

async function readArchive(archiveRoot) {
  return parseArchive((await readCatalogFile(archiveRoot)).text);
}

function createCanvasLookup(archiveRoot) {
  let index;
  return async lessonId => {
    const current = await readCatalogFile(archiveRoot, {previous: index});
    if (current === index) return current.lessons.get(lessonId);
    // Keep only routing IDs. Never retain titles, material assignments or
    // resolved paths. Preserve the first match for older duplicate entries.
    const entries = parseArchive(current.text).catalog?.lessons;
    if (!Array.isArray(entries)) throw new Error("Ungültige Katalogstruktur.");
    const lessons = new Map();
    for (const {id, subjectId, seriesId} of entries) {
      if (!isSafeSegment(id) || lessons.has(id)) continue;
      lessons.set(id, {id, subjectId: typeof subjectId === "string" ? subjectId : undefined,
        seriesId: typeof seriesId === "string" ? seriesId : undefined});
    }
    index = {version: current.version, lessons};
    return lessons.get(lessonId);
  };
}

function checkCatalogHierarchy(current, catalog) {
  const issues = catalogHierarchyIssues(current.classes ?? [], catalog);
  if (issues.length) {
    const previous = new Set(catalogHierarchyIssues(current.classes ?? [], current.catalog).map(issue => issue.key));
    const introduced = issues.find(issue => !previous.has(issue.key));
    if (introduced) throw new ArchiveHttpError(409, "catalog_hierarchy_conflict", introduced.message);
  }
}

async function saveArchive(archiveRoot, {catalog: incomingCatalog, trashChanges, catalogChanges, edits}, adoptCatalogCanvases, restoredDeletes, onSourcesRemoved) {
  const archivePath = path.join(archiveRoot, "archive.json");
  const current = await readArchive(archiveRoot);
  if (!validCatalogShape(incomingCatalog)) {
    throw new ArchiveHttpError(400, "invalid_catalog", "Ungültige Katalogstruktur.");
  }
  for (const items of [incomingCatalog.subjects, incomingCatalog.series, incomingCatalog.lessons]) {
    const ids = new Set();
    for (const item of items) {
      const id = item?.id;
      if (!isSafeSegment(id) || ids.has(id)) {
        throw new ArchiveHttpError(400, "invalid_catalog", "Ungültige oder doppelte Katalog-ID.");
      }
      ids.add(id);
    }
  }
  for (const order of [incomingCatalog.subjectOrderByClassId, incomingCatalog.seriesOrderBySubjectId, incomingCatalog.lessonOrderBySeriesId]) {
    if (Array.isArray(order) || !Object.values(order).every(ids => Array.isArray(ids) && ids.every(id => typeof id === "string"))) {
      throw new ArchiveHttpError(400, "invalid_catalog", "Ungültige Katalogsortierung.");
    }
  }
  if (edits !== undefined) {
    if (!edits || typeof edits !== "object" || Array.isArray(edits) ||
        Object.values(edits).some(value => typeof value !== "string")) {
      throw new ArchiveHttpError(400, "invalid_catalog", "Ungültige Katalogänderungen.");
    }
    ({patch: incomingCatalog, trashChanges} = projectCatalogEdits(current.catalog, incomingCatalog, edits));
  }
  // A timed-out PUT can have committed before another tab restored the item.
  // Ignore a replay of that exact deletion, while still applying unrelated edits.
  if (Array.isArray(trashChanges) && trashChanges.length && restoredDeletes.size) {
    const replayed = new Set(incomingCatalog.trash
      .filter(item => item.deletedAt && restoredDeletes.get(`${item.kind}:${item.id}`) === item.deletedAt)
      .map(item => `${item.kind}:${item.id}`));
    trashChanges = trashChanges.filter(key => !replayed.has(key));
  }
  if (catalogChanges !== undefined && (!Array.isArray(catalogChanges) || !catalogChanges.every(key => typeof key === "string"))) {
    throw new ArchiveHttpError(400, "invalid_catalog", "Ungültige Katalogänderungen.");
  }
  const merged = mergeCatalog(current.catalog, incomingCatalog, trashChanges, catalogChanges);
  checkCatalogHierarchy(current, merged);
  if (trashChanges?.length && !teachingCatalog({ ...current, catalog: merged }).lessons.length
      && teachingCatalog(current).lessons.length) {
    const conflict = new ArchiveHttpError(409, "last_visible_lesson",
      "Die letzte sichtbare Stunde kann nicht gelöscht werden. Bitte den Archivstand neu laden.");
    conflict.catalog = current.catalog;
    throw conflict;
  }
  const catalog = ensureLessonMaterialBases(merged, current.catalog);
  // Publish the catalog only after all referenced copy targets have their durable canvas data.
  if (isDeepStrictEqual(current.catalog, catalog)) {
    await adoptCatalogCanvases(catalog, current.catalog);
    await materializeCatalog(archiveRoot, current);
    return current;
  }
  const updated = {
    ...current,
    updatedAt: new Date().toISOString(),
    catalog,
  };
  await adoptCatalogCanvases(catalog, current.catalog, () => writeAtomicJson(archivePath, updated, {
    historyRoot: path.join(archiveRoot, "_history", "archive"),
    historyPrefix: "archive",
  }));
  if (onSourcesRemoved) {
    const visible = new Set(teachingCatalog(updated).lessons.map(lesson => lesson.id));
    const removed = teachingCatalog(current).lessons.map(lesson => lesson.id).filter(id => !visible.has(id));
    if (removed.length) onSourcesRemoved(removed);
  }
  if (!isDeepStrictEqual(current.catalog.trash, catalog.trash)) {
    const remaining = new Set(catalog.trash.map(item => `${item.kind}:${item.id}`));
    for (const item of current.catalog.trash) {
      const key = `${item.kind}:${item.id}`;
      if (item.deletedAt && !remaining.has(key)) restoredDeletes.set(key, item.deletedAt);
    }
  }
  await materializeCatalog(archiveRoot, updated);
  return updated;
}

// Class mutations share the catalog queue and change only the selected class.
// A stale catalog save must never replace the independently maintained class list.
async function saveArchiveClass(archiveRoot, input, renameId = null) {
  const { id = renameId, label, previousLabel } = input ?? {};
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(id)
      || typeof label !== "string" || !label.trim() || label.trim().length > 100) {
    throw new ArchiveHttpError(400, "invalid_class", "Bitte einen Namen mit 1 bis 100 Zeichen eingeben.");
  }
  const name = label.trim();
  const current = await readArchive(archiveRoot);
  const classes = current.classes ?? [];
  const existing = classes.find((entry) => entry.id === id);
  if (renameId && (!existing || id !== renameId)) {
    throw new ArchiveHttpError(404, "class_not_found", "Klasse oder Kurs wurde nicht gefunden.");
  }
  if (existing && existing.label === name) return { classes };
  if (existing && (!renameId || previousLabel !== existing.label)) {
    throw new ArchiveHttpError(409, "class_conflict", "Der Name wurde inzwischen geändert. Bitte die App neu laden.");
  }
  if (classes.some((entry) => entry.id !== id && entry.label.toLocaleLowerCase("de-DE") === name.toLocaleLowerCase("de-DE"))) {
    throw new ArchiveHttpError(409, "duplicate_class", "Eine Klasse oder ein Kurs mit diesem Namen existiert bereits.");
  }
  const nextClasses = existing
    ? classes.map((entry) => entry.id === id ? { ...entry, label: name } : entry)
    : [...classes, { id, label: name }];
  await writeAtomicJson(path.join(archiveRoot, "archive.json"), {
    ...current, classes: nextClasses, updatedAt: new Date().toISOString(),
  }, { historyRoot: path.join(archiveRoot, "_history", "archive"), historyPrefix: "archive" });
  return { classes: nextClasses };
}

function resolveUniqueArchiveItem(items, selector, kind) {
  if (typeof selector !== "string" || !selector.trim()) throw new Error(`${kind} fehlt.`);
  const normalizedSelector = selector.trim().toLocaleLowerCase("de-DE");
  const matches = items.filter((item) => item.id === selector
    || (typeof item.label === "string" && item.label.toLocaleLowerCase("de-DE") === normalizedSelector));
  if (matches.length === 0) throw new Error(`${kind} „${selector}“ wurde im Archiv nicht gefunden.`);
  if (matches.length > 1) throw new Error(`${kind} „${selector}“ ist nicht eindeutig; bitte die stabile ID verwenden.`);
  return matches[0];
}

function normalizeSourceReferences(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("Quellenreferenzen müssen eine Liste sein.");
  return value.map((reference) => {
    if (!reference || typeof reference !== "object" || typeof reference.path !== "string" || !reference.path.trim()) {
      throw new Error("Quellenreferenz benötigt einen Pfad.");
    }
    if (!["observed", "user-confirmed", "reconstructed", "planned"].includes(reference.evidence)) {
      throw new Error(
        "Quellenreferenz benötigt evidence observed, user-confirmed, reconstructed oder planned.",
      );
    }
    return { path: reference.path.trim(), evidence: reference.evidence };
  });
}

export async function createArchiveLesson(archiveRoot, input) {
  return publishLesson(archiveRoot,input,await readArchive(archiveRoot));
}

// Import can add parent records to this in-memory document before one catalogue write.
async function publishLesson(archiveRoot,input,archiveDocument,byId=false) {
  const catalog = archiveDocument.catalog;
  const visible = teachingCatalog(archiveDocument);
  const pick = (items,selector,kind) => byId
    ? resolveUniqueArchiveItem(items.filter(item=>item.id===selector),selector,kind)
    : resolveUniqueArchiveItem(items,selector,kind);
  const lessonClass = pick(visible.classes, input.classSelector, "Klasse");
  const subject = pick(
    visible.subjects.filter(candidate => candidate.classId === lessonClass.id), input.subjectSelector, "Fach",
  );
  const series = pick(
    visible.series.filter(candidate => candidate.subjectId === subject.id), input.seriesSelector, "Reihe",
  );
  // POST owns just this branch. Use full records, never the agent's reduced view.
  const materialize = (document, lesson) => materializeCatalog(archiveRoot, document, {
    subjects: catalog.subjects.filter(item => item.id === subject.id),
    series: catalog.series.filter(item => item.id === series.id),
    lessons: [lesson],
  });
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title) throw new Error("Unterrichtstitel fehlt.");
  if (title.length > 80) throw new Error("Unterrichtstitel darf höchstens 80 Zeichen lang sein.");
  const scheduledFor = normalizeScheduledFor(input.scheduledFor);
  const sourceReferences = normalizeSourceReferences(input.sourceReferences);
  const requestedLessonId = input.lessonId === undefined ? null : safeSegment(input.lessonId);
  const match = requestedLessonId
    ? visible.lessons.find(lesson => lesson.id === requestedLessonId)
    : !input.allowDuplicate && visible.lessons.find(lesson => lesson.seriesId === series.id
      && lesson.title.trim().toLocaleLowerCase("de-DE") === title.toLocaleLowerCase("de-DE")
      && lesson.scheduledFor === scheduledFor);
  const existingLesson = match && catalog.lessons.find(lesson => lesson.id === match.id);
  // Old archives can hide a built-in lesson without storing a separate lesson record.
  if (requestedLessonId && !existingLesson && (
    catalog.lessons.some(lesson => lesson.id === requestedLessonId)
    || catalog.hiddenLessonIds?.includes(requestedLessonId)
    || catalog.trash?.some(item => item.kind === "lesson" && item.id === requestedLessonId)
  )) {
    throw new ArchiveHttpError(409, "lesson_not_visible", "Die angegebene Stunde ist nicht sichtbar.");
  }
  if (existingLesson) {
    const isSameLesson = existingLesson.classId === lessonClass.id
      && existingLesson.subjectId === subject.id
      && existingLesson.seriesId === series.id
      && existingLesson.title === title
      && (existingLesson.metadata?.scheduledFor ?? null) === scheduledFor;
    if (!isSameLesson && requestedLessonId) {
      throw new Error(`Lesson-ID ${requestedLessonId} gehört bereits zu einem anderen Unterricht.`);
    }
    // A previous request may have committed archive.json before a projection failed.
    await materialize(archiveDocument, existingLesson);
    return { created: false, lesson: existingLesson, archive: archiveDocument };
  }

  const lessonId = requestedLessonId ?? `lesson-${randomUUID()}`;
  const lesson = {
    id: lessonId,
    classId: lessonClass.id,
    subjectId: subject.id,
    seriesId: series.id,
    title,
    metadata: { scheduledFor },
    seed: { prompt: "", showTransportImage: false },
    materialBasis: ownLessonMaterialBasis({
      id: lessonId,
      subjectId: subject.id,
      seriesId: series.id,
    }),
    ...(sourceReferences.length ? { sourceReferences } : {}),
  };
  checkCatalogHierarchy(archiveDocument, { ...catalog, lessons: [...catalog.lessons, lesson] });
  catalog.lessons.push(lesson);
  const existingOrder = catalog.lessonOrderBySeriesId[series.id] ?? [];
  const siblingIds = catalog.lessons
    .filter((candidate) => candidate.seriesId === series.id)
    .map((candidate) => candidate.id);
  catalog.lessonOrderBySeriesId[series.id] = [...new Set([...existingOrder, ...siblingIds])];
  const updatedArchive = {
    ...archiveDocument,
    updatedAt: new Date().toISOString(),
    catalog,
  };
  await writeAtomicJson(path.join(archiveRoot, "archive.json"), updatedArchive, {
    historyRoot: path.join(archiveRoot, "_history", "archive"),
    historyPrefix: "archive",
  });
  await materialize(updatedArchive, lesson);
  return { created: true, lesson, archive: updatedArchive };
}

async function archiveCurrentPath(filePath, historyRoot, prefix) {
  if (!(await exists(filePath))) return false;
  await mkdir(historyRoot, { recursive: true });
  await rename(filePath, path.join(historyRoot, `${prefix}-${timestamp()}${path.extname(filePath)}`));
  return true;
}

function assetPayloadToBuffer(file) {
  const match = /^data:([^;,]+);base64,(.+)$/.exec(file.dataURL);
  if (!match) throw new Error("Material enthält keine unterstützten Binärdaten.");
  return { mimeType: match[1], bytes: Buffer.from(match[2], "base64") };
}

async function saveAssets(lessonDirectory, files) {
  const assetsRoot = path.join(lessonDirectory, "assets");
  const manifestPath = path.join(assetsRoot, "manifest.json");
  const manifest = (await exists(manifestPath)) ? await readJson(manifestPath) : { schemaVersion: 1, assets: [] };
  const assetsById = new Map(manifest.assets.map((asset) => [asset.fileId, asset]));
  const conflicts = new Set();
  await mkdir(assetsRoot, { recursive: true });

  for (const file of files) {
    const fileId = safeSegment(file.id);
    const { mimeType, bytes } = assetPayloadToBuffer(file);
    const existing = assetsById.get(fileId);
    // A retry must keep the registered filename, including alternate extensions such as .jpeg.
    const fileName = existing?.fileName ?? `${fileId}${extensionForMimeType(mimeType)}`;
    const filePath = path.join(assetsRoot, fileName);
    const previous = await exists(filePath) ? await readFile(filePath) : null;
    // Old writers could leave an unregistered prefix at the final path. Keep it in history
    // before repairing; a registered file (including a case-insensitive alias) is immutable.
    const normalizedName = name => name.normalize("NFD").toLowerCase();
    const partial = previous && !existing && previous.length < bytes.length
      && bytes.subarray(0, previous.length).equals(previous)
      && ![...assetsById.values()].some(asset => normalizedName(asset.fileName) === normalizedName(fileName));
    if ((existing && existing.mimeType !== mimeType) || (previous && !partial && !previous.equals(bytes))) {
      const conflictRoot = path.join(lessonDirectory, ".history", "asset-conflicts");
      await mkdir(conflictRoot, { recursive: true });
      await writeFile(path.join(conflictRoot, `${fileId}-${randomUUID()}${extensionForMimeType(mimeType)}`), bytes, { flag: "wx" });
      conflicts.add(fileId);
      continue;
    }
    if (!previous || partial) {
      const temporaryPath = path.join(assetsRoot, `.upload-${randomUUID()}`);
      try {
        await writeFile(temporaryPath, bytes, { flag: "wx" });
        if (partial) {
          const history = path.join(lessonDirectory, ".history", "partial-assets");
          await mkdir(history, { recursive: true });
          await rename(filePath, path.join(history, `${randomUUID()}-${fileName}`));
        }
        await link(temporaryPath, filePath);
      } finally {
        await unlink(temporaryPath).catch(error => { if (error.code !== "ENOENT") throw error; });
      }
    }
    const { dataURL: _dataURL, id: _id, ...metadata } = file;
    assetsById.set(fileId, {
      ...metadata,
      fileId,
      fileName,
      mimeType,
      updatedAt: Date.now(),
    });
  }
  await writeAtomicJson(manifestPath, {
    schemaVersion: 1,
    assets: [...assetsById.values()],
  }, {
    historyRoot: path.join(lessonDirectory, ".history", "assets"),
    historyPrefix: "manifest",
  });
  if (conflicts.size) {
    // All other entries in this request have now been committed.
    const error = new ArchiveHttpError(409, "asset_content_conflict", `Materialkonflikt für ${[...conflicts].join(", ")}. Beide Fassungen wurden erhalten.`);
    error.fileIds = [...conflicts];
    throw error;
  }
}

// Speculation must never adopt staging, acknowledge a board or queue writes.
// Read through a bounded handle even when a file is being replaced.
async function preparationBytes(file, limit, minimum = 1) {
  const info = await lstat(file);
  if (!info.isFile() || info.size < minimum || info.size > limit) return;
  const handle = await open(file, "r");
  try {
    const bytes = Buffer.alloc(info.size);
    if ((await handle.read(bytes, 0, bytes.length, 0)).bytesRead === bytes.length) return bytes;
  } finally { await handle.close(); }
}

function rasterPixels(bytes, mime) {
  if (mime === "image/png" && bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
    && bytes.toString("ascii", 12, 16) === "IHDR" && !bytes.includes("acTL")) {
    return bytes.readUInt32BE(16) * bytes.readUInt32BE(20);
  }
  if (mime !== "image/jpeg" || bytes.readUInt16BE(0) !== 0xffd8) return;
  // Accept ordinary baseline and progressive JPEGs with explicit dimensions.
  for (let i = 2; i + 9 < bytes.length && bytes[i] === 255;) {
    const marker = bytes[i + 1];
    if (marker === 0xc0 || marker === 0xc2) return bytes.readUInt16BE(i + 5) * bytes.readUInt16BE(i + 7);
    if (marker !== 0xdb && marker !== 0xfe && (marker < 0xe0 || marker > 0xef)) return;
    const length = bytes.readUInt16BE(i + 2);
    if (length < 2) return;
    i += 2 + length;
  }
}

// Background agent reads never resolveCanvasRoot: opening a lesson may adopt
// staging and update the editor's last validated revision. No viewport or assets.
export async function savedLessonScene(archiveRoot, lesson) {
  const directory = path.join(catalogLessonRoot(archiveRoot, lesson), 'board');
  if (await exists(path.join(archiveRoot, '_unassigned', 'stunden', safeSegment(lesson.id)))) {
    throw Error('Öffne diese Stunde zuerst, um den gespeicherten Stand zu bestätigen.');
  }
  if (!await archiveDirectoryAvailable(archiveRoot, directory)) return null;
  const file = path.join(directory, 'scene.json');
  const bytes = await checkedMetadata(file, false, (handle, stat) => {
    if (stat.size > maxRequestBytes) throw Error('Ungültiger Tafelstand.');
    return handle.readFile();
  }).catch(error => { if (error.code !== 'ENOENT') throw error; });
  if (!bytes) return null;
  const snapshot = pruneRemovedMaterials(JSON.parse(bytes.toString('utf8')), await readMaterialRemovals(archiveRoot), lesson.id);
  return {snapshot, revision: contentRevision(bytes)};
}

async function prepareCanvasImages(archiveRoot, lesson, response) {
  const root = catalogLessonRoot(archiveRoot, lesson);
  if (!await archiveDirectoryAvailable(archiveRoot, path.join(root, "board"))) return [];
  const scene = await preparationBytes(path.join(root, "board", "scene.json"), 2 * 1024 * 1024);
  if (!scene || response.destroyed) return [];
  const board = pruneRemovedMaterials(JSON.parse(scene), await readMaterialRemovals(archiveRoot), lesson.id);
  const ids = new Set();
  for (const element of board.elements) {
    if (element.type === "image" && !element.isDeleted && element.fileId
        && element.customData?.role !== "rich-text-rendition-v1") ids.add(element.fileId);
    if (ids.size === 12) break;
  }
  if (!ids.size || response.destroyed) return [];
  const folder = path.join(root, "assets");
  if (!await archiveDirectoryAvailable(root, folder)) return [];
  const manifest = await preparationBytes(path.join(folder, "manifest.json"), 1024 * 1024);
  if (!manifest) return [];
  const files = [];
  let remaining = 12 * 1024 * 1024 - 512;
  let pixels = 10_000_000;
  for (const {fileId, fileName, mimeType} of JSON.parse(manifest).assets) {
    if (response.destroyed || !ids.size || pixels <= 0) break;
    if (!ids.delete(fileId) || !isSafeSegment(fileName) || !["image/png","image/jpeg"].includes(mimeType)) continue;
    const bytes = await preparationBytes(path.join(folder, fileName), remaining, 48 * 1024);
    if (!bytes) continue;
    remaining -= bytes.length;
    const area = rasterPixels(bytes, mimeType);
    if (!area || area > pixels) continue;
    pixels -= area;
    files.push({id: fileId, version: mimeType + contentRevision(bytes), dataURL: `data:${mimeType};base64,${bytes.toString("base64")}`});
  }
  return files;
}

async function sendCanvasAssets(response, lessonDirectory, fileIds, prepared) {
  const versions = prepared && new Map(prepared.map(item => [item.id, item.version]));
  const root = path.join(lessonDirectory, "assets");
  const manifestPath = path.join(root, "manifest.json");
  const manifest = (await exists(manifestPath)) ? await readJson(manifestPath) : { assets: [] };
  const requested = new Set(fileIds);
  const assets = manifest.assets.filter(asset => requested.has(asset.fileId));
  const parts = [];
  // Finish all reads before sending a success status. Bound concurrent
  // reads and preserve manifest order even if the last file finishes first.
  for (let i = 0; i < assets.length; i += 4) {
    const batch = await Promise.all(assets.slice(i, i + 4).map(async asset => {
      const { fileId, fileName, updatedAt, dataURL, ...metadata } = asset;
      const bytes = await readFile(path.join(root, fileName));
      if (versions?.has(fileId) && versions.get(fileId) === asset.mimeType + contentRevision(bytes)) {
        return JSON.stringify({ ...metadata, id: fileId });
      }
      // JSON-escape every manifest value. Only our own base64 alphabet is
      // safe to append inside the final string without another escaping pass.
      const header = JSON.stringify({ ...metadata, id: fileId, dataURL: `data:${asset.mimeType};base64,` });
      return header.slice(0, -2) + bytes.toString("base64") + '"}';
    }));
    parts.push(...batch);
  }
  sendJsonText(response, 200, '{"files":[' + parts.join(",") + ']}');
}

// Copy missing entries from a split legacy copy. Keep the current manifest authoritative
// and retain the complete older directory in history once the merged manifest is durable.
async function mergeStagedAssets(source, target, history) {
  const previous = await readJson(path.join(source, "manifest.json"));
  const manifestPath = path.join(target, "manifest.json");
  const current = await exists(manifestPath) ? await readJson(manifestPath) : { schemaVersion: 1, assets: [] };
  const known = new Set(current.assets.map(asset => asset.fileId));
  for (const asset of previous.assets) {
    if (known.has(asset.fileId)) continue;
    const name = safeSegment(asset.fileName);
    const from = path.join(source, name);
    const to = path.join(target, name);
    try {
      await copyFile(from, to, constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      // A retry can find bytes copied before the manifest commit.
      if (!(await readFile(from)).equals(await readFile(to))) continue;
    }
    current.assets.push(asset);
    known.add(asset.fileId);
  }
  await writeAtomicJson(manifestPath, current, { historyRoot: path.join(history, "assets"), historyPrefix: "manifest" });
}

const preparedMaterialCopy = ".material-copy-ready";

async function stageLessonMaterialCopy(archiveRoot, archive, sourceId, targetId) {
  const { catalog } = archive;
  if (catalog.lessons.some(lesson => lesson.id === targetId)) {
    throw new ArchiveHttpError(409, "copy-target-exists", "Die Zielstunde existiert bereits.");
  }
  const source = catalog.lessons.find(lesson => lesson.id === sourceId);
  if (!source || !teachingCatalog(archive).lessons.some(lesson => lesson.id === sourceId)) {
    throw new ArchiveHttpError(404, "lesson-not-found", "Die Quellstunde ist nicht sichtbar.");
  }
  const basis = lessonMaterialBasis(archiveRoot, catalog, source.id);
  if (basis.scope !== "lesson") return { sourceArchivePath: null, paths: [] };
  if (basis.archivePath !== lessonMaterialArchivePath(source)) {
    throw new ArchiveHttpError(409, "copy-material-basis", "Die Materialbasis liegt außerhalb der Quellstunde.");
  }
  if (!await archiveDirectoryAvailable(archiveRoot, basis.root)) {
    // Even an empty basis can receive material before the board is read.
    if (!await exists(basis.root)) return { sourceArchivePath: basis.archivePath, paths: [] };
    throw new ArchiveHttpError(409, "copy-material-basis", "Die Materialbasis ist kein regulärer Archivordner.");
  }
  for (const name of [lessonMaterialLinksFileName, materialOrderFileName, materialNamesFileName]) {
    const metadata = await lstat(path.join(basis.root, name)).catch(error => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (metadata && !metadata.isFile()) throw new Error("Materialmetadaten sind keine reguläre Datei.");
  }
  const packageDirectory = path.join(basis.root, interactiveMaterialFolderName);
  if (await archiveDirectoryAvailable(archiveRoot, packageDirectory)) {
    for (const entry of await readdir(packageDirectory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const manifest = await lstat(path.join(packageDirectory, entry.name, "manifest.json")).catch(error => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (manifest && !manifest.isFile()) throw new Error("Paketmanifest ist keine reguläre Archivdatei.");
    }
  }
  const removed = new Set((await reactivateRestoredSources(archiveRoot)).map(record => record.archiveMaterialPath));
  const materials = (await listLessonMaterials(archiveRoot, basis.root)).filter(material =>
    !removed.has(path.posix.join(basis.archivePath, material.path)));
  if (!materials.length) return { sourceArchivePath: basis.archivePath, paths: [] };

  const paths = new Set(materials.map(material => material.path));
  const staged = lessonRoot(archiveRoot, { lessons: [] }, targetId);
  if (!await archiveDirectoryAvailable(archiveRoot, staged, { create: true })) {
    throw new Error("Der Aufbereitungsordner ist kein regulärer Archivordner.");
  }
  const materialTarget = path.join(staged, preparedMaterialCopy);
  if ((await readdir(staged)).includes(preparedMaterialCopy)) {
    throw new ArchiveHttpError(409, "copy-target-exists", "Für die Zielstunde sind bereits Materialien vorbereitet.");
  }
  const temporary = await mkdtemp(path.join(staged, ".material-copy-"));
  try {
    const files = [];
    for (const material of materials) {
      if (material.kind === "link") continue;
      if (material.kind === "interactive") {
        const packageRoot = await interactivePackageRoot(archiveRoot, basis, material.id);
        for (const file of await listInteractiveMaterialFiles(packageRoot)) {
          files.push(path.posix.join(material.path, file.path));
        }
      } else {
        files.push(material.path);
      }
    }
    for (const relativePath of files) {
      const sourceFile = resolveArchiveRelativePath(basis.root, relativePath);
      if (!await archiveDirectoryAvailable(archiveRoot, path.dirname(sourceFile))
          || !(await lstat(sourceFile)).isFile()) throw new Error("Materialquelle ist keine reguläre Archivdatei.");
      const targetFile = resolveArchiveRelativePath(temporary, relativePath);
      await mkdir(path.dirname(targetFile), { recursive: true });
      await copyFile(sourceFile, targetFile, constants.COPYFILE_EXCL);
    }
    const { links } = await readLessonMaterialLinkDocument(archiveRoot, basis.root);
    const copiedLinks = links.filter(link => paths.has(`@links/${link.id}`));
    if (copiedLinks.length) await writeAtomicJson(path.join(temporary, lessonMaterialLinksFileName),
      { schemaVersion: 1, links: copiedLinks });
    const order = (await readMaterialOrder(archiveRoot, basis.root)).filter(item => paths.has(item));
    if (order.length) await writeAtomicJson(path.join(temporary, materialOrderFileName), { schemaVersion: 1, paths: order });
    const { names } = await readMaterialNames(archiveRoot, basis.root);
    const copiedNames = Object.entries(names).filter(([item]) => paths.has(item));
    if (copiedNames.length) await writeAtomicJson(path.join(temporary, materialNamesFileName),
      { schemaVersion: 1, names: Object.fromEntries(copiedNames) });
    await rename(temporary, materialTarget);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  return { sourceArchivePath: basis.archivePath, paths: [...paths] };
}

// Before the catalog knows a new lesson, confirmed copy data lives under _unassigned.
async function adoptLessonCanvas(archiveRoot, root, staged, lesson, move = rename) {
  const stagedMaterial = path.join(staged, preparedMaterialCopy);
  if (await exists(stagedMaterial)) {
    const basis = resolveLessonMaterialBasis(lesson);
    if (basis.scope === "series" || basis.archivePath !== lessonMaterialArchivePath(lesson)) {
      throw new ArchiveHttpError(409, "copy-material-basis", "Die Materialkopie benötigt eine eigene Materialbasis.");
    }
    if (!await archiveDirectoryAvailable(archiveRoot, stagedMaterial)
        || !await archiveDirectoryAvailable(archiveRoot, root, { create: true })) {
      throw new Error("Kopiermaterial benötigt reguläre Archivordner.");
    }
    const target = path.join(root, "material");
    if ((await readdir(root)).includes("material")) {
      throw new ArchiveHttpError(409, "copy-target-exists", "Die Zielstunde enthält bereits einen Materialordner.");
    }
    await move(stagedMaterial, target);
  }
  for (const resource of ["board", "assets"]) {
    const source = path.join(staged, resource);
    if (!(await exists(source))) continue;
    const target = path.join(root, resource);
    const history = path.join(root, ".history");
    const assetsWereReset = resource === "assets" && await exists(path.join(history, "assets-reset"));
    await mkdir(root, { recursive: true });
    if (!(await exists(target)) && !assetsWereReset) {
      await move(source, target);
      continue;
    }
    // A previous copy may already have been edited or explicitly reset at its final location.
    if (resource === "assets" && !assetsWereReset && await exists(path.join(source, "manifest.json"))) {
      await mergeStagedAssets(source, target, history);
    }
    await mkdir(history, { recursive: true });
    await move(source, path.join(history, `pre-catalog-${resource}-${randomUUID()}`));
  }
}

async function removeEmptyStaging(staged) {
  // Failed copy attempts may also have an independent history to retain here.
  try { await rmdir(staged); } catch (error) {
    if (error.code !== "ENOENT" && error.code !== "ENOTEMPTY" && error.code !== "EEXIST") throw error;
  }
}

async function handleCanvasAssets(root, method, body, response) {
  if (method === "POST") return sendCanvasAssets(response, root, body.fileIds ?? [], body.prepared);
  if (method === "PUT") {
    await saveAssets(root, body.files ?? []);
    return jsonResponse(response, 200, { saved: true });
  }
  if (method === "DELETE") {
    const assets = path.join(root, "assets");
    const archived = await exists(assets);
    if (archived) {
      const history = path.join(root, ".history", "assets-reset");
      await mkdir(history, { recursive: true });
      await rename(assets, path.join(history, `assets-${randomUUID()}`));
    }
    return jsonResponse(response, 200, { archived });
  }
  return jsonResponse(response, 404, { error: "Unbekannter Archivpfad." });
}

// Only a previously confirmed, unfiltered wire encoding can stand for
// these exact file bytes. Re-read the file and enforce the usual precondition.
async function matchingBoardBytes(boardPath, request, knownRevision) {
  if (!knownRevision || knownRevision !== request.headers["if-match"] || !(await exists(boardPath))) return null;
  const current = await readFile(boardPath);
  const revision = contentRevision(current);
  if (revision !== knownRevision) return null;
  requireCurrentBoardRevision(request, revision);
  return current;
}

async function handleCanvasBoard(archiveRoot, lessonId, root, request, body, response, validatedBoard) {
  const method = request.method;
  const boardPath = path.join(root, "board", "scene.json");
  if (method === "POST") return confirmBoardView(boardPath, request, body, response);
  if (method === "GET") {
    response.setHeader("X-Tafelraum-Archive-Session", validatedBoard.session);
    if (!(await exists(boardPath))) return jsonResponse(response, 404, { error: "Kein archivierter Canvasstand." });
    const board = await readBoard(boardPath);
    validatedBoard.revision = board.revision;
    response.setHeader("ETag", board.revision);
    return jsonResponse(response, 200, pruneRemovedMaterials(board.snapshot, await readMaterialRemovals(archiveRoot), lessonId));
  }
  if (method === "PUT") {
    const input = JSON.parse(body.toString("utf8"));
    const snapshot = pruneRemovedMaterials(input, await readMaterialRemovals(archiveRoot), lessonId);
    const recovery = request.headers["x-tafelraum-recovery"] === "1";
    const digest = snapshot === input ? contentRevision(body) : null;
    const knownRevision = validatedBoard.encodings.get(digest);
    // Recovery must preserve history even for identical bytes.
    let bytes = recovery ? null : await matchingBoardBytes(boardPath, request, knownRevision);
    if (!bytes) {
      bytes = jsonBytes(snapshot);
      await writeAtomicJsonBytes(boardPath, bytes, {
        checkCurrent(current, identical) {
          if (!current) return requireNewBoardRevision(request);
          // Always re-read and hash current bytes. Unfamiliar older files must
          // still parse before replacement, even if the request supplies their ETag.
          const revision = contentRevision(current);
          if (!identical && validatedBoard.revision !== revision) JSON.parse(current.toString("utf8"));
          requireCurrentBoardRevision(request, revision);
        },
        historyRoot: path.join(root, ".history", "board"),
        historyPrefix: "scene",
        minimumHistoryIntervalMs: recovery ? 0 : boardHistoryIntervalMs,
        preserveIdentical: recovery,
      });
    }
    // Confirm the exact serialized scene without rebuilding its point arrays.
    const committed = await readFile(boardPath);
    if (!committed.equals(bytes)) {
      throw new ArchiveHttpError(409, "board_revision_conflict", "Canvasstand wurde nicht gespeichert: Im Archiv liegt bereits ein neuerer Stand.");
    }
    // A full PUT carries its own viewport, even for an identical scene.
    await rm(viewportPath(boardPath), { force: true });
    const revision = contentRevision(committed);
    if (digest) {
      const { encodings } = validatedBoard;
      encodings.set(digest, revision);
      if (encodings.size > maxBoardEncodingDigests) encodings.delete(encodings.keys().next().value);
    }
    validatedBoard.revision = revision;
    response.setHeader("ETag", revision);
    return jsonResponse(response, 200, { saved: true, revision });
  }
  if (method === "DELETE") {
    if (!(await exists(boardPath))) return jsonResponse(response, 200, { archived: false });
    requireCurrentBoardRevision(request, (await readBoard(boardPath)).revision);
    const archived = await archiveCurrentPath(boardPath, path.join(root, ".history", "board"), "scene-reset");
    await rm(viewportPath(boardPath), { force: true });
    return jsonResponse(response, 200, { archived });
  }
  return jsonResponse(response, 404, { error: "Unbekannter Archivpfad." });
}

async function packageSource(archiveRoot, archive, visible, lesson, destination, signal) {
  const lessonId = lesson.id;
  signal.throwIfAborted();
  const root = catalogLessonRoot(archiveRoot,lesson);
  const board = path.join(root,'board','scene.json');
  let snapshot = null;
  if (await exists(board)) {
    if (!await archiveDirectoryAvailable(archiveRoot,path.dirname(board)) || !(await lstat(board)).isFile())
      throw new Error('Ungültiger Tafelpfad.');
    snapshot = (await readBoard(board)).snapshot;
  }
  const seed = archive.catalog.lessons.find(item=>item.id===lessonId)?.seed;
  if (!snapshot && (seed?.prompt || seed?.showTransportImage))
    throw new Error('Bitte die Stunde vor dem Export öffnen und speichern.');
  const removals = await readMaterialRemovals(archiveRoot);
  if (snapshot) snapshot = pruneRemovedMaterials(snapshot,removals,lessonId);
  const needed = new Set(snapshot?.elements.flatMap(e=>e.isDeleted ? [] : [e.customData?.archiveMaterialPath]).filter(Boolean));
  const own = materialBasisForLesson(archiveRoot,lesson,lesson.seriesName);
  const ownBasis = own.scope === 'lesson' && own.archivePath === lessonMaterialArchivePath(lesson) ? own : null;
  const selected = new Map(ownBasis ? [[ownBasis.archivePath, ownBasis]] : []);
  const references = new Map();
  if (needed.size) {
    // Match the closest visible ancestor. Avoid a full lesson lookup per catalogue entry.
    const bases = new Map(visible.map(item=>[resolveLessonMaterialBasis(item).archivePath,item]));
    for (const reference of needed) {
      if (typeof reference !== 'string') throw new Error('Ungültige Materialdaten.');
      for (let end=reference.lastIndexOf('/'); end>0; end=reference.lastIndexOf('/',end-1)) {
        const key = reference.slice(0,end);
        const source = bases.get(key);
        if (!source) continue;
        // Traverse only referenced leaves and their parent directories in shared bases.
        if (!references.has(key)) references.set(key,new Set());
        const relative = reference.slice(end+1);
        for (let n=relative.length; n>0; n=relative.lastIndexOf('/',n-1))
          references.get(key).add(relative.slice(0,n));
        if (!selected.has(key)) selected.set(key,materialBasisForLesson(archiveRoot,source,source.seriesName));
        break;
      }
    }
  }
  const sources = [];
  for (const basis of selected.values()) {
    signal.throwIfAborted();
    if (!await archiveDirectoryAvailable(archiveRoot,basis.root)) {
      if (!await exists(basis.root)) continue;
      throw new Error('Ungültige Materialbasis.');
    }
    const onlyPaths = basis === ownBasis ? undefined : references.get(basis.archivePath);
    for (const key of [lessonMaterialLinksFileName,materialOrderFileName,materialNamesFileName]) {
      if (key === lessonMaterialLinksFileName && onlyPaths && !onlyPaths.has('@links')) continue;
      const file = path.join(basis.root,key);
      if (await exists(file) && !(await lstat(file)).isFile()) throw new Error('Ungültige Materialdaten.');
    }
    const items = (await listLessonMaterials(archiveRoot,basis.root,{strict:true,onlyPaths}))
      .filter(item=>!removals.some(r=>r.archiveMaterialPath===basis.archivePath+'/'+item.path));
    sources.push({basis,items});
  }
  const summary = await exportLessonPackage({archiveRoot,lessonRoot:root,snapshot,title:lesson.title,ownBasis,sources,destination,signal});
  return {...summary, sharedShelf: !ownBasis};
}

function importTarget(archive, seriesId, id) {
  const visible = teachingCatalog(archive);
  const series = visible.series.find(item=>item.id===seriesId);
  const subject = visible.subjects.find(item=>item.id===series?.subjectId);
  if (!subject || !series) throw new Error('Bitte eine vorhandene Reihe auswählen.');
  return {id,seriesId,subjectId:subject.id,classId:subject.classId};
}

// Remove only empty parents created for this transfer. Never remove an
// existing subject or series directory, even when the import was interrupted.
async function removeImportParents(root,target,count) {
  if (!Number.isInteger(count) || count<1 || count>5) return;
  let dir=path.dirname(target);
  for(let n=0;n<count && dir!==root;n++,dir=path.dirname(dir)) {
    if (!await archiveDirectoryAvailable(root,dir)) break;
    try { await rmdir(dir); } catch { break; }
  }
}

// Only reclaim our own interrupted imports, never a live sidecar's staging area.
// After a move the recorded directory identity and catalogue must both agree.
async function recoverImports(root) {
  for (const entry of await readdir(root,{withFileTypes:true})) {
    if (!entry.isDirectory() || !/^\.tafelraum-transfer-[a-f0-9-]{36}$/.test(entry.name)) continue;
    const dir = path.join(root,entry.name);
    try {
      const owner = path.join(dir,'owner.json');
      if (!(await lstat(owner)).isFile()) continue;
      const {pid,lesson,ticket,host} = JSON.parse(await readFile(owner,'utf8'));
      if (host!==hostname() || !Number.isSafeInteger(pid) || pid<=0 || entry.name!=='.tafelraum-transfer-'+ticket ||
          !/^lesson-[a-f0-9-]{36}$/.test(lesson.id)) continue;
      try { process.kill(pid,0); continue; } catch (error) { if (error.code!=='ESRCH') continue; }
      const moved = path.join(dir,'move.json');
      if (await exists(moved)) {
        const target = catalogLessonRoot(root,lesson);
        const {catalog} = await readArchive(root);
        if (!catalog.lessons.some(l=>l.id===lesson.id) && !catalog.trash?.some(t=>t.id===lesson.id)) {
          const identity = JSON.parse(await readFile(moved,'utf8'));
          if (!await exists(path.join(dir,'ready')) && await archiveDirectoryAvailable(root,target)) {
            const info = await lstat(target,{bigint:true});
            if (!info.ino || identity.dev!==String(info.dev) || identity.ino!==String(info.ino)) continue;
            await rename(target,path.join(dir,'ready'));
          }
          await removeImportParents(root,target,identity.parents);
        }
      }
      await rm(dir,{recursive:true,force:true});
    } catch { /* Missing, ambiguous or locked evidence is never permission to delete. */ }
  }
}

function planImportTarget(archive, fresh, destination) {
  const visible=teachingCatalog(archive);
  const {catalog}=archive;
  const normalized=label=>label.trim().normalize('NFC').toLocaleLowerCase('de-DE');
  function choose(choice, candidates, records, id, fields, order, parent) {
    if (typeof choice?.id==='string') {
      const current=candidates.find(item=>item.id===choice.id);
      if (!current || current.label!==choice.label) throw new Error('Das Importziel hat sich geändert. Bitte erneut prüfen.');
      return current.id;
    }
    const label=choice?.label;
    if (typeof label!=='string' || !label.trim() || label.trim().length>(parent ? 80 : 100) || /[\x00-\x1f]/.test(label))
      throw new Error('Bitte alle Namen prüfen.');
    if (candidates.some(item=>normalized(item.label)===normalized(label)) ||
        (!parent && records.some(item=>normalized(item.label)===normalized(label))))
      throw new Error('Dieser Name ist bereits vergeben. Bitte den vorhandenen Eintrag wählen oder den Namen ändern.');
    records.push({id,label:label.trim(),...fields});
    if (order) order[parent]=[...new Set([...(order[parent] ?? []),...candidates.map(i=>i.id),id])];
    return id;
  }
  const classId=choose(destination.lessonClass,visible.classes,archive.classes,fresh.classId,{});
  const subjectId=choose(destination.subject,visible.subjects.filter(s=>s.classId===classId),
    catalog.subjects,fresh.subjectId,{classId},catalog.subjectOrderByClassId,classId);
  const seriesId=choose(destination.series,visible.series.filter(s=>s.subjectId===subjectId),
    catalog.series,fresh.seriesId,{classId,subjectId,archiveRole:'navigation'},catalog.seriesOrderBySubjectId,subjectId);
  return {id:fresh.id,classId,subjectId,seriesId};
}

async function commitPackage(archiveRoot, job, title, destination) {
  const archive = await readArchive(archiveRoot);
  const committed=archive.catalog.lessons.find(l=>l.id===job.lesson.id);
  if (committed && (!isDeepStrictEqual(job.destination,destination) || committed.title!==title.trim()))
    return {lesson:committed,alreadySaved:true};
  if (job.needsTarget && !destination) throw new Error('Bitte ein Importziel wählen.');
  const target=destination && !committed ? planImportTarget(archive,job.fresh,destination)
    : importTarget(archive,job.lesson.seriesId,job.lesson.id);
  const root = catalogLessonRoot(archiveRoot,target);
  const input = {classSelector:target.classId,subjectSelector:target.subjectId,seriesSelector:target.seriesId,
    lessonId:target.id,title};
  if (committed) {
    try { return await publishLesson(archiveRoot,input,archive,true); }
    catch { return {lesson:committed,repairPending:true}; }
  }
  if (!isDeepStrictEqual(target,job.lesson)) {
    if (!destination) throw new Error('Die Zielreihe hat sich geändert.');
    const board=path.join(job.ready,'board','scene.json');
    const scene=await readJson(board);
    const previous=lessonMaterialArchivePath(job.lesson)+'/';
    for (const element of scene.elements) {
      const data=element.customData;
      if (!data?.archiveMaterialPath) continue;
      if (!data.archiveMaterialPath.startsWith(previous)) throw new Error('Ungültige Materialdaten.');
      data.archiveMaterialPath=lessonMaterialArchivePath(target)+'/'+data.archiveMaterialPath.slice(previous.length);
    }
    await writeAtomicJson(board,scene);
    job.lesson=target;
  }
  job.destination=destination;
  await writeAtomicJson(path.join(job.dir,'owner.json'),{pid:process.pid,host:hostname(),lesson:target,ticket:job.ticket});
  const created=[];
  let moved=false;
  try {
    const missing=[];
    let parent=path.dirname(root);
    while (!await archiveDirectoryAvailable(archiveRoot,parent)) {
      missing.unshift(parent);
      parent=path.dirname(parent);
    }
    // Exclusive mkdir gives this transaction ownership of exactly these parents.
    for (const dir of missing) {
      await mkdir(dir);
      created.push(dir);
    }
    if (await exists(root)) throw new Error('Die Zielstunde ist bereits belegt.');
    const info = await lstat(job.ready,{bigint:true});
    await writeAtomicJson(path.join(job.dir,'move.json'),{dev:String(info.dev),ino:String(info.ino),parents:created.length});
    await rename(job.ready,root);
    moved=true;
    const result = await publishLesson(archiveRoot,input,archive,true);
    await unlink(path.join(job.dir,'move.json')).catch(()=>{});
    return result;
  } catch (error) {
    if (moved) {
      const saved=(await readArchive(archiveRoot)).catalog.lessons.find(l=>l.id===target.id);
      if (saved) return {lesson:saved,repairPending:true};
      await rename(root,job.ready);
    }
    if (created.length) await removeImportParents(archiveRoot,path.join(created.at(-1),target.id),created.length);
    await unlink(path.join(job.dir,'move.json')).catch(()=>{});
    throw error;
  }
}

export function createArchiveMiddleware(archiveRoot, {sentenceConfigPath=path.join(path.dirname(archiveRoot),'sentence-check.json'),sentenceGateway,directSentenceGateway,onSourcesRemoved} = {}) {
  const matchContent = createContentMatcher();
  const lessonNotes = createLessonNotesMiddleware({ archiveRoot, readArchive: () => readArchive(archiveRoot), writeJson: writeAtomicJson });
  const companion=sentenceGateway??createVideoLabSentenceGateway({configPath:sentenceConfigPath});
  const direct=directSentenceGateway??createDirectSentenceGateway();
  const assessSentence=(capability,data,signal,context)=>{
    if(capability.protocol==='tafelraum-v1')return direct(capability,data,signal,context);
    if(capability.protocol==='video-lab-v1')return companion(capability,data,signal,context);
    throw Object.assign(new Error('Unsupported sentence protocol.'),{status:403});
  };
  // Session-local retry protection, one last restored deletion per archive item.
  const restoredDeletes = new Map();
  const receipts = new Set();
  const queueCatalogWrite = createWriteQueue();
  const queueMaterialWrite = createWriteQueue();
  const lessonCanvasQueues = new Map();
  const lookupCanvas = createCanvasLookup(archiveRoot);
  let agentCatalogRevision;
  // Digests only. Never reuse a snapshot, material decision or permission to write.
  const validatedBoard = { revision: null, encodings: new Map(), session: randomUUID() };

  function queueLessonCanvas(lessonId, operation) {
    const previous = lessonCanvasQueues.get(lessonId) ?? Promise.resolve();
    const result = previous.then(operation);
    const settled = result.then(() => undefined, () => undefined);
    lessonCanvasQueues.set(lessonId, settled);
    void settled.finally(() => {
      if (lessonCanvasQueues.get(lessonId) === settled) lessonCanvasQueues.delete(lessonId);
    });
    return result;
  }

  async function resolveCanvasRoot(lessonId, catalog) {
    const staged = path.join(archiveRoot, "_unassigned", "stunden", safeSegment(lessonId));
    // Staged copies need the full assignment from the transaction or a fresh
    // document so that adoption can enforce the material-basis contract.
    const hasStaging = await exists(staged);
    if (hasStaging && !catalog) catalog = (await readArchive(archiveRoot)).catalog;
    const lesson = catalog ? catalog.lessons.find(item => item.id === lessonId) : await lookupCanvas(lessonId);
    if (!lesson) return staged;
    const root = catalogLessonRoot(archiveRoot, lesson);
    if (hasStaging) {
      await adoptLessonCanvas(archiveRoot, root, staged, lesson);
      await removeEmptyStaging(staged);
    }
    return root;
  }

  async function adoptCatalogCanvases(catalog, current, publish) {
    const staging = path.join(archiveRoot, "_unassigned", "stunden");
    const staged = new Set(await exists(staging) ? await readdir(staging) : []);
    const registered = new Set(current.lessons.map(lesson => lesson.id));
    const copies = [];
    for (const lesson of catalog.lessons) {
      if (!registered.has(lesson.id)) copies.push(lesson);
      else if (staged.has(lesson.id)) await queueLessonCanvas(lesson.id, () => resolveCanvasRoot(lesson.id, catalog));
    }
    // Hold each new lesson until the catalog points at its final location. Otherwise
    // a board request can recreate an empty _unassigned copy between two moves.
    async function adopt(index) {
      const lesson = copies[index];
      if (!lesson) return publish?.();
      return queueLessonCanvas(lesson.id, async () => {
        const moves = [];
        const move = async (source, target) => {
          await rename(source, target);
          moves.push({ source, target });
        };
        try {
          await adoptLessonCanvas(archiveRoot, catalogLessonRoot(archiveRoot, lesson),
            path.join(staging, lesson.id), lesson, move);
          await adopt(index + 1);
        } catch (error) {
          // Restore only this attempt's moves. Leave pre-existing targets intact.
          for (const { source, target } of moves.reverse()) await rename(target, source);
          throw error;
        }
      });
    }
    await adopt(0);
    for (const lesson of copies) await removeEmptyStaging(path.join(staging, lesson.id));
  }

  function queueMaterialEdit(lessonId, body, edit) {
    return queueMaterialWrite(async () => {
      const archive = await readArchive(archiveRoot);
      const basis = lessonMaterialBasis(archiveRoot, archive.catalog, lessonId);
      if (!basis) throw new ArchiveHttpError(404, "lesson-not-found", "Unterricht wurde nicht gefunden.");
      return edit({ archive, basis, lessonId, body });
    });
  }

  async function saveMaterialOrder({ basis, body }) {
    const removals = await reactivateRestoredSources(archiveRoot);
    const materials = (await listLessonMaterials(archiveRoot, basis.root)).filter(material => !removals.some(record =>
      record.archiveMaterialPath === path.posix.join(basis.archivePath, material.path)));
    const current = materials.map(material => material.path);
    if (JSON.stringify(current) !== JSON.stringify(body.previousPaths)) {
      throw new ArchiveHttpError(409, "material-order-conflict", "Materialliste wurde inzwischen geändert. Bitte neu laden und erneut sortieren.");
    }
    if (!matchesMaterialInventory(body.paths, current)) {
      throw new ArchiveHttpError(400, "invalid-material-order", "Die Reihenfolge muss alle vorhandenen Materialien genau einmal enthalten.");
    }
    if (JSON.stringify(current) !== JSON.stringify(body.paths)) {
      await writeAtomicJson(path.join(basis.root, materialOrderFileName), {schemaVersion: 1, paths: body.paths}, {
        historyRoot: path.join(basis.root, ".history", "material-order"), historyPrefix: "order",
      });
    }
    const byPath = new Map(materials.map(material => [material.path, material]));
    return {materials: body.paths.map(item => byPath.get(item))};
  }

  async function renameMaterial({ basis, body }) {
    const material = (await listLessonMaterials(archiveRoot, basis.root)).find(item => item.path === body.path);
    const removals = await readMaterialRemovals(archiveRoot);
    if (!material || removals.some(item => item.archiveMaterialPath === path.posix.join(basis.archivePath, material.path))) {
      throw new ArchiveHttpError(404, "material-not-found", "Material wurde nicht gefunden.");
    }
    if ((material.displayName ?? material.name) !== body.previousDisplayName) {
      throw new ArchiveHttpError(409, "material-name-conflict", "Der Materialname wurde inzwischen geändert. Bitte abbrechen und Material neu laden.");
    }
    if (body.displayName.trim() === (material.displayName ?? material.name)) return { material };
    const document = await readMaterialNames(archiveRoot, basis.root);
    const names = { ...document.names };
    const displayName = body.displayName.trim();
    if (displayName === material.name) delete names[material.path];
    else names[material.path] = displayName;
    await writeAtomicJson(path.join(basis.root, materialNamesFileName), { schemaVersion: 1, names }, {
      historyRoot: path.join(basis.root, ".history", "material-names"), historyPrefix: "names",
    });
    const { displayName: _previousName, ...source } = material;
    return { material: { ...source, ...(displayName !== material.name ? { displayName } : {}) } };
  }

  async function removeMaterial({ archive, basis, lessonId, body }) {
    const materials = await listLessonMaterials(archiveRoot, basis.root);
    const material = materials.find(item => item.path === body.path);
    if (!material) throw new ArchiveHttpError(404, "material-not-found", "Material wurde nicht gefunden.");
    const archiveMaterialPath = path.posix.join(basis.archivePath, material.path);
    if (body.expectedMaterial !== undefined) {
      // sameContentAs describes other entries in a listing, not the selected material.
      const {sameContentAs, ...expected} = body.expectedMaterial ?? {};
      if (basis.archivePath !== body.expectedBasis || !isDeepStrictEqual(material, expected)) {
        throw new ArchiveHttpError(409, "material-changed", "Das Material wurde geändert. Bitte erneut prüfen.");
      }
    }
    const previous = await readMaterialRemovals(archiveRoot);
    const record = {archiveMaterialPath, lessonId,
      lessonIds: archive.catalog.lessons.filter(lesson =>
        lessonMaterialBasis(archiveRoot, archive.catalog, lesson.id)?.archivePath === basis.archivePath).map(lesson => lesson.id),
      fileName: materials.filter(item => item.name === material.name).length === 1 ? material.name : "",
    };
    const elementIdsByLesson = {};
    for (const lesson of archive.catalog.lessons) {
      const boardPath = path.join(lessonRoot(archiveRoot, archive.catalog, lesson.id), "board", "scene.json");
      if (!(await exists(boardPath))) continue;
      const board = (await readBoard(boardPath)).snapshot;
      const next = pruneRemovedMaterials(board, [record], lesson.id);
      const kept = new Set(next.elements?.map(element => element.id));
      elementIdsByLesson[lesson.id] = (board.elements ?? []).filter(element => !kept.has(element.id)).map(element => element.id);
    }
    record.elementIdsByLesson = elementIdsByLesson;
    const removals = [...previous.filter(item => item.archiveMaterialPath !== archiveMaterialPath), record];
    // Commit the guard first: interrupted cleanup remains recoverable and cannot resurrect a board.
    await writeMaterialRemovals(archiveRoot, removals, archiveMaterialPath);
    onSourcesRemoved?.(record.lessonIds, material.path);
    try {
      if (material.kind === "link") {
        const document = await readLessonMaterialLinkDocument(archiveRoot, basis.root);
        await writeAtomicJson(path.join(basis.root, lessonMaterialLinksFileName), {
          ...document, links: document.links.filter(link => `@links/${link.id}` !== material.path),
        }, {historyRoot: path.join(basis.root, "_history", "links")});
      } else {
        const source = resolveArchiveRelativePath(basis.root, material.path);
        const resolved = await realpath(source);
        const resolvedRoot = await realpath(basis.root);
        if (!resolved.startsWith(`${resolvedRoot}${path.sep}`)) throw new Error("Materialpfad liegt außerhalb des Archivs.");
        const history = path.join(basis.root, ".history", "removed-materials", randomUUID());
        await mkdir(history, {recursive: true});
        await rename(source, path.join(history, path.basename(source)));
      }
    } catch (error) {
      await writeMaterialRemovals(archiveRoot, previous);
      throw error;
    }
    // Report only the revision transition caused by this removal in the active lesson.
    let boardChange;
    // Other lessons can share source provenance. Clean their persisted boards too.
    for (const lesson of archive.catalog.lessons) {
      const root = lessonRoot(archiveRoot, archive.catalog, lesson.id);
      const boardPath = path.join(root, "board", "scene.json");
      await queueLessonCanvas(lesson.id, async () => {
        if (!(await exists(boardPath))) return;
        const board = await readBoard(boardPath);
        const next = pruneRemovedMaterials(board.snapshot, removals, lesson.id);
        if (next === board.snapshot) return;
        await writeAtomicJson(boardPath, next, {
          historyRoot: path.join(root, ".history", "board"), historyPrefix: "material-removal",
        });
        if (lesson.id === lessonId) boardChange = { previous: board.revision, revision: (await readBoard(boardPath)).revision };
      });
    }
    return {removed: true, removals, boardChange};
  }

  async function prepareMaterialCopy(id, request) {
    const discard = request.method === "DELETE";
    const target = discard ? null : await readRequestJson(request);
    const targetId = discard ? id : target?.id;
    if (!isSafeSegment(id) || !isSafeSegment(targetId) || (!discard && (id === targetId
        || !isSafeSegment(target.subjectId) || !isSafeSegment(target.seriesId)))) {
      throw new ArchiveHttpError(400, "invalid-copy", "Ungültige Stunden-ID für die Materialkopie.");
    }
    const prepare = () => queueMaterialWrite(async () => {
      const archive = await readArchive(archiveRoot);
      if (!discard) {
        const prepared = await stageLessonMaterialCopy(archiveRoot, archive, id, targetId);
        return { ...prepared, targetArchivePath: lessonMaterialArchivePath(target) };
      }
      if (archive.catalog.lessons.some(lesson => lesson.id === targetId)) {
        throw new ArchiveHttpError(409, "copy-target-exists", "Die Zielstunde existiert bereits.");
      }
      const staged = lessonRoot(archiveRoot, archive.catalog, targetId);
      const material = path.join(staged, preparedMaterialCopy);
      if (await archiveDirectoryAvailable(archiveRoot, material)) {
        await rm(material, { recursive: true, force: true });
      }
      return { discarded: true };
    });
    return queueCatalogWrite(prepare);
  }

  async function serveMaterialFile(basis, request, requestUrl, response) {
    const relativePath = requestUrl.searchParams.get("path");
    const requestedFilePath = basis ? resolveMaterialFile(basis.root, relativePath) : null;
    const mimeType = requestedFilePath ? materialMimeType(requestedFilePath) : null;
    let filePath = null;
    if (basis && requestedFilePath && mimeType
        && await archiveDirectoryAvailable(archiveRoot, path.dirname(requestedFilePath))
        && await exists(requestedFilePath) && (await lstat(requestedFilePath)).isFile()) {
      const realMaterialRoot = await realpath(basis.root);
      const realFilePath = await realpath(requestedFilePath);
      if (realFilePath.startsWith(`${realMaterialRoot}${path.sep}`)) filePath = realFilePath;
    }
    if (!filePath || !mimeType) {
      jsonResponse(response, 404, { error: "Material wurde im Unterrichtsarchiv nicht gefunden." });
      return;
    }
    response.setHeader("Content-Type", mimeType);
    response.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(path.basename(filePath))}`);
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    await streamMaterialFile(request, response, filePath);
  }

  async function addMaterialLink(basis, request, response) {
    if (basis.scope !== "lesson") {
      jsonResponse(response, 409, { error: "Neue Links benötigen eine stundenbezogene Materialbasis." });
      return;
    }
    const body = await readRequestJson(request);
    const resultPromise = queueMaterialWrite(async () => {
      const result = await saveLessonMaterialLink(archiveRoot, basis.root, body.url);
      await reactivateMaterial(archiveRoot, path.posix.join(basis.archivePath, result.material.path));
      return result;
    });
    try {
      const result = await resultPromise;
      jsonResponse(response, result.created ? 201 : 200, {
        ...result,
        archiveMaterialPath: path.posix.join(basis.archivePath, result.material.path),
      });
    } catch (error) {
      jsonResponse(response, 422, {
        error: error instanceof Error ? error.message : "Link konnte nicht gespeichert werden.",
      });
    }
  }

  async function handleMaterialInventory(lessonId, resource, request, requestUrl, response) {
    const method = request.method;
    if (resource === "copy" && ["POST", "DELETE"].includes(method)) {
      return jsonResponse(response, 200, await prepareMaterialCopy(lessonId, request));
    }
    if (resource === "order" && method === "PUT") {
      const body = await readRequestJson(request);
      if (!validMaterialPaths(body?.paths) || !validMaterialPaths(body?.previousPaths)) {
        throw new ArchiveHttpError(400, "invalid-material-order", "Materialreihenfolge ist ungültig.");
      }
      return jsonResponse(response, 200, await queueMaterialEdit(lessonId, body, saveMaterialOrder));
    }
    if (!resource && method === "PATCH") {
      const body = await readRequestJson(request);
      if (!validMaterialDisplayName(body?.displayName) || typeof body?.previousDisplayName !== "string") {
        throw new ArchiveHttpError(400, "invalid-material-name", "Bitte einen Namen mit 1 bis 160 Zeichen ohne Zeilenumbrüche eingeben.");
      }
      return jsonResponse(response, 200, await queueMaterialEdit(lessonId, body, renameMaterial));
    }
    if (!resource && method === "DELETE") {
      const body = await readRequestJson(request);
      return jsonResponse(response, 200, await queueMaterialEdit(lessonId, body, removeMaterial));
    }

    const archive = await readArchive(archiveRoot);
    const basis = lessonMaterialBasis(archiveRoot, archive.catalog, lessonId);
    if (resource === "file" && method === "GET") return serveMaterialFile(basis, request, requestUrl, response);
    if (!basis) return jsonResponse(response, 404, { error: "Unterricht wurde im Archiv nicht gefunden." });
    if (!resource && method === "GET") {
      // Apply normal reimport visibility without persisting restoration during a search.
      const readOnly = requestUrl.searchParams.get("readOnly") === "1";
      const removals = readOnly ? await reactivateRestoredSources(archiveRoot, {persist: false})
        : await queueMaterialWrite(() => reactivateRestoredSources(archiveRoot));
      return jsonResponse(response, 200, {
        lessonId,
        basis: {
          archiveSeriesId: basis.archiveSeriesId,
          archivePath: basis.archivePath,
          label: basis.label,
          scope: basis.scope,
        },
        materials: await listLessonMaterials(archiveRoot, basis.root, {matchContent: readOnly ? undefined : matchContent, removals}),
      });
    }
    if (resource === "file" && method === "PUT") {
      const name = requestUrl.searchParams.get("name");
      if (name !== null && isDocxFileName(name)) {
        throw new ArchiveHttpError(415, "unsupported_material_format", wordDocumentImportHint);
      }
      if (basis.scope !== "lesson") {
        jsonResponse(response, 409, { error: "Neue Dateien benötigen eine stundenbezogene Materialbasis." });
        return;
      }
      const requestedName = safeMaterialFileName(name);
      const saved = await saveLessonMaterialStream(archiveRoot, basis, requestedName, request, queueMaterialWrite);
      return jsonResponse(response, saved.created ? 201 : 200, saved);
    }
    if (resource === "links" && method === "POST") return addMaterialLink(basis, request, response);
    return jsonResponse(response, 404, { error: "Unbekannter Archivpfad." });
  }

  let recovery;
  // The archive owns locking, visibility, staging adoption and the catalogue commit.
  const lessonTransfers = createLessonTransfers({
    archiveRoot, jsonResponse, readRequestJson, materialMimeType,
    prepareExport(id, file, signal) {
      const key = safeSegment(id);
      return queueCatalogWrite(()=>queueMaterialWrite(()=>queueLessonCanvas(key,async()=>{
        signal.throwIfAborted();
        const archive = await readArchive(archiveRoot);
        const visible = teachingCatalog(archive).lessons;
        const lesson = visible.find(item=>item.id===key);
        if (!lesson) throw new Error('Die Stunde ist nicht verfügbar.');
        await resolveCanvasRoot(key,archive.catalog);
        return packageSource(archiveRoot,archive,visible,lesson,file,signal);
      })));
    },
    async resolveTarget(id, lessonId) {
      return importTarget(await readArchive(archiveRoot),id,lessonId);
    },
    prepareImport(file, root, lesson, signal) {
      return prepareLessonPackage({file,root,lesson,signal,
        materialMimeType,materialKind,normalizedMaterialLink,validMaterialDisplayName});
    },
    commit(job, title, destination, beginCommit) {
      return queueCatalogWrite(()=>queueLessonCanvas(job.lesson.id,()=>{
        beginCommit();
        return commitPackage(archiveRoot,job,title,destination);
      }));
    },
  });

  return async function archiveMiddleware(request, response, next) {
    const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
    if (!requestUrl.pathname.startsWith("/api/archive")) {
      next();
      return;
    }
    try {
      recovery ??= recoverImports(archiveRoot).catch(()=>{ recovery=undefined; });
      await recovery;
      if (requestUrl.pathname.startsWith('/api/archive/packages/')) {
        return lessonTransfers.handle(request,response,requestUrl);
      }
      let privateHandled = true;
      await lessonNotes(request, response, () => { privateHandled = false; });
      if (privateHandled) return;
      if (request.method === "GET" && requestUrl.pathname === "/api/archive/status") {
        await stat(path.join(archiveRoot, "archive.json"));
        jsonResponse(response, 200, { available: true, archiveRoot });
        return;
      }
      if (requestUrl.pathname === "/api/archive" && request.method === "GET") {
        const probe = request.headers["x-tafelraum-write"];
        if (probe) {
          const result = await queueCatalogWrite(async () => ({
            confirmed: receipts.has(probe), catalog: (await readArchive(archiveRoot)).catalog,
          }));
          response.setHeader("Cache-Control", "no-store");
          jsonResponse(response, 200, result);
          return;
        }
        const agent = isLocalAgentRequest(request.headers);
        // Only a previously parsed catalog can answer a conditional local request.
        const expected = agent && request.headers["if-none-match"] === agentCatalogRevision
          ? agentCatalogRevision : undefined;
        const result = await readCatalogFile(archiveRoot, {expectedRevision: expected});
        if (result.unchanged) {
          response.writeHead(304, { ETag: expected, "Cache-Control": "no-store" });
          return response.end();
        }
        const archive = parseArchive(result.text);
        const revision = agent ? contentRevision(result.text) : undefined;
        if (revision) {
          agentCatalogRevision = revision;
          response.setHeader("ETag", revision);
        }
        return jsonResponse(response, 200, archive);
      }
      const classRoute = requestUrl.pathname.match(/^\/api\/archive\/classes(?:\/([a-z0-9._-]+))?$/i);
      if (classRoute && ((!classRoute[1] && request.method === "POST")
          || (classRoute[1] && request.method === "PUT"))) {
        const body = await readRequestJson(request);
        const save = () => saveArchiveClass(archiveRoot, body, classRoute[1] ?? null);
        jsonResponse(response, 200, await queueCatalogWrite(save));
        return;
      }
      if (requestUrl.pathname === "/api/archive" && request.method === "PUT") {
        const body = await readRequestJson(request);
        const save = async () => {
          const result = await saveArchive(archiveRoot, body, adoptCatalogCanvases, restoredDeletes, onSourcesRemoved);
          if (typeof body.writeId === "string" && /^[a-f0-9-]{36}$/.test(body.writeId)) {
            receipts.add(body.writeId);
            if (receipts.size > 256) receipts.delete(receipts.values().next().value);
          }
          return result;
        };
        jsonResponse(response, 200, await queueCatalogWrite(save));
        return;
      }
      if (requestUrl.pathname === "/api/archive/lessons" && request.method === "POST") {
        const body = await readRequestJson(request);
        const create = () => createArchiveLesson(archiveRoot, body);
        const createdLesson = await queueCatalogWrite(create);
        jsonResponse(response, createdLesson.created ? 201 : 200, createdLesson);
        return;
      }

      if (requestUrl.pathname === "/api/archive/material-removals" && request.method === "GET") {
        const removals = await queueMaterialWrite(() => reactivateRestoredSources(archiveRoot));
        jsonResponse(response, 200, {removals});
        return;
      }
      const styleMatch = /^\/api\/archive\/lessons\/([^/]+)\/materials\/worksheet-style\/([^/]+)\/([^/]+)$/.exec(requestUrl.pathname);
      if (styleMatch && ['GET','PUT'].includes(request.method)) {
        if(!isLocalAgentRequest(request.headers))
          throw new ArchiveHttpError(403,'local-only','Lokaler Agentzugriff nicht erlaubt.');
        const [lesson,id,file]=styleMatch.slice(1).map(decodeURIComponent);
        const change=request.method==='PUT'?await readRequestJson(request):undefined;
        const result=await queueMaterialWrite(()=>worksheetStyle(archiveRoot,lesson,id,file,change));
        return jsonResponse(response,200,result);
      }

      const inventory = /^\/api\/archive\/lessons\/([^/]+)\/materials(?:\/(order|copy|links|file))?$/.exec(requestUrl.pathname);
      if (inventory) {
        await handleMaterialInventory(decodeURIComponent(inventory[1]), inventory[2], request, requestUrl, response);
        return;
      }

      const sentenceMatch = /^\/api\/archive\/lessons\/([^/]+)\/materials\/interactive\/([^/]+)\/sentence-check$/.exec(requestUrl.pathname);
      if(sentenceMatch&&request.method==='POST'){
        const host=request.headers.host??'';
        if(!/^(?:127\.0\.0\.1|localhost)(?::[0-9]+)?$/.test(host)||request.headers.origin!==`http://${host}`||request.headers['sec-fetch-site']==='cross-site'){
          jsonResponse(response,403,{error:'Sentence check requires the local Tafelraum host.'});return;
        }
        if(request.headers['content-type']?.split(';')[0]!=='application/json'){jsonResponse(response,415,{error:'JSON required.'});return;}
        const lessonId=decodeURIComponent(sentenceMatch[1]),materialId=decodeURIComponent(sentenceMatch[2]);
        const archive=await readArchive(archiveRoot),basis=lessonMaterialBasis(archiveRoot,archive.catalog,lessonId);
        if(!basis||!/^[a-z0-9][a-z0-9._-]*$/i.test(materialId)){jsonResponse(response,404,{error:'Activity unavailable.'});return;}
        const interactive=await readInteractiveMaterialPackage(await interactivePackageRoot(archiveRoot, basis, materialId),path.posix.join(interactiveMaterialFolderName,materialId));
        if(!interactive.sentenceCheck){jsonResponse(response,403,{error:'This activity does not support sentence checks.'});return;}
        const chunks=[];let bytes=0;
        for await(const chunk of request){bytes+=chunk.length;if(bytes>4096){jsonResponse(response,413,{error:'Sentence request is too large.'});return;}chunks.push(chunk);}
        const body=Buffer.concat(chunks).toString('utf8');
        let data;try{data=JSON.parse(body);}catch{jsonResponse(response,400,{error:'Invalid sentence check.'});return;}
        const controller=new AbortController();const closed=()=>{if(!response.writableEnded)controller.abort();};response.once('close',closed);
        if(response.destroyed)return;
        const context={request,body,capability:interactive.sentenceCheck,signal:controller.signal};
        try{jsonResponse(response,200,await assessSentence(interactive.sentenceCheck,data,controller.signal,context));}
        catch(error){jsonResponse(response,[400,403,409,429,502,503].includes(error.status)?error.status:503,{error:'AI check is unavailable. Please ask your teacher to check the connection.'});}
        finally{response.off('close',closed);}
        return;
      }

      const interactivePackageMatch = /^\/api\/archive\/lessons\/([^/]+)\/materials\/interactive\/([^/]+)$/.exec(requestUrl.pathname);
      if (interactivePackageMatch && request.method === "GET") {
        const lessonId = decodeURIComponent(interactivePackageMatch[1]);
        const materialId = decodeURIComponent(interactivePackageMatch[2]);
        const archive = await readArchive(archiveRoot);
        const basis = lessonMaterialBasis(archiveRoot, archive.catalog, lessonId);
        if (!basis || !/^[a-z0-9][a-z0-9._-]*$/i.test(materialId)) throw new ArchiveHttpError(404, "not_found", "Material nicht gefunden.");
        const packageRoot = await interactivePackageRoot(archiveRoot, basis, materialId);
        const interactive = await readInteractiveMaterialPackage(packageRoot, path.posix.join(interactiveMaterialFolderName, materialId));
        const files = await listInteractiveMaterialFiles(packageRoot);
        const base = `/api/archive/lessons/${encodeURIComponent(lessonId)}/materials/interactive/${encodeURIComponent(materialId)}`;
        jsonResponse(response, 200, { entry: interactive.entry, title: interactive.title, live:interactive.live, print:interactive.print, playback:interactive.playback, sentenceCheck:interactive.sentenceCheck,
          files: files.map(file => ({ ...file, url: `${base}/${file.path.split("/").map(encodeURIComponent).join("/")}` })) });
        return;
      }

      const interactiveMaterialMatch = /^\/api\/archive\/lessons\/([^/]+)\/materials\/interactive\/([^/]+)\/(.+)$/.exec(requestUrl.pathname);
      if (interactiveMaterialMatch && request.method === "GET") {
        const lessonId = decodeURIComponent(interactiveMaterialMatch[1]);
        const materialId = decodeURIComponent(interactiveMaterialMatch[2]);
        const resourcePath = interactiveMaterialMatch[3].split("/").map(decodeURIComponent).join("/");
        const preview = lessonTransfers.previewFrame(lessonId);
        const basis = preview
          ? (preview.material===materialId ? {root:path.join(preview.root,'material')} : null)
          : lessonMaterialBasis(archiveRoot,(await readArchive(archiveRoot)).catalog,lessonId);
        if (!basis || !/^[a-z0-9][a-z0-9._-]*$/i.test(materialId)) {
          interactiveMaterialErrorResponse(response, 404);
          return;
        }
        try {
          const packageRoot = await interactivePackageRoot(preview?.root ?? archiveRoot, basis, materialId);
          const interactive = await readInteractiveMaterialPackage(
            packageRoot,
            path.posix.join(interactiveMaterialFolderName, materialId),
          );
          const filePath = await resolveInteractiveMaterialFile(packageRoot, resourcePath);
          const mimeType = interactiveMaterialMimeType(filePath);
          if (!mimeType) throw new Error("Dateityp wird nicht unterstützt.");
          setInteractiveMaterialHeaders(response, mimeType, request.interactiveAssetSource);
          if (preview) {
            const policy = String(response.getHeader('Content-Security-Policy'));
            response.setHeader('Content-Security-Policy',preview.run
              ? policy+'; sandbox allow-scripts'
              : policy.replace(/script-src [^;]+/,"script-src 'none'")+'; sandbox');
            // No archive, persistence, Room or sentence bridge in a preview.
            return await streamMaterialFile(request,response,filePath);
          }
          const chatPreview = requestUrl.searchParams.get('chat-preview') === 'workspace';
          if ((chatPreview || requestUrl.searchParams.get('chat-preview') === '1') && mimeType.startsWith('text/html')) {
            response.appendHeader('Content-Security-Policy', 'sandbox allow-scripts');
          }
          if (/^(audio|video)\//.test(mimeType)) {
            await streamMaterialFile(request, response, filePath);
            return;
          }
          const bytes = mimeType.startsWith("text/html")
            ? renderInteractiveMaterialHtml(response, await readFile(filePath, "utf8"), interactive, resourcePath, requestUrl)
            : await readFile(filePath);
          response.statusCode = 200;
          response.setHeader("Content-Length", String(bytes.length));
          response.end(bytes);
        } catch {
          interactiveMaterialErrorResponse(response, 404);
        }
        return;
      }

      const canvasMatch = /^\/api\/archive\/lessons\/([^/]+)\/(board|assets)$/.exec(requestUrl.pathname);
      if (canvasMatch) {
        const lessonId = decodeURIComponent(canvasMatch[1]);
        const resource = canvasMatch[2];
        const method = request.method;
        const readBody = resource === "board" && method === "PUT" ? readRequestBytes : readRequestJson;
        const body = method === "PUT" || method === "POST" ? await readBody(request) : null;
        if (resource === "assets" && method === "POST" && body?.prepareImages === true) {
          let files = [];
          try {
            const lesson = await lookupCanvas(lessonId);
            if (lesson && !(await exists(path.join(archiveRoot, "_unassigned", "stunden", lessonId)))) {
              files = await prepareCanvasImages(archiveRoot, lesson, response);
            }
          } catch { /* Missing, changing or unsupported neighbor. Normal opening reports errors. */ }
          if (!response.destroyed) jsonResponse(response, 200, {files});
          return;
        }
        return await queueLessonCanvas(lessonId, async () => {
          const root = await resolveCanvasRoot(lessonId);
          if (resource === "assets") return handleCanvasAssets(root, method, body, response);
          return handleCanvasBoard(archiveRoot, lessonId, root, request, body, response, validatedBoard);
        });
      }

      jsonResponse(response, 404, { error: "Unbekannter Archivpfad." });
    } catch (error) {
      jsonResponse(response, error instanceof ArchiveHttpError ? error.status : 500, {
        error: error instanceof Error ? error.message : "Archivfehler",
        ...(error instanceof ArchiveHttpError ? { code: error.code, fileIds: error.fileIds, catalog: error.catalog } : {}),
      });
    }
  };
}

export function createArchivePlugin({ archiveRootUrl }) {
  const archiveRoot = fileURLToPath(archiveRootUrl);
  const middleware = createArchiveMiddleware(archiveRoot);
  return {
    name: "tafelraum-local-archive",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
