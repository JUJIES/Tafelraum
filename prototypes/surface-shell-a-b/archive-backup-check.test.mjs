import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initializeEmptyArchive } from './desktop-server.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'tr-check-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await initializeEmptyArchive(root);
  return {
    root,
    check(expected) {
      const result = spawnSync(
        process.execPath,
        [join(import.meta.dirname, 'archive-backup-check.mjs'), root],
        { encoding: 'utf8' },
      );
      assert.equal(result.status, expected, result.stderr);
    },
  };
}

test('reject malformed ordering maps before publishing a restored archive', async (t) => {
  const { root, check } = await fixture(t);
  const file = join(root, 'archive.json');
  const doc = JSON.parse(await readFile(file, 'utf8'));
  check(0);
  for (const key of ['subjectOrderByClassId', 'seriesOrderBySubjectId', 'lessonOrderBySeriesId']) {
    for (const value of [[], { parent: null }, { parent: [42] }]) {
      await writeFile(file, JSON.stringify({ ...doc, catalog: { ...doc.catalog, [key]: value } }));
      check(42);
    }
  }
  for (const fields of [
    { trash: [null] },
    { trash: [{ kind: 'lesson' }] },
    { trash: [{ kind: 'other', id: 'x' }] },
    { hiddenLessonIds: [null] },
  ]) {
    await writeFile(file, JSON.stringify({ ...doc, catalog: { ...doc.catalog, ...fields } }));
    check(42);
  }
  await writeFile(file, '{');
  check(42);
});

test('visible images and scan variants require actual files, deleted elements do not', async (t) => {
  const { root, check } = await fixture(t);
  const folder = join(root, 'faecher/subject-start/reihen/series-start/stunden/lesson-start');
  await mkdir(join(folder, 'board'), { recursive: true });
  const image = { type: 'image', fileId: 'image1' };
  const scene = () =>
    writeFile(
      join(folder, 'board/scene.json'),
      JSON.stringify({ elements: [image, { type: 'image', fileId: 'deleted', isDeleted: true }] }),
    );
  await scene();
  check(43);
  const assets = join(folder, 'assets');
  await mkdir(assets);
  const manifest = (ids) =>
    writeFile(
      join(assets, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        assets: ids.map((fileId) => ({ fileId, fileName: fileId + '.png' })),
      }),
    );
  await manifest([]);
  check(43);
  await manifest(['image1']);
  check(43);
  await writeFile(join(assets, 'image1.png'), '');
  check(43);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO2kAAAAASUVORK5CYII=',
    'base64',
  );
  await writeFile(join(assets, 'image1.png'), png);
  check(0);
  image.customData = {
    scanEnhancement: { originalFileId: 'original', sourceOriginalFileId: 'source', enhancedFileId: 'image1' },
  };
  await scene();
  check(43);
  await manifest(['image1', 'original', 'source']);
  await writeFile(join(assets, 'original.png'), png);
  check(43);
  await writeFile(join(assets, 'source.png'), png);
  check(0);
});
