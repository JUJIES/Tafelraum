import {playwrightModule} from './host-layout.mjs';
const {chromium} = await import(playwrightModule);
import {runActions} from './material-browser.mjs';

// Only the lab owns a teacher browser. Never attach to the user's browser,
// expose the top-level page, or resolve a frame by its user-supplied title.
export async function openLabTeacher(origin) {
  const browser = await chromium.launch({chromiumSandbox: true, env: {PATH: '/usr/bin:/bin'}});
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 940}, serviceWorkers: 'block', acceptDownloads: false});
    await page.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (request.frame() !== page.mainFrame()) {
        // The product redirects an initial lesson entry to its scoped capability URL.
        const entry = request.isNavigationRequest() && /^\/api\/archive\/lessons\/[^/]+\/materials\/interactive\/[^/]+\/.+/.test(url.pathname);
        if (request.method() !== 'GET' || (!entry && !url.pathname.startsWith('/__material/'))) return route.abort();
      }
      return route.continue();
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

export async function inspectEmbedded({lessons, page, path, actions, workspace, signal}) {
  if (!page) throw Error('Die Prüfung im eingebetteten Material benötigt die isolierte Laboransicht.');
  const lesson = lessons.targetId;
  await lessons.inspectCanvas(lesson);
  const {material} = await lessons.locateMaterial(lesson, path, signal);
  if (material.kind !== 'interactive') throw Error('Wähle ein interaktives Material.');
  const origin = new URL(page.url()).origin;
  const frames = page.frames().filter(frame => {
    if (frame.parentFrame() !== page.mainFrame()) return false;
    const url = new URL(frame.url());
    const [, prefix, token, id, item, ...entry] = url.pathname.split('/');
    return url.origin === origin && prefix === '__material' && /^[a-f0-9]{64}$/.test(token)
      && decodeURIComponent(id) === lesson && decodeURIComponent(item) === material.id
      && decodeURIComponent(entry.join('/')) === material.entry;
  });
  if (frames.length !== 1) throw Error('Das Material muss genau einmal sichtbar auf dem geöffneten Canvas liegen.');
  const results = await runActions({page, frame: frames[0], actions, workspace, signal});
  if ((await lessons.context()).id !== lesson) throw Error('Stunde während der Prüfung gewechselt.');
  return {lesson, path, results};
}
