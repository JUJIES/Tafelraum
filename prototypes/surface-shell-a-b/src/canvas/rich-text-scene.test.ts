import assert from 'node:assert/strict';
import test, {mock} from 'node:test';
import type {ExcalidrawTextElement} from '@excalidraw/excalidraw/element/types';
import * as rich from './rich-text.ts';

mock.module('@excalidraw/excalidraw',{namedExports:{
  newElementWith:(element:object,patch:object)=>({...element,...patch}),
  convertToExcalidrawElements:(elements:object[])=>elements.map(element=>({...element,type:'image'})),
}});
// Deterministic font measurement: tests exercise scene/gesture ownership, not
// browser font rendering, which is covered by the real CanvasSurface fixture.
let rasterizations = 0;
mock.module('./rich-text.ts',{namedExports:{...rich,rasterizeRichText:(document:rich.RichText,width:number,wrap:boolean,lineHeight:number)=>{
  rasterizations++;
  const font=document.runs[0].style.fontSize;
  return {dataURL:'data:image/png;base64,test',width:wrap?width:document.text.length*font/2,
    height:Math.ceil(document.text.length*font/2/width)*font*lineHeight};
}}});
const {reconcileRichTextScene, clearRichTextRasterCache}=await import('./rich-text-scene.ts');
const source={id:'text',type:'text',x:100,y:100,width:420,height:144,angle:0,
  text:'Ein längerer Text. '.repeat(10),originalText:'Ein längerer Text. '.repeat(10),
  strokeColor:'#111111',fontSize:24,fontFamily:2,lineHeight:1.2,autoResize:false,
  verticalAlign:'top',containerId:null,isDeleted:false,customData:{}} as ExcalidrawTextElement;
const sourceOf=(elements:readonly {id:string}[])=>elements.find(element=>element.id==='text') as ExcalidrawTextElement;

test('rich resize leaves native gesture geometry intact and scales semantic spans',()=>{
  const initial={...source,customData:{richText:rich.richTextFromNative(source)}};
  const prepared=sourceOf(reconcileRichTextScene([initial]).elements);
  const resized={...prepared,width:prepared.width*1.06,height:prepared.height*1.06,fontSize:prepared.fontSize*1.06};
  const result=sourceOf(reconcileRichTextScene([resized],null,null,'text').elements);
  assert.equal(result.width,resized.width);
  assert.equal(result.height,resized.height);
  assert.equal(result.customData?.richText && rich.readRichText(result.customData.richText)?.runs[0].style.fontSize,24*1.06);
  const repeated=sourceOf(reconcileRichTextScene([result],null,null,'text').elements);
  assert.equal(repeated.width,result.width);
  assert.equal(repeated.height,result.height);
  assert.equal(repeated.fontSize,result.fontSize);
  const finished=sourceOf(reconcileRichTextScene([result]).elements);
  assert.equal(finished.width,resized.width);
  assert.ok(Math.abs(finished.height-resized.height)<1e-10);
});

test('palette edits and older text align the native baseline without rescaling authored spans',()=>{
  const document=rich.styleRichText(rich.richTextFromNative(source),0,5,{fontSize:48});
  const result=sourceOf(reconcileRichTextScene([{...source,customData:{richText:document}}]).elements);
  assert.equal(result.fontSize,48);
  assert.deepEqual(rich.readRichText(result.customData?.richText)?.runs.map(run=>run.style.fontSize),[48,24]);
});

test('side resizing reflows at the existing span size',()=>{
  const document=rich.richTextFromNative(source);
  const result=sourceOf(reconcileRichTextScene([{...source,width:210,customData:{richText:document}}],null,null,'text').elements);
  assert.equal(result.width,210);
  assert.equal(result.fontSize,24);
  assert.equal(rich.readRichText(result.customData?.richText)?.runs[0].style.fontSize,24);
});

test('new rendition references reach the scene before addFiles initializes their bitmap cache',async()=>{
  const {applyRichTextScene}=await import('./rich-text-scene.ts');
  const installed=new Set<string>(),files:Record<string,unknown>={},calls:string[]=[];
  const api={updateScene:({elements}:any)=>{calls.push('scene');for(const item of elements)if(item.fileId)installed.add(item.fileId);},
    getFiles:()=>files,addFiles:(added:any[])=>{calls.push('files');for(const file of added){assert.ok(installed.has(file.id));files[file.id]=file;}}};
  const file={id:'rendition',dataURL:'data:image/png;base64,test',mimeType:'image/png',created:1};
  applyRichTextScene(api as any,{changed:true,elements:[{type:'image',fileId:'rendition'}] as any,files:[file] as any},'NEVER' as any);
  assert.deepEqual(calls,['scene','files']);
  delete files.rendition;calls.length=0;
  applyRichTextScene(api as any,{changed:false,elements:[],files:[file] as any},'NEVER' as any);
  assert.deepEqual(calls,['files'],'unchanged geometry must still repair missing derived bytes');
});

