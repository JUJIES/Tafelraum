import { measurePhase } from "../desktop-performance.ts";
import type { AppState, BinaryFileData, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { FileId, OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import {
  CanvasAssetConflict,
  canvasArchiveSession,
  archiveFileCanvasFiles,
  archiveFileCanvasSnapshot,
  loadFileCanvasFiles,
  loadFileCanvasSnapshot,
  beginBoardRead,
  fileCanvasSaveStatus,
  queueFileCanvasSnapshot,
  queueConfirmedView,
  encodeSnapshot,
  saveFileCanvasFiles,
  saveFileCanvasSnapshot,
  fileCanvasRevision,
  restoreFileCanvasRevision,
  flushFileCanvasSnapshot,
  reportCanvasSaveFailure,
  stageFileCanvasFiles,
} from "../archive-file-persistence";

import type { PresentationClip } from "./clip-frames";
import type { StoredInteractiveHtmlStates } from "./interactive-html-persistence";
import { referencedImageFileIds } from "./scan-enhancement";
import { withoutTemporaryEraserState } from "./eraser-policy";
import type { TestLesson } from "../lesson-catalog";

export type StoredCanvasSnapshot = {
  clips?: PresentationClip[];
  interactiveHtmlStates?: StoredInteractiveHtmlStates;
  schemaVersion: 1;
  elements: readonly OrderedExcalidrawElement[];
  viewport: Pick<AppState, "scrollX" | "scrollY" | "zoom">;
};

const databaseName = "tafelraum-surface-lab";
const databaseVersion = 3;
const snapshotStore = "canvas-snapshots";
const legacyAssetStore = "canvas-assets";
const assetStore = "canvas-asset-records";
const assetLessonIndex = "lessonId";

type StoredCanvasAsset = {
  lessonId: string;
  fileId: FileId;
  file: BinaryFileData;
  confirmed?: boolean;
  session?: string;
};

let databasePromise: Promise<IDBDatabase> | null = null;
type LocalSnapshotRecord = {
  snapshot: StoredCanvasSnapshot;
  sequence: string;
  pending: boolean;
  baseRevision?: string | null;
  // A chosen recovery must preserve the previous archive even across restarts.
  preservePrevious?: boolean;
};
export type CanvasRecoveryChoice = "draft" | "archive";
export type ResolveCanvasRecovery = () => Promise<CanvasRecoveryChoice>;
const recoveryWrites = new Set<string>();
function readRecord(value: StoredCanvasSnapshot | LocalSnapshotRecord | undefined): LocalSnapshotRecord | null {
  if (!value) return null;
  // Older caches did not record acknowledgements. A differing legacy value
  // could be an unsent draft, so it must receive the same explicit recovery.
  return "snapshot" in value ? value : { snapshot: value, pending: true, sequence: "legacy" };
}

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener("error", () => reject(request.error), { once: true });
  });
}

function transactionDone(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve(), { once: true });
    transaction.addEventListener("abort", () => reject(transaction.error), { once: true });
    transaction.addEventListener("error", () => reject(transaction.error), { once: true });
  });
}

function openDatabase() {
  if (databasePromise) return databasePromise;

  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(databaseName, databaseVersion);

    request.addEventListener("upgradeneeded", () => {
      if (!request.result.objectStoreNames.contains(snapshotStore)) {
        request.result.createObjectStore(snapshotStore);
      }
      if (!request.result.objectStoreNames.contains(legacyAssetStore)) {
        request.result.createObjectStore(legacyAssetStore);
      }
      if (!request.result.objectStoreNames.contains(assetStore)) {
        const store = request.result.createObjectStore(assetStore, { keyPath: ["lessonId", "fileId"] });
        store.createIndex(assetLessonIndex, "lessonId");
      }
    });
    request.addEventListener("success", () => {
      request.result.addEventListener("versionchange", () => {
        request.result.close();
        databasePromise = null;
      });
      resolve(request.result);
    }, { once: true });
    request.addEventListener("error", () => {
      databasePromise = null;
      reject(request.error);
    }, { once: true });
  });

  return databasePromise.catch(error => { databasePromise = null; throw error; });
}

async function loadLocalCanvasSnapshot(lessonId: string) {
  const database = await openDatabase();
  const transaction = database.transaction(snapshotStore, "readonly");
  const snapshot = await requestResult(transaction.objectStore(snapshotStore).get(lessonId));
  return readRecord(snapshot)?.snapshot ?? null;
}

