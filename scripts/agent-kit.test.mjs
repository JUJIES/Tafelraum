import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFile,mkdtemp,readFile,mkdir,writeFile,rm,symlink,realpath,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:http';
import {kitIndex} from '../experiments/agent-integration/kit-index.mjs';
import {prepareAgentKit,collectAgentKit,verifyBuiltAgentKit} from './prepare-agent-kit.mjs';
import {videoExamples,contentRevision,digest,agentKitFilesFor, validateAgentKitManifest, verifyAgentKit} from '../prototypes/surface-shell-a-b/agent-kit-contract.mjs';
import {createAgentKitMiddleware} from '../prototypes/surface-shell-a-b/agent-kit-server.mjs';
import {initializeEmptyArchive} from '../prototypes/surface-shell-a-b/desktop-server.mjs';
import {createArchiveLesson} from '../prototypes/surface-shell-a-b/archive-server.mjs';
const repository=fileURLToPath(new URL('../',import.meta.url)),run=promisify(execFile);

const chartStarter = 'docs/agent-examples/starter-chart';
const displayGuide = '.agents/skills/tafelraum-interactive-html/display-density.md';
const digitalReferences = new Set(['digital-coach', 'digital-order', 'digital-pairs']);

test('A4 starter and orientation packages specify the worksheet print margins', async () => {
  const root = path.join(repository, 'docs/agent-references');
  const files = JSON.parse(await readFile(path.join(root, 'files.json'), 'utf8'));
  const packages = files.filter(file => file.endsWith('/manifest.json')).map(file => path.join(root, path.dirname(file)));
  packages.push(path.join(repository, 'docs/agent-examples/starter-worksheet'), path.join(repository, chartStarter));
  for (const dir of packages) {
    const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'));
    if (digitalReferences.has(path.basename(dir))) {
      assert.equal(manifest.print, undefined);
      continue;
    }
    const html = await readFile(path.join(dir, manifest.print.entry), 'utf8');
    const styles = [html];
    for (const link of html.matchAll(/<link\b[^>]*\bhref=["']([^"']+\.css)["'][^>]*>/gi)) {
      styles.push(await readFile(path.join(dir, link[1]), 'utf8'));
    }
    const rules = styles.join('\n').match(/@page\s*\{[^}]*\}/gi) ?? [];
    assert.ok(rules.length, manifest.id);
    for (const rule of rules) assert.match(rule, /\bmargin:\s*10mm\s+13mm\s*[;}]/i, manifest.id);
  }
});

