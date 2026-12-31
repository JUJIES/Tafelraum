import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, writeFile, rm, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {downloadIdentity, packageDownload, macPackageChannel} from './package-desktop-download.mjs';
import {readDesktopRelease} from './desktop-release-config.mjs';
import {verifyDesktopWebDirectory} from './verify-desktop-web-assets.mjs';
import {verifyDownload} from './verify-desktop-download.mjs';
import {verifyPublishedDownload} from './verify-published-download.mjs';
import {archiveTar} from './archive-tar.mjs';

const version='0.1.92';
const sourceCommit='a'.repeat(40);
const privateChunk='window.appRegistry=[{sourceUrl:"https://lerndeck.jujies.app/teacher?embed=tafelraum"}];';
const guide='KOLLEGEN / MDM';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const appPath='prototypes/surface-shell-a-b';
const appSource=new URL('../'+appPath+'/',import.meta.url);

async function fixture(t,prefix){
 const root=await mkdtemp(path.join(tmpdir(),prefix));
 t.after(()=>rm(root,{recursive:true,force:true}));
 return root;
}

test('desktop staging requires the Room entry alongside the teacher entry',async t=>{
 const web=await fixture(t,'desktop-web-');
 await writeFile(path.join(web,'index.html'),'<main>Teacher</main>');
 await assert.rejects(verifyDesktopWebDirectory(web),/Missing.*room\.html/);
 await writeFile(path.join(web,'room.html'),'<main>Room</main>');
 await verifyDesktopWebDirectory(web);
 await writeFile(path.join(web,'embedded-app.json'),'{}');
 await assert.rejects(verifyDesktopWebDirectory(web),/Private asset/);
});

async function downloadFixture(root,identity,fields={},asset='window.appRegistry=[];'){
 const filename=path.join(root,identity.filename);
 const bundle=identity.channel==='mdm'?'Tafelraum.app':'Tafelraum Public.app';
 const resources=path.join(root,bundle,'Contents/Resources/desktop-resources');
 const web=path.join(resources,'web');
 await mkdir(path.join(resources,'server'),{recursive:true});
 await writeFile(path.join(resources,'server/distribution.json'),JSON.stringify({
  profile:identity.profile,embeddedApps:[],
 }));
 await mkdir(path.join(web,'assets'),{recursive:true});
 await writeFile(path.join(web,'index.html'),'<script src="assets/index-a1b2.js"></script>');
 await writeFile(path.join(web,'assets/index-a1b2.js'),asset);
 await rm(filename,{force:true});
 if(process.platform==='win32'){
  execFileSync(archiveTar,['-a','-cf',filename,bundle],{cwd:root});
 }else{
  execFileSync('zip',['-qr',filename,bundle],{cwd:root});
 }
 const zip=await readFile(filename);
 const d={...identity,bytes:zip.length,sha256:hash(zip),instructionsSha256:hash(guide),...fields};
 await writeFile(path.join(root,d.instructions),guide);
 await writeFile(path.join(root,'download.json'),JSON.stringify(d));
 return d;
}

test('new school and individual deployments all resolve to one Public download',async()=>{
 const expected=downloadIdentity('public','public',version,sourceCommit);
 for(const audience of ['mdm','colleagues','public','personal']){
  const channel=await macPackageChannel(audience);
  assert.deepEqual(downloadIdentity(channel,'public',version,sourceCommit),expected);
 }
 await assert.rejects(macPackageChannel('qa'),/Unknown/);
});

test('historical MDM and Public downloads retain distinct names',()=>{
 assert.equal(downloadIdentity('mdm','public',version,sourceCommit).filename,'Tafelraum-MDM-0.1.92-macOS-arm64.zip');
 assert.equal(downloadIdentity('public','public',version,sourceCommit).filename,'Tafelraum-Public-0.1.92-macOS-arm64.zip');
 for(const channel of ['mdm','public']){
  assert.throws(()=>downloadIdentity(channel,'public',version));
  assert.throws(()=>downloadIdentity(channel,'public','../bad',sourceCommit));
 }
 assert.throws(()=>downloadIdentity('public','personal',version,sourceCommit));
 assert.throws(()=>downloadIdentity('other','public',version,sourceCommit));
});

