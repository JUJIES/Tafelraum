import {mkdtemp, rm} from 'node:fs/promises';
import {basename, join} from 'node:path';
import {worksheetPaths, bindMaterialDirectory, copyMaterialSource} from './workspace-material.mjs';

// The caller authorizes the result and supplies a private, version-checked
// snapshot. Only the editable sources belong in the agent's scratch.
export async function workingCopy({staging, artifact, workspace, signal}) {
  const {id, kind, title, files} = artifact;
  const worksheet = kind === 'worksheet';
  const packages = worksheet || kind === 'interactive';
  if (kind === 'link' || !Array.isArray(files) || files.length !== (worksheet ? worksheetPaths(files[0]?.name ?? '').length : 1)
      || files.some(file => typeof file?.name !== 'string' || !file.name || /[/\\:\0]/.test(file.name) || ['.', '..'].includes(file.name)
        || file.packageFolder !== packages)) {
    throw Error('Für dieses Ergebnis gibt es keine vollständige lokale Arbeitskopie.');
  }

  signal?.throwIfAborted();
  const checkWorkspace = await bindMaterialDirectory(workspace);
  const directory = await mkdtemp(join(workspace, 'material-revision-'));
  const checkDirectory = await bindMaterialDirectory(directory);
  try {
    const paths = [];
    for (const file of files) {
      await checkWorkspace();
      await checkDirectory();
      const version = await copyMaterialSource({sourceRoot: staging, sourcePath: file.name,
        destinationRoot: directory, packageFolder: packages, signal, timeout: 30_000});
      if (version !== file.version) throw Error('Der Materialstand wurde während der Kopie geändert.');
      paths.push(basename(directory) + '/' + file.name);
    }
    await checkWorkspace();
    await checkDirectory();
    signal?.throwIfAborted();
    return {id, kind, title, ...(worksheet ? {worksheetPath: paths[0], ...(paths[1] ? {solutionPath: paths[1]} : {withoutSolution: true})} : {path: paths[0]})};
  } catch (error) {
    if (await checkWorkspace().then(checkDirectory).then(() => true, () => false)) {
      await rm(directory, {recursive: true, force: true});
    }
    throw error;
  }
}
