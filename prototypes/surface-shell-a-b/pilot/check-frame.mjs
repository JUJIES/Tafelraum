// Compare actual pointer paints across the teacher and isolated practice frame.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { withTeacher, chooseWelcome, waitForReplacement } from './check-preview.mjs';

async function verify(engine, url) {
  const browser = await engine.launch();
  try {
    const dark = engine === webkit;
    const page = await browser.newPage({ viewport: dark ? {width:960,height:680} : {width:1320,height:840}, colorScheme:dark?'dark':'light' });
    const screen = async name => {
      if (process.env.PILOT_SCREEN) await page.screenshot({path:process.env.PILOT_SCREEN+'-'+engine.name()+'-'+name+'.png'});
    };
    page.setDefaultTimeout(16000);
    await page.goto(url);
    const paint = async button => {
      await button.hover();
      await page.waitForTimeout(200);
      return button.evaluate(el => {
        const css = getComputedStyle(el);
        return [css.backgroundColor,css.backgroundImage,css.getPropertyValue('--icon-tint')];
      });
    };
    const cap = page.locator('[data-ui="lessons"]');
    const reference = await paint(cap);
    assert.match(reference[1],/radial-gradient/);
    await cap.click();
    assert.deepEqual(await paint(page.locator('.lesson-picker-card header button')),reference);
    await chooseWelcome(page);
    const iframe = page.locator('.lesson-dialog.running iframe:not([inert])');
    await iframe.waitFor();
    const frame = page.frameLocator('.lesson-dialog iframe');
    assert.deepEqual(await paint(frame.locator('.guide-row button')),reference);
    await screen('welcome');
    await frame.getByRole('button',{name:'Vorführung starten'}).click();
    await frame.locator('.pil.goal').waitFor();
    assert.deepEqual(await paint(frame.locator('[data-guide-control="pause"]')),reference);
    await screen('pause');
    const old = await iframe.getAttribute('src');
    await frame.locator('.lesson-controls-switch').click();
    await frame.locator('.lesson-controls-list div button').last().click();
    await waitForReplacement(page,old);
    await page.mouse.move(0,0);
    for(const beat of ['archive','panel','toolbar','assistant']) {
      const area = frame.locator('.pil[data-beat="'+beat+'"] .guide-spot[data-panel]');
      await area.waitFor();
      await page.waitForTimeout(510);
      const style = await area.evaluate(el => {
        const glow = getComputedStyle(el,'::after');
        return [glow.backgroundImage,glow.boxShadow,Number(getComputedStyle(el).opacity)];
      });
      assert.match(style[0],/gradient/);
      assert.equal(style[1],'none');
      assert.ok(style[2]>.5);
      await screen(beat);
      if (beat === 'archive') {
        // The highlight only lasts until the simulated click. Observe the
        // change directly instead of sampling one particular animation frame.
        await frame.locator('#root').evaluate(root => new Promise((resolve, reject) => {
          const observer = new MutationObserver(records => {
            if (records.some(({ target }) => target.matches('button[aria-controls="archive-navigation"]'))) {
              clearTimeout(timer);
              observer.disconnect();
              resolve();
            }
          });
          const timer = setTimeout(() => {
            observer.disconnect();
            reject(Error('Missing simulated archive hover'));
          }, 8000);
          observer.observe(root, { subtree: true, attributeFilter: ['data-guide-hover'] });
        }));
      }
      if (beat === 'panel') assert.equal(await frame.locator('#root [data-guide-hover]').count(), 0);
    }
    assert.equal(await frame.locator('#root[inert]').count(),1);
    console.log(engine.name(),'shared hovers and live panel highlights passed');
  } finally { await browser.close(); }
}
await Promise.all([chromium,webkit].map(engine=>withTeacher(engine,verify)));
