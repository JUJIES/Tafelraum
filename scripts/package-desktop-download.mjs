import {macSourceNote} from './mac-source-links.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readDesktopRelease} from './desktop-release-config.mjs';
import {verifyDesktopWebDirectory} from './verify-desktop-web-assets.mjs';

// One current Mac ZIP. Keep the historical identity available for existing downloads.
export async function macPackageChannel(audience) {
 const policy=JSON.parse(await readFile(new URL('./downloads/release-policy.json',import.meta.url),'utf8'));
 assert.ok(Object.hasOwn(policy.newMacPackages,audience),'Unknown Mac audience');
 const channel=policy.newMacPackages[audience];
 assert.equal(channel,'public','New Mac deployments require the shared Public ZIP');
 return channel;
}

const macDelivery = Object.freeze({
 mdm: {updateChannel:'colleagues', bundleName:'Tafelraum.app', config:'tauri.colleagues-release.conf.json'},
 public: {updateChannel:'public', bundleName:'Tafelraum Public.app', config:'tauri.public-release.conf.json'},
});

export function downloadIdentity(channel,profile,version,sourceCommit){
 assert.match(version,/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/);
 assert.ok(Object.hasOwn(macDelivery,channel), 'Unknown download channel');
 assert.ok(profile==='public' || (channel==='mdm' && profile==='personal'), 'Wrong download profile');
 if(profile==='public'){
  assert.match(sourceCommit??'',/^[a-f0-9]{40}$/,'Shared-source downloads require their exact Git source commit');
 }
 return {schemaVersion:1,channel,profile,version,platform:'darwin-aarch64',
   filename:'Tafelraum-'+(channel==='mdm'?'MDM':'Public')+'-'+version+'-macOS-arm64.zip',
   instructions:'INSTALLATIONSANLEITUNG.txt',...(sourceCommit?{sourceCommit}:{})};
}

export async function packageDownload(root,{bundle,output,version,sourceCommit,instructions,channel='public'}){
 const identity=downloadIdentity(channel,'public',version,sourceCommit);
 const {bundleName,config,updateChannel}=macDelivery[channel];
 const app=path.join(root,'prototypes/surface-shell-a-b');
 const profile=JSON.parse(await readFile(path.join(app,'distribution.json'),'utf8'));
 assert.equal(profile.profile,'public','Packaging requires shared public source');
 assert.equal(profile.officialUpdates,false);
 assert.equal(profile.remoteCanvas,false);
 assert.deepEqual(profile.embeddedApps,[]);
 const resources=path.join(bundle,'Contents/Resources/desktop-resources/server');
 const embedded=JSON.parse(await readFile(path.join(resources,'distribution.json'),'utf8'));
 assert.deepEqual(embedded,profile,'Bundle and source distribution profiles differ');

 const commit=execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
 assert.equal(commit,sourceCommit,'Selected source commit differs');
 assert.equal(execFileSync('git',['-C',root,'status','--porcelain','--untracked-files=normal'],{encoding:'utf8'}).trim(),'','Commit source changes before packaging');

 const override=JSON.parse(await readFile(path.join(app,'src-tauri',config),'utf8'));
 const expected=await readDesktopRelease(root,override);
 assert.equal(expected.channel,updateChannel);
 assert.equal(expected.version,version,'Source version differs');
 const delivery=JSON.parse(await readFile(path.join(resources,'desktop-release.json'),'utf8'));
 assert.deepEqual(delivery,{...expected,sourceCommit},'Embedded delivery does not match the selected channel and source');

 const plist=path.join(bundle,'Contents/Info.plist');
 const readPlist=key=>execFileSync('/usr/libexec/PlistBuddy',['-c','Print :'+key,plist],{encoding:'utf8'}).trim();
 assert.equal(readPlist('CFBundleShortVersionString'),version,'Wrong app version');
 assert.equal(readPlist('CFBundleIdentifier'),expected.identifier,'Wrong app identifier');
 execFileSync('lipo',[path.join(bundle,'Contents/MacOS/tafelraum'),'-verify_arch','arm64']);
 execFileSync('codesign',['--verify','--deep','--strict',bundle]);
 assert.ok(channel!=='mdm'||instructions,'MDM requires its installation guide');
 const guide=await readFile(instructions??path.join(app,'distribution/INSTALLATIONSANLEITUNG.txt'),'utf8')
   + macSourceNote(identity);
 assert.ok(guide.includes(channel==='mdm'?'KOLLEGEN / MDM':'PUBLIC EDITION'),'Wrong edition instructions');
 output=path.resolve(output);await mkdir(output,{recursive:true});
 const zip=path.join(output,identity.filename);
 // Refuse before entering cleanup: never delete a pre-existing artifact.
 const {access}=await import('node:fs/promises');
 await assert.rejects(access(zip),{code:'ENOENT'});
 const stage=await mkdtemp(path.join(tmpdir(),'tafelraum-download-'));
 try{
  execFileSync('ditto',[bundle,path.join(stage,bundleName)]);
  await writeFile(path.join(stage,identity.instructions),guide);
  // Finder applies quarantine on download. Build-machine xattrs/resource forks
  // are not app contents and need not be duplicated into __MACOSX entries.
  execFileSync('ditto',['-c','-k','--norsrc','--noextattr','--noacl','--zlibCompressionLevel','9','.',zip],{cwd:stage});
  const listing=execFileSync('unzip',['-Z1',zip],{encoding:'utf8',maxBuffer:16*1024*1024});
  assert.ok(listing.split('\n').includes(identity.instructions));
  assert.doesNotMatch(listing,/(?:^|\/)(?:unterrichtsarchiv|personal-notes|dist-live)(?:\/|$)|(?:^|\/)(?:notes|live-canvas|mobile-capture|document-image|embedded-app)\.json$|(?:^|\/)apps\/lerndeck\.svg$|\.(?:pkl|safetensors)$/im,
    'Private content in desktop ZIP');
  await rm(path.join(stage,bundleName),{recursive:true});
  const verified=path.join(stage,'verify');await mkdir(verified);
  execFileSync('ditto',['-x','-k',zip,verified]);
  const verifiedBundle=path.join(verified,bundleName);
  execFileSync('codesign',['--verify','--deep','--strict',verifiedBundle]);
  await verifyDesktopWebDirectory(path.join(verifiedBundle,'Contents/Resources/desktop-resources/web'));
  const hash=createHash('sha256');let bytes=0;
  for await(const chunk of createReadStream(zip)){hash.update(chunk);bytes+=chunk.length;}
  const manifest={...identity,bundleName,updateChannel,sha256:hash.digest('hex'),bytes,instructionsSha256:createHash('sha256').update(guide).digest('hex')};
  await writeFile(path.join(output,identity.instructions),guide,{flag:'wx'});
  await writeFile(path.join(output,'download.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return manifest;
 }catch(error){await rm(zip,{force:true});throw error;}
 finally{await rm(stage,{recursive:true,force:true});}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [bundle,output,version,sourceCommit,instructions,audience='public']=process.argv.slice(2);
 const channel=await macPackageChannel(audience);
 assert.ok(bundle&&output&&version&&sourceCommit,'BUNDLE OUTPUT VERSION SOURCE_COMMIT [GUIDE [public|mdm|colleagues|personal]]');
 const root=fileURLToPath(new URL('../',import.meta.url));
 console.log(JSON.stringify(await packageDownload(root,{bundle,output,version,sourceCommit,instructions,channel}),null,2));
}
