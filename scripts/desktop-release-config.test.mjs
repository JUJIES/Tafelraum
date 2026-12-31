import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {desktopReleaseIdentity,readDesktopRelease} from './desktop-release-config.mjs';
const catalog = JSON.parse(await readFile(new URL('../prototypes/surface-shell-a-b/distribution/desktop-channels.json',import.meta.url),'utf8'));
const config = profile => ({identifier:catalog[profile].identifier,version:'1.2.3',bundle:{createUpdaterArtifacts:true},plugins:{updater:{endpoints:[catalog[profile].endpoint],pubkey:catalog[profile].publicKey}}});
test('manual builds and two official channels retain distinct identities and ports',()=>{
 for(const profile of ['personal','public']) {
  const c=config(profile);
  assert.equal(desktopReleaseIdentity(profile,c,catalog).channel,catalog[profile].channel);
  delete c.plugins.updater;c.bundle.createUpdaterArtifacts=false;
  assert.equal(desktopReleaseIdentity(profile,c,catalog).channel,'manual');
 }
 assert.notEqual(catalog.personal.identifier,catalog.public.identifier);
 assert.notEqual(catalog.personal.port,catalog.public.port);
 assert.notEqual(catalog.personal.publicKey,catalog.public.publicKey);
});
test('cross-channel endpoints, keys, app identities and incomplete official builds fail closed',()=>{
 for(const profile of ['personal','public']) {
  const other=profile==='personal'?'public':'personal';
  for(const field of ['endpoint','publicKey','identifier']) {
   const c=config(profile);
   if(field==='endpoint')c.plugins.updater.endpoints=[catalog[other].endpoint];
   if(field==='publicKey')c.plugins.updater.pubkey=catalog[other].publicKey;
   if(field==='identifier')c.identifier=catalog[other].identifier;
   assert.throws(()=>desktopReleaseIdentity(profile,c,catalog));
  }
  const c=config(profile);c.bundle.createUpdaterArtifacts=false;
  assert.throws(()=>desktopReleaseIdentity(profile,c,catalog));
 }
});

const root = fileURLToPath(new URL('../', import.meta.url));
const readConfig = async name => JSON.parse(await readFile(
  new URL('../prototypes/surface-shell-a-b/src-tauri/' + name, import.meta.url), 'utf8'));
const colleagues = await readConfig('tauri.colleagues-release.conf.json');

test('shared source selects the existing colleagues Mac delivery only by explicit override', async () => {
  const manual = await readDesktopRelease(root, null);
  const official = await readDesktopRelease(root, await readConfig('tauri.public-release.conf.json'));
  assert.equal(manual.channel, 'manual');
  assert.equal(official.channel, 'public');
  assert.equal(manual.port, 49318);
  assert.equal(official.port, 49318);
  const policy = JSON.parse(await readFile(new URL('./downloads/release-policy.json',import.meta.url)));
  assert.equal(official.endpoint, 'https://github.com/JUJIES/Tafelraum/releases/latest/download/latest-mac.json');
  assert.equal(policy.channels.public.updaterManifest, official.endpoint);
  const legacy = config('public');
  legacy.plugins.updater.endpoints = [official.endpoint.replace('latest-mac.json','latest.json')];
  assert.throws(() => desktopReleaseIdentity('public',legacy,catalog), /endpoint/);
  const delivery = desktopReleaseIdentity('public', {...colleagues,version:manual.version}, catalog);
  assert.deepEqual(delivery, {...desktopReleaseIdentity('personal', config('personal'), catalog),
    profile:'public', version:manual.version});
  assert.equal(delivery.identifier, 'app.jujies.tafelraum');
  assert.equal(delivery.channel, 'colleagues');
  assert.equal(delivery.port, 49317);
  assert.equal(delivery.endpoint, 'https://updates.jujies.app/tafelraum/latest.json');
  if (process.platform === 'darwin') {
    assert.deepEqual(await readDesktopRelease(root, JSON.stringify(colleagues)), delivery);
  } else {
    await assert.rejects(readDesktopRelease(root, colleagues), /macOS/);
  }
  const regular = await readConfig('capabilities/default.json');
  const [cap] = colleagues.app.security.capabilities;
  assert.deepEqual(cap.permissions, regular.permissions);
  assert.deepEqual(cap.windows, regular.windows);
  assert.deepEqual(cap.remote.urls, ['http://127.0.0.1:49317/*']);
  assert.ok(!regular.remote.urls.includes(cap.remote.urls[0]));
});

