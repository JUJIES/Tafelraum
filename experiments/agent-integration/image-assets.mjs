import {randomUUID} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pdfPictures} from './document-read.mjs';
import {raster} from './image-raster.mjs';
import {bindMaterialDirectory, publishMediaFile, withMaterialSnapshot, withMaterialStaging} from './workspace-material.mjs';

const integer = {type:'integer'};
const properties = {
  action:{type:'string',enum:['inspect','edit','extract','page','sheet','compare']},
  attachment:{type:'string'}, page:integer, generation:integer,
  paths:{type:'array',items:{type:'string'}},
  corners:{type:'array',minItems:4,maxItems:4,items:{type:'object',additionalProperties:false,required:['x','y'],
    properties:{x:{type:'number'},y:{type:'number'}}}},
  regions:{type:'array',items:{type:'object',additionalProperties:false,required:['x','y','width','height'],
    properties:{x:integer,y:integer,width:integer,height:integer}}},
  rows:integer,columns:integer,width:integer,height:integer,padding:integer,
  preview:{type:'boolean'},rotate:{type:'number',minimum:-360,maximum:360},mirror:{type:'boolean'},trim:{type:'boolean'},
  clearBorder:integer,contrast:{type:'number'},brightness:{type:'number'},printWidthMm:{type:'number'},
};
export const imageAssetsTool = {
  name:'image_assets',
  description:'Local image tools. Input: attachment ID, workspace paths (PNG/JPEG/WebP), or generation (1-based native image in this turn, 0 latest). Returns files with fresh PNG paths except inspect and compare. PDF attachment or workspace PDF: extract embedded images in original resolution (may omit masks, labels and vectors) or page for a high-resolution render, page starts at 1. inspect: dimensions, alpha, contrast and effective ppi at printWidthMm. edit: copy or correct perspective with corners (4 normalized x,y points 0–1 clockwise from top left), crop regions in corrected pixels or split by rows/columns, rotate clockwise in fractional degrees (expands frame), mirror, resize (one dimension preserves ratio), contrast/brightness factors 0–3, clearBorder 0–255 removes edge-connected near-white at this tolerance, trim transparent margins. sheet: multiple paths in a transparent grid with columns, cell width/height and padding. compare: changed pixel count and bounds for two equal-sized images. preview=true adds a numbered visual overview. Up to 32 outputs. No archive changes.',
  inputSchema:{type:'object',properties,required:['action'],additionalProperties:false},
};

const limit = 16*1024*1024;
function validate(o) {
  const valid = (n,min,max) => Number.isSafeInteger(n) && n>=min && n<=max;
  if (!properties.action.enum.includes(o.action) || Object.keys(o).some(k=>!Object.hasOwn(properties,k))
    || ['attachment','paths','generation'].filter(k=>Object.hasOwn(o,k)).length!==1
    || ('paths' in o && (!Array.isArray(o.paths) || !valid(o.paths.length,1,32) || o.paths.some(p=>typeof p!=='string'||!p)))
    || ('attachment' in o && (typeof o.attachment!=='string' || !o.attachment))
    || ('generation' in o && !valid(o.generation,0,Number.MAX_SAFE_INTEGER))
    || ('page' in o && !valid(o.page,1,Number.MAX_SAFE_INTEGER))
    || ['width','height'].some(k=>k in o && !valid(o[k],1,8192))
    || ['columns','rows'].some(k=>k in o && !valid(o[k],1,32))
    || ['mirror','trim','preview'].some(k=>k in o && typeof o[k]!=='boolean')
    || ['contrast','brightness'].some(k=>k in o && !(Number.isFinite(o[k]) && o[k]>=0 && o[k]<=3))
    || ('padding' in o && !valid(o.padding,0,4096))
    || ('rotate' in o && (!Number.isFinite(o.rotate)||Math.abs(o.rotate)>360))
    || ('printWidthMm' in o && (!Number.isFinite(o.printWidthMm)||o.printWidthMm<=0))
    || ('corners' in o && (o.action!=='edit' || !Array.isArray(o.corners) || o.corners.length!==4 ||
      o.corners.some(point=>![point?.x,point?.y].every(v=>Number.isFinite(v) && v>=0 && v<=1))))
    || ('regions' in o && (!Array.isArray(o.regions) || !valid(o.regions.length,1,32) || o.rows || o.columns))
    || (['page','extract'].includes(o.action) && (o.rows || o.columns || o.regions))
    || (o.action==='compare' && o.paths?.length!==2)
    || (o.action==='sheet' && !o.paths)
    || (o.action!=='sheet' && (o.paths?.length??1)*(o.regions?.length??(o.rows??1)*(o.columns??1))>32)) {
    throw Error('Bildquelle, Maße und Anzahl der Ausschnitte prüfen.');
  }
}