async function updateLocalSnapshot(
  lessonId: string,
  update: LocalSnapshotRecord | ((current: LocalSnapshotRecord | null) => LocalSnapshotRecord | null),
) {
  const database = await openDatabase();
  const transaction = database.transaction(snapshotStore, "readwrite");
  const done = transactionDone(transaction);
  const store = transaction.objectStore(snapshotStore);
  if (typeof update === "function") {
    const request = store.get(lessonId);
    request.addEventListener("success", () => {
      const record = update(readRecord(request.result));
      if (record) store.put(record, lessonId);
    }, { once: true });
  } else {
    // Recovery already resolved this load. Avoid cloning the old scene a second time.
    store.put(update, lessonId);
  }
  await done;
}

async function localRecord(lessonId: string) {
  const database = await openDatabase();
  return readRecord(await requestResult(database.transaction(snapshotStore).objectStore(snapshotStore).get(lessonId)));
}

// Start the read-only recovery lookup alongside the archive request. The
// mounted editor still decides whether to recover, adopt or reject the scene.
export function beginSnapshotRead(lessonId: string) {
  return {board: beginBoardRead(lessonId), local: localRecord(lessonId).catch(() => null)};
}

// Full legacy drafts also include the camera. A clean replica, in contrast,
// only needs replacing when its persisted content or revision changed.
function sameSnapshot(a: StoredCanvasSnapshot, b: StoredCanvasSnapshot) {
  return encodeSnapshot(a) === encodeSnapshot(b);
}

export async function loadCanvasSnapshot(
  lessonId: string,
  resolveConflict?: ResolveCanvasRecovery,
  beforeAdoption?: Promise<void>,
  opening?: ReturnType<typeof beginSnapshotRead>,
) {
  const localRead = opening?.local ?? localRecord(lessonId).catch(() => null);
  const fileSnapshot = await loadFileCanvasSnapshot(lessonId, undefined, Promise.all([localRead, beforeAdoption]), opening?.board);
  const local = await localRead;
  const revision = fileCanvasRevision(lessonId);
  if (local?.pending) {
    // A lost acknowledgement is not a conflict. Compare only during recovery.
    const alreadySaved = fileSnapshot && sameSnapshot(fileSnapshot, local.snapshot);
    if (!alreadySaved) {
      const conflict = revision !== undefined && revision !== local.baseRevision;
      if (conflict && !resolveConflict) throw new Error("Ein ungespeicherter Entwurf und eine andere Archivfassung liegen vor. Bitte die Stunde öffnen und eine Fassung auswählen.");
      const choice = conflict ? await resolveConflict!() : "draft";
      if (choice === "draft") {
        if (revision === undefined && local.baseRevision !== undefined) restoreFileCanvasRevision(lessonId, local.baseRevision);
        if (conflict || local.preservePrevious) recoveryWrites.add(lessonId);
        // Stage cached image bytes before any recovered board can be committed.
        const ids = [...new Set(local.snapshot.elements.flatMap(referencedImageFileIds))];
        const files = await loadCanvasFiles(lessonId, ids);
        stageFileCanvasFiles(lessonId, Object.values(files));
        return local.snapshot;
      }
      if (!fileSnapshot) {
        const db = await openDatabase();
        const transaction = db.transaction(snapshotStore, "readwrite");
        const done = transactionDone(transaction);
        transaction.objectStore(snapshotStore).delete(lessonId);
        await done;
        return null;
      }
    }
  }
  if (fileSnapshot) {
    // Removed materials can change the GET projection even at the same revision.
    if (local && !local.pending && local.baseRevision === revision
        && encodeSnapshot(local.snapshot, fileSnapshot.viewport) === encodeSnapshot(fileSnapshot)) return fileSnapshot;
    await updateLocalSnapshot(lessonId, { snapshot: fileSnapshot, baseRevision: revision, pending: false, sequence: crypto.randomUUID() }).catch(error => console.warn("Archiv geladen; Canvascache nicht verfügbar.", error));
    return fileSnapshot;
  }
  // An authoritative reset is different from an unreachable archive. A
  // confirmed cache must not resurrect a board which the archive removed.
  if (revision === null) return null;
  return local?.snapshot ?? null;
}

