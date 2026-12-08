import {flushSync} from 'react-dom';
import {convertToExcalidrawElements,newElementWith,FONT_FAMILY,CaptureUpdateAction} from '@excalidraw/excalidraw';
import type {ExcalidrawImperativeAPI} from '@excalidraw/excalidraw/types';
import type {ExcalidrawElement} from '@excalidraw/excalidraw/element/types';
import {isSelectionOnly,readCanvasAgentCommand,type AgentCommand} from '../../canvas-agent-protocol.mjs';
import {transformMaterialBundle} from './material-transform';
import {areaClipElementId,assignMaterialClip,bindAreaClip,canBeMaterialClipElement,isMaterialClip,readClipFrames,resolveAreaClip,type PresentationClip} from './clip-frames';
import {getInteractiveHtmlScroll} from './interactive-html-live';
import {richTextOf,richTextImageSourceId} from './rich-text-scene';
import type {AgentMaterial} from './agent-materials';
import {isErasableInk,withoutTemporaryEraserState,withTemporaryEraserState} from './eraser-policy';
import {getCanvasAnnotationEditingGroupId,isIndependentCanvasShape,materialAnnotationGroupIds,shapeAnnotationGroupId} from './image-annotation-selection';
import {isMaterialAnnotationTarget} from './material-annotation-targets';
import {isImageCoverElement} from './image-cover';

export type AgentCanvasState = {
 revision:string;busy:boolean;persistence:{archiveRevision:string|null;state:string;pending:boolean};selectedIds:string[];viewport:{scrollX:number;scrollY:number;zoom:number;width:number;height:number};
 objects:{id:string;type:string;x:number;y:number;width:number;height:number;angle:number;locked:boolean;erasable:boolean;removable:boolean;annotationTargetIds:string[];text?:string;materialPath?:string;groupIds:readonly string[]}[];
 clips:PresentationClip[];
};
type UndoReference = {id:string;revision:string};
type CanvasInverse = {elements:ReadonlyMap<string,ExcalidrawElement|null>} | {clips:PresentationClip[]};
export type AgentCanvasResult = {ok:boolean;applied:boolean;persisted:boolean;state:AgentCanvasState;
 commitRevision?:string;undo?:UndoReference;created?:Record<string,string[]>;selectionOnly?:true;error?:string};
type Options={persistence():AgentCanvasState['persistence'];api:ExcalidrawImperativeAPI;busy():boolean;active():boolean;theme:'light'|'dark';flush():Promise<void>;
 getClips():PresentationClip[];getHtmlState():unknown;commitClips(clips:PresentationClip[]):void;
 onSelectionTool():void;
 revealCreated?(elements:readonly ExcalidrawElement[]):void;
 buildMaterial(material:AgentMaterial,x:number,y:number):ExcalidrawElement[];
 saveMaterials(materials:AgentMaterial[]):Promise<void>;
};
function isAgentVisible(element:ExcalidrawElement) {
 return !element.isDeleted && !richTextImageSourceId(element);
}

