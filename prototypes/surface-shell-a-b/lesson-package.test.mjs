import limits from './lesson-transfer.json' with {type:'json'};
import {setTimeout as delay} from 'node:timers/promises';
import {spawnSync} from 'node:child_process';
import {lstat,rename,truncate} from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, readFile, rm, cp, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createArchiveMiddleware, createArchiveLesson } from './archive-server.mjs';
import { initializeEmptyArchive } from './desktop-server.mjs';
import { unpackPackage, portablePath, writePackage, jsonBytes } from './lesson-package-zip.mjs';

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(),'lesson-package-test-'));
  await initializeEmptyArchive(root);
  const api = createArchiveMiddleware(root);
  const server = createServer((req,res)=>api(req,res,()=>res.writeHead(404).end()));
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const tickets = [];
  const call = (action,id,body,method='POST',options={})=>fetch(
    'http://127.0.0.1:'+server.address().port+'/api/archive/packages/'+action+'?id='+id,
    {method,headers:{'X-Tafelraum-Package':'1'},body,...options});
  async function post(action,id,body) {
    const response = await call(action,id,body);
    const result = await response.json();
    assert.equal(response.status,200,result.error);
    if (result.ticket) tickets.push(result.ticket);
    return result;
  }
  async function download(id) {
    const summary = await post('export',id);
    const response = await call('download',summary.ticket,undefined,'GET');
    assert.equal(response.status,200);
    return Buffer.from(await response.arrayBuffer());
  }
  t.after(async()=>{
    for (const id of tickets) await call('cancel',id,undefined,'DELETE');
    server.close();
    await rm(root,{recursive:true,force:true});
  });
  const dir = id=>path.join(root,'faecher/subject-start/reihen/series-start/stunden',id);
  const catalog = async()=>JSON.parse(await readFile(path.join(root,'archive.json'),'utf8')).catalog;
  const frame=(handle,material,entry='index.html')=>fetch(
    'http://127.0.0.1:'+server.address().port+'/api/archive/lessons/'+handle+'/materials/interactive/'+material+'/'+entry);
  return {root,dir,download,post,call,catalog,frame};
}

