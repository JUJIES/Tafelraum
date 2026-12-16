export function imageAnnotationGroupId(imageId: string): string;
export function isImageAnnotationGroupId(groupId: string): boolean;
export function materialAnnotationGroupIds(material: {
  id: string;
  groupIds?: readonly string[];
  customData?: Record<string, unknown> | null;
}): string[];
export type MaterialRemoval = { archiveMaterialPath: string; lessonId: string; lessonIds?: string[]; elementIdsByLesson?: Record<string, string[]>; fileName: string };
export function pruneRemovedMaterials<T extends { elements?: readonly { id: string; type: string; customData?: Record<string, unknown> | null; groupIds?: readonly string[]; containerId?: string | null; boundElements?: readonly {id: string}[] | null }[] }>(snapshot: T, removals: readonly MaterialRemoval[], lessonId: string): T;
