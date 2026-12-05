import { lstat, mkdir } from "node:fs/promises";
import path from "node:path";

export function isSafeSegment(value) {
  return typeof value === "string" && value !== "." && value !== ".." && /^[a-zA-Z0-9._-]+$/.test(value);
}

export function safeSegment(value) {
  if (!isSafeSegment(value)) {
    throw new Error("Ungültige Archiv-ID.");
  }
  return value;
}

export function lessonMaterialArchivePath(lesson) {
  return path.posix.join(
    "faecher",
    safeSegment(lesson.subjectId),
    "reihen",
    safeSegment(lesson.seriesId),
    "stunden",
    safeSegment(lesson.id),
    "material",
  );
}

export function ownLessonMaterialBasis(lesson) {
  return {
    archiveSeriesId: lesson.seriesId,
    archivePath: lessonMaterialArchivePath(lesson),
    scope: "lesson",
  };
}

// Older catalogs can omit the basis. Never reinterpret an existing legacy assignment.
export function resolveLessonMaterialBasis(lesson) {
  return lesson.materialBasis ?? ownLessonMaterialBasis(lesson);
}

// The selected archive root is trusted. Never descend through a link below it,
// including an ancestor of the material basis. Only installers may create paths.
export async function archiveDirectoryAvailable(root, directory, {create = false} = {}) {
  const relative = path.relative(root, directory);
  if (!relative) return true;
  if (path.isAbsolute(relative) || relative.split(path.sep)[0] === "..") return false;
  let current = root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    try {
      if (!(await lstat(current)).isDirectory()) return false;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      if (!create) return false;
      try {
        await mkdir(current);
      } catch (conflict) {
        if (conflict.code !== "EEXIST") throw conflict;
        if (!(await lstat(current)).isDirectory()) return false;
      }
    }
  }
  return true;
}
