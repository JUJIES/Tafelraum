import {
  clearCanvasFiles, clearCanvasSnapshot, copyCanvasLessonState,
  discardStagedLessonMaterialCopy, stageLessonMaterialCopy, type CopiedMaterialReference,
} from "./canvas/canvas-persistence";
import { t } from "./i18n/translate";
import type { ArchiveCopyResult, LocalLessonCatalog } from "./lesson-catalog";

export async function persistArchiveCopy(result: ArchiveCopyResult, { fileArchive, isCurrent, persistLessonCatalog }: {
  fileArchive: boolean;
  isCurrent(): boolean;
  persistLessonCatalog(catalog: LocalLessonCatalog): Promise<boolean>;
}) {
  const stagedMaterialIds: string[] = [];
  try {
    const copiedPaths = new Map<string, CopiedMaterialReference>();
    const copiedMaterialRoots: string[] = [];
    if (fileArchive) {
      for (const { sourceLessonId, targetLessonId } of result.lessonCopies) {
        const targetLesson = result.catalog.lessons.find(lesson => lesson.id === targetLessonId);
        if (!targetLesson) throw new Error(t("Unterricht wurde im Archiv nicht gefunden."));
        const { sourceArchivePath, copiedPaths: paths } = await stageLessonMaterialCopy(sourceLessonId, targetLesson);
        if (sourceArchivePath) copiedMaterialRoots.push(sourceArchivePath);
        if (paths.size) stagedMaterialIds.push(targetLessonId);
        for (const [source, target] of paths) copiedPaths.set(source, target);
      }
    }
    for (const { sourceLessonId, targetLessonId } of result.lessonCopies) {
      await copyCanvasLessonState(sourceLessonId, targetLessonId, copiedPaths, copiedMaterialRoots);
    }
    if (!isCurrent()) {
      throw new Error(t("Unterrichtsorganisation wurde während des Kopierens geändert. Bitte erneut versuchen."));
    }
  } catch (error) {
    await Promise.allSettled([
      ...stagedMaterialIds.map(discardStagedLessonMaterialCopy),
      ...result.lessonCopies.flatMap(copy => [
        clearCanvasSnapshot(copy.targetLessonId), clearCanvasFiles(copy.targetLessonId),
      ]),
    ]);
    throw error;
  }
  // Publication also records the recoverable local draft. A missing ACK does
  // not establish that the archive rejected the copy, so keep its staged data.
  if (!await persistLessonCatalog(result.catalog)) throw new Error(t("Unterrichtsarchiv konnte nicht gespeichert werden."));
}
