import { preparedAssets } from "./canvas/neighbor-images.ts";
import type { CatalogEdits } from "../catalog-hierarchy.mjs";
import { t } from "./i18n/translate.ts";
import type { BinaryFileData, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { FileId } from "@excalidraw/excalidraw/element/types";
import type { StoredCanvasSnapshot } from "./canvas/canvas-persistence";
import type { ArchiveClassDefinition, LocalLessonCatalog } from "./lesson-catalog";

export type ArchiveFileState = "checking" | "saving" | "saved" | "browser-only" | "error";

type ArchiveDocument = {
  format: "tafelraum-unterrichtsarchiv";
  schemaVersion: 1;
  classes: ArchiveClassDefinition[];
  catalog: LocalLessonCatalog;
};

const listeners = new Set<(state: ArchiveFileState) => void>();
type SnapshotWriteOptions = { confirmed?: (revision: string, previous: string | null) => Promise<void>; preservePrevious?: boolean };
type PendingSnapshot = (
  | { viewBase: string; viewport: StoredCanvasSnapshot["viewport"] }
  | { viewBase?: never; scene: PreparedScene }
) & {
  confirmed?: SnapshotWriteOptions["confirmed"];
  recovery?: { confirmed: boolean };
  write?: Promise<void>;
};
// Autosave and explicit flush construct the same top-level keys in different
// orders. Keep one stable encoding for the actual PUT and later comparisons.
export function encodeSnapshot(snapshot: StoredCanvasSnapshot, viewport = snapshot.viewport) {
  const {schemaVersion, clips, interactiveHtmlStates, elements, ...rest} = snapshot;
  return JSON.stringify({schemaVersion, clips, interactiveHtmlStates, elements, ...rest, viewport});
}

// Capture the document and its comparison data together, before any async
// work. Native transforms can change the editor's elements in place.
export function prepareCanvasScene(snapshot: StoredCanvasSnapshot) {
  return {
    bytes: encodeSnapshot(snapshot),
    versions: snapshot.elements.map(element => element.version),
    originalView: structuredClone(snapshot.viewport),
    viewport: JSON.stringify(snapshot.viewport),
  };
}
type PreparedScene = Readonly<ReturnType<typeof prepareCanvasScene>>;
type ConfirmedScene = PreparedScene & { lessonId: string; revision: string };
let confirmedScene: ConfirmedScene | undefined;

function matchesScene(base: ConfirmedScene, snapshot: StoredCanvasSnapshot) {
  // Versions are only a cheap rejection. Check every persisted field before
  // skipping a content write, even for in-place edits with matching versions.
  return base.versions.length === snapshot.elements.length
    && base.versions.every((version, i) => version === snapshot.elements[i].version)
    && base.bytes === encodeSnapshot(snapshot, base.originalView);
}

const pendingSnapshots = new Map<string, PendingSnapshot>();
const canvasFailures = new Map<string, Error>();
export class CatalogDeletionRejected extends Error {
  readonly rejected = new Set<string>();
  readonly catalog?: LocalLessonCatalog;
  constructor(message: string, catalog?: LocalLessonCatalog) {
    super(message);
    this.catalog = catalog;
  }
}
export class CanvasRevisionConflict extends Error {}
export class CanvasAssetConflict extends Error {
  readonly fileIds: FileId[];
  constructor(message: string, fileIds: FileId[]) {
    super(message);
    this.fileIds = fileIds;
  }
}
export const hasCanvasRevisionConflict = (lessonId: string) => canvasFailures.get(lessonId) instanceof CanvasRevisionConflict;
const snapshotTimers = new Map<string, number>();
const archiveSessions = new Map<string, string>();
export const canvasArchiveSession = (lessonId: string) => archiveSessions.get(lessonId);
const boardRevisions = new Map<string, string | null>();
const canvasSaveQueues = new Map<string, Promise<void>>();
// Session-local retry state; IndexedDB remains the existing durable browser cache.
const pendingCanvasFiles = new Map<string, Map<FileId, BinaryFileData>>();
const canvasFileSaveQueues = new Map<string, Promise<void>>();
const canvasFileFailures = new Map<string, "browser-only" | "error">();
let archiveFileState: ArchiveFileState = "checking";
let activeWrites = 0;
let catalogSaveQueue: Promise<LocalLessonCatalog | null> = Promise.resolve(null);

function setArchiveFileState(state: ArchiveFileState) {
  // A successful unrelated request cannot confirm an outstanding asset upload.
  if (canvasFailures.size || [...canvasFileFailures.values()].includes("error")) state = "error";
  else if (canvasFileFailures.size > 0) state = "browser-only";
  else if (state === "saved" && (activeWrites > 0 || pendingSnapshots.size > 0 || pendingCanvasFiles.size > 0 || canvasFileSaveQueues.size > 0)) state = "saving";
  archiveFileState = state;
  for (const listener of listeners) listener(state);
}

function beginWrite() {
  activeWrites += 1;
  setArchiveFileState("saving");
}

function finishWrite() {
  activeWrites = Math.max(0, activeWrites - 1);
  if (activeWrites === 0) setArchiveFileState(pendingSnapshots.size === 0 ? "saved" : "saving");
}

function failRequest() {
  activeWrites = Math.max(0, activeWrites - 1);
  setArchiveFileState("error");
}

async function archiveRequest<T>(path: string, init?: RequestInit, missingIsNull = false): Promise<T | null> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(15000),
      headers: init?.body ? { "Content-Type": "application/json", ...init.headers } : init?.headers,
    });
  } catch {
    setArchiveFileState("browser-only");
    return null;
  }
  if (missingIsNull && response.status === 404) return null;
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string; code?: string; fileIds?: FileId[]; catalog?: LocalLessonCatalog } | null;
    const message = body?.error ?? t("Archivzugriff fehlgeschlagen ({0}).", response.status);
    if (response.status === 409 && body?.code === "last_visible_lesson")
      throw new CatalogDeletionRejected(message, body.catalog);
    if (response.status === 409 && body?.code === "board_revision_conflict") throw new CanvasRevisionConflict(message);
    if (response.status === 409 && body?.code === "asset_content_conflict" && Array.isArray(body.fileIds)
        && body.fileIds.length && body.fileIds.every(id => typeof id === "string")) {
      throw new CanvasAssetConflict(message, body.fileIds);
    }
    throw new Error(message);
  }
  return await response.json() as T;
}