test('two isolated archives, duplicate HTML names, off-board file, privacy and retry',async t=>{
  const a=await fixture(t), b=await fixture(t);
  const initial=(await a.catalog()).lessons[0];
  const {lesson:other}=await createArchiveLesson(a.root,{title:'Other',classSelector:initial.classId,
    subjectSelector:initial.subjectId,seriesSelector:initial.seriesId});
  const elements=[];
  for (const [i,id] of ['lesson-start',other.id].entries()) {
    const root=path.join(a.dir(id),'material/interaktiv/quiz');
    await mkdir(root,{recursive:true});
    await writeFile(path.join(root,'manifest.json'),JSON.stringify({format:'tafelraum-interactive-html',
      schemaVersion:1,id:'quiz',title:'Quiz '+i,entry:'index.html'}));
    await writeFile(path.join(root,'index.html'),'<link href="theme.css" rel="stylesheet">');
    await writeFile(path.join(root,'theme.css'),'/* '+i+' */');
    elements.push({type:'rectangle',id:'box'+i,x:10,y:30,width:200,height:200,customData:{
      sourceLessonId:id,interactiveHtmlId:'quiz',sourceEntry:'index.html',materialKind:'interactive-html',
      archiveMaterialPath:path.relative(a.root,root).split(path.sep).join('/')}});
  }
  const base=a.dir('lesson-start');
  await mkdir(path.join(base,'board'),{recursive:true});
  await writeFile(path.join(base,'material/Blatt.pdf'),'%PDF-test');
  await mkdir(path.join(base,'assets'),{recursive:true});
  await writeFile(path.join(base,'assets/i.png'),'test');
  await writeFile(path.join(base,'assets/manifest.json'),JSON.stringify({assets:[{fileId:'i',fileName:'i.png',mimeType:'image/png'}]}));
  const memory={version:1,edge:'left',rect:{x:.1,y:.3,width:.2,height:.4},closedRect:{x:.1,y:.1,width:.4,height:.6}};
  elements.push({id:'i',type:'image',fileId:'i',x:0,y:0,width:5,height:6,
    customData:{tafelraumImageCoverMemory:{...memory,extra:'PRIVATE'}}},
    {id:'x',isDeleted:true,text:'PRIVATE'}, {id:'w',type:'rectangle',x:1,y:1,width:3,height:4,customData:{wheelEntries:['PRIVATE']}});
  await writeFile(path.join(base,'board/scene.json'),JSON.stringify({schemaVersion:1,elements,
    interactiveHtmlStates:{answer:'PRIVATE'},clips:[{id:'clip',number:1,kind:'material',elementId:'box1'}]}));
  const bytes=await a.download('lesson-start');
  await rm(path.join(a.root,'faecher'),{recursive:true});
  const check=path.join(a.root,'check'), file=path.join(a.root,'test.tafelraum');
  await writeFile(file,bytes);
  const pkg=await unpackPackage(file,check);
  for(const name of pkg.names) assert.doesNotMatch(await readFile(path.join(check,name),'utf8'),/PRIVATE|lesson-start|faecher\//);
  const preview=await b.post('inspect','series-start',bytes);
  assert.equal(preview.openedCovers,true);
  assert.equal(preview.html,2);
  assert.equal(preview.materials.length,3);
  assert.equal((await b.catalog()).lessons.length,1);
  const accept=JSON.stringify({title:'Copy'});
  const {lessonId}=await b.post('commit',preview.ticket,accept);
  assert.equal((await b.post('commit',preview.ticket,accept)).lessonId,lessonId);
  assert.equal((await b.catalog()).lessons.length,2);
  const dir=b.dir(lessonId);
  const board=JSON.parse(await readFile(path.join(dir,'board/scene.json')));
  assert.deepEqual(board.elements[2].customData.tafelraumImageCoverMemory,memory);
  assert.equal(board.clips[0].elementId,'box1');
  for(const [i,e] of board.elements.slice(0,2).entries()){
    assert.equal(e.customData.sourceTitle,'Quiz '+i);
    assert.equal(e.customData.sourceLessonId,lessonId);
    assert.equal(await readFile(path.join(b.root,e.customData.archiveMaterialPath,'theme.css'),'utf8'),'/* '+i+' */');
  }
  const again=await b.post('inspect','series-start',await b.download(lessonId));
  assert.notEqual((await b.post('commit',again.ticket,accept)).lessonId,lessonId);
});

test('collections without a board, damaged inputs and unsafe names',async t=>{
  const a=await fixture(t);
  const material=path.join(a.dir('lesson-start'),'material');
  await mkdir(material,{recursive:true});
  await writeFile(path.join(material,'Bogen.pdf'),'%PDF-123');
  const bytes=await a.download('lesson-start');
  const {ticket,materials,collection}=await a.post('inspect','series-start',bytes);
  assert.deepEqual(materials,['Bogen.pdf']);
  assert.equal(collection,true);
  await a.call('cancel',ticket,undefined,'DELETE');
  const corrupt=Buffer.from(bytes);
  const offset=corrupt.indexOf('%PDF-123');
  assert.ok(offset>0);
  corrupt[offset]=0;
  for(const body of [corrupt,bytes.subarray(0,20)]) assert.equal((await a.call('inspect','series-start',body)).status,400);
  for(const name of ['../foo','C:/x','/absolute','a\\x','a/NUL.txt','a/.history','a/..','a/test.']) assert.throws(()=>portablePath(name));
  assert.equal((await a.catalog()).lessons.length,1);
  assert.equal((await readdir(a.root)).some(n=>n.startsWith('.tafelraum-transfer-')),false);
});

test('existing synthetic Volcanoes lesson keeps links, clips, HTML and source-independent material order',async t=>{
  const a=await fixture(t), b=await fixture(t);
  const base=a.dir('lesson-start'), sample=new URL('../../scripts/backup-lab/fixtures/volcanoes/',import.meta.url);
  await mkdir(path.join(base,'board'),{recursive:true});
  await mkdir(path.join(base,'material/interaktiv'),{recursive:true});
  const board=(await readFile(new URL('board.json',sample),'utf8')).replaceAll('volcanoes/material/','lesson-start/material/').replaceAll('"sourceLessonId": "volcanoes"','"sourceLessonId": "lesson-start"');
  await writeFile(path.join(base,'board/scene.json'),board);
  await cp(new URL('links.json',sample),path.join(base,'material/links.json'));
  for(const name of ['volcanoes-field-sheet','volcanoes-teacher-answers']){
    await cp(new URL(name,sample),path.join(base,'material/interaktiv',name),{recursive:true});
  }
  const first='interaktiv/volcanoes-teacher-answers';
  await writeFile(path.join(base,'material/.material-order.json'),JSON.stringify({schemaVersion:1,paths:[first]}));
  await writeFile(path.join(base,'material/.material-names.json'),JSON.stringify({schemaVersion:1,names:{[first]:'Solutions'}}));
  const preview=await b.post('inspect','series-start',await a.download('lesson-start'));
  assert.equal(preview.materials[0],'Solutions');
  assert.equal(preview.html,2);
  const {lessonId}=await b.post('commit',preview.ticket,JSON.stringify({title:preview.title}));
  const scene=JSON.parse(await readFile(path.join(b.dir(lessonId),'board/scene.json')));
  assert.deepEqual(scene.clips,JSON.parse(board).clips);
  assert.equal(scene.elements.find(e=>e.customData?.materialKind==='interactive-html').customData.sourceLessonId,lessonId);
  const after=await b.post('inspect','series-start',await b.download(lessonId));
  assert.deepEqual(after.materials,preview.materials);
});

test('unsafe ZIP entries, unsupported versions and unknown sources never reach the catalogue',async t=>{
  const {ZipWriter,Uint8ArrayWriter,TextReader} = await import('@zip.js/zip.js');
  const a=await fixture(t);
  for(const name of ['../test.txt','/absolute','board/scene.json','NUL','C:/drive']){
    const zip=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false});
    await zip.add(name,new TextReader('test'),{unixMode:0o120777});
    await zip.add('manifest.json',new TextReader('{"format":"tafelraum","formatVersion":2}'));
    assert.equal((await a.call('inspect','series-start',await zip.close())).status,400);
  }
  await mkdir(path.join(a.dir('lesson-start'),'board'),{recursive:true});
  await writeFile(path.join(a.dir('lesson-start'),'board/scene.json'),JSON.stringify({
    schemaVersion:1,elements:[{id:'e',type:'rectangle',x:0,y:0,width:1,height:1,
      customData:{materialKind:'interactive-html',archiveMaterialPath:'missing'}}]}));
  assert.equal((await a.call('export','lesson-start')).status,400);
  assert.equal((await a.catalog()).lessons.length,1);
});

