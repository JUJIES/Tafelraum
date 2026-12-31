import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, mkdtemp, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {checkMacBuildPaths, macBuildEnv} from './check-mac-build-paths.mjs';

const home = join('/Users', 'other builder');
const source = join(home, 'checkout');
const cargoPath = join(home, '.cargo/registry/src/example.rs');

test('encode compiler arguments without splitting spaced paths or reviving overridden flags', {skip: process.platform === 'win32'}, () => {
  const env = {HOME: home, RUSTFLAGS: '-C opt-level=3', CARGO_HOME: '/opt/cargo'};
  const result = macBuildEnv(env, source);
  assert.equal(result.RUSTFLAGS, undefined);
  assert.equal(result.HOME, home);
  assert.deepEqual(result.CARGO_ENCODED_RUSTFLAGS.split('\x1f'), [
    '-C', 'opt-level=3', '--remap-path-prefix=' + home + '=/build/home',
    '--remap-path-prefix=/opt/cargo=/build/cargo', '--remap-path-prefix=' + source + '=/build/tafelraum',
  ]);
  const encoded = macBuildEnv({...env, CARGO_ENCODED_RUSTFLAGS: '-L\x1fa b'}, source);
  assert.deepEqual(encoded.CARGO_ENCODED_RUSTFLAGS.split('\x1f').slice(0, 2), ['-L', 'a b']);
  assert.throws(() => macBuildEnv(env, '/tmp/example\x1farg'), /Invalid build path/);
});

const mac = {skip: process.platform !== 'darwin'};
async function fixture(t) {
  const app = await mkdtemp(join(tmpdir(), 'mac paths-'));
  t.after(() => rm(app, {recursive: true, force: true}));
  const bin = join(app, 'Contents/MacOS');
  const resources = join(app, 'Contents/Resources/desktop-resources');
  const lib = join(resources, 'experiments/agent-integration/runtime/python/lib');
  await mkdir(bin, {recursive: true});
  await mkdir(lib, {recursive: true});
  await writeFile(join(bin, 'host'), Buffer.from('cffaedfe', 'hex'));
  const zip = join(lib, 'python312.zip');
  async function pack(name, content) {
    await writeFile(join(app, name), content);
    execFileSync('/usr/bin/zip', ['-Xq', zip, name], {cwd: app});
  }
  await pack('helper.py', 'import os');
  return {app, resources, pack, zip};
}

test('check host and nested universal binaries regardless of suffix, permissions or home name', mac, async t => {
  const {app, resources} = await fixture(t);
  const native = join(resources, 'runtime/node');
  await mkdir(join(resources, 'runtime'));
  await writeFile(native, Buffer.from('cafebabe', 'hex'));
  assert.deepEqual(await checkMacBuildPaths(app), {nativeFiles: 2, pythonChecked: true, upstreamPaths: []});
  for (const path of [cargoPath, join('/home', 'runner', '.cargo/src/lib.rs'), ['C:', 'Users', 'Other', 'src'].join('\\')]) {
    await writeFile(native, Buffer.concat([Buffer.from('cafebabe00', 'hex'), Buffer.from(path)]));
    await assert.rejects(checkMacBuildPaths(app), error =>
      error.message.includes('User path in native file') && !error.message.includes(path));
  }
  await rm(native);
  await symlink('../../MacOS/host', native);
  await assert.rejects(checkMacBuildPaths(app), /symlink/);
});

test('reject private paths inside compressed Python sources and stale bytecode', mac, async t => {
  const {app, pack, zip} = await fixture(t);
  await pack('more.py', '#'.repeat(8192) + cargoPath);
  await assert.rejects(checkMacBuildPaths(app), /User path in python312.zip/);
  await pack('stale.pyc', 'cache');
  await assert.rejects(checkMacBuildPaths(app), /Unexpected Python ZIP entry/);
  await rm(zip);
  await assert.rejects(checkMacBuildPaths(app), /Missing python312.zip/);
});
