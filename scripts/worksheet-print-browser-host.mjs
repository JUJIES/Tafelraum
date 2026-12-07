import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const app = fileURLToPath(new URL('../prototypes/surface-shell-a-b/',import.meta.url));

// Bundle the real top-level path without running app plugins or a local server.
// Only the browser dialog is replaced. Playwright prints the mounted host DOM.
export async function compilePrintHost() {
  const require = createRequire(path.join(app,'package.json'));
  const {build} = await import(require.resolve('vite'));
  const [{output}] = await build({root:app,configFile:false,logLevel:'error',publicDir:false,
    build:{write:false,lib:{entry:path.join(app,'src/canvas/interactive-html-print.ts'),formats:['es']}}});
  return output.find(chunk=>chunk.isEntry).code;
}

export async function printHost(browser, module) {
  module ??= await compilePrintHost();
  const page = await browser.newPage();
  const origin = 'http://print.test';
  let folder;
  await page.route('**/*',async route=>{
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') return route.fulfill({contentType:'text/html',body:
      '<!doctype html><html lang="de" data-theme="light"><head><title>Host</title></head><body class="host" data-print-id="host"><div>Canvas</div></body></html>'});
    if (url.pathname === '/print.js') return route.fulfill({contentType:'text/javascript',body:module});
    const file = path.resolve(folder,decodeURIComponent(url.pathname.slice(1)));
    if (!file.startsWith(folder+path.sep)) return route.abort();
    return route.fulfill({path:file});
  });
  await page.goto(origin);
  await page.evaluate(async()=>{
    const {openInteractiveHtmlPrintDialog} = await import('/print.js');
    window.runPrint = (entry,orientation,abort) => {
      window.print = () => { if (abort) throw Error('Dialog cancelled'); };
      return openInteractiveHtmlPrintDialog('/'+entry,'Proof',orientation,'Version/18.6 Safari/605.1.15');
    };
  });
  const snapshot = () => page.evaluate(()=>document.documentElement.outerHTML);
  const original = await snapshot();
  return {
    page,
    async mount(directory,manifest,abort=false) {
      folder = directory;
      await page.evaluate(args=>window.runPrint(...args),[manifest.print.entry,manifest.print.orientation,abort]);
    },
    async cleaned() {
      assert.equal(await snapshot(),original);
    },
    async render(pdf) {
      await page.pdf({path:pdf,printBackground:true,preferCSSPageSize:true});
      await page.waitForFunction(()=>!document.querySelector('[data-tafelraum-print-isolation]'));
      assert.equal(await snapshot(),original);
    },
  };
}
