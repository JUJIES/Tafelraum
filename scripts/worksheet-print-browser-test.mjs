// Regression check for the shipped examples, not native print acceptance.
// Run after building the agent kit. Requires Playwright Chromium and Poppler.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {promisify} from 'node:util';

const app = fileURLToPath(new URL('../prototypes/surface-shell-a-b/',import.meta.url));
const require = createRequire(path.join(app,'package.json'));
const {chromium} = require('playwright');
const {build} = await import(require.resolve('vite'));
const kit = process.argv[2] ? path.resolve(process.argv[2]) : path.join(app,'agent-kit');
const json = async file => JSON.parse(await readFile(file,'utf8'));
const references = path.join(kit,'docs/agent-references');
const files = await json(path.join(references,'files.json'));
// Optional package paths exercise the same host plus tighter printable areas.
const requested = process.argv.slice(3).map(directory=>path.resolve(directory));
const starter = path.join(kit,'docs/agent-examples/starter-worksheet');
const folders = requested.length ? requested : [starter,
  ...files.filter(f=>f.endsWith('/manifest.json')).map(f=>path.join(references,path.dirname(f)))];
const temporary = await mkdtemp(path.join(tmpdir(),'worksheet-proof-'));
const pdf = path.join(temporary,'proof.pdf');
const check = (directory,count) => promisify(execFile)(process.execPath,[
  path.join(kit,'scripts/check-interactive-material.mjs'),'--source-dir',directory,
  '--require-print','--print-pdf',pdf,'--pages',String(count)]);
// Bundle the real top-level path without running app plugins or a local server.
// Only the browser dialog is replaced. Playwright prints the mounted host DOM.
async function printHost(browser) {
  const [{output}] = await build({root:app,configFile:false,logLevel:'error',publicDir:false,
    build:{write:false,lib:{entry:path.join(app,'src/canvas/interactive-html-print.ts'),formats:['es']}}});
  const module = output.find(chunk=>chunk.isEntry).code;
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
    async render() {
      await page.pdf({path:pdf,printBackground:true,preferCSSPageSize:true});
      await page.waitForFunction(()=>!document.querySelector('[data-tafelraum-print-isolation]'));
      assert.equal(await snapshot(),original);
    },
  };
}

