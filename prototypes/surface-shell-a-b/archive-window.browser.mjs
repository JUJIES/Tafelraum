// Exercise native disclosure, real keyboard focus and the existing archive
// reorder handlers with a list much longer than the scroll viewport.
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {webkit, chromium} from 'playwright';
import {initializeEmptyArchive, createDesktopServer} from './desktop-server.mjs';
import {ensureLessonMaterialBases} from './archive-server.mjs';

for (const engine of [chromium, webkit]) {
  const root = await mkdtemp(join(tmpdir(), 'lesson-window-'));
  const archiveRoot = join(root, 'archive');
  let browser, server;
  try {
    await initializeEmptyArchive(archiveRoot);
    const file = join(archiveRoot, 'archive.json');
    const data = JSON.parse(await readFile(file, 'utf8'));
    for (let n = 1; n < 1500; n++) {
      const id = 'lesson-' + n;
      data.catalog.lessons.push({...data.catalog.lessons[0], id, materialBasis:undefined,
        title: n % 7 ? 'Lesson ' + n : 'A long title that wraps onto several lines in the archive ' + n,
        metadata: {scheduledFor:n % 3 ? null : '2026-03-19'}});
      data.catalog.lessonOrderBySeriesId['series-start'].push(id);
    }
    data.catalog = ensureLessonMaterialBases(data.catalog);
    await writeFile(file, JSON.stringify(data));
    server = await createDesktopServer({archiveRoot, webRoot:join(import.meta.dirname,'dist')});
    const origin = 'http://127.0.0.1:' + server.address().port;
    browser = await engine.launch();
    const page = await browser.newPage({viewport:{width:1200,height:800}, locale:'de-DE'});
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    const catalogSaved = () => page.waitForResponse(r => r.url() === origin + '/api/archive'
      && r.request().method() === 'PUT', {timeout:60000});
    const initial = catalogSaved();
    await page.goto(origin+'/?dev=1');
    const tree = page.locator('.archive-tree');
    const row = n => page.locator('[data-lesson-id="lesson-'+n+'"].lesson-link');
    const scroll = end => tree.evaluate((el,end) => {el.scrollTop = end ? el.scrollHeight : 0;}, end);
    await row(1).waitFor();
    await page.locator('.canvas-engine .excalidraw').waitFor();
    assert.equal((await initial).status(),200);
    await row(21).waitFor();
    assert.ok((await row(21).boundingBox()).height > 48);
    assert.equal(await row(21).locator('time').count(),1);
    assert.equal(await row(1499).count(),0);
    const summary = page.locator('.archive-series > summary').first();
    await summary.click();
    await row(1).waitFor({state:'hidden'});
    await summary.press('Enter');
    await row(1).waitFor();
    await page.waitForFunction(()=>document.querySelector('.archive-tree').scrollHeight > 70000);
    await scroll(true);
    await row(1499).waitFor();
    await row(21).waitFor({state:'detached'});
    assert.ok(await page.locator('.lesson-link').count() < 100);
    // Enter an unmounted block in each direction without relying on pointer scrolling.
    for (const [from,to] of [[15,16],[1499,1439]]) {
      await scroll(true);
      await row(1499).waitFor();
      await page.evaluate(({from,to}) => {
        document.querySelector('[data-lesson-id="lesson-'+from+'"]').focus({preventScroll:true});
        const gap = document.querySelectorAll('.archive-lesson-window')[Math.floor(to / 16)];
        if (gap.tabIndex !== 0) throw Error('Expected unmounted group');
        gap.focus({preventScroll:true});
      },{from,to});
      await page.waitForFunction(id => document.activeElement.dataset.lessonId === id, 'lesson-'+to);
    }
    await scroll(false);
    await row(1).click({button:'right'});
    await page.getByRole('menuitem',{name:'Umbenennen',exact:true}).click();
    const input = page.locator('.lesson-link-editor input');
    await input.fill('Still editing');
    await scroll(true);
    await row(1499).waitFor();
    assert.equal(await input.inputValue(),'Still editing');
    await input.press('Escape');
    await scroll(false);
    await row(19).waitFor();
    await row(19).evaluate(el => {
      window.dragData = new DataTransfer();
      el.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:window.dragData}));
    });
    await scroll(true);
    await row(1499).waitFor();
    assert.equal(await row(19).count(),1);
    const enter = async index => row(index).evaluate(el => !el.dispatchEvent(new DragEvent('dragenter',
      {bubbles:true,cancelable:true,clientY:el.getBoundingClientRect().bottom - 2,dataTransfer:window.dragData})));
    assert.ok(await enter(1498));
    assert.ok(await enter(1499));
    await row(1498).dispatchEvent('dragleave');
    await row(1499).evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    assert.equal(await row(1499).getAttribute('data-drop-position'), 'after');
    const saved = catalogSaved();
    await row(1499).evaluate(el => {
      const clientY = el.getBoundingClientRect().bottom - 2;
      for (const type of ['dragover','drop']) el.dispatchEvent(new DragEvent(type,
        {bubbles:true,cancelable:true,clientY,dataTransfer:window.dragData}));
    });
    assert.equal((await saved).status(),200);
    const order = JSON.parse(await readFile(file,'utf8')).catalog.lessonOrderBySeriesId['series-start'];
    assert.equal(order.length,1500);
    assert.equal(new Set(order).size,1500);
    assert.equal(order.at(-1),'lesson-19');
    // A linked profile must reload the saved order without writing its cache back.
    const writes = [];
    page.on('request', request => {
      if (request.url() === origin + '/api/archive' && request.method() === 'PUT') writes.push(request.url());
    });
    const refreshed = page.waitForResponse(r => r.url() === origin + '/api/archive'
      && r.request().method() === 'GET');
    await page.reload();
    assert.equal((await refreshed).status(),200);
    await row(1).waitFor();
    await scroll(true);
    await row(19).waitFor();
    assert.equal(await page.locator('.lesson-link').last().getAttribute('data-lesson-id'),'lesson-19');
    if (process.env.ARCHIVE_WINDOW_SHOT) {
      await row(19).scrollIntoViewIfNeeded();
      await tree.screenshot({path:join(process.env.ARCHIVE_WINDOW_SHOT,engine.name()+'.png')});
    }
    // Programmatic selection has no pointer scroll. The active block at
    // the opposite end stays mounted and must bring its new row into view.
    const distant = row(1);
    assert.ok(await distant.evaluate(el => el.getBoundingClientRect().bottom
      < el.closest('.archive-tree').getBoundingClientRect().top));
    await distant.evaluate(el => el.click());
    await page.waitForFunction(() => {
      const row = document.querySelector('.lesson-link[aria-current="page"][data-lesson-id="lesson-1"]');
      if (!row) return false;
      const rect = row.getBoundingClientRect(), tree = row.closest('.archive-tree').getBoundingClientRect();
      return rect.top >= tree.top - 1 && rect.bottom <= tree.bottom + 1;
    });
    assert.deepEqual(writes, []);
    assert.deepEqual(errors,[]);
    console.log(engine.name(), '1500 lessons, disclosure, wrapping, keyboard entry, editing, long drag and reload passed');
  } finally {
    await browser?.close();
    if (server) await new Promise(resolve => server.close(resolve));
    await rm(root,{recursive:true,force:true,maxRetries:5});
  }
}
