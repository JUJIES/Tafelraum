// Tauri beforeBundleCommand, scoped to the project's named macOS release cache.
import {execFile} from 'node:child_process';
import {lstat, readFile, readdir, realpath, rm, unlink} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {activePaths, inspectApp} from './prune-build-artifacts.mjs';

const run=promisify(execFile);
const script=fileURLToPath(import.meta.url);
const regularNames={personal:'Tafelraum.app',public:'Tafelraum Public.app'};

async function stat(file){
  try{return await lstat(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}
}

async function recognizedBundle(directory,name){
  const app=path.join(directory,name);
  const plist=path.join(app,'Contents/Info.plist');
  if(await realpath(plist).catch(()=>null)!==plist)return;
  try{
    const {id,executable}=await inspectApp(app);
    if(!/^app\.jujies\.tafelraum(?:\.[a-zA-Z0-9.-]+)?$/.test(id))return;
    if(typeof executable!=='string'||path.basename(executable)!==executable)return;
    const binary=path.join(app,'Contents/MacOS',executable);
    if(await realpath(binary).catch(()=>null)!==binary||!(await lstat(binary)).isFile())return;
    const metadata=await lstat(app);
    return {app,plist,metadata,modified:metadata.mtimeMs};
  }catch{return;}
}

function unchanged(original,current){
  return current&&current.dev===original.dev&&current.ino===original.ino&&current.mtimeMs===original.mtimeMs&&current.size===original.size;
}

async function updaterInUse(files){
  if(!files.length)return false;
  try{
    await run('/usr/sbin/lsof',['-n','-t','--',...files]);
    return true;
  }catch(error){
    // lsof may report a partial match when only one member of the pair is open.
    if(error.code===1&&!error.stderr)return Boolean(error.stdout.trim());
    throw error;
  }
}

async function removeBundle(group){
  const {app,plist,metadata}=group;
  const archive=app+'.tar.gz', signature=archive+'.sig';
  const archived=await stat(archive), signed=await stat(signature);
  if((archived&&!archived.isFile())||(signed&&(!archived||!signed.isFile())))return;
  // Same basename alone is insufficient to identify an updater from a past build.
  if(archived){
    let embedded;
    try{
      ({stdout:embedded}=await run('/usr/bin/tar',['-xOzf',archive,path.basename(app)+'/Contents/Info.plist'],{encoding:'buffer',maxBuffer:1024*1024}));
    }catch{return;}
    if(!embedded.equals(await readFile(plist)))return;
  }
  const files=[];
  if(archived)files.push(archive);
  if(signed)files.push(signature);
  if(await updaterInUse(files))return;
  const inUse=(await activePaths()).some(value=>value.includes(app));
  if(inUse||await realpath(app).catch(()=>null)!==app||!unchanged(metadata,await stat(app)))return;
  for(const [file,original] of [[archive,archived],[signature,signed]]){
    const current=await stat(file);
    if(original ? !unchanged(original,current) : current!==null)return;
  }
  if(signed)await unlink(signature);
  if(archived)await unlink(archive);
  await rm(app,{recursive:true});
  console.log('Removed old native build package: '+app);
}

async function recognizedCache(cache,profile){
  if(!Object.hasOwn(regularNames,profile))return false;
  const local=path.dirname(cache);
  if(path.basename(cache)!=='native-release-cache-'+profile||path.basename(local)!=='local-data')return false;
  const owner=path.join(path.dirname(local),'prototypes/surface-shell-a-b/distribution.json');
  if(!(await stat(owner))?.isFile())return false;
  const tag=path.join(cache,'CACHEDIR.TAG');
  return (await stat(tag))?.isFile()&&(await readFile(tag,'utf8')).startsWith('Signature: 8a477f597d28d172789f06886806bc55');
}

async function prune(cache,profile){
  for(const relative of ['release','aarch64-apple-darwin/release']){
    const directory=path.join(cache,relative,'bundle/macos');
    if(await realpath(directory).catch(()=>null)!==directory)continue;
    const groups=[];
    for(const entry of await readdir(directory,{withFileTypes:true})){
      if(!entry.isDirectory()||entry.name===regularNames[profile])continue;
      if(entry.name!=='Tafelraum.app'&&!(entry.name.startsWith('Tafelraum ')&&entry.name.endsWith('.app')))continue;
      const group=await recognizedBundle(directory,entry.name);
      if(group)groups.push(group);
    }
    groups.sort((a,b)=>b.modified-a.modified||a.app.localeCompare(b.app));
    for(const group of groups.slice(1))await removeBundle(group);
  }
}

// A kernel lock is released even when a hook is interrupted. Keep the lock inode
// stable for concurrent packaging commands using the same cache.
async function main(){
  if(process.platform!=='darwin'||process.env.TAURI_ENV_DEBUG==='true')return;
  const config=new URL('../prototypes/surface-shell-a-b/distribution.json',import.meta.url);
  const {profile}=JSON.parse(await readFile(config,'utf8'));
  const target=process.env.CARGO_TARGET_DIR||process.env.CARGO_BUILD_TARGET_DIR;
  if(!target||!path.isAbsolute(target))return;
  const cache=path.resolve(target);
  if(await realpath(target).catch(()=>null)!==cache||!await recognizedCache(cache,profile))return;
  if(process.argv[2]==='--locked')return prune(cache,profile);
  const lock=path.join(cache,'.bundle-retention.lock');
  const existing=await stat(lock);
  if(existing&&!existing.isFile())return;
  const {stdout}=await run('/usr/bin/lockf',['-k',lock,process.execPath,script,'--locked']);
  process.stdout.write(stdout);
}

if(process.argv[1]&&path.resolve(process.argv[1])===script)await main();
