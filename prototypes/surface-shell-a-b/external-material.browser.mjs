// Run after the web build. Synthetic browser file transfers, no system clipboard access.
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {chromium, webkit} from 'playwright';
import {createDesktopServer} from './desktop-server.mjs';

const samples = await Promise.all([
  ['bild.png', 'image/png', 'pilot/tutorials/welcome/assets/einstieg.png'],
  ['blatt.pdf', 'application/pdf', 'pilot/tutorials/welcome/assets/uebung.pdf'],
  ['ton.mp3', 'audio/mpeg', 'pilot/tutorials/welcome/audio/bye.mp3'],
  ['film.mp4', 'video/mp4', '../../scripts/fixtures/agent-media/blue.mp4'],
].map(async ([name, mimeType, path]) => ({name, mimeType, buffer: await readFile(path)})));

async function paste(target, files) {
  return target.evaluate((node, entries) => {
    const data = new DataTransfer();
    for (const {name, mimeType, bytes} of entries)
      data.items.add(new File([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))], name, {type: mimeType}));
    const event = new ClipboardEvent('paste', {bubbles:true, cancelable:true, clipboardData:data});
    node.dispatchEvent(event);
    return event.defaultPrevented;
  }, files.map(({name,mimeType,buffer}) => ({name,mimeType,bytes:buffer.toString('base64')})));
}
async function run(browser, mode) {
  const archive = await mkdtemp(join(tmpdir(), 'tr-external-'));
  const server = await createDesktopServer({archiveRoot:archive, webRoot:resolve('dist')});
  const page = await browser.newPage({viewport:{width:1050,height:720},locale:'de-DE'});
  page.setDefaultTimeout(5000);
  const origin = 'http://127.0.0.1:' + server.address().port;
  const tray = page.locator('.lesson-material-panel[data-state=open]');
  const toggle = page.locator('button[data-chat-archive]');
  const board = page.locator('.canvas-engine');
  const log = (...args) => console.log(browser.browserType().name(),mode,...args);
  try {
    if (mode === 'drop-tray-fallback') await page.addInitScript(() => {
      const WorkerImpl = window.Worker;
      window.Worker = class extends WorkerImpl {
        constructor(url, options) {
          if (String(url).includes('image-decode.worker')) throw new Error('test: no image worker');
          super(url, options);
        }
      };
    });
    await page.goto(origin);
    await toggle.waitFor();
    await page.locator('button[data-chat-archive]:enabled').waitFor();
    const isTray = mode.includes('tray');
    if (isTray && mode !== 'drop-tray-button') { await toggle.click(); await tray.waitFor(); await page.waitForTimeout(330); }
    const target = mode === 'drop-tray-button' ? toggle : isTray ? tray.locator('.lesson-material-list') : board;
    const batch = mode === 'drop-tray-images' ? samples[0] : mode === 'drop-tray-documents' ? samples[1] : null;
    const files = batch ? Array.from({length:4}, (_, i) => ({...batch, name:i+'-'+batch.name}))
      : mode === 'drop-pdf' ? [samples[1]] : mode === 'paste-image' ? [samples[0]] : samples;
    if (mode === 'paste-body') {
      const field = page.locator('input[type=file]').first();
      assert.equal(await paste(field,files),false);
    }
    const uploads = [];
    page.on('response', r => {
      if (r.request().method() === 'PUT' && r.url().includes('/materials/file?')) uploads.push(r.status());
    });
    if (files.length === 1) {
      await page.evaluate(() => {
        new MutationObserver(() => {
          const image = document.querySelector('.material-flight canvas');
          if (image?.width && image.height) window.hasImportPreview = true;
        }).observe(document.body,{childList:true});
      });
    }
    if (mode.startsWith('paste')) {
      const handled = await paste(mode === 'paste-body' ? page.locator('body') : target,files);
      assert.ok(handled, 'paste claimed');
    } else await target.drop({files},mode === 'drop-tray-button' ? {} : {position:{x:110,y:120}});
    if (files.length === 1) await page.waitForFunction(() => window.hasImportPreview);
    if (!isTray) {
      await page.waitForFunction(() => document.querySelector('button[data-chat-archive]:enabled'));
      await toggle.click();
    }
    await tray.waitFor();
    const used = tray.locator('[data-used=true]');
    await tray.locator('[data-material-path]').nth(files.length-1).waitFor();
    if (batch || mode === 'drop-tray-fallback') {
      const workerImage = browser.browserType() === webkit && mode === 'drop-tray-images';
      const selector = workerImage || batch === samples[1] ? 'canvas' : 'img';
      const previews = tray.locator('.lesson-material-thumb ' + selector);
      await previews.nth(batch ? 3 : 0).waitFor();
      const sizes = await previews.evaluateAll(async nodes => Promise.all(nodes.map(async node => {
        if (node instanceof HTMLImageElement) await node.decode();
        const sample = document.createElement('canvas');
        sample.width = sample.height = 64;
        const ctx = sample.getContext('2d');
        ctx.drawImage(node,0,0,64,64);
        const pixels = ctx.getImageData(0,0,64,64).data;
        return [node.naturalWidth || node.width, node.naturalHeight || node.height,
          pixels.some((channel,i) => i%4===3 && channel>0 && pixels[i-1]<250)];
      })));
      assert.ok(sizes.every(([w,h,drawn]) => w && h && drawn), JSON.stringify(sizes));
      if (workerImage) assert.ok(sizes.every(([w,h]) => w===1280 && h===720));
    }
    if (!isTray) await used.nth(files.length-1).waitFor();
    else await page.waitForTimeout(500);
    assert.equal(await used.count(),isTray?0:files.length);
    assert.equal(uploads.length,files.length);
    assert.ok(uploads.every(status => status === 200 || status === 201));
    const inventory = await fetch(origin+'/api/archive/lessons/lesson-start/materials');
    assert.ok(inventory.ok);
    const entries = (await inventory.json()).materials;
    assert.deepEqual(entries.map(m=>m.name).sort(),files.map(f=>f.name).sort());
    assert.equal(await page.locator('.external-material-hint, .workspace.is-material-dragging').count(),0);
    log('archived',entries.length,'on board',await used.count());
  } finally {
    await page.close();
    await new Promise(done=>server.close(done));
    await rm(archive,{recursive:true,force:true});
  }
}
for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  try {
    for(const mode of ['drop-board','drop-tray','drop-tray-images','drop-tray-documents','drop-tray-fallback','paste-board','paste-tray','paste-body','drop-tray-button','drop-pdf','paste-image']){
      try { await run(browser,mode); } catch(error) {console.error(engine.name(),mode,error.message.slice(0,240)); process.exitCode=1;}
    }
  } finally {await browser.close();}
}
