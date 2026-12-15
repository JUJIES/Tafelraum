import assert from 'node:assert/strict';
import test,{mock} from 'node:test';
import type {ExcalidrawElement} from '@excalidraw/excalidraw/element/types';
import type {AgentMaterial} from './agent-materials.ts';
import type {PresentationClip} from './clip-frames.ts';

mock.module('@excalidraw/excalidraw',{namedExports:{
 newElementWith:(e:ExcalidrawElement,patch:object)=>({...e,...patch,version:e.version+1}),
 convertToExcalidrawElements:()=>[],FONT_FAMILY:{},CaptureUpdateAction:{IMMEDIATELY:'immediate'},
}});
const verifyHtmlReplacement=mock.fn(async()=>({risk:false,state:undefined}));
mock.module('./agent-html-replacement.ts',{namedExports:{verifyHtmlReplacement}});
mock.module('./interactive-html-live.ts',{namedExports:{getInteractiveHtmlScroll:()=>({x:0,y:0})}});
const {createCanvasAgent}=await import('./canvas-agent.ts');
Object.assign(globalThis,{document:{fonts:{ready:Promise.resolve(),load:async()=>[]}}});

const group='tafelraum-image-annotations:sheet';
const sheet={id:'sheet',type:'rectangle',version:1,versionNonce:11,updated:1,isDeleted:false,locked:false,groupIds:[group],
 x:40,y:20,width:600,height:850,angle:0.25,customData:{materialKind:'interactive-html',
 archiveMaterialPath:'lesson/old',interactiveHtmlId:'old',sourceEntry:'old.html',sourceTitle:'Old',
 interactiveHtmlContentZoom:1.4,interactiveHtmlFrameLayout:'content',interactiveHtmlPageOrientation:'portrait'}} as ExcalidrawElement;
const next={...sheet,id:'unused',x:0,y:0,width:1,height:1,angle:0,groupIds:[],customData:{...sheet.customData,
 archiveMaterialPath:'lesson/new',interactiveHtmlId:'new',sourceEntry:'new.html',sourceTitle:'New',interactiveHtmlContentZoom:1}};
const ink={...sheet,id:'ink',type:'freedraw',customData:{}} as ExcalidrawElement;
const replacement={type:'material',key:'revision',x:-100,y:-100,path:'new',replaceElementId:'sheet'};
const html:AgentMaterial={kind:'interactive',asset:{id:'new',archiveMaterialPath:'lesson/new',entry:'new.html',
 title:'New',lessonId:'lesson',defaultViewport:{width:600,height:850},
 print:{entry:'new.html',page:'A4',orientation:'portrait',mode:'template',layout:'shared-pages'}}};
const removal={type:'remove',mode:'placement',elementIds:['sheet']};
function fixture(elements=[sheet],clips:PresentationClip[]=[],built:ExcalidrawElement[]=[next],allow=true){
 let duringSave=()=>{};
 const agent=createCanvasAgent({
  api:{
   getSceneElementsIncludingDeleted:()=>elements,
   getAppState:()=>({selectedElementIds:{},activeTool:{type:'selection'},zoom:{value:1}}),
   updateScene:(update:{elements:ExcalidrawElement[]})=>{elements=[...update.elements];},
  } as Parameters<typeof createCanvasAgent>[0]['api'],
  getClips:()=>clips,getHtmlState:()=>({}),commitHtml:()=>{},confirmHtmlLoss:async()=>assert.fail(),canReplaceHtml:()=>allow,commitClips:()=>assert.fail(),
  onSelectionTool:()=>assert.fail(),persistence:()=>({archiveRevision:'1',pending:false,state:'ready'}),
  active:()=>true,busy:()=>false,theme:'light',flush:async()=>{},
  buildMaterial:()=>built,saveMaterials:async()=>duringSave(),
 });
 return {scene:()=>elements,inspect:agent.inspect,
  setAllowed(value:boolean){allow=value;},
  inputDuringSave(){duringSave=()=>{allow=false;};},
  editDuringSave(){duringSave=()=>{elements=elements.map(e=>({...e,x:70,version:e.version+1}));};},
  editDuringVerification(){verifyHtmlReplacement.mock.mockImplementationOnce(async()=>{
   elements=elements.map(e=>({...e,y:80,version:e.version+1}));
   return {risk:false,state:undefined};
  });},
  apply:(...operations:unknown[])=>agent.execute({type:'apply',expectedRevision:agent.inspect().revision,operations},
   new Map<string,AgentMaterial>([['new',built[0].type==='image'?{kind:'images',assets:[]}:html]])),
  undo:({id,revision}:{id:string;revision:string})=>agent.execute({type:'undo',expectedRevision:revision,undoId:id}),
 };
}

