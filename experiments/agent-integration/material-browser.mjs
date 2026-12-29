import {renderSample, sceneSamples} from './explanation-samples.mjs';
import {kitIndex} from './kit-index.mjs';
import {randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, open, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {materialCheckModule, chatChromium, serverModule} from './host-layout.mjs';
import {bindMaterialDirectory, copyMaterialSource, snapshotPackage} from './workspace-material.mjs';

const {listInteractiveMaterialFiles} = await import(serverModule('interactive-material.mjs'));
const {interactiveDensityStyle} = await import(serverModule('archive-server.mjs'));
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
  wait: ['target'], click: ['target'], fill: ['target', 'value'], press: ['target', 'key'], read: ['target', 'offset'],
  layout: [], expect: ['target', 'condition', 'value'], screenshot: [], check: ['target', 'checked'], select: ['target', 'value'], drag: ['target', 'to'],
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
  throw Error('Materialziel benötigt role/name, label, text, placeholder oder testId, z. B. target: {"role":"button","name":"Prüfen"}.');
}

function validateActions(actions) {
  if (!Array.isArray(actions) || actions.length > 24) throw Error('Erwartet werden bis zu 24 Materialaktionen.');
  for (const action of actions) {
    if (!action || typeof action.type !== 'string' || !Object.hasOwn(actionKeys, action.type)
        || Object.keys(action).some(key => key !== 'type' && !actionKeys[action.type].includes(key))) {
      throw Error('Unbekannte Materialaktion oder zusätzliche Felder.');
    }
    const {type, target, key, value, checked, to, offset} = action;
    if (type === 'expect') {
      const {condition} = action;
      if (!['visible','hidden','enabled','text','value','count'].includes(condition)
          || (['text','value','count'].includes(condition) ? !shortText(value, 4000) : value !== undefined)
          || (condition === 'count' && !/^(0|[1-9]\d{0,5})$/.test(value))) throw Error('Ungültige Erwartung oder falscher Vergleichswert.');
    }
    if (type !== 'layout' && type !== 'screenshot' && (type !== 'read' || Object.hasOwn(action, 'target'))) validateTarget(target);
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

// Observe through the public locator API, including asynchronously updated feedback.
async function expectation(element, {condition, value}) {
  const expected = value ?? (condition !== 'hidden');
  const end = performance.now() + stepTimeout;
  let actual;
  do {
    const timeout = Math.max(1, Math.ceil(end - performance.now()));
    const count = await element.count();
    if (condition === 'count') actual = String(count);
    else if (!count) actual = condition === 'hidden' ? false : null;
    else if (condition === 'text') actual = (await element.innerText({timeout})).trim();
    else if (condition === 'value') actual = await element.inputValue({timeout});
    else if (condition === 'enabled') actual = await element.isEnabled({timeout});
    else actual = await element.isVisible();
    if (actual === expected) return {type: 'expect', condition, executed: true};
    await new Promise(resolve => setTimeout(resolve, 70));
  } while (performance.now() < end);
  return {type: 'expect', condition, executed: false, actual: typeof actual === 'string' ? actual.slice(0, 180) : actual,
    error: 'Erwartung nicht erfüllt (' + condition + ').'};
}

// Geometry is only a hint. Scrollable text and intentionally hidden slides are common.
function layoutHints() {
  const root = document.scrollingElement || document.documentElement;
  const hints = [];
  const nodes = document.querySelectorAll('h1,h2,h3,p,label,li,input,textarea,button,select,[role],a[href]');
  const interactive = 'input,textarea,button,select,[role=button],a[href]';
  const clips = axis => axis === 'hidden' || axis === 'clip';
  for (let i = 0; i < Math.min(nodes.length, 400) && hints.length < 10; i++) {
    const node = nodes[i];
    const r = node.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(node).visibility !== 'visible') continue;
    const issues = [];
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) issues.push('outsideViewport');
    if (node.matches(interactive) && x >= 0 && y >= 0 && x < innerWidth && y < innerHeight
        && !node.contains(document.elementFromPoint(x, y))) issues.push('coveredCenter');
    for (let parent = node; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (!clips(style.overflowX) && !clips(style.overflowY)) continue;
      const box = parent.getBoundingClientRect();
      const beyondX = parent === node ? node.scrollWidth > node.clientWidth + 1 : r.left < box.left - 1 || r.right > box.right + 1;
      const beyondY = parent === node ? node.scrollHeight > node.clientHeight + 1 : r.top < box.top - 1 || r.bottom > box.bottom + 1;
      if ((clips(style.overflowX) && beyondX) || (clips(style.overflowY) && beyondY)) {
        issues.push('clipped');
        break;
      }
    }
    if (issues.length) {
      const label = (node.getAttribute('aria-label') || node.id || node.textContent).trim().slice(0, 70);
      hints.push({tag: node.localName, label, issues});
    }
  }
  return {scrollX: Math.max(0, root.scrollWidth - root.clientWidth), scrollY: Math.max(0, root.scrollHeight - root.clientHeight),
    hints, limited: nodes.length > 400 || hints.length === 10};
}