test('failed catalogue publication restores staged data and permits one retry',async t=>{
  const a=await fixture(t);
  const bytes=await a.download('lesson-start');
  const {ticket}=await a.post('inspect','series-start',bytes);
  const before=await readdir(a.root);
  const block=path.join(a.root,'_history','archive');
  await mkdir(path.dirname(block),{recursive:true});
  await writeFile(block,'not a directory');
  const accept=JSON.stringify({title:'Copy'});
  assert.equal((await a.call('commit',ticket,accept)).status,400);
  assert.equal((await a.catalog()).lessons.length,1);
  assert.deepEqual((await readdir(a.root)).filter(n=>n!=='_history'),before.filter(n=>n!=='_history'));
  await rm(block);
  await a.post('commit',ticket,accept);
  assert.equal((await a.catalog()).lessons.length,2);
});

test('rejects duplicate clip slots before committing even with valid checksums',async t=>{
  const a=await fixture(t);
  const file=path.join(a.root,'invalid.tafelraum');
  const clips=['a','b'].map(id=>({id,number:1,x:0,y:0,width:200,height:200}));
  await writePackage(file,'Clips',[
    ['board/scene.json',jsonBytes({schemaVersion:1,elements:[],clips})],
    ['assets/manifest.json',jsonBytes({schemaVersion:1,assets:[]})],
    ['material/index.json',jsonBytes({schemaVersion:1,materials:[]})],
    ['content.json',jsonBytes({})],['content.md',Buffer.from('test')],
  ]);
  const response=await a.call('inspect','series-start',await readFile(file));
  assert.equal(response.status,400);
  assert.match((await response.json()).error,/Clips/);
  assert.equal((await a.catalog()).lessons.length,1);
});

test('whole lesson includes unplaced files and links, excludes unused shared files and blocks sensitive fragments',async t=>{
  const a=await fixture(t);
  const doc=JSON.parse(await readFile(path.join(a.root,'archive.json'),'utf8'));
  doc.catalog.lessons[0].materialBasis={archivePath:'shared',scope:'series',archiveSeriesId:'series-start'};
  await writeFile(path.join(a.root,'archive.json'),jsonBytes(doc));
  const root=path.join(a.root,'shared');
  await mkdir(root);
  await writeFile(path.join(root,'Original.pdf'),'%PDF');
  await writeFile(path.join(root,'.material-names.json'),jsonBytes({schemaVersion:1,names:{'Original.pdf':'Übung'}}));
  const links=['#access_token=PRIVATE','#/quiz?api_key=PRIVATE','#section'].map((suffix,i)=>({
    id:'link'+i,kind:'link',provider:'web',url:'https://example.org/'+suffix,title:'Test '+i}));
  await writeFile(path.join(root,'links.json'),jsonBytes({schemaVersion:1,links}));
  const shared=await a.post('export','lesson-start');
  assert.equal(shared.sharedShelf,true);
  assert.equal(shared.empty,true);
  delete doc.catalog.lessons[0].materialBasis;
  await writeFile(path.join(a.root,'archive.json'),jsonBytes(doc));
  const own=path.join(a.dir('lesson-start'),'material');
  await mkdir(own,{recursive:true});
  await cp(root,own,{recursive:true});
  for (const link of links.slice(0,2)) {
    await writeFile(path.join(own,'links.json'),jsonBytes({schemaVersion:1,links:[link]}));
    assert.equal((await a.call('export','lesson-start')).status,400);
  }
  await writeFile(path.join(own,'links.json'),jsonBytes({schemaVersion:1,links:[links[2]]}));
  const review=await a.post('export','lesson-start');
  assert.deepEqual(review.counts,{board:0,clips:0,links:1,pdf:1});
  assert.deepEqual(review.materials,['Übung','Test 2']);
  assert.deepEqual(review.paths,['material/Original.pdf']);
  assert.deepEqual(review.links,['https://example.org/#section']);
  await a.post('renew',review.ticket);
  const bytes=await (await a.call('download',review.ticket,undefined,'GET')).arrayBuffer();
  const imported=await a.post('inspect','series-start',bytes);
  assert.equal(imported.collection,true);
  assert.deepEqual(imported.counts,review.counts);
  assert.deepEqual(imported.links,review.links);
  assert.deepEqual(imported.paths,review.paths);
});

test('restart reclaims interrupted import staging and unpublished moves, preserving live and committed work',async t=>{
  const a=await fixture(t);
  const bytes=await a.download('lesson-start');
  const start=async()=> {
    const {ticket}=await a.post('inspect','series-start',bytes);
    const dir=path.join(a.root,'.tafelraum-transfer-'+ticket);
    const file=path.join(dir,'owner.json');
    const owner=JSON.parse(await readFile(file));
    return {dir,file,owner,ticket};
  };
  const pending=await start(), moved=await start(), saved=await start(), live=await start();
  const {lessonId}=await a.post('commit',saved.ticket,JSON.stringify({title:'Committed'}));
  const ready=path.join(moved.dir,'ready');
  const {dev,ino}=await lstat(ready,{bigint:true});
  await writeFile(path.join(moved.dir,'move.json'),jsonBytes({dev:String(dev),ino:String(ino)}));
  await rename(ready,a.dir(moved.owner.lesson.id));
  const stopped=spawnSync(process.execPath,['-e','process.exit(0)']);
  assert.equal(stopped.status,0);
  for(const job of [pending,moved,saved])
    await writeFile(job.file,jsonBytes({...job.owner,pid:stopped.pid}));
  const restart=createArchiveMiddleware(a.root);
  const server=createServer((req,res)=>restart(req,res,()=>res.writeHead(404).end()));
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  try {
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/archive/status');
    assert.equal(response.status,200);
    await response.json();
  } finally {server.close();}
  for(const dir of [pending.dir,moved.dir,saved.dir,a.dir(moved.owner.lesson.id)])
    await assert.rejects(lstat(dir),{code:'ENOENT'});
  assert.ok((await lstat(live.dir)).isDirectory());
  assert.ok((await lstat(path.join(a.dir(lessonId),'board/scene.json'))).isFile());
  assert.equal((await a.catalog()).lessons.length,2);
});

