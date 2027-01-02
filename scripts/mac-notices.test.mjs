import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, mkdir, writeFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {collectMacNotices} from './mac-notices/collect.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'mac-notices-'));
  const app = path.join(root, "prototypes", "surface-shell-a-b");
  t.after(() => rm(root,{recursive:true,force:true}));
  const resources = path.join(app,'stage');
  await mkdir(path.join(resources, 'runtime/licenses'), {recursive:true});
  async function file(relative, data) {
    const target = path.join(app,relative);
    await mkdir(path.dirname(target), {recursive:true});
    await writeFile(target, typeof data === 'string' ? data : JSON.stringify(data));
  }
  const modules = 'stage/experiments/agent-integration/runtime/node_modules';
  const chat = {name:'chat',version:'1',license:'MIT'};
  const nested = {name:'nested',version:'2',license:'ISC'};
  await file('package-lock.json',{packages:{'':{}, 'node_modules/chat':{...chat,dev:true},
    'node_modules/chat/node_modules/nested':nested, 'node_modules/absent':{optional:true}}});
  for (const dir of ['node_modules', modules]) {
    await file(dir + '/chat/package.json',chat);
    await file(dir + '/chat/LICENSE.md','Original\nAdditional rights holder\n');
    await file(dir + '/chat/ThirdPartyNotices.txt','Embedded notice');
  }
  await file('node_modules/chat/node_modules/nested/package.json',nested);
  await file('node_modules/chat/node_modules/nested/license','Nested');
  const source = 'registry+https://github.com/rust-lang/crates.io-index';
  const archive = 'registry/cache/fixture/shared-1.crate';
  await file(archive,'original archive');
  await file('src-tauri/Cargo.lock','[[package]]\nname = "shared"\nversion = "1"\nsource = "' + source +
    '"\nchecksum = "' + hash('original archive') + '"\n');
  const packages = [];
  for (const name of ['app','builder','shared','macro','dev']) {
    const dir = 'registry/src/fixture/' + name + '-1';
    await file(dir + '/LICENSE',name + ' licence');
    packages.push({id:name,name,source,version:'1',license:name === 'shared' ? 'MPL-2.0' : 'MIT',
      manifest_path:path.join(app,dir,'Cargo.toml'),targets:[{kind:[name === 'macro' ? 'proc-macro' : 'lib']}]});
  }
  const dep = (pkg,kind=null) => ({pkg,dep_kinds:[{kind}]});
  const metadata = {packages,resolve:{root:'app',nodes:[
    {id:'app',deps:[dep('builder','build'),dep('shared'),dep('macro'),dep('dev','dev')]},
    {id:'builder',deps:[dep('shared')]}, {id:'shared',deps:[]}, {id:'macro',deps:[]}, {id:'dev',deps:[]},
  ]}};
  return {app,file,modules,archive,metadata,run:() => collectMacNotices(app,resources,metadata),
    read:file => readFile(path.join(resources,'runtime/licenses/dependencies',file),'utf8')};
}

test('Mac inventory preserves complete texts, nested packages, chat copies, build paths and exact MPL source', async t => {
  const f = await fixture(t);
  await f.run();
  const notices = await f.read('NOTICES.txt');
  const inventory = JSON.parse(await f.read('inventory.json'));
  assert.equal(inventory.noticesSha256,hash(notices));
  assert(!JSON.stringify(inventory).includes(f.app));
  assert.match(notices,/Original\nAdditional rights holder/);
  assert.match(notices,/Embedded notice/);
  const rows = Object.fromEntries(inventory.packages.map(row => [row.name,row]));
  assert.deepEqual(Object.keys(rows).sort(),['builder','chat','macro','nested','shared']);
  assert(rows.chat.chatRuntime && rows.chat.development);
  assert.deepEqual(rows.builder.roles,['build']);
  assert.deepEqual(rows.macro.roles,['build']);
  assert.deepEqual(rows.shared.roles,['build','runtime']);
  assert.equal(await f.read(rows.shared.source),'original archive');
  assert(notices.includes(rows.shared.source));
  await assert.rejects(f.run(),{code:'EEXIST'});
});

test('missing transitive notice fails even with a declared licence', async t => {
  const f = await fixture(t);
  await rm(path.join(f.app,'node_modules/chat/node_modules/nested/license'));
  await f.file('node_modules/chat/node_modules/nested/NOTICE','Attribution only');
  await f.file('node_modules/chat/node_modules/nested/vendor/LICENSE','Vendor only');
  await assert.rejects(f.run(),/missing licence or notice for npm nested/);
});
test('a different installed version fails', async t => {
  const f = await fixture(t);
  await f.file('node_modules/chat/package.json',{name:'chat',version:'2'});
  await assert.rejects(f.run(),/changed npm package/);
});
test('changed chat notices are detected', async t => {
  const f = await fixture(t);
  await f.file(f.modules + '/chat/LICENSE.md','Different');
  await assert.rejects(f.run(),/Changed chat notices/);
});
test('a changed MPL source archive fails the lock checksum', async t => {
  const f = await fixture(t);
  await f.file(f.archive,'changed');
  await assert.rejects(f.run(),/differs from Cargo.lock/);
});

test('the in-tree backup crate includes the project licence and rejects a different manifest', async t => {
  for (const local of [true,false]) {
    const f = await fixture(t);
    await f.file('../../LICENSE','Project licence');
    const pkg = f.metadata.packages.find(p => p.name === 'builder');
    Object.assign(pkg, {name:'archive-container', source:null, license:null, license_file:'../../../../../LICENSE'});
    if (local) pkg.manifest_path = path.join(f.app,'src-tauri/src/archive-container/Cargo.toml');
    if (!local) {
      await assert.rejects(f.run(),assert.AssertionError);
      continue;
    }
    await f.run();
    const inventory = JSON.parse(await f.read('inventory.json'));
    const row = inventory.packages.find(p => p.name === 'archive-container');
    assert.equal(row.license,'GPL-3.0-or-later');
    assert.deepEqual(row.documents,[{file:'LICENSE',sha256:hash('Project licence')}]);
  }
});
