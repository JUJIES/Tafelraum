// Build-only dependency for the two Mac lesson-chat previews.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertMacRuntimeCompatibility} from './prepare-macos-node.mjs';

const ffmpeg = {
  release: 'ffmpeg-9.1', archive: 'ffmpeg-9.1.tar.xz',
  url: 'https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz',
  sha256: '1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433',
};
const lame = {
  release: 'lame-3.100', archive: 'lame-3.100.tar.gz',
  url: 'https://downloads.sourceforge.net/project/lame/lame/3.100/lame-3.100.tar.gz',
  sha256: 'ddfe36cab873794038ae2c1210557ad34857a4b6bdc515785d1da9e175b1da1e',
};
const recipe = fileURLToPath(new URL('./build-chat-ffmpeg.sh', import.meta.url));

async function stageSource({archive, url, sha256}, notices) {
  const cache = new URL('../local-data/ffmpeg/', import.meta.url);
  const source = new URL(archive, cache);
  let bytes, downloaded = false;
  try {
    bytes = await readFile(source);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const response = await fetch(url);
    assert.ok(response.ok, 'Source download failed for ' + archive);
    bytes = Buffer.from(await response.arrayBuffer());
    await mkdir(cache, {recursive: true});
    downloaded = true;
  }
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, 'Unexpected source for ' + archive);
  if (downloaded) await writeFile(source, bytes, {flag: 'wx'});
  await writeFile(join(notices, archive), bytes, {flag: 'wx'});
}

export async function stageChatFFmpeg(resources) {
  assert.equal(process.platform + '-' + process.arch, 'darwin-arm64');
  const notices = join(resources, 'runtime/licenses/ffmpeg');
  const bin = join(resources, 'experiments/agent-integration/runtime/media');
  await mkdir(notices, {recursive: true});
  await mkdir(bin);
  for (const source of [ffmpeg, lame]) await stageSource(source, notices);
  await copyFile(recipe, join(notices, 'build-chat-ffmpeg.sh'));
  const config = JSON.parse(await readFile(new URL('../prototypes/surface-shell-a-b/src-tauri/tauri.conf.json', import.meta.url)));
  const temp = await mkdtemp(join(tmpdir(), 'tafelraum-ffmpeg-'));
  try {
    for (const {archive} of [ffmpeg, lame]) execFileSync('/usr/bin/tar', ['-xf', join(notices, archive), '-C', temp]);
    const cwd = join(temp, ffmpeg.release);
    for (const name of ['COPYING', 'LICENSE']) await copyFile(join(temp, lame.release, name), join(notices, 'LAME-' + name));
    for (const name of ['LICENSE.md', 'COPYING.LGPLv2.1']) await copyFile(join(cwd, name), join(notices, name));
    await writeFile(join(notices, 'README.txt'), [
      'FFmpeg 9.1, Copyright the FFmpeg developers, LGPL 2.1 or later.',
      'Unmodified source: ' + ffmpeg.url, 'SHA-256: ' + ffmpeg.sha256,
      'LAME 3.100 MP3 encoder, Copyright the LAME developers, LGPL 2 or later.',
      'https://lame.sourceforge.io/', 'Unmodified source: ' + lame.url, 'SHA-256: ' + lame.sha256,
      'The FFmpeg programs use the static libmp3lame encoder library.',
      'To rebuild or relink on Apple Silicon with Xcode tools, extract both archives here.',
      'Inside ' + ffmpeg.release + ' run sh ../build-chat-ffmpeg.sh.',
    ].join('\n') + '\n');
    execFileSync('/bin/sh', [recipe], {cwd, stdio: 'inherit', env: {HOME: temp, TMPDIR: temp, LC_ALL: 'C'}});
    for (const name of ['ffmpeg', 'ffprobe']) {
      const file = join(bin, name);
      await copyFile(join(cwd, name), file);
      await chmod(file, 0o755);
      const run = (cmd, ...args) => execFileSync(cmd, args, {encoding: 'utf8'});
      assert.equal(run('/usr/bin/lipo', '-archs', file).trim(), 'arm64');
      if (name === 'ffmpeg') {
        assert.match(run(file, '-hide_banner', '-encoders'), /\blibmp3lame\b/);
        assert.match(run(file, '-hide_banner', '-muxers'), /\bmp3\b/);
      }
      const build = run('/usr/bin/xcrun', 'vtool', '-show-build', file);
      assertMacRuntimeCompatibility(build.match(/\bminos\s+(\S+)/)?.[1], config.bundle.macOS.minimumSystemVersion);
      for (const line of run('/usr/bin/otool', '-L', file).trimEnd().split('\n').slice(1)) {
        assert.match(line.trim(), /^\/(usr\/lib|System\/Library)\//);
      }
      assert.match(run(file, '-version'), /version 9\.1\b/);
      assert.match(run(file, '-hide_banner', '-L'), /GNU Lesser General Public\s+License/);
    }
  } finally {
    await rm(temp, {recursive: true, force: true});
  }
}