test('a large video stays stored and independent through a second export',async t=>{
  const a=await fixture(t),b=await fixture(t);
  const root=path.join(a.dir('lesson-start'),'material');
  await mkdir(root,{recursive:true});
  const file=path.join(root,'Film.mp4');
  const size=32*1024*1024;
  await writeFile(file,'synthetic-media');
  await truncate(file,size);
  const bytes=await a.download('lesson-start');
  assert.ok(bytes.length>=size);
  const {ticket}=await b.post('inspect','series-start',bytes);
  const {lessonId}=await b.post('commit',ticket,JSON.stringify({title:'Media'}));
  await rm(file);
  assert.equal((await lstat(path.join(b.dir(lessonId),'material/Film.mp4'))).size,size);
  assert.ok((await b.download(lessonId)).length>=size);
});

test('preview reads the frozen export, scopes each frame, requires an explicit run request and expires on cancel',async t=>{
  const a=await fixture(t), b=await fixture(t);
  const original=path.join(a.dir('lesson-start'),'material/interaktiv');
  await mkdir(original,{recursive:true});
  for (const id of ['one','two']) {
    await mkdir(path.join(original,id));
    await writeFile(path.join(original,id,'manifest.json'),jsonBytes({
      format:'tafelraum-interactive-html',schemaVersion:1,id,title:id,entry:'index.html'}));
    await writeFile(path.join(original,id,'index.html'),'<h1>'+id+'</h1>');
  }
  const exported=await a.post('export','lesson-start');
  await rm(original,{recursive:true});
  const passive=await a.post('preview',exported.ticket,jsonBytes({index:0}));
  assert.notEqual(passive.handle,exported.ticket);
  const first=await a.frame(passive.handle,'activity-1');
  assert.match(first.headers.get('content-security-policy'),/script-src 'none'/);
  assert.equal(await first.text(),'<h1>one</h1>');
  assert.equal((await a.frame(passive.handle,'activity-2')).status,404);
  const data=await (await a.call('download',exported.ticket,undefined,'GET')).arrayBuffer();
  const {ticket}=await b.post('inspect','series-start',data);
  for(const body of [{index:0,run:true},{index:2},{index:'one'}])
    assert.equal((await b.call('preview',ticket,jsonBytes(body))).status,400);
  const active=await b.post('preview',ticket,jsonBytes({index:0,run:true,allowHtml:true}));
  const frame=await b.frame(active.handle,'activity-1');
  assert.match(frame.headers.get('content-security-policy'),/sandbox allow-scripts/);
  assert.equal(await frame.text(),'<h1>one</h1>');
  await b.call('cancel',ticket,undefined,'DELETE');
  assert.equal((await b.frame(active.handle,'activity-1')).status,404);
  assert.equal((await b.catalog()).lessons.length,1);
});

test('exports omit location labels even for older clients and a recipient hierarchy commits once',async t=>{
  const a=await fixture(t),b=await fixture(t);
  const document=JSON.parse(await readFile(path.join(a.root,'archive.json'),'utf8'));
  document.classes[0].label='8b';
  document.catalog.subjects[0].label='Geographie';
  document.catalog.series[0].label='Vulkane';
  await writeFile(path.join(a.root,'archive.json'),jsonBytes(document));
  const folder=path.join(a.dir('lesson-start'),'material');
  await mkdir(folder,{recursive:true});
  await writeFile(path.join(folder,'Karte.pdf'),'%PDF');
  const bytes=await a.download('lesson-start');
  const normal=await b.post('inspect','',bytes);
  assert.deepEqual(normal.hints,{});
  // Recreate a version 1 file from before the export options were removed.
  const {ZipReader,ZipWriter,Uint8ArrayReader,Uint8ArrayWriter}=await import('@zip.js/zip.js');
  const reader=new ZipReader(new Uint8ArrayReader(bytes),{useWebWorkers:false});
  const legacy=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false});
  const labels={className:'8b',subjectName:'Geographie',seriesName:'Vulkane'};
  for(const entry of await reader.getEntries()) {
    let data=await entry.getData(new Uint8ArrayWriter());
    if(entry.filename==='manifest.json') {
      const manifest=JSON.parse(Buffer.from(data).toString('utf8'));
      assert.ok(!Object.hasOwn(manifest,'hints'));
      data=jsonBytes({...manifest,hints:labels});
    }
    await legacy.add(entry.filename,new Uint8ArrayReader(data));
  }
  await reader.close();
  const old=await b.post('inspect','',await legacy.close());
  assert.deepEqual(old.hints,labels);
  await b.call('cancel',old.ticket,undefined,'DELETE');
  const {hints,ticket}=await b.post('inspect','',await a.download('lesson-start&shareClass=1&shareFolders=1'));
  assert.deepEqual(hints,{});
  const destination={lessonClass:{label:'9a'},subject:{label:'Erdkunde'},series:{label:'Naturgefahren'}};
  const input=jsonBytes({title:'Ausbruch',destination});
  assert.equal((await b.call('commit',ticket,jsonBytes({title:'A'}))).status,400);
  const block=path.join(b.root,'_history','archive');
  await mkdir(path.dirname(block),{recursive:true});
  await writeFile(block,'stop');
  assert.equal((await b.call('commit',ticket,input)).status,400);
  assert.equal((await b.catalog()).subjects.length,1);
  assert.equal((await readdir(b.root)).includes('faecher'),false);
  await rm(block);
  const result=await b.post('commit',ticket,input);
  assert.deepEqual(await b.post('commit',ticket,input),result);
  const retry=await b.post('commit',ticket,jsonBytes({destination,title:'Renamed'}));
  assert.equal(retry.alreadySaved,true);
  assert.equal(retry.title,'Ausbruch');
  const {classes,catalog}=JSON.parse(await readFile(path.join(b.root,'archive.json')));
  const lesson=catalog.lessons.find(l=>l.id===result.lessonId);
  assert.equal(classes.length,2);
  assert.equal(classes[1].id,lesson.classId);
  assert.equal(catalog.subjects[1].id,lesson.subjectId);
  assert.equal(catalog.series[1].id,lesson.seriesId);
  assert.equal(await readFile(path.join(b.root,lesson.materialBasis.archivePath,'Karte.pdf'),'utf8'),'%PDF');
  assert.equal((await b.call('commit',normal.ticket,input)).status,400);
  assert.equal((await b.catalog()).lessons.length,2);
});

