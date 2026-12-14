import {kitIndex} from './kit-index.mjs';
import {randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, open, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {materialCheckModule, playwrightModule, serverModule} from './host-layout.mjs';
import {bindMaterialDirectory, copyMaterialSource, snapshotPackage} from './workspace-material.mjs';

const {chromium} = await import(playwrightModule);
const {listInteractiveMaterialFiles} = await import(serverModule('interactive-material.mjs'));
const {checkInteractiveMaterial} = await import(materialCheckModule);

const origin = 'http://material.tafelraum.invalid';
const prefix = '/package/';
const stepTimeout = 2_500;
const readLimit = 12_000;
const permissions = 'camera=(), microphone=(), geolocation=(), display-capture=(), fullscreen=()';
const materialPolicy = [
  "sandbox allow-scripts", "default-src 'none'", "base-uri 'none'", "connect-src 'none'",
  "form-action 'none'", "frame-ancestors 'self'", "frame-src 'none'",
  "object-src 'none'", "worker-src 'none'", "font-src 'self' data:",
  "img-src 'self' data: blob:", "media-src 'self' blob:",
  "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
].join('; ');
const headers = {
  'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-dns-prefetch-control': 'off',
  'permissions-policy': permissions, 'x-content-type-options': 'nosniff',
};

// Keep only the verified package in memory. Never resolve a browser path on disk.
export async function browserSnapshot(staged, origin, embedded = false) {
  const {entry, defaultViewport} = await checkInteractiveMaterial({sourceDirectory: staged});
  const files = await listInteractiveMaterialFiles(staged);
  const base = '/__chat_material/' + randomUUID() + '/';
  const assets = new Map();
  const policy = materialPolicy.replaceAll("'self'", origin + base)
    .replace('frame-ancestors ' + origin + base, embedded ? "frame-ancestors 'self'" : "frame-ancestors 'none'");
  for (const file of files) {
    assets.set(file.path, {type: file.mimeType, bytes: await readFile(join(staged, file.path))});
  }
  return {
    defaultViewport,
    path: base + entry.split('/').map(encodeURIComponent).join('/'),
    asset(pathname) {
      if (!pathname.startsWith(base)) return;
      const item = assets.get(decodeURIComponent(pathname.slice(base.length)));
      if (!item) return;
      return {headers: {...headers, 'content-type': item.type, 'content-security-policy': policy,
        'access-control-allow-origin': 'null'}, bytes: item.bytes};
    },
  };
}

const actionKeys = {
  click: ['target'], fill: ['target', 'value'], press: ['target', 'key'], read: ['target', 'offset'],
  screenshot: [], check: ['target', 'checked'], select: ['target', 'value'], drag: ['target', 'to'],
};
const namedKeys = new Set([
  'Enter', 'Escape', 'Space', 'Backspace', 'Delete', 'Home', 'End', 'PageUp', 'PageDown',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
]);
const targetMethods = {label: 'getByLabel', text: 'getByText', placeholder: 'getByPlaceholder', testId: 'getByTestId'};

function shortText(value, maxLength) {
  return typeof value === 'string' && value.length <= maxLength;
}

function validateTarget(target) {
  if (target && Object.hasOwn(target, 'role') && /^[a-z][a-z0-9-]*$/.test(target.role)
      && shortText(target.role, 50) && Object.keys(target).every(key => key === 'role' || key === 'name')
      && (!Object.hasOwn(target, 'name') || shortText(target.name, 500))) return;
  const keys = Object.keys(target ?? {});
  if (keys.length === 1 && Object.hasOwn(targetMethods, keys[0])
      && shortText(target[keys[0]], 500) && target[keys[0]].trim()) return;
  throw Error('Materialziel benötigt role/name, label, text, placeholder oder testId.');
}

function validateActions(actions) {
  if (!Array.isArray(actions) || actions.length > 24) throw Error('Erwartet werden bis zu 24 Materialaktionen.');
  for (const action of actions) {
    if (!action || typeof action.type !== 'string' || !Object.hasOwn(actionKeys, action.type)
        || Object.keys(action).some(key => key !== 'type' && !actionKeys[action.type].includes(key))) {
      throw Error('Unbekannte Materialaktion oder zusätzliche Felder.');
    }
    const {type, target, key, value, checked, to, offset} = action;
    if (type !== 'screenshot' && (type !== 'read' || Object.hasOwn(action, 'target'))) validateTarget(target);
    if (type === 'drag') validateTarget(to);
    if (offset !== undefined && (!Number.isSafeInteger(offset) || offset < 0)) throw Error('read.offset muss eine nichtnegative Ganzzahl sein.');
    if (type === 'check' && checked !== undefined && typeof checked !== 'boolean') throw Error('checked muss boolesch sein.');
    if (type === 'fill' && !shortText(value, 4_000)) throw Error('fill erwartet einen Textwert.');
    if (type === 'select' && !shortText(value, 500)
        && !(Array.isArray(value) && value.length <= 24 && value.every(item => shortText(item, 500)))) {
      throw Error('select erwartet den Optionswert oder eine Liste von Optionswerten.');
    }
    if (type === 'press' && !namedKeys.has(key) && !(typeof key === 'string' && /^[a-z0-9]$/i.test(key))) {
      throw Error('press erwartet eine einzelne Inhaltstaste ohne Tastenkürzel.');
    }
  }
}

function locate(frame, target) {
  if (!target) return frame.locator('body');
  if (Object.hasOwn(target, 'role')) return frame.getByRole(target.role, {name: target.name, exact: true});
  const [key, value] = Object.entries(target)[0];
  return frame[targetMethods[key]](value, {exact: true});
}

async function screenshot(frame, workspace, signal) {
  const iframe = await frame.frameElement();
  try {
    const png = await iframe.screenshot({timeout: stepTimeout, scale: 'css'});
    signal?.throwIfAborted();
    const path = 'material-preview-' + randomUUID() + '.png';
    const staging = await mkdtemp(join(await realpath(tmpdir()), 'tafelraum-screenshot-'));
    try {
      await writeFile(join(staging, path), png, {flag: 'wx', mode: 0o600, signal});
      // Reuse the descriptor-based transfer so a replaced workspace path
      // cannot redirect screenshot bytes through a symlink.
      await copyMaterialSource({sourceRoot: staging, sourcePath: path, destinationRoot: workspace,
        packageFolder: false, signal, timeout: 5_000});
      return {type: 'screenshot', path};
    } finally {
      await rm(staging, {recursive: true, force: true});
    }
  } finally {
    await iframe.dispose();
  }
}

export async function runActions({page, frame, actions, workspace, signal}) {
  validateActions(actions);
  signal?.throwIfAborted();
  if (!frame?.parentFrame() || frame.page() !== page || frame.isDetached()) {
    throw Error('Die Aktion benötigt einen eingebetteten Materialframe.');
  }
  const checkDestination = actions.some(({type}) => type === 'screenshot')
    ? await bindMaterialDirectory(workspace) : undefined;
  let navigated = false;
  const onNavigation = candidate => { if (candidate === frame) navigated = true; };
  const checkFrame = () => {
    signal?.throwIfAborted();
    if (navigated || frame.isDetached()) throw Error('Der Materialframe wurde während der Prüfung gewechselt.');
  };
  page.on('framenavigated', onNavigation);
  try {
    const iframe = await frame.frameElement();
    try {
      if ((await iframe.getAttribute('sandbox'))?.trim() !== 'allow-scripts') {
        throw Error('Der Materialframe benötigt eine Sandbox ausschließlich mit allow-scripts.');
      }
    } finally {
      await iframe.dispose();
    }
    const results = [];
    const options = {timeout: stepTimeout};
    for (const action of actions) {
      checkFrame();
      const {type, target, value, checked, key, to, offset = 0} = action;
      if (type === 'screenshot') {
        await checkDestination();
        results.push(await screenshot(frame, workspace, signal));
        await checkDestination();
        checkFrame();
        continue;
      }
      const element = locate(frame, target);
      let result = {type, executed: true};
      try {
        switch (type) {
          case 'read':
            result = await element.evaluate((node, {limit, offset}) => {
              function section(value) {
                const start = Math.min(offset, value.length);
                let end = Math.min(start + limit, value.length);
                if (end < value.length && /[\uDC00-\uDFFF]/.test(value[end])) end--;
                return [value.slice(start, end), {offset: start, end, totalCharacters: value.length,
                  ...(end < value.length ? {nextOffset: end} : {})}];
              }
              const [text, textCoverage] = section(node.innerText ?? node.textContent ?? '');
              const observed = {type: 'read', text, textCoverage};
              if (['INPUT', 'SELECT', 'TEXTAREA'].includes(node.tagName) && node.type !== 'password') {
                [observed.value, observed.valueCoverage] = section(node.value);
              }
              return observed;
            }, {limit: readLimit, offset}, options);
            break;
          case 'click': await element.click(options); break;
          case 'fill': await element.fill(value, options); break;
          case 'press': await element.press(key, options); break;
          case 'check': await element.setChecked(checked ?? true, options); break;
          case 'select': await element.selectOption(value, options); break;
          case 'drag': await element.dragTo(locate(frame, to), options); break;
        }
      } catch (error) {
        checkFrame();
        const step = results.length + 1;
        if (error.name === 'TimeoutError') {
          throw Error(`Browseraktion ${step} (${type}): Ziel fehlt, ist nicht bereit oder passt nicht zur Aktion. Prüfe den sichtbaren Zustand und den Selektor.`);
        }
        if (error.message.includes('strict mode violation')) {
          throw Error(`Browseraktion ${step} (${type}): Ziel ist mehrdeutig. Wähle einen eindeutigen Selektor.`);
        }
        throw Error(`Browseraktion ${step} (${type}): Ziel oder Eingabe passt nicht zur Aktion. Prüfe den sichtbaren Zustand und die Aktionsparameter.`);
      }
      checkFrame();
      results.push(result);
    }
    return results;
  } finally {
    page.off('framenavigated', onNavigation);
  }
}

export async function launchIsolated(work, workspace, viewport) {
  // Seatbelt confines the whole browser. Chromium's nested Seatbelt sandbox
  // crashes in this profile. Keep the opaque-origin sandbox on all package responses.
  if (process.platform !== 'darwin') throw Error('Die isolierte Materialprüfung benötigt macOS Seatbelt.');
  const launcher = join(work, 'launch-chromium');
  const runtime = join(work, 'browser-runtime');
  await mkdir(runtime, {mode: 0o700});
  // Playwright exposes the full Chromium path. Its matching headless shell
  // has no profile-singleton socket and can start with all socket access denied.
  const fullBundle = dirname(dirname(dirname(chromium.executablePath())));
  const platformDirectory = dirname(fullBundle);
  const installation = dirname(platformDirectory);
  const revision = /^chromium-(\d+)$/.exec(basename(installation))?.[1];
  if (!revision) throw Error('Die Playwright-Installation für Chromium wurde nicht erkannt.');
  const platform = basename(platformDirectory).replace(/^chrome-/, 'chrome-headless-shell-');
  const executable = await realpath(join(dirname(installation), 'chromium_headless_shell-' + revision,
    platform, 'chrome-headless-shell'));
  const bundle = dirname(executable);
  const policy = [
    '(version 1)', '(allow default)', '(deny network*)',
    '(deny file-write*)',
    '(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/Network")'
      + ' (subpath "/private/tmp") (subpath "/private/var/folders") (subpath (param "STAGING"))'
      + ' (subpath (param "WORKSPACE")))',
    '(allow file-read-data (subpath (param "BUNDLE")))',
    '(allow file-read-data file-write* (subpath (param "RUNTIME")) (literal "/dev/null"))',
  ].join(' ');
  await writeFile(launcher, '#!/bin/sh\n'
    + 'exec /usr/bin/sandbox-exec -D STAGING="$TAFELRAUM_STAGING" -D WORKSPACE="$TAFELRAUM_WORKSPACE" '
    + '-D RUNTIME="$TAFELRAUM_RUNTIME" -D BUNDLE="$TAFELRAUM_CHROMIUM_BUNDLE" '
    + "-p '" + policy + "' \"$TAFELRAUM_CHROMIUM\" \"$@\"\n", {mode: 0o700});
  return chromium.launchPersistentContext(join(runtime, 'profile'), {
    executablePath: launcher, timeout: 8_000, viewport, chromiumSandbox: false,
    offline: true, serviceWorkers: 'block', acceptDownloads: false,
    env: {PATH: '/usr/bin:/bin', TMPDIR: runtime, TAFELRAUM_RUNTIME: runtime, TAFELRAUM_STAGING: work,
      TAFELRAUM_WORKSPACE: workspace, TAFELRAUM_CHROMIUM: executable, TAFELRAUM_CHROMIUM_BUNDLE: bundle},
  });
}

function mediaRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2]) || size === 0) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start > end || start >= size) return null;
  return {start, end: Math.min(end, start + 4 * 1024 * 1024 - 1)};
}