// One author per turn. Provider paths are outside the sandbox and are never opened.
export function imageAssets(workspace, context, checkAccess) {
  const staging=context?.attachmentStaging;
  const generated=[];
  let retained=0;
  async function receive(item,signal) {
    await checkAccess(signal);
    const {validatePng}=await import('./media-image.mjs');
    if (typeof item.result!=='string' || item.result.length>4*Math.ceil(limit/3)) throw Error('Kein PNG empfangen.');
    const bytes=Buffer.from(item.result,'base64');
    if (bytes.length<33 || bytes.length>limit || retained+bytes.length>64*1024*1024
        || bytes.toString('base64')!==item.result) throw Error('Bilddaten ungültig oder zu groß.');
    const w=bytes.readUInt32BE(16), h=bytes.readUInt32BE(20);
    if (!w || !h || w>8192 || h>8192 || w*h>16000000) throw Error('Ungültige Bildgröße.');
    validatePng(bytes,w,h,false);
    generated.push(bytes);
    retained+=bytes.length;
  }

  async function offer(signal) {
    if (!context?.offerMaterial || !generated.length) return 0;
    // Explicit offers (e.g. a finished worksheet) take precedence over intermediate assets.
    let count=0;
    for (const png of generated.slice(0,5)) {
      await checkAccess(signal);
      await withMaterialStaging('native-image-',async root=>{
        const path='media-'+randomUUID()+'.png';
        await writeFile(join(root,path),png,{flag:'wx',mode:0o600,signal});
        await context.offerMaterial({kind:'file',title:generated.length===1?'Bild':'Bild '+(count+1),
          files:[{root,path,packageFolder:false}]},signal);
      },staging);
      count++;
    }
    return count;
  }

  async function run(o,signal) {
    validate(o);
    const checkWorkspace=await bindMaterialDirectory(workspace);
    const inputs=[];
    if (o.paths) {
      let size=0;
      for (const path of o.paths) {
        const bytes=await withMaterialSnapshot({sourceRoot:workspace,sourcePath:path,stagingRoot:staging,signal,
          maxBytes:limit,timeout:15000},file=>readFile(file,{signal}));
        if ((size+=bytes.length)>32*1024*1024) throw Error('Weniger Bilder gleichzeitig wählen.');
        inputs.push(bytes);
      }
    } else if (o.attachment) {
      const file=context?.attached?.find(f=>f.id===o.attachment);
      if (!file) throw Error('Anhang nicht verfügbar.');
      inputs.push(Buffer.from(file.data,'base64'));
    } else {
      const bytes=generated.at(o.generation-1);
      if (!bytes) throw Error('Kein solches natives Bild in diesem Auftrag.');
      inputs.push(bytes);
    }
    return withMaterialStaging('images-',async root=>{
      const pdf=['extract','page'].includes(o.action);
      if (pdf && (inputs.length!==1 || !inputs[0].subarray(0,5).equals(Buffer.from('%PDF-')))) throw Error('Eine PDF wählen.');
      const pictures=pdf ? await pdfPictures(inputs[0],o.page??1,root,signal,o.action==='page') : inputs;
      const encoded=pictures.map(b=>{
        if (b.length<12 || !(b.readUInt32BE(0)===0x89504e47 || b.readUInt16BE(0)===0xffd8 || (b.toString('latin1',0,4)==='RIFF' && b.toString('latin1',8,12)==='WEBP'))) throw Error('PNG, JPEG oder WebP wählen.');
        return b.toString('base64');
      });
      const result=await raster(encoded,o,signal,root,workspace);
      for (const file of result.files??[]) {
        if (!file.png) continue;
        await checkAccess(signal);
        file.path='media-'+randomUUID()+'.png';
        await writeFile(join(root,file.path),Buffer.from(file.png,'base64'),{flag:'wx',mode:0o600,signal});
        delete file.png;
        await publishMediaFile(root,file.path,workspace,checkWorkspace,signal);
      }
      return result;
    },staging);
  }
  return {receive,offer,run};
}
