import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, dirname, isAbsolute, join, relative, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {serverModule} from './host-layout.mjs';

const {interactiveMaterialMaxBytes, interactiveMaterialMaxFiles, interactiveMaterialMaxMediaBytes}
  = await import(serverModule('interactive-material.mjs'));
const exec = promisify(execFile);
const copyScript = fileURLToPath(new URL('./workspace-copy.py', import.meta.url));
// Match the archive's single-file request budget. HTML packages share a lower budget.
const maxSingleFileBytes = 4 * 1024 * 1024 * 1024;

function packageSource(directory) {
  if (typeof directory !== 'string' || /[\\:\0]/.test(directory)
      || directory.split('/').some(part => !part || part === '.' || part === '..')) {
    throw Error('Verwende einen relativen Paketunterordner im Arbeitsbereich.');
  }
  return directory;
}

function isWithin(parent, path) {
  const local = relative(parent, path);
  return !isAbsolute(local) && local !== '..' && !local.startsWith('..' + sep);
}

export async function copyMaterialSource({sourceRoot, sourcePath, destinationRoot, outer = '', packageFolder, signal, timeout}) {
  signal?.throwIfAborted();
  const maxFiles = packageFolder ? interactiveMaterialMaxFiles : 1;
  const maxBytes = packageFolder ? interactiveMaterialMaxBytes + interactiveMaterialMaxMediaBytes : maxSingleFileBytes;
  try {
    await exec('/usr/bin/python3', [
      '-I', '-S', copyScript, sourceRoot, sourcePath, destinationRoot, outer,
      packageFolder ? 'package' : 'file', String(maxFiles), String(maxBytes),
    ], {signal, timeout});
  } catch (error) {
    if (error.stderr?.trim() && !signal?.aborted) throw Error(error.stderr.trim());
    throw error;
  }
}

export async function exportMaterial({lessons, lesson, path, workspace, signal}) {
  signal?.throwIfAborted();
  const {source, material, location} = await lessons.locateMaterial(lesson, path, signal);
  if (source?.lessonId !== lesson || source.path !== path) {
    throw Error('Verwende eine bestätigte Stunden-ID und den Materialpfad aus ihrem Bestand.');
  }
  if (material.kind === 'link') throw Error('Dieses Material verweist auf eine externe Quelle ohne lokale Datei.');

  const packageFolder = material.kind === 'interactive';
  if (packageFolder && isWithin(location, workspace)) {
    throw Error('Der Arbeitsbereich muss außerhalb der Materialquelle liegen.');
  }
  const outer = 'material-export-' + randomUUID();
  const name = basename(location);
  const output = outer + '/' + name;
  await copyMaterialSource({
    sourceRoot: dirname(location), sourcePath: name, destinationRoot: workspace, outer, packageFolder, signal,
  });
  return {source, ...(packageFolder ? {directory: output} : {directory: outer, file: output})};
}

export async function snapshotPackage({workspace, directory, staging, signal}) {
  const sourcePath = packageSource(directory);
  if (isWithin(workspace, staging)) {
    throw Error('Paketkopien benötigen einen geschützten Zielordner außerhalb des Arbeitsbereichs.');
  }
  await copyMaterialSource({sourceRoot: workspace, sourcePath, destinationRoot: staging, packageFolder: true, signal});
  return join(staging, basename(sourcePath));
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
  const staging = await mkdtemp(join(await realpath(tmpdir()), 'tafelraum-package-import-'));
  try {
    const packageDirectory = await snapshotPackage({workspace, directory, staging, signal});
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
