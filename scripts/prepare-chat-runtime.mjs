// Build input for stageLessonChatDesktop. Never reuse a developer's npm or Python installation.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile} from 'node:fs/promises';
import {isAbsolute, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const codexVersion = '0.180.0-darwin-arm64';
const codex = {
  url: `https://registry.npmjs.org/@openai/codex/-/codex-${codexVersion}.tgz`,
  algorithm: 'sha512', encoding: 'base64',
  digest: '19IG8fNGmwNPqdkP9EusfDJKCP1iexr+WqpgUMSBD5fSstK25p4G+g4w43G1Mlu286PI+nFEDWyA1bjVSTxAJA==',
};
const pythonVersion = '3.12.16';
const python = {
  url: `https://github.com/astral-sh/python-build-standalone/releases/download/20261124/cpython-${pythonVersion}%2B20261124-aarch64-apple-darwin-install_only_stripped.tar.gz`,
  algorithm: 'sha256', encoding: 'hex',
  digest: '9d6d9d0d85feda3f9cb4eb3e048f0fed21ed280feda087927eaa4fbc7124826f',
};

async function unpack({url, algorithm, encoding, digest}, temp, env) {
  const response = await fetch(url);
  assert.ok(response.ok, `Download failed (${response.status}): ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(createHash(algorithm).update(bytes).digest(encoding), digest, 'Checksum mismatch: ' + url);
  const archive = join(temp, new URL(url).pathname.split('/').pop());
  await writeFile(archive, bytes, {flag: 'wx'});
  execFileSync('/usr/bin/tar', ['-xzf', archive, '-C', temp], {env});
}

export async function helperSources(stdlib) {
  const files = [];
  for (const dir of ['', 'encodings', 'collections', 'json', 're', 'urllib', 'importlib']) {
    const entries = await readdir(join(stdlib, dir), {recursive: Boolean(dir), withFileTypes: true});
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.py')) {
        files.push(relative(stdlib, join(entry.parentPath, entry.name)));
      }
    }
  }
  return files.sort();
}

async function preparePython(target, temp, env) {
  await unpack(python, temp, env);
  const stdlib = join(temp, 'python/lib/python3.12');
  const exe = join(target, 'bin/python3.12');
  await mkdir(join(target, 'bin'), {recursive: true});
  await mkdir(join(target, 'lib/python3.12/lib-dynload'), {recursive: true});
  await copyFile(join(temp, 'python/bin/python3.12'), exe);
  await copyFile(join(stdlib, 'LICENSE.txt'), join(target, 'LICENSE.txt'));
  await writeFile(join(target, 'lib/python3.12/lib-dynload/README'), 'The file helper uses built-in extensions only.\n');
  execFileSync('/usr/bin/zip', ['-Xq', join(target, 'lib/python312.zip'), ...await helperSources(stdlib)], {cwd: stdlib, env});
  const version = execFileSync(exe, ['-ISB', '-c', [
    'import errno, fcntl, hashlib, json, os, re, signal, stat, sys, uuid',
    'from contextlib import ExitStack, contextmanager',
    'assert json.__file__.startswith(sys.prefix + "/lib/python312.zip/")',
    'print(sys.version.split()[0])',
  ].join('\n')], {env, encoding: 'utf8'});
  assert.equal(version.trim(), pythonVersion);
}

export async function prepareChatRuntime(target) {
  assert.ok(target && isAbsolute(target), 'Expected an absolute path to a new directory');
  assert.equal(process.platform + '-' + process.arch, 'darwin-arm64');
  await mkdir(target, {mode: 0o700});
  try {
    const temp = await mkdtemp(join(target, '.prepare-'));
    const env = {HOME: temp, TMPDIR: join(temp, 'tmp'), TZ: 'UTC', LC_ALL: 'C', PATH: '/usr/bin:/bin'};
    await mkdir(env.TMPDIR);
    await preparePython(join(target, 'python'), temp, env);
    await unpack(codex, temp, env);
    const pkg = join(temp, 'package');
    const manifest = JSON.parse(await readFile(join(pkg, 'package.json'), 'utf8'));
    assert.equal(manifest.name, '@openai/codex');
    assert.equal(manifest.version, codexVersion);
    const exe = join(pkg, 'vendor/aarch64-apple-darwin/bin/codex');
    assert.equal(execFileSync(exe, ['--version'], {env, encoding: 'utf8'}).trim(), 'codex-cli 0.180.0');
    await mkdir(join(target, 'node_modules/@openai'), {recursive: true});
    await rename(pkg, join(target, 'node_modules/@openai/codex-darwin-arm64'));
    await rm(temp, {recursive: true});
  } catch (error) {
    await rm(target, {recursive: true, force: true});
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 3, 'Usage: node scripts/prepare-chat-runtime.mjs ABSOLUTE_NEW_DIRECTORY');
  await prepareChatRuntime(process.argv[2]);
}
