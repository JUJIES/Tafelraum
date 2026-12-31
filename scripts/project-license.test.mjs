import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,cp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {checkProjectLicense} from './check-project-license.mjs';

async function fixture(t) {
 const root=await mkdtemp(path.join(tmpdir(),'tafelraum-project-license-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const file=async(name,body)=>{
  const target=path.join(root,name);await mkdir(path.dirname(target),{recursive:true});
  await writeFile(target,typeof body==='string'?body:JSON.stringify(body));
 };
 const app='prototypes/surface-shell-a-b',publicRoot=app+'/public/licenses/tafelraum';
 const license=await readFile(new URL('../LICENSE',import.meta.url),'utf8');
 await file('LICENSE',license);await file(publicRoot+'/LICENSE',license);
 for(const project of [app,'services/mobile-capture','shared/live-canvas']) await file(project+'/package.json',{license:'GPL-3.0-or-later'});
 await file(app+'/src-tauri/Cargo.toml','[package]\nlicense = "GPL-3.0-or-later"\n');
 await file(app+'/package-lock.json',{packages:{'':{license:'GPL-3.0-or-later'}}});
 await file('assets/icon.svg','synthetic icon');
 const digest=text=>createHash('sha256').update(text).digest('hex');
 await file(publicRoot+'/provenance.json',{schemaVersion:1,licenseName:'GPL-3.0-or-later',licensor:'JUJIES',
  license:{source:'LICENSE',file:'LICENSE',sha256:digest(license)},
  assets:[{source:'assets/icon.svg',sha256:digest('synthetic icon'),provenance:'owner-attested-imagegen'}]});
 await cp(path.join(root,app,'public'),path.join(root,app,'dist'),{recursive:true});
 return {root,file,app,publicRoot};
}

test('GNU GPL v3 text reaches the app build and changed root text invalidates its evidence',async t=>{
 const f=await fixture(t);
 assert.equal((await checkProjectLicense(f.root)).assets,1);
 assert.equal((await checkProjectLicense(f.root,{built:'app'})).built,'app');
 await f.file('LICENSE','MIT only');
 await assert.rejects(checkProjectLicense(f.root),/Project license evidence changed/);
});

test('missing distributed conditions and plain-MIT package metadata cannot silently pass',async t=>{
 const f=await fixture(t);
 await rm(path.join(f.root,f.app,'dist/licenses/tafelraum/LICENSE'));
 await assert.rejects(checkProjectLicense(f.root,{built:'app'}),{code:'ENOENT'});
 await f.file('services/mobile-capture/package.json',{license:'MIT'});
 await assert.rejects(checkProjectLicense(f.root),/Misleading project license metadata/);
});

test('a replaced project asset cannot keep the previous provenance record',async t=>{
 const f=await fixture(t);
 await f.file('assets/icon.svg','unreviewed replacement');
 await assert.rejects(checkProjectLicense(f.root),/Project asset changed/);
});

test('matching copies and manifest cannot pass with extra restrictions',async t=>{
 const f=await fixture(t);
 const text='Synthetic replacement with a sales restriction';
 const manifest=JSON.parse(await readFile(path.join(f.root,f.publicRoot,'provenance.json'),'utf8'));
 manifest.license.sha256=createHash('sha256').update(text).digest('hex');
 await f.file('LICENSE',text);
 await f.file(f.publicRoot+'/LICENSE',text);
 await f.file(f.publicRoot+'/provenance.json',manifest);
 await assert.rejects(checkProjectLicense(f.root),/unmodified GNU GPL/);
});

test('native, shared and locked packages must retain the later-version option',async t=>{
 const f=await fixture(t);
 for(const [name,body] of [
  ['shared/live-canvas/package.json',{license:'GPL-3.0-only'}],
  [f.app+'/package-lock.json',{packages:{'':{license:'GPL-3.0-only'}}}],
  [f.app+'/src-tauri/Cargo.toml','[package]\nlicense = "GPL-3.0-only"\n'],
 ]){
  const original=await readFile(path.join(f.root,name),'utf8');
  await f.file(name,body);
  await assert.rejects(checkProjectLicense(f.root),/license/);
  await f.file(name,original);
 }
});