async function writeArchiveRequest<T>(path: string, init: RequestInit): Promise<T | null> {
  beginWrite();
  try {
    const result = await archiveRequest<T>(path, init);
    if (result === null) {
      activeWrites = Math.max(0, activeWrites - 1);
      return null;
    }
    finishWrite();
    return result;
  } catch (error) {
    failRequest();
    throw error;
  }
}

export function fileCanvasSaveStatus(lessonId: string) {
  return {archiveRevision:boardRevisions.get(lessonId) ?? null,state:archiveFileState,
    pending:pendingSnapshots.has(lessonId) || canvasSaveQueues.has(lessonId)
      || pendingCanvasFiles.has(lessonId) || canvasFileSaveQueues.has(lessonId)};
}

export const fileCanvasRevision = (lessonId: string) => boardRevisions.get(lessonId);
export type BoardRevisionChange = { previous: string; revision: string };
export function acceptMaterialCleanupRevision(lessonId: string, change: BoardRevisionChange) {
  if (boardRevisions.get(lessonId) === change.previous) boardRevisions.set(lessonId, change.revision);
}

export function restoreFileCanvasRevision(lessonId: string, revision: string | null) {
  if (!boardRevisions.has(lessonId)) boardRevisions.set(lessonId, revision);
}

export async function waitForCatalogWrites() {
  let pending;
  do {
    pending = catalogSaveQueue;
    await pending;
  } while (pending !== catalogSaveQueue);
}

export async function flushArchiveWrites() {
  await waitForCatalogWrites();
  for (const lessonId of new Set([...pendingSnapshots.keys(), ...canvasSaveQueues.keys(), ...pendingCanvasFiles.keys(), ...canvasFileSaveQueues.keys()])) {
    await flushFileCanvasSnapshot(lessonId);
  }
  if (canvasFailures.size || canvasFileFailures.size || archiveFileState === "error" || archiveFileState === "browser-only") {
    throw new Error("Änderungen sind noch nicht im Archiv gespeichert.");
  }
}

