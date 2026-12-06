import {execFile} from 'node:child_process';
import {constants, createWriteStream} from 'node:fs';
import {lstat, mkdir, mkdtemp, open, readdir, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, isAbsolute, join, relative, sep} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {promisify} from 'node:util';

const exec = promisify(execFile);

function workspaceSource(root, directory) {
  if (typeof directory !== 'string' || /[\\:\0]/.test(directory)
      || directory.split('/').some(part => !part || part === '.' || part === '..')) {
    throw Error('Verwende einen relativen Paketunterordner im Arbeitsbereich.');
  }
  return join(root, directory);
}

async function sourceEntry(path) {
  const entry = await lstat(path);
  if (entry.isSymbolicLink() || await realpath(path) !== path) {
    throw Error('Symbolische Links sind in Materialquellen nicht erlaubt.');
  }
  return entry;
}

function sameEntry(left, right) {
  return left.dev === right.dev && left.ino === right.ino;
}

async function copySource(source, destination, entry, signal) {
  signal?.throwIfAborted();
  if (entry.isDirectory()) {
    await mkdir(destination, {mode: 0o700});
    for (const name of await readdir(source)) {
      signal?.throwIfAborted();
      const child = join(source, name);
      await copySource(child, join(destination, name), await sourceEntry(child), signal);
    }
    const after = await sourceEntry(source);
    if (!sameEntry(entry, after) || entry.mtimeMs !== after.mtimeMs || entry.ctimeMs !== after.ctimeMs) {
      throw Error('Das Quellverzeichnis wurde während der Kopie geändert.');
    }
    return;
  }
  if (!entry.isFile() || entry.nlink !== 1) {
    throw Error('Materialquellen dürfen nur reguläre Dateien ohne Hardlinks enthalten.');
  }

  // Verify the opened inode before reading bytes. O_NONBLOCK also handles a file
  // replaced by a FIFO between inspection and open.
  const input = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const opened = await input.stat();
    const current = await sourceEntry(source);
    if (!opened.isFile() || opened.nlink !== 1 || current.nlink !== 1
        || !sameEntry(entry, opened) || !sameEntry(current, opened)) {
      throw Error('Die Quelldatei wurde vor der Kopie geändert.');
    }
    await pipeline(input.createReadStream({autoClose: false}),
      createWriteStream(destination, {flags: 'wx', mode: 0o600}), {signal});
    const after = await input.stat();
    if (opened.size !== after.size || opened.mtimeMs !== after.mtimeMs || opened.ctimeMs !== after.ctimeMs || after.nlink !== 1) {
      throw Error('Die Quelldatei wurde während der Kopie geändert.');
    }
  } finally {
    await input.close();
  }
}

export async function exportMaterial({lessons, lesson, path, workspace, signal}) {
  signal?.throwIfAborted();
  const {source, material, location} = await lessons.locateMaterial(lesson, path, signal);
  if (source?.lessonId !== lesson || source.path !== path) {
    throw Error('Verwende eine bestätigte Stunden-ID und den Materialpfad aus ihrem Bestand.');
  }
  if (material.kind === 'link') throw Error('Dieses Material verweist auf eine externe Quelle ohne lokale Datei.');

  const root = await realpath(workspace);
  const entry = await sourceEntry(location);
  const interactive = material.kind === 'interactive';
  if (!(interactive ? entry.isDirectory() : entry.isFile())) throw Error('Die Materialquelle hat einen unerwarteten Typ.');
  const fromSource = relative(location, root);
  if (interactive && !isAbsolute(fromSource) && fromSource !== '..' && !fromSource.startsWith('..' + sep)) {
    throw Error('Der Arbeitsbereich muss außerhalb der Materialquelle liegen.');
  }
  signal?.throwIfAborted();
  const staging = await mkdtemp(join(root, 'material-export-'));
  const name = basename(location);
  const output = basename(staging) + '/' + name;
  try {
    await copySource(location, join(staging, name), entry, signal);
    signal?.throwIfAborted();
    return {source, ...(interactive ? {directory: output} : {directory: basename(staging), file: output})};
  } catch (error) {
    await rm(staging, {recursive: true, force: true});
    throw error;
  }
}

async function confirmActiveLesson(lessons, lesson, signal) {
  signal?.throwIfAborted();
  const active = await lessons.context();
  signal?.throwIfAborted();
  if (!active.ready || active.id !== lesson || (lessons.targetId !== undefined && lessons.targetId !== lesson)) {
    throw Error('Öffne zuerst die ausdrücklich gewählte Zielstunde.');
  }
}

export async function importPackage({lessons, lesson, directory, workspace, signal}) {
  await confirmActiveLesson(lessons, lesson, signal);
  const source = workspaceSource(await realpath(workspace), directory);
  const entry = await sourceEntry(source);
  if (!entry.isDirectory()) throw Error('Die Paketquelle muss ein Unterordner im Arbeitsbereich sein.');

  const staging = await mkdtemp(join(tmpdir(), 'tafelraum-package-import-'));
  const packageDirectory = join(staging, basename(source));
  try {
    await copySource(source, packageDirectory, entry, signal);
    const {kit} = lessons;
    const checker = join(kit.root, 'scripts', 'check-interactive-material.mjs');
    const {stdout} = await exec(kit.nodeBinary, [checker, '--source-dir', packageDirectory], {
      signal, timeout: 15_000, env: {PATH: '/usr/bin:/bin'},
    });
    const checked = JSON.parse(stdout);
    if (checked.ok !== true) throw Error('Der Kit-Checker hat das Paket nicht bestätigt.');
    if (checked.print !== null) throw Error('Druckfähige Pakete verwenden den bestehenden Arbeitsblatt-Workflow.');

    await confirmActiveLesson(lessons, lesson, signal);
    const installed = await lessons.installDigitalPackage({lesson, directory: packageDirectory, signal});
    if (installed.lesson?.id !== lesson || installed.persisted !== true || installed.verified !== true) {
      throw Error('Die Installation wurde für die Zielstunde im Materialbestand nicht bestätigt.');
    }
    return installed;
  } finally {
    await rm(staging, {recursive: true, force: true});
  }
}
