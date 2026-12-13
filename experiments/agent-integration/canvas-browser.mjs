import {playwrightModule, serverModule} from './host-layout.mjs';
import {runActions, serveSnapshotAsset} from './material-browser.mjs';
import {withMaterialSnapshot} from './workspace-material.mjs';

const {chromium} = await import(playwrightModule);
const {interactiveMaterialFolderName, listInteractiveMaterialFiles, readInteractiveMaterialPackage} = await import(serverModule('interactive-material.mjs'));
const labPages = new WeakMap();

// The lab must never forward these URLs to the product's path-based file server.
function materialRoute(url) {
  const match = /^\/api\/archive\/lessons\/([^/]+)\/materials\/interactive\/([^/]+)\/(.+)$/.exec(url.pathname);
  if (!match) return undefined;
  try {
    const [, lesson, material, resource] = match;
    return {lesson: decodeURIComponent(lesson), material: decodeURIComponent(material), resource: decodeURIComponent(resource)};
  } catch {
    return undefined;
  }
}

// Only the lab owns a browser. Material frames start with a placeholder until
// the tool binds one visible frame to a checked snapshot for the operation.
export async function openLabTeacher(origin, lessons) {
  const browser = await chromium.launch({chromiumSandbox: true, env: {PATH: '/usr/bin:/bin'}});
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 940}, serviceWorkers: 'block', acceptDownloads: false});
    const snapshots = new Map();
    labPages.set(page, snapshots);
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || url.pathname.startsWith('/__material/')) return route.abort();
      const asset = materialRoute(url);
      const frame = request.frame();
      if (frame === page.mainFrame()) {
        if (!asset) return route.continue();
        // HTML compatibility checks may read the active lesson's entry only.
        // As for embedded inspection, serve an isolated snapshot, never the archive path.
        if (!lessons || request.method() !== 'GET' || request.resourceType() !== 'fetch') return route.abort();
        try {
          if ((await lessons.context({navigationOnly: true})).id !== asset.lesson) return route.abort();
          const path = interactiveMaterialFolderName + '/' + asset.material;
          const {material, sourceRoot, sourcePath, stagingRoot} = await lessons.locateMaterial(asset.lesson, path);
          if (material.kind !== 'interactive' || material.entry !== asset.resource) return route.abort();
          return await withMaterialSnapshot({sourceRoot, sourcePath, stagingRoot, packageFolder: true}, async directory => {
            const current = await readInteractiveMaterialPackage(directory, path);
            if (current.id !== asset.material || current.entry !== asset.resource) return route.abort();
            const file = (await listInteractiveMaterialFiles(directory)).find(item => item.path === current.entry);
            return file ? serveSnapshotAsset(route, directory, file) : route.abort();
          });
        } catch { return route.abort(); }
      }
      if (frame.parentFrame() !== page.mainFrame() || request.method() !== 'GET' || !asset) return route.abort();
      const snapshot = snapshots.get(frame);
      if (!snapshot) {
        if (!request.isNavigationRequest()) return route.abort();
        return route.fulfill({contentType: 'text/html', body: '<!doctype html>', headers: {
          'cache-control': 'no-store', 'content-security-policy': "sandbox allow-scripts; default-src 'none'",
        }});
      }
      if (snapshot.signal?.aborted || asset.lesson !== snapshot.lesson || asset.material !== snapshot.material
          || (request.isNavigationRequest() && asset.resource !== snapshot.entry)) return route.abort();
      const file = snapshot.inventory.get(asset.resource);
      if (!file) return route.abort();
      // Keep the staging alive through all started transfers, including media.
      const transfer = serveSnapshotAsset(route, snapshot.directory, file);
      snapshot.transfers.add(transfer);
      try {
        await transfer;
      } finally {
        snapshot.transfers.delete(transfer);
      }
    });
    await page.routeWebSocket(/.*/, socket => socket.close());
    const polling = page.waitForRequest(req => /^\/api\/teaching-agent\/sessions\/[^/]+\/poll$/.test(new URL(req.url()).pathname), {timeout: 10_000});
    await Promise.all([page.goto(origin), polling]);
    await page.waitForFunction(async () => {
      const res = await fetch('/api/canvas-agent/sessions', {headers: {'X-Tafelraum-Agent': '1'}});
      return (await res.json()).sessions.length === 1;
    }, undefined, {timeout: 10_000});
    return {page, close: () => browser.close()};
  } catch (error) {
    await browser.close();
    throw error;
  }
}

export async function inspectEmbedded({lessons, page, path, actions, workspace, signal, trackMaterial}) {
  const snapshots = labPages.get(page);
  if (!snapshots) throw Error('Die Prüfung im eingebetteten Material benötigt die isolierte Laboransicht.');
  const lesson = lessons.targetId;
  await lessons.inspectCanvas(lesson);
  const {material, sourceRoot, sourcePath, stagingRoot} = await lessons.locateMaterial(lesson, path, signal);
  if (material.kind !== 'interactive') throw Error('Wähle ein interaktives Material.');
  const origin = new URL(page.url()).origin;
  const frames = page.frames().filter(frame => {
    if (frame.parentFrame() !== page.mainFrame()) return false;
    const url = new URL(frame.url());
    const asset = materialRoute(url);
    return url.origin === origin && asset?.lesson === lesson && asset.material === material.id && asset.resource === material.entry;
  });
  if (frames.length !== 1) throw Error('Das Material muss genau einmal sichtbar auf dem geöffneten Canvas liegen.');
  const [frame] = frames;
  return withMaterialSnapshot({sourceRoot, sourcePath, packageFolder: true, signal, stagingRoot}, async (directory, version) => {
    await trackMaterial?.(lesson, path, version);
    const current = await readInteractiveMaterialPackage(directory, path);
    if (current.id !== material.id || current.entry !== material.entry) throw Error('Das Archivpaket wurde geändert.');
    const files = await listInteractiveMaterialFiles(directory);
    if (snapshots.has(frame)) throw Error('Für diesen Materialframe läuft bereits eine Prüfung.');
    signal?.throwIfAborted();
    if ((await lessons.context()).id !== lesson) throw Error('Stunde während der Prüfung gewechselt.');
    const transfers = new Set();
    snapshots.set(frame, {lesson, material: material.id, entry: material.entry, directory, signal, transfers,
      inventory: new Map(files.map(file => [file.path, file]))});
    try {
      await frame.goto(frame.url(), {timeout: 8_000});
      const results = await runActions({page, frame, actions, workspace, signal});
      if ((await lessons.context()).id !== lesson) throw Error('Stunde während der Prüfung gewechselt.');
      signal?.throwIfAborted();
      return {lesson, path, results};
    } finally {
      snapshots.delete(frame);
      await Promise.allSettled(transfers);
    }
  });
}