async function cachePendingSnapshot(lessonId: string, snapshot: StoredCanvasSnapshot, sequence: string, initial = false) {
  let unchanged = false;
  await updateLocalSnapshot(lessonId, current => {
    const preservePrevious = recoveryWrites.has(lessonId);
    if (initial && current && !current.pending && !preservePrevious && current.baseRevision
      && current.baseRevision === fileCanvasRevision(lessonId) && !fileCanvasSaveStatus(lessonId).pending
      && sameSnapshot(current.snapshot, snapshot)) {
      unchanged = true;
      return null;
    }
    return { snapshot, sequence, pending: true, preservePrevious,
      baseRevision: current?.pending && !preservePrevious ? current.baseRevision : fileCanvasRevision(lessonId) };
  });
  return unchanged;
}

// A return to the original drawing while a draft is being cached must
// supersede that draft, even before it reaches the file queue.
const caching = new Map<string, number>();
export async function saveCanvasSnapshot(lessonId: string, snapshot: StoredCanvasSnapshot, initial = false) {
  snapshot = {...snapshot,elements:withoutTemporaryEraserState(snapshot.elements)};
  if (!caching.has(lessonId) && !recoveryWrites.has(lessonId) && queueConfirmedView(lessonId, snapshot, initial)) {
    // There is no second local draft for a view. Await the actual write
    // after the editor debounce, including when IndexedDB is unavailable.
    return flushFileCanvasSnapshot(lessonId);
  }
  caching.set(lessonId, (caching.get(lessonId) ?? 0) + 1);
  try {
    await saveScene(lessonId, snapshot, initial);
  } finally {
    const remaining = caching.get(lessonId)! - 1;
    if (remaining) caching.set(lessonId, remaining);
    else caching.delete(lessonId);
  }
}

async function saveScene(lessonId: string, snapshot: StoredCanvasSnapshot, initial: boolean) {
  const sequence = crypto.randomUUID();
  let cached = true;
  try {
    if (await cachePendingSnapshot(lessonId, snapshot, sequence, initial)) return;
  } catch { cached = false; }
  queueFileCanvasSnapshot(lessonId, snapshot, {
    preservePrevious: recoveryWrites.has(lessonId),
    confirmed: async (revision, previous) => {
      recoveryWrites.delete(lessonId);
      await updateLocalSnapshot(lessonId, current => {
        if (!current) return null;
        if (current.sequence === sequence) return { ...current, pending: false, preservePrevious: false, baseRevision: revision };
        return (current.baseRevision ?? null) === previous ? { ...current, preservePrevious: false, baseRevision: revision } : current;
      });
    },
  });
  // No durable browser fallback: wait for the actual canonical commit.
  if (!cached) {
    try { await flushFileCanvasSnapshot(lessonId); }
    catch (error) { reportCanvasSaveFailure(lessonId, error); throw error; }
  }
}

// Reload recovery is allowed only after the current scene has a durable draft.
// Do not queue another stale archive write or acknowledge the failed commit.
export async function cacheCanvasRecoveryDraft(lessonId: string, snapshot: StoredCanvasSnapshot) {
  await cachePendingSnapshot(lessonId, {
    ...snapshot, elements: withoutTemporaryEraserState(snapshot.elements),
  }, crypto.randomUUID());
}

export async function clearCanvasSnapshot(lessonId: string) {
  await archiveFileCanvasSnapshot(lessonId);
  recoveryWrites.delete(lessonId);
  try {
    const database = await openDatabase();
    const transaction = database.transaction(snapshotStore, "readwrite");
    const done = transactionDone(transaction);
    transaction.objectStore(snapshotStore).delete(lessonId);
    await done;
  } catch (error) { console.warn("Archivstand entfernt; Canvascache nicht verfügbar.", error); }
}

async function loadLocalCanvasFiles(lessonId: string, fileIds: readonly FileId[], unconfirmed: Set<FileId>) {
  if (fileIds.length === 0) return {};
  const database = await openDatabase();
  const transaction = database.transaction([legacyAssetStore, assetStore], "readwrite");
  const legacyStore = transaction.objectStore(legacyAssetStore);
  const recordStore = transaction.objectStore(assetStore);
  const requestedIds = new Set<FileId>(fileIds);
  const legacyFiles = (await requestResult(legacyStore.get(lessonId)) as BinaryFiles | undefined) ?? null;

  if (legacyFiles) {
    for (const file of Object.values(legacyFiles)) {
      recordStore.put({ lessonId, fileId: file.id, file } satisfies StoredCanvasAsset);
    }
    legacyStore.delete(lessonId);
  }

  const records = await Promise.all(fileIds.map((fileId) => (
    requestResult(recordStore.get([lessonId, fileId])) as Promise<StoredCanvasAsset | undefined>
  )));
  await transactionDone(transaction);

  const files: BinaryFiles = {};
  for (const record of records) {
    if (record) {
      // IDs are immutable within a running archive only. Never let a
      // confirmed replica supply missing bytes after a server replacement.
      const session = canvasArchiveSession(lessonId);
      if (record.confirmed && session && record.session !== session) continue;
      files[record.fileId] = record.file;
      if (!record.confirmed) unconfirmed.add(record.fileId);
    }
  }
  if (legacyFiles) {
    for (const file of Object.values(legacyFiles)) {
      if (requestedIds.has(file.id) && !files[file.id]) files[file.id] = file;
    }
  }
  return files;
}

