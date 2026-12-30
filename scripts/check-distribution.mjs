import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {lstat, readFile, realpath} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readDesktopRelease} from './desktop-release-config.mjs';

const app = 'prototypes/surface-shell-a-b';
const privateComponents = [
  'services/live-canvas',
  'scripts/dev.mjs', 'scripts/install-classroom-package.sh', 'scripts/check-delivery.mjs',
  'scripts/prepare-git-tree.mjs', 'scripts/delivery-identity.test.mjs',
  'scripts/start-tafelraum.sh', 'scripts/install-tafelraum-desktop-app.sh',
  'scripts/tafelraum-desktop.applescript', 'scripts/lerndeck-private',
  'scripts/lerndeck-embed-browser-test.mjs', 'scripts/lerndeck-room-browser-test.mjs',
  'scripts/lerndeck-selection-browser-test.mjs', 'scripts/prepare-language-bites-test.mjs',
  'scripts/prepare-language-bites-native-test.mjs', 'scripts/deploy-live-canvas.mjs',
  'scripts/deploy-live-canvas.ps1', 'scripts/live-canvas-browser-check.mjs',
  'scripts/deploy-mobile-capture.mjs', 'scripts/deploy-mobile-capture.ps1',
  'scripts/live-canvas-deployment.md', 'scripts/live-canvas-smoke.mjs',
  'scripts/live-canvas-meeting-smoke.mjs',
  ...[
    'viewer', 'vite.live.config.ts', 'lerndeck-private', 'public/apps/lerndeck.svg',
    'scripts/publish-update.sh', 'scripts/build-mac-release.sh', 'scripts/write-update-manifest.mjs',
    'src/live/live-host.test.ts', 'live-canvas-plugin.test.ts',
  ].map(file => app + '/' + file),
];
// Allow test homes in fixtures and report the filename without the matched value.
const personalHome = /(?:[/](?:Users|home)[/]|[a-z]:[\\/]+Users[\\/]+)(?!test[\\/])[^\\/\r\n"'<>]+[\\/]/i;

async function checkTrackedSource(repository) {
  // Source archives and isolated build copies may lack their own Git index.
  // Never borrow the enclosing checkout's index for such a copy.
  try { await lstat(path.join(repository, '.git')); }
  catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }

  const root = await realpath(repository);
  const files = execFileSync('git', ['ls-files', '--cached', '-z'], {
    cwd: repository, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  }).split('\0').filter(Boolean);
  for (const file of new Set(files)) {
    assert.ok(!/^(?:data|test-materials)\//.test(file), 'Private archive fixture in public source: ' + file);
    assert.ok(!/(?:^|\/)(?:\.git|__pycache__|\.ssh|local-data|output|node_modules|embedded-app\.json)(?:\/|$)|\.(?:py[cod]|key|pem|p12|pfx)$|(?:^|\/)\.env(?:\.|$)/i.test(file),
      'Private or generated path in public source: ' + file);
    assert.ok(!/^docs\/design\/mockups\/.*\.png$/i.test(file), 'Unapproved historical image in public source: ' + file);
    assert.ok(!file.startsWith('docs/unterricht/beispiele/') || file === 'docs/unterricht/beispiele/README.md',
      'Private lesson example in public source: ' + file);
    const filename = path.join(root, file);
    let entry;
    try { entry = await lstat(filename); }
    catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    assert.ok(entry.isFile() && await realpath(filename) === filename,
      'Non-regular or redirected file in public source: ' + file);
    const bytes = await readFile(filename, 'utf8');
    assert.ok(!personalHome.test(bytes), 'Machine-specific user path in public source: ' + file);
  }
}

export async function checkDistribution(repository) {
  const root = path.join(repository, app);
  const profile = JSON.parse(await readFile(path.join(root, 'distribution.json'), 'utf8'));
  assert.deepEqual(profile, {
    schemaVersion: 1, profile: 'public', officialUpdates: false, embeddedApps: [], remoteCanvas: false,
  }, 'Unsafe public distribution profile');
  const config = JSON.parse(await readFile(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
  assert.equal((await readDesktopRelease(repository, null)).channel, 'manual');
  const publicConfig = JSON.parse(await readFile(path.join(root, 'src-tauri/tauri.public-release.conf.json'), 'utf8'));
  assert.equal((await readDesktopRelease(repository, publicConfig)).channel, 'public');
  assert.equal(config.plugins?.updater, undefined);
  assert.equal(config.bundle.createUpdaterArtifacts, false);
  for (const file of privateComponents) {
    await assert.rejects(lstat(path.join(repository, file)), {code:'ENOENT'},
      'Personal component present in public source: ' + file);
  }

  const provenance = JSON.parse(await readFile(path.join(root, 'public/licenses/tafelraum/provenance.json'), 'utf8'));
  assert.ok(!provenance.assets.some(asset => asset.source === app + '/public/apps/lerndeck.svg' ||
    asset.source.startsWith(app + '/lerndeck-private/')), 'Private Lerndeck entry in public asset provenance');
  await checkTrackedSource(repository);
  return {profile:profile.profile, remoteCanvas:profile.remoteCanvas, officialUpdates:profile.officialUpdates};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  assert.ok(args.length === 0 || (args.length === 1 && args[0] === 'public'), 'Erwartet: [public]');
  console.log(JSON.stringify(await checkDistribution(fileURLToPath(new URL('../', import.meta.url)))));
}
