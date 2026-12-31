// A closed selection of the existing local pipeline; never copy archive/global skills.
import {readFile,writeFile,mkdir,rm,rmdir,rename,mkdtemp,lstat,realpath} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {agentKitFilesFor, agentKitFormat, contentRevision, digest, runtimePackage, validateAgentKitManifest, verifyAgentKit} from '../prototypes/surface-shell-a-b/agent-kit-contract.mjs';
import {checkReferencePreviews, refreshReferencePreviews} from './reference-previews.mjs';
import {checkVideoPreviews, refreshVideoPreviews} from './video-reference-previews.mjs';

export {agentKitFormat};

// A reviewed fingerprint shared across editions, independent of app and platform versions.
const worksheetPath = name => name.startsWith('docs/agent-references/') ||
 name.startsWith('docs/agent-examples/starter-worksheet/') || name.startsWith('docs/agent-examples/starter-chart/') ||
 name.startsWith('.agents/skills/tafelraum-interactive-html/') ||
 name.startsWith('.agents/skills/tafelraum-unterrichtsmaterial/') ||
 ['scripts/check-interactive-material.mjs','scripts/install-interactive-material.mjs',
  'prototypes/surface-shell-a-b/archive-material-paths.mjs',
  'prototypes/surface-shell-a-b/interactive-material.mjs',
  'prototypes/surface-shell-a-b/sentence-check-contract.mjs',
  'prototypes/surface-shell-a-b/interactive-html-playback.mjs'].includes(name);
const materialPath = name => worksheetPath(name) || name.startsWith('docs/agent-video/') ||
 name === 'docs/agent-examples/SUBAGENTS.md' || name.startsWith('docs/agent-examples/dialogue/') ||
 name.startsWith('docs/agent-examples/starter-interactive/') || name === 'docs/agent-examples/MEDIEN.md' ||
 ['scripts/create-explanation.mjs','scripts/lesson-audio.mjs','scripts/lesson-speech.mjs','scripts/lesson-realtime.mjs'].includes(name);

function fingerprint(files, select) {
 return digest(JSON.stringify([...files.keys()].filter(select).sort().map(name=>[name,digest(files.get(name))])));
}

export async function verifyMaterialPeer(files, peer, expected) {
 const approved=(await readFile(path.join(peer,'docs/agent-kit/material.sha256'),'utf8')).trim();
 if (approved!==expected) throw Error('Abweichende Freigabe der zweiten Materialquelle.');
 const sources = new Map();
 for (const name of files.keys()) if (materialPath(name)) sources.set(name,await readFile(path.join(peer,name)));
 if (fingerprint(sources,materialPath)!==expected) throw Error('Abweichende Materialquelle trotz identischem Freigabestand.');
}

// Compare verified output bytes after Markdown rewriting. Neither kit supplies code.
export async function compareBuiltMaterials(left, right) {
 const a = await verifyAgentKit(left, undefined, {peer:true});
 const b = await verifyAgentKit(right, undefined, {peer:true});
 if (a.root === b.root) throw Error('Zwei getrennte Agentenpakete erforderlich.');
 const materials = manifest => new Map(manifest.files.filter(file => materialPath(file.path))
  .map(file => [file.path, file.sha256]));
 const first = materials(a.manifest), second = materials(b.manifest);
 for (const name of new Set([...first.keys(), ...second.keys()])) {
  if (first.get(name) !== second.get(name)) throw Error('Abweichende gebaute Materialdatei: '+name);
 }
}

export async function verifyBuiltAgentKit(repository, directory){
 const {files} = await collectAgentKit(repository);
 return verifyAgentKit(directory, files);
}

