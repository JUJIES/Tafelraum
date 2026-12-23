// Refresh reviewed thumbnails when editing the curated collection, never in a chat.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
const {chromium} = createRequire(new URL('../prototypes/surface-shell-a-b/package.json', import.meta.url))('playwright');
const root = new URL('../docs/agent-references/', import.meta.url);
const inventory = new URL('files.json', root);
const files = JSON.parse(await readFile(inventory, 'utf8')).filter(f => !f.startsWith('previews/'));
const images = new Map();
const browser = await chromium.launch(process.argv.includes('--chrome') ? {channel:'chrome'} : {});
try {
  for (const file of files.filter(f => f.endsWith('/manifest.json'))) {
    const dir = dirname(file);
    const manifest = JSON.parse(await readFile(new URL(file, root), 'utf8'));
    const page = await browser.newPage({offline:true, serviceWorkers:'block', viewport:{width:794,height:1123}, deviceScaleFactor:0.6});
    const errors = [];
    page.on('requestfailed', r => errors.push(r.url()));
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => route.request().url().startsWith(new URL(dir+'/',root).href) ? route.continue() : route.abort());
    await page.goto(new URL(dir+'/'+manifest.entry, root).href);
    await page.evaluate(() => document.fonts.ready);
    const first = page.locator('[data-tafelraum-page]').first();
    const image = await first.screenshot({animations:'disabled',timeout:5000});
    if (errors.length || image.length > 240000) throw Error(dir + ' ' + errors.join(', '));
    images.set('previews/'+dir+'.png', image);
    await page.close();
  }
} finally { await browser.close(); }
await mkdir(new URL('previews/', root), {recursive:true});
for (const [file, image] of images) await writeFile(new URL(file, root), image);
await writeFile(inventory, JSON.stringify([...files,...images.keys()].sort(), null, 2)+'\n');