async function screenshot(frame, workspace, signal) {
  const iframe = await frame.frameElement();
  try {
    const png = await iframe.screenshot({timeout: stepTimeout, scale: 'css'});
    return await saveScreenshot(png, workspace, signal);
  } finally {
    await iframe.dispose();
  }
}

export async function saveScreenshot(png, workspace, signal) {
  const path = await saveBrowserFile(png, 'png', workspace, signal);
  return {type: 'screenshot', path};
}

export async function saveBrowserFile(bytes, extension, workspace, signal) {
  signal?.throwIfAborted();
  if (!['png','jpg','webp','pdf','mp3','ogg','wav'].includes(extension)) throw Error();
  const path = 'material-preview-' + randomUUID() + '.' + extension;
  const staging = await mkdtemp(join(await realpath(tmpdir()), 'tafelraum-screenshot-'));
  try {
    await writeFile(join(staging, path), bytes, {flag: 'wx', mode: 0o600, signal});
    // Reuse the descriptor-based transfer so a replaced workspace path
    // cannot redirect screenshot bytes through a symlink.
    await copyMaterialSource({sourceRoot: staging, sourcePath: path, destinationRoot: workspace,
      packageFolder: false, signal, timeout: 5_000});
    return path;
  } finally {
    await rm(staging, {recursive: true, force: true});
  }
}

// Installed before any package script in the isolated browser. In the shared
// lab page, attach only to the authorized material frame for this action list.
function watchMaterial(early) {
  if (early && window === window.top) return;
  const controller = new AbortController();
  const options = {signal: controller.signal, capture: true};
  let scripts = 0, resources = 0;
  window.addEventListener('error', event => {
    if (event.target === window) scripts++;
    else if (event.target instanceof Element) resources++;
  }, options);
  window.addEventListener('unhandledrejection', () => { scripts++; }, options);
  window.addEventListener('securitypolicyviolation', () => { resources++; }, options);
  const observer = {
    drain() {
      const counts = [scripts, resources];
      scripts = resources = 0;
      return counts;
    },
    stop() { controller.abort(); },
  };
  if (early) Object.defineProperty(window, '__tafelraumMaterialObserver', {value: Object.freeze(observer)});
  else return observer;
}

async function observations(monitor, missing) {
  const [scripts, resources] = await monitor.evaluate(observer => observer.drain());
  const issues = {};
  if (Number.isSafeInteger(scripts) && scripts > 0) issues.scriptErrors = scripts;
  if (Number.isSafeInteger(resources) && resources > 0) issues.resourceErrors = resources;
  if (missing?.size) {
    issues.missingFiles = [...missing];
    missing.clear();
  }
  return issues;
}

// Bound runtime and output per call. Leave the player controls untouched until
// the caller has collected all requested screenshots and observations.
async function inspectScenes(frame, from, monitor, missing, checkFrame) {
  const count = await frame.evaluate(async () => {
    if (typeof window.lesson?.render !== 'function' || !document.getElementById('stage')) return 0;
    // Keep an active player's animation loop from repainting over a sample.
    await window.tafelraumPlayback?.execute?.({type: 'pause'});
    return window.lesson.scenes?.length;
  }).catch(() => 0);
  checkFrame();
  if (!Number.isInteger(count) || count < from || count > 200) {
    return {error: 'Standardplayer oder angeforderte Szene fehlt.'};
  }
  const end = Math.min(count, from + 11);
  const report = {from, through: end, total: count, samples: 0, issues: [],
    ...(end < count && {nextScene: end + 1})};
  for (const {index, progress, reverse} of sceneSamples(from - 1, end)) {
    checkFrame();
    const issues = {};
    try {
      const sample = await frame.evaluate(renderSample, [index, progress, true]);
      if (Number.isSafeInteger(sample.decodeErrors) && sample.decodeErrors > 0) issues.decodeErrors = sample.decodeErrors;
      if (sample.playerWarning === true) issues.playerWarning = true;
    } catch {
      checkFrame();
      issues.renderFailed = true;
    }
    Object.assign(issues, await observations(monitor, missing));
    checkFrame();
    report.samples++;
    if (Object.keys(issues).length) report.issues.push({scene: index + 1, progress, ...(reverse && {reverse}), ...issues});
  }
  return report;
}