async function serveMedia(route, path, size, response) {
  const header = route.request().headers().range;
  if (!header) return route.fulfill({...response, path});
  const range = mediaRange(header, size);
  if (!range) return route.fulfill({status: 416, headers: {...response.headers, 'content-range': 'bytes */' + size}});
  const file = await open(path, 'r');
  try {
    const body = Buffer.alloc(range.end - range.start + 1);
    let offset = 0;
    while (offset < body.length) {
      const {bytesRead} = await file.read(body, offset, body.length - offset, range.start + offset);
      if (!bytesRead) throw Error('Unvollständige Medienressource.');
      offset += bytesRead;
    }
    await route.fulfill({...response, status: 206, body, headers: {
      ...response.headers, 'accept-ranges': 'bytes', 'content-range': `bytes ${range.start}-${range.end}/${size}`,
    }});
  } finally {
    await file.close();
  }
}

// The route always receives a file inventoried inside a private snapshot.
export async function serveSnapshotAsset(route, staged, file) {
  const path = join(staged, file.path);
  const response = {contentType: file.mimeType, headers: {...headers,
    'access-control-allow-origin': '*', 'content-security-policy': materialPolicy}};
  if (/^(audio|video)\//.test(file.mimeType)) return serveMedia(route, path, file.size, response);
  return route.fulfill({...response, path});
}

async function installRoutes(context, {staged, manifest, inventory}) {
  const entry = prefix + manifest.entry.split('/').map(encodeURIComponent).join('/');
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin || request.method() !== 'GET') return route.abort();
    if (url.pathname === '/') {
      return route.fulfill({contentType: 'text/html; charset=utf-8', headers: {...headers,
        'content-security-policy': "default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'"},
      body: '<!doctype html><meta charset="utf-8"><style>html,body{margin:0}iframe{display:block;width:100vw;height:100vh;border:0}</style>'
        + `<iframe title="Material" sandbox="allow-scripts" referrerpolicy="no-referrer" src="${entry}"></iframe>`});
    }
    if (!url.pathname.startsWith(prefix)) return route.abort();
    const encoded = url.pathname.slice(prefix.length);
    let name;
    try {
      name = decodeURIComponent(encoded);
    } catch {
      return route.abort();
    }
    const file = inventory.get(name);
    if (!file || (request.isNavigationRequest() && url.pathname !== entry)) return route.abort();
    return serveSnapshotAsset(route, staged, file);
  });
}

