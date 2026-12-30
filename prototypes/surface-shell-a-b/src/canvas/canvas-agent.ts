import type {StoredInteractiveHtmlState,StoredInteractiveHtmlStates} from './interactive-html-persistence';
import {flushSync} from 'react-dom';
import {convertToExcalidrawElements,newElementWith,CaptureUpdateAction} from '@excalidraw/excalidraw';
import type {ExcalidrawImperativeAPI} from '@excalidraw/excalidraw/types';
import type {ExcalidrawElement} from '@excalidraw/excalidraw/element/types';
import {isSelectionOnly,readCanvasAgentCommand,type AgentCommand,type AgentReference} from '../../canvas-agent-protocol.mjs';
import {connectorNode,layoutShapeLabel} from './native-connectors.ts';
import {canvasLayout} from './agent-layout.ts';
import {drawNative,editDrawingSet,styleNative} from './agent-drawing.ts';
import {transformCanvasObject,transformMaterialBundle} from './material-transform.ts';
import {areaClipElementId,assignMaterialClip,bindAreaClip,canBeMaterialClipElement,isMaterialClip,readClipFrames,resolveAreaClip,type PresentationClip} from './clip-frames.ts';
import {getInteractiveHtmlScroll} from './interactive-html-live.ts';
import {richTextOf,richTextImageSourceId} from './rich-text-scene.ts';
import type {AgentMaterial} from './agent-materials.ts';
import {verifyHtmlReplacement} from './agent-html-replacement.ts';
import {isErasableInk,withoutTemporaryEraserState,withTemporaryEraserState} from './eraser-policy.ts';
import {getCanvasAnnotationEditingGroupId,isIndependentCanvasShape,materialAnnotationGroupIds,shapeAnnotationGroupId} from './image-annotation-selection.ts';
import {isMaterialAnnotationTarget} from './material-annotation-targets.ts';
import {isCanvasMaterialElement} from './material-usage.ts';
import {isImageCoverElement} from './image-cover.ts';

export type AgentCanvasState = {
 revision:string;busy:boolean;persistence:{archiveRevision:string|null;state:string;pending:boolean};selectedIds:string[];viewport:{scrollX:number;scrollY:number;zoom:number;width:number;height:number};
 layout:ReturnType<typeof canvasLayout>;
 objects:{id:string;fontSize?:number;containerId?:string;type:string;x:number;y:number;width:number;height:number;angle:number;locked:boolean;erasable:boolean;removable:boolean;placementRemovable:boolean;placementReplaceable:boolean;annotationTargetIds:string[];text?:string;materialPath?:string;groupIds:readonly string[]}[];
 clips:PresentationClip[];
};
type UndoReference = {id:string;revision:string};
type HtmlChanges = Map<string,StoredInteractiveHtmlState|undefined>;
type CanvasInverse = {elements:ReadonlyMap<string,ExcalidrawElement|null>;html?:HtmlChanges} | {clips:PresentationClip[]};
export type AgentCanvasResult = {ok:boolean;applied:boolean;persisted:boolean;state:AgentCanvasState;
 commitRevision?:string;undo?:UndoReference;created?:Record<string,string[]>;replaced?:Record<string,string>;selectionOnly?:true;error?:string};
type Options={persistence():AgentCanvasState['persistence'];api:ExcalidrawImperativeAPI;busy():boolean;active():boolean;theme:'light'|'dark';flush():Promise<void>;
 canReplaceHtml?(id:string):boolean;
 getClips():PresentationClip[];getHtmlState(revisionOnly?:boolean):StoredInteractiveHtmlStates;
 onReplacementUndo?(reference:UndoReference|undefined):void;
 commitHtml(changes:HtmlChanges):void;
 confirmHtmlLoss(titles:string[],expiresAt:number):Promise<boolean>;
 canSwapHtml?(id:string):boolean;
 commitClips(clips:PresentationClip[]):void;
 onSelectionTool():void;
 previewWork?(command:Extract<AgentCommand,{type:"apply"}>):()=>void;
 revealChanges?(elements:readonly ExcalidrawElement[]):void;
 buildMaterial(material:AgentMaterial,x:number,y:number):readonly ExcalidrawElement[];
 saveMaterials(materials:AgentMaterial[]):Promise<void>;
};
function isAgentVisible(element:ExcalidrawElement) {
 return !element.isDeleted && !richTextImageSourceId(element);
}

function canChangeHtml(element:ExcalidrawElement,canReplaceHtml:Options['canReplaceHtml']) {
 return element.customData?.materialKind!=='interactive-html'||canReplaceHtml?.(element.id)!==false;
}

