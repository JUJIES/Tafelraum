// Both desktop packagers stage the same web build, local server and agent kit.
import {copyFile, cp, mkdir, readFile, writeFile} from 'node:fs/promises';
import {digest} from '../prototypes/surface-shell-a-b/agent-kit-contract.mjs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {writeDesktopRelease} from './desktop-release-config.mjs';
import {prepareAgentKit} from './prepare-agent-kit.mjs';
import {verifyDesktopWebDirectory} from './verify-desktop-web-assets.mjs';

const repository = fileURLToPath(new URL('../', import.meta.url));
const app = path.join(repository, 'prototypes/surface-shell-a-b');
if (process.argv.length !== 3) throw new Error('Expected a fresh resource directory');
const resources = path.resolve(process.argv[2]);
await mkdir(resources); // Refuse to merge a partial or previous package.
const server = path.join(resources, 'server');
await mkdir(server);
await mkdir(path.join(resources, 'runtime'));
const delivery = await writeDesktopRelease(repository, path.join(server, 'desktop-release.json'));
const web = path.join(resources, 'web');
await cp(path.join(app, 'dist'), web, {recursive:true});
if (delivery.profile === 'public') await verifyDesktopWebDirectory(web);
await prepareAgentKit(repository, path.join(resources, 'agent-kit'));
const manifestSha256 = digest(await readFile(path.join(resources, 'agent-kit/agent-kit.json')));
await writeFile(path.join(server, 'agent-kit.sha256'), manifestSha256 + '\n', {flag:'wx'});

const files = [
  'distribution.json', 'distribution/desktop-channels.json', 'desktop-server.mjs', 'desktop-performance.mjs', 'build-assets.mjs', 'agent-kit-server.mjs', 'agent-kit-contract.mjs',
  'canvas-agent-server.mjs', 'canvas-agent-protocol.mjs', 'teaching-agent-protocol.mjs',
  'archive-server.mjs', 'youtube-link.mjs', 'archive-material-paths.mjs', 'material-upload.mjs', 'lesson-notes-server.mjs',
  'lesson-notes-store.mjs', 'material-removal.mjs', 'catalog-hierarchy.mjs',
  'interactive-html-state-bridge.mjs', 'interactive-html-playback.mjs',
  'interactive-material.mjs', 'interactive-html-sentence-check.mjs',
  'sentence-check-contract.mjs', 'ai-settings-extension.mjs',
  'sentence-assessment-core.mjs', 'sentence-assessment-direct.mjs', 'sentence-check-tasks.mjs',
  'mobile-capture-receiver.mjs', 'document-image-server.mjs',
  'document-image/worker.py', 'document-image/mbd.py',
  'document-image/perspective.py', 'document-image/LICENSE.DocRes',
];
for (const relative of files) {
  const destination = path.join(server, relative);
  await mkdir(path.dirname(destination), {recursive:true});
  await copyFile(path.join(app, relative), destination);
}
await copyFile(path.join(repository, 'shared/mobile-capture/protocol.mjs'),
  path.join(server, 'mobile-capture-protocol.mjs'));

// Public ships the reviewed welcome lesson. Authoring samples stay local.
if (delivery.channel === 'public' || delivery.channel === 'qa-lesson-chat' || delivery.updatesEnabled === false) {
  const {stagePractice} = await import('../prototypes/surface-shell-a-b/pilot/samples.mjs');
  await stagePractice(path.join(server, 'pilot'), {welcomeOnly: delivery.channel === 'public'});
}

const publicMac = delivery.channel === 'public' && process.platform === 'darwin';
const teacherMac = publicMac || delivery.channel === 'colleagues';
const runtimeDir = teacherMac && process.env.TAFELRAUM_LESSON_CHAT_RUNTIME_DIR;
const bundledHelper = teacherMac && delivery.updatesEnabled !== false;
if (bundledHelper && (!runtimeDir || process.arch !== 'arm64')) {
  throw Error('Official Mac builds require an ARM64 lesson chat runtime');
}
if (delivery.channel === 'qa-lesson-chat' || runtimeDir) {
  const {stageLessonChatDesktop} = await import('../experiments/agent-integration/stage-desktop.mjs');
  await stageLessonChatDesktop(resources, runtimeDir ? {runtimeDir, bundledHelper} : undefined);
}