test('kit is a bounded, self-contained copy of the canonical local pipeline; no private/plugin tree',async()=>{
 const temp=await realpath(await mkdtemp(path.join(tmpdir(),'tafelraum-kit-')));
 try{
  const root=path.join(temp,'kit'),kit=await prepareAgentKit(repository,root);
  assert.ok(kit.files.length>20);
  const skills = new Set(kit.files.map(({path}) => path).filter(name => name.startsWith('.agents/skills/')));
  const teachingSkills = [
   'tafelraum-canvas-vorbereiten', 'tafelraum-interactive-html',
   'tafelraum-unterricht-organisieren', 'tafelraum-unterrichtsmaterial',
  ];
  assert.deepEqual([...new Set([...skills].map(name => name.split('/')[2]))].sort(), teachingSkills,
   'Ship only the four teaching skill folders. Keep development skills in the source checkout.');
  for (const name of teachingSkills) {
   const entry = '.agents/skills/' + name + '/SKILL.md';
   assert.ok(skills.has(entry), 'Missing teaching skill in the kit: ' + entry);
   const source = await readFile(path.join(repository,entry),'utf8');
   const shipped = await readFile(path.join(root,entry),'utf8');
   assert.equal(shipped.match(/^name: (.+)$/m)?.[1],name,entry);
   // The builder strips unavailable links. A deferred guide must survive packaging.
   for (const [,href] of source.matchAll(/\]\((\.{1,2}\/[^)]+|references\/[^)]+)\)/g)) {
    const target = path.posix.join(path.posix.dirname(entry),href.split('#')[0]);
    assert.ok(kit.files.some(file=>file.path===target),entry+' references missing '+target);
    assert.ok(shipped.includes(']('+href+')'),entry+' lost '+href);
   }
  }
  for(const entry of kit.files){
   assert.doesNotMatch(entry.path,/(?:^|\/)(?:data|local-data|test-materials|beispiele|node_modules|_private|plugins)(?:\/|$)|openai\.yaml/);
   const bytes=await readFile(path.join(root,entry.path));assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256);
  }
  for(const file of ['scripts/tafelraum-unterricht.mjs','scripts/check-interactive-material.mjs','scripts/install-interactive-material.mjs','prototypes/surface-shell-a-b/interactive-material.mjs']){
   assert.deepEqual(await readFile(path.join(root,file)),await readFile(path.join(repository,file)));
  }
  for(const cli of ['tafelraum-unterricht.mjs','tafelraum-canvas-agent.mjs','check-interactive-material.mjs']){
   assert.match((await run(process.execPath,[path.join(root,'scripts',cli),'--help'],{cwd:temp})).stdout,/Tafelraum/);
  }
  const chart = await run(process.execPath,[path.join(root,'scripts/check-interactive-material.mjs'),'--source-dir',path.join(root,chartStarter),'--require-density','--require-print'],{cwd:temp});
  assert.equal(JSON.parse(chart.stdout).displayDensity, 'v1');
  await run(process.execPath,[path.join(root,'scripts/check-interactive-material.mjs'),'--source-dir',path.join(root,'docs/agent-examples/starter-worksheet'),'--require-density','--require-print'],{cwd:temp});
  await run(process.execPath,[path.join(root,'scripts/check-interactive-material.mjs'),'--source-dir',path.join(root,'docs/agent-examples/starter-interactive'),'--require-density'],{cwd:temp});
  await assert.rejects(run(process.execPath,[path.join(root,'scripts/check-interactive-material.mjs'),'--source-dir',path.join(root,'docs/agent-examples/starter-interactive'),'--require-print'],{cwd:temp}));
  // Validate the actual shipped references, not the developer's plugin/cache.
  const references=JSON.parse(await readFile(path.join(root,'docs/agent-references/files.json'),'utf8'));
  const index = await kitIndex({root, revision:kit.revision});
  // Every shipped example must be discoverable and its actual PNG retrievable.
  const available = new Set();
  for (let line=1;;line+=30) {
   const page = await index.lookup({overview:true,line});
   for (const entry of page.references) for (const name of entry.previewPaths ?? []) available.add(name);
   if (line + 30 > page.referenceTotal) break;
  }
  const packages = references.filter(name=>name.endsWith('/manifest.json'))
    .map(name=>'docs/agent-references/'+path.posix.dirname(name));
  assert.deepEqual(available,new Set([...packages,...videoExamples]));
  for (const name of available) {
   const [image] = await index.previews([name]);
   assert.match(image, /^data:image\/png;base64,iVBORw0KGgo/);
  }
  for (const [query,id] of [['Paare','digital-pairs'], ['sortieren','digital-order'], ['Quiz','digital-coach']]) {
   const result = await index.lookup({overview:true, query});
   const entry = result.references.find(row => row.previewPaths?.includes('docs/agent-references/'+id));
   assert.ok(entry, query);
   const [preview] = await index.previews(entry.previewPaths);
   assert.match(preview, /^data:image\/png;base64,/);
  }
  for(const manifest of references.filter(file=>file.endsWith('/manifest.json'))){
   const source=path.join(root,'docs/agent-references',path.dirname(manifest));
   const digital = digitalReferences.has(path.dirname(manifest));
   const checked=JSON.parse((await run(process.execPath,[path.join(root,'scripts/check-interactive-material.mjs'),'--source-dir',source,...(digital ? [] : ['--require-print'])],{cwd:temp})).stdout);
   assert.equal(checked.ok,true);
   if (digital) assert.equal(checked.print,null);
   else assert.equal(checked.print.layout,'shared-pages');
  }
  const archive=path.join(temp,'archive');await initializeEmptyArchive(archive);
  const document=JSON.parse(await readFile(path.join(archive,'archive.json'),'utf8'));
  const start=await readFile(path.join(root,'README.md'),'utf8');
  // Exercise the shipped commands by replacing fetch in each child before the CLI loads.
  const preload=(responses)=>'data:text/javascript,'+encodeURIComponent(`
    import assert from 'node:assert/strict';
    const responses = new Map(${JSON.stringify(responses)});
    globalThis.fetch = async url => {
      assert.ok(responses.has(url), 'Unexpected network request to '+url);
      return Response.json(responses.get(url));
    };
  `);
  const examples=[
   ['tafelraum-unterricht.mjs','status',(url)=>[
     [url+'/api/archive/status',{available:true,archiveRoot:archive}],
     [url+'/api/archive',document],
   ],result=>assert.equal(result.archiveRoot,archive)],
   ['tafelraum-canvas-agent.mjs','sessions',(url)=>[
     [url+'/api/canvas-agent/sessions',{sessions:[{id:'teacher-session'}]}],
   ],result=>assert.deepEqual(result,[{id:'teacher-session'}])],
  ];
  for(const [cli,action,responses,check] of examples){
   const script='scripts/'+cli;
   assert.ok(start.split('\n').includes(`"$NODE" ${script} ${action} --url "$APP_URL"`));
   const args=[path.join(root,script),action];
   await assert.rejects(run(process.execPath,['--import',preload([]),...args],{cwd:temp}),
     error=>error.code===1 && /--url URL/.test(error.stderr));
   for(const url of ['http://127.0.0.1:49318','http://localhost:49317']){
    const result=await run(process.execPath,['--import',preload(responses(url)),...args,'--url',url],{cwd:temp});
    check(JSON.parse(result.stdout));
   }
  }
  const lesson=(await createArchiveLesson(archive,{classSelector:document.classes[0].id,subjectSelector:document.catalog.subjects[0].id,seriesSelector:document.catalog.series[0].id,title:'Kit-Probe'})).lesson;
  const args=[path.join(root,'scripts/install-interactive-material.mjs'),'--source-dir',path.join(root,'docs/agent-references/ottomotor-bauteile-funktionen'),'--require-print','--lesson-id',lesson.id,'--archive-root',archive];
  const installed=JSON.parse((await run(process.execPath,args,{cwd:temp})).stdout);
  assert.equal(installed.created,true);
  assert.equal(JSON.parse((await run(process.execPath,args,{cwd:temp})).stdout).created,false);
  // Exercise transitive backup dependencies from the shipped kit, outside the checkout.
  const backup=JSON.parse((await run(process.execPath,[path.join(root,'scripts/create-archive-backup.mjs'),
    '--archive-root',archive,'--output-dir',path.join(temp,'backups'),'--label','kit-test'],{cwd:temp})).stdout);
  await run(process.execPath,[path.join(root,'scripts/verify-archive-backup.mjs'),backup.backupPath],{cwd:temp});
  assert.ok((await collectAgentKit(repository)).manifest.revision===kit.revision);
 }finally{await rm(temp,{recursive:true,force:true});}
});