test('legacy MDM and Public ZIP manifests remain readable',async t=>{
 const root=await fixture(t,'tafelraum-download-legacy-');
 const identity=downloadIdentity('mdm','personal',version);
 for(const fields of [{},{updateChannel:'colleagues',bundleName:'Tafelraum.app'}]){
  const manifest=await downloadFixture(root,identity,fields);
  assert.deepEqual(await verifyDownload(root,'mdm',version),manifest);
  await assert.rejects(verifyDownload(root,'public',version));
 }
 const historicalPublic=await downloadFixture(root,downloadIdentity('public','public',version,sourceCommit));
 assert.deepEqual(await verifyDownload(root,'public',version),historicalPublic);
 await assert.rejects(verifyDownload(root,'mdm',version));
});

test('shared-source MDM verification binds channel, version, ZIP bytes and guide',async t=>{
 const root=await fixture(t,'tafelraum-download-shared-');
 const identity=downloadIdentity('mdm','public',version,sourceCommit);
 const valid={updateChannel:'colleagues',bundleName:'Tafelraum.app'};
 const manifest=await downloadFixture(root,identity,valid);
 assert.deepEqual(await verifyDownload(root,'mdm',version),manifest);
 await assert.rejects(verifyDownload(root,'public',version));
 await assert.rejects(verifyDownload(root,'mdm','0.1.91'));
 for(const fields of [
  {updateChannel:undefined},{updateChannel:'public'},{bundleName:'Tafelraum Public.app'},
  {sourceCommit:undefined},{updater:{filename:'Tafelraum-Public.app.tar.gz'}},{url:'https://example.test/zip'},
 ]){
  await downloadFixture(root,identity,{...valid,...fields});
  await assert.rejects(verifyDownload(root,'mdm',version));
 }
 await downloadFixture(root,identity,valid);
 await writeFile(path.join(root,identity.instructions),'different guide');
 await assert.rejects(verifyDownload(root,'mdm',version),/Guide differs/);
 await writeFile(path.join(root,identity.instructions),guide);
 await writeFile(path.join(root,identity.filename),Buffer.alloc(manifest.bytes));
 await assert.rejects(verifyDownload(root,'mdm',version),/ZIP bytes differ/);
});

test('published shared MDM ZIP follows the colleagues feed and Beelink download',async t=>{
 const root=await fixture(t,'tafelraum-download-published-');
 const manifest=await downloadFixture(root,downloadIdentity('mdm','public',version,sourceCommit),
  {updateChannel:'colleagues',bundleName:'Tafelraum.app'});
 const zip=await readFile(path.join(root,manifest.filename));
 const base='https://updates.jujies.app/tafelraum/';
 const published=base+'releases/'+version+'/';
 let updaterUrl=published+'Tafelraum.app.tar.gz?v='+version;
 const requests=[];
 t.mock.method(globalThis,'fetch',async input=>{
  const url=new URL(input);
  requests.push(url.href);
  if(url.pathname==='/tafelraum/latest.json'){
   return Response.json({version,platforms:{'darwin-aarch64':{url:updaterUrl,signature:'synthetic signature'}}});
  }
  switch(url.href){
   case published+'download.json':return Response.json(manifest);
   case published+manifest.filename:return new Response(zip);
   case published+manifest.instructions:return new Response(guide);
   case base+'download/':return new Response('synthetic page');
   default:throw Error('Unexpected request: '+url.href);
  }
 });
 const proof=await verifyPublishedDownload('mdm',root);
 assert.equal(proof.artifact,published+manifest.filename);
 assert.equal(proof.sourceCommit,sourceCommit);
 assert.equal(requests.length,5);
 updaterUrl='https://github.com/JUJIES/Tafelraum/releases/download/v'+version+'/Tafelraum-Public.app.tar.gz';
 await assert.rejects(verifyPublishedDownload('mdm',root),/Wrong colleagues updater destination/);
});

test('Public download guide uses the public edition and scoped install instructions',async()=>{
 const publicGuide=await readFile(new URL('distribution/INSTALLATIONSANLEITUNG.txt',appSource),'utf8');
 assert.match(publicGuide,/PUBLIC EDITION/);
 assert.doesNotMatch(publicGuide,/xattr -dr/);
});

test('both download channels reject built private registrations without the private icon',async t=>{
 const root=await fixture(t,'tafelraum-private-web-zip-');
 for(const channel of ['mdm','public']){
  const identity=downloadIdentity(channel,'public',version,sourceCommit);
  const fields=channel==='mdm'?{updateChannel:'colleagues',bundleName:'Tafelraum.app'}:
   {updateChannel:'public',bundleName:'Tafelraum Public.app'};
  for(const asset of [privateChunk,'window.appRegistry=[{id:"lerndeck",sourceUrl:"https://example.test/teacher"}];']){
   await downloadFixture(root,identity,fields,asset);
   await assert.rejects(verifyDownload(root,channel,version),/Private registration, service or asset reference/);
  }
  if(channel==='mdm'){
   await downloadFixture(root,identity,{...fields,profile:'personal'},privateChunk);
   await assert.rejects(verifyDownload(root,channel,version),/Packaged distribution profile differs/);
  }
 }
});

