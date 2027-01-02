import { archiveKey } from "./archive-session.ts";
import { catalogEdits, projectCatalogEdits, type CatalogEdits } from "../catalog-hierarchy.mjs";
import { teachingCatalog } from "../teaching-agent-protocol.mjs";
import { useEffect, useRef, useState } from "react";
import { CatalogDeletionRejected, saveFileArchiveCatalog } from "./archive-file-persistence";
import { readBrowserCache, writeBrowserCache } from "./browser-cache";
import { t } from "./i18n/translate";
import {
  lessonClasses, loadLocalLessonCatalog, reconcileFileAndBrowserCatalog, type TestLesson,
  saveLocalLessonCatalog, type ArchiveClassDefinition, type LocalLessonCatalog,
} from "./lesson-catalog";
import { storedLessonTitle } from "./lesson-labels";

type ArchiveProfile = { catalog: LocalLessonCatalog; classes: ArchiveClassDefinition[] };

const archiveLinkedKey = archiveKey("surface-lab-archive-linked-v1");
const draftPrefix = archiveKey("surface-lab-local-archive-dirty-v1");
let archiveDirtyStorageKey = draftPrefix;

// A window owns one durable draft until the browser releases its Web Lock.
// Prefer abandoned drafts on reopen, including the original single-window key.
async function claimDraft() {
  if (!navigator.locks) return;
  const keys = Object.keys(localStorage).filter(key => key === draftPrefix || key.startsWith(draftPrefix + ":"));
  for (let index = 0; ; index++) {
    const key = keys.shift() ?? (index === 0 ? draftPrefix : draftPrefix + ":" + index);
    const acquired = await new Promise<boolean>((resolve, reject) => {
      void navigator.locks.request(key, { ifAvailable: true }, lock => {
        resolve(Boolean(lock));
        if (lock) return new Promise<void>(() => {}); // Released on document destruction.
      }).catch(reject);
    });
    if (acquired) {
      archiveDirtyStorageKey = key;
      return;
    }
  }
}

let draftReady: Promise<void> | undefined;
export function prepareCatalogDraft() {
  return draftReady ??= claimDraft().catch(() => {
    // Storage may be disabled. Keep the volatile draft private to this window.
    archiveDirtyStorageKey = draftPrefix + ":" + crypto.randomUUID();
  });
}

function hasPendingCatalogWrite() {
  return Boolean(readBrowserCache(archiveDirtyStorageKey));
}

// Legacy UUID and trash-only markers are read during startup migration.
function readDraft(marker: string | null): { edits?: CatalogEdits; trashChanges?: string[]; catalogChanges?: string[]; catalog?: LocalLessonCatalog } {
  if (!marker) return {trashChanges:[]};
  if (!marker.startsWith("{")) return {};
  try {
    const { edits, trashChanges, catalogChanges, catalog } = JSON.parse(marker);
    if (edits && typeof edits === "object" && !Array.isArray(edits) &&
        Object.values(edits).every(value => typeof value === "string")) {
      return { edits, catalog: catalog ? loadLocalLessonCatalog(JSON.stringify(catalog)) : undefined };
    }
    if (Array.isArray(trashChanges) && trashChanges.every(key => typeof key === "string")) return {trashChanges, catalogChanges: Array.isArray(catalogChanges) && catalogChanges.every(k=>typeof k==="string") ? catalogChanges : undefined};
  } catch { /* Do not infer destructive edits from an unreadable marker. */ }
  return {trashChanges:[]};
}

function withLegacyTitle(lesson: TestLesson) {
  const title = storedLessonTitle(lesson);
  return title === lesson.title ? lesson : { ...lesson, title };
}

function loadBrowserStartClasses() {
  return lessonClasses.map(lessonClass => ({
    ...lessonClass,
    subjects: lessonClass.subjects.map(subject => ({
      ...subject,
      series: subject.series.map(series => ({ ...series, lessons: series.lessons.map(withLegacyTitle) })),
    })),
  }));
}

type PendingRevision = { edits: CatalogEdits; unqueued?: boolean };

