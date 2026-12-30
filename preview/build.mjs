// Run from the repository root. Only a freshly initialized synthetic archive is read.
import {mkdtemp,readFile,writeFile,rm,copyFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {addCondensation} from './condensation.mjs';
import {initializeEmptyArchive,createDesktopServer} from '../prototypes/surface-shell-a-b/desktop-server.mjs';
const here=fileURLToPath(new URL('.',import.meta.url)),root=path.resolve(here,'..'),app=path.join(root,'prototypes/surface-shell-a-b');
const out=path.join(root,'output/public-preview/dist'),temp=await mkdtemp(path.join(tmpdir(),'tafelraum-preview-'));
const require=createRequire(path.join(app,'package.json'));
const {build}=await import(require.resolve('vite'));
if(JSON.parse(await readFile(path.join(app,'distribution.json'))).profile!=='public')throw Error('Public checkout required');
let server;
try {
  await initializeEmptyArchive(temp);
  const file=path.join(temp,'archive.json'),archive=JSON.parse(await readFile(file,'utf8'));
  // Replace the desktop starter hierarchy with the welcome lesson.
  archive.classes=[];
  Object.assign(archive.catalog,{
    subjects:[],series:[],lessons:[],
    subjectOrderByClassId:{},seriesOrderBySubjectId:{},lessonOrderBySeriesId:{},
  });
  const packages=await addCondensation(temp,archive);
  await writeFile(file,JSON.stringify(archive));
  process.chdir(app);
  await build({root:app,mode:'static-preview',build:{outDir:out,emptyOutDir:true},plugins:[{
    name:'static-preview',enforce:'pre',
    resolveId(id){
      if(/(?:^|\/)canvas-persistence(?:\.ts)?$/.test(id))return path.join(here,'memory-canvas.mjs')},
    transformIndexHtml:{order:'post',handler(html,ctx){
      const head='<script src="/preview-bootstrap.js"></script><link rel="stylesheet" href="/preview.css">';
      const mode=ctx.path==='/index.html' ? '<meta name="tafelraum-lesson-chat" content="practice">' : '';
      return html.replace('</head>',mode+head+'</head>');
    }}
  }]});
  await copyFile(path.join(here,'preview.css'),path.join(out,'preview.css'));
  await copyFile(path.join(here,'kondensation.html'),path.join(out,'guide.html'));
  await copyFile(path.join(here,'kondensation.html'),path.join(out,'kondensation.html'));
  server=await createDesktopServer({archiveRoot:temp,webRoot:out});
  const origin='http://127.0.0.1:'+server.address().port, routes={};
  const paths=['/api/archive','/api/archive/material-removals'];
  const water='/api/archive/lessons/lesson-water';
  paths.push(water+'/board', water+'/materials', ...packages);
  for(const id of ['glasbogen','wasserwelten-v12'])paths.push(water+'/materials/interactive/'+id);
  for(const name of ['beobachtung.png','einstieg.png','loesungen.pdf']){
    paths.push(water+'/materials/file?path='+name);
  }
  for(const p of paths){
    const res=await fetch(origin+p);if(!res.ok)throw Error(p+' '+res.status);
    const type=res.headers.get('content-type');
    routes[p]=type.startsWith('image/') || type.startsWith('application/pdf')
      ? {type,base64:Buffer.from(await res.arrayBuffer()).toString('base64')}
      : {type,body:await res.text()};
    if(routes[p].body?.includes(temp))throw Error('Local path in fixture');
  }
  // Ship the same catalogue with the synchronous bootstrap. A browser may
  // otherwise try its built-in starter while waiting for the first network read.
  const bootstrap=await readFile(path.join(here,'bootstrap.js'),'utf8');
  await writeFile(path.join(out,'preview-bootstrap.js'),
    bootstrap.replace('/* static catalogue */ null',()=>routes['/api/archive'].body));
  await writeFile(path.join(root,'output/public-preview/routes.json'),JSON.stringify(routes));
}finally{if(server)await new Promise(done=>server.close(done));await rm(temp,{recursive:true,force:true})}
