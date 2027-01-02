import type { ArchiveTrashItem, LocalLessonCatalog } from "./src/lesson-catalog";

export function mergeTrashChanges(existing: ArchiveTrashItem[], incoming: ArchiveTrashItem[], keys: string[]): ArchiveTrashItem[];

export function catalogChangeKeys(before: LocalLessonCatalog, after: LocalLessonCatalog): string[];
export function mergeCatalogEntries(current: LocalLessonCatalog, incoming: LocalLessonCatalog, keys?: string[]): Omit<LocalLessonCatalog, "version" | "trash" | "hiddenLessonIds">;


export type CatalogEdits = Record<string, string>;
export function catalogEdits(before: LocalLessonCatalog, after: LocalLessonCatalog): CatalogEdits;
export function projectCatalogEdits(current: LocalLessonCatalog, incoming: LocalLessonCatalog, edits: CatalogEdits):
  {patch: LocalLessonCatalog; trashChanges: string[]};