test('the shipped kit builds the explanations and all five animation examples outside the checkout', async t => {
 const temp=await mkdtemp(path.join(tmpdir(),'tafelraum-kit-animation-'));
 t.after(()=>rm(temp,{recursive:true,force:true}));
 const kit=path.join(temp,'kit');
 await prepareAgentKit(repository,kit);
 const video=path.join(kit,'docs/agent-video');
 const examples=path.join(video,'animationstechniken');
 assert.ok((await readFile(path.join(examples,'README.md'),'utf8')).trim());
 const cli=(name,...args)=>run(process.execPath,[path.join(kit,'scripts',name+'.mjs'),...args],{cwd:temp});
 const mediaGuide = await readFile(path.join(kit,'docs/agent-examples/MEDIEN.md'),'utf8');
 assert.match(mediaGuide,/--send/);
 const materialSkill = await readFile(path.join(kit,'.agents/skills/tafelraum-unterrichtsmaterial/SKILL.md'),'utf8');
 const dialogue = await readFile(path.join(kit,'docs/agent-examples/dialogue/GUIDE.md'),'utf8');
 assert.match(mediaGuide,/dialogue\/GUIDE\.md/);
 assert.match(materialSkill,/dialogue\/GUIDE\.md/);
 assert.ok(dialogue, 'Missing spoken dialogue section');
 assert.match(dialogue,/"dialogue": true/);
 for (const heading of ['# Spoken dialogue','## Listen and edit in context']) {
  assert.ok(materialSkill.includes(heading) && dialogue.split('\n').includes(heading), heading);
 }
 const realtime = await import(pathToFileURL(path.join(kit,'scripts/lesson-realtime.mjs')));
 assert.equal(typeof realtime.createSpeechDialogue,'function');
 for (const [provider, voice] of [['openai','marin'],['elevenlabs','example']]) {
  const preview = JSON.parse((await cli('lesson-speech',provider,path.join(examples,'faehre.js'),path.join(temp,'voice'),voice)).stdout);
  assert.equal(preview.sent,false);
  assert.equal(preview.scenes,1);
 }
 const sources = [...['tauchgang','diagramm'].map(id=>path.join(video,'examples',id+'.js')),
  ...['wetter','lauf','flaeche','satz','faehre'].map(id=>path.join(examples,id+'.js'))];
 for(const input of sources){
  const id=path.basename(input,'.js'),target=path.join(temp,id);
  await cli('create-explanation',input,target,id);
  const checked=JSON.parse((await cli('check-interactive-material','--source-dir',target)).stdout);
  assert.equal(checked.ok,true,id);
  assert.equal(checked.id,id);
  assert.deepEqual(await readFile(path.join(target,'lesson.js')),await readFile(input),id);
 }
});

