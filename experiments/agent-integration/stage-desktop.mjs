import {stageAssistantNotices} from '../../scripts/prepare-assistant-notices.mjs';
import assert from 'node:assert/strict';
import {copyFile, cp, mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {stageChatFFmpeg} from '../../scripts/prepare-chat-ffmpeg.mjs';
import {compilePrintHost} from '../../scripts/worksheet-print-browser-host.mjs';

const qaRuntime = new URL('../../local-data/agent-experiment/runtime/node_modules/', import.meta.url);
const dependencies = new URL('../../prototypes/surface-shell-a-b/node_modules/', import.meta.url);
const scripts = [
  'app-server.mjs', 'native-agents.mjs', 'canvas-browser.mjs', 'canvas-undo.mjs', 'chat-host.mjs', 'codex-session.mjs', 'host-layout.mjs', 'kit-authoring.mjs', 'kit-index.mjs',
  'document-read.mjs', 'image-assets.mjs', 'image-raster.mjs', 'lesson-chats.mjs', 'lesson-files.mjs', 'lesson-references.mjs', 'lesson.mjs', 'live-turn.mjs', 'material-browser.mjs',
  'explanation-samples.mjs', 'turn-diagnostics.mjs', 'read-json.mjs', 'private_lesson_store.py', 'run-log.mjs', 'sandbox-check.mjs',
  'qr-code.mjs', 'qr-codec.mjs', 'media-approval.mjs', 'listen-audio.mjs', 'video-context.mjs', 'transcript.mjs', 'automation-grants.mjs', 'automatic-recall.mjs', 'native-history.mjs', 'native-memory.mjs', 'material-results.mjs', 'material-search.mjs', 'working-copy.mjs', 'studio.mjs', 'website-store.mjs', 'website-page.mjs', 'browser-files.mjs', 'browser-map.mjs', 'browser-network.mjs', 'web-browser.mjs', 'web-search.mjs', 'search-turn.mjs', 'media-tools.mjs', 'worksheet-check.mjs', 'worksheet-proofs.mjs', 'workspace-copy.py', 'workspace-material.mjs', 'workspace_paths.py',
];

export async function stageChatScripts(experiment, personal) {
  const entries = personal ? ['personal-preview.mjs', 'personal-media.mjs', 'speech-live.mjs', 'media-image.mjs'] : ['preview-profile.mjs', 'start.mjs', 'qa-provider.mjs', 'qa-lessons.mjs', 'model-fixture.mjs'];
  for (const script of [...scripts, ...entries]) await copyFile(new URL(script, import.meta.url), join(experiment, script));
  if (!personal) await cp(new URL('fixtures/', import.meta.url), join(experiment, 'fixtures'), {recursive: true});
}

export async function stageLessonChatDesktop(resources, {runtimeDir, bundledHelper = false} = {}) {
  const runtime = runtimeDir ? pathToFileURL(join(runtimeDir, 'node_modules') + '/') : qaRuntime;
  const experiment = join(resources, 'experiments', 'agent-integration');
  const modules = join(experiment, 'runtime', 'node_modules');
  await mkdir(join(modules, '@openai'), {recursive: true});
  await mkdir(join(resources, 'scripts'));
  await stageChatScripts(experiment, Boolean(runtimeDir));
  await copyFile(new URL('../../scripts/worksheet-print-browser-host.mjs', import.meta.url), join(resources, 'scripts', 'worksheet-print-browser-host.mjs'));
  await writeFile(join(experiment, 'worksheet-print.browser.js'), await compilePrintHost(), {flag: 'wx'});
  for (const [source, name, version] of [
    [runtime, '@openai/codex-darwin-arm64', '0.180.0-darwin-arm64'],
    [dependencies, 'qrcode', '1.5.4'], [dependencies, 'dijkstrajs', '1.0.3'],
    [dependencies, 'pngjs', '5.0.0'], [dependencies, 'jsqr', '1.4.0'],
    [dependencies, 'playwright', '1.66.1'], [dependencies, 'playwright-core', '1.66.1'],
  ]) {
    const manifest = JSON.parse(await readFile(new URL(`${name}/package.json`, source), 'utf8'));
    assert.equal(manifest.version, version, `Unexpected lesson chat runtime version for ${name}`);
    await cp(new URL(name + '/', source), join(modules, name), {recursive: true});
  }
  if (bundledHelper) {
    // Whitelist the standalone helper, never stage an entire local Python environment.
    for (const file of ['bin/python3.12', 'lib/python312.zip', 'lib/python3.12/lib-dynload/README', 'LICENSE.txt']) {
      await cp(join(runtimeDir, 'python', file), join(experiment, 'runtime/python', file));
    }
    await stageAssistantNotices(resources, modules);
  }
  await stageChatFFmpeg(resources);
}
