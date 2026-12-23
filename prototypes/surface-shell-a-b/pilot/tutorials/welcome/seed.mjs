import { cp, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ensureLessonMaterialBases } from '../../../archive-server.mjs';
import { snapshotPracticeMaterial } from '../../practice-material.mjs';

const source = new URL('./assets/', import.meta.url);

export async function seed(archive, data, examples) {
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
  await mkdir(materials, { recursive: true });
  for (const name of ['einstieg.png', 'uebung.pdf']) await cp(new URL(name, source), join(materials, name));
  const assets = join(materials, '..', 'assets');
  await mkdir(assets, { recursive: true });
  await cp(join(materials, 'einstieg.png'), join(assets, 'intro.png'));
  await writeFile(
    join(assets, 'manifest.json'),
    JSON.stringify({
      schemaVersion: 1,
      assets: [{ fileId: 'intro', fileName: 'intro.png', mimeType: 'image/png', created: 1, updatedAt: 1 }],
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
        archiveMaterialPath: base + '/einstieg.png',
        assetId: 'intro',
        sourceFileName: 'einstieg.png',
        sourceKind: 'image',
      },
    },
  ];
  for (const [i, {id, frame, y, bridge}] of [
    {id: 'laufvergleich', frame: 'video', y: 0, bridge: playbackBridge},
    {id: 'tempo-rechenweg-v3', frame: 'calculation', y: 620, bridge: calculationBridge},
  ].entries()) {
    const path = 'interaktiv/' + id;
    const root = join(materials, path);
    await cp(new URL(id, source), root, { recursive: true });
    const manifest = await snapshotPracticeMaterial(examples, lesson.id, root, bridge);
    const width = 900,
      height = (width * manifest.defaultViewport.height) / manifest.defaultViewport.width;
    elements.push({
      type: 'rectangle',
      id: frame,
      x: 1010,
      y,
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
      versionNonce: 2 + i,
      seed: 101 + i,
      isDeleted: false,
      locked: false,
      groupIds: [],
      frameId: null,
      boundElements: null,
      link: null,
      updated: 1,
      index: 'a' + (i + 1),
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
function bridge(control, actions) {
  return `<script>(() => {
    const control = ${JSON.stringify(control)};
    const center = id => {
      const r = document.getElementById(id).getBoundingClientRect();
      return { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight };
    };
    addEventListener('message', event => {
      if (event.source !== parent) return;
      const type = event.data?.welcomeDemo;
      if (type === 'measure' && event.ports[0]) {
        event.ports[0].postMessage({ [control]: center(control) });
        return;
      }
      ${actions}
    });
  })()</script>`;
}

const playbackBridge = bridge('play', `
  const play = document.getElementById('play');
  if (type === 'play') play.click();
  if (type === 'pause' && play.textContent === 'Pause') play.click();
  if (type === 'resume' && play.textContent === 'Weiter') play.click();
`);

const calculationBridge = bridge('next', `
  if (type === 'next') document.getElementById('next').click();
  if (type === 'restore' && event.ports[0]) {
    const step = event.data.step;
    if (!Number.isSafeInteger(step) || step < 0) return;
    window.tafelraumLive.applyState({step, paused: true, elapsed: 10000});
    window.tafelraumLive.resume();
    event.ports[0].postMessage({step: window.tafelraumLive.getState().step});
  }
  if (type === 'pause') window.tafelraumLive.pause();
  if (type === 'resume') window.tafelraumLive.resume();
`);