export function reportCanvasSaveFailure(lessonId: string, error: unknown) {
  canvasFailures.set(lessonId, error instanceof Error ? error : new Error("Canvas konnte nicht gespeichert werden."));
  setArchiveFileState("error");
}

export function stageFileCanvasFiles(lessonId: string, files: readonly BinaryFileData[]) {
  if (!files.length) return;
  const pending = pendingCanvasFiles.get(lessonId) ?? new Map<FileId, BinaryFileData>();
  for (const file of files) pending.set(file.id, file);
  pendingCanvasFiles.set(lessonId, pending);
}

export function subscribeArchiveFileState(listener: (state: ArchiveFileState) => void) {
  listeners.add(listener);
  listener(archiveFileState);
  return () => {
    listeners.delete(listener);
  };
}

export async function loadFileArchiveCatalog() {
  try {
    const archive = await archiveRequest<ArchiveDocument>("/api/archive");
    if (archive) setArchiveFileState("saved");
    return archive?.catalog ?? null;
  } catch (error) {
    setArchiveFileState("error");
    console.error("Unterrichtsarchiv konnte nicht gelesen werden.", error);
    return null;
  }
}

export async function loadFileArchiveProfile() {
  try {
    const archive = await archiveRequest<ArchiveDocument>("/api/archive");
    if (archive) setArchiveFileState("saved");
    return archive ? { classes: archive.classes ?? [], catalog: archive.catalog } : null;
  } catch (error) {
    setArchiveFileState("error");
    console.error("Unterrichtsarchiv konnte nicht gelesen werden.", error);
    return null;
  }
}

// A queued save inherits only edits that are still unconfirmed when it starts.
let outstanding: CatalogEdits = {};
export function saveFileArchiveCatalog(
  catalog: LocalLessonCatalog, changes: CatalogEdits,
  onDispatch?: (edits: CatalogEdits) => void, verify = false,
) {
  const save = async () => {
    outstanding = { ...outstanding, ...changes };
    onDispatch?.(outstanding);
    const trashChanges = Object.keys(outstanding).filter(key => key.startsWith("trash:")).map(key => key.slice(6));
    const writeId = verify ? crypto.randomUUID() : undefined;
    let confirmed: LocalLessonCatalog | undefined;
    try {
      const archive = await writeArchiveRequest<ArchiveDocument>("/api/archive", {
        method: "PUT",
        body: JSON.stringify({ catalog, trashChanges, edits: outstanding, writeId }),
      });
      confirmed = archive?.catalog;
    } catch (error) {
      if (error instanceof CatalogDeletionRejected) {
        // A definitive refusal is never a retryable network failure.
        for (const key of Object.keys(outstanding)) {
          if (key.startsWith("trash:") && outstanding[key] === "delete") {
            error.rejected.add(key);
            delete outstanding[key];
          }
        }
        throw error;
      }
      if (!writeId) throw error;
    }
    // Existing lesson IDs cannot prove that a later rename or deletion committed.
    if (!confirmed && writeId) {
      const receipt = await archiveRequest<{confirmed:boolean;catalog:LocalLessonCatalog}>("/api/archive", {
        headers: {"X-Tafelraum-Write":writeId}, cache:"no-store",
      });
      if (receipt?.confirmed) {
        confirmed = receipt.catalog;
        setArchiveFileState("saved");
      }
    }
    if (confirmed) outstanding = {};
    return confirmed ?? null;
  };
  const result = catalogSaveQueue.then(save, save);
  catalogSaveQueue = result.catch(() => null);
  return result;
}

// Copying must not adopt a newer revision in the active editor.
export async function readBoardForCopy(lessonId: string) {
  const response = await fetchBoard(lessonId);
  if (response?.status === 404) return null;
  if (!response?.ok || !response.headers.get("ETag")) throw new Error(t("Tafelbild konnte nicht gelesen werden."));
  const snapshot = await response.json() as StoredCanvasSnapshot;
  if (!Array.isArray(snapshot?.elements)) throw new Error(t("Tafelbild konnte nicht gelesen werden."));
  return snapshot;
}

async function fetchBoard(lessonId: string): Promise<Response | null> {
  return fetch(`/api/archive/lessons/${encodeURIComponent(lessonId)}/board`, { signal: AbortSignal.timeout(15000) });
}

