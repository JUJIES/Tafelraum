import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cp, mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {stageSource} from './prepare-chat-ffmpeg.mjs';

const evidence = new URL('../prototypes/surface-shell-a-b/runtime-licenses/assistant/', import.meta.url);
const cache = new URL('../local-data/voice/', import.meta.url);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

export async function stageAssistantNotices(resources, modules) {
  const voice = join(modules, '@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/codex-resources/voice');
  const manifest = JSON.parse(await readFile(join(voice, 'manifest.json')));
  assert.equal(manifest.buildCommit, 'cc8ab2ea5654c15673ca3095fee461c88429a0c3', 'Review Codex notices');
  const pins = await readFile(join(voice, 'sources.json'));
  assert.equal(sha(pins), '5613f37012effc3e28cdad52a7c88b9098aaaf7aae43f3cb7199f55ffbb15908', 'Review voice sources');
  const dest = join(resources, 'runtime/licenses/assistant');
  const checksums = await readFile(new URL('checksums.json', evidence));
  for (const [file, hash] of Object.entries(JSON.parse(checksums))) {
    const bytes = await readFile(new URL(file, evidence));
    assert.equal(sha(bytes), hash, 'Unexpected assistant notice ' + file);
    await mkdir(dirname(join(dest, file)), {recursive:true});
    await writeFile(join(dest, file), bytes, {flag:'wx'});
  }
  await writeFile(join(dest, 'checksums.json'), checksums);
  for (const file of ['manifest.json', 'NOTICE.md', 'sources.json', 'licenses']) {
    await cp(join(voice, file), join(dest, 'voice', file), {recursive:true});
  }
  const sources = join(dest, 'sources');
  await mkdir(sources);
  for (const name of ['glib', 'proxy-libintl', 'gstreamer', 'gst-plugins-base', 'gst-plugins-good']) {
    const item = JSON.parse(pins).sources.find(source => source.name === name);
    const archive = item.archive + (item.url.endsWith('.xz') ? '.xz' : '.gz');
    await stageSource({...item, archive}, sources, cache);
  }
}
