import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {open, readFile, readdir} from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import {join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// Cargo splits plain RUSTFLAGS on spaces. Encode remaps as single arguments,
// including when a checkout or home directory contains spaces.
export function macBuildEnv(env = process.env, sourceRoot = fileURLToPath(new URL('../', import.meta.url))) {
  const {RUSTFLAGS, CARGO_ENCODED_RUSTFLAGS, ...rest} = env;
  const flags = CARGO_ENCODED_RUSTFLAGS != null
    ? CARGO_ENCODED_RUSTFLAGS ? CARGO_ENCODED_RUSTFLAGS.split('\x1f') : []
    : (RUSTFLAGS ?? '').split(' ').filter(Boolean);
  for (const [dir, alias] of [
    [env.HOME, '/build/home'], [env.CARGO_HOME, '/build/cargo'],
    [env.RUSTUP_HOME, '/build/rustup'], [sourceRoot, '/build/tafelraum'],
  ]) {
    if (!dir) continue;
    const paths = new Set([resolve(dir)]);
    try { paths.add(realpathSync(dir)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    for (const path of paths) {
      assert.ok(path !== '/' && !path.includes('\x1f'), 'Invalid build path');
      flags.push('--remap-path-prefix=' + path + '=' + alias);
    }
  }
  return {...rest, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f')};
}

const resources = 'Resources/desktop-resources';
const runtime = resources + '/experiments/agent-integration/runtime';
const vendor = runtime + '/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin';
const python = runtime + '/python/lib/python312.zip';
const nodePin = JSON.parse(await readFile(new URL('./desktop-node-runtime.json', import.meta.url), 'utf8'));

// Upstream Node and Codex 0.180.0 include their CI source paths. Recognize
// only the unchanged, pre-signing bytes, never a username or path pattern.
const upstream = new Map([
  [resources + '/runtime/node', nodePin.platforms['darwin-arm64'].nodeSha256],
  [vendor + '/bin/codex', '80203a1d83c9e8ec14ae4089f33adc3cd0d9df1007498cb129f14b2fe811316c'],
  [vendor + '/bin/codex-code-mode-host', '00038cc642d3e9ffe1d0418f984aa3c2947639db734116958d767293149fecad'],
  [vendor + '/codex-path/rg', '0ae3c100a34a2038f67ea4d9d28c7a4c545b35f64f3d3cb7446398b5dc1c7d71'],
]);

const homePath = /(?:\/(?:Users|home)\/|[a-z]:[\\/]+Users[\\/]+)[^\x00-\x1f\\/"'<>]{1,255}[\\/]/i;
const magic = new Set(['feedface', 'cefaedfe', 'feedfacf', 'cffaedfe', 'cafebabe', 'bebafeca', 'cafebabf', 'bfbafeca']);

async function isMachO(file) {
  const handle = await open(file, 'r');
  try {
    const {buffer} = await handle.read(Buffer.alloc(4));
    return magic.has(buffer.toString('hex'));
  } finally {
    await handle.close();
  }
}

function checkPython(file) {
  const unzip = mode => execFileSync('/usr/bin/unzip', [mode, file], {
    encoding: 'latin1', maxBuffer: 32 * 1024 * 1024, env: {LC_ALL: 'C'}, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const names = unzip('-Z1').trimEnd().split('\n');
  assert.ok(names.every(name => /^(?:[\w-]+\/)*[\w-]+\.py$/.test(name)), 'Unexpected Python ZIP entry');
  assert.ok(!homePath.test(unzip('-p')), 'User path in python312.zip');
}

export async function checkMacBuildPaths(app) {
  const root = resolve(app, 'Contents');
  let nativeFiles = 0, host = false, pythonChecked = false;
  const upstreamPaths = [];
  for (const entry of await readdir(root, {recursive: true, withFileTypes: true})) {
    const file = join(entry.parentPath, entry.name);
    const name = relative(root, file);
    assert.ok(!entry.isSymbolicLink(), 'Unexpected symlink in bundle: ' + name);
    if (!entry.isFile()) continue;
    if (entry.name === 'python312.zip') {
      checkPython(file);
      if (name === python) pythonChecked = true;
    } else if (await isMachO(file)) {
      nativeFiles++;
      if (entry.parentPath === join(root, 'MacOS')) host = true;
      const bytes = await readFile(file);
      if (!homePath.test(bytes.toString('latin1'))) continue;
      assert.ok(upstream.get(name) === createHash('sha256').update(bytes).digest('hex'),
        'User path in native file: ' + name);
      upstreamPaths.push(name);
    }
  }
  assert.ok(host, 'Missing native Mac host');
  assert.ok(pythonChecked, 'Missing python312.zip');
  return {nativeFiles, pythonChecked, upstreamPaths};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 3, 'Usage: node scripts/check-mac-build-paths.mjs APP_PATH');
  console.log(JSON.stringify(await checkMacBuildPaths(process.argv[2])));
}
