import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {checkReferencePreviews, refreshReferencePreviews} from './reference-previews.mjs';

async function fixture(t) {
  const repository = await realpath(await mkdtemp(path.join(tmpdir(),'tafelraum-previews-')));
  t.after(()=>rm(repository,{recursive:true,force:true}));
  const root = path.join(repository,'docs/agent-references');
  const files = [];
  for (const id of ['sheet','quiz']) {
    await mkdir(path.join(root,id),{recursive:true});
    const manifest = {entry:'index.html',defaultViewport:{width:640,height:360}};
    if (id === 'sheet') manifest.print = {layout:'shared-pages'};
    const html = '<link rel="stylesheet" href="style.css"><div data-tafelraum-page>Test</div>';
    for (const [file,body] of Object.entries({'manifest.json':JSON.stringify(manifest),'index.html':html,'style.css':'div{background:blue}'})) {
      files.push(id+'/'+file);
      await writeFile(path.join(root,id,file),body);
    }
  }
  const inventory = path.join(root,'files.json');
  await writeFile(inventory,JSON.stringify(files.sort()));
  return {repository,root,inventory,check:()=>checkReferencePreviews(repository),
    refresh:options=>refreshReferencePreviews(repository,options)};
}

test('curated packages get portable receipts and refresh only the affected preview',async t=>{
  const {repository,root,inventory,check,refresh} = await fixture(t);
  const png = path.join(root,'previews/sheet.png');
  const receipt = path.join(repository,'docs/agent-kit/reference-previews.json');
  await assert.rejects(check(),/Stale preview inventory/);
  const generated = await refresh();
  assert.equal(generated.updated.length,2);
  assert.equal(generated.changed.length,2);
  assert.ok(JSON.parse(await readFile(inventory)).includes('previews/quiz.png'));
  assert.ok(!(await readFile(receipt,'utf8')).includes(repository));
  await check();
  assert.deepEqual((await refresh()).updated,[]);
  const before = await readFile(png);
  await writeFile(path.join(root,'sheet/style.css'),'div{background:red}');
  await assert.rejects(check(),/sheet.png/);
  assert.deepEqual(await readFile(png),before);
  const one = ['docs/agent-references/previews/sheet.png'];
  assert.deepEqual(await refresh(),{count:2,updated:one,changed:one});
  const after = await readFile(png);
  assert.notDeepEqual(after,before);
  for (const damage of [()=>writeFile(png,'corrupt'),()=>rm(png)]) {
    await damage();
    await assert.rejects(check(),/sheet.png/);
    assert.deepEqual((await refresh()).changed,one);
    assert.deepEqual(await readFile(png),after);
  }
  const audit = await refresh({force:true});
  assert.equal(audit.updated.length,2);
  assert.deepEqual(audit.changed,[]);
  await check();
});

test('missing assets cannot publish partial previews or new receipts',async t=>{
  const {repository,root,refresh} = await fixture(t);
  await writeFile(path.join(root,'sheet/index.html'),'<img data-tafelraum-page src="missing.png">');
  await assert.rejects(refresh(),/missing.png/);
  await assert.rejects(readFile(path.join(root,'previews/quiz.png')),{code:'ENOENT'});
  await assert.rejects(readFile(path.join(repository,'docs/agent-kit/reference-previews.json')),{code:'ENOENT'});
});

test('a linked preview directory cannot redirect writes',async t=>{
  const {repository,root,refresh} = await fixture(t);
  await symlink(repository,path.join(root,'previews'),process.platform==='win32'?'junction':'dir');
  await assert.rejects(refresh(),/Unsafe preview directory/);
  await assert.rejects(readFile(path.join(repository,'sheet.png')),{code:'ENOENT'});
});
