// Transport a teaching template. Rebuild all archive identity at the destination.
import { readClipFrames } from './canvas-agent-protocol.mjs';
import { projectElement, teachingData } from './lesson-package-elements.mjs';
import path from 'node:path';
import { lstat, readFile, writeFile, unlink } from 'node:fs/promises';
import { archiveDirectoryAvailable, isSafeSegment, lessonMaterialArchivePath } from './archive-material-paths.mjs';
import { listInteractiveMaterialFiles, readInteractiveMaterialPackage } from './interactive-material.mjs';
import { jsonBytes, pathKey, portablePath, unpackPackage, writePackage } from './lesson-package-zip.mjs';

function ensure(ok, message = 'Unvollständige oder ungültige Unterrichtsdatei.') {
  if (!ok) throw new Error(message);
}
async function json(file) {
  const info = await lstat(file);
  ensure(info.isFile() && info.size <= 32 * 1024 * 1024);
  return JSON.parse(await readFile(file, 'utf8'));
}
function publicLink(value) {
  ensure(typeof value === 'string');
  const url = new URL(value);
  const sensitive = /token|password|signature|api[-_]?key|secret|auth(?:orization)?$|^sig$|^code$/i;
  const fragment = new URLSearchParams(url.hash.slice(1).replaceAll('?','&'));
  ensure(['https:', 'http:'].includes(url.protocol) && !url.username && !url.password &&
    !/^(localhost|127\.|0\.0\.0\.0|\[::1\]|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(url.hostname)
    && ![...url.searchParams.keys(), ...fragment.keys()].some(k => sensitive.test(k)),
    'Privaten oder lokalen Link vor dem Teilen entfernen.');
}

const kinds = new Set(['rectangle','diamond','ellipse','text','line','arrow','freedraw','image','frame','magicframe']);
function coverMemory(memory) {
  function rectangle(value) {
    const {x,y,width,height} = value ?? {};
    ensure([x,y,width,height].every(Number.isFinite) && width>0 && height>0);
    return {x,y,width,height};
  }
  ensure(memory?.version===1 && ['left','right','top','bottom'].includes(memory.edge));
  return {version:1,edge:memory.edge,rect:rectangle(memory.rect),
    ...(memory.closedRect ? {closedRect:rectangle(memory.closedRect)} : {})};
}

function template(snapshot) {
  if (snapshot === null) return { schemaVersion: 1, elements: [], clips: [], viewport: {scrollX:0,scrollY:0,zoom:{value:1}} };
  ensure(snapshot.schemaVersion === 1 && Array.isArray(snapshot.elements) && snapshot.elements.length <= 100000);
  const elements = [];
  const sources = snapshot.elements.filter(e => !e.isDeleted &&
    !['rich-text-rendition-v1','lesson-notes'].includes(e.customData?.role));
  const ids = new Set();
  for (const source of sources) {
    const e = projectElement(source);
    elements.push(e);
    ensure(kinds.has(e.type) && typeof e.id === 'string' && e.id && !ids.has(e.id)
      && [e.x,e.y,e.width,e.height].every(Number.isFinite));
    ids.add(e.id);
    if (e.link) publicLink(e.link);
    if (e.boundElements) ensure(Array.isArray(e.boundElements) && e.boundElements.every(b=>typeof b.id==='string'));
    if (e.type === 'text') ensure(typeof e.text === 'string');
    if (e.type === 'image') ensure(isSafeSegment(e.fileId));
    const data = source.customData;
    if (!data) continue;
    ensure(typeof data === 'object' && !Array.isArray(data));
    ensure(!data.embeddedAppId && data.surfaceKind !== 'embedded-app','Eingebettete Desktop-Apps sind nicht übertragbar.');
    if (data.sourceUrl) publicLink(data.sourceUrl);
    e.customData = teachingData(data);
    if (data.sourceFileName) e.customData.sourceFileName = path.posix.basename(portablePath(data.sourceFileName));
    if (data.materialKind !== 'interactive-html') delete e.customData.sourceEntry;
    if (data.tafelraumImageCoverMemory != null)
      e.customData.tafelraumImageCoverMemory = coverMemory(data.tafelraumImageCoverMemory);
  }
  for (const e of elements) {
    if (e.boundElements) e.boundElements = e.boundElements.filter(b=>ids.has(b.id));
    if (e.containerId && !ids.has(e.containerId)) e.containerId = null;
    if (e.frameId && !ids.has(e.frameId)) e.frameId = null;
    for (const key of ['startBinding','endBinding']) if (e[key] && !ids.has(e[key].elementId)) e[key] = null;
  }
  const clips = readClipFrames(snapshot.clips);
  for (const clip of clips) {
    if (clip.kind === 'material') ensure(ids.has(clip.elementId));
    for (const anchor of [clip.pdfAnchor,clip.htmlAnchor]) if (anchor) ensure(ids.has(anchor.elementId));
  }
  const {scrollX,scrollY,zoom} = snapshot.viewport ?? {scrollX:0,scrollY:0,zoom:{value:1}};
  ensure([scrollX,scrollY,zoom?.value].every(Number.isFinite) && zoom.value>0);
  return {schemaVersion:1,elements,clips,viewport:{scrollX,scrollY,zoom:{value:zoom.value}}};
}

export function canvasFileIds(scene) {
  const ids = new Set();
  for (const e of scene.elements) if (e.type === 'image') {
    ensure(isSafeSegment(e.fileId));
    ids.add(e.fileId);
    const scan = e.customData?.scanEnhancement;
    for (const id of [scan?.originalFileId,scan?.sourceOriginalFileId,scan?.enhancedFileId]) {
      if (id != null) { ensure(isSafeSegment(id)); ids.add(id); }
    }
  }
  return ids;
}

function bind(data, material, lesson) {
  const kind = data.materialKind;
  if (kind === 'interactive-html') {
    ensure(material.kind === 'interactive');
    data.interactiveHtmlId = path.posix.basename(material.path);
    data.sourceEntry = material.entry;
    if (typeof data.sourceTitle !== 'string' || !data.sourceTitle.trim()) data.sourceTitle = material.name;
  } else if (kind === 'audio' || kind === 'video') {
    ensure(material.kind === kind);
    data.sourceMaterialPath = material.path;
    data.sourceFileName = path.posix.basename(material.path);
  } else if (kind === 'youtube' || kind === 'link') {
    ensure(material.kind === 'link');
    data.sourceUrl = material.url;
    if (kind === 'youtube') { ensure(material.videoId); data.videoId = material.videoId; }
  }
  if (lesson) {
    data.archiveMaterialPath = lessonMaterialArchivePath(lesson) + '/' + material.path;
    if (['interactive-html','audio','video'].includes(kind)) data.sourceLessonId = lesson.id;
    delete data.packageMaterialId;
  } else {
    delete data.archiveMaterialPath;
    data.packageMaterialId = material.id;
  }
}

function needsSource(data) {
  return ['interactive-html','audio','video','youtube','link'].includes(data.materialKind);
}

function portableAsset({fileId,fileName,mimeType,created}) {
  ensure(isSafeSegment(fileId) && isSafeSegment(fileName) &&
    ['image/png','image/jpeg','image/webp','image/svg+xml','image/gif'].includes(mimeType));
  return { fileId,fileName,mimeType,created:Number.isFinite(created) ? created : 0 };
}

async function regular(root,file) {
  ensure(await archiveDirectoryAvailable(root,path.dirname(file)) && (await lstat(file)).isFile());
  return file;
}

function uniquePath(source, used) {
  const original = portablePath(source);
  const ext = source.startsWith('interaktiv/') ? '' : path.posix.extname(source);
  let name = source;
  for (let n=2;used.has(pathKey(name));n++) name = original.slice(0, original.length-ext.length)+'-'+n+ext;
  used.add(pathKey(name));
  return name;
}

const maxMaterials = 4096;
function reviewLabels(materials) {
  const names = materials.map(m => m.displayName || m.name);
  const seen = new Set(), duplicate = new Set();
  for (const name of names) {
    if (seen.has(name)) duplicate.add(name);
    seen.add(name);
  }
  return names.map((name,i) => duplicate.has(name) ? name + " (" + materials[i].path + ")" : name);
}

function reviewDetails(scene,materials,paths) {
  const labels = reviewLabels(materials);
  const links = new Set();
  for (const e of scene.elements) {
    if (e.link) links.add(e.link);
    if (e.customData?.sourceUrl) links.add(e.customData.sourceUrl);
  }
  for (const m of materials) if (m.kind==='link') links.add(m.url);
  const counts = {board:scene.elements.length ? 1 : 0, clips:scene.clips.length, links:links.size};
  for (const item of materials) if (item.kind !== 'link')
    counts[item.kind] = (counts[item.kind] ?? 0) + 1;
  const items = materials.map((m,i)=>({kind:m.kind,label:labels[i],path:m.path,
    ...(m.kind==='interactive' ? {entry:m.entry} : {}),
    ...(m.kind==='link' ? {url:m.url} : {})}));
  return {counts, items, paths, links:[...links], empty:!scene.elements.length && !materials.length,
    openedCovers:scene.elements.some(e=>e.customData?.tafelraumImageCoverMemory)};
}

export async function exportLessonPackage({archiveRoot, lessonRoot, title, snapshot, ownBasis, sources, destination, signal}) {
  ensure(typeof title==='string' && title.trim() && title.length<=80,'Der Titel darf höchstens 80 Zeichen haben.');
  const scene = template(snapshot);
  const entries = new Map(), materials = [], paths = new Set(), bySource = new Map();
  let activities = 0;
  const requested = new Set(scene.elements.map(e=>e.customData?.archiveMaterialPath).filter(Boolean));
  for (const {basis,items} of sources) {
    for (const item of items) {
      signal?.throwIfAborted();
      const key = basis.archivePath+'/'+item.path;
      if (basis !== ownBasis && !requested.has(key)) continue;
      ensure(materials.length < maxMaterials, 'Die Stunde enthält mehr als 4096 Materialien und Links.');
      const portable = item.kind === 'interactive' ? 'interaktiv/activity-'+(++activities)
        : item.kind === 'link' ? item.path : path.posix.basename(item.path);
      const name = uniquePath(portable,paths);
      const material = { id:'m'+(materials.length+1),path:name,kind:item.kind,
        name:item.kind === "interactive" || item.kind === "link" ? item.name : path.posix.basename(name),
        displayName:item.displayName, mimeType:item.mimeType };
      const source = path.join(basis.root,item.path);
      if (item.kind === 'interactive') {
        ensure(await archiveDirectoryAvailable(archiveRoot,source));
        const pkg = await readInteractiveMaterialPackage(source,item.path,{checkRoom:true});
        ensure(!pkg.sentenceCheck,'Material mit externer Satzprüfung wird noch nicht unterstützt.');
        material.entry = pkg.entry;
        for (const file of await listInteractiveMaterialFiles(source)) {
          const from = await regular(archiveRoot,path.join(source,file.path));
          const value = file.path === 'manifest.json' && name !== item.path
            ? jsonBytes({...await json(from),id:path.posix.basename(name)}) : from;
          entries.set('material/'+name+'/'+file.path,value);
        }
      } else if (item.kind === 'link') {
        publicLink(item.url);
        Object.assign(material,{url:item.url,videoId:item.videoId});
      } else entries.set('material/'+name,await regular(archiveRoot,source));
      materials.push(material);
      bySource.set(key,material);
    }
  }
  for (const e of scene.elements) {
    const data = e.customData;
    if (!data) continue;
    delete data.packageMaterialId;
    if (!data.archiveMaterialPath && !needsSource(data)) continue;
    const material = bySource.get(data.archiveMaterialPath);
    ensure(material,'Eine Materialquelle fehlt. Bitte die Stunde vor dem Export prüfen.');
    bind(data,material);
  }
  const ids = canvasFileIds(scene), assets = [];
  if (ids.size) {
    const assetRoot = path.join(lessonRoot,'assets');
    const index = await json(await regular(archiveRoot,path.join(assetRoot,'manifest.json')));
    for (const record of index.assets) if (ids.delete(record.fileId)) {
      const asset = portableAsset(record);
      assets.push(asset);
      entries.set('assets/'+asset.fileName,await regular(archiveRoot,path.join(assetRoot,asset.fileName)));
    }
    ensure(!ids.size,'Bilddaten der Stunde fehlen.');
  }
  const texts = scene.elements.filter(e=>e.type==='text').map(e=>e.text);
  const content = { title, texts, clips:scene.clips.map(c=>c.number),
    materials:materials.map(({id,name,kind,displayName})=>({id,name:displayName || name,kind})) };
  const labels = reviewLabels(materials);
  const markdown = ['# '+title,'## Materialien',...materials.map((m,i)=>'- '+labels[i]+' ('+m.path+')'),
    '## Tafeltexte',...texts].join('\n\n');
  entries.set('content.json',jsonBytes(content));
  entries.set('content.md',Buffer.from(markdown));
  entries.set('board/scene.json',jsonBytes(scene));
  entries.set('assets/manifest.json',jsonBytes({schemaVersion:1,assets}));
  entries.set('material/index.json',jsonBytes({schemaVersion:1,materials}));
  await writePackage(destination,title,entries,signal);
  const placed = new Set(scene.elements.map(e => e.customData?.packageMaterialId));
  const unplaced = materials.flatMap((m,i) => placed.has(m.id) ? [] : [labels[i]]);
  return {title,unplaced,materials:labels,...reviewDetails(scene, materials,
    [...entries.keys()].filter(name=>name.startsWith('material/') || name.startsWith('assets/'))
      .filter(name=>name!=='material/index.json' && name!=='assets/manifest.json')),html:materials.filter(m=>m.kind==='interactive').length};
}

// Validate in a private staging directory. Reconstruct the archive's own metadata
// from the checked inventory instead of accepting arbitrary archive files.
export async function prepareLessonPackage({file, root, lesson, signal, materialMimeType, materialKind, normalizedMaterialLink, validMaterialDisplayName}) {
  const { title,names,hints } = await unpackPackage(file,root,undefined,signal);
  signal?.throwIfAborted();
  for (const name of ['mimetype','content.md','content.json','board/scene.json','assets/manifest.json','material/index.json'])
    ensure(names.delete(name));
  const paths = [...names];
  const read = name => json(path.join(root,name));
  const put = (name,data) => writeFile(path.join(root,name),jsonBytes(data));
  const board = await read('board/scene.json');
  ensure(board);
  const scene = template(board);
  const ids = canvasFileIds(scene);
  const assetIndex = await read('assets/manifest.json');
  ensure(assetIndex.schemaVersion === 1 && Array.isArray(assetIndex.assets));
  const assets = assetIndex.assets.map(portableAsset);
  for (const asset of assets) ensure(ids.delete(asset.fileId) && names.delete('assets/'+asset.fileName));
  ensure(!ids.size);
  await put('assets/manifest.json',{schemaVersion:1,assets});

  const index = await read('material/index.json');
  ensure(index.schemaVersion === 1 && Array.isArray(index.materials) && index.materials.length <= maxMaterials);
  const materials = new Map(), order = [], used = new Set(), links = [], labels = [];
  let html = 0;
  for (const item of index.materials) {
    signal?.throwIfAborted();
    const name = portablePath(item.path);
    ensure(isSafeSegment(item.id) && !materials.has(item.id) && !used.has(pathKey(name))
      && !name.split('/').some(s=>s === '_history' || s === 'stunden'));
    used.add(pathKey(name));
    order.push(name);
    if (item.displayName !== undefined) {
      ensure(validMaterialDisplayName(item.displayName));
      labels.push([name,item.displayName]);
    }
    const key = 'material/'+name;
    if (item.kind === 'interactive') {
      ensure(/^interaktiv\/[a-z0-9][a-z0-9._-]*$/i.test(name));
      const pkgRoot = path.join(root,key);
      const pkg = await readInteractiveMaterialPackage(pkgRoot,name,{checkRoom:true});
      ensure(!pkg.sentenceCheck && pkg.entry === item.entry);
      for (const resource of await listInteractiveMaterialFiles(pkgRoot)) ensure(names.delete(key+'/'+resource.path));
      item.name = pkg.title;
      html++;
    } else if (item.kind === 'link') {
      const id = name.slice(7);
      ensure(name.startsWith('@links/') && isSafeSegment(id) && typeof item.name === 'string');
      publicLink(item.url);
      const normalized = normalizedMaterialLink(item.url);
      ensure(item.videoId === normalized.videoId);
      const now = new Date().toISOString();
      links.push({...normalized,id,title:item.name,kind:'link',createdAt:now,updatedAt:now});
    } else {
      const mime = materialMimeType(name);
      ensure(mime && materialKind(mime) === item.kind && !/^(interaktiv|@links)\//i.test(name) && names.delete(key));
      item.name = path.posix.basename(name);
    }
    materials.set(item.id,item);
  }
  ensure(!names.size);
  for (const e of scene.elements) {
    const data = e.customData;
    if (!data) continue;
    ensure(!Object.hasOwn(data,'archiveMaterialPath'));
    if (!data.packageMaterialId && !needsSource(data)) continue;
    const material = materials.get(data.packageMaterialId);
    ensure(material);
    bind(data,material,lesson);
  }
  await put('board/scene.json',scene);
  if (links.length) await put('material/links.json',{schemaVersion:1,links});
  if (labels.length) await put('material/.material-names.json',{schemaVersion:1,names:Object.fromEntries(labels)});
  if (order.length) await put('material/.material-order.json',{schemaVersion:1,paths:order});
  for (const name of ['mimetype','content.md','content.json','material/index.json']) await unlink(path.join(root,name));
  return {title,hints,...reviewDetails(scene,[...materials.values()],paths),materials:reviewLabels([...materials.values()]),html,
    collection:scene.elements.length===0 && materials.size>0};
}
