// Product profile and desktop delivery are independent; official channels are fixed.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import teacherFeedback from '../prototypes/surface-shell-a-b/src-tauri/capabilities/teacher-feedback.json' with {type:'json'};
import teacherAi from '../prototypes/surface-shell-a-b/src-tauri/capabilities/teacher-ai.json' with {type:'json'};
import defaultCapability from '../prototypes/surface-shell-a-b/src-tauri/capabilities/default.json' with {type:'json'};

function checkFeedback(capability, urls, identifier) {
  assert.deepEqual(capability, {
    identifier, windows: ['main'], local: false, remote: {urls}, permissions: ['allow-open-feedback-email'],
  }, 'Invalid teacher feedback capability or origin');
}

function checkTeacherAi(capability, port) {
  assert.deepEqual(capability, {
    identifier:port === 49317 ? 'teacher-ai-colleagues' : port === 49326 ? 'teacher-ai-development' : 'teacher-ai',
    windows:['main'],local:false,platforms:['macOS'],
    remote:{urls:[`http://127.0.0.1:${port}/*`]},
    permissions:['allow-manage-ai-connection', 'allow-save-chat-audio', 'allow-capture-teacher-canvas'],
  }, 'Invalid teacher Keychain capability or origin');
}

function assertExactEntries(actual, expected, message) {
  assert.ok(Array.isArray(actual) && actual.length === expected.length &&
    expected.every(entry => actual.includes(entry)), message);
}

export function desktopReleaseIdentity(profile, config, catalog, {platform} = {}) {
  const release = selectDelivery(profile, config, catalog, platform);
  assert.ok(!defaultCapability.permissions.includes('allow-open-feedback-email'), 'Room cannot open feedback');
  const capabilities = config.app?.security?.capabilities ?? [];
  // Public Mac and legacy personal builds use their checked-in default capability.
  // Tauri uses all capability files when the configured list is empty.
  const aiOverride = ['colleagues', 'development'].includes(release.channel);
  const requiresOverride = release.channel.startsWith('qa') ||
    (profile === 'public' && (aiOverride || platform === 'win32'));
  if (!requiresOverride && Array.isArray(capabilities) && capabilities.length === 0) {
    checkTeacherAi(teacherAi, catalog.public.port);
    checkFeedback(teacherFeedback, [`http://127.0.0.1:${catalog.public.port}/*`, 'http://127.0.0.1:5173/*'], 'teacher-feedback');
    return release;
  }

  assert.ok(Array.isArray(capabilities) && capabilities.length === (aiOverride ? 3 : 2),
    'Expected isolated desktop capabilities for the selected origin');
  if (aiOverride) checkTeacherAi(capabilities[1], release.port);
  const [capability] = capabilities;
  const ports = release.chatgptPort === undefined ? [release.port] : [release.port, release.chatgptPort];
  assert.deepEqual(capability?.remote?.urls, ports.map(port => `http://127.0.0.1:${port}/*`),
    'Desktop capability belongs to another origin');
  assertExactEntries(capability.windows, defaultCapability.windows,
    'Desktop capability does not match the main and Room Canvas windows');
  assert.deepEqual(capability.webviews === undefined ? [] : capability.webviews, [],
    'Desktop capability must not grant access by webview label');
  assert.ok(capability.local === undefined || capability.local === true,
    'Desktop capability must allow the local app');
  assert.ok(capability.platforms == null, 'Desktop capability must apply on its target platform');

  // Windows omits display selection and transition in both regular and QA builds.
  const windows = ['qa', 'qa-installer', 'qa-update'].includes(release.channel) ||
    (platform === 'win32' && ['manual', 'public'].includes(release.channel));
  const permissions = windows
    ? defaultCapability.permissions.filter(permission => ![
      'allow-restore-pan-cursor', 'allow-room-display-inventory', 'allow-room-display-transition', 'allow-share-lesson-package', 'allow-archive-backup', 'allow-manage-archives',
    ].includes(permission))
    : defaultCapability.permissions;
  assertExactEntries(capability.permissions, permissions,
    'Desktop capability permissions do not match its channel');
  checkFeedback(capabilities.at(-1), capability.remote.urls, 'teacher-feedback-channel');
  return release;
}