function isEditablePlacement(element:ExcalidrawElement,canReplaceHtml:Options['canReplaceHtml']) {
 return isAgentVisible(element)&&!element.locked&&isCanvasMaterialElement(element)&&canChangeHtml(element,canReplaceHtml)
  &&!element.customData?.role&&!element.customData?.surfaceKind
  &&typeof element.customData?.archiveMaterialPath==='string'&&element.customData.archiveMaterialPath.length>0;
}

function placementReplaceable(element:ExcalidrawElement,canReplaceHtml:Options['canReplaceHtml']) {
 // Link cards have a separate label. Image crop coordinates depend on the original bitmap.
 return isEditablePlacement(element,canReplaceHtml)&&(element.type==='image'?!element.crop:
  element.type==='rectangle'&&element.customData?.materialKind!=='link');
}

function replacePlacementSource(element:ExcalidrawElement, built:readonly ExcalidrawElement[]) {
 const [source]=built;
 const current=element.customData;
 const next=source?.customData;
 if(built.length!==1||!current||!next||element.type!==source.type
  ||current.materialKind!==next.materialKind||current.sourceKind!==next.sourceKind
  ||current.sourcePageNumber!==next.sourcePageNumber
  ||current.interactiveHtmlPageOrientation!==next.interactiveHtmlPageOrientation){
  throw new Error('Nur einzelne, gleichartige Materialien mit passendem Seitenformat können ausgetauscht werden.');
 }
 // Keep the native element and its relations. The shared factory supplies only source data.
 const customData={...current,...next};
 if(current.materialKind==='interactive-html'){
  customData.interactiveHtmlContentZoom=current.interactiveHtmlContentZoom;
  customData.interactiveHtmlFrameLayout=current.interactiveHtmlFrameLayout;
 }
 return element.type==='image'&&source.type==='image'
  ?newElementWith(element,{customData,fileId:source.fileId,status:source.status})
  :newElementWith(element,{customData});
}