test('built kit verification rejects stale and extra resources', async () => {
 const temp=await mkdtemp(path.join(tmpdir(),'tafelraum-kit-test-'));
 try {
  const target=path.join(temp,'kit');
  await prepareAgentKit(repository,target);
  await verifyBuiltAgentKit(repository,target);
  const extraSkill='.agents/skills/tafelraum-ui-review/SKILL.md';
  const extra=path.join(target,extraSkill);
  await mkdir(path.dirname(extra),{recursive:true});
  await writeFile(extra,'obsolete');
  await assert.rejects(verifyBuiltAgentKit(repository,target),/Unerwartete.*\.agents\/skills\/tafelraum-ui-review\/SKILL\.md/);
  await rm(path.dirname(extra),{recursive:true});
  await writeFile(path.join(target,'scripts/check-interactive-material.mjs'),'old checker');
  await assert.rejects(verifyBuiltAgentKit(repository,target),/Veraltete/);
 } finally {await rm(temp,{recursive:true,force:true});}
});

test('manifest requires the complete selection, bounded entries and the actual content revision', async () => {
 const {manifest,files}=await collectAgentKit(repository);
 const references=JSON.parse(files.get('docs/agent-references/files.json'));
 const validate=value=>validateAgentKitManifest(value,references);
 const revision=entries=>createHash('sha256').update(JSON.stringify(entries)).digest('hex');
 assert.equal(manifest.revision,revision(manifest.files));
 for(const change of [{format:'other'},{entry:'AGENTS.md'},{appVersion:null},{worksheetRevision:'bad'},{materialRevision:null},
                      {revision:'0'.repeat(64)},{files:null}]) {
  assert.throws(()=>validate({...manifest,...change}),/Manifest|Inhaltsrevision/);
 }
 // Recompute the revision so each case exercises a separate structural check.
 const [first,...rest]=manifest.files;
 const invalid=[[], rest, [...rest,rest[0]], Array(257).fill(first),
  ...['../README.md','/README.md','docs//x','docs/./x','docs\\x','other.md'].map(path=>[{...first,path},...rest]),
  ...[0,-1,1.5,'1',2*1024*1024+1].map(bytes=>[{...first,bytes},...rest]),
  [{...first,sha256:'x'.repeat(64)},...rest]];
 for(const entries of invalid) {
  assert.throws(()=>validate({...manifest, files:entries, revision:revision(entries)}),/Manifest|Unvollständig|Paketpfad|Dateiangaben/);
 }
 for(const refs of [[],['../x'],['/x'],['x','x'],['files.json']]) assert.throws(()=>agentKitFilesFor(refs));
});

