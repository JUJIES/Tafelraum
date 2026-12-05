import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { cp, lstat, mkdtemp, readFile, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { archiveDirectoryAvailable, resolveLessonMaterialBasis } from "../prototypes/surface-shell-a-b/archive-material-paths.mjs";
import { fileURLToPath,pathToFileURL } from "node:url";
import {
  interactiveMaterialFolderName,
  readInteractiveMaterialPackage,
} from "../prototypes/surface-shell-a-b/interactive-material.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function usage() {
  return `Interaktives HTML-Material in eine Tafelraum-Stunde einspielen

Pflicht:
  --lesson-id <ID>       Zielstunde im Unterrichtsarchiv
  --source-dir <Pfad>    Paketordner mit manifest.json und HTML-Einstiegspunkt

Optional:
  --archive-root <Pfad>  Standard: data/unterrichtsarchiv
  --require-print       Für Arbeitsblätter: gemeinsame A4-Seiten für neue Arbeitsblätter verlangen
  --help

Der Installer ist additiv: Ein gleichnamiges bestehendes Paket wird nur als
bereits vorhanden akzeptiert, wenn alle Dateien bytegleich sind. Abweichende
Inhalte werden nicht überschrieben.
`;
}

function parseArguments(argv) {
  const options = {
    archiveRoot: path.join(projectRoot, "data", "unterrichtsarchiv"),
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help") return { help: true };
    if (argument === "--require-print") { options.requirePrint = true; continue; }
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`Wert für ${argument} fehlt.`);
    index += 1;
    if (argument === "--lesson-id") options.lessonId = value;
    else if (argument === "--source-dir") options.sourceDirectory = path.resolve(value);
    else if (argument === "--archive-root") options.archiveRoot = path.resolve(value);
    else throw new Error(`Unbekannte Option ${argument}.`);
  }
  return options;
}

function safeArchivePath(archiveRoot, relativePath) {
  const resolvedRoot = path.resolve(archiveRoot);
  const resolvedPath = path.resolve(resolvedRoot, relativePath);
  if (!resolvedPath.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error("Materialpfad liegt außerhalb des Unterrichtsarchivs.");
  }
  return resolvedPath;
}

