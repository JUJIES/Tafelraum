import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

const {chromium} = createRequire(new URL('../prototypes/surface-shell-a-b/package.json', import.meta.url))('playwright');
const root = new URL('../docs/agent-references/', import.meta.url);
const read = async file => JSON.parse(await readFile(new URL(file, root), 'utf8'));
const state = page => page.evaluate(() => window.tafelraumLive.getState());
const events = page => page.evaluate(() => window.changes);

test('digital references support retry, two-way state transfer, reopen and reset offline', async t => {
  const files = await read('files.json');
  // Ubuntu's AppArmor policy permits the system Chrome sandbox.
  const channel = process.env.TAFELRAUM_REFERENCE_BROWSER === 'chrome' ? 'chrome' : undefined;
  const browser = await chromium.launch({chromiumSandbox:true, channel});
  t.after(() => browser.close());
  for (const [id, actions, success] of [
    ['digital-pairs', 'words0 meanings1 meanings0 words1 meanings1 words2 meanings2 words3 meanings3', /Alle Paare stimmen/],
    ['digital-order', 'check step0 step1 step1 step3 step2 step3 check', /Richtig/],
    ['digital-coach', 'opinion fact next opinion next fact', /Geschafft/],
  ]) await t.test(id, async () => {
    assert.ok(files.includes(id+'/manifest.json'));
    assert.ok(files.includes('previews/'+id+'.png'));
    const manifest = await read(id+'/manifest.json');
    const context = await browser.newContext({offline:true, serviceWorkers:'block', viewport:manifest.defaultViewport});
    await context.addInitScript(() => {
      window.changes = 0;
      window.addEventListener('tafelraum:statechange', () => window.changes++);
    });
    let from = await context.newPage(), to = await context.newPage();
    for (const page of [from,to]) await page.goto(new URL(id+'/'+manifest.entry, root).href);
    const start = await state(from);
    async function transfer() {
      const value = await state(from), before = await events(to);
      await to.evaluate(v => window.tafelraumLive.applyState(v), value);
      assert.deepEqual(await state(to), value);
      assert.equal(await to.locator('body').innerText(), await from.locator('body').innerText());
      assert.equal(await events(to), before);
      [from,to] = [to,from];
    }
    for (const action of actions.split(' ')) {
      const before = await events(from);
      await from.locator('#'+action).click({timeout:3000});
      assert.equal(await events(from), before+1);
      await transfer();
    }
    assert.match(await from.locator('#message').innerText(), success);
    await to.reload();
    await transfer();
    await from.locator('#reset').click();
    await transfer();
    assert.deepEqual(await state(from), start);
    await context.close();
  });
});