export async function runActions({page, frame, actions, workspace, signal, inspection}) {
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
  let monitor;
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
    monitor = inspection ? await frame.evaluateHandle(() => window.__tafelraumMaterialObserver)
      : await frame.evaluateHandle(watchMaterial, false);
    if (inspection) {
      const load = await observations(monitor, inspection.missing);
      if (Object.keys(load).length) inspection.report.load = load;
    }
    const results = [];
    async function observe(result) {
      const issues = await observations(monitor, inspection?.missing).catch(error => {
        checkFrame();
        throw error;
      });
      checkFrame();
      if (result.executed === false && result.type !== 'expect' && !inspection?.multiple && !results.length && !inspection?.report.load && !Object.keys(issues).length) {
        throw Error(result.error);
      }
      Object.assign(result, issues);
      results.push(result);
    }
    const options = {timeout: stepTimeout};
    for (const action of actions) {
      checkFrame();
      const {type, target, value, checked, key, to, offset = 0} = action;
      if (type === 'screenshot') {
        await checkDestination();
        await observe(await screenshot(frame, workspace, signal));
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
          case 'layout': result.layout = await frame.evaluate(layoutHints); break;
          case 'expect': result = await expectation(element, action); break;
          case 'wait': await element.waitFor({...options, state: 'visible'}); break;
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
        const reason = error.name === 'TimeoutError'
          ? 'Ziel fehlt, ist nicht bereit oder passt nicht zur Aktion. Prüfe mit read ohne target den Seiteninhalt. Wiederhole die nötigen Schritte vor der Aktion.'
          : error.message.includes('strict mode violation')
            ? 'Ziel ist mehrdeutig. Ergänze bei role den genauen name oder nutze ein eindeutiges label oder testId.'
            : 'Ziel oder Eingabe passt nicht zur Aktion. Prüfe den sichtbaren Zustand und die Aktionsparameter.';
        const message = 'Browseraktion ' + step + ' (' + type + '): ' + reason;
        result = {type, executed: false, error: message};
      }
      checkFrame();
      await observe(result);
      if (result.executed === false) break;
    }
    if (inspection?.sceneCheckFrom !== undefined && results.at(-1)?.executed !== false) {
      inspection.report.sceneCheck = await inspectScenes(frame, inspection.sceneCheckFrom, monitor, inspection.missing, checkFrame);
    }
    checkFrame();
    return results;
  } finally {
    page.off('framenavigated', onNavigation);
    if (monitor) {
      await monitor.evaluate(observer => observer.stop()).catch(() => {});
      await monitor.dispose().catch(() => {});
    }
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
  const chromium = await chatChromium();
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

async function installRoutes(context, {staged, manifest, inventory, missingByPage}) {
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
    if (!file) {
      // Only bounded relative asset names. Never reflect queries, external URLs or console output.
      const missing = missingByPage.get(request.frame().page());
      if (missing && missing.size < 6 && /^[\w.-]+(?:\/[\w.-]+)*\.(?:png|jpe?g|svg|webp|gif|mp[34]|m4a|wav|ogg|webm|css|m?js)$/i.test(name)
          && name.length <= 120 && !name.split('/').includes('..')) missing.add(name);
      return route.abort();
    }
    if (request.isNavigationRequest() && url.pathname !== entry) return route.abort();
    return serveSnapshotAsset(route, staged, file);
  });
}

export const viewportSchema = {type: 'object', additionalProperties: false, required: ['width', 'height'],
  properties: {width: {type: 'integer', minimum: 320, maximum: 3840}, height: {type: 'integer', minimum: 240, maximum: 2160}}};