test('source replacement retains geometry, layer, clips and ink, and undo restores the old source',async()=>{
 const clips:PresentationClip[]=[{kind:'material',elementId:'sheet',id:'intro',number:1}];
 assert.equal(fixture([sheet],clips).inspect().objects[0].placementRemovable,false);
 assert.equal(fixture([sheet,ink]).inspect().objects[0].placementRemovable,false);
 const f=fixture([sheet,ink],clips);
 assert.equal(f.inspect().objects[0].placementRemovable,false);
 assert.equal(f.inspect().objects[0].placementReplaceable,true);
 assert.equal((await f.apply(removal)).applied,false);
 const result=await f.apply(replacement);
 assert.equal(result.persisted,true,result.error);
 assert.equal(verifyHtmlReplacement.mock.callCount(),1);
 assert.deepEqual(result.replaced,{revision:'sheet'});
 assert.deepEqual(result.created,{});
 assert.deepEqual(result.state.clips,clips);
 assert.deepEqual(f.scene(),[{...sheet,version:2,customData:{...next.customData,interactiveHtmlContentZoom:1.4}},ink]);
 assert.ok(result.undo);
 f.setAllowed(false);
 assert.equal((await f.undo(result.undo)).applied,false);
 f.setAllowed(true);
 assert.equal((await f.undo(result.undo)).persisted,true);
 assert.deepEqual(f.scene(),[{...sheet,version:3},ink]);
});

test('standalone placement removal uses ordinary scene history and leaves variants available',async()=>{
 const f=fixture();
 assert.equal(f.inspect().objects[0].placementRemovable,true);
 assert.equal((await f.apply({...removal,mode:'object'})).applied,false);
 const result=await f.apply(removal);
 assert.ok(result.undo);
 assert.equal(result.state.objects.length,0);
 assert.equal(f.scene()[0].customData?.archiveMaterialPath,'lesson/old');
 assert.equal((await f.undo(result.undo)).state.objects[0].materialPath,'lesson/old');
 const variant=await f.apply({...replacement,replaceElementId:undefined});
 assert.deepEqual(variant.created,{revision:['unused']});
 assert.deepEqual(variant.state.objects.map(e=>e.materialPath),['lesson/old','lesson/new']);
});

test('locks, unsuitable sources, incompatible form state and concurrent edits refuse the whole change',async()=>{
 for(const f of [fixture([{...sheet,locked:true}]),fixture([sheet],[],[next,next]),fixture([sheet],[],[next],false),
  fixture([sheet],[],[{...next,customData:{...next.customData,interactiveHtmlPageOrientation:'landscape'}}])]){
  assert.equal((await f.apply(replacement)).applied,false);
  assert.equal(f.scene()[0].version,1);
 }
 for(const operation of [removal,replacement]){
  const form=fixture();
  form.inputDuringSave();
  assert.equal((await form.apply(operation)).applied,false);
 }
 const verifying=fixture();
 verifying.editDuringVerification();
 assert.equal((await verifying.apply(replacement)).applied,false);
 assert.equal(verifying.scene()[0].y,80);
 const f=fixture();
 f.editDuringSave();
 assert.equal((await f.apply(replacement)).applied,false);
 assert.equal(f.scene()[0].x,70);
 assert.equal(f.scene()[0].customData?.interactiveHtmlId,'old');
});

test('image replacement updates archive metadata and bitmap together, keeping crop-dependent placements intact',async()=>{
 const image={...sheet,type:'image',fileId:'original',status:'saved',crop:null,
  customData:{sourceKind:'image',assetId:'original',archiveMaterialPath:'lesson/a.png'}} as ExcalidrawElement;
 const replacementImage={...image,fileId:'replacement',
  customData:{sourceKind:'image',assetId:'replacement',archiveMaterialPath:'lesson/b.png'}} as ExcalidrawElement;
 const f=fixture([image],[],[replacementImage]);
 const result=await f.apply(replacement);
 assert.ok(result.undo);
 assert.deepEqual(f.scene(),[{...replacementImage,version:2}]);
 await f.undo(result.undo);
 assert.deepEqual(f.scene(),[{...image,version:3}]);
 const cropped=fixture([{...image,crop:{x:1,y:1,width:100,height:100,naturalWidth:120,naturalHeight:120}}],[],[replacementImage]);
 assert.equal(cropped.inspect().objects[0].placementReplaceable,false);
 assert.equal((await cropped.apply(replacement)).applied,false);
});