test('a formatting commit installs the edited source and its rendition together before adding new bytes', async () => {
  const {applyRichTextScene} = await import('./rich-text-scene.ts');
  const calls: string[] = [];
  const rendition = {type:'image', fileId:'new-bitmap'};
  const elements = [source, rendition];
  const api = {
    updateScene(update: any) {
      assert.equal(update.appState?.editingTextElement, source);
      assert.equal(update.elements, elements);
      assert.equal(update.captureUpdate, 'IMMEDIATELY');
      calls.push('scene');
    },
    getFiles: () => ({}),
    addFiles() { calls.push('files'); },
  };
  applyRichTextScene(api as any, {changed:true, elements, files:[{id:'new-bitmap'}]} as any, 'IMMEDIATELY' as any, source);
  assert.deepEqual(calls, ['scene','files']);
});

test('unchanged text survives a scene larger than the shared raster cache', () => {
  const sources = Array.from({ length: 65 }, (_, index) => ({
    ...source, id: 'large-' + index, customData: { richText: rich.richTextFromNative(source) },
  }));
  const initial = reconcileRichTextScene(sources);
  const before = rasterizations;
  const repeated = reconcileRichTextScene(initial.elements);
  assert.equal(rasterizations, before);
  assert.deepEqual(repeated.files.map(file => file.id), initial.files.map(file => file.id));

  const resized = reconcileRichTextScene(repeated.elements.map(element =>
    element.id === sources[0].id ? { ...element, width: 210 } : element));
  assert.equal(rasterizations, before + 1);
  assert.notEqual(resized.files[0].id, initial.files[0].id);

  clearRichTextRasterCache();
  const refreshed = reconcileRichTextScene(resized.elements);
  assert.equal(rasterizations, before + 1 + sources.length);
  assert.notEqual(refreshed.files[0].id, resized.files[0].id);
});

test('fresh editors share rasters only while the loaded faces and text match', async () => {
  const {syncRichTextFonts} = await import('./rich-text-scene.ts');
  const face = {family:'"Nunito"', status:'loaded'} as FontFace;
  const other = {family:'Unrelated', status:'loaded'} as FontFace;
  const late = {family:'Excalifont', status:'unloaded'} as FontFace;
  const open = () => reconcileRichTextScene([{...source, customData:{richText:rich.richTextFromNative(source)}}]);
  syncRichTextFonts([face, late]);
  const first = open();
  const before = rasterizations;
  assert.equal(syncRichTextFonts([other, late, face]), false);
  assert.equal(open().files[0].id, first.files[0].id);
  assert.equal(rasterizations, before);
  assert.equal(syncRichTextFonts([face, {...late, status:'loaded'} as FontFace]), true);
  assert.notEqual(open().files[0].id, first.files[0].id);
  assert.equal(rasterizations, before + 1);
  assert.equal(syncRichTextFonts([face]), true);
  assert.equal(syncRichTextFonts([{...face} as FontFace]), true);
  const reopened = open();
  const changed = {...source, text:'Neu', originalText:'Neu'};
  const edited = reconcileRichTextScene([{...changed, customData:{richText:rich.richTextFromNative(changed)}}]);
  assert.notEqual(edited.files[0].id, reopened.files[0].id);
  assert.equal(rasterizations, before + 3);
});

test('warm initial data reuses only matching image identity and derives the entire presentation from the source', async () => {
  const {cachedRichTextScene, syncRichTextFonts} = await import('./rich-text-scene.ts');
  const face = {family:'Nunito', status:'loaded'} as FontFace;
  const fonts = Object.assign([face], {status:'loaded'}) as unknown as FontFaceSet;
  syncRichTextFonts(fonts);
  const text = {...source, customData:{richText:rich.richTextFromNative(source)}};
  assert.equal(cachedRichTextScene([text], [], fonts), null);
  const first = reconcileRichTextScene([text]);
  const image = first.elements[0];
  const saved = {...image, seed:71, versionNonce:82, version:3, updated:44, index:'a2',
    locked:false, link:'untrusted', groupIds:['old'], crop:{x:1}} as typeof image;
  const before = rasterizations;
  const initial = cachedRichTextScene([text], [saved], fonts)!;
  assert.equal(initial.files[0].id, first.files[0].id);
  assert.equal(initial.files[0].dataURL, first.files[0].dataURL);
  assert.deepEqual(initial.elements[0], {...image, seed:71, versionNonce:82, version:3, updated:44, index:'a2'});
  assert.notEqual(initial.elements[0], saved);
  const moved = cachedRichTextScene([{...text, x:text.x+1}], [saved], fonts)!;
  assert.equal(moved.elements[0].x, text.x+1);
  assert.notEqual(moved.elements[0].versionNonce, saved.versionNonce);
  const changed = {...text, text:'Neu', originalText:'Neu'};
  const mixed = cachedRichTextScene([text, {...text,id:'other'}], [saved], fonts)!;
  assert.equal(mixed.files.length, 1);
  assert.equal(mixed.elements.at(-1)?.id, 'other');
  for (const source of [changed, {...text, width:123}]) {
    const miss = cachedRichTextScene([source], [saved], fonts)!;
    assert.deepEqual(miss.elements, [source]);
    assert.deepEqual(miss.files, []);
  }
  assert.equal(cachedRichTextScene([text], [saved], Object.assign([face], {status:'loading'}) as unknown as FontFaceSet), null);
  const replaced = Object.assign([{...face}], {status:'loaded'}) as unknown as FontFaceSet;
  assert.equal(cachedRichTextScene([text], [saved], replaced), null);
  assert.equal(rasterizations, before, 'initial scene must never rasterize with provisional fonts');
});