// Hand the transport to the next mounted editor once. Only loadFileCanvasSnapshotWithEncoding
// may adopt its revision, after local recovery and removal checks have succeeded.
export function beginBoardRead(lessonId: string) {
  const revision = boardRevisions.get(lessonId);
  let request: ReturnType<typeof fetchBoard> | undefined = fetchBoard(lessonId).catch(() => null);
  return {
    take(target: string) {
      const current = request;
      request = undefined;
      return target === lessonId && boardRevisions.get(target) === revision ? current : undefined;
    },
  };
}

export type OpeningBoard = ReturnType<typeof beginBoardRead>;

export async function loadFileCanvasSnapshot(...args: Parameters<typeof loadFileCanvasSnapshotWithEncoding>) {
  return (await loadFileCanvasSnapshotWithEncoding(...args))?.snapshot ?? null;
}

// Keep the full encoding from this response only for the local cache check.
// A concurrent load may already have replaced the active confirmed scene.
export async function loadFileCanvasSnapshotWithEncoding(
  lessonId: string,
  expectedSnapshotForRevision?: StoredCanvasSnapshot,
  beforeAdoption?: Promise<unknown>,
  opening?: OpeningBoard,
): Promise<{snapshot: StoredCanvasSnapshot; encoded?: string} | null> {
  const baseRevision = boardRevisions.get(lessonId);
  const expectedJson = expectedSnapshotForRevision && encodeSnapshot(expectedSnapshotForRevision);
  // Overlap transport with startup checks. A failed check must not change the
  // revision, trigger recovery or turn into an offline fallback.
  const prepared = opening?.take(lessonId);
  const [response] = await Promise.all([
    prepared ?? fetchBoard(lessonId).catch(() => null),
    beforeAdoption,
  ]);
  // A concurrent cleanup or save can invalidate even a prepared 404.
  if (prepared && boardRevisions.get(lessonId) !== baseRevision) {
    return loadFileCanvasSnapshotWithEncoding(lessonId, expectedSnapshotForRevision);
  }
  if (!response) {
    setArchiveFileState("browser-only");
    return null;
  }
  function adoptSession(response: Response) {
    const session = response.headers.get("X-Tafelraum-Archive-Session");
    if (session) archiveSessions.set(lessonId, session);
    else archiveSessions.delete(lessonId);
    return session;
  }
  if (response.status === 404) {
    if (expectedJson === undefined) {
      boardRevisions.set(lessonId, null);
      adoptSession(response);
    }
    return null;
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error ?? t("Archivzugriff fehlgeschlagen ({0}).", response.status));
  }
  const revision = response.headers.get("ETag");
  if (!revision) throw new Error("Archivzugriff fehlgeschlagen: Canvasrevision fehlt.");
  const snapshot = await response.json() as StoredCanvasSnapshot;
  if (prepared && boardRevisions.get(lessonId) !== baseRevision) {
    return loadFileCanvasSnapshotWithEncoding(lessonId, expectedSnapshotForRevision);
  }
  // A refresh that leaves the live scene open may only adopt the expected board.
  if (expectedJson === undefined
      || (boardRevisions.get(lessonId) === baseRevision && encodeSnapshot(snapshot) === expectedJson)) {
    boardRevisions.set(lessonId, revision);
    if (adoptSession(response)) {
      confirmedScene = { lessonId, revision, ...prepareCanvasScene(snapshot) };
      return { snapshot, encoded: confirmedScene.bytes };
    }
  }
  return { snapshot };
}

async function writeFileCanvasSnapshot(lessonId: string, scene: PreparedScene, options: SnapshotWriteOptions) {
  await flushFileCanvasFiles(lessonId);
  const revision = boardRevisions.get(lessonId);
  const trackScene = archiveSessions.has(lessonId);
  const result = await writeArchiveRequest<{ saved: true; revision: string }>(
    `/api/archive/lessons/${encodeURIComponent(lessonId)}/board`,
    {
      method: "PUT",
      headers: { ...(revision ? { "If-Match": revision } : { "If-None-Match": "*" }), ...(options.preservePrevious ? { "X-Tafelraum-Recovery": "1" } : {}) },
      body: scene.bytes,
    },
  );
  if (!result) throw new Error("Canvas konnte nicht im lokalen Archiv gespeichert werden.");
  boardRevisions.set(lessonId, result.revision);
  if (trackScene) confirmedScene = { lessonId, revision: result.revision, ...scene };
  // The archive commit is canonical even when its cache acknowledgement fails.
  await options.confirmed?.(result.revision, revision ?? null).catch(error => console.warn("Canvascache konnte nicht bestätigt werden.", error));
  canvasFailures.delete(lessonId);
}

