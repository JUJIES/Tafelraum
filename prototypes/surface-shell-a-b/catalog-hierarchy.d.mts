import type { ArchiveTrashItem, LocalLessonCatalog } from "./src/lesson-catalog";

export function mergeTrashChanges(existing: ArchiveTrashItem[], incoming: ArchiveTrashItem[], keys: string[]): ArchiveTrashItem[];

export function catalogChangeKeys(before: LocalLessonCatalog, after: LocalLessonCatalog): string[];
export function mergeCatalogEntries(current: LocalLessonCatalog, incoming: LocalLessonCatalog, keys?: string[]): Omit<LocalLessonCatalog, "version" | "trash" | "hiddenLessonIds">;