test('standalone verification rejects mismatched metadata, extra files and linked directories', async () => {
 const temp=await realpath(await mkdtemp(path.join(tmpdir(),'tafelraum-kit-')));
 try {
  const root=path.join(temp,'kit');
  await prepareAgentKit(repository,root);
  const marker=path.join(root,'agent-kit.json'),original=await readFile(marker);
  const manifest=JSON.parse(original);
  await writeFile(marker,JSON.stringify({...manifest,appVersion:'999.0.0'}));
  await assert.rejects(verifyAgentKit(root),/Appversion/);
  await writeFile(marker,Buffer.alloc(2*1024*1024+1));
  await assert.rejects(verifyAgentKit(root),/zu große/);
  await writeFile(marker,original);
  const entry=path.join(root,'README.md'),bytes=await readFile(entry);
  await writeFile(entry,Buffer.alloc(bytes.length));
  await assert.rejects(verifyAgentKit(root),/Veraltete/);
  await writeFile(entry,Buffer.alloc(bytes.length+1));
  await assert.rejects(verifyAgentKit(root),/Veraltete/);
  await writeFile(entry,bytes);
  const extra=path.join(root,'unexpected.txt');
  await writeFile(extra,'extra');
  await assert.rejects(verifyAgentKit(root),/Unerwartete/);
  await rm(extra);
  const scripts=path.join(root,'scripts'),outside=path.join(temp,'scripts');
  await rename(scripts,outside);
  await symlink(outside,scripts,process.platform==='win32'?'junction':'dir');
  await assert.rejects(verifyAgentKit(root),/Unerwartete/);
  await assert.rejects(verifyBuiltAgentKit(repository,root),/Unerwartete/);
 } finally {await rm(temp,{recursive:true,force:true});}
});

test('generator preserves unknown folders and symlink destinations',async()=>{
 const temp=await realpath(await mkdtemp(path.join(tmpdir(),'tafelraum-kit-')));
 try{
  const target=path.join(temp,'user-folder');await mkdir(target);await writeFile(path.join(target,'keep.txt'),'keep');
  await assert.rejects(prepareAgentKit(repository,target),/ohne Agentenpaket-Marker/);
  assert.equal(await readFile(path.join(target,'keep.txt'),'utf8'),'keep');
  const link=path.join(temp,'link');
  await symlink(target,link,process.platform==='win32'?'junction':'dir');
  await assert.rejects(prepareAgentKit(repository,link),/kein erzeugter Ordner/);
  assert.equal(await readFile(path.join(target,'keep.txt'),'utf8'),'keep');
 }finally{await rm(temp,{recursive:true,force:true});}
});

test('replacement preserves foreign, linked, incomplete and locally edited kit contents',async t=>{
 const temp=await mkdtemp(path.join(tmpdir(),'kit-protect-'));
 t.after(()=>rm(temp,{recursive:true,force:true}));
 const target=path.join(temp,'kit'),marker=path.join(target,'agent-kit.json');
 const build=()=>prepareAgentKit(repository,target);
 await build();
 const original=await readFile(marker),saved=path.join(temp,'saved.json');
 await rename(marker,saved);
 await symlink(saved,marker,'file');
 await assert.rejects(build,/ohne Agentenpaket-Marker/);
 await rm(marker);
 await writeFile(marker,JSON.stringify({format:JSON.parse(original).format}));
 await assert.rejects(build,/Manifest/);
 await writeFile(marker,original);
 const extra=path.join(target,'keep.txt');
 await writeFile(extra,'keep');
 await assert.rejects(build,/Unerwartete/);
 assert.equal(await readFile(extra,'utf8'),'keep');
 await rm(extra);
 const edited=path.join(target,'README.md');
 await writeFile(edited,'local notes');
 await assert.rejects(build,/Veraltete/);
 assert.equal(await readFile(edited,'utf8'),'local notes');
});

