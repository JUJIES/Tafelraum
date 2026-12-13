import type {ExcalidrawElement} from '@excalidraw/excalidraw/element/types';
import type {CanvasInteractiveHtmlAsset} from './canvas-port';
import {lessonInteractiveMaterialUrl} from '../lesson-materials.ts';

const incompatible = () => new Error('Das HTML hat andere Eingabefelder oder eigenen Programmzustand. Die Fassung kann separat platziert werden.');

// The existing form bridge restores values by key. Only carry them between
// sources when those keys are explicit and the controls still mean the same thing.
async function formLayout(lesson:string,id:string,entry:string) {
 const response=await fetch(lessonInteractiveMaterialUrl(lesson,id,entry),{cache:'no-store'});
 if(!response.ok)throw new Error('HTML-Quelle nicht verfügbar.');
 const template=document.createElement('template');
 template.innerHTML=await response.text();
 const doc=template.content;
 if(doc.querySelector('script:not([data-tafelraum-bridge])'))throw incompatible();
 const keys=new Set<string>();
 const controls=Array.from(doc.querySelectorAll("input,textarea,select,[contenteditable]:not([contenteditable='false'])"),field=>{
  const name=field.getAttribute('data-tafelraum-state-key')||field.id||field.getAttribute('name')||field.getAttribute('aria-label');
  const key=JSON.stringify([field.localName,field.getAttribute('type')?.toLowerCase(),name]);
  if(!name||keys.has(key))throw incompatible();
  keys.add(key);
  return JSON.stringify([key,field.hasAttribute('multiple'),field.getAttribute('value'),
   Array.from(field.querySelectorAll('option'),option=>option.value)]);
 });
 return JSON.stringify(controls.sort());
}

export async function verifyHtmlReplacement(original:ExcalidrawElement,asset:CanvasInteractiveHtmlAsset,states:unknown) {
 const source=original.customData;
 if(!source?.sourceLessonId||!source.interactiveHtmlId||!source.sourceEntry)throw incompatible();
 const stored=(states as Record<string,{state?:{version?:number;fields?:unknown}}> | undefined)?.[original.id]?.state;
 if(stored && (stored.version!==1||!stored.fields))throw incompatible();
 // The lab authorizes each snapshot through the same serial teacher session.
 const before=await formLayout(source.sourceLessonId,source.interactiveHtmlId,source.sourceEntry);
 const after=await formLayout(asset.lessonId,asset.id,asset.entry);
 if(before!==after)throw incompatible();
}