function validateViewport(viewport) {
  if (viewport !== undefined && (!viewport || Object.keys(viewport).length !== 2
    || !Object.entries(viewportSchema.properties).every(([key, {minimum, maximum}]) =>
      Number.isInteger(viewport[key]) && viewport[key] >= minimum && viewport[key] <= maximum))) {
    throw Error('viewport erwartet width (320–3840) und height (240–2160) in Pixeln.');
  }
}

// The same host signal drives interactive viewports, isolated paint and A4 pages.
// Only newly offered digital activities require a full viewport. Existing
// packages can still be opened or re-used without a format migration.
export async function verifyMaterialZoom(frame, manifest, requireSurface = false) {
  const problem = await frame.evaluate(async ({mode, style, requireSurface}) => {
    const pages = Array.from(document.querySelectorAll('[data-tafelraum-page]'));
    const controls = 'button,a[href],input,textarea,select,[contenteditable],[data-tafelraum-interactive]';
    const surface = document.querySelector('[data-tafelraum-surface]');
    if (surface && (!surface.matches('body > div') || document.querySelectorAll('[data-tafelraum-surface]').length !== 1 ||
        pages.length || mode !== 'v1'))
      return 'Ein einzelnes div mit data-tafelraum-surface direkt unter body und displayDensity v1 verwenden. A4-Seiten separat skalieren.';
    if (!surface && !pages.length && requireSurface)
      return 'Neue digitale Embeds benötigen displayDensity v1 und ein div mit data-tafelraum-surface direkt unter body um den gesamten sichtbaren Inhalt einschließlich Bedienelementen.';
    if (surface && [...document.body.children].some(el => el !== surface && el.getClientRects().length && el.offsetWidth && el.offsetHeight))
      return 'Alle sichtbaren Elemente müssen innerhalb der gemeinsamen Fläche liegen.';
    if (surface) {
      // A Chromium-only geometry probe misses WKWebView resolving viewport
      // units at half size inside a zoomed subtree. Check author rules before
      // injecting host CSS. Media query conditions and unscaled body are safe.
      const relative = /(?:\d|\.)(?:(?:s|l|d)?v|cq)(?:w|h|i|b|min|max)\b/i;
      const unsafe = rules => [...rules].some(rule => {
        if (rule.cssRules?.length && unsafe(rule.cssRules)) return true;
        if (!rule.selectorText || !relative.test(rule.style?.cssText)) return false;
        try { return surface.matches(rule.selectorText) || !!surface.querySelector(rule.selectorText); }
        catch { return false; }
      });
      if ([...document.styleSheets].some(sheet => {
        try { return unsafe(sheet.cssRules); } catch { return false; }
      }) || [surface, ...surface.querySelectorAll('[style]')].some(el => relative.test(el.style.cssText)))
        return 'Mac-Zoom verändert Viewport- und Containermaße innerhalb der Fläche. Verwende px, Prozent oder var(--tafelraum-width) und var(--tafelraum-height) wie in display-density.md.';
    }
    const charts = Array.from(document.querySelectorAll('svg,canvas')).filter(el =>
      el.getClientRects().length && (el.matches('canvas') || el.querySelector('text')) &&
      !el.closest(controls) && !el.querySelector(controls));
    const plots = charts.filter(el => el.closest('[data-tafelraum-page]'));
    if (!plots.length && !surface && mode !== 'v1') return;
    if (mode !== 'v1' || plots.some(el => !el.closest('[data-tafelraum-paint]')))
      return 'Diagrammblatt benötigt displayDensity v1 und eine passive data-tafelraum-paint-Ebene um das Diagramm.';
    await document.fonts.ready;
    const css = document.createElement('style');
    css.textContent = style;
    document.head.append(css);
    const root = document.documentElement;
    const previous = root.dataset.tafelraumDensity;
    const layers = [...document.querySelectorAll('[data-tafelraum-paint]')];
    const fields = [...document.querySelectorAll('input,textarea,select,button')];
    const targets = surface ? [surface, ...layers] : plots.length ? plots : layers;
    const measured = [...new Set([...pages, ...targets, ...fields])];
    const geometry = () => measured.flatMap(el => {
      const {x,y,width,height} = el.getBoundingClientRect();
      return [x,y,width,height];
    });
    const lines = () => {
      const positions = [];
      const range = document.createRange();
      for (const page of pages) for (const el of page.querySelectorAll('h1,h2,h3,p,label,th,td')) {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node; (node = walker.nextNode());) {
          for (const m of node.data.matchAll(/\S+/g)) {
            range.setStart(node,m.index);
            range.setEnd(node,m.index+m[0].length);
            positions.push(range.getBoundingClientRect().top);
          }
        }
      }
      return positions;
    };
    const state = () => JSON.stringify(fields.map(f => [f.value, f.checked]));
    const before = [...geometry(),...lines()], initial = state();
    const extent = surface && [surface.scrollWidth, surface.scrollHeight];
    const canvases = [...document.querySelectorAll('canvas')];
    const buffers = canvases.map(el => [el.width,el.height]);
    try {
      for (const density of [2,1]) {
        root.dataset.tafelraumDensity = String(density);
        window.tafelraumDisplay?.redraw(density);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (targets.some(el => {
          if (!el.isConnected) return true;
          let zoom = 1;
          for (let node = el; node; node = node.parentElement) {
            zoom *= Number(getComputedStyle(node).zoom);
            if (node.hasAttribute('data-tafelraum-page')) {
              if (Number(getComputedStyle(node).zoom) !== density) return true;
              break;
            }
          }
          return zoom !== density;
        })) return plots.length ? 'Die A4-Seite muss bei 2× einmal hochauflösen und bei 1× zurückschalten. Keine doppelte Skalierung.'
          : 'Die Fläche muss genau einmal hochauflösen und bei 1× zurückschalten.';
        if (canvases.some((el,i) => el.width !== buffers[i][0]*density || el.height !== buffers[i][1]*density))
          return 'Canvas-Puffer folgt der Anzeigedichte nicht.';
        if (surface && (Math.abs(surface.scrollWidth - extent[0]) > 1 || Math.abs(surface.scrollHeight - extent[1]) > 1))
          return 'Beim Dichtewechsel verändert sich der Scrollbereich der Fläche.';
        const after = [...geometry(),...lines()];
        if (before.length !== after.length || after.some((n,i) => Math.abs(n-before[i]) > 0.5) || initial !== state())
          return 'Beim Dichtewechsel ändern sich Umbrüche, Geometrie oder Eingaben.';
        if (pages.some(p => ['clip','hidden'].includes(getComputedStyle(p.parentElement).overflowY) && p.parentElement.clientHeight + 1 < p.offsetHeight))
          return 'Seitenhöhe schneidet Inhalte ab. Logische Höhe mit offsetHeight messen.';
      }
    } finally {
      if (previous === undefined) delete root.dataset.tafelraumDensity;
      else root.dataset.tafelraumDensity = previous;
      css.remove();
    }
  }, {mode:manifest.displayDensity, style:interactiveDensityStyle, requireSurface});
  if (problem) throw Error('Zoomprüfung: ' + problem + ' Siehe display-density.md im HTML-Skill und das passende Starter-Beispiel. Überarbeite das Paket vor der Übergabe.');
}

