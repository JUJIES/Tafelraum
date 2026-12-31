// Preview build only. Scenes and drawings are isolated to this document and reset on reload.
const boards = new Map();
const images = new Map();
// Only the two packaged lessons have server-backed boards. Browser starter
// scenes and edits created in the tab must stay in memory.
const packaged = fetch('/api/archive').then(r=>r.json()).then(data=>new Set(data.catalog.lessons.map(l=>l.id)));
export function beginSnapshotRead(id) {
  const pending=packaged.then(ids=>ids.has(id)&&!boards.has(id)
    ? fetch('/api/archive/lessons/'+encodeURIComponent(id)+'/board') : null);
  void pending.catch(()=>{});
  return pending;
}
export async function loadCanvasSnapshot(id,resolveRecovery,beforeAdoption,pending) {
  await beforeAdoption;
  if (!boards.has(id)) {
    const response = await (pending ?? beginSnapshotRead(id));
    if (!response) return null;
    if (!response.ok) throw Error('Preview board unavailable');
    const board=await response.json();
    if((await packaged).has(id)){
      const area=document.querySelector('.workspace')?.getBoundingClientRect();
      const width=area?.width || innerWidth-280, height=area?.height || innerHeight-100;
      if (width<620 && height>width*1.35) {
        const sheet=board.elements.find(el=>el.id==='worksheet');
        const film=board.elements.find(el=>el.id==='video');
        sheet.x=(film.width-sheet.width)/2;
        sheet.y=film.y+film.height+52;
      }
      const right=Math.max(...board.elements.map(el=>el.x+el.width));
      const bottom=Math.max(...board.elements.map(el=>el.y+el.height));
      const zoom=Math.max(.1,Math.min((width-Math.min(68,width*.09))/right,(height-80)/bottom));
      board.viewport={scrollX:width/(2*zoom)-right/2,scrollY:(height-60)/(2*zoom)-bottom/2,zoom:{value:zoom}};
    }
    boards.set(id,board);
  }
  return structuredClone(boards.get(id));
}
export async function saveCanvasSnapshot(id,scene) { boards.set(id,structuredClone(scene)); }
export async function clearCanvasSnapshot(id) { boards.set(id,null); }
export async function loadCanvasFiles(id,ids) {
  if((await packaged).has(id)){
    const pictures=Object.fromEntries((boards.get(id)?.elements ?? [])
      .filter(el=>el.type==='image' && el.customData?.sourceFileName)
      .map(el=>[el.fileId,el.customData.sourceFileName]));
    await Promise.all(ids.filter(key=>Object.hasOwn(pictures,key)&&!images.get(id)?.has(key)).map(async key=>{
      const response=await fetch('/api/archive/lessons/'+id+'/materials/file?path='+encodeURIComponent(pictures[key]));
      if(!response.ok)throw Error('Missing lesson image');
      const reader=new FileReader();
      const blob=await response.blob();
      const dataURL=await new Promise((resolve,reject)=>{
        reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);
      });
      await saveCanvasFiles(id,[{id:key,dataURL,mimeType:blob.type,created:1,lastRetrieved:1}]);
    }));
  }
  const starter=id+'-picture';
  if(ids.includes(starter) && !images.get(id)?.has(starter)){
    const response=await fetch('/api/archive/lessons/'+encodeURIComponent(id)+'/starter-image');
    if(!response.ok)throw Error('Starter picture unavailable');
    await saveCanvasFiles(id,[await response.json()]);
  }
  return Object.fromEntries(ids.filter(key=>images.get(id)?.has(key)).map(key=>[key,images.get(id).get(key)]));
}
export async function saveCanvasFiles(id,files) { if(!images.has(id))images.set(id,new Map());for(const file of files)images.get(id).set(file.id,file); }
export async function clearCanvasFiles(id) { images.delete(id); }
export async function syncLocalCanvasStateToFileArchive(){return {savedSnapshots:0,savedAssets:0}}
export async function copyCanvasLessonState(source,target){await saveCanvasSnapshot(target,await loadCanvasSnapshot(source));images.set(target,new Map(images.get(source)));}

export const cacheCanvasRecoveryDraft=saveCanvasSnapshot;
export function stageLessonMaterialCopy(){throw Error('Copy unavailable in the preview')}
export function discardStagedLessonMaterialCopy(){}
