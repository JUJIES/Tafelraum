import { imageAnnotationGroupId } from '../../../material-removal.mjs';
import { cp, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ensureLessonMaterialBases } from '../../../archive-server.mjs';
import { snapshotPracticeMaterial } from '../../practice-material.mjs';

const germanLesson = {
  source: new URL('./assets/', import.meta.url),
  lessonId: 'lesson-water', classLabel: '8b', subject: 'Physik', series: 'Wärmelehre',
  title: 'Das Glas mit Eiswürfeln', sheet: 'glasbogen', presentation: 'wasserwelten-v12',
  intro: 'einstieg.png', observation: 'beobachtung.png', answers: 'loesungen.pdf',
};

export const lessons = {
  de: germanLesson,
  en: {
    source: new URL('./assets/en/', import.meta.url),
    lessonId: 'lesson-water-en', classLabel: '8B', subject: 'Physics', series: 'Heat',
    title: 'The glass of ice water', sheet: 'cold-glass', presentation: 'water-world',
    intro: 'question.png', observation: 'observation.png', answers: 'answer-key.pdf',
  },
};

// The guided player addresses a fixed lesson in its isolated archive.
// The hosted demo keeps distinct IDs so both languages can coexist.
export function seed(archive, data, examples, locale = 'de') {
  const lesson = locale === 'en' ? lessons.en : lessons.de;
  return seedLesson(archive, data, examples, { ...lesson, lessonId: 'lesson-water' });
}