function inspectObjectRules(elements:readonly ExcalidrawElement[], clips:readonly PresentationClip[]) {
 const protectedIds=new Set<string>();
 const annotationGroups=new Map<string,string[]>();
 const claimGroup=(groupId:string,targetId:string)=>{
  const owners=annotationGroups.get(groupId)??[];
  owners.push(targetId);
  annotationGroups.set(groupId,owners);
 };
 for(const clip of clips){
  const id=isMaterialClip(clip)?clip.elementId:areaClipElementId(clip);
  if(id)protectedIds.add(id);
 }
 for(const element of elements){
  if(element.isDeleted)continue;
  const {id,frameId,boundElements,customData}=element;
  if(frameId){protectedIds.add(frameId);protectedIds.add(id);}
  for(const binding of boundElements??[]){
   protectedIds.add(id);
   protectedIds.add(binding.id);
  }
  if(element.type==='text'&&element.containerId){
   protectedIds.add(id);
   protectedIds.add(element.containerId);
  }
  if(element.type==='arrow'||element.type==='line'){
   for(const binding of [element.startBinding,element.endBinding]){
    if(!binding)continue;
    protectedIds.add(id);
    protectedIds.add(binding.elementId);
   }
  }
  const richSource=richTextImageSourceId(element);
  if(richSource)protectedIds.add(richSource);
  if(isImageCoverElement(element))protectedIds.add(String(customData?.imageId));
  if(!isAgentVisible(element))continue;
  if(isMaterialAnnotationTarget(element)||customData?.materialKind==='youtube'||customData?.materialKind==='video'){
   for(const groupId of materialAnnotationGroupIds(element))claimGroup(groupId,id);
  }
  if(isIndependentCanvasShape(element))claimGroup(shapeAnnotationGroupId(id),id);
 }
 const targetsByAnnotation=new Map<string,string[]>();
 for(const element of elements){
  if(!isAgentVisible(element)||isImageCoverElement(element)||element.type==='text'&&element.containerId
   ||!['text','line','freedraw','arrow'].includes(element.type))continue;
  const ids=[...new Set(element.groupIds.flatMap(groupId=>annotationGroups.get(groupId)??[]))]
   .filter(id=>id!==element.id);
  if(!ids.length)continue;
  targetsByAnnotation.set(element.id,ids);
  for(const id of ids)protectedIds.add(id);
 }
 const annotationTargetIds=(element:ExcalidrawElement)=>targetsByAnnotation.get(element.id)??[];
 const erasable=(element:ExcalidrawElement)=>isAgentVisible(element)
  &&!protectedIds.has(element.id)&&!element.customData?.archiveMaterialPath&&isErasableInk(element);
 const removable=(element:ExcalidrawElement)=>isAgentVisible(element)&&!element.locked
  &&!protectedIds.has(element.id)&&!element.groupIds.length&&!element.customData?.materialKind&&!element.customData?.archiveMaterialPath
  &&!element.customData?.surfaceKind&&!element.customData?.role
  &&(element.type==='text'&&!richTextOf(element)||isIndependentCanvasShape(element));
 return {annotationTargetIds,erasable,removable};
}

function selectionState(elements: readonly ExcalidrawElement[]) {
 return {
  selectedElementIds: Object.fromEntries(elements.map(element=>[element.id,true as const])),
  selectedGroupIds: {},
  editingGroupId: elements.length===1?getCanvasAnnotationEditingGroupId(elements[0]):null,
  selectedLinearElement: null,
  editingLinearElement: null,
 };
}

function readSelection(elementIds:readonly string[], elements:readonly ExcalidrawElement[]) {
 const byId=new Map(elements.map(element=>[element.id,element]));
 return selectionState(elementIds.map(id=>{
  const element=byId.get(id);
  if(!element||!isAgentVisible(element)||element.locked)throw new Error('Objekt fehlt oder ist gesperrt: '+id);
  return element;
 }));
}

function requireRemovalTargets(
 elements:readonly ExcalidrawElement[],
 clips:readonly PresentationClip[],
 mode:'erase'|'object',
 ids:readonly string[],
) {
 const rules=inspectObjectRules(elements,clips);
 const allowed=mode==='erase'?rules.erasable:rules.removable;
 const byId=new Map(elements.map(element=>[element.id,element]));
 for(const id of ids){
  const element=byId.get(id);
  if(!element||!allowed(element))throw new Error('Objekt kann in diesem Modus nicht entfernt werden: '+id);
 }
}

async function observeSelection(api:ExcalidrawImperativeAPI, requested:readonly string[]) {
 const exact=()=>{
  const selected=api.getAppState().selectedElementIds;
  return Object.values(selected).filter(Boolean).length===requested.length&&requested.every(id=>selected[id]);
 };
 if(exact())return;
 // Some engine updates publish app state on a later React commit.
 await new Promise<void>((resolve,reject)=>{
  const finish=()=>{
   clearTimeout(timeout);
   unsubscribe();
   if(exact())resolve();
   else reject(new Error('Die gewünschte Canvas-Auswahl wurde nicht übernommen.'));
  };
  const unsubscribe=api.onChange(()=>{if(exact())finish();});
  const timeout=window.setTimeout(finish,500);
 });
}