test('target IDs win over lookalike names, failed projections report a saved copy and repair on retry',async t=>{
  const a=await fixture(t);
  const doc=JSON.parse(await readFile(path.join(a.root,'archive.json')));
  const {catalog,classes}=doc;
  catalog.series.push({...catalog.series[0],id:'other-series',label:'series-start'});
  await writeFile(path.join(a.root,'archive.json'),jsonBytes(doc));
  const {ticket}=await a.post('inspect','',await a.download('lesson-start'));
  const entry=({id,label})=>({id,label});
  const destination={lessonClass:entry(classes[0]),subject:entry(catalog.subjects[0]),series:entry(catalog.series[0])};
  const input=jsonBytes({title:'Copy',destination});
  const bad={...destination,series:{...destination.series,label:'Changed'}};
  assert.equal((await a.call('commit',ticket,jsonBytes({title:'Copy',destination:bad}))).status,400);
  const projection=path.join(a.root,'faecher','subject-start','subject.json');
  await mkdir(projection,{recursive:true});
  const saved=await a.post('commit',ticket,input);
  assert.equal(saved.repairPending,true);
  assert.equal((await a.catalog()).lessons.at(-1).id,saved.lessonId);
  await rm(projection,{recursive:true});
  const retry=await a.post('commit',ticket,input);
  assert.equal(retry.lessonId,saved.lessonId);
  assert.equal(retry.repairPending,undefined);
  assert.equal((await a.catalog()).lessons.length,2);
  assert.ok((await lstat(projection)).isFile());
});

async function waitForStage(root, condition) {
  for (let attempt=0;attempt<500;attempt++) {
    const dirs=(await readdir(root)).filter(key=>key.startsWith('.tafelraum-transfer-'));
    if (await condition(dirs)) return;
    await delay(10);
  }
  assert.fail('Unexpected transfer staging state');
}

test('interrupted upload and unpack release staging without publishing a lesson',async t=>{
  const a=await fixture(t), b=await fixture(t);
  const material=path.join(a.dir('lesson-start'),'material');
  await mkdir(material,{recursive:true});
  await writeFile(path.join(material,'Film.mp4'),'synthetic');
  await truncate(path.join(material,'Film.mp4'),32*1024*1024);
  const data=await a.download('lesson-start');
  for(const phase of ['upload','unpack']) {
    const controller=new AbortController();
    const partial=new ReadableStream({start(stream){stream.enqueue(data.subarray(0,65536));}});
    const run=b.call('inspect','series-start',phase==='upload'?partial:data,'POST',
      {duplex:'half',signal:controller.signal});
    await waitForStage(b.root,async dirs=>{
      if(!dirs.length) return false;
      const dir=path.join(b.root,dirs[0]);
      const file=phase==='upload'?'lesson.tafelraum':'ready/material/Film.mp4';
      return (await lstat(path.join(dir,file)).catch(()=>null))?.size>0;
    });
    controller.abort();
    await assert.rejects(run,{name:'AbortError'});
    await waitForStage(b.root,dirs=>dirs.length===0);
    assert.equal((await b.catalog()).lessons.length,1);
  }
  const retry=await b.post('inspect','series-start',data);
  await b.call('cancel',retry.ticket,undefined,'DELETE');
  await waitForStage(b.root,dirs=>dirs.length===0);
});

test('parallel preparations reserve capacity before writing and cancellation restores it',async t=>{
  const a=await fixture(t);
  const bytes=await a.download('lesson-start');
  const b=await fixture(t);
  const responses=await Promise.all(Array.from({length:limits.maxTransfers+3},async()=>{
    const result=await b.call('inspect','series-start',bytes);
    return {status:result.status,...await result.json()};
  }));
  assert.equal(responses.filter(r=>r.status===400).length,3);
  const accepted=responses.filter(r=>r.status===200);
  assert.equal(accepted.length,limits.maxTransfers);
  await Promise.all(accepted.map(r=>b.call('cancel',r.ticket,undefined,'DELETE')));
  await waitForStage(b.root,dirs=>dirs.length===0);
  assert.equal((await b.call('renew',accepted[0].ticket)).status,410);
  const next=await b.post('inspect','series-start',bytes);
  assert.ok(next.ticket);
});

test('oversized media fail before streaming and the next export is usable',async t=>{
  const a=await fixture(t);
  const material=path.join(a.dir('lesson-start'),'material');
  await mkdir(material,{recursive:true});
  const file=path.join(material,'Large.mp4');
  await writeFile(file,'synthetic');
  await truncate(file,limits.maxPackageMiB*1024*1024+1);
  const response=await a.call('export','lesson-start');
  assert.equal(response.status,413);
  assert.match((await response.json()).error,new RegExp(limits.maxPackageMiB+' MiB'));
  await truncate(file,1024);
  assert.ok((await a.download('lesson-start')).length);
});