function enqueueFileCanvasWrite(lessonId: string, save: () => Promise<void>) {
  const previous = canvasSaveQueues.get(lessonId) ?? Promise.resolve();
  const result = previous.then(save);
  const settled = result.then(() => setArchiveFileState("saved"), error => reportCanvasSaveFailure(lessonId, error));
  canvasSaveQueues.set(lessonId, settled);
  void settled.finally(() => {
    if (canvasSaveQueues.get(lessonId) === settled) canvasSaveQueues.delete(lessonId);
  });
  return result;
}

export function saveFileCanvasSnapshot(lessonId: string, snapshot: StoredCanvasSnapshot, options: SnapshotWriteOptions = {}) {
  const scene = prepareCanvasScene(snapshot);
  return enqueueFileCanvasWrite(lessonId, () => writeFileCanvasSnapshot(lessonId, scene, options));
}

// Never let a small confirmation supersede a queued edit or recovery.
export function queueConfirmedView(lessonId: string, snapshot: StoredCanvasSnapshot, initial: boolean) {
  const base = confirmedScene;
  const pending = pendingSnapshots.get(lessonId);
  if (!archiveSessions.has(lessonId) || !base || base.lessonId !== lessonId || base.revision !== boardRevisions.get(lessonId)
      || (pending && !pending.viewBase) || (canvasFailures.has(lessonId) && !pending?.viewBase)
      || (canvasSaveQueues.has(lessonId) && !pending?.viewBase)
      || pendingCanvasFiles.has(lessonId) || canvasFileSaveQueues.has(lessonId)
      || !matchesScene(base, snapshot)) return false;
  if (!initial || pending || base.viewport !== JSON.stringify(snapshot.viewport)) {
    scheduleSnapshot(lessonId, { viewport: structuredClone(snapshot.viewport), viewBase: base.revision });
  }
  return true;
}

async function writeView(lessonId: string, revision: string, view: StoredCanvasSnapshot["viewport"]) {
  const base = confirmedScene;
  const viewport = JSON.stringify(view);
  const verifyOnly = base?.lessonId === lessonId && base.revision === revision && base.viewport === viewport;
  const result = await writeArchiveRequest<{saved: true; revision: string}>(
    `/api/archive/lessons/${encodeURIComponent(lessonId)}/board`, {
      method: "POST", headers: { "If-Match": revision },
      body: JSON.stringify(verifyOnly ? {} : { viewport: view }),
    });
  if (!result?.saved || result.revision !== revision) throw new Error("Tafelausschnitt konnte nicht bestätigt werden.");
  if (base?.lessonId === lessonId && base.revision === revision && confirmedScene === base) {
    confirmedScene = { ...base, viewport };
  }
  canvasFailures.delete(lessonId);
}

export function queueFileCanvasSnapshot(lessonId: string, snapshot: StoredCanvasSnapshot, options: SnapshotWriteOptions = {}) {
  queuePreparedCanvasScene(lessonId, prepareCanvasScene(snapshot), options);
}

export function queuePreparedCanvasScene(lessonId: string, scene: PreparedScene, options: SnapshotWriteOptions = {}) {
  // Successors must protect the same archive version until a write confirms it.
  let recovery = pendingSnapshots.get(lessonId)?.recovery;
  if (recovery?.confirmed) recovery = undefined;
  if (options.preservePrevious) recovery ??= { confirmed: false };
  scheduleSnapshot(lessonId, { scene, confirmed: options.confirmed, recovery });
}

function scheduleSnapshot(lessonId: string, pending: PendingSnapshot) {
  pendingSnapshots.set(lessonId, pending);
  setArchiveFileState("saving");
  const currentTimer = snapshotTimers.get(lessonId);
  if (currentTimer !== undefined) window.clearTimeout(currentTimer);
  snapshotTimers.set(lessonId, window.setTimeout(() => {
    snapshotTimers.delete(lessonId);
    void flushFileCanvasSnapshot(lessonId).catch((error: unknown) => {
      console.error("Canvasstand konnte nicht im Unterrichtsarchiv gespeichert werden.", error);
    });
  }, 800));
}