export async function inspectMaterial({verifyZoom = false, workspace, directory, actions, signal, kit, viewport, viewports, sceneCheckFrom}) {
  validateViewport(viewport);
  if (viewports !== undefined) {
    if (!Array.isArray(viewports) || viewports.length < 2 || viewports.length > 3
        || viewport !== undefined || sceneCheckFrom !== undefined) throw Error('viewports erwartet 2–3 Größen ohne viewport oder sceneCheckFrom.');
    for (const size of viewports) validateViewport(size ?? null);
    if (viewports.reduce((sum, size) => sum + size.width * size.height, 0) > 24000000) throw Error('Zu viele Bildpunkte.');
  }
  if (sceneCheckFrom !== undefined && (!Number.isInteger(sceneCheckFrom) || sceneCheckFrom < 1 || sceneCheckFrom > 200)) {
    throw Error('sceneCheckFrom erwartet eine Szenennummer von 1 bis 200.');
  }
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
        || !index.files.has(directory + '/manifest.json'))) throw Error('Wähle mit search_kit (overview=true) einen Kit-Referenzordner docs/agent-references/<package>.');
    const staged = await snapshotPackage({workspace: kit ? await realpath(kit.root) : workspace, directory, staging: work, signal: active});
    const files = await listInteractiveMaterialFiles(staged);
    if (index) await index.verifyReference(directory, staged, files);
    if (!files.some(file => file.path === 'manifest.json')) throw Error('Wähle den Paketordner, in dem manifest.json liegt.');
    const manifest = await checkInteractiveMaterial({sourceDirectory: staged});
    active.throwIfAborted();
    const size = viewports?.[0] ?? viewport ?? manifest.defaultViewport;
    context = await launchIsolated(work, workspace, size);
    active.throwIfAborted();
    const inventory = new Map(files.map(file => [file.path, file]));
    const material = {id: manifest.id, title: manifest.title, entry: manifest.entry};
    if (manifest.displayDensity) material.displayDensity = manifest.displayDensity;
    const first = context.pages()[0];
    const missingByPage = new Map();
    await installRoutes(context, {staged, manifest, inventory, missingByPage});
    async function inspect(size, index) {
      const page = index ? await context.newPage() : first;
      const missing = new Set();
      missingByPage.set(page, missing);
      if (index) await page.setViewportSize(size);
      await page.addInitScript(watchMaterial, true);
      await page.goto(origin, {timeout: stepTimeout});
      const frame = page.frames().find(candidate => candidate.parentFrame() === page.mainFrame()
        && candidate.url().startsWith(origin + prefix));
      if (!frame) throw Error('Der geprüfte Materialeinstieg konnte nicht geladen werden.');
      if (manifest.displayDensity) {
        const problem = await frame.evaluate(mode => {
          const paint = document.querySelectorAll("[data-tafelraum-paint]");
          const canvas = document.querySelector("canvas");
          if (mode === "native" && (canvas || paint.length)) return "Canvas oder Zeichenebene benötigt v1.";
          if (mode === "v1" && !paint.length && !document.querySelector('body > div[data-tafelraum-surface]')) return "Gemeinsame Fläche oder passive Zeichenebene fehlt.";
          if (canvas && typeof window.tafelraumDisplay?.redraw !== "function")
            return "window.tafelraumDisplay.redraw fehlt.";
          for (const surface of document.querySelectorAll("canvas")) {
            if (!surface.parentElement?.closest("[data-tafelraum-paint]"))
              return "Canvas benötigt eine eigene passive Zeichenebene.";
          }
          const controls = "html,body,button,a[href],input,textarea,select,[contenteditable],[data-tafelraum-interactive]";
          for (const layer of paint) {
            if (layer.matches(controls + ",canvas") || layer.querySelector(controls + ",[data-tafelraum-paint]"))
              return "Zeichenebenen müssen passiv und getrennt bleiben.";
          }
        }, manifest.displayDensity);
        if (problem) throw Error("displayDensity: " + problem);
      }
      if (verifyZoom) await verifyMaterialZoom(frame, manifest, verifyZoom === 'new');
      const report = {viewport: size};
      report.results = await runActions({page, frame, actions, workspace, signal: active,
        inspection: {report, missing, sceneCheckFrom, multiple: Boolean(viewports)}});
      const last = report.results.at(-1);
      if (!viewports && last?.type === 'expect' && last.executed === false) {
        await checkWorkspace();
        report.failureScreenshot = (await screenshot(frame, workspace, active)).path;
      }
      if (viewports) {
        if (frame.isDetached()) throw Error('Materialframe gewechselt.');
        report.layout = await frame.evaluate(layoutHints);
        report.png = (await page.screenshot({timeout: stepTimeout, scale: 'css'})).toString('base64');
      }
      return report;
    }
    if (!viewports) {
      const report = await inspect(size, 0);
      await checkWorkspace();
      return {material, ...report};
    }
    const runs = await Promise.all(viewports.map(inspect));
    const {processImages} = await import('./image-raster.mjs');
    const blank = await context.newPage();
    const sheet = await blank.evaluate(processImages, {images: runs.map(run => run.png),
      options: {action: 'sheet', columns: 2, width: 640, height: 408, padding: 4}});
    for (const run of runs) delete run.png;
    await checkWorkspace();
    const overview = await saveScreenshot(Buffer.from(sheet.files[0].png, 'base64'), workspace, active);
    await checkWorkspace();
    return {material, runs, overview: overview.path};
  } catch (error) {
    active.throwIfAborted();
    throw error;
  } finally {
    active.removeEventListener('abort', close);
    await close();
    await rm(work, {recursive: true, force: true});
  }
}
