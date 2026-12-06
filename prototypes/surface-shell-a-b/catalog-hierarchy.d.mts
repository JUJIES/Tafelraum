import type { ArchiveTrashItem } from "./src/lesson-catalog";

export function mergeTrashChanges(existing: ArchiveTrashItem[], incoming: ArchiveTrashItem[], keys: string[]): ArchiveTrashItem[];