test('colleagues rejects mixed identity, updater, bundle and QA settings', () => {
  for (const mutate of [
    c => c.identifier = catalog.public.identifier,
    c => c.productName = 'Tafelraum Public',
    c => c.bundle.active = false,
    c => c.bundle.targets = ['nsis'],
    c => c.bundle.createUpdaterArtifacts = false,
    c => delete c.plugins.updater,
    c => c.plugins.updater.endpoints = [catalog.public.endpoint],
    c => c.plugins.updater.pubkey = catalog.public.publicKey,
    c => c.plugins['tafelraum-qa'] = {platform:'macos',port:49321},
    c => delete c.app.security.capabilities,
    c => c.app.security.capabilities.push('default'),
    c => c.app.security.capabilities.pop(),
    c => c.app.security.capabilities[1].windows.push('room-canvas'),
    c => c.app.security.capabilities[1].remote.urls.push('http://127.0.0.1:49318/*'),
    c => c.app.security.capabilities[1].local = true,
    c => c.app.security.capabilities[1].permissions.push('core:default'),
    c => c.app.security.capabilities[1].platforms.push('windows'),
    c => c.app.security.capabilities[0].remote.urls.push('http://127.0.0.1:49318/*'),
  ]) {
    const bad = structuredClone(colleagues);
    mutate(bad);
    assert.throws(() => desktopReleaseIdentity('public', bad, catalog));
  }
});

test('only the explicit personal Mac override keeps the colleagues identity without updates', async () => {
  const personal = structuredClone(colleagues);
  personal.plugins.updater = null;
  personal.plugins['tafelraum-personal'] = {updates:false};
  personal.bundle.createUpdaterArtifacts = false;
  const release = desktopReleaseIdentity('public', personal, catalog, {platform:'darwin'});
  const {endpoint, publicKey, ...identity} = desktopReleaseIdentity('public', colleagues, catalog);
  assert.deepEqual(release, {...identity,updatesEnabled:false});
  for (const mutate of [
    c => delete c.plugins['tafelraum-personal'],
    c => c.plugins['tafelraum-personal'].updates = true,
    c => c.plugins.updater = colleagues.plugins.updater,
    c => c.plugins['tafelraum-qa'] = {platform:'macos',port:49321},
    c => c.bundle.createUpdaterArtifacts = true,
    c => c.app.security.capabilities.pop(),
  ]) {
    const mixed = structuredClone(personal);
    mutate(mixed);
    assert.throws(() => desktopReleaseIdentity('public', mixed, catalog, {platform:'darwin'}));
  }
  assert.throws(() => desktopReleaseIdentity('personal', personal, catalog, {platform:'darwin'}));
  assert.throws(() => desktopReleaseIdentity('public', personal, catalog, {platform:'win32'}));
  for (const target of ['public-release','macos-qa','windows-qa','windows-installer-qa','windows-update-qa']) {
    const config = await readConfig('tauri.'+target+'.conf.json');
    config.plugins = {...config.plugins, 'tafelraum-personal':{updates:false}};
    assert.throws(() => desktopReleaseIdentity('public', config, catalog), /Personal delivery requires/);
  }
  if (process.platform === 'darwin') {
    const manual = await readDesktopRelease(root, null);
    assert.deepEqual(await readDesktopRelease(root, JSON.stringify(personal)), {...release,version:manual.version});
  }
});

test('QA and colleagues can never grant access to each other’s origins', async () => {
  for (const target of ['macos-qa','windows-qa','windows-installer-qa','windows-update-qa']) {
    const qa = await readConfig('tauri.' + target + '.conf.json');
    const other = structuredClone(colleagues);
    [qa.app,other.app] = [other.app,qa.app];
    for (const bad of [qa,other]) {
      assert.throws(() => desktopReleaseIdentity('public', bad, catalog), /origin/);
    }
  }
});

