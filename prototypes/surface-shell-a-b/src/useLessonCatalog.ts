import { teachingCatalog } from "../teaching-agent-protocol.mjs";
import { useEffect, useRef, useState } from "react";
import { catalogChangeKeys } from "../catalog-hierarchy.mjs";
import { combineCatalogEdits, saveFileArchiveCatalog, type CatalogEdits } from "./archive-file-persistence";
import { readBrowserCache, writeBrowserCache } from "./browser-cache";
import { t } from "./i18n/translate";
import {
  lessonClasses, loadLocalLessonCatalog, reconcileFileAndBrowserCatalog, type TestLesson,
  saveLocalLessonCatalog, type ArchiveClassDefinition, type LocalLessonCatalog,
} from "./lesson-catalog";
import { storedLessonTitle } from "./lesson-labels";

type ArchiveProfile = { catalog: LocalLessonCatalog; classes: ArchiveClassDefinition[] };

// Only a browser-only catalogue needs the original additive import. Do not
// promote a replica to a source after an archive restore at the same origin.
const archiveLinkedKey = "surface-lab-archive-linked-v1";
const archiveDirtyStorageKey = "surface-lab-local-archive-dirty-v1";

function hasPendingCatalogWrite() {
  return Boolean(readBrowserCache(archiveDirtyStorageKey));
}

// UUID-only markers predate trash tracking. Later drafts tracked trash but no record keys.
function pendingCatalogEdits(marker: string | null): CatalogEdits {
  if (!marker) return { trashChanges: [], catalogChanges: [] };
  if (!marker.startsWith("{")) return {};
  const validKeys = (keys: unknown): keys is string[] => Array.isArray(keys) && keys.every(key => typeof key === "string");
  try {
    const {trashChanges, catalogChanges} = JSON.parse(marker);
    return { trashChanges: validKeys(trashChanges) ? trashChanges : [],
      catalogChanges: validKeys(catalogChanges) ? catalogChanges : undefined };
  } catch { return { trashChanges: [] }; }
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

export function useLessonCatalog() {
  const [localLessonCatalog, setLocalLessonCatalog] = useState(loadLocalLessonCatalog);
  const [browserStartClasses] = useState(loadBrowserStartClasses);
  const currentCatalog = useRef(localLessonCatalog);
  const pendingRevision = useRef<string | null>(null);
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
    const cached = saveLocalLessonCatalog(catalog);
    setLocalLessonCatalog(catalog);
    return cached;
  }

  function adoptArchiveProfile({ catalog, classes }: ArchiveProfile) {
    applyCatalog(catalog);
    setArchiveClassDefinitions(classes);
  }

  function confirmWrite(revision: string) {
    if (pendingRevision.current === revision) pendingRevision.current = null;
    if (readBrowserCache(archiveDirtyStorageKey) !== revision) return;
    writeBrowserCache(archiveDirtyStorageKey, null);
    setCatalogSaveFailed(false);
  }

  async function persistLessonCatalog(catalog: LocalLessonCatalog) {
    const pending = pendingCatalogEdits(pendingRevision.current);
    const keys = (value: LocalLessonCatalog) => new Set(value.trash.map(item => `${item.kind}:${item.id}`));
    const before = keys(currentCatalog.current);
    const after = keys(catalog);
    const changes = new Set<string>();
    for (const key of before) if (!after.has(key)) changes.add(key);
    for (const key of after) if (!before.has(key)) changes.add(key);
    const edits = { trashChanges: [...changes], catalogChanges: catalogChangeKeys(currentCatalog.current, catalog) };
    const id = crypto.randomUUID();
    const markerFor = (keys: CatalogEdits) => keys.trashChanges ? JSON.stringify({ id, ...keys }) : id;
    let revision = markerFor(combineCatalogEdits(pending, edits));
    pendingRevision.current = revision;
    const cached = applyCatalog(catalog);
    let recoverable = writeBrowserCache(archiveDirtyStorageKey, revision, cached);
    try {
      const saved = await saveFileArchiveCatalog(catalog, edits, keys => {
        // Earlier queued saves may have confirmed part of this draft while it waited.
        if (pendingRevision.current !== revision || readBrowserCache(archiveDirtyStorageKey) !== revision) return;
        const marker = markerFor(keys);
        if (marker === revision) return;
        pendingRevision.current = revision = marker;
        recoverable = writeBrowserCache(archiveDirtyStorageKey, marker, cached);
      });
      if (saved) {
        writeBrowserCache(archiveLinkedKey, "1");
        confirmWrite(revision);
      }
      else if (readBrowserCache(archiveDirtyStorageKey) === revision) setCatalogSaveFailed(!recoverable);
      return Boolean(saved);
    } catch (error) {
      if (readBrowserCache(archiveDirtyStorageKey) === revision) setCatalogSaveFailed(true);
      console.error(t("Unterrichtsarchiv konnte nicht gespeichert werden."), error);
      return false;
    }
  }

  function restoreInitialProfile(profile: ArchiveProfile) {
    const revision = readBrowserCache(archiveDirtyStorageKey);
    pendingRevision.current = revision;
    const linked = readBrowserCache(archiveLinkedKey) === "1";
    if (linked && !revision) {
      adoptArchiveProfile(profile);
      return profile.catalog;
    }
    // A different tab can save a draft while this tab waits for the archive GET.
    // Recover the catalog that goes with the current marker, not the mount-time copy.
    const browserCatalog = revision ? loadLocalLessonCatalog() : currentCatalog.current;
    // Import standalone legacy titles on the clean browser side so that the
    // file still wins on shared IDs. A pending catalog already has the intended titles.
    const browser = revision ? browserCatalog : { ...browserCatalog, lessons: browserCatalog.lessons.map(withLegacyTitle) };
    const edits = pendingCatalogEdits(revision);
    const catalog = reconcileFileAndBrowserCatalog(profile.catalog, browser, Boolean(revision), edits.trashChanges, edits.catalogChanges, linked);
    if (edits.trashChanges?.length && !teachingCatalog({ ...profile, catalog }).lessons.length
        && teachingCatalog(profile).lessons.length) {
      // A concurrent deletion invalidated the fallback. Keep other pending edits.
      catalog.trash = profile.catalog.trash;
      edits.trashChanges = [];
    }
    adoptArchiveProfile({ catalog, classes: profile.classes });
    // Startup writes the reconciled browser draft back through the normal archive queue.
    void saveFileArchiveCatalog(catalog, edits).then(saved => {
      if (!saved) return;
      writeBrowserCache(archiveLinkedKey, "1");
      if (revision) confirmWrite(revision);
    }).catch(error => {
      console.error(t("Browserbestand konnte nicht mit dem Unterrichtsarchiv zusammengeführt werden."), error);
    });
    return catalog;
  }

  return {
    localLessonCatalog, getCurrentCatalog: () => currentCatalog.current,
    archiveClassDefinitions, browserStartClasses, setArchiveClassDefinitions, catalogSaveFailed,
    persistLessonCatalog, adoptArchiveProfile, restoreInitialProfile, hasPendingCatalogWrite,
  };
}
