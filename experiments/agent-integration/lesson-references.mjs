import {posix} from 'node:path';

// Reference locators carry only identities returned by Tafelraum operations.
// A click resolves the identity again against the current archive.
export async function resolveReference(lessons, value, authorize) {
  if (typeof value?.lessonId !== 'string') throw Error('Stunde fehlt.');
  const {lesson} = await lessons.archiveCommand('resolve', {lesson: value.lessonId});
  const base = {lessonId: lesson.id, title: lesson.title};
  if (value.kind === 'lesson') return {...base, kind: 'lesson'};
  if (value.kind === 'clip' && typeof value.clipId === 'string' && value.clipId.length <= 160) {
    await authorize?.(lesson, 'canvas');
    return {...base, kind: 'clip', clipId: value.clipId};
  }
  if (value.kind !== 'material' || typeof value.path !== 'string') throw Error('Ungültiger Tafelraum-Verweis.');
  await authorize?.(lesson, 'materials');
  const {materials, basis} = await lessons.archiveCommand('materials', {lesson: lesson.id});
  const material = materials.find(item => item.path === value.path);
  if (!material) throw Error('Das Material ist in der Stunde nicht mehr verfügbar.');
  return {...base, kind: 'material', path: material.path, archivePath: posix.join(basis.archivePath, material.path),
    legacyFileName: materials.filter(item => item.name === material.name).length === 1 ? material.name : undefined,
    title: material.displayName ?? material.name};
}

export async function installedReferences(lessons, applied) {
  if (!applied?.persisted || !applied.installed?.length) return [];
  const {materials} = await lessons.archiveCommand('materials', {lesson: applied.lesson});
  return applied.installed.flatMap(({path}) => {
    const material = materials.find(item => item.path === path);
    return material ? [{kind: 'material', lessonId: applied.lesson, path, title: material.displayName ?? material.name}] : [];
  });
}

export function confirmedMaterial(result, lessonId) {
  const imported = result?.result?.material;
  const path = imported?.path ?? (imported?.id && 'interaktiv/' + imported.id);
  const material = result?.materials?.find(item => item.path === path);
  if (!result?.persisted || !result.verified || !material) return undefined;
  return {kind: 'material', lessonId, path, title: material.displayName ?? material.name};
}
