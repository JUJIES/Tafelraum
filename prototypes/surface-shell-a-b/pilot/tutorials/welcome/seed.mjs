import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ensureLessonMaterialBases } from '../../../archive-server.mjs';

const packages = ['intro', 'video', 'blatt', 'loesung', 'duell'];
const source = new URL('./assets/', import.meta.url);

export async function addMechanics(archive, data, examples) {
  const classId = 'class-8b',
    subjectId = 'subject-physics',
    seriesId = 'series-motion';
  const catalog = data.catalog;
  data.classes.push({ id: classId, label: '8b' });
  catalog.subjects.push({ id: subjectId, classId, label: 'Physik' });
  catalog.series.push({
    id: seriesId,
    classId,
    subjectId,
    label: 'Mechanik – Bewegung im Alltag',
    archiveRole: 'navigation',
  });
  const lesson = {
    id: 'lesson-speed',
    classId,
    subjectId,
    seriesId,
    title: 'Wie schnell bist du eigentlich?',
    metadata: { scheduledFor: null },
    seed: { prompt: '', showTransportImage: false },
  };
  catalog.lessons.push(lesson);
  catalog.subjectOrderByClassId[classId] = [subjectId];
  catalog.seriesOrderBySubjectId[subjectId] = [seriesId];
  catalog.lessonOrderBySeriesId[seriesId] = [lesson.id];
  data.catalog = ensureLessonMaterialBases(catalog);
  const base = data.catalog.lessons.find((item) => item.id === lesson.id).materialBasis.archivePath;
  const materials = join(archive, base);
  await cp(source, join(materials, 'interaktiv'), { recursive: true });
  const elements = [];
  for (const [i, id] of packages.entries()) {
    const path = 'interaktiv/' + id;
    const manifest = JSON.parse(await readFile(join(materials, path, 'manifest.json'), 'utf8'));
    if (manifest.id !== id || manifest.entry !== 'index.html') throw Error('Invalid welcome material ' + id);
    for (const file of await readdir(join(materials, path), { withFileTypes: true })) {
      if (!file.isFile() || !/^(?:index\.html|[\w-]+\.(?:js|css))$/.test(file.name)) continue;
      const text = await readFile(join(materials, path, file.name), 'utf8');
      examples.set(
        '/api/archive/lessons/' + lesson.id + '/materials/interactive/' + id + '/' + file.name,
        file.name === 'index.html' ? text + playbackBridge : text,
      );
    }
    if (id === 'duell') continue;
    const width = 900,
      height = (width * manifest.defaultViewport.height) / manifest.defaultViewport.width;
    elements.push({
      type: 'rectangle',
      id: ['intro', 'video', 'sheet', 'answer'][i],
      x: (i % 2) * 1010,
      y: Math.floor(i / 2) * 635,
      width,
      height,
      angle: 0,
      opacity: 100,
      backgroundColor: 'transparent',
      strokeColor: 'transparent',
      strokeWidth: 1,
      strokeStyle: 'solid',
      fillStyle: 'solid',
      roughness: 0,
      roundness: { type: 3, value: 14 },
      version: 1,
      versionNonce: i + 1,
      seed: 100 + i,
      isDeleted: false,
      locked: false,
      groupIds: [],
      frameId: null,
      boundElements: null,
      link: null,
      updated: 1,
      index: 'a' + i,
      customData: {
        archiveMaterialPath: base + '/' + path,
        materialKind: 'interactive-html',
        interactiveHtmlContentZoom: 1,
        interactiveHtmlFrameLayout: 'content',
        interactiveHtmlId: id,
        sourceEntry: manifest.entry,
        sourceLessonId: lesson.id,
        sourceTitle: manifest.title,
      },
    });
  }
  const board = join(materials, '..', 'board');
  await mkdir(board, { recursive: true });
  await writeFile(
    join(board, 'scene.json'),
    JSON.stringify({
      schemaVersion: 1,
      elements,
      files: {},
      viewport: { scrollX: 65, scrollY: 100, zoom: { value: 0.43 } },
    }),
  );
}

// Keep the assistant's original packages byte-for-byte intact. This adapter
// belongs only to the sandboxed preview and accepts no arbitrary selectors.
const playbackBridge = `<script>addEventListener('message', event => {
  if (event.source !== parent) return;
  const type = event.data?.welcomeDemo;
  const quiz = {blue:'1',orange:'3',resolve:'step'};
  if (['blue','orange','resolve'].includes(type)) document.querySelector('[data-action="'+quiz[type]+'"]')?.click();
  if (type === 'play' || type === 'pause') window.tafelraumPlayback?.execute({ type });
})</script>`;