test('cancelling while writing a large ZIP stops the active entry',async t=>{
  const a=await fixture(t);
  const media=path.join(a.root,'synthetic.mp4');
  const file=path.join(a.root,'partial.tafelraum');
  const size=64*1024*1024;
  await writeFile(media,'synthetic');
  await truncate(media,size);
  const controller=new AbortController();
  const writing=writePackage(file,'Large',[['material/video.mp4',media]],controller.signal);
  const stopped=assert.rejects(writing,{name:'AbortError'});
  for(let n=0;n<500;n++){
    if((await lstat(file).catch(()=>null))?.size>65536) break;
    await delay(2);
  }
  controller.abort();
  await stopped;
  const partial=await lstat(file);
  assert.ok(partial.size>0 && partial.size<size);
});

test('portable paths, same-name files, sparse legacy text and placed audio/video survive re-export',async t=>{
  const a=await fixture(t), b=await fixture(t);
  const base=a.dir('lesson-start');
  const elements=[{type:'text',id:'legacy',text:'Hi',x:10,y:30,width:200,height:45,
    legacyMetadata:{workstationPath:'/Users/PRIVATE'},customData:{
      scanEnhancement:{user:'PRIVATE'},interactiveHtmlScrollAnchor:{materialId:'video',x:2,y:3,user:'PRIVATE'},
      richText:{version:1,text:'Hi',runs:[{start:0,end:2,style:{color:'#222222',fontSize:20,fontFamily:1,
        underline:false,strike:false,user:'PRIVATE'}}],paragraphs:[{start:0,align:'left',user:'PRIVATE'}]}}}];
  for (const [id,file] of Object.entries({audio:'PRIVATE/Track.mp3',video:'PRIVATE/Film.mp4',
    pdf:'interaktiv/Blatt.pdf',copy:'PRIVATE/Blatt.pdf'})) {
    const source=path.join(base,'material',file);
    await mkdir(path.dirname(source),{recursive:true});
    await writeFile(source,id);
    elements.push({type:'rectangle',id,x:0,y:0,width:400,height:200,customData:{
      materialKind:id==='copy'?'pdf':id,archiveMaterialPath:path.relative(a.root,source).split(path.sep).join('/')}});
  }
  await mkdir(path.join(base,'board'),{recursive:true});
  const save=()=>writeFile(path.join(base,'board/scene.json'),jsonBytes({schemaVersion:1,elements}));
  await save();
  const bytes=await a.download('lesson-start');
  const file=path.join(a.root,'example.tafelraum'), root=path.join(a.root,'check');
  await writeFile(file,bytes);
  const pkg=await unpackPackage(file,root);
  for (const name of pkg.names) {
    assert.doesNotMatch(name,/PRIVATE|interaktiv/);
    assert.doesNotMatch(await readFile(path.join(root,name),'utf8'),/PRIVATE/);
  }
  const preview=await b.post('inspect','series-start',bytes);
  const {lessonId}=await b.post('commit',preview.ticket,jsonBytes({title:'Copy'}));
  const {elements:[text,...frames]}=JSON.parse(await readFile(path.join(b.dir(lessonId),'board/scene.json')));
  assert.deepEqual(text.groupIds,[]);
  assert.equal(text.strokeColor,'#1e1e1e');
  assert.equal(text.fontFamily,6);
  assert.equal(text.customData.richText.runs[0].style.fontSize,20);
  for (const {id,customData:data} of frames) {
    assert.equal(await readFile(path.join(b.root,data.archiveMaterialPath),'utf8'),id);
    if (['video','audio'].includes(id)) {
      assert.equal(data.sourceLessonId,lessonId);
      assert.equal(data.sourceFileName,id==='video'?'Film.mp4':'Track.mp3');
      assert.equal(data.sourceMaterialPath,data.sourceFileName);
    }
  }
  assert.deepEqual((await b.post('inspect','series-start',await b.download(lessonId))).materials,preview.materials);
  for (const patch of [{strokeColor:42},{groupIds:'invalid'}]) {
    Object.assign(elements[0],patch);
    await save();
    assert.equal((await a.call('export','lesson-start')).status,400);
    delete elements[0][Object.keys(patch)[0]];
  }
});

test('shared basis validates referenced material only, own broken packages still fail',async t=>{
  const a=await fixture(t),base=a.dir('lesson-start');
  const file=path.join(a.root,'archive.json'), doc=JSON.parse(await readFile(file));
  doc.catalog.lessons[0].materialBasis={archivePath:'shared',scope:'series',archiveSeriesId:'series-start'};
  await writeFile(file,jsonBytes(doc));
  await mkdir(path.join(a.root,'shared/interaktiv/broken'),{recursive:true});
  await writeFile(path.join(a.root,'shared/Track.mp3'),'audio');
  await mkdir(path.join(base,'board'),{recursive:true});
  await writeFile(path.join(base,'board/scene.json'),jsonBytes({schemaVersion:1,elements:[
    {type:'rectangle',id:'audio',x:1,y:2,width:300,height:50,customData:{materialKind:'audio',archiveMaterialPath:'shared/Track.mp3'}}
  ]}));
  assert.deepEqual((await a.post('export','lesson-start')).materials,['Track.mp3']);
  await rm(path.join(a.root,'shared/Track.mp3'));
  assert.equal((await a.call('export','lesson-start')).status,400);
  delete doc.catalog.lessons[0].materialBasis;
  await writeFile(file,jsonBytes(doc));
  await rm(path.join(base,'board'),{recursive:true});
  await mkdir(path.join(base,'material/interaktiv/broken'),{recursive:true});
  assert.equal((await a.call('export','lesson-start')).status,400);
});

