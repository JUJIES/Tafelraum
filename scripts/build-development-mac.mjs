// Local Apple Silicon development bundle. Never install, notarize or publish.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {access, mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkMacBuildPaths, macBuildEnv} from './check-mac-build-paths.mjs';
import {macBuildInputs} from './mac-build-inputs.mjs';
import {prepareChatRuntime} from './prepare-chat-runtime.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const desktop = join(root, 'prototypes/surface-shell-a-b');

export function developmentEnv(input) {
  const keys = ['HOME','PATH','USER','TMPDIR','LANG','LC_ALL','CARGO_HOME','RUSTUP_HOME',
    'RUSTUP_TOOLCHAIN','DEVELOPER_DIR','SDKROOT'];
  const env = Object.fromEntries(keys.filter(k => input[k]).map(k => [k, input[k]]));
  env.CARGO_TARGET_DIR = resolve(root, input.CARGO_TARGET_DIR || 'local-data/development-target');
  return macBuildEnv(env);
}

export async function verifyDevelopmentMac(app, env) {
  const contents = join(app, 'Contents');
  const resources = join(contents, 'Resources/desktop-resources');
  const id = 'app.jujies.tafelraum.public.development';
  const actual = execFileSync('plutil', ['-extract','CFBundleIdentifier','raw',join(contents,'Info.plist')], {env,encoding:'utf8'});
  assert.equal(actual.trim(), id);
  const release = JSON.parse(await readFile(join(resources,'server/desktop-release.json')));
  assert.equal(release.identifier, id);
  assert.equal(release.channel, 'development');
  assert.equal(release.port, 49326);
  assert.equal(release.updatesEnabled, false);
  assert.equal(release.endpoint, undefined);
  for (const file of ['dependencies/NOTICES.txt','dependencies/inventory.json','assistant/CODEX-NOTICE',
    'assistant/voice-build.tar.gz','ffmpeg','NODE-LICENSE']) await access(join(resources,'runtime/licenses',file));
  execFileSync(process.execPath, ['scripts/prepare-agent-kit.mjs','--verify-desktop',resources], {env,cwd:root,stdio:'inherit'});
  execFileSync('codesign', ['--verify','--deep','--strict',app], {env,stdio:'inherit'});
  return checkMacBuildPaths(app);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 2, 'Usage: node scripts/build-development-mac.mjs');
  assert.equal(process.platform + '-' + process.arch, 'darwin-arm64');
  const env = developmentEnv(process.env);
  execFileSync(process.execPath, ['scripts/check-distribution.mjs','public'], {cwd:root,env,stdio:'inherit'});
  await access(join(desktop,'node_modules/.bin/tauri'));
  const {target:arch, channels, bundles} = await macBuildInputs();
  const temp = await mkdtemp(join(tmpdir(), 'tafelraum-development-'));
  try {
    env.TAFELRAUM_LESSON_CHAT_RUNTIME_DIR = join(temp, 'assistant');
    await prepareChatRuntime(env.TAFELRAUM_LESSON_CHAT_RUNTIME_DIR);
    execFileSync('npm', ['run','tauri','--','build','--target',arch,'--config',
      channels.development.overlay,'--bundles',...bundles,'--','--locked'],
    {cwd:desktop,env,stdio:'inherit'});
    const app = join(env.CARGO_TARGET_DIR,arch,'release/bundle/macos/Tafelraum Development.app');
    console.log(await verifyDevelopmentMac(app, env));
    console.log(app);
  } finally {
    await rm(temp, {recursive:true,force:true});
  }
}
