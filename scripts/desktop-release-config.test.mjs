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
    c => c.app.security.capabilities[0].remote.urls.push('http://127.0.0.1:49318/*'),
  ]) {
    const bad = structuredClone(colleagues);
    mutate(bad);
    assert.throws(() => desktopReleaseIdentity('public', bad, catalog));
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