test('only replacement accepts an intact pre-media v1 kit',async t=>{
 const temp=await mkdtemp(path.join(tmpdir(),'kit-legacy-'));
 t.after(()=>rm(temp,{recursive:true,force:true}));
 const target=path.join(temp,'kit'),marker=path.join(target,'agent-kit.json');
 await prepareAgentKit(repository,target);
 const old=JSON.parse(await readFile(marker));
 delete old.materialRevision;
 const added=[chartStarter,displayGuide,'docs/agent-examples/SUBAGENTS.md','.agents/skills/tafelraum-unterrichtsmaterial/references','docs/agent-examples/dialogue','docs/agent-video','docs/agent-examples/MEDIEN.md','scripts/create-explanation.mjs',
  'scripts/lesson-audio.mjs','scripts/lesson-speech.mjs','scripts/lesson-realtime.mjs',
  'prototypes/surface-shell-a-b/archive-material-paths.mjs'];
 for(const name of added) await rm(path.join(target,name),{recursive:true});
 old.files=old.files.filter(file=>!added.some(name=>file.path===name||file.path.startsWith(name+'/')));
 old.revision=contentRevision(old.files);
 await writeFile(marker,JSON.stringify(old));
 await assert.rejects(verifyAgentKit(target),/Manifest/);
 await prepareAgentKit(repository,target);
 await verifyBuiltAgentKit(repository,target);
 await prepareAgentKit(repository,target);
});

test('replacement accepts complete earlier video kits only, with verified file contents',async t=>{
 const temp=await mkdtemp(path.join(tmpdir(),'kit-video-'));
 t.after(()=>rm(temp,{recursive:true,force:true}));
 const target=path.join(temp,'kit'),marker=path.join(target,'agent-kit.json');
 const build=()=>prepareAgentKit(repository,target);
 const guide='docs/agent-examples/SUBAGENTS.md';
 const templateFolder='.agents/skills/tafelraum-unterrichtsmaterial/references';
 const realtime='scripts/lesson-realtime.mjs';
 const speech=['docs/agent-examples/MEDIEN.md','scripts/lesson-speech.mjs'];
 const previews='docs/agent-video/previews';
 const animations='docs/agent-video/animationstechniken';
 const archivePaths='prototypes/surface-shell-a-b/archive-material-paths.mjs';
 async function omit(...names) {
  const old=JSON.parse(await readFile(marker));
  for(const name of names) await rm(path.join(target,name),{recursive:true});
  old.files=old.files.filter(file=>!names.some(name=>file.path===name||file.path.startsWith(name+'/')));
  old.revision=contentRevision(old.files);
  await writeFile(marker,JSON.stringify(old));
 }
 await build();
 await omit(chartStarter+'/index.html');
 await assert.rejects(build,/Unvollständig/);
 await omit(chartStarter);
 await assert.rejects(verifyAgentKit(target),/Unvollständig/);
 await build();
 await omit(chartStarter,displayGuide);
 await assert.rejects(verifyAgentKit(target),/Unvollständig/);
 await build();
 await omit(previews+'/lauf.png');
 await assert.rejects(build,/Unvollständig/);
 await omit(chartStarter,displayGuide,previews);
 await assert.rejects(verifyAgentKit(target),/Unvollständig/);
 await build();
 await omit(guide);
 await assert.rejects(build,/Unvollständig/);
 await omit(chartStarter,displayGuide,previews);
 await assert.rejects(verifyAgentKit(target),/Unvollständig/);
 await build();
 await omit(chartStarter,displayGuide,previews,templateFolder);
 await assert.rejects(build,/Unvollständig/);
 await omit(guide);
 await assert.rejects(verifyAgentKit(target),/Unvollständig/);
 await build();
 const example='docs/agent-examples/dialogue';
 await omit(chartStarter,displayGuide,previews,guide,templateFolder,example+'/GUIDE.md');
 await assert.rejects(verifyAgentKit(target),/Unvollständig/);
 await build();
 await omit(chartStarter,displayGuide,previews,guide,templateFolder,example+'/ben-abc.mp3');
 await assert.rejects(build,/Unvollständig/);
 await omit(example);
 await assert.rejects(verifyAgentKit(target),/Unvollständig/);
 await build();
 await omit(chartStarter,displayGuide,previews,guide,templateFolder,example,speech[0]);
 await assert.rejects(build,/Unvollständig/);
 await omit(speech[1]);
 await assert.rejects(verifyAgentKit(target),/Unvollständig/);
 await assert.rejects(build,/Unvollständig/);
 await omit(realtime);
 await assert.rejects(verifyAgentKit(target),/Unvollständig/);
 await build();
 await omit(chartStarter,displayGuide,previews,guide,templateFolder,example,realtime);
 await assert.rejects(verifyAgentKit(target),/Unvollständig/);
 await build();
 await verifyBuiltAgentKit(repository,target);
 await omit(chartStarter,displayGuide,previews,guide,templateFolder,example,realtime,...speech,animations+'/lauf.js');
 await assert.rejects(build,/Unvollständig/);
 await omit(animations);
 await assert.rejects(verifyAgentKit(target),/Unvollständig/);
 await build();
 await omit(chartStarter,displayGuide,previews,guide,templateFolder,example,realtime,...speech,animations,archivePaths);
 const player=path.join(target,'docs/agent-video/player/player.js'),original=await readFile(player);
 await writeFile(player,Buffer.alloc(original.length));
 await assert.rejects(build,/Veraltete/);
 await writeFile(player,original);
 await build();
 await verifyBuiltAgentKit(repository,target);
});

