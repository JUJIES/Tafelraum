import { discoverSamples } from './samples.mjs';
import { pathToFileURL } from 'node:url';
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { initializeEmptyArchive } from '../desktop-server.mjs';
import { createArchiveMiddleware } from '../archive-server.mjs';

// Seed IDs come from the normal empty archive. Keep them stable across disposable copies.
async function baseArchive(archive, locale = 'de') {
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
  group.label = locale === 'en' ? 'Practice class' : 'Übungsklasse';
  subject.label = locale === 'en' ? 'Art' : 'Kunst';
  series.label = locale === 'en' ? 'Light' : 'Licht';
  lesson.title = locale === 'en' ? 'My board' : 'Meine Tafel';
  return data;
}

function serializeSample(data) {
  const { subjects, series, lessons } = data.catalog;
  for (const items of [data.classes, subjects, series, lessons]) {
    const ids = new Set(items.map((item) => item.id));
    if (ids.size !== items.length || ids.has(undefined)) throw Error('Invalid practice archive IDs');
  }
  return JSON.stringify(data);
}
const remove = (path) => rm(path, { recursive: true, force: true, maxRetries: 3 });

// Build one template for every lesson. The index refers to absolute paths under
// sample, so never move it. On a failed contribution discard the entire attempt
// and replay without that seed. Successful runs never copy the growing tree.
async function buildSample(sample, tutorialsRoot, locale) {
  const tutorials = await discoverSamples(tutorialsRoot);
  const failures = new Map();
  for (const tutorial of tutorials) {
    if (tutorial.error) failures.set(tutorial.id, 'invalid-sample');
  }
  for (;;) {
    const data = await baseArchive(sample, locale);
    let document = serializeSample(data);
    const examples = new Map();
    const loaded = new Set();
    let failed = false;
    for (const { id, directory, hasSeed } of tutorials) {
      if (!hasSeed || failures.has(id)) continue;
      try {
        const { seed } = await import(pathToFileURL(join(directory, 'seed.mjs')).href);
        const additions = new Map();
        await seed(sample, data, additions, locale);
        document = serializeSample(data);
        for (const [url, entry] of additions) {
          if (examples.has(url)) throw Error('Duplicate practice material');
          examples.set(url, entry);
        }
        loaded.add(id);
      } catch {
        failures.set(id, 'seed-failed');
        await remove(sample);
        failed = true;
        break;
      }
    }
    if (failed) continue;
    await writeFile(join(sample, 'archive.json'), document);
    const available = new Set();
    for (const { id, requires } of tutorials) {
      if (failures.has(id)) continue;
      if (requires.every((seedId) => loaded.has(seedId))) available.add(id);
      else failures.set(id, 'missing-seed');
    }
    return {
      sample,
      examples,
      available: (id) => available.has(id),
      problems: Array.from(failures, ([id, reason]) => ({ id, reason })),
    };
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
  tutorialsRoot,
) {
  await mkdir(home, { recursive: true, mode: 0o700 });
  const info = await lstat(home);
  if (!info.isDirectory() || (process.getuid && (info.uid !== process.getuid() || info.mode & 0o077)))
    throw Error('Practice requires a private temporary directory');
  await reapAbandoned(home);
  const root = await mkdtemp(join(home, 'run-'));
  const sample = join(root, 'sample');
  let template;
  try {
    await writeFile(
      join(root, 'owner.json'),
      JSON.stringify({ type: 'tafelraum-practice-v1', name: basename(root), pid: process.pid }),
    );
    template = await buildSample(sample, tutorialsRoot, 'de');
  } catch (error) {
    await remove(root);
    throw error;
  }
  // Chapter jumps share an immutable template, never a writable session.
  let english;
  return {
    async localized(locale) {
      if (locale !== 'en') return template;
      return english ??= buildSample(join(root, 'sample-en'), tutorialsRoot, 'en');
    },
    web: join(root, 'web'),
    ...template,
    async open(practice, selected = template) {
      const folder = await mkdtemp(join(root, 'session-'));
      const archive = join(folder, 'archive');
      try {
        if (practice) await cp(selected.sample, archive, { recursive: true });
        else await writeFile(join(archive, 'archive.json'), serializeSample(await baseArchive(archive)));
        return { middleware: createArchiveMiddleware(archive), dispose: () => remove(folder) };
      } catch (error) {
        await remove(folder);
        throw error;
      }
    },
    dispose: () => remove(root),
  };
}