async function saveLocalCanvasFiles(lessonId: string, files: readonly BinaryFileData[], confirmed: boolean) {
  if (files.length === 0) return;
  const database = await openDatabase();
  const transaction = database.transaction(assetStore, "readwrite");
  const store = transaction.objectStore(assetStore);
  for (const file of files) {
    const record = { lessonId, fileId: file.id, file, confirmed, session: canvasArchiveSession(lessonId) } satisfies StoredCanvasAsset;
    if (confirmed) store.put(record);
    else {
      const existing = store.getKey([lessonId, file.id]);
      existing.onsuccess = () => { if (existing.result === undefined) store.put(record); };
    }
  }
  await transactionDone(transaction);
}

export async function loadCanvasFiles(
  lessonId: string,
  fileIds: readonly FileId[],
  onResolved?: (files: BinaryFiles, caching: boolean) => void,
) {
  const unconfirmed = new Set<FileId>();
  const opening = onResolved && fileIds.length > 0;
  const local = opening ? measurePhase("imageLocal") : undefined;
  const localFiles = await loadLocalCanvasFiles(lessonId, fileIds, unconfirmed).catch(() => ({} as BinaryFiles));
  local?.();
  const missingFileIds = fileIds.filter((fileId) => !localFiles[fileId] || unconfirmed.has(fileId));
  if (missingFileIds.length === 0) {
    onResolved?.(localFiles, false);
    return localFiles;
  }
  const fetched = opening ? measurePhase("imageArchive") : undefined;
  const fileArchiveFiles = await loadFileCanvasFiles(lessonId, missingFileIds).catch(error => {
    if (missingFileIds.every(id => localFiles[id])) return {} as BinaryFiles;
    fetched?.();
    throw error;
  });
  fetched?.();
  const files = { ...localFiles, ...fileArchiveFiles };
  const loadedFiles = Object.values(fileArchiveFiles);
  // Only preview the resolved originals. Cache completion still gates opening.
  onResolved?.(files, loadedFiles.length > 0);
  if (loadedFiles.length > 0) {
    const cached = opening ? measurePhase("imageCache") : undefined;
    await saveLocalCanvasFiles(lessonId, loadedFiles, true).catch(error => console.warn("Archivmaterial geladen; Cache nicht verfügbar.", error));
    cached?.();
  }
  return files;
}

export async function saveCanvasFiles(lessonId: string, files: readonly BinaryFileData[]) {
  // Keep new image bytes through a reload during upload without replacing an earlier original.
  await saveLocalCanvasFiles(lessonId, files, false).catch(error => console.warn("Materialcache nicht verfügbar.", error));
  try {
    await saveFileCanvasFiles(lessonId, files);
  } catch (error) {
    if (error instanceof CanvasAssetConflict) {
      // Only the archive may decide which bytes remain current after an ID collision.
      try {
        const db = await openDatabase();
        const transaction = db.transaction(assetStore, "readwrite");
        const done = transactionDone(transaction);
        for (const id of error.fileIds) transaction.objectStore(assetStore).delete([lessonId, id]);
        await done;
        const originals = await loadFileCanvasFiles(lessonId, error.fileIds);
        await saveLocalCanvasFiles(lessonId, Object.values(originals), true);
      } catch (cacheError) { console.warn("Originalbild konnte nicht im Cache aktualisiert werden.", cacheError); }
    }
    throw error;
  }
  await saveLocalCanvasFiles(lessonId, files, true).catch(error => console.warn("Archivmaterial gespeichert; Cache nicht verfügbar.", error));
}

export async function clearCanvasFiles(lessonId: string) {
  await archiveFileCanvasFiles(lessonId);
  try {
    const database = await openDatabase();
    const transaction = database.transaction([legacyAssetStore, assetStore], "readwrite");
    const done = transactionDone(transaction);
    transaction.objectStore(legacyAssetStore).delete(lessonId);
    const request = transaction.objectStore(assetStore).index(assetLessonIndex).openCursor(IDBKeyRange.only(lessonId));
    request.addEventListener("success", () => {
      const cursor = request.result;
      if (!cursor) return;
      cursor.delete(); cursor.continue();
    });
    await done;
  } catch (error) { console.warn("Archivmaterial entfernt; Canvascache nicht verfügbar.", error); }
}