test('real Public, colleagues and QA capabilities preserve their window and permission contracts', async () => {
  const base = await readConfig('tauri.conf.json');
  const publicRelease = await readConfig('tauri.public-release.conf.json');
  const windows = await readConfig('tauri.windows.conf.json');
  const regular = { ...base, ...windows };
  const official = { ...regular, ...publicRelease, bundle: { ...regular.bundle, ...publicRelease.bundle } };
  const cases = [
    ['manual', regular, 'win32'],
    ['public', official, 'win32'],
    ['colleagues', colleagues],
    ['qa-macos', await readConfig('tauri.macos-qa.conf.json')],
    ['qa', await readConfig('tauri.windows-qa.conf.json')],
    ['qa-installer', await readConfig('tauri.windows-installer-qa.conf.json')],
    ['qa-update', await readConfig('tauri.windows-update-qa.conf.json')],
  ];
  for (const [channel, config, platform] of cases) {
    const options = {platform};
    assert.equal(desktopReleaseIdentity('public', config, catalog, options).channel, channel);
    for (const [mutate, error] of [
      [cap => cap.windows = ['elsewhere'], /windows/],
      [cap => cap.windows = ['main'], /windows/],
      [cap => cap.windows.push('*'), /windows/],
      [cap => cap.webviews = ['*'], /webview/],
      [cap => cap.local = false, /local app/],
      [cap => cap.platforms = [], /target platform/],
      [cap => delete cap.permissions, /permissions/],
      [cap => cap.permissions = [], /permissions/],
      [cap => cap.permissions.pop(), /permissions/],
      [cap => cap.permissions.push('core:window:allow-close'), /permissions/],
      [cap => cap.permissions[0] = cap.permissions[1], /permissions/],
      [cap => cap.permissions[0] = {identifier:cap.permissions[0], allow:[]}, /permissions/],
    ]) {
      const bad = structuredClone(config);
      mutate(bad.app.security.capabilities[0]);
      assert.throws(() => desktopReleaseIdentity('public', bad, catalog, options), error, channel);
    }
    const reordered = structuredClone(config);
    reordered.app.security.capabilities[0].windows.reverse();
    reordered.app.security.capabilities[0].permissions.reverse();
    assert.equal(desktopReleaseIdentity('public', reordered, catalog, options).channel, channel);
  }

  // The Mac default is file-backed. On Windows an empty list would load
  // that same file and grant the development origin in the desktop build.
  assert.equal(desktopReleaseIdentity('public', base, catalog, {platform:'darwin'}).channel, 'manual');
  assert.throws(() => desktopReleaseIdentity('public', base, catalog, {platform:'win32'}), /isolated/);
  const macQa = await readConfig('tauri.macos-qa.conf.json');
  const windowsUpdateQa = await readConfig('tauri.windows-update-qa.conf.json');
  macQa.app.security.capabilities = windowsUpdateQa.app.security.capabilities;
  await assert.rejects(readDesktopRelease(root, macQa), /permissions/);
});

test('feedback is restricted to the teacher window on each delivery origin', async () => {
  const permission = 'allow-open-feedback-email';
  const base = await readConfig('capabilities/default.json');
  assert.ok(!base.permissions.includes(permission));
  const feedback = await readConfig('capabilities/teacher-feedback.json');
  assert.deepEqual(feedback, {
    identifier:'teacher-feedback', windows:['main'], local:false,
    remote:{urls:['http://127.0.0.1:49318/*','http://127.0.0.1:5173/*']}, permissions:[permission],
  });
  for (const name of ['colleagues-release', 'macos-development', 'macos-qa', 'lesson-chat-qa',
    'windows', 'windows-qa', 'windows-installer-qa', 'windows-update-qa']) {
    const patch = await readConfig(`tauri.${name}.conf.json`);
    const value = name === 'windows' ? {...await readConfig('tauri.conf.json'), ...patch} : patch;
    const platform = name.startsWith('windows') ? 'win32' : 'darwin';
    const validate = config => desktopReleaseIdentity('public', config, catalog, {platform});
    validate(value);
    const caps = value.app.security.capabilities;
    assert.deepEqual(caps.filter(cap => cap.permissions.includes(permission)).map(cap => cap.windows), [['main']], name);
    for (const mutate of [
      cap => cap.windows.push('room-canvas'),
      cap => cap.webviews = ['*'],
      cap => cap.local = true,
      cap => cap.remote.urls.push('http://127.0.0.1:9999/*'),
      cap => cap.permissions = [],
      cap => cap.permissions.push('core:default'),
    ]) {
      const bad = structuredClone(value);
      mutate(bad.app.security.capabilities.at(-1));
      assert.throws(() => validate(bad), /feedback/, name);
    }
    const shared = structuredClone(value);
    shared.app.security.capabilities[0].permissions.push(permission);
    assert.throws(() => validate(shared), /permissions/, name);
  }
});

