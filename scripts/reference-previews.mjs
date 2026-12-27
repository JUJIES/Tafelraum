// Refresh one reviewed first page or initial screen per curated package.
import {lstat, readFile, realpath, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {agentKitFilesFor} from '../prototypes/surface-shell-a-b/agent-kit-contract.mjs';
import {syncPreviews} from './preview-inventory.mjs';

async function renderPackage(browser, repository, manifestPath, sources) {
  const file = path.join(repository, manifestPath);
  const manifest = JSON.parse(await readFile(file,'utf8'));
  const allowed = new Set(sources.map(source=>pathToFileURL(path.join(repository,source)).href));
  const entry = new URL(manifest.entry,pathToFileURL(file));
  if (!allowed.has(entry.href)) throw Error('Missing reference entry ' + entry);
  const page = await browser.newPage({offline:true, serviceWorkers:'block',
    viewport:manifest.print ? {width:794,height:1123} : manifest.defaultViewport, deviceScaleFactor:0.6});
  try {
    const errors = [];
    page.on('requestfailed', r => errors.push(r.url()));
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => allowed.has(route.request().url()) ? route.continue() : route.abort());
    await page.goto(entry.href);
    await page.evaluate(() => document.fonts.ready);
    const first = manifest.print ? page.locator('[data-tafelraum-page]').first() : page;
    const image = await first.screenshot({animations:'disabled',timeout:5000});
    if (errors.length) throw Error(manifestPath + ' ' + errors.join(', '));
    return image;
  } finally { await page.close(); }
}

async function packages(repository, options) {
  repository = await realpath(repository);
  const prefix = 'docs/agent-references/';
  const inventory = path.join(repository,prefix,'files.json');
  if (await realpath(inventory) !== inventory || (await lstat(inventory)).nlink !== 1) throw Error('Unsafe preview inventory');
  const files = JSON.parse(await readFile(inventory,'utf8'));
  agentKitFilesFor(files);
  const sources = files.filter(name=>!name.startsWith('previews/'));
  const previews = [];
  const entries = sources.filter(f=>f.endsWith('/manifest.json')).sort().map(file=>{
    const dir = path.posix.dirname(file);
    const preview = 'previews/'+dir+'.png';
    previews.push(preview);
    const inputs = sources.filter(f=>f.startsWith(dir+'/')).map(f=>prefix+f);
    return {path:prefix+preview, sources:inputs,
      render:browser=>renderPackage(browser,repository,prefix+file,inputs)};
  });
  const expected = [...sources,...previews].sort();
  agentKitFilesFor(expected);
  const stale = JSON.stringify(expected) !== JSON.stringify(files);
  if (stale && options.check) throw Error('Stale preview inventory. Run node scripts/reference-previews.mjs');
  const result = await syncPreviews(repository,{...options,entries,renderer:import.meta.url,
    receipt:'docs/agent-kit/reference-previews.json'});
  if (stale) await writeFile(inventory,JSON.stringify(expected,null,2)+'\n');
  return result;
}

export const checkReferencePreviews = repository => packages(repository,{check:true});
export const refreshReferencePreviews = (repository,options={}) => packages(repository,options);

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const repository = fileURLToPath(new URL('../',import.meta.url));
  const args = process.argv.slice(2);
  if (args.some(arg=>!['--check','--force','--chrome'].includes(arg)) || (args.includes('--check') && args.length!==1))
    throw Error('node scripts/reference-previews.mjs [--check | --force] [--chrome]');
  const check = args.includes('--check');
  const chrome = args.includes('--chrome');
  const options = {chrome,force:chrome || args.includes('--force')};
  const {checkVideoPreviews,refreshVideoPreviews} = await import('./video-reference-previews.mjs');
  console.log('Materials',await (check ? checkReferencePreviews(repository) : refreshReferencePreviews(repository,options)));
  console.log('Videos',await (check ? checkVideoPreviews(repository) : refreshVideoPreviews(repository,options)));
}
