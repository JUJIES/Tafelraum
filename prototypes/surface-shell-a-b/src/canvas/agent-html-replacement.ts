import type {ExcalidrawElement} from '@excalidraw/excalidraw/element/types';
import type {JsonValue} from '../../../../shared/live-canvas/protocol';
import {installInteractiveHtmlStateBridge} from '../../interactive-html-state-bridge.mjs';
import {isHtmlPlayback} from './interactive-html-live.ts';
import type {CanvasInteractiveHtmlAsset} from './canvas-port';
import type {StoredInteractiveHtmlStates} from './interactive-html-persistence';
import {lessonInteractiveMaterialUrl} from '../lesson-materials.ts';

type Decision = {risk:boolean; state:JsonValue | undefined};
const reset = (risk:boolean):Decision => ({risk, state:undefined});

async function readSource(lesson:string,id:string,entry:string) {
  const response=await fetch(lessonInteractiveMaterialUrl(lesson,id,entry),{cache:'no-store'});
  if(!response.ok)throw new Error('HTML-Quelle nicht verfügbar.');
  return response.text();
}

function inspect(html:string) {
  const template=document.createElement('template');
  template.innerHTML=html;
  const root=template.content;
  root.querySelectorAll('script[data-tafelraum-bridge],style,link[rel="stylesheet"]').forEach(node=>node.remove());
  root.querySelectorAll('[style]').forEach(node=>node.removeAttribute('style'));
  const api=installInteractiveHtmlStateBridge(root);
  const bases=new Set<string>(), repeated=new Set<string>();
  for(const {base} of api.controls){
    if(bases.has(base))repeated.add(base);
    bases.add(base);
  }
  const controls=new Map(api.controls.map(({key,element,base,explicit})=>
    [key,{element,base,stable:explicit&&!repeated.has(base)}]));
  return {api,controls,markup:template.innerHTML,external:!!root.querySelector('script[src]')};
}

function isRecord(value:JsonValue):value is Record<string,JsonValue> {
  return !!value && typeof value==='object' && !Array.isArray(value);
}

function sameAnswer(a:JsonValue,b:JsonValue|undefined){
  if(!b||!isRecord(a)||!isRecord(b)||a.kind!==b.kind)return false;
  // Multi-select options can change order without losing a selection.
  if(a.kind==='selected'&&Array.isArray(a.value)&&Array.isArray(b.value)){
    return JSON.stringify([...a.value].sort())===JSON.stringify([...b.value].sort());
  }
  return a.value===b.value;
}

// A bridge snapshot includes the entire blank form. Only edits relative to the
// original should override the new template, including deliberately cleared text.
export function planHtmlReplacement(source:string,target:string,stored:JsonValue,playback=false):Decision {
  const before=inspect(source), after=inspect(target);
  const sameMarkup=before.markup===after.markup;
  if(!isRecord(stored)||stored.version!==1||!isRecord(stored.fields)||Object.keys(stored).length!==2){
    // Package-owned state has no general migration contract. A purely visual
    // change with the same inline program can retain the complete payload.
    if(sameMarkup&&!before.external&&!after.external)return {risk:false,state:stored};
    // Only the player protocol gives "position" a known meaning. Additional
    // fields (including lesson responses) may be irreplaceable.
    if(playback && isRecord(stored) && stored.version===1 && Object.keys(stored).length===2
      && typeof stored.position==='number' && Number.isFinite(stored.position) && stored.position>=0)return reset(false);
    return reset(stored!==null && stored!=='' && !(typeof stored==='object' && !Object.keys(stored).length));
  }

  const defaults=before.api.getState?.().fields??{};
  const answers:Record<string,JsonValue>={};
  let risk=false;
  for(const [key,entry] of Object.entries(stored.fields)){
    if(sameAnswer(entry,defaults[key]))continue;
    const old=before.controls.get(key), next=after.controls.get(key);
    // Ordinal keys can shift when a sibling is inserted. Do not silently
    // attach an answer to a different question.
    if(!old||!next||old.base!==next.base||!isRecord(entry)
      || (!sameMarkup&&(!old.stable||!next.stable))
      || (entry.kind==='checked' && (old.element as HTMLInputElement).value!==(next.element as HTMLInputElement).value)
      || (next.element instanceof HTMLInputElement && next.element.type==='file')){
      risk=true;
      continue;
    }
    answers[key]=entry;
  }
  // Round trip in inert DOM catches removed options, clamped ranges and
  // incompatible input types without executing scripts or loading resources.
  const state={version:1,fields:answers};
  after.api.applyState?.(state);
  let result=after.api.getState?.();
  let retry=false;
  for(const [key,entry] of Object.entries(answers)){
    if(!sameAnswer(entry,result?.fields[key])){
      risk=true;
      delete answers[key];
      retry=true;
    }
  }
  if(retry){
    const fresh=inspect(target);
    fresh.api.applyState?.(state);
    result=fresh.api.getState?.();
  }
  return {risk,state:result};
}

export async function verifyHtmlReplacement(original:ExcalidrawElement,asset:CanvasInteractiveHtmlAsset,states:unknown):Promise<Decision> {
  const stored=(states as StoredInteractiveHtmlStates | undefined)?.[original.id]?.state;
  if(stored==null)return reset(false);
  const source=original.customData;
  if(!source?.sourceLessonId||!source.interactiveHtmlId||!source.sourceEntry)return reset(true);
  // The lab authorizes each snapshot through the same serial teacher session.
  const before=await readSource(source.sourceLessonId,source.interactiveHtmlId,source.sourceEntry);
  const after=await readSource(asset.lessonId,asset.id,asset.entry);
  return planHtmlReplacement(before,after,stored,isHtmlPlayback(original.id));
}
