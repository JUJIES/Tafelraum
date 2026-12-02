import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile, spawn} from 'node:child_process';
import {once} from 'node:events';
import {copyFile, lstat, mkdir, mkdtemp, open, readFile, realpath, rm, symlink, utimes, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const run=promisify(execFile);
const repo=fileURLToPath(new URL('../',import.meta.url));
const appDir='prototypes/surface-shell-a-b';
const {profile}=JSON.parse(await readFile(path.join(repo,appDir,'distribution.json'),'utf8'));
const exists=file=>lstat(file).then(()=>true,error=>{if(error.code!=='ENOENT')throw error;return false;});

test('native Mac bundling bounds finished QA packages and preserves the other cache contents', {skip:process.platform!=='darwin'}, async t=>{
  const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'tafelraum-bundle-retention-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const write=async(file,bytes)=>{await mkdir(path.dirname(file),{recursive:true});await writeFile(file,bytes);};
  const app=path.join(root,appDir), native=path.join(app,'src-tauri');
  const cache=path.join(root,'local-data','native-release-cache-'+profile);
  const target=path.join(cache,'aarch64-apple-darwin/release');
  const bundles=path.join(target,'bundle/macos');
  const cli=path.join(repo,appDir,'node_modules/.bin/tauri');
  const env={...process.env,CARGO_TARGET_DIR:cache,CARGO_NET_OFFLINE:'true'};
  delete env.TAURI_CONFIG;
  await write(path.join(cache,'CACHEDIR.TAG'),'Signature: 8a477f597d28d172789f06886806bc55\n');
  await write(path.join(app,'distribution.json'),JSON.stringify({profile}));
  await write(path.join(native,'Cargo.toml'),'[package]\nname="bundle-smoke"\nversion="0.1.1"\nedition="2021"\n');
  await write(path.join(native,'src/main.rs'),'fn main() {}\n');
  await mkdir(target,{recursive:true});
  await copyFile('/usr/bin/true',path.join(target,'bundle-smoke'));
  await mkdir(path.join(root,'scripts'));
  for(const name of ['prune-native-cache-bundles.mjs','prune-build-artifacts.mjs','public-release-set.mjs']){
    await copyFile(path.join(repo,'scripts',name),path.join(root,'scripts',name));
  }
  await copyFile(path.join(repo,appDir,'src-tauri/tauri.macos.conf.json'),path.join(native,'tauri.macos.conf.json'));
  async function bundle(name){
    const config={productName:name,version:'0.1.1',identifier:'app.jujies.tafelraum.qa.synthetic',
      bundle:{active:true,targets:['app'],icon:[]}};
    await write(path.join(native,'tauri.conf.json'),JSON.stringify(config));
    await run(cli,['bundle','--target','aarch64-apple-darwin','--bundles','app','--no-sign','--ci'],{cwd:app,env});
    return path.join(bundles,name+'.app');
  }
  const mainName=profile==='public'?'Tafelraum Public':'Tafelraum';
  const main=await bundle(mainName);
  const old=await bundle('Tafelraum First QA');
  await run('tar',['-czf',old+'.tar.gz','-C',bundles,path.basename(old)]);
  await write(old+'.tar.gz.sig','fixture signature');
  const next=await bundle('Tafelraum Second QA');
  await utimes(old,1,1);
  const sentinels=['debug/deps/example','release/deps/example','aarch64-apple-darwin/release/deps/example',
    'aarch64-apple-darwin/release/desktop-resources/server/example'].map(rel=>path.join(cache,rel));
  for(const name of ['preview/node_modules/example','unterrichtsarchiv/archive.json','rollback/Tafelraum.app/example']){
    sentinels.push(path.join(root,name));
  }
  for(const file of sentinels)await write(file,'keep');
  const foreign=path.join(bundles,'Unrelated.app');
  await write(path.join(foreign,'example'),'keep');
  const linked=path.join(bundles,'Tafelraum Linked.app');
  await symlink(path.dirname(sentinels.at(-1)),linked,'dir');
  const hook=path.join(root,'scripts/prune-native-cache-bundles.mjs');
  const debugTarget=path.join(cache,'aarch64-apple-darwin/debug');
  await mkdir(debugTarget,{recursive:true});
  await copyFile('/usr/bin/true',path.join(debugTarget,'bundle-smoke'));
  await run(cli,['bundle','--debug','--target','aarch64-apple-darwin','--bundles','app','--no-sign','--ci'],{cwd:app,env});
  assert.ok(await exists(old));
  const processInOldApp=spawn('/bin/sleep',['60'],{cwd:old});
  try{
    await once(processInOldApp,'spawn');
    await run(process.execPath,[hook],{env});
    assert.ok(await exists(old));
  }finally{
    const closed=once(processInOldApp,'close');
    processInOldApp.kill();
    await closed;
  }
  const reader=await open(old+'.tar.gz','r');
  try{
    await run(process.execPath,[hook],{env});
    assert.ok(await exists(old));
    assert.ok(await exists(old+'.tar.gz.sig'));
  }finally{await reader.close();}
  const third=await bundle('Tafelraum Third QA');
  for(const file of [old,old+'.tar.gz',old+'.tar.gz.sig'])assert.equal(await exists(file),false);
  for(const file of [main,next,third,linked,foreign])assert.ok(await exists(file));
  for(const file of sentinels)assert.equal(await readFile(file,'utf8'),'keep');
  // A stale archive beside a new app cannot be assigned by basename alone.
  await run('tar',['-czf',next+'.tar.gz','-C',bundles,path.basename(main)]);
  await utimes(next,1,1);
  await run(process.execPath,[hook],{env});
  assert.ok(await exists(next));
  assert.ok(await exists(next+'.tar.gz'));
});
