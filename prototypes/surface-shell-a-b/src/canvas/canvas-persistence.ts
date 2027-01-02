import { measurePhase } from "../desktop-performance.ts";
import { archiveKey } from "../archive-session.ts";
import type { AppState, BinaryFileData, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { FileId, OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import {
  CanvasAssetConflict,
  canvasArchiveSession,
  archiveFileCanvasFiles,
  archiveFileCanvasSnapshot,
  loadFileCanvasFiles,
  loadFileCanvasSnapshotWithEncoding,
  beginBoardRead,
  fileCanvasSaveStatus,
  prepareCanvasScene,
  queuePreparedCanvasScene,
  queueConfirmedView,
  encodeSnapshot,
  readBoardForCopy,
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

const databaseName = archiveKey("tafelraum-surface-lab");
const databaseVersion = 4;
const snapshotStore = "canvas-snapshots";
const statusStore = "canvas-snapshot-status";
const snapshotStores = [snapshotStore, statusStore];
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
type SnapshotStatus = Omit<LocalSnapshotRecord, "snapshot">;

function decodeRecord(value: unknown, status?: SnapshotStatus): LocalSnapshotRecord | null {
  if (value === undefined && status === undefined) return null;
  const invalid = () => new Error("Lokaler Tafelentwurf unvollständig oder beschädigt. Öffnen zum Schutz des Entwurfs gestoppt.");
  if ((typeof value === "string") !== (status !== undefined)) throw invalid();
  let record: LocalSnapshotRecord;
  if (typeof value === "string" && status) {
    try { record = { ...status, snapshot: JSON.parse(value) }; }
    catch { throw invalid(); }
  } else {
    if (!value || typeof value !== "object") throw invalid();
    // Raw legacy boards have no acknowledgement. Ask before discarding them.
    record = "snapshot" in value ? value as LocalSnapshotRecord
      : { snapshot: value as StoredCanvasSnapshot, pending: true, sequence: "legacy" };
  }
  if (typeof record.pending !== "boolean" || typeof record.sequence !== "string"
    || record.snapshot?.schemaVersion !== 1 || !Array.isArray(record.snapshot.elements)
    || !record.snapshot.viewport) throw invalid();
  return record;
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
      if (!request.result.objectStoreNames.contains(statusStore)) {
        // Leave v3 drafts untouched until the next successful board write.
        request.result.createObjectStore(statusStore);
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

async function readSnapshot(transaction: IDBTransaction, lessonId: string) {
  const [body, status] = await Promise.all([
    requestResult(transaction.objectStore(snapshotStore).get(lessonId)),
    requestResult(transaction.objectStore(statusStore).get(lessonId)),
  ]);
  return decodeRecord(body, status);
}

async function localRecord(lessonId: string, allowUnavailable = false) {
  const database = await openDatabase().catch(error => {
    if (allowUnavailable) return null;
    throw error;
  });
  // An unavailable browser cache permits archive-only operation. A failed
  // read of an existing draft must never look like an empty cache.
  if (!database) return null;
  return readSnapshot(database.transaction(snapshotStores), lessonId);
}

// Only await requests on this transaction. Abort even on a synchronous
// failure of the second put/delete so neither half can commit alone.
async function writeSnapshot(change: (transaction: IDBTransaction) => void | Promise<void>) {
  const database = await openDatabase();
  const transaction = database.transaction(snapshotStores, "readwrite");
  const done = transactionDone(transaction);
  try {
    await change(transaction);
  } catch (error) {
    try { transaction.abort(); } catch { /* Already aborted by IndexedDB. */ }
    await done.catch(() => {});
    throw error;
  }
  await done;
}

function putSnapshot(transaction: IDBTransaction, lessonId: string, encoded: string, status: SnapshotStatus) {
  transaction.objectStore(snapshotStore).put(encoded, lessonId);
  transaction.objectStore(statusStore).put(status, lessonId);
}

// An inactive board can still have a scheduled or in-flight write after a switch.
// Flush only this session's queued writes. A recovery-only draft still blocks export.
export async function flushAndCheckForPendingDraft(lessonId: string) {
  await flushFileCanvasSnapshot(lessonId);
  return Boolean((await localRecord(lessonId))?.pending);
}

class LocalSnapshotChanged extends Error {}

// A stale read can lose a newer draft on the editor's next autosave even
// when opening itself writes nothing. Recheck just the small status row.
// For replacements use the write transaction so the check stays atomic.
async function checkOpening(lessonId: string, local: LocalSnapshotRecord | null, transaction?: IDBTransaction) {
  if (!transaction) {
    // localRecord already tried opening IndexedDB. Keep archive-only mode
    // when it was unavailable, but propagate a failed read of an open store.
    if (!databasePromise) return;
    transaction = (await databasePromise).transaction(statusStore);
  }
  // A legacy row has no separate status until its first v4 write.
  const status: SnapshotStatus | undefined = await requestResult(transaction.objectStore(statusStore).get(lessonId));
  if (status?.pending && (status.sequence !== local?.sequence || status.pending !== local.pending
    || status.baseRevision !== local.baseRevision)) {
    throw new LocalSnapshotChanged("Der lokale Tafelstand wurde zwischenzeitlich geändert. Bitte die Stunde erneut öffnen.");
  }
}

function deleteSnapshot(lessonId: string, local?: LocalSnapshotRecord) {
  return writeSnapshot(async transaction => {
    if (local) await checkOpening(lessonId, local, transaction);
    transaction.objectStore(snapshotStore).delete(lessonId);
    transaction.objectStore(statusStore).delete(lessonId);
  });
}

function confirmSnapshot(lessonId: string, sequence: string, revision: string, previous: string | null) {
  return writeSnapshot(async transaction => {
    const store = transaction.objectStore(statusStore);
    const current: SnapshotStatus | undefined = await requestResult(store.get(lessonId));
    if (!current?.pending) return;
    const matches = current.sequence === sequence;
    if (!matches && (current.baseRevision ?? null) !== previous) return;
    // An older acknowledgement advances the base of a newer draft only.
    store.put({ ...current, pending: !matches, preservePrevious: false, baseRevision: revision }, lessonId);
  });
}

// Start the read-only recovery lookup alongside the archive request. The
// mounted editor still decides whether to recover, adopt or reject the scene.
export function beginSnapshotRead(lessonId: string) {
  const local = localRecord(lessonId, true);
  // A speculative opening can be abandoned before the editor awaits it.
  void local.catch(() => {});
  return {board: beginBoardRead(lessonId), local};
}

export async function loadCanvasSnapshot(
  lessonId: string,
  resolveConflict?: ResolveCanvasRecovery,
  beforeAdoption?: Promise<void>,
  opening?: ReturnType<typeof beginSnapshotRead>, onDraft?: () => void,
) {
  const localRead = opening?.local ?? localRecord(lessonId, true);
  const board = await loadFileCanvasSnapshotWithEncoding(lessonId, undefined, Promise.all([localRead, beforeAdoption]), opening?.board);
  const fileSnapshot = board?.snapshot;
  const local = await localRead;
  const revision = fileCanvasRevision(lessonId);
  // Pending drafts include the camera. For a clean replica only the content
  // needs to match, even if the archive now has another viewport.
  const matchesFile = (cached: StoredCanvasSnapshot, viewport = cached.viewport) => board
    && (board.encoded ?? encodeSnapshot(board.snapshot)) === encodeSnapshot(cached, viewport);

  if (local?.pending) {
    // A lost acknowledgement is not a conflict.
    if (!matchesFile(local.snapshot)) {
      const conflict = revision !== undefined && revision !== local.baseRevision;
      if (conflict && !resolveConflict) throw new Error("Ein ungespeicherter Entwurf und eine andere Archivfassung liegen vor. Bitte die Stunde öffnen und eine Fassung auswählen.");
      const choice = conflict ? await resolveConflict!() : "draft";
      if (choice === "draft") {
        // Stage cached image bytes before any recovered board can be committed.
        const ids = [...new Set(local.snapshot.elements.flatMap(referencedImageFileIds))];
        const files = await loadCanvasFiles(lessonId, ids);
        await checkOpening(lessonId, local);
        if (revision === undefined && local.baseRevision !== undefined) restoreFileCanvasRevision(lessonId, local.baseRevision);
        if (conflict || local.preservePrevious) recoveryWrites.add(lessonId);
        stageFileCanvasFiles(lessonId, Object.values(files));
        onDraft?.();
        return local.snapshot;
      }
      if (!fileSnapshot) {
        await deleteSnapshot(lessonId, local);
        return null;
      }
    }
  }
  if (fileSnapshot) {
    // Removed materials can change the GET projection even at the same revision.
    if (local && !local.pending && local.baseRevision === revision
        && matchesFile(local.snapshot, fileSnapshot.viewport)) {
      await checkOpening(lessonId, local);
      return fileSnapshot;
    }
    await writeSnapshot(async transaction => {
      await checkOpening(lessonId, local, transaction);
      putSnapshot(transaction, lessonId, encodeSnapshot(fileSnapshot), {
        baseRevision: revision, pending: false, sequence: crypto.randomUUID(),
      });
    }).catch(error => {
      if (error instanceof LocalSnapshotChanged) throw error;
      console.warn("Archiv geladen; Canvascache nicht verfügbar.", error);
    });
    return fileSnapshot;
  }
  // An authoritative reset is different from an unreachable archive. A
  // confirmed cache must not resurrect a board which the archive removed.
  await checkOpening(lessonId, local);
  if (revision === null) return null;
  return local?.snapshot ?? null;
}

async function cachePendingSnapshot(lessonId: string, encoded: string, sequence: string, initial = false) {
  let unchanged = false;
  await writeSnapshot(async transaction => {
    let current: SnapshotStatus | undefined = await requestResult(transaction.objectStore(statusStore).get(lessonId));
    const preservePrevious = recoveryWrites.has(lessonId);
    // Only legacy records and the initial equality check need the body.
    if (!current || (initial && !current.pending && !preservePrevious)) {
      const body = await requestResult(transaction.objectStore(snapshotStore).get(lessonId));
      const record = decodeRecord(body, current);
      current = record ?? undefined;
      if (initial && record && !record.pending && !preservePrevious && record.baseRevision
        && record.baseRevision === fileCanvasRevision(lessonId) && !fileCanvasSaveStatus(lessonId).pending
        && (typeof body === "string" ? body : encodeSnapshot(record.snapshot)) === encoded) {
        unchanged = true;
        return;
      }
    }
    putSnapshot(transaction, lessonId, encoded, { sequence, pending: true, preservePrevious,
      baseRevision: current?.pending && !preservePrevious ? current.baseRevision : fileCanvasRevision(lessonId) });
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
  let scene: ReturnType<typeof prepareCanvasScene>;
  try {
    scene = prepareCanvasScene(snapshot);
  } catch (error) {
    // Serialization is shared by both destinations. No fallback can
    // persist a board which could not be encoded.
    reportCanvasSaveFailure(lessonId, error);
    throw error;
  }
  let cached = true;
  try {
    if (await cachePendingSnapshot(lessonId, scene.bytes, sequence, initial)) return;
  } catch { cached = false; }
  queuePreparedCanvasScene(lessonId, scene, {
    preservePrevious: recoveryWrites.has(lessonId),
    confirmed: async (revision, previous) => {
      recoveryWrites.delete(lessonId);
      // If the local write failed, the cache may still contain an older
      // draft. Never rebase it onto the successful archive fallback.
      if (cached) await confirmSnapshot(lessonId, sequence, revision, previous);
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
  await cachePendingSnapshot(lessonId, encodeSnapshot({
    ...snapshot, elements: withoutTemporaryEraserState(snapshot.elements),
  }), crypto.randomUUID());
}

export async function clearCanvasSnapshot(lessonId: string) {
  await archiveFileCanvasSnapshot(lessonId);
  recoveryWrites.delete(lessonId);
  try {
    await deleteSnapshot(lessonId);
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
    const snapshot = (await localRecord(lessonId))?.snapshot;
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
  if (await flushAndCheckForPendingDraft(sourceLessonId))
    throw new Error("Bitte die Stunde vor dem Kopieren öffnen und speichern.");
  const snapshot = await readBoardForCopy(sourceLessonId);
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
