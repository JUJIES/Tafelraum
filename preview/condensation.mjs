// Take the same validated lesson as the desktop welcome tour. The public board
// starts after the reveal, with a blank worksheet and no rehearsal adapters.
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {seed, germanLesson} from '../prototypes/surface-shell-a-b/pilot/tutorials/welcome/seed.mjs';

export const lessons = {
  de: germanLesson,
  en: {
    source: new URL('./english/', import.meta.url),
    lessonId: 'lesson-water-en', classLabel: '8B', subject: 'Physics', series: 'Heat',
    title: 'The glass of ice water', sheet: 'cold-glass', presentation: 'water-world',
    intro: 'question.png', observation: 'observation.png', answers: 'answer-key.pdf',
  },
};

export async function addCondensation(root, archive, data) {
  const packages = new Map();
  await seed(root, archive, packages, data);
  const lesson = archive.catalog.lessons.find(item => item.id === data.lessonId);
  const base = lesson.materialBasis.archivePath;
  const path = join(root,base,'../board/scene.json');
  const board = JSON.parse(await readFile(path));
  board.elements = board.elements.filter(el => el.customData.role !== 'image-cover');
  for (const el of board.elements) el.groupIds = [];
  const film = board.elements.find(el => el.id === 'video');
  // Keep the two prompts together above the presentation. Leave a full
  // column for the editable page so its fields are reachable on first open.
  for(const image of board.elements.filter(el=>el.type==='image')){
    Object.assign(image,{x:image.id==='intro'?470:0,width:430,height:430*9/16});
  }
  Object.assign(film,{x:0,y:280});
  const sheet = packages.get(`/api/archive/lessons/${lesson.id}/materials/interactive/${data.sheet}/index.html`).manifest;
  const {width,height} = sheet.defaultViewport;
  board.elements.push({
    ...film, id:'worksheet', index:'a3', seed:104, versionNonce:5,
    x:950, y:0, width:556, height:556*height/width,
    customData:{...film.customData,archiveMaterialPath:base+'/interaktiv/'+sheet.id,
      interactiveHtmlId:sheet.id,sourceEntry:sheet.entry,sourceTitle:sheet.title,
      interactiveHtmlPageOrientation:'portrait'},
  });
  board.clips = [{id:'water-sheet',number:1,kind:'material',elementId:'worksheet'}];
  await writeFile(path, JSON.stringify(board));
  return [...packages.keys()];
}