async function existingEntry(file) {
  try {
    return await lstat(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

async function lessonTarget(archiveRoot, lessonId) {
  const {catalog} = JSON.parse(await readFile(path.join(archiveRoot, "archive.json"), "utf8"));
  const lesson = catalog?.lessons?.find(candidate => candidate.id === lessonId);
  if (!lesson) throw new Error(`Unterricht ${lessonId} wurde nicht gefunden.`);
  const hierarchy = {class: lesson.classId, subject: lesson.subjectId, series: lesson.seriesId, lesson: lesson.id};
  if (catalog.hiddenLessonIds?.includes(lessonId) || catalog.trash?.some(item => hierarchy[item.kind] === item.id)) {
    throw new Error("Die Zielstunde ist nicht mehr verfügbar.");
  }
  const basis = resolveLessonMaterialBasis(lesson);
  if (basis.scope !== "lesson" || typeof basis.archivePath !== "string") {
    throw new Error("Interaktive Materialien benötigen eine stundenspezifische Materialbasis.");
  }
  const directory = path.join(safeArchivePath(archiveRoot, basis.archivePath), interactiveMaterialFolderName);
  return {directory, ...hierarchy, archiveSeriesId: basis.archiveSeriesId ?? lesson.seriesId};
}

async function fileDigest(filePath) {
  return createHash("sha256").update(await readFile(filePath)).digest("hex");
}

async function directoryDigest(directory) {
  const entries = [];
  async function visit(currentDirectory, relativeDirectory = "") {
    const children = await readdir(currentDirectory, { withFileTypes: true });
    children.sort((left, right) => left.name.localeCompare(right.name));
    for (const child of children) {
      const relativePath = path.posix.join(relativeDirectory, child.name);
      const absolutePath = path.join(currentDirectory, child.name);
      if (child.isDirectory()) await visit(absolutePath, relativePath);
      else if (child.isFile()) entries.push(`${relativePath}\0${await fileDigest(absolutePath)}`);
      else throw new Error(`Nicht unterstützter Paketeintrag: ${relativePath}`);
    }
  }
  await visit(directory);
  return createHash("sha256").update(entries.join("\n")).digest("hex");
}

export async function installInteractiveMaterial({ archiveRoot, lessonId, sourceDirectory, requirePrint = false }) {
  if (!lessonId) throw new Error("--lesson-id fehlt.");
  if (!sourceDirectory) throw new Error("--source-dir fehlt.");

  const resolvedArchiveRoot = path.resolve(archiveRoot);
  const initial = await lessonTarget(resolvedArchiveRoot, lessonId);
  const interactiveRoot = initial.directory;
  async function confirmTarget(directory) {
    if (!(await archiveDirectoryAvailable(resolvedArchiveRoot, directory))
        || !isDeepStrictEqual(initial, await lessonTarget(resolvedArchiveRoot, lessonId))) {
      throw new Error("Die Materialzuordnung der Zielstunde hat sich geändert.");
    }
  }

  // cp preserves a source symlink, which would otherwise become the live package.
  if (!(await lstat(sourceDirectory)).isDirectory()) throw new Error("Paketquelle ist kein regulärer Paketordner.");
  const sourcePackage = await readInteractiveMaterialPackage(sourceDirectory, path.basename(sourceDirectory), { requirePrint, checkRoom: true });
  const targetDirectory = path.join(interactiveRoot, sourcePackage.id);
  if (!(await archiveDirectoryAvailable(resolvedArchiveRoot, interactiveRoot, {create:true}))) {
    throw new Error("Materialpfad enthält einen Link oder ist kein Verzeichnis.");
  }

  // Only a missing target permits creation. A missing file inside an existing
  // package is a validation failure, never permission to replace the directory.
  const target = await existingEntry(targetDirectory);
  if (target) {
    if (!target.isDirectory()) throw new Error("Materialziel ist kein regulärer Paketordner.");
    const targetPackage = await readInteractiveMaterialPackage(targetDirectory, sourcePackage.id);
    const [sourceDigest, targetDigest] = await Promise.all([
      directoryDigest(sourceDirectory),
      directoryDigest(targetDirectory),
    ]);
    if (sourceDigest !== targetDigest) {
      throw new Error(`Material ${sourcePackage.id} existiert bereits mit anderem Inhalt; es wurde nichts überschrieben.`);
    }
    await confirmTarget(targetDirectory);
    return { created: false, lessonId, material: targetPackage, targetDirectory };
  }

  const temporaryRoot = await mkdtemp(path.join(interactiveRoot, ".install-"));
  const temporaryDirectory = path.join(temporaryRoot, sourcePackage.id);
  try {
    await cp(sourceDirectory, temporaryDirectory, { recursive: true, errorOnExist: true });
    if (!(await lstat(temporaryDirectory)).isDirectory()) throw new Error("Paketkopie ist kein regulärer Paketordner.");
    await readInteractiveMaterialPackage(temporaryDirectory, sourcePackage.id, { requirePrint, checkRoom: true });
    await confirmTarget(temporaryDirectory);
    await rename(temporaryDirectory, targetDirectory);
  } catch (error) {
    if (error?.code === "EEXIST" || error?.code === "ENOTEMPTY") {
      throw new Error(`Material ${sourcePackage.id} wurde gleichzeitig angelegt; es wurde nichts überschrieben.`);
    }
    throw error;
  } finally {
    if (await archiveDirectoryAvailable(resolvedArchiveRoot, temporaryRoot)) {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  }

  return {
    created: true,
    lessonId,
    material: await readInteractiveMaterialPackage(targetDirectory, sourcePackage.id),
    targetDirectory,
  };
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return;
  }
  const result = await installInteractiveMaterial(options);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (import.meta.main ?? (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url)) {
  await main();
}