test('the Mac Keychain command only belongs to the main window on its own channel',async()=>{
  for(const [cap,port] of [[await readConfig('capabilities/teacher-ai.json'),49318],[colleagues.app.security.capabilities[1],49317]]){
    assert.deepEqual(cap.windows,['main']);
    assert.deepEqual(cap.permissions,['allow-manage-ai-connection', 'allow-save-chat-audio', 'allow-capture-teacher-canvas']);
    assert.deepEqual(cap.remote.urls,[`http://127.0.0.1:${port}/*`]);
    assert.deepEqual(cap.platforms,['macOS']);
    assert.equal(cap.local,false);
  }
  for(const name of ['capabilities/default.json','tauri.windows.conf.json','tauri.macos-qa.conf.json',
    'tauri.windows-qa.conf.json','tauri.windows-installer-qa.conf.json','tauri.windows-update-qa.conf.json']){
    assert.doesNotMatch(JSON.stringify(await readConfig(name)),/allow-manage-ai-connection/);
  }
});

test('the optional local app is restricted to the official Mac teacher origin',async()=>{
  assert.deepEqual(await readConfig('capabilities/desktop-app.json'),{
    identifier:'desktop-app', windows:['main'],local:false,platforms:['macOS'],
    remote:{urls:[`http://127.0.0.1:${catalog.public.port}/*`]},permissions:['allow-read-approved-app'],
  });
  assert.doesNotMatch(JSON.stringify(colleagues),/allow-read-approved-app/);
});

test('Mac development has an isolated teacher origin and cannot inherit an updater or QA rights', async () => {
  const local = await readConfig('tauri.macos-development.conf.json');
  const select = value => desktopReleaseIdentity('public', value, catalog, {platform:'darwin'});
  const release = select(local);
  assert.equal(release.channel, 'development');
  assert.equal(release.identifier, 'app.jujies.tafelraum.public.development');
  assert.equal(release.port, 49326);
  assert.equal(release.updatesEnabled, false);
  assert.equal(release.endpoint, undefined);
  assert.throws(() => desktopReleaseIdentity('public', local, catalog, {platform:'win32'}));
  assert.throws(() => desktopReleaseIdentity('personal', local, catalog, {platform:'darwin'}));
  for (const change of [
    c => c.identifier = catalog.public.identifier,
    c => c.identifier = catalog.personal.identifier,
    c => c.plugins.updater = colleagues.plugins.updater,
    c => c.plugins['tafelraum-qa'] = {platform:'macos', port:49321},
    c => c.plugins['tafelraum-development'].port = 49318,
    c => c.bundle.createUpdaterArtifacts = true,
    c => c.app.security.capabilities = [],
    c => c.app.security.capabilities[0].remote.urls.push('http://127.0.0.1:49318/*'),
    c => c.app.security.capabilities[1].windows.push('room-canvas'),
    c => c.app.security.capabilities[1].remote.urls = ['http://127.0.0.1:49317/*'],
    c => c.app.security.capabilities[1].local = true,
  ]) {
    const changed = structuredClone(local);
    change(changed);
    assert.throws(() => select(changed));
  }
  if (process.platform === 'darwin') {
    const {version} = await readDesktopRelease(root, null);
    assert.deepEqual(await readDesktopRelease(root, local), {...release, version});
  }
});
