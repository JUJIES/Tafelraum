import {helperPython} from './host-layout.mjs';
import {execFile} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {lstat, mkdtemp, readFile, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, isAbsolute, join, relative, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {serverModule} from './host-layout.mjs';
import {confirmedMaterial} from './lesson-references.mjs';

const {interactiveMaterialFolderName, interactiveMaterialMaxBytes, interactiveMaterialMaxFiles, interactiveMaterialMaxMediaBytes}
  = await import(serverModule('interactive-material.mjs'));
const exec = promisify(execFile);
const copyScript = fileURLToPath(new URL('./workspace-copy.py', import.meta.url));
// Match the archive's single-file request budget. HTML packages share a lower budget.
const maxSingleFileBytes = 4 * 1024 * 1024 * 1024;

// A missing solution must never turn a legacy pair into an intentional single.
const worksheetUuid = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
export const archivedWorksheetPath = new RegExp('^' + interactiveMaterialFolderName + '/live-kit-(?:single-)?' + worksheetUuid + '$');
const singleWorksheet = new RegExp('^live-kit-single-' + worksheetUuid + '$');

export function worksheetPaths(path) {
  return singleWorksheet.test(basename(path)) ? [path] : [path, path + '-loesung'];
}

export function materialWriteProof(result, lessonId) {
  if (result?.lesson?.id !== lessonId) return;
  const direct = confirmedMaterial(result, lessonId);
  if (direct) return direct;
  // The HTML installer reports a package-relative path. The archive listing
  // is the authority for the corresponding lesson-relative material path.
  const id = result.result?.material?.id;
  if (!result.persisted || !result.verified || result.result?.lessonId !== lessonId || !id) return;
  const path = interactiveMaterialFolderName + '/' + id;
  const material = result.materials?.find(item => item.kind === 'interactive' && item.id === id && item.path === path);
  if (material) return {kind: 'material', lessonId, path, title: material.displayName ?? material.name};
}

// Keep the receipt on the turn even when the tool reply is lost. A failure
// after dispatch is ambiguous, including an abort or a failed receipt write.
export function effectRecorder(recordEffect, discardPending) {
  const dispatched = new Map();
  const operationKey = (effect, key) => JSON.stringify([effect.kind, effect.lessonId, key]);
  async function mutation(effect, key, signal, run, evidence, {repeatable = false, beforeDispatch} = {}) {
    if (!recordEffect) {
      if (beforeDispatch) await beforeDispatch();
      return await run();
    }
    const operation = operationKey(effect, key);
    signal?.throwIfAborted();
    if (dispatched.has(operation)) throw Error('Dieser Schritt wurde bereits ausgelöst. Prüfe zuerst den gespeicherten Stand.');
    const receipt = {...effect, id: randomUUID()};
    dispatched.set(operation, receipt);
    try {
      await recordEffect({...receipt, status: 'pending'});
    } catch (error) {
      dispatched.delete(operation);
      throw error;
    }
    // Recheck after the journal write. Only this phase is known not to
    // have sent a command. Once run starts, a lost reply must block retries.
    try {
      signal?.throwIfAborted();
      if (beforeDispatch) await beforeDispatch();
      signal?.throwIfAborted();
    } catch (error) {
      await discardPending?.(receipt.id);
      dispatched.delete(operation);
      throw error;
    }
    try {
      const result = await run();
      const proof = evidence(result);
      if (!proof) throw Error('Die Wirkung konnte nicht bestätigt werden.');
      await recordEffect({...receipt, ...proof, status: 'confirmed'});
      if (repeatable) dispatched.delete(operation);
      else receipt.status = 'confirmed';
      return result;
    } catch (error) {
      await recordEffect({...receipt, status: 'uncertain'}).catch(() => {});
      if (signal?.aborted) throw error;
      throw new Error('Wirkung unbestätigt. Prüfe den Bestand vor einem weiteren Versuch. ' + error.message, {cause: error});
    }
  }

  mutation.confirmObserved = async (effect, key, signal, proof) => {
    if (!recordEffect) return;
    signal?.throwIfAborted();
    const operation = operationKey(effect, key);
    const previous = dispatched.get(operation);
    if (previous?.status === 'confirmed') return;
    const receipt = {...effect, id: previous?.id ?? randomUUID(), ...proof, status: 'confirmed'};
    await recordEffect(receipt);
    dispatched.set(operation, receipt);
  };
  return mutation;
}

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

// Keep each component relative to the selected root. Joining before this
// validation would erase traversal or let a foreign material basis stand in.
export function archiveMaterialPath(basis, path) {
  for (const value of [basis, path]) {
    if (typeof value !== 'string' || /[\\\0]/.test(value)
        || value.split('/').some(part => !part || part === '.' || part === '..')) {
      throw Error('Unerwarteter Archivmaterialpfad.');
    }
  }
  return basis + '/' + path;
}

export async function bindMaterialDirectory(directory) {
  const identity = await lstat(directory);
  if (!identity.isDirectory() || await realpath(directory) !== directory) {
    throw Error('Materialwurzeln müssen kanonisch sein. Symbolische Links sind nicht erlaubt.');
  }
  return async () => {
    const current = await lstat(directory);
    if (!current.isDirectory() || current.dev !== identity.dev || current.ino !== identity.ino
        || await realpath(directory) !== directory) {
      throw Error('Die Materialwurzel wurde ausgetauscht.');
    }
    return {dev: identity.dev, ino: identity.ino};
  };
}

// Private staging and scratch are siblings on the same filesystem. Publish
// only complete files, with descriptor-relative, no-replace semantics.
export async function publishMediaFile(staging, name, workspace, checkWorkspace, signal) {
  const {dev, ino} = await checkWorkspace();
  signal.throwIfAborted();
  await exec(helperPython, ['-I', '-S', '-B', copyScript, '--publish', staging, name, workspace, String(dev), String(ino)],
    {signal, timeout: 10000});
}

export async function withMaterialStaging(prefix, use, stagingRoot) {
  if (stagingRoot) await bindMaterialDirectory(stagingRoot);
  const staging = await mkdtemp(join(stagingRoot ?? await realpath(tmpdir()), prefix));
  try {
    return await use(staging);
  } finally {
    await rm(staging, {recursive: true, force: true});
  }
}

export async function withMaterialSnapshot(options, use) {
  return withMaterialStaging('tafelraum-material-snapshot-', async staging => {
    const version = await copyMaterialSource({...options, destinationRoot: staging});
    options.signal?.throwIfAborted();
    return await use(join(staging, basename(options.sourcePath)), version);
  }, options.stagingRoot);
}

export async function copyMaterialSource({sourceRoot, sourcePath, destinationRoot, outer = '', packageFolder, signal, timeout, maxBytes = packageFolder
  ? interactiveMaterialMaxBytes + interactiveMaterialMaxMediaBytes : maxSingleFileBytes}) {
  signal?.throwIfAborted();
  const maxFiles = packageFolder ? interactiveMaterialMaxFiles : 1;
  try {
    const {stdout} = await exec(helperPython, [
      '-I', '-S', '-B', copyScript, sourceRoot, sourcePath, destinationRoot, outer,
      packageFolder ? 'package' : 'file', String(maxFiles), String(maxBytes),
    ], {signal, timeout});
    if (!/^h:[a-f0-9]{64}$/.test(stdout.trim())) throw Error('Ungültige Materialversion.');
    return stdout.trim();
  } catch (error) {
    if (error.stderr?.trim() && !signal?.aborted) throw Error(error.stderr.trim());
    throw error;
  }
}

// A listing is not a content read. Hash only authorized, actually used files
// through the same descriptor-based reader that produced the agent's copy.
export async function materialVersion(sourceRoot, basis, item, content = false) {
  const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  if (!content) return 'm:' + hash([item.kind, item.id, item.name, item.displayName, item.size, item.modifiedAt, item.url]);
  if (item.kind === 'link') return 'h:' + hash(['link', item.url]);
  return copyMaterialSource({sourceRoot, sourcePath: archiveMaterialPath(basis, item.path),
    destinationRoot: '', packageFolder: item.kind === 'interactive', timeout: 30_000});
}

export async function exportMaterial({lessons, lesson, path, workspace, signal}) {
  signal?.throwIfAborted();
  const {source, material, sourceRoot, sourcePath} = await lessons.locateMaterial(lesson, path, signal);
  if (source?.lessonId !== lesson || source.path !== path) {
    throw Error('Verwende eine bestätigte Stunden-ID und den Materialpfad aus ihrem Bestand.');
  }
  if (material.kind === 'link') throw Error('Dieses Material verweist auf eine externe Quelle ohne lokale Datei.');

  const checkWorkspace = await bindMaterialDirectory(workspace);
  const packageFolder = material.kind === 'interactive';
  if (packageFolder && isWithin(join(sourceRoot, sourcePath), workspace)) {
    throw Error('Der Arbeitsbereich muss außerhalb der Materialquelle liegen.');
  }
  const outer = 'material-export-' + randomUUID();
  const name = basename(sourcePath);
  const output = outer + '/' + name;
  const version = await copyMaterialSource({
    sourceRoot, sourcePath, destinationRoot: workspace, outer, packageFolder, signal,
  });
  await checkWorkspace();
  signal?.throwIfAborted();
  return {source, materialVersion: version, ...(packageFolder ? {directory: output} : {directory: outer, file: output})};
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
  if (!active.ready || active.id !== lesson || ('targetId' in lessons && lessons.targetId !== lesson)) {
    throw Error('Öffne zuerst die ausdrücklich gewählte Zielstunde.');
  }
}

export async function checkDigitalPackage(kit, packageDirectory, signal) {
  const checker = join(kit.root, 'scripts', 'check-interactive-material.mjs');
  const {stdout} = await exec(kit.nodeBinary, [checker, '--source-dir', packageDirectory, '--list-files'], {
    signal, timeout: 15_000, env: {PATH: '/usr/bin:/bin'},
  });
  const checked = JSON.parse(stdout);
  if (checked.ok !== true) throw Error('Der Kit-Checker hat das Paket nicht bestätigt.');
  if (checked.print !== null) throw Error('Druckfähige Pakete verwenden den bestehenden Arbeitsblatt-Workflow.');
  // A script can create a canvas at load time. Static native HTML and SVG
  // require no density transition, including printed-page markup.
  const entry = await readFile(join(packageDirectory, checked.entry), {encoding:'utf8', signal});
  const verifyZoom = checked.displayDensity === 'v1' || /<(?:canvas|script)\b|data-tafelraum-(?:surface|paint)/i.test(entry);
  return {id: checked.id, files: checked.files, defaultViewport: checked.defaultViewport, verifyZoom};
}

export async function importPackage({lessons, lesson, directory, workspace, signal}) {
  await confirmActiveLesson(lessons, lesson, signal);
  const checkWorkspace = await bindMaterialDirectory(workspace);
  return withMaterialStaging('tafelraum-package-import-', async staging => {
    await checkWorkspace();
    const packageDirectory = await snapshotPackage({workspace, directory, staging, signal});
    const {verifyZoom} = await checkDigitalPackage(lessons.kit, packageDirectory, signal);
    if (verifyZoom) {
      const {inspectMaterial} = await import('./material-browser.mjs');
      await inspectMaterial({workspace: staging, directory: basename(packageDirectory), actions:[{type:'read'}], signal, verifyZoom});
    }

    await checkWorkspace();
    await confirmActiveLesson(lessons, lesson, signal);
    const installed = await lessons.installDigitalPackage({lesson, directory: packageDirectory, signal});
    if (installed.lesson?.id !== lesson || installed.persisted !== true || installed.verified !== true) {
      throw Error('Die Installation wurde für die Zielstunde im Materialbestand nicht bestätigt.');
    }
    return installed;
  }, lessons.stagingRoot);
}
