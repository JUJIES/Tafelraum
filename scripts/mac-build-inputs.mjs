// Inspect the two checked-in overlays without activating either desktop identity.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkPublicVersions} from './check-public-versions.mjs';
import {desktopContent, desktopReleaseIdentity} from './desktop-release-config.mjs';
import {collectAgentKit} from './prepare-agent-kit.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const app = 'prototypes/surface-shell-a-b';
export const macTarget = 'aarch64-apple-darwin';
const overrides = {
  public: 'src-tauri/tauri.public-release.conf.json',
  development: 'src-tauri/tauri.macos-development.conf.json',
};

// Restrict differences to delivery settings. A new build hook, resource
// mapping or feature flag requires explicit review before claiming parity.
export function inspectOverlay(channel, base, patch, catalog) {
  const development = channel === 'development';
  const keys = (value, expected) => assert.deepEqual(Object.keys(value).sort(), expected.sort(),
    'Review Mac delivery override fields');
  if (development) {
    keys(patch, ['productName','mainBinaryName','identifier','app','bundle','plugins']);
    keys(patch.app, ['security']);
    keys(patch.app.security, ['capabilities']);
    keys(patch.bundle, ['active','targets','createUpdaterArtifacts']);
  } else {
    keys(patch, ['bundle','plugins']);
    keys(patch.bundle, ['createUpdaterArtifacts']);
    keys(patch.plugins, ['updater']);
    keys(patch.plugins.updater, ['endpoints','pubkey']);
  }
  const config = {...base, ...patch, bundle: {...base.bundle, ...patch.bundle}};
  const delivery = desktopReleaseIdentity('public', config, catalog, {platform:'darwin'});
  assert.equal(delivery.channel, channel);
  return {identifier:delivery.identifier, port:delivery.port, updater:config.bundle.createUpdaterArtifacts,
    content:desktopContent(delivery, 'darwin')};
}

export async function macBuildInputs() {
  const json = async file => JSON.parse(await readFile(join(root,app,file),'utf8'));
  const version = await checkPublicVersions(root);
  const {manifest} = await collectAgentKit(root);
  const base = await json('src-tauri/tauri.conf.json');
  const catalog = await json('distribution/desktop-channels.json');
  assert.equal((await json('distribution.json')).profile, 'public');
  assert.equal(base.build.beforeBuildCommand, 'npm run prepare:desktop');
  assert.equal((await json('package.json')).scripts['prepare:desktop'], './scripts/prepare-desktop-resources.sh');
  const channels = {};
  for (const [channel, overlay] of Object.entries(overrides)) {
    channels[channel] = {overlay, ...inspectOverlay(channel, base, await json(overlay), catalog)};
  }
  assert.deepEqual(channels.public.content, channels.development.content);
  const sha256 = {};
  for (const file of [
    ...['package.json','package-lock.json','src-tauri/Cargo.toml','src-tauri/Cargo.lock',
      'src-tauri/tauri.conf.json','src-tauri/tauri.macos.conf.json','scripts/prepare-desktop-resources.sh',
      'distribution/desktop-channels.json',...Object.values(overrides)].map(file => app + '/' + file),
    'scripts/desktop-node-runtime.json','scripts/prepare-chat-runtime.mjs','scripts/build-chat-ffmpeg.sh',
    'scripts/prepare-chat-ffmpeg.mjs','scripts/stage-desktop-common.mjs','scripts/desktop-release-config.mjs',
    'experiments/agent-integration/stage-desktop.mjs',
  ]) {
    sha256[file] = createHash('sha256').update(await readFile(join(root,file))).digest('hex');
  }
  return {version, target:macTarget, bundles:['app'], beforeBuild:base.build.beforeBuildCommand,
    agentKitRevision:manifest.revision, channels, sha256};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 2, 'Usage: node scripts/mac-build-inputs.mjs');
  console.log(JSON.stringify(await macBuildInputs(), null, 2));
}
