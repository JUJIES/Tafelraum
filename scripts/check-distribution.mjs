import assert from 'node:assert/strict';
import {readFile,lstat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {personalOnlyFiles,publicAdapters} from './public-distribution.mjs';
import {readDesktopRelease} from './desktop-release-config.mjs';
export async function checkDistribution(repository){
 const root=path.join(repository,'prototypes/surface-shell-a-b');
 const profile=JSON.parse(await readFile(path.join(root,'distribution.json'),'utf8'));
 assert.deepEqual(profile,{schemaVersion:1,profile:'public',officialUpdates:false,embeddedApps:[],remoteCanvas:false},'Unsafe public distribution profile');
 const config=JSON.parse(await readFile(path.join(root,'src-tauri/tauri.conf.json'),'utf8'));
 await readDesktopRelease(repository, null);
 await readDesktopRelease(repository, JSON.parse(await readFile(path.join(root,'src-tauri/tauri.public-release.conf.json'),'utf8')));
 assert.equal(config.plugins?.updater,undefined);
 assert.equal(config.bundle.createUpdaterArtifacts,false);
 for(const file of [
  ...personalOnlyFiles.map(file=>path.join(root,file)),
  path.join(repository,'services/live-canvas'),path.join(root,'viewer'),path.join(root,'vite.live.config.ts'),
  path.join(repository,'scripts/lerndeck-private'),path.join(root,'lerndeck-private'),path.join(root,'public/apps/lerndeck.svg'),
 ]){
  await assert.rejects(lstat(file),{code:'ENOENT'},'Personal component present in public source: '+path.relative(repository,file));
 }
 for(const [target,source] of Object.entries(publicAdapters))assert.deepEqual(await readFile(path.join(root,target)),await readFile(path.join(root,'distribution/public',source)),'Public adapter drift: '+target);
 return {profile:profile.profile,remoteCanvas:profile.remoteCanvas,officialUpdates:profile.officialUpdates};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const expected=process.argv.slice(2);
 assert.ok(expected.length===0||(expected.length===1&&expected[0]==='public'),'Erwartet: [public]');
 const result=await checkDistribution(fileURLToPath(new URL('../',import.meta.url)));
 if(expected.length)assert.equal(result.profile,expected[0],'Falsches Quellprofil für diesen Vorgang');
 console.log(JSON.stringify(result));
}
