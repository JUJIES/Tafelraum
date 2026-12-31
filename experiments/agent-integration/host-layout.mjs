import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {homedir} from 'node:os';
import {access} from 'node:fs/promises';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const source = new URL('../../', import.meta.url);
const delivery = await readFile(new URL('server/desktop-release.json', source), 'utf8')
  .then(JSON.parse, error => { if (error.code !== 'ENOENT') throw error; });
const qa = delivery?.channel === 'qa-lesson-chat'
  && delivery.identifier === 'app.jujies.tafelraum.qa.lessonchat' && delivery.port === 49324 && delivery.chatgptPort === 49325;
const staffMac = delivery?.channel === 'colleagues' && delivery.profile === 'public'
  && delivery.identifier === 'app.jujies.tafelraum' && delivery.port === 49317;
const publicMac = delivery?.channel === 'public' && delivery.profile === 'public'
  && delivery.identifier === 'app.jujies.tafelraum.public' && delivery.port === 49318
  && delivery.updatesEnabled !== false && process.platform === 'darwin' && process.arch === 'arm64';
const developmentMac = delivery?.channel === 'development' && delivery.profile === 'public'
  && delivery.identifier === 'app.jujies.tafelraum.public.development' && delivery.port === 49326
  && delivery.updatesEnabled === false && process.platform === 'darwin' && process.arch === 'arm64';
export const teacherMac = staffMac || publicMac || developmentMac;
const shipped = developmentMac || (teacherMac && delivery.updatesEnabled !== false);
export const diagnosticRelease = teacherMac && !shipped ? {appVersion: delivery.version, sourceCommit: delivery.sourceCommit} : undefined;
export const packaged = qa || teacherMac;
export const appVersion = delivery?.version ?? '0.0.0';
export const lessonChatPrefix = '/_agent-experiment/';
export const desktopPorts = qa ? {fixture: delivery.port, live: delivery.chatgptPort} : undefined;
if (delivery && !packaged) throw Error('Die Stundenchat-Ressourcen gehören zu einem anderen Desktop-Ziel.');

export const root = fileURLToPath(source);
export const serverModule = name => new URL((packaged ? 'server/' : 'prototypes/surface-shell-a-b/') + name, source);
export const kitRoot = new URL(packaged ? 'agent-kit/' : 'prototypes/surface-shell-a-b/agent-kit/', source);
export const webRoot = fileURLToPath(new URL(packaged ? 'web/' : 'prototypes/surface-shell-a-b/dist/', source));
export const vendor = name => new URL((packaged ? 'experiments/agent-integration/runtime/' : 'local-data/agent-experiment/runtime/') + name, source);
// Desktop binaries are always release-bound. Development can exercise the
// same offline codecs with the staged lesson chat runtime.
export const mediaRuntime = packaged ? fileURLToPath(vendor('media'))
  : process.env.TAFELRAUM_LESSON_CHAT_RUNTIME_DIR
    ? join(process.env.TAFELRAUM_LESSON_CHAT_RUNTIME_DIR, 'media') : undefined;
export const appDependency = name => new URL((packaged ? 'experiments/agent-integration/runtime/' : 'prototypes/surface-shell-a-b/') + 'node_modules/' + name, source);
export const helperPython = shipped ? fileURLToPath(vendor('python/bin/python3.12')) : '/usr/bin/python3';
export const playwrightModule = appDependency('playwright/index.mjs');
export const materialCheckModule = new URL(packaged ? 'agent-kit/scripts/check-interactive-material.mjs' : 'scripts/check-interactive-material.mjs', source);
export const printHostModule = new URL('scripts/worksheet-print-browser-host.mjs', source);
export const packagedPrint = new URL('worksheet-print.browser.js', import.meta.url);

// Keep the teacher's Playwright cache separate from developer installations.
// No network or browser dependency at application startup or for text-only chat.
if (shipped) process.env.PLAYWRIGHT_BROWSERS_PATH = join(homedir(), 'Library/Caches', delivery.identifier, 'playwright');
let installing;
export async function chatChromium() {
  const {chromium} = await import(playwrightModule);
  if (!shipped) return chromium;
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const {browsers} = JSON.parse(await readFile(appDependency('playwright-core/browsers.json'), 'utf8'));
  const ready = () => Promise.all(['chromium', 'chromium-headless-shell'].map(name => {
    const {revision} = browsers.find(browser => browser.name === name);
    return access(join(cache, name.replaceAll('-', '_') + '-' + revision, 'INSTALLATION_COMPLETE'));
  }));
  try { await ready(); } catch {
    installing ??= promisify(execFile)(process.execPath, [fileURLToPath(appDependency('playwright/cli.js')), 'install', 'chromium'], {
      env: {HOME: homedir(), PATH: '/usr/bin:/bin', PLAYWRIGHT_BROWSERS_PATH: cache},
      timeout: 600_000, maxBuffer: 4 * 1024 * 1024,
    }).then(ready).catch(() => {
      throw Error('Chromium konnte nicht eingerichtet werden. Bitte Internetverbindung und freien Speicher prüfen.');
    }).finally(() => { installing = undefined; });
    await installing;
  }
  return chromium;
}
