// Both the write path and the read-only archive doctor use these relationships.
export function catalogHierarchyIssues(classes, { subjects, series, lessons }) {
  const classIds = new Set(classes.map(item => item.id));
  const subjectsById = new Map(subjects.map(item => [item.id, item]));
  const seriesById = new Map(series.map(item => [item.id, item]));
  const issues = [];
  function report(code, relationship, message) {
    issues.push({ code, key: JSON.stringify([code, ...relationship]), message });
  }
  for (const subject of subjects) {
    if (!classIds.has(subject.classId)) {
      report("catalog.subject-class", [subject.id, subject.classId], `Fach ${subject.id} verweist auf unbekannte Klasse ${subject.classId}.`);
    }
  }
  for (const item of series) {
    if (!classIds.has(item.classId)) {
      report("catalog.series-unknown-class", [item.id, item.classId], `Reihe ${item.id} verweist auf unbekannte Klasse ${item.classId}.`);
    }
    const subject = subjectsById.get(item.subjectId);
    if (!subject) {
      report("catalog.series-subject", [item.id, item.subjectId], `Reihe ${item.id} verweist auf unbekanntes Fach ${item.subjectId}.`);
    } else if (item.classId !== subject.classId) {
      report("catalog.series-class", [item.id, item.subjectId, item.classId, subject.classId], `Reihe ${item.id} und Fach ${item.subjectId} gehören zu verschiedenen Klassen.`);
    }
  }
  for (const lesson of lessons) {
    if (!classIds.has(lesson.classId)) {
      report("catalog.lesson-unknown-class", [lesson.id, lesson.classId], `Stunde ${lesson.id} verweist auf unbekannte Klasse ${lesson.classId}.`);
    }
    const subject = subjectsById.get(lesson.subjectId);
    const parent = seriesById.get(lesson.seriesId);
    if (!subject) {
      report("catalog.lesson-subject", [lesson.id, lesson.subjectId], `Stunde ${lesson.id} verweist auf unbekanntes Fach ${lesson.subjectId}.`);
    } else if (subject.classId !== lesson.classId) {
      report("catalog.lesson-class", [lesson.id, lesson.subjectId, lesson.classId, subject.classId], `Stunde ${lesson.id} und Fach ${lesson.subjectId} gehören zu verschiedenen Klassen.`);
    }
    if (!parent) {
      report("catalog.lesson-series", [lesson.id, lesson.seriesId], `Stunde ${lesson.id} verweist auf unbekannte Reihe ${lesson.seriesId}.`);
    } else if (parent.subjectId !== lesson.subjectId || parent.classId !== lesson.classId) {
      report("catalog.lesson-hierarchy", [lesson.id, lesson.seriesId, lesson.subjectId, lesson.classId, parent.subjectId, parent.classId], `Stunde ${lesson.id} passt nicht zur Hierarchie ihrer Reihe ${lesson.seriesId}.`);
    }
  }
  return issues;
}

const validIds = ids => Array.isArray(ids) && ids.every(id => typeof id === "string" && id.length > 0);
const validOrders = map => map && typeof map === "object" && !Array.isArray(map) && Object.values(map).every(validIds);

export function validCatalogShape(catalog) {
  return catalog
    && catalog.version === 1
    && Array.isArray(catalog.subjects)
    && Array.isArray(catalog.series)
    && Array.isArray(catalog.lessons)
    && validIds(catalog.hiddenLessonIds)
    && Array.isArray(catalog.trash)
    // Older entries can lack display metadata. The merge requires a typed key.
    && catalog.trash.every(item => ["class", "subject", "series", "lesson"].includes(item?.kind)
      && typeof item.id === "string" && item.id.length > 0)
    && orders.every(key => validOrders(catalog[key]));
}

// A browser draft owns only its explicit trash edits, including on restart.
export function mergeTrashChanges(existing, incoming, keys) {
  const changed = new Set(keys);
  const touched = item => changed.has(`${item.kind}:${item.id}`);
  return [...existing.filter(item => !touched(item)), ...incoming.filter(touched)];
}