function selectDelivery(profile, config, catalog, platform) {
  const colleagues = profile === 'public' && config.identifier === catalog.personal.identifier;
  const personal = config.plugins?.['tafelraum-personal'] != null;
  const updater = config.plugins?.updater;
  if (personal) {
    assert.deepEqual(config.plugins['tafelraum-personal'], {updates:false});
    assert.ok(colleagues && (platform === undefined || platform === 'darwin'),
      'Personal delivery requires the existing shared Mac identity');
    assert.ok(updater == null, 'Personal delivery must omit the updater');
    assert.equal(config.bundle.createUpdaterArtifacts, false, 'Personal delivery must omit update artifacts');
  }
  if (config.identifier === 'app.jujies.tafelraum.public.development') {
    assert.equal(profile, 'public');
    assert.ok(platform === undefined || platform === 'darwin');
    assert.deepEqual(config.plugins, {'tafelraum-development': {platform:'macos', port:49326}});
    assert.equal(config.productName, 'Tafelraum Development');
    assert.equal(config.mainBinaryName, 'Tafelraum-Development');
    assert.equal(config.bundle.active, true);
    assert.deepEqual(config.bundle.targets, ['app']);
    assert.equal(config.bundle.createUpdaterArtifacts, false);
    return {schemaVersion:1,profile,channel:'development',identifier:config.identifier,port:49326,
      version:config.version,updatesEnabled:false};
  }
  assert.ok(config.plugins?.['tafelraum-development'] == null, 'Development metadata requires development identity');
  if (config.identifier === 'app.jujies.tafelraum.public.qa.windows.update') {
    assert.equal(profile, 'public');
    assert.deepEqual(config.plugins?.['tafelraum-qa'], {platform:'windows',port:49321,package:'nsis',update:'loopback'});
    const updater = config.plugins?.updater;
    assert.deepEqual(updater?.endpoints, ['http://127.0.0.1:49322/latest.json']);
    assert.equal(updater.dangerousInsecureTransportProtocol, true);
    assert.equal(updater.windows?.installMode, 'passive');
    assert.ok(typeof updater.pubkey === 'string' && updater.pubkey.length > 100);
    assert.ok(!Object.values(catalog).some(lane => lane.publicKey === updater.pubkey), 'Local QA requires a disposable key');
    assert.equal(config.bundle.active, true);
    assert.deepEqual(config.bundle.targets, ['nsis']);
    assert.equal(config.bundle.createUpdaterArtifacts, true);
    assert.equal(config.bundle.windows?.nsis?.installMode, 'currentUser');
    assert.equal(config.bundle.windows?.nsis?.installerHooks, 'windows/installer-qa-hooks.nsh');
    assert.equal(config.mainBinaryName, 'Tafelraum-Update-QA');
    return {schemaVersion:1,profile,channel:'qa-update',identifier:config.identifier,port:49321,version:config.version};
  }
  if (config.identifier === 'app.jujies.tafelraum.qa.lessonchat') {
    assert.equal(profile, 'public');
    assert.ok(platform === undefined || platform === 'darwin');
    assert.deepEqual(config.plugins?.['tafelraum-qa'], {platform:'macos',port:49324,chatgptPort:49325,experiment:'lesson-chat'});
    assert.ok(config.plugins?.updater == null);
    assert.equal(config.bundle.active, true);
    assert.equal(config.bundle.createUpdaterArtifacts, false);
    assert.deepEqual(config.bundle.targets, ['app']);
    assert.equal(config.mainBinaryName, 'Tafelraum-Stundenchat-Test');
    return {schemaVersion:1,profile,channel:'qa-lesson-chat',identifier:config.identifier,port:49324,chatgptPort:49325,version:config.version};
  }
  if(config.identifier==='app.jujies.tafelraum.public.qa.macos'){
    assert.equal(profile,'public');
    assert.deepEqual(config.plugins?.['tafelraum-qa'],{platform:'macos',port:49321});
    assert.ok(!config.plugins?.updater);
    assert.equal(config.bundle.active,true);
    assert.equal(config.bundle.createUpdaterArtifacts,false);
    assert.deepEqual(config.bundle.targets,['app']);
    return {schemaVersion:1,profile,channel:'qa-macos',identifier:config.identifier,port:49321,version:config.version};
  }
  if (config.identifier === 'app.jujies.tafelraum.public.qa.windows.installer') {
    assert.equal(profile, 'public');
    assert.deepEqual(config.plugins?.['tafelraum-qa'], {platform:'windows', port:49320, package:'nsis'});
    assert.ok(!config.plugins?.updater, 'Installer QA must not configure an updater');
    assert.equal(config.bundle.active, true);
    assert.deepEqual(config.bundle.targets, ['nsis']);
    assert.equal(config.bundle.createUpdaterArtifacts, false);
    assert.equal(config.bundle.windows?.nsis?.installMode, 'currentUser');
    assert.equal(config.bundle.windows?.nsis?.installerHooks, 'windows/installer-qa-hooks.nsh');
    assert.equal(config.mainBinaryName, 'Tafelraum-Installer-QA');
    return {schemaVersion:1, profile, channel:'qa-installer', identifier:config.identifier, port:49320, version:config.version};
  }
  if (config.identifier === 'app.jujies.tafelraum.public.qa.windows') {
    assert.equal(profile, 'public', 'QA requires public source');
    assert.deepEqual(config.plugins?.['tafelraum-qa'], {platform:'windows', port:49319}, 'Invalid QA isolation');
    assert.ok(!config.plugins?.updater, 'QA must not configure an updater');
    assert.equal(config.bundle.createUpdaterArtifacts, false);
    assert.equal(config.bundle.active, false, 'QA is a portable test, not an installer');
    return {schemaVersion:1, profile, channel:'qa', identifier:config.identifier, port:49319, version:config.version};
  }
  assert.ok(!config.plugins?.['tafelraum-qa'], 'QA metadata requires QA identity');
  assert.ok(profile === 'personal' || profile === 'public', 'Unknown source profile');
  // Both Mac builds use the existing colleagues identity and origin.
  const lane = colleagues ? catalog.personal : catalog[profile];
  if (colleagues) {
    assert.equal(config.productName, 'Tafelraum');
    assert.equal(config.bundle.active, true);
    assert.deepEqual(config.bundle.targets, ['app']);
    assert.ok(personal || updater, 'Colleagues builds require their signed updater');
  }
  assert.equal(config.identifier, lane.identifier, 'App identity belongs to another edition');
  if (updater) {
    assert.deepEqual(updater.endpoints, [lane.endpoint], 'Updater endpoint belongs to another channel');
    assert.equal(updater.pubkey, lane.publicKey, 'Updater key belongs to another channel');
    assert.equal(config.bundle.createUpdaterArtifacts, true, 'Official builds require update artifacts');
  } else {
    assert.equal(config.bundle.createUpdaterArtifacts, false, 'Manual builds must not claim an updater');
  }
  return {schemaVersion:1, profile, channel:updater || personal ? lane.channel : 'manual',
    identifier:lane.identifier, port:lane.port, version:config.version,
    ...(personal ? {updatesEnabled:false} : {}),
    ...(updater ? {endpoint:lane.endpoint,publicKey:lane.publicKey} : {})};
}