export async function flushFileCanvasSnapshot(lessonId: string) {
  const currentTimer = snapshotTimers.get(lessonId);
  if (currentTimer !== undefined) window.clearTimeout(currentTimer);
  snapshotTimers.delete(lessonId);
  const pending = pendingSnapshots.get(lessonId);
  if (!pending) {
    await canvasSaveQueues.get(lessonId); await flushFileCanvasFiles(lessonId);
    if (canvasFailures.has(lessonId)) throw canvasFailures.get(lessonId);
    return;
  }
  // Keep the latest accepted snapshot visible even after its write has started.
  pending.write ??= enqueueFileCanvasWrite(lessonId, async () => {
    try {
      if (pending.viewBase !== undefined) await writeView(lessonId, pending.viewBase, pending.viewport);
      else await writeFileCanvasSnapshot(lessonId, pending.scene, {
        confirmed: pending.confirmed,
        preservePrevious: pending.recovery?.confirmed === false,
      });
      if (pending.recovery) pending.recovery.confirmed = true;
      if (pendingSnapshots.get(lessonId) === pending) pendingSnapshots.delete(lessonId);
    } finally {
      // On failure the latest entry remains available for a later retry.
      pending.write = undefined;
    }
  });
  await pending.write;
}

export async function archiveFileCanvasSnapshot(lessonId: string) {
  await canvasSaveQueues.get(lessonId);
  pendingSnapshots.delete(lessonId);
  const currentTimer = snapshotTimers.get(lessonId);
  if (currentTimer !== undefined) window.clearTimeout(currentTimer);
  snapshotTimers.delete(lessonId);
  const revision = boardRevisions.get(lessonId);
  const result = await writeArchiveRequest(`/api/archive/lessons/${encodeURIComponent(lessonId)}/board`, {
    method: "DELETE",
    headers: revision ? { "If-Match": revision } : undefined,
  });
  if (!result) throw new Error("Canvasstand konnte nicht archiviert werden.");
  boardRevisions.set(lessonId, null);
  canvasFailures.delete(lessonId);
  setArchiveFileState("saved");
}

export async function loadFileCanvasFiles(lessonId: string, fileIds: readonly FileId[]) {
  if (fileIds.length === 0) return {};
  const prepared = preparedAssets(lessonId, fileIds);
  const response = await archiveRequest<{ files: BinaryFileData[] }>(
    `/api/archive/lessons/${encodeURIComponent(lessonId)}/assets`,
    { method: "POST", body: JSON.stringify({ fileIds, prepared: prepared?.versions }) },
  );
  const files: BinaryFiles = {};
  for (const file of response?.files ?? []) {
    prepared?.restore(file);
    files[file.id] = file;
  }
  return files;
}

export async function saveFileCanvasFiles(lessonId: string, files: readonly BinaryFileData[]) {
  if (files.length === 0) return;
  await queueCanvasFileWrite(lessonId, async () => {
    // Retry the original batch separately; merging imports could exceed the API body limit.
    try {
      await writePendingCanvasFiles(lessonId);
    } catch (error) {
      // The earlier import already reported failure. A terminal conflict must not block this new import.
      if (!(error instanceof CanvasAssetConflict)) throw error;
      console.warn(error.message);
    }
    // Register this batch in queue order, including relative to an asset reset.
    const pending = pendingCanvasFiles.get(lessonId) ?? new Map<FileId, BinaryFileData>();
    for (const file of files) pending.set(file.id, file);
    pendingCanvasFiles.set(lessonId, pending);
    await writePendingCanvasFiles(lessonId);
  });
}