export async function seedLesson(archive, data, examples, lessonData) {
  const { source, lessonId, classLabel, subject, series, title, sheet, presentation, intro, observation, answers } = lessonData;
  const classId = 'class-8b',
    subjectId = 'subject-physics',
    seriesId = 'series-heat';
  const catalog = data.catalog;
  data.classes.push({ id: classId, label: classLabel });
  catalog.subjects.push({ id: subjectId, classId, label: subject });
  catalog.series.push({
    id: seriesId,
    classId,
    subjectId,
    label: series,
    archiveRole: 'navigation',
  });
  const lesson = {
    id: lessonId,
    classId,
    subjectId,
    seriesId,
    title,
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
  await mkdir(materials, { recursive: true });
  for (const name of [observation, intro, answers]) await cp(new URL(name, source), join(materials, name));
  const worksheet = join(materials, 'interaktiv/' + sheet);
  await cp(new URL(sheet, source), worksheet, { recursive: true });
  await snapshotPracticeMaterial(examples, lesson.id, worksheet, worksheetBridge);
  const assets = join(materials, '..', 'assets');
  await mkdir(assets, { recursive: true });
  await cp(join(materials, intro), join(assets, 'intro.png'));
  await cp(join(materials, observation), join(assets, 'observation.png'));
  await writeFile(
    join(assets, 'manifest.json'),
    JSON.stringify({
      schemaVersion: 1,
      assets: ['intro', 'observation'].map(fileId => ({
        fileId, fileName: fileId + '.png', mimeType: 'image/png', created: 1, updatedAt: 1,
      })),
    }),
  );
  const elements = [
    {
      type: 'image',
      id: 'intro',
      fileId: 'intro',
      status: 'saved',
      scale: [1, 1],
      crop: null,
      x: 0,
      y: 0,
      width: 900,
      height: 506.25,
      angle: 0,
      opacity: 100,
      backgroundColor: 'transparent',
      strokeColor: 'transparent',
      strokeWidth: 1,
      strokeStyle: 'solid',
      fillStyle: 'solid',
      roughness: 0,
      roundness: { type: 3, value: 20 },
      version: 1,
      versionNonce: 1,
      seed: 100,
      isDeleted: false,
      locked: false,
      groupIds: [],
      frameId: null,
      boundElements: null,
      link: null,
      updated: 1,
      index: 'a0',
      customData: {
        archiveMaterialPath: base + '/' + intro,
        assetId: 'intro',
        sourceFileName: intro,
        sourceKind: 'image',
      },
    },
  ];
  {
    const id = presentation;
    const path = 'interaktiv/' + id;
    const root = join(materials, path);
    await cp(new URL(id, source), root, { recursive: true });
    const manifest = await snapshotPracticeMaterial(examples, lesson.id, root, playbackBridge);
    const width = 900,
      height = (width * manifest.defaultViewport.height) / manifest.defaultViewport.width;
    elements.push({
      type: 'rectangle',
      id: 'video',
      x: 1270,
      y: 0,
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
      versionNonce: 2,
      seed: 101,
      isDeleted: false,
      locked: false,
      groupIds: [],
      frameId: null,
      boundElements: null,
      link: null,
      updated: 1,
      index: 'a1',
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
  // Two neighbouring cards, with the question and presentation covered from the first paint.
  elements.push({
    ...elements[0], id: 'observation', fileId: 'observation', x: -1110,
    index: 'a2', seed: 102, versionNonce: 3,
    customData: {
      ...elements[0].customData, assetId: 'observation', sourceFileName: observation,
      archiveMaterialPath: base + '/' + observation,
    },
  });
  for (const [i, target] of elements.slice(0, 2).entries()) {
    const { id, x, y, width, height } = target;
    target.groupIds = [imageAnnotationGroupId(id)];
    elements.push({
      type: 'rectangle', id: id + '-cover', x, y, width, height, angle: 0,
      opacity: 100, backgroundColor: '#3e4854', strokeColor: '#3e4854', strokeWidth: 1,
      strokeStyle: 'solid', fillStyle: 'solid', roughness: 0, roundness: null,
      version: 1, versionNonce: 4 + i, seed: 103 + i, isDeleted: false, locked: false,
      groupIds: target.groupIds, frameId: null, boundElements: null, link: null,
      updated: 1, index: 'a' + (3 + i),
      customData: { role: 'image-cover', imageId: id, coverEdge: 'right', coverRect: { x: 0, y: 0, width: 1, height: 1 } },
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
      viewport: { scrollX: 1080, scrollY: 310, zoom: { value: 0.48 } },
    }),
  );
}

// Keep the assistant's package intact. Only the isolated practice frame
// gets this adapter for the film's real button and playback API.
const playbackBridge = `<script>(() => {
  addEventListener('message', event => {
    if (event.source !== parent) return;
    const type = event.data?.welcomeDemo;
    const next = document.getElementById('next');
    if (type === 'measure' && event.ports[0]) {
      const name = event.data.target;
      const target = name === 'next' ? next : name === 'lens' ? document.getElementById('lens') :
        [...document.querySelectorAll('[data-lens-target]')].find(el => el.dataset.lensTarget === name);
      if (!target) return;
      const r = target.getBoundingClientRect();
      event.ports[0].postMessage({point: {
        x: (r.left + r.width / 2) / innerWidth,
        y: (r.top + r.height / 2) / innerHeight,
      }});
    }
    if (type === 'pointer') {
      const {x, y} = event.data;
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return;
      const clientX = x * innerWidth, clientY = y * innerHeight;
      document.elementFromPoint(clientX, clientY)?.dispatchEvent(new PointerEvent('pointermove', {
        clientX, clientY, pointerType: 'mouse', isPrimary: true, bubbles: true,
      }));
    }
    if (type === 'next') next.click();
    if (type === 'restore' && event.ports[0]) {
      const step = event.data.step;
      if (!Number.isSafeInteger(step) || step < 0 || step > 3) return;
      window.tafelraumLive.applyState({step});
      event.ports[0].postMessage({step: window.tafelraumLive.getState().step});
    }
    if (type === 'pause') window.tafelraumLive.pause();
    if (type === 'resume') window.tafelraumLive.resume();
  });
})()</script>`;

// Only the rehearsal can address these two fields. Mirror the actual input
// state through the package's live API, without accessing the teacher scene.
const worksheetBridge = `<script>(() => {
  addEventListener('message', event => {
    if (event.source !== parent) return;
    const { welcomeDemo, target, value } = event.data || {};
    const live = window.tafelraumLive;
    if (welcomeDemo === 'project') return live.applyState(value);
    if (welcomeDemo !== 'field' || !event.ports[0] || !['eis','wasser'].includes(target)) return;
    const input = document.getElementById(target);
    if (typeof value === 'string') {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const r = input.getBoundingClientRect();
    event.ports[0].postMessage({
      point: { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight },
      state: live.getState(),
    });
  });
})()</script>`;
