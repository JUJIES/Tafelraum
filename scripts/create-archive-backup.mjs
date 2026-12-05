import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertManagedBackupTarget, backupsPerSource, managedBackupDirectory, pruneArchiveBackups, verifyBackup } from "./prune-archive-backups.mjs";
import { archiveTar } from './archive-tar.mjs';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function optionValue(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} benötigt einen Wert.`);
  return value;
}

function safeLabel(value) {
  const normalized = value.trim().toLowerCase().replace(/[^a-z0-9äöüß_-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!normalized) throw new Error("Das Backup-Label ist leer oder ungültig.");
  return normalized;
}

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ist fehlgeschlagen (${signal ?? code}).`));
    });
  });
}

function sha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.once("error", reject);
    stream.once("end", () => resolve(hash.digest("hex")));
  });
}

export async function createArchiveBackup({
  archiveRoot = path.join(repositoryRoot, "data", "unterrichtsarchiv"),
  outputDirectory, label = "manual", managedTarget,
} = {}) {
  archiveRoot = path.resolve(archiveRoot);
  outputDirectory = path.resolve(outputDirectory ?? managedTarget?.directory
    ?? path.join(path.dirname(archiveRoot), `${path.basename(archiveRoot)}-backups`));
  if (!managedTarget && outputDirectory === managedBackupDirectory) {
    managedTarget = { directory: managedBackupDirectory, backupsPerSource };
  }
  if (managedTarget) await assertManagedBackupTarget(outputDirectory, managedTarget);
  const archiveLocation = managedTarget ? await realpath(archiveRoot) : archiveRoot;
  const outputRelativeToArchive = path.relative(archiveLocation, outputDirectory);
  if (outputRelativeToArchive === "" || (!outputRelativeToArchive.startsWith(".."+path.sep)
      && outputRelativeToArchive !== ".." && !path.isAbsolute(outputRelativeToArchive))) {
    throw new Error("Der Backup-Ordner muss außerhalb des aktiven Unterrichtsarchivs liegen.");
  }
  label = safeLabel(label);
  const archiveDocument = JSON.parse(await readFile(path.join(archiveRoot, "archive.json"), "utf8"));
  if (archiveDocument.format !== "tafelraum-unterrichtsarchiv" || archiveDocument.schemaVersion !== 1) {
    throw new Error("Die Quelle ist kein unterstütztes Tafelraum-Unterrichtsarchiv.");
  }

  await mkdir(outputDirectory, { recursive: true });
  const creationLock = path.join(outputDirectory, ".creation-lock");
  if (managedTarget) {
    await assertManagedBackupTarget(outputDirectory, managedTarget);
    await mkdir(creationLock);
  }
  let staging;
  let temporaryPath;
  try {
    const createdAt = new Date().toISOString();
    const timestamp = createdAt.replace(/[:.]/g, "-");
    const fileName = `${path.basename(archiveRoot)}-${timestamp}-${label}.tar.gz`;
    const backupPath = path.join(outputDirectory, fileName);
    if (managedTarget) staging = await mkdtemp(path.join(outputDirectory, ".creating-"));
    const candidate = staging ? path.join(staging, fileName) : backupPath;
    temporaryPath = `${candidate}.tmp-${process.pid}`;
    await run(archiveTar, ["-czf", temporaryPath, "-C", path.dirname(archiveRoot), path.basename(archiveRoot)]);
    await rename(temporaryPath, candidate);
    const checksum = await sha256(candidate);
    const backupStat = await stat(candidate);
    const metadata = {
      format: "tafelraum-unterrichtsarchiv-backup",
      schemaVersion: 1,
      createdAt,
      archiveRoot,
      archiveDirectoryName: path.basename(archiveRoot),
      backupPath,
      bytes: backupStat.size,
      sha256: checksum,
    };
    await writeFile(`${candidate}.json`, `${JSON.stringify(metadata, null, 2)}\n`, { flag: "wx" });
    await verifyBackup(candidate);
    if (managedTarget) {
      // Retention can see the new metadata only after the verified archive is in place.
      await rename(candidate, backupPath);
      await rename(`${candidate}.json`, `${backupPath}.json`);
      await pruneArchiveBackups(outputDirectory, { apply: true, managedTarget });
    }
    return metadata;
  } finally {
    try {
      if (staging) await rm(staging, { recursive: true, force: true });
      else if (temporaryPath) await rm(temporaryPath, { force: true });
    } finally {
      if (managedTarget) await rm(creationLock, { recursive: true });
    }
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv.includes("--help")) {
    console.log("node scripts/create-archive-backup.mjs [--label NAME] [--archive-root PFAD] [--output-dir PFAD]");
  } else {
    const metadata = await createArchiveBackup({
      archiveRoot: optionValue("--archive-root"),
      outputDirectory: optionValue("--output-dir"),
      label: optionValue("--label"),
    });
    console.log(JSON.stringify(metadata, null, 2));
  }
}
