import { previewUrl, chooseMaterials, newPracticePage } from './check-preview.mjs';
import { watchSync, checkSync } from './check-sync.mjs';
import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import timing from './tutorials/materials/timing.json' with { type: 'json' };

async function check(engine, drag) {
  const browser = await engine.launch();
  try {
    const page = await newPracticePage(browser, {
      viewport: drag ? { width: 1280, height: 800 } : { width: 1024, height: 690 },
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === '127.0.0.1' && url.port !== '49317' && url.port !== '49318')
        return route.continue();
      errors.push(url.origin);
      return route.abort();
    });
    page.setDefaultTimeout(6000);
    await watchSync(page);
    await page.goto(previewUrl);
    const trigger = page.getByRole('button', { name: 'Lektionen', exact: true });
    const frame = page.frameLocator('.lesson-dialog iframe[aria-label="Materialien platzieren"]');
    const open = async () => {
      await trigger.click();
      await chooseMaterials(page);
      await page.locator('.lesson-dialog.running iframe:not([inert])').waitFor();
      await frame.locator('.pil.welcome').waitFor();
    };
    const clips = new Set();
    page.on('response', (r) => {
      if (r.url().includes('.mp3') && r.ok()) clips.add(r.url().split('/').pop());
    });
    await page.addInitScript(() => {
      const create = AudioContext.prototype.createBufferSource;
      AudioContext.prototype.createBufferSource = function () {
        const source = create.call(this);
        const began = source.context.currentTime;
        source.addEventListener('ended', () => {
          if (source.context.currentTime - began >= source.buffer.duration - 0.1)
            console.info('ended ' + source.buffer.duration);
        });
        return source;
      };
    });
    let ended = 0;
    page.on('console', (msg) => {
      if (msg.text().startsWith('ended ')) ended++;
    });
    assert.equal(await trigger.innerText(), '');
    await open();
    const start = () => frame.getByRole('button', { name: /Übung starten/ }).click();
    await start();
    const steps = [
      'goal',
      'canvas',
      'tools',
      'open',
      'library',
      'panel',
      'compare',
      'purpose',
      'pick',
      'drag',
      'drop',
      'placed',
      'try',
    ];
    const surfaces = {
      canvas: '.workspace', compare: '.workspace',
      library: '.lesson-material-panel', panel: '.lesson-material-panel',
      purpose: '[data-material-path="Morgen.png"]', pick: '[data-material-path="Morgen.png"]',
      try: '[data-material-path="Nacht.png"]',
    };
    for (const [index, name] of steps.entries()) {
      await frame.locator('.pil.' + name).waitFor({ timeout: 22000 });
      assert.equal(ended, index, 'Playback before ' + name);
      if (name === 'tools') {
        const icons = frame.locator('[data-tool][data-guide-icon]');
        await icons.first().waitFor();
        await page.waitForTimeout(600);
        assert.equal(await icons.count(), await frame.locator('[data-ui="toolbar-items"] [data-tool]').count());
        assert.ok(await icons.evaluateAll(nodes => nodes.every(node =>
          getComputedStyle(node).filter === 'none' && getComputedStyle(node.firstElementChild).animationName === 'guide-icon-pulse')));
        assert.equal(await frame.locator('.guide-spot').evaluate(el => getComputedStyle(el).opacity), '0');
      } else if (name === 'open' || name === 'placed') {
        const icon = frame.locator(name === 'placed'
          ? '[data-material-path="Morgen.png"] .lesson-material-used[data-guide-icon] svg'
          : 'button[data-chat-archive][data-guide-icon] .fluent-toolbar-icon');
        await icon.waitFor();
        await page.waitForTimeout(600);
        assert.equal(await icon.evaluate(el => getComputedStyle(el).animationName), 'guide-icon-pulse');
        assert.equal(await frame.locator('.guide-spot').evaluate(el => getComputedStyle(el).opacity), '0');
      } else {
        await frame.locator('[data-guide-icon]').waitFor({ state: 'detached' });
      }
      if (surfaces[name]) {
        await page.waitForTimeout(700);
        if (name === 'compare') {
          assert.ok(await frame.locator('.lesson-material-panel[data-state="open"]').isVisible());
          await frame.locator('.pil.compare[data-beat="canvas"]').waitFor();
          await page.waitForTimeout(100);
        }
        const spot = frame.locator('.guide-spot');
        const ring = await spot.boundingBox();
        const area = await frame.locator(surfaces[name]).boundingBox();
        for (const key of ['x', 'y', 'width', 'height'])
          assert.ok(Math.abs(ring[key] - area[key]) < 1, 'Misaligned highlight at ' + name + ': ' + key);
        if (surfaces[name] === '.workspace') {
          assert.equal(await spot.evaluate(el => getComputedStyle(el, '::after').content), 'none');
          assert.equal(await frame.locator('.workspace').evaluate(el =>
            getComputedStyle(el, '::before').animationName), 'guide-light');
        } else {
          assert.equal(await spot.evaluate(el => getComputedStyle(el, '::after').animationName), 'guide-light');
        }
        if (['panel', 'compare', 'purpose'].includes(name)) {
          const shaded = await frame.locator('.lesson-material-panel').evaluate(el => {
            const shade = getComputedStyle(el, '::after');
            const pulse = getComputedStyle(el.closest('.workspace'), '::before');
            return shade.content !== 'none' && shade.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
              Number(pulse.zIndex) < Number(getComputedStyle(el).zIndex);
          });
          assert.equal(shaded, name === 'compare', 'Panel shading at ' + name);
        }
      }
      if (process.env.PILOT_SCREEN) {
        await page.waitForTimeout(1250);
        await page.screenshot({ path: process.env.PILOT_SCREEN + '-' + engine.name() + '-' + name + '.png' });
      }
    }
    await checkSync(frame, engine, timing);
    const night = frame.locator('[data-material-path="Nacht.png"]');
    assert.equal(await night.getAttribute('data-used'), null);
    if (drag) {
      const from = await night.boundingBox();
      const target = frame.locator('.guide-target');
      const before = await target.boundingBox();
      await page.mouse.move(380, 240);
      await page.mouse.wheel(0, 76);
      await page.waitForTimeout(400);
      const moved = await target.boundingBox();
      assert.ok(Math.abs(moved.y - before.y) > 30, JSON.stringify({before, moved}));
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, -60);
      await page.keyboard.up('Control');
      await page.waitForTimeout(400);
      const to = await target.boundingBox();
      assert.ok(Math.hypot(moved.x - to.x, moved.y - to.y) > 2, JSON.stringify({moved, to}));
      await page.mouse.move(from.x + 28, from.y + 28);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 32 });
      const ready = frame.locator('.guide-target.ready');
      await ready.waitFor();
      await page.mouse.move(to.x - 50, to.y + 30, { steps: 6 });
      await ready.waitFor({ state: 'detached' });
      await page.mouse.move(to.x + 30, to.y + 30, { steps: 6 });
      await ready.waitFor();
      await page.waitForTimeout(180);
      const flight = frame.locator('.material-flight');
      assert.equal(await flight.locator('canvas').count(), 1);
      const pos = await flight.boundingBox();
      assert.ok(Math.hypot(pos.x - to.x - 30, pos.y - to.y - 30) < 3, 'Card stays at the drop point');
      if (process.env.PILOT_SCREEN)
        await page.screenshot({ path: process.env.PILOT_SCREEN + '-glow.png' });
      await page.mouse.up();
    } else {
      await frame.getByLabel('Material schließen', { exact: true }).click();
      await frame.locator('.pil.reopen').waitFor();
      await frame.locator('button[data-chat-archive]').click();
      await night.locator('.lesson-material-insert').click();
    }
    await frame.locator('.pil.done').waitFor();
    await frame.locator('.material-flight').waitFor({state: 'detached'});
    await page.waitForTimeout(700);
    assert.ok(await frame.locator('.pil.done').isVisible());
    if (process.env.PILOT_SCREEN)
      await page.screenshot({ path: process.env.PILOT_SCREEN + '-' + engine.name() + '.png' });
    assert.ok(clips.size >= steps.length, 'Expected recorded speech requests');
    assert.ok(ended >= steps.length - 1, 'Expected completed voice lines: ' + ended);
    const old = await page.locator('.lesson-dialog iframe').getAttribute('src');
    if (drag) {
      await frame.getByText('Frei ausprobieren').click();
      await frame.locator('.topbar [aria-label="Zurück zur Tafel"]').click();
      await page.locator('.lesson-dialog iframe').waitFor({ state: 'detached' });
      await open();
    } else {
      await frame.locator('.lesson-controls-switch').click();
      await frame.getByRole('button',{name:'Von vorne'}).click();
    }
    await frame.locator('.pil.welcome').waitFor();
    assert.notEqual(await page.locator('.lesson-dialog iframe').getAttribute('src'), old);
    await page.locator('.lesson-dialog.running iframe:not([inert])').waitFor();
    assert.equal(await frame.locator('.guide-card button').count(), 2);
    await start();
    await frame.getByRole('button', { name: 'Ton ausschalten' }).click();
    await frame.getByRole('button', { name: 'Ton einschalten' }).waitFor();
    await frame.locator('.pil.canvas').waitFor({ timeout: 15000 });
    assert.equal(await frame.locator('[data-used=true]').count(), 0);
    await page.keyboard.press('Escape');
    await frame.locator('dialog[open]').getByRole('button', { name: 'Übung beenden', exact: true }).click();
    await page.locator('.lesson-dialog iframe').waitFor({ state: 'detached' });
    await trigger.waitFor();
    assert.equal(await page.locator('#root').getAttribute('inert'), null);
    await page.locator('button[data-chat-archive]').click();
    await page.getByText('Noch kein Material').waitFor();
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'passed');
  } finally {
    await browser.close();
  }
}
await Promise.all([check(chromium, true), check(webkit, false)]);
