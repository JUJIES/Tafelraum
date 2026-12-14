// Development only. Serve the package inventory in memory, without a file: origin or a server.
import {renderSample, sceneSamples} from '../experiments/agent-integration/explanation-samples.mjs';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {listInteractiveMaterialFiles} from '../prototypes/surface-shell-a-b/interactive-material.mjs';
import {mediaByteResponse} from '../prototypes/surface-shell-a-b/archive-server.mjs';
import {checkInteractiveMaterial} from './check-interactive-material.mjs';

export async function checkExplanationBrowser(browser, directory, inspect) {
  const {entry} = await checkInteractiveMaterial({sourceDirectory:directory});
  const files = new Map();
  for (const {path:name, mimeType} of await listInteractiveMaterialFiles(directory)) {
    files.set(name, {contentType:mimeType, body:await readFile(path.join(directory,name))});
  }
  const origin = 'https://explanation.invalid';
  const context = await browser.newContext({offline:true, serviceWorkers:'block'});
  try {
    const errors = new Set();
    context.on('weberror', event => errors.add(event.error().message));
    context.on('requestfailed', request => {
      // Chromium cancels the metadata range when it has read enough. A real
      // decoding failure is reported by the media element's error listener.
      if (request.resourceType() === 'media' && request.headers().range &&
          request.failure()?.errorText === 'net::ERR_ABORTED') return;
      errors.add(request.url());
    });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      let file;
      try { if (url.origin === origin) file = files.get(decodeURIComponent(url.pathname.slice(1))); }
      catch { /* Malformed escapes are also missing resources. */ }
      if (!file) {
        errors.add(url.href);
        return route.abort();
      }
      const response = /^(audio|video)\//.test(file.contentType)
        ? mediaByteResponse(file.body, route.request().headers().range) : file;
      return route.fulfill({...response, contentType:file.contentType, headers:{...response.headers, 'Content-Security-Policy':
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; font-src 'self'"}});
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.resourceErrors = [];
      window.addEventListener('error', ({target}) => {
        if (target instanceof Element) window.resourceErrors.push(target.outerHTML.slice(0,250));
      }, true);
      document.addEventListener('securitypolicyviolation', e => window.resourceErrors.push(e.blockedURI));
    });
    await page.goto(origin+'/'+entry);
    const count = await page.evaluate(() => window.lesson.scenes.length);
    const sample = async (index, progress) => {
      const failures = await page.evaluate(renderSample, [index,progress]);
      for (const failure of [...failures, ...await page.evaluate(() => window.resourceErrors)]) errors.add(failure);
      if (errors.size) throw Error(`Szene ${index+1} bei ${progress}: ${[...errors].join(', ')}`);
      await inspect?.(page,index,progress);
    };
    for (const {index, progress} of sceneSamples(0, count)) await sample(index, progress);
  } finally {
    await context.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const require = createRequire(new URL('../prototypes/surface-shell-a-b/package.json',import.meta.url));
  const browser = await require('playwright')[process.argv[3] ?? 'chromium'].launch();
  try { await checkExplanationBrowser(browser,process.argv[2]); }
  finally { await browser.close(); }
}
