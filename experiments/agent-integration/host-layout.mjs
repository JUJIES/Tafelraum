import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const source = new URL('../../', import.meta.url);
const delivery = await readFile(new URL('server/desktop-release.json', source), 'utf8')
  .then(JSON.parse, error => { if (error.code !== 'ENOENT') throw error; });
const qa = delivery?.channel === 'qa-lesson-chat'
  && delivery.identifier === 'app.jujies.tafelraum.qa.lessonchat' && delivery.port === 49324 && delivery.chatgptPort === 49325;
export const personal = delivery?.channel === 'colleagues' && delivery.updatesEnabled === false
  && delivery.identifier === 'app.jujies.tafelraum' && delivery.port === 49317;
export const diagnosticRelease = personal ? {appVersion: delivery.version, sourceCommit: delivery.sourceCommit} : undefined;
export const packaged = qa || personal;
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
export const playwrightModule = appDependency('playwright/index.mjs');
export const materialCheckModule = new URL(packaged ? 'agent-kit/scripts/check-interactive-material.mjs' : 'scripts/check-interactive-material.mjs', source);
export const printHostModule = new URL('scripts/worksheet-print-browser-host.mjs', source);
export const packagedPrint = new URL('worksheet-print.browser.js', import.meta.url);