const records = ["subjects", "series", "lessons"];
const orders = ["subjectOrderByClassId", "seriesOrderBySubjectId", "lessonOrderBySeriesId"];

// Each edit owns a record or a sibling order. Trash has separate delete/restore semantics.
export function catalogChangeKeys(before, after) {
  const keys = [];
  const changed = (a, b) => a !== b && JSON.stringify(a) !== JSON.stringify(b);
  for (const field of records) {
    if (before[field] === after[field]) continue;
    const previous = new Map(before[field].map(item => [item.id, item]));
    for (const item of after[field]) {
      if (changed(previous.get(item.id), item)) keys.push(field + ":" + item.id);
    }
  }
  for (const field of orders) {
    if (before[field] === after[field]) continue;
    for (const [id, ids] of Object.entries(after[field])) {
      if (changed(before[field][id], ids)) keys.push(field + ":" + id);
    }
  }
  return keys;
}

// Keep additions from either side. Older clients without edit keys send a full draft.
export function mergeCatalogEntries(current, incoming, keys) {
  const edited = keys === undefined ? null : new Set(keys);
  const owns = (field, id) => !edited || edited.has(field + ":" + id);
  const result = {};
  for (const field of records) {
    const merged = new Map(current[field].map(item => [item.id, item]));
    for (const item of incoming[field]) {
      if (!merged.has(item.id) || owns(field, item.id)) merged.set(item.id, item);
    }
    result[field] = [...merged.values()];
  }
  for (const field of orders) {
    const merged = {...current[field]};
    for (const [id, ids] of Object.entries(incoming[field])) {
      const confirmed = current[field][id] ?? [];
      merged[id] = [...new Set(owns(field, id) ? [...ids, ...confirmed] : [...confirmed, ...ids])];
    }
    result[field] = merged;
  }
  return result;
}

// A draft stores the full browser projection, but owns only the rows and orders
// changed by this editor. Reuse this projection during restart and server merge.
const tables = ["subjects", "series", "lessons"];
const trashKey = item => item.kind + ":" + item.id;

export function catalogEdits(before, after) {
  const edits = {};
  for (const table of tables) {
    const previous = new Map(before[table].map(row => [row.id, row]));
    for (const row of after[table]) {
      const old = previous.get(row.id);
      if (!old) edits[table + ":" + row.id] = "insert";
      else if (old !== row && JSON.stringify(old) !== JSON.stringify(row)) edits[table + ":" + row.id] = "edit";
    }
  }
  for (const table of orders) {
    for (const [id, order] of Object.entries(after[table])) {
      if (JSON.stringify(before[table][id]) !== JSON.stringify(order)) edits[table + ":" + id] = "edit";
    }
  }
  const removed = new Map(before.trash.map(row => [trashKey(row), row.deletedAt]));
  const next = new Map(after.trash.map(row => [trashKey(row), row.deletedAt]));
  for (const [key, date] of removed) if (!next.has(key)) edits["trash:" + key] = date;
  for (const [key, date] of next) if (removed.get(key) !== date) edits["trash:" + key] = "delete";
  return edits;
}

export function projectCatalogEdits(current, incoming, edits) {
  const patch = { ...incoming };
  for (const table of tables) {
    const existing = new Set(current[table].map(row => row.id));
    patch[table] = incoming[table].filter(row => {
      const action = edits[table + ":" + row.id];
      return action === "edit" || (action === "insert" && !existing.has(row.id));
    });
  }
  for (const table of orders) {
    patch[table] = Object.fromEntries(Object.entries(incoming[table])
      .filter(([id]) => edits[table + ":" + id] === "edit"));
  }
  const deleted = new Map(current.trash.map(row => [trashKey(row), row.deletedAt]));
  const trashChanges = Object.keys(edits).filter(key => key.startsWith("trash:")).map(key => key.slice(6))
    .filter(key => {
      const intent = edits["trash:" + key];
      return intent === "delete" || deleted.get(key) === intent;
    });
  return {patch, trashChanges};
}
