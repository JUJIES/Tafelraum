// Compare actual pointer paints across the teacher and isolated practice frame.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { withTeacher, chooseWelcome, waitForReplacement, newPracticePage } from './check-preview.mjs';

async function verify(engine, url) {
  const browser = await engine.launch();
  try {
    const dark = engine === webkit;
    const page = await newPracticePage(browser, { viewport: dark ? {width:960,height:680} : {width:1320,height:840}, colorScheme:dark?'dark':'light' });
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
    const checkSelection = async root => {
      const hand = root.locator('.toolbar [data-tool="hand"][aria-pressed="true"]');
      await hand.locator('svg.primary-art').waitFor();
      await root.locator('.toolbar .tool-indicator').waitFor();
      const style = await hand.evaluate(button => {
        const marker = button.closest('.toolbar').querySelector('.tool-indicator');
        const rect = marker.getBoundingClientRect();
        const target = button.getBoundingClientRect();
        return {
          color: getComputedStyle(button.querySelector('svg.primary-art')).color,
          edge: getComputedStyle(marker).backgroundColor,
          size: [rect.width, rect.height],
          gap: rect.top - document.querySelector('.workspace').getBoundingClientRect().bottom,
          offset: Math.abs(rect.left + rect.width / 2 - target.left - target.width / 2),
        };
      });
      assert.equal(style.color, dark ? 'rgb(101, 198, 159)' : 'rgb(45, 139, 103)');
      assert.deepEqual(style.size, [22, 3]);
      assert.ok(Math.abs(style.gap - 6) < 0.1, 'Keep the tool marker inside the bottom dock');
      assert.notEqual(style.edge, 'rgba(0, 0, 0, 0)');
      assert.ok(style.offset < 1);
    };
    const cap = page.locator('[data-ui="lessons"]');
    const reference = await paint(cap);
    assert.match(reference[1],/radial-gradient/);
    await checkSelection(page);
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
    await checkSelection(frame);
    await screen('pause');
    const old = await iframe.getAttribute('src');
    await frame.locator('.lesson-controls-switch').click();
    await frame.locator('.lesson-controls-list div button').last().click();
    await waitForReplacement(page,old);
    await page.mouse.move(0,0);
    const guide = await (await iframe.elementHandle()).contentFrame();
    for(const beat of ['archive','panel','toolbar','assistant']) {
      // The material panel closes quickly. Sample the live pulse on a paint
      // frame instead of sleeping after a locator poll.
      const sample = await guide.waitForFunction(beat => {
        const el = document.querySelector('.pil[data-beat="'+beat+'"] .guide-spot[data-panel]');
        if (!el) return false;
        const panel = getComputedStyle(el);
        const rim = getComputedStyle(el,'::before');
        const pulse = getComputedStyle(el,'::after');
        const sides = style => ['Top', 'Right', 'Bottom', 'Left'].map(side => style['border' + side]);
        if (Number(panel.opacity) < .95 || Number(pulse.opacity) < .85) return false;
        return {
          rim: sides(rim), pulse: sides(pulse), opacity: Number(panel.opacity),
          edges: [rim, pulse].flatMap(s => [s.top, s.right, s.bottom, s.left]),
          wash: pulse.backgroundImage, radius: [panel.borderRadius, rim.borderRadius, pulse.borderRadius],
        };
      }, beat);
      const style = await sample.jsonValue();
      assert.match(style.rim[0], /^1px solid rgba?\(/);
      assert.deepEqual(style.rim, Array(4).fill(style.rim[0]));
      assert.deepEqual(style.pulse, style.rim);
      assert.deepEqual(style.edges, Array(8).fill('0px'));
      assert.equal(style.wash, 'none');
      assert.deepEqual(style.radius, Array(3).fill(style.radius[0]));
      assert.ok(style.opacity > .5);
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