test('signed Mac packaging checks the selected delivery and rejects private resources',
 {skip:process.platform!=='darwin'},async t=>{
 const root=await fixture(t,'tafelraum-packaging-test-');
 const source=path.join(root,'source');
 const app=path.join(source,appPath);
 await mkdir(path.join(app,'src-tauri'),{recursive:true});
 await mkdir(path.join(app,'distribution'));
 for(const file of [
  'distribution.json','distribution/desktop-channels.json','src-tauri/tauri.conf.json',
  'src-tauri/tauri.colleagues-release.conf.json','src-tauri/tauri.public-release.conf.json',
 ]){
  await copyFile(new URL(file,appSource),path.join(app,file));
 }
 const git=(...args)=>execFileSync('git',['-C',source,...args],{encoding:'utf8'});
 git('init','--quiet');
 git('add','--all');
 git('-c','user.name=Synthetic','-c','user.email=test@example.test','-c','commit.gpgsign=false',
  '-c','core.hooksPath=/dev/null','commit','--quiet','-m','synthetic source');
 const commit=git('rev-parse','HEAD').trim();
 const mdmGuide=path.join(root,'mdm-guide.txt');
 const publicGuide=path.join(root,'public-guide.txt');
 await writeFile(mdmGuide,guide);
 await writeFile(publicGuide,'PUBLIC EDITION');
 const bundle=path.join(root,'Tafelraum.app');
 const contents=path.join(bundle,'Contents');
 const resources=path.join(contents,'Resources/desktop-resources/server');
 const web=path.join(path.dirname(resources),'web');
 const executable=path.join(contents,'MacOS/tafelraum');
 await mkdir(path.dirname(executable),{recursive:true});
 await mkdir(resources,{recursive:true});
 await mkdir(path.join(web,'assets'),{recursive:true});
 await writeFile(path.join(web,'room.html'),'<main>Room</main>');
 await writeFile(path.join(web,'index.html'),'<script src="assets/index-a1b2.js"></script>');
 await writeFile(path.join(web,'assets/index-a1b2.js'),'window.appRegistry=[];');
 await copyFile(path.join(app,'distribution.json'),path.join(resources,'distribution.json'));
 execFileSync('clang',['-arch','arm64','-x','c','-','-o',executable],{input:'int main(void) { return 0; }'});

 async function configureBundle(lane,mutate=(delivery)=>delivery){
  const override=JSON.parse(await readFile(path.join(app,'src-tauri','tauri.'+lane+'-release.conf.json'),'utf8'));
  const delivery=await readDesktopRelease(source,override);
  await writeFile(path.join(resources,'desktop-release.json'),JSON.stringify(mutate({...delivery,sourceCommit:commit})));
  await writeFile(path.join(contents,'Info.plist'),
   '<?xml version="1.0"?><plist version="1.0"><dict>'+Object.entries({
    CFBundleExecutable:'tafelraum',CFBundlePackageType:'APPL',CFBundleIdentifier:delivery.identifier,
    CFBundleShortVersionString:delivery.version,CFBundleVersion:delivery.version,
   }).map(([key,value])=>'<key>'+key+'</key><string>'+value+'</string>').join('')+'</dict></plist>');
  execFileSync('codesign',['--force','--sign','-',bundle],{stdio:'pipe'});
  return delivery.version;
 }

 const v=await configureBundle('colleagues');
 const args={bundle,version:v,sourceCommit:commit,instructions:mdmGuide,channel:'mdm'};
 const output=path.join(root,'mdm');
 const mdm=await packageDownload(source,{...args,output});
 assert.equal(mdm.profile,'public');
 assert.deepEqual(await verifyDownload(output,'mdm',v),mdm);
 await assert.rejects(packageDownload(source,{...args,output:path.join(root,'missing-guide'),instructions:undefined}),/requires its installation guide/);
 await assert.rejects(packageDownload(source,{...args,output:path.join(root,'wrong-source'),sourceCommit}),/Selected source commit differs/);
 await assert.rejects(packageDownload(source,{...args,output:path.join(root,'wrong-channel'),channel:'public'}),/Embedded delivery/);

 await configureBundle('colleagues',delivery=>({...delivery,sourceCommit}));
 await assert.rejects(packageDownload(source,{...args,output:path.join(root,'wrong-embedded-commit')}),/Embedded delivery/);

 const personal = delivery => {
  delete delivery.endpoint;
  delete delivery.publicKey;
  return {...delivery,updatesEnabled:false};
 };
 await configureBundle('colleagues',personal);
 await assert.rejects(packageDownload(source,{...args,output:path.join(root,'personal-as-mdm')}),/Embedded delivery/);

 await configureBundle('public');
 const publicOutput=path.join(root,'public');
 const publicDownload=await packageDownload(source,{...args,output:publicOutput,channel:'public',instructions:publicGuide});
 assert.deepEqual(await verifyDownload(publicOutput,'public',v),publicDownload);
 await assert.rejects(packageDownload(source,{...args,output:path.join(root,'public-as-mdm')}),/Embedded delivery/);

 // The source and embedded server profile stay public and empty in both cases.
 await writeFile(path.join(web,'assets/index-a1b2.js'),privateChunk);
 for(const [lane,channel,instructions] of [
  ['colleagues','mdm',mdmGuide],['public','public',publicGuide],
 ]){
  await configureBundle(lane);
  await assert.rejects(packageDownload(source,{
   ...args,channel,instructions,output:path.join(root,'private-chunk-'+channel),
  }),/Private registration, service or asset reference/);
 }
 await writeFile(path.join(web,'assets/index-a1b2.js'),'window.appRegistry=[];');
 await mkdir(path.join(web,'licenses/lerndeck'),{recursive:true});
 await writeFile(path.join(web,'licenses/lerndeck/provenance.json'),'{}');
 await configureBundle('colleagues');
 await assert.rejects(packageDownload(source,{...args,output:path.join(root,'private-provenance')}),/Private asset/);
 await rm(path.join(web,'licenses'),{recursive:true});

 await writeFile(path.join(resources,'mobile-capture.json'),'synthetic private runtime config');
 await configureBundle('colleagues');
 await assert.rejects(packageDownload(source,{...args,output:path.join(root,'private-resource')}),/Private content/);
});

