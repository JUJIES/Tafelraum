import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ensureLessonMaterialBases } from '../../../archive-server.mjs';

export async function seed(archive, data, _examples, locale) {
  const lesson = {
    id: 'lesson-day-night',
    classId: 'class-start',
    subjectId: 'subject-start',
    seriesId: 'series-start',
    title: locale === 'en' ? 'Day and night' : 'Tag und Nacht',
    metadata: { scheduledFor: null },
    seed: { prompt: '', showTransportImage: false },
  };
  data.catalog.lessons.push(lesson);
  data.catalog.lessonOrderBySeriesId[lesson.seriesId].push(lesson.id);
  data.catalog = ensureLessonMaterialBases(data.catalog);
  const base = data.catalog.lessons.find((item) => item.id === lesson.id).materialBasis.archivePath;
  const materials = join(archive, base);
  await mkdir(materials, { recursive: true });
  for (const name of ['Morgen.png', 'Nacht.png'])
    await copyFile(new URL('./assets/' + name, import.meta.url), join(materials, name));
}