export function useLessonCatalog() {
  const [localLessonCatalog, setLocalLessonCatalog] = useState(loadLocalLessonCatalog);
  const [browserStartClasses] = useState(loadBrowserStartClasses);
  const currentCatalog = useRef(localLessonCatalog);
  const pendingRevision = useRef<PendingRevision | null>(null);
  const [archiveClassDefinitions, setArchiveClassDefinitions] = useState<ArchiveClassDefinition[] | null>(null);
  const [catalogSaveFailed, setCatalogSaveFailed] = useState(false);

  useEffect(() => {
    const warnIfCatalogPending = (event: BeforeUnloadEvent) => {
      if (hasPendingCatalogWrite()) event.preventDefault();
    };
    window.addEventListener("beforeunload", warnIfCatalogPending);
    return () => window.removeEventListener("beforeunload", warnIfCatalogPending);
  }, []);

  function applyCatalog(catalog: LocalLessonCatalog) {
    currentCatalog.current = catalog;
    setLocalLessonCatalog(catalog);
  }

  function adoptArchiveProfile({ catalog, classes }: ArchiveProfile) {
    applyCatalog(catalog);
    writeBrowserCache(archiveLinkedKey, "1");
    saveLocalLessonCatalog(catalog);
    setArchiveClassDefinitions(classes);
  }

  function storeDraft(revision: PendingRevision | null) {
    pendingRevision.current = revision;
    return writeBrowserCache(archiveDirtyStorageKey,
      revision && JSON.stringify({ edits: revision.edits, catalog: currentCatalog.current }));
  }

  function rejectDeletion(error: CatalogDeletionRejected, attempted: LocalLessonCatalog) {
    const pending = pendingRevision.current;
    if (!pending) return;
    const current = currentCatalog.current;
    const key = (item: LocalLessonCatalog["trash"][number]) => "trash:" + item.kind + ":" + item.id;
    const rejected = new Map(attempted.trash.filter(item => error.rejected.has(key(item)))
      .map(item => [key(item), item.deletedAt]));
    // Preserve a separate, newer attempt and any edits queued during the request.
    const trash = current.trash.filter(item => {
      if (!rejected.has(key(item)) || rejected.get(key(item)) !== item.deletedAt) return true;
      delete pending.edits[key(item)];
      return false;
    });
    let next = { ...current, trash };
    if (error.catalog) {
      const { patch, trashChanges } = projectCatalogEdits(error.catalog, next, pending.edits);
      next = reconcileFileAndBrowserCatalog(error.catalog, patch, true, trashChanges);
      saveLocalLessonCatalog(error.catalog);
    }
    applyCatalog(next);
    storeDraft(Object.keys(pending.edits).length ? pending : null);
    setCatalogSaveFailed(true);
  }

  async function persistLessonCatalog(catalog: LocalLessonCatalog, verify = false,
    changes = catalogEdits(currentCatalog.current, catalog)) {
    const previous = pendingRevision.current;
    const revision = { edits: { ...previous?.edits, ...changes } };
    // A draft opened without an archive connection has not entered the queue yet.
    const queuedChanges = previous?.unqueued ? revision.edits : changes;
    applyCatalog(catalog);
    let recoverable = storeDraft(revision);
    try {
      const saved = await saveFileArchiveCatalog(catalog, queuedChanges, edits => {
        if (pendingRevision.current !== revision || JSON.stringify(edits) === JSON.stringify(revision.edits)) return;
        revision.edits = { ...edits };
        recoverable = storeDraft(revision);
      }, verify);
      if (saved && pendingRevision.current === revision) {
        writeBrowserCache(archiveLinkedKey, "1");
        applyCatalog(saved);
        saveLocalLessonCatalog(saved);
        storeDraft(null);
        setCatalogSaveFailed(false);
      } else if (!saved && pendingRevision.current === revision) setCatalogSaveFailed(!recoverable || verify);
      return Boolean(saved);
    } catch (error) {
      if (error instanceof CatalogDeletionRejected) rejectDeletion(error, catalog);
      else if (pendingRevision.current === revision) setCatalogSaveFailed(true);
      console.error(t("Unterrichtsarchiv konnte nicht gespeichert werden."), error);
      return false;
    }
  }

  function restoreInitialProfile(profile: ArchiveProfile | null) {
    const revision = readBrowserCache(archiveDirtyStorageKey);
    const draft = readDraft(revision);
    const linked = readBrowserCache(archiveLinkedKey) === "1";
    if (profile && linked && !revision) {
      adoptArchiveProfile(profile);
      return profile.catalog;
    }
    const browserCatalog = draft.catalog ?? (revision ? loadLocalLessonCatalog() : currentCatalog.current);
    if (!profile) {
      if (draft.edits) pendingRevision.current = { edits: draft.edits, unqueued: true };
      applyCatalog(browserCatalog);
      return browserCatalog;
    }
    // Import standalone legacy titles on the clean browser side so that the
    // file still wins on shared IDs. A pending catalog already has the intended titles.
    const browser = revision ? browserCatalog : { ...browserCatalog, lessons: browserCatalog.lessons.map(withLegacyTitle) };
    const projection = draft.edits && projectCatalogEdits(profile.catalog, browser, draft.edits);
    const trashChanges = projection?.trashChanges ?? draft.trashChanges;
    const catalog = reconcileFileAndBrowserCatalog(profile.catalog, projection?.patch ?? browser, Boolean(revision), trashChanges, draft.catalogChanges, linked);
    if (trashChanges?.length && !teachingCatalog({ ...profile, catalog }).lessons.length
        && teachingCatalog(profile).lessons.length) {
      // A concurrent deletion invalidated the fallback. Keep other pending edits.
      catalog.trash = profile.catalog.trash;
    }
    const changes = catalogEdits(profile.catalog, catalog);
    if (revision || Object.keys(changes).length) {
      setArchiveClassDefinitions(profile.classes);
      void persistLessonCatalog(catalog, false, changes);
    } else {
      adoptArchiveProfile({ catalog, classes: profile.classes });
      void saveFileArchiveCatalog(catalog, changes).catch(error => {
        console.error(t("Browserbestand konnte nicht mit dem Unterrichtsarchiv zusammengeführt werden."), error);
      });
    }
    return catalog;
  }

  return {
    localLessonCatalog, getCurrentCatalog: () => currentCatalog.current,
    archiveClassDefinitions, browserStartClasses, setArchiveClassDefinitions, catalogSaveFailed,
    persistLessonCatalog, adoptArchiveProfile, restoreInitialProfile, hasPendingCatalogWrite,
  };
}
