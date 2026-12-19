import { addMechanics } from './tutorials/welcome/seed.mjs';
import { copyFile, cp, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { initializeEmptyArchive } from '../desktop-server.mjs';
import { createArchiveMiddleware } from '../archive-server.mjs';

// Seed IDs come from the normal empty archive. Keep them stable across disposable copies.
async function seed(archive, practice, examples) {
  await initializeEmptyArchive(archive);
  const path = join(archive, 'archive.json');
  const data = JSON.parse(await readFile(path, 'utf8'));
  const subject = data.catalog.subjects.find((item) => item.id === 'subject-start');
  const series = data.catalog.series.find((item) => item.id === 'series-start');
  const lesson = data.catalog.lessons.find((item) => item.id === 'lesson-start');
  const group = data.classes.find((item) => item.id === 'class-start');
  if (
    !group ||
    !subject ||
    !series ||
    !lesson ||
    subject.classId !== group.id ||
    series.subjectId !== subject.id ||
    lesson.seriesId !== series.id
  )
    throw Error('Practice sample has missing archive references');
  group.label = 'Übungsklasse';
  subject.label = 'Kunst';
  series.label = 'Licht und Farbe';
  lesson.title = practice ? 'Tag und Nacht' : 'Meine Tafel';
  if (practice) await addMechanics(archive, data, examples);
  await writeFile(path, JSON.stringify(data));
  if (practice) {
    const materials = join(archive, lesson.materialBasis.archivePath);
    await mkdir(materials, { recursive: true });
    for (const name of ['Morgen.png', 'Nacht.png'])
      await copyFile(new URL(name, import.meta.url), join(materials, name));
  }
}

async function reapAbandoned(home) {
  for (const entry of await readdir(home, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^run-[\w-]{6}$/.test(entry.name)) continue;
    const directory = join(home, entry.name);
    try {
      const file = join(directory, 'owner.json');
      if (!(await lstat(file)).isFile()) continue;
      const owner = JSON.parse(await readFile(file, 'utf8'));
      if (
        owner?.type !== 'tafelraum-practice-v1' ||
        owner.name !== entry.name ||
        !Number.isSafeInteger(owner.pid) ||
        owner.pid < 1 ||
        owner.pid > 2147483647
      )
        continue;
      try {
        process.kill(owner.pid, 0);
      } catch (error) {
        if (error.code === 'ESRCH') await rm(directory, { recursive: true, force: true });
      }
    } catch (error) {
      // Unknown or partial owner records stay untouched.
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
  }
}

export async function createPracticeRun(
  home = join(tmpdir(), 'tafelraum-practice-' + (process.getuid?.() ?? 'local')),
) {
  await mkdir(home, { recursive: true, mode: 0o700 });
  const info = await lstat(home);
  if (!info.isDirectory() || (process.getuid && (info.uid !== process.getuid() || info.mode & 0o077)))
    throw Error('Practice requires a private temporary directory');
  await reapAbandoned(home);
  const root = await mkdtemp(join(home, 'run-'));
  const remove = (path) => rm(path, { recursive: true, force: true, maxRetries: 3 });
  const sample = join(root, 'sample');
  const examples = new Map();
  try {
    await writeFile(
      join(root, 'owner.json'),
      JSON.stringify({ type: 'tafelraum-practice-v1', name: basename(root), pid: process.pid }),
    );
    await seed(sample, true, examples);
  } catch (error) {
    await remove(root);
    throw error;
  }
  return {
    web: join(root, 'web'),
    examples,
    async open(practice) {
      const folder = await mkdtemp(join(root, 'session-'));
      const archive = join(folder, 'archive');
      try {
        if (practice) await cp(sample, archive, { recursive: true });
        else await seed(archive, false);
        return { middleware: createArchiveMiddleware(archive), dispose: () => remove(folder) };
      } catch (error) {
        await remove(folder);
        throw error;
      }
    },
    dispose: () => remove(root),
  };
}
