import { validateTutorials } from './validate-tutorials';
import type { Tutorial } from './tutorial';

const modules = import.meta.glob<Tutorial>('./tutorials/*/index.ts', { eager: true, import: 'default' });
export const tutorials = validateTutorials(modules);

const params = new URLSearchParams(location.search);
const selected = params.get('lesson') ?? tutorials[0].id;
export const lessonNumber = tutorials.findIndex((t) => t.id === selected) + 1;
if (!lessonNumber) throw Error('Unknown practice lesson');
export const activeLesson = tutorials[lessonNumber - 1];
if (document.getElementById('guide')) document.title = params.has('host') ? 'Tafelraum · ' + activeLesson.title : 'Tafelraum · Lektionen';