function inspectObjectRules(elements:readonly ExcalidrawElement[], clips:readonly PresentationClip[],canReplaceHtml:Options['canReplaceHtml']) {
 const protectedIds=new Set<string>();
 const groupSizes=new Map<string,number>();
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
  for(const group of element.groupIds)groupSizes.set(group,(groupSizes.get(group)??0)+1);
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
 const placementRemovable=(element:ExcalidrawElement)=>isEditablePlacement(element,canReplaceHtml)
  &&!protectedIds.has(element.id)&&element.groupIds.every(group=>groupSizes.get(group)===1);
 return {annotationTargetIds,erasable,removable,placementRemovable};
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
 mode:'erase'|'object'|'placement',
 ids:readonly string[],
 canReplaceHtml:Options['canReplaceHtml'],
) {
 const rules=inspectObjectRules(elements,clips,canReplaceHtml);
 const allowed=mode==='erase'?rules.erasable:mode==='placement'?rules.placementRemovable:rules.removable;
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
 const canSwap=o.canSwapHtml??o.canReplaceHtml;
 const generation=crypto.randomUUID();let revision=0,lastSignature='';
 let candidate:{reference:UndoReference;inverse:CanvasInverse}|undefined;
 const signatureOf=(elements:readonly ExcalidrawElement[],clips:PresentationClip[])=>
  JSON.stringify([elements.map(e=>[e.id,e.version,e.versionNonce,e.isDeleted]),clips,o.getHtmlState(true)]);
 const readRevision=(elements=o.api.getSceneElementsIncludingDeleted(),clips=o.getClips())=>{
  const signature=signatureOf(elements,clips);
  if(signature!==lastSignature){revision++;lastSignature=signature;}
  return `${generation}:${revision}`;
 };
 const inspect=():AgentCanvasState=>{
  const elements=withoutTemporaryEraserState(o.api.getSceneElementsIncludingDeleted());
  const clips=o.getClips();
  const rules=inspectObjectRules(elements,clips,o.canReplaceHtml);
  const a=o.api.getAppState();
  const visible=elements.filter(isAgentVisible);
  const visibleIds=new Set(visible.map(e=>e.id));
  const viewport= {scrollX:a.scrollX,scrollY:a.scrollY,zoom:a.zoom.value,width:a.width,height:a.height};
  return {revision:readRevision(elements,clips),busy:o.busy(),persistence:o.persistence(),
   selectedIds:Object.keys(a.selectedElementIds).filter(id=>a.selectedElementIds[id]&&visibleIds.has(id)),
   viewport,layout:canvasLayout(visible,viewport),
   clips:clips.flatMap(clip=>{
    const target=isMaterialClip(clip)?clip:resolveAreaClip(clip,elements,getInteractiveHtmlScroll);
    return target?[target]:[];
   }),
   objects:visible.map(e=>({id:e.id,type:e.customData?.materialKind?String(e.customData.materialKind):e.type,x:e.x,y:e.y,width:e.width,height:e.height,angle:e.angle,locked:e.locked,groupIds:e.groupIds,erasable:rules.erasable(e),removable:rules.removable(e),placementRemovable:rules.placementRemovable(e),placementReplaceable:placementReplaceable(e,canSwap),annotationTargetIds:rules.annotationTargetIds(e),...(e.type==='text'?{text:e.originalText??e.text,fontSize:e.fontSize,...(e.containerId?{containerId:e.containerId}:{})}:{}),...(typeof e.customData?.archiveMaterialPath==='string'?{materialPath:e.customData.archiveMaterialPath}:{})}))};
 };
 const guard=(command:Exclude<AgentCommand,{type:'inspect'}>,expiresAt:number)=>{
  if(Date.now()>expiresAt)throw new Error('Agentauftrag ist vor der Übernahme abgelaufen.');
  if(!o.active())throw new Error('Die Lehreransicht hat die Stunde gewechselt.');
  if(o.busy())throw new Error('Canvas wird gerade bearbeitet. Nach Abschluss erneut lesen.');
  if(readRevision()!==command.expectedRevision)throw new Error('Canvas wurde inzwischen verändert. Aktuellen Stand lesen und Auftrag neu planen.');
 };
 async function finishCommit(expectedSignature:string, onSaving?:()=>void, inverse?:CanvasInverse):Promise<AgentCanvasResult>{
  // Capture the engine transition before awaiting any archive acknowledgement.
  const atCommit=readRevision();
  const commitRevision=lastSignature===expectedSignature?atCommit:undefined;
  onSaving?.();
  // Persistence reads the committed engine state directly, independent of paint.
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
  let endPreview:(()=>void)|undefined;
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
     for(const op of removals)requireRemovalTargets(canonical,o.getClips(),op.mode,op.elementIds,o.canReplaceHtml);
    }
   }
   // Material placements have their own markers. Keep unconfirmed HTML loss out of the preview.
   if(command.type==='apply'&&!command.operations.some(op=>['material','remove'].includes(op.type))){
    endPreview=o.previewWork?.(command);
   }
   await document.fonts.ready;
   await document.fonts.load('28px "Nunito"');
   await o.flush();guard(command,expiresAt); // refuses stale archive revisions before touching the scene
   if(command.type==='undo'){
    if(candidate?.reference.id!==command.undoId||candidate.reference.revision!==command.expectedRevision){
     throw new Error('Diese Agentenänderung kann nicht mehr rückgängig gemacht werden.');
    }
    const {inverse}=candidate;
    o.onReplacementUndo?.(undefined);
    if('clips' in inverse){
     candidate=undefined;
     const expected=signatureOf(o.api.getSceneElementsIncludingDeleted(),inverse.clips);
     o.commitClips(inverse.clips);applied=true;
     return await finishCommit(expected,onSaving);
    }
    const engine=o.api.getSceneElementsIncludingDeleted();
    const canonical=withoutTemporaryEraserState(engine);
    const elements=canonical.map(element=>{
     const prior=inverse.elements.get(element.id);
     if(prior!==undefined&&!element.isDeleted&&prior?.customData?.archiveMaterialPath!==element.customData?.archiveMaterialPath
      &&!canChangeHtml(element,canSwap))throw new Error('Das Material wurde inzwischen bearbeitet: '+element.id);
     return prior===undefined?element:restoreElement(element,prior);
    });
    const appState=o.api.getAppState();
    const selectedRemoval=canonical.some(element=>inverse.elements.get(element.id)===null&&appState.selectedElementIds[element.id]);
    const selection=selectedRemoval?selectionState(elements.filter(element=>isAgentVisible(element)&&appState.selectedElementIds[element.id])):undefined;
    const next=appState.activeTool.type==='eraser'
     ?withTemporaryEraserState(elements).map((element,index)=>elements[index]===canonical[index]?engine[index]:element)
     :elements;
    const clips=o.getClips();
    candidate=undefined;
    const expected=flushSync(()=>{
     if(inverse.html)o.commitHtml(inverse.html);
     o.api.updateScene({elements:next,appState:selection,captureUpdate:CaptureUpdateAction.IMMEDIATELY});
     applied=true;
     return signatureOf(next,clips);
    });
    return await finishCommit(expected,onSaving);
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
    if(inverse){candidate=undefined;o.onReplacementUndo?.(undefined);}
    o.commitClips(next);applied=true;
    return await finishCommit(expected,onSaving,inverse);
   }
   const engine=o.api.getSceneElementsIncludingDeleted();
   const canonical=withoutTemporaryEraserState(engine);
   let elements:readonly ExcalidrawElement[]=canonical;
   let selected:ReturnType<typeof selectionState>|undefined;
   const removed=new Set(command.operations.flatMap(op=>op.type==='remove'?op.elementIds:[]));
   const created=new Map<string,string[]>();
   const replaced=new Map<string,string>();
   const html:HtmlChanges=new Map(), priorHtml:HtmlChanges=new Map();
   const atRisk:string[]=[];
   const target=(id:string)=>{const e=elements.find(e=>e.id===id&&!e.isDeleted);if(!e||e.locked)throw new Error('Objekt fehlt oder ist gesperrt: '+id);if(richTextImageSourceId(e))throw new Error('Rekonstruierbare Textgrafik ist kein Bearbeitungsziel.');return e;};
   const resolve=(ref:AgentReference)=>{
    if('elementId' in ref)return target(ref.elementId);
    const id=created.get(ref.key)?.[0];
    if(!id)throw Error('Kein Zeichenobjekt für '+ref.key);
    return target(id);
   };
   const ink=o.theme==='dark'?'#f4f3ef':'#202b33';
   for(const op of command.operations){
    if(op.type==='select'){
     selected=readSelection(op.elementIds,elements);
    }else if(op.type==='remove'){
     requireRemovalTargets(elements,o.getClips(),op.mode,op.elementIds,o.canReplaceHtml);
     const ids=new Set(op.elementIds);
     elements=elements.map(element=>ids.has(element.id)?newElementWith(element,{isDeleted:true}):element);
    }else if('targets' in op){
     elements=editDrawingSet(elements,op,resolve);
    }else if(op.type==='style'){
     const original=resolve(op.target);
     const updated=styleNative(original,op);
     elements=elements.map(e=>e===original?updated:e);
    }else if(op.type==='transform'){
     const e=target(op.elementId);
     if(e.type==='arrow'&&(e.startBinding||e.endBinding))throw Error('Gebundenen Pfeil über seine Formen bewegen.');
     if(e.type==='text'&&(richTextOf(e)||e.containerId))throw new Error('Gebundenen oder formatierten Text über seinen Träger transformieren.');
     if(e.type==='text'&&Math.abs(op.width/e.width-op.height/e.height)>1e-5)throw new Error('Freien Text hier proportional skalieren; Umbruch über die Textgriffe bearbeiten.');
     const changes=transformMaterialBundle(e,elements,{x:op.x,y:op.y,width:op.width,height:op.height,angle:op.angle??e.angle});
     if(changes.some(change=>removed.has(change.original.id)))throw new Error('Ein Löschziel gehört zu einem zu ändernden Verbund.');
     if(changes.some(c=>c.original.locked||c.original.type==='text'&&richTextOf(c.original)))throw new Error('Verbund enthält gesperrte oder formatierte Inhalte; Transformation hier noch nicht unterstützt.');
     const replacements=new Map(changes.map(c=>[c.original.id,c.updated]));elements=elements.map(e=>replacements.get(e.id)??e);
    }else if(op.type==='setText'){
     const e=target(op.elementId);
     if(e.type==='text'&&!richTextOf(e)&&!e.containerId){
      const [measured]=convertToExcalidrawElements([{type:'text',x:e.x,y:e.y,text:op.text,fontFamily:e.fontFamily,fontSize:e.fontSize}]);
      const updated=newElementWith(e,{text:op.text,originalText:op.text,width:measured.width,height:measured.height,autoResize:true});
      elements=elements.map(item=>item.id===e.id?updated:item);
     }else{
      const binding=e.boundElements?.find(b=>b.type==='text');
      const label=binding&&target(binding.id);
      if(label?.type!=='text')throw Error('Freien Text oder eine beschriftete Grundform wählen.');
      const updated=layoutShapeLabel(connectorNode(e),label,op.text);
      elements=elements.map(item=>item===label?updated:item);
     }
    }else if(op.type==='material'){
     const material=materials.get(op.path);
     if(!material)throw new Error('Material wurde nicht aufgelöst.');
     if(op.replaceElementId){
      const original=target(op.replaceElementId);
      if(!placementReplaceable(original,canSwap))throw new Error('Materialquelle kann nicht ausgetauscht werden: '+original.id);
      const updated=replacePlacementSource(original,o.buildMaterial(material,original.x,original.y));
      if(material.kind==='interactive'&&original.customData?.archiveMaterialPath!==updated.customData?.archiveMaterialPath){
       const states=o.getHtmlState();
       const {risk,state}=await verifyHtmlReplacement(original,material.asset,states);
       if(risk)atRisk.push(String(original.customData?.sourceTitle||op.path));
       priorHtml.set(original.id,states[original.id]);
       html.set(original.id,state===undefined?undefined:{state});
       guard(command,expiresAt);
      }
      elements=elements.map(item=>item===original?updated:item);
      replaced.set(op.key,original.id);
     }else{
      let added=o.buildMaterial(material,op.x,op.y);
      if(op.width!==undefined||op.height!==undefined){
       if(added.length!==1||(material.kind!=='images'&&material.kind!=='interactive'))
        throw new Error('Maße nur für ein einzelnes Bild oder HTML-Embed angeben.');
       const [item]=added;
       const scale=Math.min(op.width===undefined?Infinity:op.width/item.width,op.height===undefined?Infinity:op.height/item.height);
       const width=item.width*scale,height=item.height*scale;
       if(!(width>=1&&height>=1&&width<=20000&&height<=20000))throw new Error('Proportionale Materialgröße außerhalb des gültigen Bereichs.');
       added=[transformCanvasObject(item,{x:op.x,y:op.y,width,height,angle:item.angle})];
      }
      created.set(op.key,added.map(e=>e.id));elements=[...elements,...added];
     }
    }else{
     const added=drawNative(op,ink,resolve);
     const edge=added[0];
     if(edge.type==='arrow'){
      const owners=[edge.startBinding?.elementId,edge.endBinding?.elementId];
      elements=elements.map(e=>owners.includes(e.id)
       ?newElementWith(e,{boundElements:[...(e.boundElements??[]),{id:edge.id,type:'arrow'}]}):e);
     }
     created.set(op.key,added.map(e=>e.id));elements=[...elements,...added];
    }
   }
   if(elements.length>20000)throw new Error('Canvasgrenze überschritten.');
   if(atRisk.length){
    if(!await o.confirmHtmlLoss(atRisk,expiresAt))throw new Error('Austausch abgebrochen.');
    guard(command,expiresAt);
   }
   await o.saveMaterials([...materials.values()]);guard(command,expiresAt); // user edits during async asset work win
   // Unsaved inputs can change without altering the persisted HTML revision.
   if(replaced.size||removed.size){
    const changedIds=new Set([...replaced.values(),...removed]);
    for(const element of canonical){
     if(changedIds.has(element.id)&&!canChangeHtml(element,removed.has(element.id)?o.canReplaceHtml:canSwap))throw new Error('Das Material wurde inzwischen bearbeitet: '+element.id);
    }
   }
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
   const inverse=changed?{...elementInverse(canonical,elements),html:priorHtml}:undefined;
   const clips=o.getClips();
   if(changed){candidate=undefined;o.onReplacementUndo?.(undefined);}
   endPreview?.();endPreview=undefined;
   const expected=flushSync(()=>{
    if(html.size)o.commitHtml(html);
    if(selected&&viewport)o.api.updateScene({...update,appState:{...selected,...viewport}});
    else if(selected)o.api.updateScene({...update,appState:selected});
    else o.api.updateScene({...update,appState:viewport});
    applied=true;
    // The engine assigns fractional indices and versions before accepting new elements.
    return signatureOf(update.elements??currentEngine,clips);
   });
   const result=await finishCommit(expected,()=>{
    if(explicitSelection)o.onSelectionTool();
    if(inverse){
     const visibleChanges=elements.filter(element=>inverse.elements.has(element.id)&&isAgentVisible(element));
     if(visibleChanges.length)o.revealChanges?.(visibleChanges);
    }
    onSaving?.();
   },inverse);
   if(html.size&&result.undo)o.onReplacementUndo?.(result.undo);
   return {...result,created:Object.fromEntries(created),...(replaced.size?{replaced:Object.fromEntries(replaced)}:{})};
  }catch(e){return {ok:false,applied,persisted:false,error:e instanceof Error?e.message:String(e),state:inspect()};}
  finally{endPreview?.();}
 };
 return {inspect,execute};
}
