import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile,symlink,mkdir,cp} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createExplanation,readScenes} from './create-explanation.mjs';
import {prepareAgentKit,collectAgentKit,verifyMaterialPeer,verifyDesktopAgentKit} from './prepare-agent-kit.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const run=promisify(execFile);
async function workspace(t) {
 const dir=await mkdtemp(path.join(tmpdir(),'Tafelraum Erklärung-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 return dir;
}

test('both examples are editable, offline HTML built by the shipped CLI alone',async t=>{
 const dir=await workspace(t);
 const kit=path.join(dir,'kit');
 await prepareAgentKit(root,kit);
 const cli=(name,...args)=>run(process.execPath,[path.join(kit,'scripts',name+'.mjs'),...args],{cwd:dir});
 for (const id of ['diagramm','tauchgang']) {
  const input=path.join(kit,'docs/agent-video/examples',id+'.js');
  const target=path.join(dir,id);
  const script=JSON.parse((await cli('create-explanation','--text',input)).stdout);
  assert.ok(script.length>1);
  assert.equal(script[0].file,'01.wav');
  await cli('create-explanation',input,target,'Ein eigener Titel');
  const checked=JSON.parse((await cli('check-interactive-material','--source-dir',target)).stdout);
  assert.equal(checked.id,id);
  assert.equal(checked.title,'Ein eigener Titel');
  const manifest=JSON.parse(await readFile(path.join(target,'manifest.json'),'utf8'));
  assert.equal(manifest.live,undefined);
  assert.equal(manifest.displayDensity,undefined);
  assert.doesNotMatch(await readFile(path.join(target,'index.html'),'utf8'), /data-tafelraum-(surface|paint)/);
  assert.equal(manifest.playback.protocol,'room-v1');
  assert.deepEqual(await readFile(path.join(target,'lesson.js')),await readFile(input));
  await assert.rejects(cli('create-explanation',input,target,'Doppelt'),/EEXIST/);
 }
});

test('the author code is parsed as data, never run by the CLI',async t=>{
 const dir=await workspace(t),source=path.join(dir,'draft.js');
 const scene={title:'Frage',text:'Erst fragen. Dann zeigen.',seconds:2};
 const script=data=>'throw Error("Author script executed"); window.lesson = {scenes: /* scenes */ '+JSON.stringify(data)+' /* /scenes */, render(){}}';
 for (const data of [[],[null],[{...scene,seconds:0}],[{...scene,text:' Antwort.',reveal:[.6,'Antwort']}],[{...scene,reveal:[.6,'fehlt']}],[{...scene,text:'x'.repeat(211)}]]) {
  assert.throws(()=>readScenes(script(data)));
 }
 await writeFile(source,script([scene]));
 await createExplanation(source,path.join(dir,'draft'),'Frage');
 const marker=path.join(dir,'draft','lesson.js');
 if(process.platform!=='win32'){
  await mkdir(path.join(dir,'child','inside'),{recursive:true});
  await symlink(path.join(dir,'child','inside'),path.join(dir,'link'));
  await assert.rejects(createExplanation(source,dir+'/link/../draft','Neu'),/EEXIST/);
 }
 assert.equal(await readFile(marker,'utf8'),script([scene]));
});

test('a copied approval cannot hide changed shared production files',async t=>{
 const dir=await workspace(t);
 const {files,manifest}=await collectAgentKit(root);
 await cp(path.join(root,'docs/agent-kit'),path.join(dir,'docs/agent-kit'),{recursive:true});
 await writeFile(path.join(dir,'docs/agent-kit/material.sha256'),'0'.repeat(64));
 await assert.rejects(verifyMaterialPeer(files,dir,manifest.materialRevision),/Freigabe/);
 await writeFile(path.join(dir,'docs/agent-kit/material.sha256'),manifest.materialRevision);
 for(const name of files.keys()){
  if(name==='agent-kit.json'||name==='README.md'||name==='AGENTS.md'||name.endsWith('/package.json'))continue;
  await cp(path.join(root,name),path.join(dir,name));
 }
 await verifyMaterialPeer(files,dir,manifest.materialRevision);
 await writeFile(path.join(dir,'docs/agent-video/player/player.js'),'changed');
 await assert.rejects(verifyMaterialPeer(files,dir,manifest.materialRevision),/Materialquelle/);
});

test('release checks reject missing arguments and a stale desktop manifest pin',async t=>{
 const dir=await workspace(t);
 for (const flag of ['--compare','--verify','--verify-desktop']) {
  await assert.rejects(run(process.execPath,[path.join(root,'scripts/prepare-agent-kit.mjs'),flag],{cwd:dir}),/AUSGABEORDNER/);
 }
 const kit=path.join(dir,'agent-kit'),server=path.join(dir,'server');
 await prepareAgentKit(root,kit);
 await mkdir(server);
 for(const name of ['agent-kit-contract.mjs','agent-kit-server.mjs']){
  await cp(path.join(root,'prototypes/surface-shell-a-b',name),path.join(server,name));
 }
 const pin=path.join(server,'agent-kit.sha256');
 await writeFile(pin,'0'.repeat(64));
 await assert.rejects(verifyDesktopAgentKit(root,dir),/Freigaben/);
 await writeFile(pin,createHash('sha256').update(await readFile(path.join(kit,'agent-kit.json'))).digest('hex'));
 await verifyDesktopAgentKit(root,dir);
 await writeFile(path.join(server,'agent-kit-contract.mjs'),'old');
 await assert.rejects(verifyDesktopAgentKit(root,dir),/Desktop-Ressource/);
});

test('only selected local images are copied, no links, collisions or partial packages',async t=>{
 const dir=await workspace(t);
 const input=path.join(root,'docs/agent-video/examples/diagramm.js');
 const image=path.join(dir,'bild.png');
 const original=await readFile(path.join(root,'docs/agent-references/overview.png'));
 await writeFile(image,original);
 const target=path.join(dir,'illustration');
 await run(process.execPath,[path.join(root,'scripts/create-explanation.mjs'),input,target,'Beispiel','--image',image]);
 assert.deepEqual(await readFile(path.join(target,'assets/bild.png')),original);
 await assert.rejects(readFile(path.join(target,'assets/overview.png')),{code:'ENOENT'});
 const bad=path.join(dir,'unvollstaendig');
 const fake=path.join(dir,'falsch.png');
 await writeFile(fake,'no actual image data');
 await assert.rejects(createExplanation(input,bad,'Bild',null,[fake]),/Bildformat/);
 const link=path.join(dir,'link.png');
 if (process.platform!=='win32') {
   await symlink(image,link);
   await assert.rejects(createExplanation(input,bad,'Bild',null,[link]),/Reguläre/);
 }
 for (const list of [[image,image],[image,input]]) {
   await assert.rejects(createExplanation(input,bad,'Bild',null,list),/Doppelter|Reguläre/);
   await assert.rejects(readFile(path.join(bad,'assets/bild.png')),{code:'ENOENT'});
 }
});

test('kit image CLI works from a separate workspace without Node on PATH and preserves alpha bytes',async t=>{
 const dir=await workspace(t), kit=path.join(dir,'Agent Kit'), cwd=path.join(dir,'Mein Entwurf');
 await prepareAgentKit(root,kit);
 await mkdir(cwd);
 await cp(path.join(kit,'docs/agent-video/examples/diagramm.js'),path.join(cwd,'fahrt.js'));
 // Two RGBA pixels, transparent then opaque.
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADUlEQVR4AWJigID/AAAAAP///XGLkgAAAAZJREFUAwABGgEC6Hp6wAAAAABJRU5ErkJggg==','base64');
 await writeFile(path.join(cwd,'boot.png'),png);
 const env={...process.env,PATH:cwd};
 const cli=(script,...args)=>run(process.execPath,[path.join(kit,'scripts',script+'.mjs'),...args],{cwd,env});
 await cli('create-explanation','--text','fahrt.js');
 await cli('create-explanation','fahrt.js','fahrt-film','Die Überfahrt','--image','boot.png');
 await cli('check-interactive-material','--source-dir','fahrt-film');
 assert.deepEqual(await readFile(path.join(cwd,'fahrt-film/assets/boot.png')),png);
 const webp=Buffer.from('5249464624000000574542505650382018000000','hex');
 for(const [ext,bytes] of [['png',png.subarray(0,12)],['png',png.subarray(0,-1)],
   ['jpg',Buffer.from('ffd8ffe000104a4649460001','hex')],['jpeg',Buffer.concat([Buffer.from('ffd8ff','hex'),Buffer.alloc(80)])],
   ['webp',webp.subarray(0,12)],['webp',Buffer.concat([webp,Buffer.alloc(20)])]]){
   const file='defekt.'+ext;
   await writeFile(path.join(cwd,file),bytes);
   await assert.rejects(cli('create-explanation','fahrt.js','defekt','Test','--image',file),/Bildformat/);
   await assert.rejects(readFile(path.join(cwd,'defekt/manifest.json')),{code:'ENOENT'});
 }
});

test('Language Bites profile, timed captions and exercise boundaries',async t=>{
 const scene={title:'Prompt',text:'Find a verb. Check it.',seconds:4,series:'language-bites',captions:[[0,0],[0.45,13]],pauseAt:.9};
 const source=scenes=>'/* scenes */'+JSON.stringify(scenes)+'/* /scenes */';
 assert.deepEqual(readScenes(source([scene])),[scene]);
 for(const change of [{series:'unknown'},{pauseAt:1},{pauseAt:0},{captions:[]},
   {captions:[[0,0],[.5,14]]},{captions:[[0,0],[.7,5],[.6,13]]},{reveal:[.5,'Check']}]){
   assert.throws(()=>readScenes(source([{...scene,...change}])));
 }
 assert.throws(()=>readScenes(source([scene,scene])));
 const dir=await workspace(t),input=path.join(dir,'intro.js');
 await writeFile(input,source([{title:'Title',text:'Hello.',seconds:2}]));
 await assert.rejects(createExplanation(input,path.join(dir,'bite'),'Language Bites · Intro'),/language-bites/);
});