function elementInverse(before:readonly ExcalidrawElement[], after:readonly ExcalidrawElement[]) {
 const priorById=new Map(before.map(element=>[element.id,element]));
 const elements=new Map<string,ExcalidrawElement|null>();
 for(const element of after){
  const prior=priorById.get(element.id);
  if(element!==prior)elements.set(element.id,prior?structuredClone(prior):null);
 }
 return {elements};
}

function restoreElement(current:ExcalidrawElement, prior:ExcalidrawElement|null):ExcalidrawElement {
 if(!prior)return newElementWith(current,{isDeleted:true});
 const {version,versionNonce,updated}=newElementWith(current,{},true);
 return {...prior,version,versionNonce,updated};
}

/** Operates exclusively on the live engine; all mutation drafts are validated before one commit. */
export function createCanvasAgent(o:Options){
 const generation=crypto.randomUUID();let revision=0,lastSignature='';
 let candidate:{reference:UndoReference;inverse:CanvasInverse}|undefined;
 const signatureOf=(elements:readonly ExcalidrawElement[],clips:PresentationClip[])=>
  JSON.stringify([elements.map(e=>[e.id,e.version,e.versionNonce,e.isDeleted]),clips,o.getHtmlState()]);
 const readRevision=(elements=o.api.getSceneElementsIncludingDeleted(),clips=o.getClips())=>{
  const signature=signatureOf(elements,clips);
  if(signature!==lastSignature){revision++;lastSignature=signature;}
  return `${generation}:${revision}`;
 };
 const inspect=():AgentCanvasState=>{
  const elements=withoutTemporaryEraserState(o.api.getSceneElementsIncludingDeleted());
  const clips=o.getClips();
  const rules=inspectObjectRules(elements,clips);
  const a=o.api.getAppState();
  const visible=elements.filter(isAgentVisible);
  const visibleIds=new Set(visible.map(e=>e.id));
  return {revision:readRevision(elements,clips),busy:o.busy(),persistence:o.persistence(),
   selectedIds:Object.keys(a.selectedElementIds).filter(id=>a.selectedElementIds[id]&&visibleIds.has(id)),
   viewport:{scrollX:a.scrollX,scrollY:a.scrollY,zoom:a.zoom.value,width:a.width,height:a.height},
   clips:clips.flatMap(clip=>{
    const target=isMaterialClip(clip)?clip:resolveAreaClip(clip,elements,getInteractiveHtmlScroll);
    return target?[target]:[];
   }),
   objects:visible.map(e=>({id:e.id,type:e.customData?.materialKind?String(e.customData.materialKind):e.type,x:e.x,y:e.y,width:e.width,height:e.height,angle:e.angle,locked:e.locked,groupIds:e.groupIds,erasable:rules.erasable(e),removable:rules.removable(e),annotationTargetIds:rules.annotationTargetIds(e),...(e.type==='text'?{text:e.originalText??e.text}:{}),...(typeof e.customData?.archiveMaterialPath==='string'?{materialPath:e.customData.archiveMaterialPath}:{})}))};
 };
 const guard=(command:Exclude<AgentCommand,{type:'inspect'}>,expiresAt:number)=>{
  if(Date.now()>expiresAt)throw new Error('Agentauftrag ist vor der Übernahme abgelaufen.');
  if(!o.active())throw new Error('Die Lehreransicht hat die Stunde gewechselt.');
  if(o.busy())throw new Error('Canvas wird gerade bearbeitet. Nach Abschluss erneut lesen.');
  if(readRevision()!==command.expectedRevision)throw new Error('Canvas wurde inzwischen verändert. Aktuellen Stand lesen und Auftrag neu planen.');
 };
 async function finishCommit(expectedSignature:string, onSaving?:()=>void, inverse?:CanvasInverse, afterFrame=false):Promise<AgentCanvasResult>{
  // Capture the engine transition before awaiting any archive acknowledgement.
  const atCommit=readRevision();
  const commitRevision=lastSignature===expectedSignature?atCommit:undefined;
  onSaving?.();
  if(afterFrame)await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
  await o.flush();
  const state=inspect();
  if(inverse&&o.active()&&commitRevision===state.revision){
   const reference={id:crypto.randomUUID(),revision:state.revision};
   candidate={reference,inverse};
   return {ok:true,applied:true,persisted:true,state,commitRevision,undo:reference};
  }
  return {ok:true,applied:true,persisted:true,state,commitRevision};
 }
 const execute=async(value:unknown,materials:Map<string,AgentMaterial>=new Map(),expiresAt=Date.now()+30000,onSaving?:()=>void):Promise<AgentCanvasResult>=>{
  let applied=false;
  try{
   const command=readCanvasAgentCommand(value);if(command.type==='inspect')return {ok:true,applied:false,persisted:false,state:inspect()};
   guard(command,expiresAt);
   if(isSelectionOnly(command)&&command.type==='apply'&&command.operations[0]?.type==='select'){
    const engine=o.api.getSceneElementsIncludingDeleted();
    const canonical=withoutTemporaryEraserState(engine);
    const appState=readSelection(command.operations[0].elementIds,canonical);
    flushSync(()=>{
     o.api.setActiveTool({type:'selection'});
     o.api.updateScene({...(engine!==canonical?{elements:canonical}:{}),appState,captureUpdate:CaptureUpdateAction.NEVER});
     applied=true;
     o.onSelectionTool();
    });
    await observeSelection(o.api,command.operations[0].elementIds);
    if(!o.active())throw new Error('Die Lehreransicht hat die Stunde gewechselt.');
    return {ok:true,applied,persisted:false,selectionOnly:true,state:inspect()};
   }
   if(command.type==='apply'){
    const removals=command.operations.filter(op=>op.type==='remove');
    if(removals.length){
     const canonical=withoutTemporaryEraserState(o.api.getSceneElementsIncludingDeleted());
     for(const op of removals)requireRemovalTargets(canonical,o.getClips(),op.mode,op.elementIds);
    }
   }
   await document.fonts.ready;
   await document.fonts.load('28px "Nunito"');
   await o.flush();guard(command,expiresAt); // refuses stale archive revisions before touching the scene
   if(command.type==='undo'){
    if(candidate?.reference.id!==command.undoId||candidate.reference.revision!==command.expectedRevision){
     throw new Error('Diese Agentenänderung kann nicht mehr rückgängig gemacht werden.');
    }
    const {inverse}=candidate;
    candidate=undefined;
    if('clips' in inverse){
     const expected=signatureOf(o.api.getSceneElementsIncludingDeleted(),inverse.clips);
     o.commitClips(inverse.clips);applied=true;
     return await finishCommit(expected,onSaving);
    }
    const engine=o.api.getSceneElementsIncludingDeleted();
    const canonical=withoutTemporaryEraserState(engine);
    const elements=canonical.map(element=>{
     const prior=inverse.elements.get(element.id);
     return prior===undefined?element:restoreElement(element,prior);
    });
    const appState=o.api.getAppState();
    const selectedRemoval=canonical.some(element=>inverse.elements.get(element.id)===null&&appState.selectedElementIds[element.id]);
    const selection=selectedRemoval?selectionState(elements.filter(element=>isAgentVisible(element)&&appState.selectedElementIds[element.id])):undefined;
    const next=appState.activeTool.type==='eraser'
     ?withTemporaryEraserState(elements).map((element,index)=>elements[index]===canonical[index]?engine[index]:element)
     :elements;
    const clips=o.getClips();
    const expected=flushSync(()=>{
     o.api.updateScene({elements:next,appState:selection,captureUpdate:CaptureUpdateAction.IMMEDIATELY});
     applied=true;
     return signatureOf(next,clips);
    });
    return await finishCommit(expected,onSaving,undefined,true);
   }
   if(command.type==='clip'){
    const current=o.getClips(),occupied=current.find(c=>c.number===command.number);
    if(occupied&&!command.replace)throw new Error('Clipnummer ist belegt. Eine Ersetzung muss ausdrücklich angefordert werden.');
    let next:PresentationClip[];
    if(command.elementId){
     if(!o.api.getSceneElements().some(e=>e.id===command.elementId&&canBeMaterialClipElement(e)))throw new Error('Material ist kein gültiges Clipziel.');
     const assignment=assignMaterialClip(current,command.elementId,crypto.randomUUID(),command.number);if(!assignment)throw new Error('Clip konnte nicht angelegt werden.');next=assignment.clips;
    }else{
     if(!command.rect)throw new Error('Cliprahmen fehlt.');
     next=readClipFrames([...current.filter(c=>c.number!==command.number),
      bindAreaClip({id:occupied?.id??crypto.randomUUID(),number:command.number,...command.rect},o.api.getSceneElements(),getInteractiveHtmlScroll)]);
    }
    const expected=signatureOf(o.api.getSceneElementsIncludingDeleted(),next);
    const inverse=JSON.stringify(current)===JSON.stringify(next)?undefined:{clips:structuredClone(current)};
    if(inverse)candidate=undefined;
    o.commitClips(next);applied=true;
    return await finishCommit(expected,onSaving,inverse);
   }
   const engine=o.api.getSceneElementsIncludingDeleted();
   const canonical=withoutTemporaryEraserState(engine);
   let elements:readonly ExcalidrawElement[]=canonical;
   let selected:ReturnType<typeof selectionState>|undefined;
   const removed=new Set(command.operations.flatMap(op=>op.type==='remove'?op.elementIds:[]));
   const created:Record<string,string[]>={};
   const target=(id:string)=>{const e=elements.find(e=>e.id===id&&!e.isDeleted);if(!e||e.locked)throw new Error('Objekt fehlt oder ist gesperrt: '+id);if(richTextImageSourceId(e))throw new Error('Rekonstruierbare Textgrafik ist kein Bearbeitungsziel.');return e;};
   const ink=o.theme==='dark'?'#f4f3ef':'#202b33';
   for(const op of command.operations){
    if(op.type==='select'){
     selected=readSelection(op.elementIds,elements);
    }else if(op.type==='remove'){
     requireRemovalTargets(elements,o.getClips(),op.mode,op.elementIds);
     const ids=new Set(op.elementIds);
     elements=elements.map(element=>ids.has(element.id)?newElementWith(element,{isDeleted:true}):element);
    }else if(op.type==='transform'){
     const e=target(op.elementId);if(e.type==='text'&&(richTextOf(e)||e.containerId))throw new Error('Gebundenen oder formatierten Text über seinen Träger transformieren.');
     if(e.type==='text'&&Math.abs(op.width/e.width-op.height/e.height)>1e-5)throw new Error('Freien Text hier proportional skalieren; Umbruch über die Textgriffe bearbeiten.');
     const changes=transformMaterialBundle(e,elements,{x:op.x,y:op.y,width:op.width,height:op.height,angle:op.angle??e.angle});
     if(changes.some(change=>removed.has(change.original.id)))throw new Error('Ein Löschziel gehört zu einem zu ändernden Verbund.');
     if(changes.some(c=>c.original.locked||c.original.type==='text'&&richTextOf(c.original)))throw new Error('Verbund enthält gesperrte oder formatierte Inhalte; Transformation hier noch nicht unterstützt.');
     const replacements=new Map(changes.map(c=>[c.original.id,c.updated]));elements=elements.map(e=>replacements.get(e.id)??e);
    }else if(op.type==='setText'){
     const e=target(op.elementId);if(e.type!=='text'||richTextOf(e)||e.containerId)throw new Error('Nur freier unformatierter Text kann direkt ersetzt werden.');
     const [measured]=convertToExcalidrawElements([{type:'text',x:e.x,y:e.y,text:op.text,fontFamily:e.fontFamily,fontSize:e.fontSize}]);
     const updated=newElementWith(e,{text:op.text,originalText:op.text,width:measured.width,height:measured.height,autoResize:true});elements=elements.map(item=>item.id===e.id?updated:item);
    }else{
     const added=op.type==='material'?(()=>{const m=materials.get(op.path);if(!m)throw new Error('Material wurde nicht aufgelöst.');return o.buildMaterial(m,op.x,op.y);})():convertToExcalidrawElements([op.type==='text'
      ?{type:'text',x:op.x,y:op.y,text:op.text,fontFamily:FONT_FAMILY.Nunito,fontSize:op.fontSize,strokeColor:op.color??ink}
      :{type:op.shape,x:op.x,y:op.y,width:op.width,height:op.height,strokeColor:op.color??ink,backgroundColor:op.fill,fillStyle:'solid',roughness:0,strokeWidth:1.5}]);
     created[op.key]=added.map(e=>e.id);elements=[...elements,...added];
    }
   }
   if(elements.length>20000)throw new Error('Canvasgrenze überschritten.');
   await o.saveMaterials([...materials.values()]);guard(command,expiresAt); // user edits during async asset work win
   const current=o.api.getAppState();
   const currentEngine=o.api.getSceneElementsIncludingDeleted();
   const changed=elements.length!==canonical.length||elements.some((element,index)=>element!==canonical[index]);
   if(!selected&&removed.size){
    const liveSelection=elements.filter(element=>isAgentVisible(element)&&current.selectedElementIds[element.id]);
    const removedWasSelected=[...removed].some(id=>current.selectedElementIds[id]);
    if(removedWasSelected)selected=selectionState(liveSelection);
   }
   const explicitSelection=command.operations.at(-1)?.type==='select';
   const eraserActive=current.activeTool.type==='eraser';
   if(explicitSelection)o.api.setActiveTool({type:'selection'});
   const next=eraserActive&&!explicitSelection
    ?withTemporaryEraserState(elements).map((element,index)=>elements[index]===canonical[index]?currentEngine[index]:element)
    :elements;
   const viewport=command.viewport&&{
    scrollX:command.viewport.scrollX,scrollY:command.viewport.scrollY,zoom:{value:command.viewport.zoom as never},
   };
   const update={
    ...(changed||explicitSelection&&eraserActive?{elements:next}:{}),
    captureUpdate:changed?CaptureUpdateAction.IMMEDIATELY:CaptureUpdateAction.NEVER,
   };
   const inverse=changed?elementInverse(canonical,elements):undefined;
   const clips=o.getClips();
   if(changed)candidate=undefined;
   const expected=flushSync(()=>{
    if(selected&&viewport)o.api.updateScene({...update,appState:{...selected,...viewport}});
    else if(selected)o.api.updateScene({...update,appState:selected});
    else o.api.updateScene({...update,appState:viewport});
    applied=true;
    // The engine assigns fractional indices and versions before accepting new elements.
    return signatureOf(update.elements??currentEngine,clips);
   });
   const result=await finishCommit(expected,()=>{
    if(explicitSelection)o.onSelectionTool();
    const addedIds=new Set(Object.values(created).flat());
    if(addedIds.size)o.revealCreated?.(elements.filter(element=>addedIds.has(element.id)));
    onSaving?.();
   },inverse,true);
   return {...result,created};
  }catch(e){return {ok:false,applied,persisted:false,error:e instanceof Error?e.message:String(e),state:inspect()};}
 };
 return {inspect,execute};
}