test('Public download page and updater must agree on the Mac release',async t=>{
 const root=await fixture(t,'public-mac-published-');
 const identity=downloadIdentity('public','public',version,sourceCommit);
 const base='https://github.com/JUJIES/Tafelraum/releases/download/v'+version+'/';
 const updater={filename:'Tafelraum-Public.app.tar.gz',bytes:3,sha256:hash('mac'),signature:'synthetic'};
 const latest={version,sourceCommit,edition:'public',platforms:{
  'darwin-aarch64':{url:base+updater.filename,signature:updater.signature},
 }};
 const d=await downloadFixture(root,identity,{updateChannel:'public',url:base+identity.filename,updater});
 await writeFile(path.join(root,updater.filename),'mac');
 await writeFile(path.join(root,updater.filename+'.sig'),updater.signature);
 await writeFile(path.join(root,'latest.json'),JSON.stringify(latest));
 t.mock.method(globalThis,'fetch',async input=>{
  const url=new URL(input);
  if(url.pathname.endsWith('/latest.json'))return Response.json(latest);
  if(url.pathname.endsWith('/download.json'))return Response.json(d);
  if(url.href===d.url)return new Response(await readFile(path.join(root,d.filename)));
  if(url.pathname.endsWith('/'+d.instructions))return new Response(guide);
  if(url.pathname.endsWith('/download/'))return new Response('synthetic');
  throw Error('Unexpected request: '+url.href);
 });
 assert.equal((await verifyPublishedDownload('public',root)).artifact,d.url);
 latest.platforms['windows-x86_64']={};
 await assert.rejects(verifyPublishedDownload('public',root),/another update manifest/);
});

test('Mac source notes follow the exact Public commit and stay out of local and school builds', async () => {
 const {macSourceNote}=await import('./mac-source-links.mjs');
 const commit='a'.repeat(40);
 const note=macSourceNote(downloadIdentity('public','public','1.0.1',commit));
 assert.ok(note.includes('https://github.com/JUJIES/Tafelraum/archive/'+commit+'.zip'));
 assert.ok(note.includes('/blob/'+commit+'/docs/DEVELOPMENT_MAC.md'));
 for(const channel of ['mdm','colleagues','manual','development']) assert.equal(macSourceNote({channel,sourceCommit:commit}),'');
 for(const sourceCommit of [null,'main','abcdefg',[commit]]) assert.throws(()=>macSourceNote({channel:'public',sourceCommit}));
});
