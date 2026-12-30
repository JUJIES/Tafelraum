import assert from 'node:assert/strict';

// The class and its lesson were just restored by the normal archive UI. Each
// engine reuses that navigation state but gets a fresh page and IndexedDB.
export async function checkRestoredLessonSwitch(browser, storageState, origin, target, outcome) {
  const context = await browser.newContext({storageState, viewport:{width:1280,height:900}});
  const page = await context.newPage();
  const sourceBoard = origin + '/api/archive/lessons/lesson-start/board';
  const targetBoard = origin + '/api/archive/lessons/' + target.id + '/board';
  const row = page.locator('.lesson-link').filter({has:page.getByText(target.title, {exact:true})});
  const waiting = page.getByRole('status').filter({hasText:'Tafel wird geladen'});
  const saveError = page.getByRole('alert').filter({hasText:'Die aktuelle Stunde konnte nicht gespeichert werden'});
  const notReady = page.getByRole('alert').filter({hasText:'Die Tafel ist noch nicht bereit'});
  const hold = Promise.withResolvers();
  const requests = [];
  const initialRead = 'initial source board GET';
  const sourceSave = 'outgoing board confirmation';
  const targetRead = 'restored lesson board GET';
  const pendingBoardResponses = new Set([initialRead]);
  const matchBoardResponse = (label, matches) => {
    if (matches) pendingBoardResponses.delete(label);
    return matches;
  };
  try {
    await Promise.all([
      page.waitForResponse(r => matchBoardResponse(initialRead,
        r.url() === sourceBoard && r.request().method() === 'GET')),
      page.goto(origin),
    ]);
    await row.waitFor();
    await page.route(sourceBoard, async route => {
      if (route.request().method() === 'GET') {
        await hold.promise;
        if (outcome === 'read-error') {
          await route.fulfill({status:503, json:{error:'Prüfarchiv vorübergehend nicht lesbar'}});
          return;
        }
      }
      await route.continue();
    });
    page.on('request', request => {
      if ([sourceBoard, targetBoard].includes(request.url())) requests.push([request.url(), request.method()]);
    });
    const reading = page.waitForRequest(r => r.url() === sourceBoard && r.method() === 'GET');
    await page.reload({waitUntil:'domcontentloaded'});
    await row.waitFor();
    await reading;
    await row.click();
    await waiting.or(saveError).first().waitFor();
    if (await saveError.isVisible()) assert.fail(await saveError.innerText());
    await waiting.waitFor();
    await page.getByRole('heading', {name:'Erster Unterricht',exact:true}).waitFor();
    assert.ok(requests.every(([url, method]) => url === sourceBoard && method === 'GET'));
    if (outcome === 'target-trashed') {
      const confirmedTrash = present => page.waitForResponse(r => r.url() === origin + '/api/archive' &&
        r.request().method() === 'PUT' && r.ok() &&
        r.request().postDataJSON().catalog.trash.some(item => item.id === target.id) === present);
      await row.click({button:'right'});
      page.once('dialog', dialog => dialog.accept());
      await Promise.all([confirmedTrash(true), page.getByRole('menuitem', {name:'Löschen',exact:true}).click()]);
      await row.waitFor({state:'detached'});
      await waiting.waitFor();
      hold.resolve();
      await waiting.waitFor({state:'detached'});
      await page.getByRole('heading', {name:'Erster Unterricht',exact:true}).waitFor();
      assert.ok(requests.every(([url, method]) => url === sourceBoard && method === 'GET'));
      const restore = page.getByRole('button', {name:target.title + ' wiederherstellen',exact:true});
      if (!await restore.isVisible()) await page.locator('.archive-trash summary').click();
      await Promise.all([confirmedTrash(false), restore.click()]);
      return;
    }
    if (outcome === 'read-error') {
      hold.resolve();
      // A rejected initial read unmounts the editor. Only a slow read uses notReady.
      const failure = page.getByRole('dialog', {name:'Die Tafel konnte nicht geöffnet werden.'});
      await failure.getByRole('alert').filter({hasText:'Prüfarchiv vorübergehend nicht lesbar'}).waitFor();
      await failure.getByRole('button', {name:'Erneut versuchen', exact:true}).waitFor();
      assert.equal(await page.locator('.canvas-engine').count(), 0);
      await waiting.waitFor({state:'detached'});
      assert.equal(await saveError.count(), 0);
      assert.ok(requests.every(([url, method]) => url === sourceBoard && method === 'GET'));
      await page.getByRole('heading', {name:'Erster Unterricht',exact:true}).waitFor();
      return;
    }
    if (outcome === 'timeout') {
      await notReady.waitFor();
      await waiting.waitFor({state:'detached'});
      await page.getByRole('heading', {name:'Erster Unterricht',exact:true}).waitFor();
      assert.ok(requests.every(([url, method]) => url === sourceBoard && method === 'GET'));
      // A new click after the bounded cancellation can start another switch.
      await row.click();
      await waiting.waitFor();
    }
    pendingBoardResponses.add(sourceSave);
    pendingBoardResponses.add(targetRead);
    await Promise.all([
      page.waitForResponse(r => matchBoardResponse(sourceSave,
        r.url() === sourceBoard && ['PUT', 'POST'].includes(r.request().method()))).then(response => {
        assert.ok(response.ok(), `Outgoing board confirmation returned HTTP ${response.status()}`);
      }),
      page.waitForResponse(r => matchBoardResponse(targetRead,
        r.url() === targetBoard && r.request().method() === 'GET')),
      Promise.resolve().then(() => hold.resolve()),
    ]);
    await page.getByRole('heading', {name:target.title,exact:true}).waitFor();
    await page.waitForFunction(id => localStorage.getItem('surface-lab-active-lesson') === id, target.id);
    await row.and(page.locator('[aria-current="page"]')).waitFor();
    const savedSource = requests.findIndex(([url, method]) => url === sourceBoard && ['PUT', 'POST'].includes(method));
    assert.ok(savedSource >= 0 && savedSource < requests.findIndex(([url]) => url === targetBoard));
    assert.equal(await saveError.count(), 0);
  } catch (error) {
    if (error?.name === 'TimeoutError' && error.message.startsWith('page.waitForResponse:') && pendingBoardResponses.size) {
      throw new Error(`Missing board responses: ${[...pendingBoardResponses].join(', ')}. ${error.message}`, {cause:error});
    }
    throw error;
  } finally {
    hold.resolve();
    await context.close();
  }
}