export function desktopContent(delivery, platform) {
  const shared = ['public', 'development'].includes(delivery.channel);
  const samples = delivery.channel === 'qa-lesson-chat' || delivery.updatesEnabled === false;
  const publicMac = shared && platform === 'darwin';
  const teacherMac = publicMac || delivery.channel === 'colleagues';
  return {
    practice: shared ? 'welcome' : samples ? 'all' : null,
    teacherMac,
    bundledHelper: publicMac || (teacherMac && delivery.updatesEnabled !== false),
  };
}

export async function readDesktopRelease(root, override = process.env.TAURI_CONFIG) {
  const app = path.join(root,'prototypes/surface-shell-a-b');
  const read = async file => JSON.parse(await readFile(path.join(app,file),'utf8'));
  const profile = (await read('distribution.json')).profile;
  const catalog = await read('distribution/desktop-channels.json');
  const config = await read('src-tauri/tauri.conf.json');
  const patches = [];
  if (process.platform === 'win32') patches.push(await read('src-tauri/tauri.windows.conf.json'));
  if (override) patches.push(typeof override === 'string' ? JSON.parse(override) : override);
  for (const patch of patches) {
    // Tauri passes its CLI --config override as JSON to the resource build.
    if (patch.version) config.version = patch.version;
    if (patch.identifier) config.identifier = patch.identifier;
    if (patch.productName) config.productName = patch.productName;
    if (patch.mainBinaryName) config.mainBinaryName = patch.mainBinaryName;
    // A JSON Merge Patch can also remove the enclosing app or security object.
    if (patch.app === null || patch.app?.security === null ||
        patch.app?.security?.capabilities !== undefined) {
      config.app.security.capabilities = patch.app?.security?.capabilities;
    }
    config.bundle = {...config.bundle,...patch.bundle};
    config.plugins = {...config.plugins,...patch.plugins};
  }
  const release = desktopReleaseIdentity(profile, config, catalog, {platform:process.platform});
  if (profile === 'public' && release.channel === 'colleagues') {
    assert.equal(process.platform, 'darwin', 'Colleagues delivery requires macOS');
  }
  return release;
}

export async function writeDesktopRelease(root, output) {
  const identity = await readDesktopRelease(root);
  let commit = null;
  try { commit = execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim(); } catch {}
  await writeFile(output, JSON.stringify({...identity,sourceCommit:commit},null,2)+'\n');
  return identity;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../',import.meta.url));
  const output = process.argv[2];
  if (output) console.log(JSON.stringify(await writeDesktopRelease(root,output)));
  else console.log(JSON.stringify(await readDesktopRelease(root)));
}