test('cancel before commit stops queued work, cancel after the write boundary is refused',async t=>{
  const {createLessonTransfers}=await import('./lesson-transfer-server.mjs');
  const archiveRoot=await mkdtemp(path.join(tmpdir(),'transfer-cancel-'));
  let phase,entered,resume,writes=0;
  async function pause(at) {
    if (phase===at) { entered.resolve(); await resume.promise; }
  }
  const api=createLessonTransfers({archiveRoot,
    jsonResponse(res,status,data){res.writeHead(status).end(JSON.stringify(data));},
    async prepareImport(){return {items:[]};},
    async readRequestJson(req){req.resume();await pause('body');return {title:'Copy'};},
    async commit(job,title,target,beginCommit){
      await pause('queue');
      beginCommit();
      await pause('write');
      writes++;
      return {lesson:{id:job.lesson.id,title}};
    },
  });
  const server=createServer((req,res)=>api.handle(req,res,new URL(req.url,'http://localhost')));
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  t.after(async()=>{server.close();await rm(archiveRoot,{recursive:true,force:true});});
  const call=(action,id='')=>fetch('http://127.0.0.1:'+server.address().port+'/api/archive/packages/'+action+'?id='+id,
    {method:action==='cancel'?'DELETE':'POST',headers:{'X-Tafelraum-Package':'1'}});
  for (phase of ['body','queue','write']) {
    entered=Promise.withResolvers();
    resume=Promise.withResolvers();
    const {ticket}=await (await call('inspect')).json();
    const pending=call('commit',ticket);
    await entered.promise;
    const cancel=await call('cancel',ticket);
    resume.resolve();
    assert.equal(cancel.status,phase==='write'?409:200);
    assert.equal((await pending).ok,phase==='write');
    assert.equal(writes,phase==='write'?1:0);
    if (phase==='write') await call('cancel',ticket);
    assert.equal((await call('renew',ticket)).status,410);
  }
});

test('compact review requires acknowledgement, preserves labels and releases a lost response',async t=>{
  const {createLessonTransfers}=await import('./lesson-transfer-server.mjs');
  const archiveRoot=await mkdtemp(path.join(tmpdir(),'transfer-review-'));
  let oversized=false,disconnect=false;
  const api=createLessonTransfers({archiveRoot,
    jsonResponse(res,status,data){res.writeHead(status).end(JSON.stringify(data));},
    async prepareImport(){
      const label=oversized?'ä'.repeat(limits.maxReviewMiB*512*1024):'Meine Übung';
      return {items:[{label}],materials:[label],paths:['material/file.pdf']};
    },
  });
  const server=createServer((req,res)=>{
    if(disconnect){
      // Drop the connection after inspection but before the full JSON response is flushed.
      res.end=body=>{res.write(body.slice(0,5));res.destroy();};
    }
    return api.handle(req,res,new URL(req.url,'http://localhost'));
  });
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  t.after(async()=>{server.close();await rm(archiveRoot,{recursive:true,force:true});});
  const call=(action,id='')=>fetch('http://127.0.0.1:'+server.address().port+'/api/archive/packages/'+action+'?id='+id,
    {method:action==='cancel'?'DELETE':'POST',headers:{'X-Tafelraum-Package':'1','X-Tafelraum-Review':'1'}});
  const review=await (await call('inspect')).json();
  assert.deepEqual(review.items,[{label:'Meine Übung'}]);
  assert.ok(!('materials' in review) && !('paths' in review));
  assert.equal((await call('commit',review.ticket)).status,409);
  assert.equal((await call('renew',review.ticket)).status,200);
  assert.equal((await call('cancel',review.ticket)).status,200);
  oversized=true;
  const rejected=await call('inspect');
  assert.equal(rejected.status,400);
  assert.match((await rejected.json()).error,/Übersicht ist zu groß/);
  assert.deepEqual(await readdir(archiveRoot),[]);
  oversized=false;
  disconnect=true;
  for(let i=0;i<limits.maxTransfers+1;i++){
    await assert.rejects(async()=>{const res=await call('inspect');await res.json();});
    await waitForStage(archiveRoot,dirs=>!dirs.length);
  }
  disconnect=false;
  const next=await (await call('inspect')).json();
  assert.ok(next.ticket);
  assert.equal((await call('cancel',next.ticket)).status,200);
});

test('selection rejects repeats and missing lessons without publishing a partial export', async t => {
  const { call, catalog } = await fixture(t);
  const before = await catalog();
  for (const ids of [['lesson-start'], ['lesson-start','lesson-start'], ['lesson-start','missing']]) {
    const response = await call('selection','',JSON.stringify(ids));
    assert.equal(response.ok,false);
    assert.equal((await response.json()).ticket,undefined);
  }
  assert.deepEqual(await catalog(), before);
});