test('built comparison verifies bytes, permits profile differences and detects output drift with identical pins',async t=>{
 const temp=await mkdtemp(path.join(tmpdir(),'kit-compare-'));
 t.after(()=>rm(temp,{recursive:true,force:true}));
 const left=path.join(temp,'a'),right=path.join(temp,'b');
 for(const dir of [left,right]) await prepareAgentKit(repository,dir);
 const compare=()=>run(process.execPath,[path.join(repository,'scripts/prepare-agent-kit.mjs'),'--compare-built',left,right]);
 const marker=path.join(right,'agent-kit.json'),manifest=JSON.parse(await readFile(marker));
 async function change(name,bytes) {
  await writeFile(path.join(right,name),bytes);
  Object.assign(manifest.files.find(file=>file.path===name),{bytes:bytes.length,sha256:digest(bytes)});
  manifest.revision=contentRevision(manifest.files);
  await writeFile(marker,JSON.stringify(manifest));
 }
 await change('README.md',Buffer.from('Profile-specific onboarding'));
 await compare();
 const changedFiles = [
  'docs/agent-examples/SUBAGENTS.md',
  '.agents/skills/tafelraum-unterrichtsmaterial/SKILL.md',
  '.agents/skills/tafelraum-unterrichtsmaterial/references/vorlagen.md',
  'scripts/lesson-realtime.mjs',
 ];
 for (const name of changedFiles) {
  const file=path.join(right,name),original=await readFile(file);
  const bytes=Buffer.concat([original,Buffer.from('\n')]);
  await writeFile(file,bytes);
  await assert.rejects(compare,/Veraltete/);
  await change(name,bytes);
  await assert.rejects(compare,error=>error.message.includes('Abweichende gebaute Materialdatei: '+name));
  await change(name,original);
 }
 await compare();
});