async function localSnapshotLessonIds() {
  const database = await openDatabase();
  const transaction = database.transaction(snapshotStore, "readonly");
  const keys = await requestResult(transaction.objectStore(snapshotStore).getAllKeys());
  return keys.filter((key): key is string => typeof key === "string");
}

export async function syncLocalCanvasStateToFileArchive() {
  const lessonIds = await localSnapshotLessonIds();
  let savedSnapshots = 0;
  let savedAssets = 0;
  for (const lessonId of lessonIds) {
    const snapshot = await loadLocalCanvasSnapshot(lessonId);
    if (!snapshot) continue;
    const fileIds = [...new Set(snapshot.elements.flatMap(referencedImageFileIds))];
    const files = await loadCanvasFiles(lessonId, fileIds);
    const assetFiles = Object.values(files);
    if (assetFiles.length > 0) {
      await saveFileCanvasFiles(lessonId, assetFiles);
      savedAssets += assetFiles.length;
    }
    await saveFileCanvasSnapshot(lessonId, snapshot);
    savedSnapshots += 1;
  }
  return { savedSnapshots, savedAssets };
}

export type CopiedMaterialReference = { archiveMaterialPath: string; lessonId: string };

export async function stageLessonMaterialCopy(sourceLessonId: string, target: TestLesson) {
  const response = await fetch(`/api/archive/lessons/${encodeURIComponent(sourceLessonId)}/materials/copy`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: target.id, subjectId: target.subjectId, seriesId: target.seriesId }),
  });
  const result = await response.json() as { sourceArchivePath: string | null; targetArchivePath: string; paths: string[]; error?: string };
  if (!response.ok) throw new Error(result.error ?? "Material konnte nicht kopiert werden.");
  const { sourceArchivePath, targetArchivePath, paths } = result;
  const copiedPaths = new Map<string, CopiedMaterialReference>();
  if (sourceArchivePath) {
    for (const path of paths) {
      copiedPaths.set(`${sourceArchivePath}/${path}`, { archiveMaterialPath: `${targetArchivePath}/${path}`, lessonId: target.id });
    }
  }
  return { sourceArchivePath, copiedPaths };
}

export async function discardStagedLessonMaterialCopy(lessonId: string) {
  const response = await fetch(`/api/archive/lessons/${encodeURIComponent(lessonId)}/materials/copy`, { method: "DELETE" });
  if (!response.ok) throw new Error("Vorbereitete Materialkopie konnte nicht bereinigt werden.");
}

export async function copyCanvasLessonState(
  sourceLessonId: string, targetLessonId: string, copiedPaths: ReadonlyMap<string, CopiedMaterialReference> = new Map(),
  copiedMaterialRoots: readonly string[] = [],
) {
  const snapshot = await loadCanvasSnapshot(sourceLessonId);
  if (!snapshot) return;
  const elements = copiedPaths.size || copiedMaterialRoots.length ? snapshot.elements.map(element => {
    const data = element.customData;
    if (typeof data?.archiveMaterialPath !== "string") return element;
    const sourcePath = data.archiveMaterialPath;
    const copied = copiedPaths.get(sourcePath);
    if (!copied) {
      if (copiedMaterialRoots.some(root => sourcePath.startsWith(`${root}/`))) {
        throw new Error("Die Stunde konnte nicht vollständig kopiert werden. Die Materialquelle war beim Kopieren nicht verfügbar.");
      }
      return element;
    }
    return { ...element, customData: {
      ...data, archiveMaterialPath: copied.archiveMaterialPath,
      ...(typeof data.sourceLessonId === "string" ? { sourceLessonId: copied.lessonId } : {}),
    } };
  }) : snapshot.elements;
  const fileIds = [...new Set(elements.flatMap(referencedImageFileIds))];
  const files = await loadCanvasFiles(sourceLessonId, fileIds);
  if (fileIds.some(id => !files[id])) throw new Error("Die Stunde konnte nicht vollständig kopiert werden. Bilddaten fehlen.");
  await saveCanvasFiles(targetLessonId, Object.values(files));
  await saveCanvasSnapshot(targetLessonId, { ...snapshot, elements });
  await flushFileCanvasSnapshot(targetLessonId);
}