test('selection reviews stay scoped to frozen child ZIPs, including shelf-only files and links',async t=>{
  const a=await fixture(t);
  const {lesson}=await createArchiveLesson(a.root,{title:'مرحبا\u202eprobe',classSelector:'class-start',
    subjectSelector:'subject-start',seriesSelector:'series-start'});
  const ids=['lesson-start',lesson.id];
  for (const [i,id] of ids.entries()) {
    const base=a.dir(id), html=path.join(base,'material/interaktiv/quiz');
    await mkdir(html,{recursive:true});
    await writeFile(path.join(html,'manifest.json'),jsonBytes({format:'tafelraum-interactive-html',
      schemaVersion:1,id:'quiz',title:'Quiz',entry:'index.html'}));
    await writeFile(path.join(html,'index.html'),'Child '+i);
    await writeFile(path.join(base,'material/Blatt.pdf'),'%PDF-'+i);
    await mkdir(path.join(base,'board'),{recursive:true});
    await writeFile(path.join(base,'board/scene.json'),jsonBytes({schemaVersion:1,elements:[
      {type:'rectangle',id:'r'+i,x:10,y:30,width:200,height:200,link:'https://example.org/'+i}
    ]}));
  }
  const {ticket,lessons}=await a.post('selection','',JSON.stringify(ids));
  assert.equal(lessons[1].unplaced,2);
  assert.equal(lessons[1].counts.pdf,1);
  await rm(path.join(a.root,'faecher'),{recursive:true});
  for (const child of [1,0,1]) {
    const view=payload=>a.post('preview',ticket,JSON.stringify({child,...payload}));
    const {items,links,unplaced}=await view({details:true});
    assert.ok(unplaced.includes('Blatt.pdf'));
    assert.deepEqual(links,['https://example.org/'+child]);
    const pdf=await a.call('preview',ticket,JSON.stringify({child,index:items.findIndex(i=>i.kind==='pdf')}));
    assert.equal(await pdf.text(),'%PDF-'+child);
    const {handle}=await view({index:items.findIndex(i=>i.kind==='interactive')});
    assert.equal(await (await a.frame(handle,'activity-1')).text(),'Child '+child);
    assert.equal((await view({index:-1})).scene.elements[0].id,'r'+child);
  }
  const data=Buffer.from(await (await a.call('download',ticket,undefined,'GET')).arrayBuffer());
  assert.ok(data.includes(Buffer.from('مرحبا-probe.tafelraum')));
  const failed=await a.call('preview',ticket,JSON.stringify({child:-1,details:true}));
  assert.equal(failed.status,400);
});

test('selection reports the failing position and streams large stored children',async t=>{
  const a=await fixture(t);
  const {lesson}=await createArchiveLesson(a.root,{title:'Video',classSelector:'class-start',
    subjectSelector:'subject-start',seriesSelector:'series-start'});
  const missing=await a.call('selection','',JSON.stringify(['lesson-start','gone',lesson.id]));
  assert.equal((await missing.json()).selectionIndex,1);
  const ids=['lesson-start',lesson.id];
  const size=Number(process.env.SELECTION_MEDIA_MIB || 16)*1024*1024;
  for (const id of ids) {
    const dir=path.join(a.dir(id),'material');
    await mkdir(dir,{recursive:true});
    const file=path.join(dir,'Film.mp4');
    await writeFile(file,'synthetic');
    await truncate(file,size);
  }
  const start=performance.now();
  const {ticket,bytes}=await a.post('selection','',JSON.stringify(ids));
  const prepared=performance.now();
  const response=await a.call('download',ticket,undefined,'GET');
  const details=await a.post('preview',ticket,jsonBytes({child:1,details:true}));
  assert.equal(details.counts.video,1);
  let length=0;
  for await (const chunk of response.body) length+=chunk.length;
  assert.equal(length,bytes);
  assert.ok(bytes>=size*2);
  t.diagnostic(JSON.stringify({bytes,prepareMs:Math.round(prepared-start),downloadMs:Math.round(performance.now()-prepared)}));
});

test('selection validates the material limit including link-only entries',async t=>{
  const a=await fixture(t), b=await fixture(t);
  const {lesson}=await createArchiveLesson(a.root,{title:'Links',classSelector:'class-start',
    subjectSelector:'subject-start',seriesSelector:'series-start'});
  const dir=path.join(a.dir(lesson.id),'material');
  await mkdir(dir,{recursive:true});
  const links=Array.from({length:4097},(_,i)=>({id:'link'+i,kind:'link',provider:'web',
    url:'https://example.org/'+i,title:'Test '+i}));
  const write=entries=>writeFile(path.join(dir,'links.json'),jsonBytes({schemaVersion:1,links:entries}));
  await write(links.slice(0,4096));
  const accepted=await b.post('inspect','series-start',await a.download(lesson.id));
  assert.equal(accepted.links.length,4096);
  await write(links);
  const failed=await a.call('selection','',jsonBytes(['lesson-start',lesson.id]));
  assert.equal(failed.status,400);
  const result=await failed.json();
  assert.equal(result.selectionIndex,1);
  assert.match(result.error,/4096/);
});

test('same-name shelf files have unique review labels before and after transfer',async t=>{
  const a=await fixture(t), b=await fixture(t);
  const root=path.join(a.dir('lesson-start'),'material');
  for(const name of ['a','b']) {
    await mkdir(path.join(root,name),{recursive:true});
    await writeFile(path.join(root,name,'Blatt.pdf'),'%PDF-'+name);
  }
  const preview=await a.post('export','lesson-start');
  assert.deepEqual(preview.unplaced.sort(),['Blatt-2.pdf','Blatt.pdf']);
  const imported=await b.post('inspect','series-start',await a.download('lesson-start'));
  assert.deepEqual(imported.items.map(i=>i.label).sort(),preview.unplaced);
  await writeFile(path.join(root,'.material-names.json'),jsonBytes({schemaVersion:1,names:{'a/Blatt.pdf':'Blatt','b/Blatt.pdf':'Blatt'}}));
  const renamed=await a.post('export','lesson-start');
  assert.equal(new Set(renamed.unplaced).size,2);
});