test('discovery binds Vite and standalone desktop servers to their own manifest', async () => {
 const temp=await mkdtemp(path.join(tmpdir(),'tafelraum-kit-pin-'));
 try {
  const kitRoot=path.join(temp,'agent-kit'),server=path.join(temp,'server');
  await prepareAgentKit(repository,kitRoot);
  await mkdir(server);
  for(const name of ['agent-kit-server.mjs','agent-kit-contract.mjs']){
   await copyFile(path.join(repository,'prototypes/surface-shell-a-b',name),path.join(server,name));
  }
  const desktop=await import(pathToFileURL(path.join(server,'agent-kit-server.mjs')).href);
  const marker=path.join(kitRoot,'agent-kit.json'),pin=path.join(server,'agent-kit.sha256');
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  const original=await readFile(marker),manifestSha256=sha(original);
  const status=async middleware=>{
   let code;
   await middleware({url:'/api/agent-kit',method:'GET',headers:{host:'localhost:9000','x-tafelraum-agent':'1'}},
    {writeHead(value){code=value;},end(){}});
   return code;
  };
  const vite=createAgentKitMiddleware({kitRoot,manifestSha256});
  const packaged=desktop.createAgentKitMiddleware({kitRoot});
  assert.equal(await status(packaged),503);
  await writeFile(pin,'invalid\n');
  assert.equal(await status(packaged),503);
  await writeFile(pin,manifestSha256+'\n');
  for(const handler of [vite,packaged])assert.equal(await status(handler),200);

  // A different, internally consistent kit with the same app version must fail,
  // even when already present before the desktop process starts.
  const manifest=JSON.parse(original);
  await writeFile(marker,JSON.stringify({...manifest,materialRevision:'0'.repeat(64)},null,2)+'\n');
  await verifyAgentKit(kitRoot);
  for(const handler of [vite,packaged])assert.equal(await status(handler),503);

  const entry=manifest.files.find(file=>file.path==='README.md');
  const replacement=Buffer.from('Older instructions\n');
  await writeFile(path.join(kitRoot,entry.path),replacement);
  entry.bytes=replacement.length;
  entry.sha256=sha(replacement);
  manifest.revision=sha(JSON.stringify(manifest.files));
  await writeFile(marker,JSON.stringify(manifest,null,2)+'\n');
  await verifyAgentKit(kitRoot);
  for(const handler of [vite,desktop.createAgentKitMiddleware({kitRoot}),createAgentKitMiddleware({kitRoot})]){
   assert.equal(await status(handler),503);
  }
 } finally {await rm(temp,{recursive:true,force:true});}
});

test('discovery is read-only, loopback/same-origin and contains no archive credentials/data',async()=>{
 const temp=await realpath(await mkdtemp(path.join(tmpdir(),'tafelraum-kit-')));let server;
 try{
  const kitRoot=path.join(temp,'kit');await prepareAgentKit(repository,kitRoot);
  const middleware=createAgentKitMiddleware({kitRoot});
  server=createServer((req,res)=>void middleware(req,res,()=>{res.writeHead(404);res.end();}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const get=headers=>fetch(origin+'/api/agent-kit',{headers});
  assert.equal((await get({})).status,403);
  const headers={'X-Tafelraum-Agent':'1'};
  for(const origin of ['null','https://example.com','http://127.0.0.1:1'])assert.equal((await get({...headers,Origin:origin})).status,403);
  for(const value of ['cross-site','same-site'])assert.equal((await get({...headers,'Sec-Fetch-Site':value})).status,403);
  const response=await get({...headers,Origin:origin});assert.equal(response.status,200);assert.equal(response.headers.get('access-control-allow-origin'),null);
  const data=await response.json();assert.equal(data.root,await import('node:fs/promises').then(fs=>fs.realpath(kitRoot)));assert.equal(data.appUrl,origin);
  assert.deepEqual(Object.keys(data).sort(),['protocol','appVersion','revision','appUrl','root','nodeBinary'].sort());
  assert.equal(data.nodeBinary,process.execPath);
  assert.equal((await fetch(origin+'/api/agent-kit',{method:'POST',headers})).status,405);
  const marker=path.join(kitRoot,'agent-kit.json'),original=await readFile(marker);
  const manifest=JSON.parse(original);
  await writeFile(marker,JSON.stringify({...manifest,revision:'0'.repeat(64)}));
  assert.equal((await get(headers)).status,503);
  const missing='scripts/tafelraum-canvas-agent.mjs';
  const files=manifest.files.filter(file=>file.path!==missing);
  const revision=createHash('sha256').update(JSON.stringify(files)).digest('hex');
  const saved=await readFile(path.join(kitRoot,missing));
  await rm(path.join(kitRoot,missing));
  await writeFile(marker,JSON.stringify({...manifest,files,revision}));
  assert.equal((await get(headers)).status,503);
  await writeFile(path.join(kitRoot,missing),saved);
  await writeFile(marker,original);
  assert.equal((await get(headers)).status,200);
  await writeFile(path.join(kitRoot,'scripts/tafelraum-unterricht.mjs'),'changed');assert.equal((await get(headers)).status,503);
  await rm(path.join(kitRoot,'agent-kit.json'));assert.equal((await get(headers)).status,503);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await rm(temp,{recursive:true,force:true});}
});
