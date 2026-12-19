import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';

async function check(engine, drag) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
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
    await page.goto('http://127.0.0.1:51985/');
    const trigger = page.getByRole('button', { name: 'Lektionen', exact: true });
    const frame = page.frameLocator('iframe[title="Tag und Nacht"]');
    const open = async () => {
      await trigger.click();
      await page.locator('.lesson-choice').click();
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
    for (const [index, name] of steps.entries()) {
      await frame.locator('.pil.' + name).waitFor({ timeout: 22000 });
      assert.equal(ended, index, 'Playback before ' + name);
      if (process.env.PILOT_SCREEN) {
        await page.waitForTimeout(1250);
        await page.screenshot({ path: process.env.PILOT_SCREEN + '-' + engine.name() + '-' + name + '.png' });
      }
    }
    const night = frame.locator('[data-material-path="Nacht.png"]');
    assert.equal(await night.getAttribute('data-used'), null);
    if (drag) {
      const from = await night.boundingBox();
      const to = await frame.locator('.guide-target').boundingBox();
      await page.mouse.move(from.x + 28, from.y + 28);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 32 });
      await page.mouse.up();
    } else {
      await frame.getByLabel('Material schließen', { exact: true }).click();
      await frame.locator('.pil.reopen').waitFor();
      await frame.locator('button[data-chat-archive]').click();
      await night.locator('.lesson-material-insert').click();
    }
    await frame.locator('.pil.done').waitFor();
    await page.waitForTimeout(700);
    assert.ok(await frame.locator('.pil.done').isVisible());
    if (process.env.PILOT_SCREEN)
      await page.screenshot({ path: process.env.PILOT_SCREEN + '-' + engine.name() + '.png' });
    assert.ok(clips.size >= steps.length, 'Expected recorded speech requests');
    assert.ok(ended >= steps.length - 1, 'Expected completed voice lines: ' + ended);
    const old = await page.locator('iframe[title]').getAttribute('src');
    if (drag) {
      await frame.getByText('Frei ausprobieren').click();
      await frame.locator('.topbar [aria-label="Zurück zur Tafel"]').click();
      await page.locator('iframe[title]').waitFor({ state: 'detached' });
      await open();
    } else await frame.getByLabel('Von vorne').click();
    await frame.locator('.pil.welcome').waitFor();
    assert.notEqual(await page.locator('iframe[title]').getAttribute('src'), old);
    await frame.getByRole('button', { name: 'Vorlesen' }).click();
    await start();
    await frame.locator('.pil.canvas').waitFor({ timeout: 15000 });
    assert.equal(await frame.locator('[data-used=true]').count(), 0);
    await page.keyboard.press('Escape');
    await page.locator('iframe[title]').waitFor({ state: 'detached' });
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
