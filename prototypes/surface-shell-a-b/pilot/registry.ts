import { t } from '../src/i18n';
import { validateTutorials } from './validate-tutorials';
import type { Tutorial } from './tutorial';

// Eager globs also emit CSS and audio for unused modules. Keep the placement
// reference out of regular builds while retaining the isolated authoring checks.
const modules = import.meta.glob<Tutorial>(
  ['./tutorials/*/index.ts', '!./tutorials/materials/index.ts'],
  { eager: true, import: 'default' },
);
if (import.meta.env.MODE === 'practice-reference')
  modules['./tutorials/materials/index.ts'] = (await import('./tutorials/materials/index')).default;
export const tutorials = validateTutorials(modules);

const params = new URLSearchParams(location.search);
const selected = params.get('lesson') ?? tutorials[0].id;
export const lessonNumber = tutorials.findIndex((t) => t.id === selected) + 1;
if (!lessonNumber) throw Error('Unknown practice lesson');
export const activeLesson = tutorials[lessonNumber - 1];
if (document.getElementById('guide')) document.title = params.has('host') ? 'Tafelraum · ' + activeLesson.title : 'Tafelraum · ' + t('Lektionen');
