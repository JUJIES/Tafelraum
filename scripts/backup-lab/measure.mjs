import { fixture, success, lesson, bundle, put } from './sandbox.mjs';
import { initializeEmptyArchive } from '../../prototypes/surface-shell-a-b/desktop-server.mjs';
import { ensureLessonMaterialBases } from '../../prototypes/surface-shell-a-b/archive-server.mjs';
import { randomBytes, createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, stat, statfs, rm, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

async function hash(file) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest('hex');
}
const cases = {
  small: 0,
  media128: 128,
  mixed: 128,
  media1024: 1024,
  replace1024: 1024,
  zip64: 5120,
  many: 0,
  catalog: 0,
};
for (const name of process.argv.slice(2)) {
  assert.ok(Object.hasOwn(cases, name));
  const runs = Number(process.env.RUNS ?? 5);
  for (let i = 1; i <= runs; i++)
    await fixture(async ({ root, archive, run }) => {
      const disk = await statfs(root);
      const size = cases[name] * 1048576;
      assert.ok(
        disk.bavail * disk.bsize > 2 ** 30 + size * (name === 'zip64' ? 1 : name === 'replace1024' ? 4 : 3),
        'insufficient test storage',
      );
      const file = join(archive, lesson, 'material', name === 'zip64' ? 'sparse.bin' : 'sample.mp4');
      if (size) {
        const handle = await open(file, 'wx');
        try {
          if (name === 'zip64') await handle.truncate(size);
          else for (let j = 0; j < cases[name]; j++) await handle.writeFile(randomBytes(1048576));
        } finally {
          await handle.close();
        }
      }
      if (name === 'many') {
        for (let j = 0; j < 100; j++) {
          const folder = join(archive, '_history', 'batch' + j);
          await mkdir(folder, { recursive: true });
          for (let k = 0; k < 1000; k += 20)
            await Promise.all(
              Array.from({ length: 20 }, (_, n) => put(folder, k + n + '.json', { j, id: k + n })),
            );
        }
      }
      if (name === 'catalog' || name === 'mixed') {
        const doc = JSON.parse(await readFile(join(archive, 'archive.json')));
        for (let n = 1; n < (name === 'mixed' ? 100 : 5000); n++)
          doc.catalog.lessons.push({ ...doc.catalog.lessons[0], id: 'copy-' + n, materialBasis: undefined });
        doc.catalog = ensureLessonMaterialBases(doc.catalog);
        if (name === 'mixed') {
          const pdf = await readFile(join(archive, lesson, 'material/Example.pdf'));
          for (const row of doc.catalog.lessons.slice(1)) {
            const material = row.materialBasis.archivePath;
            const relative = material + '/Example.pdf';
            await put(archive, relative, pdf);
            await put(archive, join(dirname(material), 'board/scene.json'), {
              elements: [{ id: row.id, customData: { archiveMaterialPath: relative } }],
            });
            for (let n = 0; n < 8; n++)
              await put(archive, join(dirname(material), '.history/board', n + '.json'), { elements: [] });
          }
        }
        await put(archive, 'archive.json', doc);
      }
      const before = size ? await hash(file) : undefined;
      const modes = process.env.AUTO
        ? ['backup-auto']
        : process.env.COMPARE === '1'
          ? ['backup', 'backup-clone']
          : ['backup'];
      if (i % 2 === 0) modes.reverse();
      for (const mode of modes) {
        const saved = await success(run(mode, { time: true }));
        const pause = Number(saved.output.match(/released_us (\d+)/)[1]) / 1000;
        const bytes = Number(saved.output.match(/packed \d+ (\d+)/)[1]);
        assert.equal(bytes, (await stat(join(root, bundle))).size);
        console.log(
          JSON.stringify({
            name,
            i,
            mode,
            strategy: saved.output.match(/strategy (\w+)/)?.[1],
            pause,
            backup: saved.ms,
            bytes,
            rss: saved.peakMiB,
          }),
        );
        if (mode !== modes.at(-1)) await rm(join(root, bundle));
      }
      // Measure the extra safety copy separately from a fresh-device restore.
      if (name === 'replace1024') {
        await put(archive, '_history/only-on-target', 'retained');
      } else {
        await rm(archive, { recursive: true });
        await initializeEmptyArchive(archive);
      }
      const restored = await success(run('restore', { time: true }));
      if (size) assert.equal(await hash(file), before);
      if (name === 'replace1024') {
        assert.equal(await readFile(join(root, 'previous/_history/only-on-target'), 'utf8'), 'retained');
        await assert.rejects(stat(join(archive, '_history/only-on-target')), { code: 'ENOENT' });
      }
      if (name === 'many') assert.ok((await stat(join(archive, '_history/batch99/999.json'))).size > 0);
      if (name === 'mixed')
        assert.equal(JSON.parse(await readFile(join(archive, 'archive.json'))).catalog.lessons.length, 100);
      if (name === 'catalog')
        assert.equal(JSON.parse(await readFile(join(archive, 'archive.json'))).catalog.lessons.length, 5000);
      console.log(
        JSON.stringify({ name, i, mode: modes.at(-1), restore: restored.ms, rss: restored.peakMiB }),
      );
    });
}
