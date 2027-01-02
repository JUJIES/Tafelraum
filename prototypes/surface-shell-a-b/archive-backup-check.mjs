// Read data only. Never boot the desktop service or execute an archived activity.
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { catalogHierarchyIssues, validCatalogShape } from './catalog-hierarchy.mjs';

import { createHash } from 'node:crypto';
import { createLessonNotesStore } from './lesson-notes-store.mjs';
import { readInteractiveMaterialPackage } from './interactive-material.mjs';
import { canvasFileIds } from './lesson-package.mjs';
import { safeSegment, resolveLessonMaterialBasis } from './archive-material-paths.mjs';
import { readMaterialRemovals, listLessonMaterialLinks } from './archive-server.mjs';
class MissingImageError extends Error {}
async function validate() {
  const root = process.argv[2];
  async function json(path) {
    assert.ok((await stat(path)).size <= 80 * 1024 * 1024);
    return JSON.parse(await readFile(path, 'utf8'));
  }
  async function optional(path) {
    try {
      return await json(path);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  await readMaterialRemovals(root);
  const { format, schemaVersion, classes, catalog } = await json(join(root, 'archive.json'));
  assert.ok(format === 'tafelraum-unterrichtsarchiv' && schemaVersion === 1 && validCatalogShape(catalog));
  for (const rows of [classes, catalog.subjects, catalog.series, catalog.lessons]) {
    assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);
    assert.ok(rows.every((row) => /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(row.id)));
  }
  assert.equal(catalogHierarchyIssues(classes, catalog).length, 0);
  const notes = createLessonNotesStore({
    archiveRoot: root,
    readArchive: async () => ({
      format,
      schemaVersion,
      classes,
      catalog: { ...catalog, hiddenLessonIds: [], trash: [] },
    }),
  });
  const noteFiles = new Set(await names(join(root, '_private', 'student-notes', 'lessons')));
  const bases = new Set(catalog.lessons.map((row) => resolveLessonMaterialBasis(row).archivePath));
  async function material(path) {
    assert.ok(
      typeof path === 'string' &&
        !path.includes('\\') &&
        path.split('/').every((part) => part && part !== '.' && part !== '..'),
    );
    const link = path.match(/^(.+)\/@links\/([^/]+)$/);
    if (link) {
      assert.ok(bases.has(link[1]));
      const links = await listLessonMaterialLinks(root, join(root, link[1]));
      assert.equal(links.filter((row) => row.path === '@links/' + link[2]).length, 1);
      return;
    }
    const file = join(root, path);
    if ((await stat(file)).isDirectory()) await readInteractiveMaterialPackage(file, path);
    else assert.ok((await stat(file)).isFile());
  }
  for (const lesson of catalog.lessons) {
    const folder = join(root, 'faecher', lesson.subjectId, 'reihen', lesson.seriesId, 'stunden', lesson.id);
    const scene = await optional(join(folder, 'board', 'scene.json'));
    if (scene !== undefined) {
      try {
        const ids = canvasFileIds({ elements: scene.elements.filter((e) => !e.isDeleted) });
        if (ids.size) {
          const assets = join(folder, 'assets');
          const manifest = await json(join(assets, 'manifest.json'));
          assert.ok(Array.isArray(manifest.assets));
          for (const record of manifest.assets) {
            if (!ids.delete(record.fileId)) continue;
            const file = await stat(join(assets, safeSegment(record.fileName)));
            assert.ok(file.isFile() && file.size > 0);
          }
          assert.equal(ids.size, 0);
        }
      } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ERR_ASSERTION' || error instanceof SyntaxError)
          throw new MissingImageError();
        throw error;
      }
      for (const element of scene.elements) {
        if (!element.isDeleted && element.customData?.archiveMaterialPath)
          await material(element.customData.archiveMaterialPath);
      }
    }
    if (noteFiles.has(lesson.id + '.json')) await notes.getLessonNotes(lesson.id);
  }
  const agent = join(root, '_private', 'lesson-agent');
  const chats = join(agent, 'conversations');
  async function names(dir) {
    try {
      return await readdir(dir);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return [];
    }
  }
  function segment(name) {
    assert.ok(typeof name === 'string' && name && !['.', '..'].includes(name) && !/[\\/]/.test(name));
    return name;
  }
  const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
  const files = new Set(await names(chats));
  for (const file of files) {
    const chat = await json(join(chats, file));
    if (file === 'order.json' || file === 'selection.json') {
      const order = file === 'order.json';
      assert.equal(chat.schemaVersion, order ? 1 : 2);
      const ids = order ? chat.ids : [chat.id];
      assert.ok(
        Array.isArray(ids) &&
          new Set(ids).size === ids.length &&
          ids.every((id) => uuid.test(id) && files.has(id + '.json')),
      );
      continue;
    }
    assert.ok(chat.schemaVersion === 2 && uuid.test(chat.id) && file === chat.id + '.json');
    if (chat.status === 'purged') continue;
    assert.ok(['active', 'archived', 'trash'].includes(chat.status) && typeof chat.title === 'string');
    assert.ok(
      Array.isArray(chat.messages) && Number.isInteger(chat.revision) && Number.isInteger(chat.draftVersion),
    );
    const folder = join(agent, 'material-results', chat.id);
    for (const msg of chat.messages) {
      assert.ok(typeof msg.question === 'string' && typeof msg.answer === 'string');
      for (const artifact of [...(msg.uploads ?? []), ...(msg.artifacts ?? [])]) {
        if (artifact.kind === 'link') continue;
        for (const item of artifact.files ?? []) {
          const info = await stat(join(folder, segment(artifact.id), segment(item.name)));
          assert.ok(item.packageFolder ? info.isDirectory() : info.isFile());
        }
      }
      for (const source of msg.textSources ?? []) {
        const path = join(folder, segment(source.snapshotId), 'source.txt');
        assert.ok((await stat(path)).size <= 3 * 1024 * 1024);
        assert.equal(digest(await readFile(path)), source.id);
      }
    }
  }
  for (const key of await names(agent)) {
    if (!/^[a-f0-9]{64}$/.test(key)) continue;
    for (const file of await names(join(agent, key))) {
      const doc = await json(join(agent, key, file));
      if (file === 'chat.json')
        assert.ok(doc.schemaVersion === 1 && digest(doc.lessonId) === key && Array.isArray(doc.messages));
      else {
        const bytes = Buffer.from(doc.data, 'base64');
        assert.ok(
          bytes.length === doc.size &&
            bytes.length <= 3145728 &&
            bytes.toString('base64') === doc.data &&
            digest(bytes) === doc.id &&
            file === 'context-' + doc.id + '.json',
        );
      }
    }
  }
}
try {
  await validate();
} catch (error) {
  // Only explicit data errors can permit retention of an invalid destination.
  if (error instanceof MissingImageError) process.exitCode = 43;
  else if (
    error instanceof SyntaxError ||
    error.code === 'ERR_ASSERTION' ||
    error.code === 'ENOENT' ||
    error.status === 422
  )
    process.exitCode = 42;
  else process.exitCode = 1;
}