export async function inspectMaterial({workspace, directory, actions, signal, kit}) {
  validateActions(actions);
  const deadline = AbortSignal.timeout(35_000);
  const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
  active.throwIfAborted();
  const checkWorkspace = await bindMaterialDirectory(workspace);
  const work = await mkdtemp(join(await realpath(tmpdir()), 'tafelraum-material-'));
  let context;
  let closing;
  const close = () => {
    if (context) closing ??= context.close().catch(() => {});
    return closing;
  };
  active.addEventListener('abort', close, {once: true});
  try {
    await checkWorkspace();
    const index = kit && await kitIndex(kit);
    if (kit && (typeof directory !== 'string' || !/^docs\/agent-references\/[^/]+$/.test(directory)
        || !index.files.has(directory + '/manifest.json'))) throw Error('Wähle einen vorhandenen Kit-Referenzordner.');
    const staged = await snapshotPackage({workspace: kit ? await realpath(kit.root) : workspace, directory, staging: work, signal: active});
    const files = await listInteractiveMaterialFiles(staged);
    if (index) await index.verifyReference(directory, staged, files);
    const manifest = await checkInteractiveMaterial({sourceDirectory: staged});
    active.throwIfAborted();
    context = await launchIsolated(work, workspace, manifest.defaultViewport);
    active.throwIfAborted();
    await installRoutes(context, {staged, manifest, inventory: new Map(files.map(file => [file.path, file]))});
    const page = context.pages()[0];
    await page.goto(origin, {timeout: stepTimeout});
    const frame = page.frames().find(candidate => candidate.parentFrame() === page.mainFrame()
      && candidate.url().startsWith(origin + prefix));
    if (!frame) throw Error('Der geprüfte Materialeinstieg konnte nicht geladen werden.');
    const results = await runActions({page, frame, actions, workspace, signal: active});
    await checkWorkspace();
    return {material: {id: manifest.id, title: manifest.title, entry: manifest.entry}, results};
  } catch (error) {
    active.throwIfAborted();
    throw error;
  } finally {
    active.removeEventListener('abort', close);
    await close();
    await rm(work, {recursive: true, force: true});
  }
}