export async function verifyDesktopAgentKit(repository, resources) {
 const {manifestSha256} = await verifyBuiltAgentKit(repository,path.join(resources,'agent-kit'));
 const server = path.join(resources,'server');
 const pin = (await readFile(path.join(server,'agent-kit.sha256'),'utf8')).trim();
 if (pin !== manifestSha256) throw Error('Desktop-Server und Agentenpaket haben unterschiedliche Freigaben.');
 for (const name of ['agent-kit-contract.mjs','agent-kit-server.mjs']) {
  const source=await readFile(path.join(repository,'prototypes/surface-shell-a-b',name));
  if (!source.equals(await readFile(path.join(server,name)))) throw Error('Abweichende Desktop-Ressource: '+name);
 }
}
export async function collectAgentKit(repository){
 const root=await realpath(repository),files=new Map();
 await checkReferencePreviews(root);
 await checkVideoPreviews(root);
 const referenceFiles = JSON.parse(await readFile(path.join(root,'docs/agent-references/files.json'),'utf8'));
 const agentKitFiles = agentKitFilesFor(referenceFiles);
 const selection=[...agentKitFiles.map(name=>[name,name]),['README.md','docs/agent-kit/START.md'],['AGENTS.md','docs/agent-kit/AGENTS.md']];
 for(const [target,source] of selection){
  const filename=path.join(root,source),resolved=await realpath(filename);
  if(!(await lstat(filename)).isFile()||!resolved.startsWith(root+path.sep))throw Error('Agentenpaket: unsichere Quelldatei '+source);
  files.set(target,await readFile(filename));
 }
 const worksheetRevision=fingerprint(files,worksheetPath);
 const materialRevision=fingerprint(files,materialPath);
 const approved=(await readFile(path.join(root,'docs/agent-kit/material.sha256'),'utf8')).trim();
 if(materialRevision!==approved)throw Error('Material-Pipeline weicht vom freigegebenen Stand ab: '+materialRevision);
 const metadata=JSON.parse(await readFile(path.join(root,runtimePackage),'utf8'));
 files.set(runtimePackage,Buffer.from(JSON.stringify({name:'@tafelraum/agent-kit-runtime',version:metadata.version,type:'module',license:metadata.license})+'\n'));
 // Keep the complete canonical text. Mark optional developer references absent
 // from this bounded user kit instead of pulling in private/history documents.
 for(const [name,bytes] of files)if(name.endsWith('.md')&&name!=='LICENSE'){
  const parts=bytes.toString('utf8').split(/(```[\s\S]*?```)/g);
  for(let i=0;i<parts.length;i+=2)parts[i]=parts[i].replace(/\[([^\]]+)\]\(([^\s)]+)\)/g,(link,label,href)=>{
   const raw=href.split('#')[0];if(!raw||/^[a-z][a-z0-9+.-]*:/i.test(raw))return link;
   const target=path.posix.normalize(path.posix.join(path.posix.dirname(name),decodeURIComponent(raw)));
   return files.has(target)||[...files.keys()].some(file=>file.startsWith(target.replace(/\/$/,'')+'/'))?link:label+' (Vertiefung im Quellrepository)';
  });
  files.set(name,Buffer.from(parts.join('')));
 }
 const entries=[...files].map(([name,bytes])=>({path:name,bytes:bytes.length,sha256:digest(bytes)}));
 const manifest={format:agentKitFormat,appVersion:metadata.version,worksheetRevision,materialRevision,revision:contentRevision(entries),entry:'README.md',files:entries};
 validateAgentKitManifest(manifest,referenceFiles);
 files.set('agent-kit.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n'));
 return {files,manifest};
}
export async function prepareAgentKit(repository,destination){
 // Refresh derived files before collecting the inventory. Approval stays separate.
 await refreshReferencePreviews(repository);
 await refreshVideoPreviews(repository);
 const {files,manifest}=await collectAgentKit(repository);
 const target=path.resolve(destination);await mkdir(path.dirname(target),{recursive:true});
 const staging=await mkdtemp(path.join(path.dirname(target),'.agent-kit-'));
 try{
  for(const [relative,bytes] of files){const output=path.join(staging,relative);await mkdir(path.dirname(output),{recursive:true});await writeFile(output,bytes,{flag:'wx'});}
  await verifyBuiltAgentKit(repository,staging);
  const stat=await lstat(target).catch(error=>{if(error.code!=='ENOENT')throw error;});
  if (stat) {
   if (!stat.isDirectory()) throw Error('Agentenpaketziel ist kein erzeugter Ordner.');
   const marker=await lstat(path.join(target,'agent-kit.json')).catch(error=>{
    if(error.code!=='ENOENT')throw error;
   });
   if (!marker?.isFile()) throw Error('Vorhandenen Ordner ohne Agentenpaket-Marker erhalten.');
   const before=await verifyAgentKit(target, undefined, {replacement:true});
   // Never recursively remove the destination itself. Keep the previous kit
   // available for rollback until the staged directory has taken its place.
   const backup=await mkdtemp(path.join(path.dirname(target),'.agent-kit-old-'));
   const previous=path.join(backup,'previous');
   try {
    await rename(target,previous);
   } catch(error) {
    await rmdir(backup);
    throw error;
   }
   try {
    const moved=await verifyAgentKit(previous, undefined, {replacement:true});
    if (moved.manifestSha256!==before.manifestSha256) throw Error('Agentenpaket während des Austauschs geändert.');
    await rename(staging,target);
   } catch(error) {
    await rename(previous,target);
    await rmdir(backup);
    throw error;
   }
   await rm(backup,{recursive:true,force:true});
  } else await rename(staging,target);
 }finally{await rm(staging,{recursive:true,force:true});}
 return {root:target,...manifest};
}
if(import.meta.main ?? (process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))){
 if(process.argv[2]==='--compare' && process.argv.length===4){
  // Compare reviewed working sources before freezing them. Never execute the peer's code.
  const own=fileURLToPath(new URL('../',import.meta.url));
  const current=await collectAgentKit(own);
  const peer=await realpath(process.argv[3]);
  if (peer===await realpath(own)) throw Error('Zwei getrennte Quellen erforderlich.');
  await verifyMaterialPeer(current.files, peer, current.manifest.materialRevision);
  console.log(current.manifest.materialRevision);
 }else if(process.argv[2]==='--compare-built' && process.argv.length===5){
  await compareBuiltMaterials(process.argv[3],process.argv[4]);
  console.log('Gebaute Materialdateien stimmen überein.');
 }else if(process.argv[2]==='--verify-desktop' && process.argv.length===4){
  await verifyDesktopAgentKit(fileURLToPath(new URL('../',import.meta.url)),process.argv[3]);
 }else if(process.argv[2]==='--verify' && process.argv.length===4){
  await verifyBuiltAgentKit(fileURLToPath(new URL('../',import.meta.url)),process.argv[3]);
 }else{
  if(process.argv.length!==3 || !process.argv[2]?.trim() || process.argv[2].startsWith('-'))throw Error('node scripts/prepare-agent-kit.mjs AUSGABEORDNER | --verify PAKET | --verify-desktop RESSOURCEN | --compare ZWEITQUELLE | --compare-built KIT_A KIT_B');
  const result=await prepareAgentKit(fileURLToPath(new URL('../',import.meta.url)),process.argv[2]);
  console.log(result.root);
 }
}
