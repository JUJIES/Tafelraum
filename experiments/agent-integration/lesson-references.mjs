import {posix} from 'node:path';

// Reference locators carry only identities returned by Tafelraum operations.
// A click resolves the identity again against the current archive.
export async function resolveReference(lessons, value, authorize, expected) {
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
  const {materials, basis} = expected ? await lessons.readInventory(lesson) : await lessons.archiveCommand('materials', {lesson: lesson.id});
  const material = materials.find(item => item.path === value.path);
  if (!material) throw Error('Das Material ist in der Stunde nicht mehr verfügbar.');
  if (expected && (expected.archivePath !== posix.join(basis.archivePath, material.path)
      || expected.modifiedAt !== material.modifiedAt || expected.size !== material.size)) {
    throw Error('Das Material hat sich geändert. Ziehe es erneut in den Chat.');
  }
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

// A draft is untrusted. Keep only locators and display metadata. No file bytes,
// scene data or grants travel with the gesture or survive in a pending draft.
export function checkedInputReferences(values = []) {
  const valid = (s, max = 256) => typeof s === 'string' && s.length > 0 && s.length <= max && !/[\u0000-\u001f]/.test(s);
  const invalid = () => { throw Error('Ungültiger Verweis. Entferne ihn und füge ihn erneut hinzu.'); };
  if (!Array.isArray(values) || values.length > 8) invalid();
  return values.map(value => {
    const {lessonId, kind, path, title, archivePath, modifiedAt, size, revision, elementIds} = value ?? {};
    if (!valid(lessonId)) invalid();
    if (kind === 'selection' && valid(revision) && Array.isArray(elementIds) && elementIds.length > 0
        && elementIds.length <= 100 && elementIds.every(id => valid(id)) && new Set(elementIds).size === elementIds.length) {
      return {kind, lessonId, revision, elementIds: [...elementIds]};
    }
    if (kind !== 'material' || !valid(path, 1024) || !valid(archivePath, 2048) || !valid(title, 1024)
        || !valid(modifiedAt) || !Number.isSafeInteger(size) || size < 0) invalid();
    return {kind, lessonId, path, title, archivePath, modifiedAt, size};
  });
}

export async function resolveInputReferences(lessons, values, activeId, sources) {
  const resolved = [];
  for (const value of values) {
    const {lessonId, kind} = value;
    if (kind === 'selection') {
      if (lessonId !== activeId) throw Error('Öffne die Stunde der Tafelauswahl oder entferne den Verweis.');
      const {state} = await lessons.inspectCanvas(lessonId);
      const visible = new Set(state.objects.map(item => item.id));
      if (state.revision !== value.revision || value.elementIds.some(id => !visible.has(id))) {
        throw Error('Die Tafel hat sich geändert. Füge die Auswahl erneut hinzu.');
      }
      // Preserve the pinned IDs even if focus or selection moved to the chat.
      resolved.push(value);
      continue;
    }
    if (lessonId !== activeId) sources.authorizeSource(lessonId);
    const ref = await resolveReference(lessons, value, lesson => {
      if (lesson.id !== lessonId) throw Error('Der Verweis gehört zu einer anderen Stunde.');
    }, value);
    await sources.trackMaterial(lessonId, ref.path);
    resolved.push({kind, lessonId, path: ref.path, title: ref.title});
  }
  return resolved;
}