let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({viewport:{width:794,height:1123}});
  await page.route(/^https?:/,route=>route.abort());
  const host = await printHost(browser);
  let pages = 0;
  for (const directory of folders) {
    if(requested.length)await promisify(execFile)(process.execPath,[
      path.join(kit,'scripts/check-interactive-material.mjs'),'--source-dir',directory,'--require-print']);
    const manifest = await json(path.join(directory,'manifest.json'));
    await page.goto(pathToFileURL(path.join(directory,manifest.entry)).href);
    await page.emulateMedia({media:'print'});
    await page.evaluate(async()=>{
      await document.fonts.ready;
      await Promise.all(Array.from(document.images,img=>img.decode()));
    });
    const count = await page.locator('[data-tafelraum-page]').count();
    assert.ok(count>0,manifest.id);
    await page.pdf({path:pdf,printBackground:true,preferCSSPageSize:true});
    await check(directory,count);
    if(requested.length){
      for(const margin of [15,20]){
        const rule=await page.addStyleTag({content:'@page { size: A4 '+manifest.print.orientation+'; margin: '+margin+'mm 13mm !important; }'});
        try{
          await page.pdf({path:pdf,printBackground:true,preferCSSPageSize:true});
          await check(directory,count);
        }catch(error){
          throw new Error(manifest.id+' ('+margin+' mm): '+error.message,{cause:error});
        }finally{await rule.evaluate(node=>node.remove());}
      }
    }
    await host.mount(directory,manifest);
    await host.render();
    await check(directory,count);
    pages += count;
  }
  for (const [content,reason] of [
    ['<p>First</p><p style="break-before:page">Unexpected</p>',/statt 1 Seiten/],
    ['',/Leere Seite/],
    ['<p style="margin:0">Too close</p>',/A4-Rand/],
  ]) {
    await page.setContent('<style>@page{size:A4;margin:0}body{margin:0}</style>'+content);
    await page.pdf({path:pdf,preferCSSPageSize:true});
    await assert.rejects(check(starter,1),reason);
  }
  const fixture = path.join(temporary,'proof-sheet');
  await mkdir(fixture);
  const manifest = {...await json(path.join(starter,'manifest.json')),id:'proof-sheet'};
  const save = () => writeFile(path.join(fixture,'manifest.json'),JSON.stringify(manifest));
  await save();
  await writeFile(path.join(fixture,manifest.entry),`<!doctype html>
    <html class="paper" lang="fr" data-theme="dark" style="display:none"><head>
    <style>@page{size:A4;margin:15mm}html.paper body.sheet[data-print-mode="two"] .page+.page{break-before:page}</style>
    </head><body class="host sheet tafelraum-reserved" dir="ltr" data-print-mode="two" data-print-id="other"
    onclick="throw 1" style="display:none" id="other" data-toolbar="other">
    <section data-tafelraum-page class="page">First<input></section>
    <section data-tafelraum-page class="page">Second</section></body></html>`);
  await host.mount(fixture,manifest);
  assert.deepEqual(await host.page.evaluate(()=>[document.documentElement,document.body].map(element=>
    Object.fromEntries([...element.attributes].map(a=>[a.name,a.value])))), [
      {lang:'de','data-theme':'light',class:'paper'},
      {class:'host sheet',dir:'ltr','data-print-id':'host','data-print-mode':'two'},
    ]);
  await host.render();
  await check(fixture,2);
  await assert.rejects(host.mount(fixture,manifest,true),/Dialog cancelled/);
  await host.cleaned();
  await host.mount(fixture,manifest);
  await host.page.evaluate(()=>{
    document.body.classList.add('new-host-state');
    document.body.dir='rtl';
    window.dispatchEvent(new Event('afterprint'));
  });
  assert.deepEqual(await host.page.evaluate(()=>[document.body.className,document.body.dir]),['host new-host-state','rtl']);

  const portrait = path.join(temporary,'portrait.pdf'), landscape = path.join(temporary,'landscape.pdf');
  for (const [orientation,file] of [['portrait',portrait],['landscape',landscape]]) {
    await page.setContent(`<style>@page{size:A4 ${orientation};margin:15mm}</style>Orientation control`);
    await page.pdf({path:file,preferCSSPageSize:true});
    await writeFile(pdf,await readFile(file));
    await check(fixture,1);
    manifest.print.orientation = orientation==='portrait' ? 'landscape' : 'portrait';
    await save();
    await assert.rejects(check(fixture,1),/A4-Ausrichtung/);
  }
  // A full-height worksheet may fit the default dialog but overflow after a printer switch.
  manifest.print.orientation='landscape';
  await save();
  await page.setContent('<style>@page{size:A4 landscape;margin:10mm 13mm}body{margin:0}</style><div style="height:181mm">First</div><div>Last</div>');
  await page.pdf({path:pdf,preferCSSPageSize:true});
  await check(fixture,1);
  await page.addStyleTag({content:'@page{size:A4 landscape;margin:15mm 13mm !important}'});
  await page.pdf({path:pdf,preferCSSPageSize:true});
  await assert.rejects(check(fixture,1),/statt 1 Seiten/);
  manifest.print.orientation='portrait';
  await save();
  await rm(pdf);
  await promisify(execFile)('pdfunite',[portrait,landscape,pdf]);
  await assert.rejects(check(fixture,2),/page-2.*A4-Ausrichtung/);
  if(requested.length)console.log('Additional 15 mm and 20 mm vertical margin checks passed.');
  console.log(folders.length+' worksheets, '+pages+' pages. Original and top-level print verified. Cleanup, orientation, overflow, blank and margin controls passed.');
} finally {
  await browser?.close();
  await rm(temporary,{recursive:true,force:true});
}