function queueCanvasFileWrite(lessonId: string, write: () => Promise<void>) {
  const previous = canvasFileSaveQueues.get(lessonId) ?? Promise.resolve();
  const result = previous.then(write, write);
  let succeeded = false;
  const settled = result.then(() => { succeeded = true; }, error => {
    succeeded = error instanceof CanvasAssetConflict && !pendingCanvasFiles.has(lessonId);
  });
  canvasFileSaveQueues.set(lessonId, settled);
  void settled.finally(() => {
    if (canvasFileSaveQueues.get(lessonId) !== settled) return;
    canvasFileSaveQueues.delete(lessonId);
    if (succeeded) setArchiveFileState(canvasSaveQueues.size > 0 ? "saving" : "saved");
  });
  return result;
}

function confirmCanvasFiles(lessonId: string, files: readonly BinaryFileData[]) {
  const pending = pendingCanvasFiles.get(lessonId);
  for (const file of files) {
    // An older acknowledgement must not discard bytes queued during its request.
    if (pending?.get(file.id) === file) pending.delete(file.id);
  }
  if (!pending?.size) {
    pendingCanvasFiles.delete(lessonId);
    canvasFileFailures.delete(lessonId);
  }
}

function flushFileCanvasFiles(lessonId: string) {
  if (!pendingCanvasFiles.has(lessonId) && !canvasFileSaveQueues.has(lessonId)) return Promise.resolve();
  return queueCanvasFileWrite(lessonId, () => writePendingCanvasFiles(lessonId));
}

async function writePendingCanvasFiles(lessonId: string) {
  const files = [...(pendingCanvasFiles.get(lessonId)?.values() ?? [])];
  if (files.length === 0) return;
  const conflicts: CanvasAssetConflict[] = [];
  let failureState: "browser-only" | "error" = "error";
  try {
    // Keep multi-page imports responsive. Serialize only the next small batch,
    // letting fetch stream large JSON bodies from Blob parts. One large file
    // stays intact, as before, under the server's 128 MiB request limit.
    const batchSize = 3 * 1024 * 1024;
    for (let index = 0; index < files.length;) {
      const start = index;
      let characters = 0;
      const parts: string[] = ['{"files":['];
      do {
        const json = JSON.stringify(files[index]);
        if (index > start && characters + json.length > batchSize) break;
        if (index > start) parts.push(",");
        parts.push(json);
        characters += json.length;
        index++;
      } while (index < files.length && characters + files[index].dataURL.length < batchSize);
      parts.push("]}");
      try {
        const result = await writeArchiveRequest(`/api/archive/lessons/${encodeURIComponent(lessonId)}/assets`, {
          method: "PUT", body: characters >= 1024 * 1024 ? new Blob(parts, {type:"application/json"}) : parts.join(""),
        });
        if (!result) {
          failureState = "browser-only";
          throw new Error("Material konnte nicht im lokalen Archiv gespeichert werden. Bitte erneut versuchen.");
        }
      } catch (error) {
        if (!(error instanceof CanvasAssetConflict)) throw error;
        // The archive preserved these alternatives in history and committed the other IDs.
        conflicts.push(error);
      }
      confirmCanvasFiles(lessonId, files.slice(start, index));
    }
  } catch (error) {
    canvasFileFailures.set(lessonId, failureState);
    setArchiveFileState(failureState);
    throw error;
  }
  if (conflicts.length) throw new CanvasAssetConflict(
    conflicts.map(error => error.message).join("\n"), conflicts.flatMap(error => error.fileIds),
  );
}

export async function archiveFileCanvasFiles(lessonId: string) {
  await queueCanvasFileWrite(lessonId, async () => {
    const files = [...(pendingCanvasFiles.get(lessonId)?.values() ?? [])];
    const result = await writeArchiveRequest(`/api/archive/lessons/${encodeURIComponent(lessonId)}/assets`, { method: "DELETE" });
    if (!result) throw new Error("Material konnte nicht im lokalen Archiv entfernt werden.");
    confirmCanvasFiles(lessonId, files);
  });
}


export async function saveFileArchiveClass(id: string, label: string, previousLabel?: string) {
  const result = await archiveRequest<{ classes: ArchiveClassDefinition[] }>(
    previousLabel === undefined ? "/api/archive/classes" : `/api/archive/classes/${encodeURIComponent(id)}`,
    { method: previousLabel === undefined ? "POST" : "PUT", body: JSON.stringify({ id, label, previousLabel }) },
  );
  if (!result) throw new Error("Klasse oder Kurs konnte nicht gespeichert werden. Bitte erneut versuchen.");
  return result.classes;
}
