import { useEffect, useRef, useState } from "react";
import { saveFileArchiveCatalog } from "./archive-file-persistence";
import { readBrowserCache, writeBrowserCache } from "./browser-cache";
import { t } from "./i18n/translate";
import {
  buildLessonClasses, loadLocalLessonCatalog, mergeLocalLessonCatalog, reconcileFileAndBrowserCatalog,
  saveLocalLessonCatalog, type ArchiveClassDefinition, type LocalLessonCatalog,
} from "./lesson-catalog";
import { storedLessonTitleOverride } from "./lesson-labels";

type ArchiveProfile = { catalog: LocalLessonCatalog; classes: ArchiveClassDefinition[] };

const archiveDirtyStorageKey = "surface-lab-local-archive-dirty-v1";

function applyStoredLessonTitleOverlays(catalog: LocalLessonCatalog, classes: ArchiveClassDefinition[]) {
  const visibleClasses = buildLessonClasses(catalog, classes);
  const titleOverlayCatalog: LocalLessonCatalog = {
    version: 1,
    subjects: [],
    series: [],
    lessons: visibleClasses.flatMap((lessonClass) => lessonClass.subjects.flatMap((subject) => subject.series.flatMap((series) => (
      series.lessons.flatMap((lesson) => {
        const title = storedLessonTitleOverride(lesson);
        return title ? [{ ...lesson, title }] : [];
      })
    )))),
    hiddenLessonIds: [],
    trash: [],
    subjectOrderByClassId: {},
    seriesOrderBySubjectId: {},
    lessonOrderBySeriesId: {},
  };
  return mergeLocalLessonCatalog(catalog, titleOverlayCatalog);
}

function hasPendingCatalogWrite() {
  return Boolean(readBrowserCache(archiveDirtyStorageKey));
}

export function useLessonCatalog() {
  const [localLessonCatalog, setLocalLessonCatalog] = useState(loadLocalLessonCatalog);
  const currentCatalog = useRef(localLessonCatalog);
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
    if (readBrowserCache(archiveDirtyStorageKey) !== revision) return;
    writeBrowserCache(archiveDirtyStorageKey, null);
    setCatalogSaveFailed(false);
  }

  async function persistLessonCatalog(catalog: LocalLessonCatalog) {
    const revision = crypto.randomUUID();
    const cached = applyCatalog(catalog);
    const recoverable = writeBrowserCache(archiveDirtyStorageKey, revision, cached);
    try {
      const saved = await saveFileArchiveCatalog(catalog);
      if (saved) confirmWrite(revision);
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
    const base = reconcileFileAndBrowserCatalog(profile.catalog, currentCatalog.current, Boolean(revision));
    const catalog = applyStoredLessonTitleOverlays(base, profile.classes);
    adoptArchiveProfile({ catalog, classes: profile.classes });
    // Startup writes the reconciled browser draft back through the normal archive queue.
    void saveFileArchiveCatalog(catalog).then(saved => {
      if (saved && revision) confirmWrite(revision);
    }).catch(error => {
      console.error(t("Browserbestand konnte nicht mit dem Unterrichtsarchiv zusammengeführt werden."), error);
    });
    return catalog;
  }

  return {
    localLessonCatalog, getCurrentCatalog: () => currentCatalog.current,
    archiveClassDefinitions, setArchiveClassDefinitions, catalogSaveFailed,
    persistLessonCatalog, adoptArchiveProfile, restoreInitialProfile, hasPendingCatalogWrite,
  };
}
