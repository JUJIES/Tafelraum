// Standalone acceptance, never part of ordinary app builds. --full watches all
// spoken cues in order. The default path plays the opening, then jumps to each remaining chapter.
import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withTeacher, waitForReplacement, newPracticePage } from './check-preview.mjs';
import { watchSync, checkSync } from './check-sync.mjs';

const timing = JSON.parse(readFileSync(new URL('./tutorials/welcome/timing.json', import.meta.url)));
const lines = JSON.parse(readFileSync(new URL('./tutorials/welcome/narration.json', import.meta.url)));
const full = process.argv.includes('--full');
const chapters = JSON.parse(readFileSync(new URL('./tutorials/welcome/chapters.json', import.meta.url)));
const cues = chapters.flatMap(({ cues }, index) =>
  (full || index < 2 ? cues : cues.slice(0, 1)).map(cue => ({ index, cue })),
);
// Observe the actual rendered pointer across cue boundaries. Chapter jumps
// replace the frame, so only check this uninterrupted path on a full run.
async function watchArchive(frame) {
  await frame.locator('.guide-pointer').evaluate((pointer) => {
    const trace = window.archiveTrace = { clicks: [], gaps: 0, early: false };
    const menu = '[aria-controls="class-picker-popover"]';
    const targets = [menu, '[data-class-id="class-8b"]',
      '[data-subject-id="subject-physics"]', '[data-series-id="series-heat"]', '[data-lesson-id="lesson-water"]', '[aria-controls="archive-navigation"]'];
    const observe = (event) => {
      const index = targets.findIndex((selector) => event.target.closest(selector));
      if (index < 0) return;
      const rect = event.target.closest(targets[index]).getBoundingClientRect();
      const tip = new DOMMatrix(getComputedStyle(pointer).transform);
      const closed = index === 2 || index === 3 ? !event.target.closest('details').open : undefined;
      trace.clicks.push({ index, closed, miss: Math.hypot(tip.m41 - rect.left - rect.width / 2, tip.m42 - rect.top - rect.height / 2) });
      if (index === targets.length - 1) document.removeEventListener('click', observe, true);
    };
    document.addEventListener('click', observe, true);
    function sample() {
      if (trace.clicks.length >= targets.length || !pointer.isConnected) return;
      if (trace.clicks.length < 5 && document.querySelector('[data-canvas-element-id="video"], [data-lesson-id="lesson-water"][aria-current]'))
        trace.early = true;
      if (trace.clicks.length && Number(getComputedStyle(pointer).opacity) < 0.9) trace.gaps++;
      requestAnimationFrame(sample);
    }
    sample();
  });
}

async function expectSilentOutput(frame) {
  assert.equal(await frame.locator('body').evaluate(() => window.lessonOutputMuted), true);
}

async function verify(engine, previewUrl, teacherTitle) {
  const browser = await engine.launch();
  const page = await newPracticePage(browser, {
    viewport: engine === webkit ? { width: 960, height: 680 } : { width: 1320, height: 840 },
    colorScheme: engine === webkit ? 'dark' : 'light',
  });
  const errors = [];
  async function checkBar() {
    const bar = page.frameLocator('.lesson-dialog iframe').locator('.lesson-controls-bar');
    const box = await bar.boundingBox();
    const canvas = await page.frameLocator('.lesson-dialog iframe').locator('[data-ui="workspace"]').boundingBox();
    assert.ok(Math.abs(box.x + box.width / 2 - canvas.x - canvas.width / 2) < 1,
      'Playback controls must stay centred on the visible board');
    return box;
  }
  // The short archive beats can pass between two locator polls. Sample
  // the actual light on the animation clock instead of sleeping mid-word.
  const archiveRow = async (cue, beat) => {
    if (cue !== 'organize' || !['classes', 'subject', 'series', 'lesson'].includes(beat)) return false;
    const doc = await (await page.locator('.lesson-dialog iframe').elementHandle()).contentFrame();
    await doc.waitForFunction(({ cue, beat }) => {
      const spot = document.querySelector('.pil.' + cue + '[data-beat="' + beat + '"] .guide-spot');
      if (!spot) return false;
      const light = getComputedStyle(spot, '::after');
      return light.animationIterationCount === '1' && Number(light.opacity) > 0.55 &&
        (light.animationName === 'none' || light.animationDuration === '1.12s');
    }, { cue, beat });
    await screen(cue + '-' + beat);
    return true;
  };
  const checkComposer = async (frame) => {
    const composer = frame.locator('[data-ui="chat-composer"][inert]');
    for (const control of ['chat-attach', 'agent-rights-shield', 'chat-model-trigger', 'chat-dictation', 'lesson-chat-send']) {
      assert.ok(await composer.locator('.' + control).isVisible(), control);
    }
    assert.ok(await composer.locator('button[type="submit"]').isDisabled());
  };
  const checkPage = async (frame) => {
    const preview = frame.locator('.guide-pointer .material-lift canvas');
    await preview.waitFor();
    assert.ok(await preview.evaluate(canvas => {
      const { width, height } = canvas;
      const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
      let ink = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] > 128 && pixels[i] < 210) ink++;
      }
      return height > width && ink > width * height * 0.005;
    }), 'The lifted page should contain visible print, not a blank rectangle');
  };
  const screen = async (id) => {
    if (process.env.PILOT_SCREEN)
      await page.screenshot({ path: process.env.PILOT_SCREEN + '-' + engine.name() + '-' + id + '.png' });
  };
  try {
    page.setDefaultTimeout(15500);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'warning') console.log(engine.name(), m.text().slice(0, 130));
    });
    const newWindows = [];
    page.on('popup', popup => newWindows.push(popup.url()));
    await watchSync(page);
    await page.goto(previewUrl);
    const originalUrl = page.url();
    await page.getByRole('heading', { name: teacherTitle, exact: true }).waitFor();
    await page.getByRole('button', { name: 'Lektionen', exact: true }).click();
    assert.equal(await page.locator('.lesson-choice').count(), 1);
    await page.getByRole('button', { name: /Willkommen im Tafelraum/ }).click();
    await page.locator('.lesson-dialog.running iframe:not([inert])').waitFor();
    const frame = page.frameLocator('.lesson-dialog iframe');
    await frame.getByRole('button', { name: 'Vorführung starten' }).click();
    await frame.locator('.pil.goal').waitFor();
    await expectSilentOutput(frame);
    await checkBar();
    await frame.getByLabel('Pause', { exact: true }).click();
    await frame.locator('.pil[data-paused="true"]').waitFor();
    assert.equal(await frame.locator('#root[inert]').count(), 1);
    await frame.locator('.guide-rest[data-state="paused"]').waitFor();
    await page.waitForTimeout(360);
    await screen('paused');
    await frame.getByLabel('Fortsetzen', { exact: true }).click();
    await frame.locator('.guide-rest').waitFor({ state: 'hidden' });
    const toggle = frame.locator('.lesson-controls-switch');
    if (!full) {
      const initial = await page.locator('.lesson-dialog iframe').getAttribute('src');
      await toggle.click();
      await frame.getByRole('button', { name: 'Von vorne' }).click();
      await waitForReplacement(page, initial);
      await frame.getByRole('button', { name: 'Vorführung starten' }).click();
      await frame.locator('.pil.goal').waitFor();
      await frame.getByLabel('Vorführung beenden', { exact: true }).click();
      await frame.getByRole('button', { name: 'Weiter ansehen' }).click();
      await frame.locator('.pil[data-paused="false"]').waitFor();
    }
    // Park the real mouse off the controls after the pause/resume checks.
    await page.mouse.move(8, 8);
    for (const { index, cue } of cues) {
      if (!full && index >= 2) {
        const previous = await page.locator('.lesson-dialog iframe').getAttribute('src');
        await toggle.click();
        await frame
          .locator('.lesson-controls-list div button')
          .nth(index)
          .click();
        await waitForReplacement(page, previous);
      }
      await frame.locator('.pil.' + cue).waitFor({ timeout: 26000 });
      assert.ok((await toggle.innerText()).includes(index + 1 + ' von ' + chapters.length));
      assert.equal(await frame.locator('#root[inert]').count(), 1);
      await frame.locator('.topbar [data-ui="lessons"][aria-pressed="true"] svg').waitFor();
      if (cue === 'goal') {
        await frame.locator('[data-lesson-id="lesson-start"][aria-current="page"]', { hasText: 'Meine Tafel' }).waitFor({ state: 'attached' });
        await frame.locator('h1', { hasText: 'Meine Tafel' }).waitFor();
        assert.equal(await frame.locator('[data-canvas-element-id="video"]').count(), 0);
      }
      if (cue === 'bar') {
        const bar = frame.locator('[data-guide-control="bar"][data-guide-icon]');
        await bar.waitFor();
        await page.waitForTimeout(410);
        await screen('controls');
        assert.ok(await bar.evaluate(node => {
          const outline = getComputedStyle(node, '::after');
          return outline.pointerEvents === 'none' && (matchMedia('(prefers-reduced-motion: reduce)').matches
            ? outline.animationName === 'none' && outline.opacity === '1'
            : outline.animationName === 'guide-light' && outline.animationDuration === '1.12s' && outline.animationIterationCount === '1');
        }), 'The demo bar must pulse once or hold a steady outline with reduced motion');
        await bar.waitFor({ state: 'detached' });
        const list = frame.getByRole('navigation', { name: 'Schritte' });
        // The narrated peek closes on its own. Observe all three conditions
        // in one frame so the menu cannot close between browser round trips.
        const preview = frame.locator('body:has(.pil.bar[data-paused="false"]):has([data-guide-control="steps"][aria-expanded="true"])');
        await preview.getByRole('navigation', { name: 'Schritte' }).locator('[aria-current="step"]').waitFor();
        assert.equal(await frame.locator('.lesson-controls p').textContent(), lines.bar);
        await screen('steps');
        await list.waitFor({ state: 'detached' });
        await frame.locator('[data-guide-control="exit"][data-guide-icon]').waitFor();
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      }
      if (cue === 'practice') {
        await frame.getByText('Das hier ist eine Vorführung.', { exact: true }).waitFor();
        await frame.getByText(/eigene Eingaben in der App gesperrt/).waitFor();
        assert.equal(await frame.locator('#root[inert]').count(), 1);
        assert.ok(await frame.getByLabel('Pause', { exact: true }).isEnabled());
        await screen('locked');
        await frame.getByText('Deine Tafel bleibt unverändert.', { exact: true }).waitFor();
        assert.equal(await frame.locator('.guide-free').count(), 0);
      }
      if (cue === 'goal' || cue === 'purpose') {
        assert.equal(await frame.locator('.pil').getAttribute('data-beat'), '');
      }
      if (['organize', 'teach', 'create'].includes(cue)) {
        for (const beat of Object.keys(timing[cue])) {
          if (await archiveRow(cue, beat)) continue;
          if (beat === 'typing' || beat === 'finished') {
            const field = frame.locator('[data-ui="chat-composer"] textarea');
            const expected = lines.create.split(': ')[1];
            assert.ok(expected);
            const doc = await (await page.locator('.lesson-dialog iframe').elementHandle()).contentFrame();
            await doc.waitForFunction(({ complete, expected }) => {
              const value = document.querySelector('[data-ui="chat-composer"] textarea')?.value;
              return complete ? value === expected : value && value.length < expected.length && expected.startsWith(value);
            }, { complete: beat === 'finished', expected });
            assert.ok(await field.evaluate((el) => el.readOnly && el.scrollHeight <= el.clientHeight + 1));
            await checkComposer(frame);
            assert.equal(await frame.locator('.lesson-chat-connection').count(), 0);
            await screen('create-' + beat);
            continue;
          }
          if (beat === 'open') await frame.locator('[data-ui="assistant"][data-open="true"] [data-ui="chat-close"]').waitFor();
          else await frame.locator('.pil.' + cue + '[data-beat="' + beat + '"]').waitFor();
          if (beat === 'open' || process.env.PILOT_SCREEN) {
            await page.waitForTimeout(500);
            if (beat === 'open') {
              assert.equal(await frame.locator('[data-ui="chat-answer"]').count(), 0);
              const panel = await frame.locator('[data-ui="assistant"]').boundingBox();
              const bar = await checkBar();
              const caption = await frame.locator('.lesson-controls p').boundingBox();
              assert.ok(caption.x + caption.width <= panel.x, 'Caption overlaps the chat');
              if (bar.x + bar.width > panel.x) {
                const fade = await frame.locator('.lesson-controls-bar').evaluate(el =>
                  parseFloat(getComputedStyle(el).getPropertyValue('--fade-right')));
                assert.ok(fade >= bar.x + bar.width - panel.x - 1, 'Controls must fade over the chat: ' + JSON.stringify({fade,bar,panel}));
              }
            }
            await screen(cue + '-' + beat);
          }
        }
      }
      if (cue === 'tour') {
        await frame.locator('[data-ui="assistant"][data-open="false"]').waitFor();
        await checkSync(frame, engine, { organize: timing.organize, teach: timing.teach, create: timing.create });
      }
      if (!full && cue === 'archive') {
        // A denied autoplay request must not freeze the menu for the clip timeout.
        await frame.locator('[data-class-id="class-8b"]').waitFor({ timeout: 4200 });
        const sound = frame.getByLabel('Ton einschalten', { exact: true });
        if (await sound.isVisible()) {
          await sound.click();
          await frame.getByLabel('Ton ausschalten', { exact: true }).waitFor();
        }
        await frame.getByLabel('Pause', { exact: true }).click();
        assert.ok(await frame.locator('[data-class-id="class-8b"]').isVisible());
        assert.ok(await frame.locator('[data-class-id="class-start"][aria-current="true"]').isVisible());
        await frame.locator('.guide-rest[data-state="paused"]').waitFor();
    await page.waitForTimeout(360);
    await screen('paused');
    await frame.getByLabel('Fortsetzen', { exact: true }).click();
        await frame.locator('.pil[data-beat="eighth"]').waitFor();
        assert.ok(await frame.locator('[data-class-id="class-start"][aria-current="true"]').isVisible());
        await frame.locator('[aria-controls="class-picker-popover"]', { hasText: '8b' }).waitFor();
        await frame.locator('.pil.lesson').waitFor();
        await frame.locator('[data-lesson-id="lesson-water"][aria-current="page"]').waitFor();
      }
      if (full && cue === 'archive') await watchArchive(frame);
      if (full && cue === 'canvas') {
        const trace = await frame.locator('.pil').evaluate(() => window.archiveTrace);
        console.log(engine.name(), trace);
        assert.equal(trace.gaps, 0);
        assert.equal(trace.early, false);
        assert.ok(trace.clicks[2].closed && trace.clicks[3].closed);
        assert.deepEqual(trace.clicks.map(({ index }) => index), [0, 1, 2, 3, 4, 5]);
        assert.ok(trace.clicks.every(({ miss }) => miss < 2));
        await checkSync(frame, engine, { archive: timing.archive, lesson: timing.lesson });
      }
      if (cue === 'canvas')
        await frame
          .locator('.lesson-link[aria-current="page"]', { hasText: 'Das Glas mit Eiswürfeln' })
          .waitFor({ state: 'attached' });
      if (cue === 'lens') {
        const embed = frame.locator('.interactive-html-canvas-frame iframe[src*="/interactive/wasserwelten-v12/"]');
        const film = await (await embed.elementHandle()).contentFrame();
        const trace = await film.evaluateHandle(() => {
          const points = [];
          const lens = document.getElementById('lens');
          function sample() {
            const rect = lens.getBoundingClientRect();
            points.push([(rect.left + rect.width / 2) / innerWidth, (rect.top + rect.height / 2) / innerHeight]);
            if (lens.dataset.lensState !== 'air' && points.length < 2000) requestAnimationFrame(sample);
          }
          sample();
          return points;
        });
        for (const [phase, beat] of [['ice', 'arrangement'], ['water', 'change'], ['air', 'vapour']]) {
          await frame.locator('.pil.lens[data-beat="' + beat + '"]').waitFor();
          await film.locator('[data-lens-state="' + phase + '"]').waitFor({ timeout: 2700 });
          await page.waitForTimeout(300);
          await screen(phase);
        }
        const jump = await trace.evaluate(points => Math.max(...points.slice(1).map(([x,y], i) =>
          Math.hypot(x - points[i][0], y - points[i][1]))));
        await trace.dispose();
        console.log(engine.name(), 'largest lens step in frame units', jump);
        assert.ok(jump < 0.1, 'Magnifier must follow the pointer continuously');
      }
      if (['video', 'play', 'solution', 'result'].includes(cue)) {
        const embed = frame.locator('.interactive-html-canvas-frame iframe[src*="/interactive/wasserwelten-v12/"]');
        const film = await (await embed.elementHandle()).contentFrame();
        const step = ['video', 'play', 'solution', 'result'].indexOf(cue);
        await film.locator('#next').waitFor();
        await film.waitForFunction(expected => window.tafelraumLive?.getState().step === expected, step);
        await film.locator('section:visible').getByText([/Wasser in drei/, /Wasserdampf/, /Kondensieren/, /Die Tropfen kommen/][step]).first().waitFor();
        if (cue === 'result') {
          // A closed polygon used to draw a third stroke across each translucent oval.
          const clearRims = await film.locator('canvas').evaluate(canvas => {
            const ctx = canvas.getContext('2d');
            const alpha = y => ctx.getImageData(296, y, 1, 1).data[3];
            return [[230, 24], [606, 21]].every(([y, radius]) =>
              alpha(y) < Math.min(alpha(y - radius), alpha(y + radius)) &&
              Math.abs(alpha(y) - alpha(y + 5)) < 5);
          });
          assert.ok(clearRims, 'Glass rim and foot must have no horizontal stroke through the centre');
        }
        if (full && cue === 'play') {
          // The guide sends pause across frames after the UI commit. Take
          // the baseline only after the actual player receives that message.
          await film.evaluate(() => {
            window.pauseReceived = new Promise(resolve => {
              function receive(event) {
                if (event.source !== parent || event.data?.welcomeDemo !== 'pause') return;
                removeEventListener('message', receive);
                resolve(true);
              }
              addEventListener('message', receive);
            });
          });
          await frame.getByLabel('Pause', {exact: true}).click();
          await film.waitForFunction(() => window.pauseReceived, undefined, {timeout: 2000});
          const canvas = film.locator('canvas');
          const pixels = () => canvas.evaluate(el => el.toDataURL());
          const frozen = await pixels();
          await page.waitForTimeout(300);
          assert.equal(await pixels() === frozen, true, 'Particles must pause with the lesson');
          await frame.getByLabel('Fortsetzen', {exact: true}).click();
          await page.waitForTimeout(300);
          assert.equal(await pixels() === frozen, false, 'Particles must resume');
        }
      }
      if (cue === 'worksheet') {
        await checkPage(frame);
        await page.waitForTimeout(950);
        await screen('worksheet-drag');
        await frame.locator('[data-material-path="interaktiv/glasbogen"] [data-ui="material-used"][data-guide-icon]').waitFor();
        assert.equal(await frame.locator('[data-ui="material-used"][data-guide-icon]').count(), 1);
      }
      if (cue === 'library') {
        const panel = frame.locator('[data-ui="materials"][data-state="open"]');
        const used = panel.locator('[data-ui="material-used"]');
        await frame.locator('.pil.library[data-beat="alreadyUsed"]').waitFor();
        await panel.locator('[data-ui="material-used"][data-guide-icon]').nth(2).waitFor();
        assert.equal(await used.count(), 3);
        for (const title of ['Arbeitsbogen 8b', 'Wasserwelten']) {
          const label = panel.getByText(title, {exact:true});
          assert.ok(await label.evaluate(el => el.scrollWidth <= el.clientWidth), title + ' must fit');
        }
        assert.equal(await panel.locator('[data-guide-icon]').count(), 3);
        assert.equal(await panel.locator('[data-material-path="interaktiv/glasbogen"] [data-ui="material-used"]').count(), 0);
        await page.waitForTimeout(500);
        assert.ok(await used.evaluateAll(checks => checks.every(check =>
          getComputedStyle(check).filter === 'none' && getComputedStyle(check.querySelector('svg')).filter === 'none'
        )));
        await screen('already-used');
        await frame.locator('.pil.library[data-beat="worksheet"]').waitFor();
        await panel.locator('[data-guide-icon]').first().waitFor({ state: 'detached' });
      }
      if (cue === 'room') {
        await frame.locator('.live-host-trigger.has-session').waitFor();
        assert.equal(await frame.locator('[data-ui="room-start"], .welcome-room').count(), 0);
      }
      if (cue === 'view' || (!full && cue === 'room')) {
        // Capture the first rendered frame, including short-lived drafts during the demo click.
        const layer = frame.locator('.clip-layer.is-creating');
        await layer.waitFor({ timeout: full ? 6000 : 36000 });
        const frames = await layer.evaluate(node => new Promise(resolve => {
          let preview = false;
          const observer = new MutationObserver(() => {
            if (node.querySelector('.clip-material-outline.is-preview')) preview = true;
            const clip = node.querySelector('.clip-frame');
            if (!clip) return;
            observer.disconnect();
            clearTimeout(timeout);
            resolve({ preview, material: clip.classList.contains('is-material') });
          });
          const timeout = setTimeout(() => { observer.disconnect(); resolve(null); }, 8000);
          observer.observe(node, { childList: true });
        }));
        assert.deepEqual(frames, { preview: true, material: true }, 'Show the outline before the number without area controls');
        const preview = frame.frameLocator('.welcome-room iframe');
        await preview.locator('#eis').waitFor({ timeout: full ? 14500 : 42000 });
        await frame.locator('.clip-frame.is-material .clip-number[aria-pressed="true"]').waitFor();
        await frame.locator('.pil.view[data-beat="private"]').waitFor();
        await page.waitForTimeout(810);
        assert.equal(await frame.locator('.clip-number.is-live').count(), 1);
        await screen('clip-visible');
        assert.equal(await frame.locator('[data-ui="materials"][data-state="open"]').count(), 0);
      }
      if (cue === 'keySheet') {
        // Locator polling can consume most of a short drag. Observe the first
        // rendered frame, then verify the lifted page halfway through motion.
        const doc = await (await page.locator('.lesson-dialog iframe').elementHandle()).contentFrame();
        await doc.waitForFunction(() => document.querySelector('.pil.keySheet[data-beat="drag"]'));
        await page.waitForTimeout(650);
        assert.equal(await frame.locator('.welcome-room').count(), 0);
        await checkPage(frame);
        await screen('key-drag');
        await frame.locator('.pil.keySheet[data-beat="private"]').waitFor();
        await doc.waitForFunction(() => {
          const spot = document.querySelector('.pil.keySheet[data-beat="private"] .guide-spot');
          return spot && parseFloat(getComputedStyle(spot).borderRadius) > 0 && +getComputedStyle(spot).opacity > 0.8;
        }, undefined, {timeout: 2000});
        await doc.waitForFunction(() => {
          const spot = document.querySelector('.pil.keySheet[data-beat="private"] .guide-spot');
          return spot && getComputedStyle(spot).backgroundColor !== 'rgba(0, 0, 0, 0)';
        }, undefined, { timeout: 1500 });
        await page.waitForTimeout(720);
        assert.equal(await frame.locator('.lesson-controls p').textContent(), lines.keySheet.split(/(?<=\.) /)[2]);
        await screen('key-private');
      }
      if (cue === 'answers') {
        await frame.locator('.pil.answers[data-beat="askWater"]').waitFor();
        await screen('first-answer');
        await frame.locator('.pil.answers[data-beat="typed"]').waitFor();
        await page.waitForTimeout(400);
        await screen('both-answers');
      }
      if (cue === 'student') {
        await frame.locator('.welcome-room[data-enlarged="true"]').waitFor();
        await page.waitForTimeout(850);
        const crop = await frame.locator('.welcome-page').boundingBox();
        const paper = await frame.locator('.welcome-page iframe').boundingBox();
        const bottom = (crop.y + crop.height - paper.y) / paper.height;
        assert.ok(bottom > .442 && bottom < .465, 'Crop should end between tasks: ' + bottom);
        await screen('zoom-student');
        for (const selector of ['.interactive-html-canvas-frame iframe[src*="/glasbogen/"]', '.welcome-room iframe']) {
          const sheet = frame.frameLocator(selector);
          assert.equal(await sheet.locator('#eis').inputValue(), 'fest');
          assert.equal(await sheet.locator('#wasser').inputValue(), 'flüssig');
        }
        await frame.locator('.welcome-room[data-enlarged="false"]').waitFor();
        await page.waitForTimeout(540);
        await screen('zoom-back');
        await frame.locator('#live-host-panel .live-host-end').waitFor();
        assert.equal(await frame.locator('.welcome-room').count(), 0);
        await screen('room-end');
        await frame.locator('[data-ui="room-start"]').waitFor();
      }
      if (cue === 'assistant' || (!full && cue === 'origin')) {
        const panel = frame.locator('.lesson-chat-panel[data-open="true"]');
        await panel.locator('.lesson-chat-question', { hasText: 'Ich möchte in der 8b' }).waitFor();
        await panel.locator('.lesson-chat-answer', { hasText: 'Alle drei Materialien' }).waitFor();
        assert.equal(await panel.locator('textarea:enabled').count(), 0);
        await panel.getByText('Beispielgespräch · Nur lesen').waitFor();
        const history = panel.locator('.lesson-chat-scroll');
        assert.equal(await history.evaluate((node) => node.scrollTop), 0);
        assert.equal(await frame.locator('.welcome-room, [data-ui="materials"][data-state="open"]').count(), 0);
        await screen('chat-question');
        await frame.locator('.pil.assistant[data-beat="chatAnswer"]').waitFor();
        assert.ok(await history.evaluate((node) => {
          const top = node.querySelectorAll('.lesson-chat-answer')[1].getBoundingClientRect().top;
          return top - node.getBoundingClientRect().top <= 13 ||
            node.scrollHeight - node.clientHeight - node.scrollTop <= 2;
        }));
        const previews = panel.locator('.lesson-chat-references .chat-preview');
        await previews.nth(4).waitFor({ timeout: 3500 });
        assert.equal(await previews.count(), 5);
        assert.equal(await panel.locator('.lesson-chat-steering-history').count(), 1);
        const image = previews.first().locator('img:visible').first();
        await image.waitFor({ timeout: 3500 });
        await image.evaluate((img) => img.decode());
        for (const index of [1, 2]) await previews.nth(index).locator('iframe[srcdoc]').waitFor({ timeout: 3500 });
        await screen('chat-answer');
        await frame.locator('.pil.assistant[data-beat="chatExercise"]').waitFor();
        await screen('chat-exercise');
        // Measure the initial spacing before the first drag can start. The ratio is zoom-independent.
        const film = frame.locator('[data-canvas-element-id="video"]');
        const sheet = frame.locator('.interactive-html-canvas-frame iframe[src*="/glasbogen/"]');
        const offset = async () => {
          const card = await film.boundingBox();
          const pageBox = await sheet.boundingBox();
          return (card.x - pageBox.x) / card.width;
        };
        const before = await offset();
        await panel.waitFor({ state: 'hidden', timeout: 22000 });
        // Like the archive highlights, a press can fall between two locator polls.
        const doc = await (await page.locator('.lesson-dialog iframe').elementHandle()).contentFrame();
        await doc.waitForFunction(() => {
          const tap = document.querySelector('.pil.assistant[data-beat="chatArrange"] .guide-pointer.tap');
          return tap && tap.getBoundingClientRect().width > 0 && getComputedStyle(tap).visibility === 'visible';
        });
        await screen('arrange-pickup');
        await frame.locator('.pil.settings').waitFor({ timeout: 16000 });
        const after = await film.boundingBox();
        assert.ok((await offset()) > before + 0.3);
        assert.ok(after.x + after.width <= page.viewportSize().width);
        await screen('arranged');
      }
      if (cue === 'recap' || cue === 'formats') {
        for (const beat of Object.keys(timing[cue])) {
          await frame.locator('.pil.' + cue + '[data-beat="' + beat + '"]').waitFor();
          await page.waitForTimeout(540);
          if (cue === 'recap' && (beat === 'archive' || beat === 'canvas')) await checkBar();
          if (cue === 'formats' && beat === 'image') {
            await frame.locator('.guide-spot').evaluate(spot => {
              const sample = () => {
                if (!['image', 'film', 'worksheet'].includes(spot.parentElement.dataset.beat)) return;
                window.minShade = Math.min(window.minShade ?? 1, Number(getComputedStyle(spot).opacity));
                requestAnimationFrame(sample);
              };
              sample();
            });
          }
          if (cue === 'formats' && beat === 'worksheet')
            assert.equal(await frame.locator('.guide-spot').evaluate(() => window.minShade), 1);
          await screen(cue + '-' + beat);
        }
        if (!full) {
          await frame.locator('.pil.bye').waitFor({ timeout: 35000 });
          await checkSync(frame, engine, { recap: timing.recap, formats: timing.formats });
        }
      }
      if (cue === 'bye' || (!full && cue === 'recap')) {
        const sentences = Array.from(new Intl.Segmenter('de', { granularity: 'sentence' }).segment(lines.bye),
          part => part.segment.trim());
        assert.equal(sentences.length, 2);
        for (const [i, beat] of ['', 'exit'].entries()) {
          await frame.locator('.pil.bye[data-beat="' + beat + '"]').waitFor();
          assert.equal(await frame.locator('.lesson-controls p[aria-live="polite"]').textContent(), sentences[i], 'bye ' + beat);
        }
      }
      if (cue === 'settings') {
        const parts = lines.settings.split(/(?<=[.?]) /);
        assert.equal(await frame.locator('.settings-popover').count(), 0);
        const beats = ['', 'material', 'independent', 'connect', 'example', 'stay', 'assistant', 'models', 'quota', 'disabled'];
        for (const [i, beat] of beats.entries()) {
          await frame.locator('.pil.settings[data-beat="' + beat + '"]').waitFor();
          assert.equal(await frame.locator('.lesson-controls p[aria-live="polite"]').textContent(), parts[i]);
          if (beat === 'connect') {
            await frame.locator('.pil.settings[data-beat="account"]').waitFor();
            const account = frame.locator('[aria-describedby~="chat-account-status"]');
            await account.waitFor();
            assert.ok(await account.isDisabled());
            await checkBar();
            await frame.getByText('Hier nicht verfügbar', {exact:true}).waitFor();
            await screen('settings-account');
          }
          if (beat === 'assistant') {
            const menu = frame.locator('[data-ui="model-list"]');
            await menu.waitFor();
            const selectedModel = menu.locator('[aria-pressed="true"]');
            assert.equal(await selectedModel.locator('bdi').innerText(), 'GPT-6.3-Astra');
            assert.equal(await selectedModel.locator('.chat-model-recommended').innerText(), 'Empfohlen');
            await checkComposer(frame);
            await frame.locator('.pil.settings[data-beat="modelEffort"]').waitFor();
            assert.equal(await menu.locator('select').inputValue(), 'high');
            assert.equal(await menu.locator('option:checked').textContent(), 'Hoch');
            await screen('model-effort');
          }
          if (beat === 'disabled') assert.equal(await frame.locator('[data-ui="assistant"][data-open="true"]').count(), 0);
          if (beat === 'example') {
            await frame.locator('.pil.settings[data-beat="worksheet"]').waitFor();
            assert.equal(await frame.locator('.settings-popover').count(), 0);
          }
        }
        await checkSync(frame, engine, { settings: timing.settings });
      }
      if (process.env.PILOT_SCREEN) await page.waitForTimeout(1050);
      await screen(cue);
      console.log(engine.name(), cue);
    }
    await frame.locator('[data-guide-control="exit"][data-guide-icon]').waitFor();
    if (full) await checkSync(frame, engine, timing);
    await frame.locator('.guide-rest[data-state="ended"]').waitFor({ timeout: 30000 });
    assert.equal(await frame.locator('.guide-free').count(), 0);
    const cap = frame.locator('.topbar [data-ui="lessons"][data-lesson-ready]');
    await cap.waitFor();
    assert.ok(await cap.evaluate(el => !el.closest('[inert]') && getComputedStyle(el.querySelector('svg')).filter !== 'none'));
    assert.ok(await frame.locator('[data-ui="room-start"]').evaluate(el => !!el.closest('[inert]')));
    assert.equal(await frame.locator('.lesson-controls button').count(), 1);
    await page.waitForTimeout(360);
    await screen('ended');
    const back = frame.getByRole('button', { name: 'Zur Tafel', exact: true });
    await back.getByText('Zur Tafel').waitFor();
    const choices = frame.locator('[data-lesson-ready]');
    assert.equal(await choices.count(), 2);
    const pulse = () => choices.evaluateAll(buttons => buttons.map(button =>
      getComputedStyle(button.querySelector('svg')).animationName));
    assert.deepEqual(await pulse(), ['guide-icon-pulse', 'guide-icon-pulse']);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.deepEqual(await pulse(), ['none', 'none']);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const finished = await page.locator('.lesson-dialog iframe').elementHandle();
    const dismiss = page.getByRole('button', { name: 'Lektionen schließen' });
    for (const method of ['close', 'escape', 'backdrop']) {
      await cap.click();
      await dismiss.waitFor();
      await frame.locator('body[data-picker-open]').waitFor({ state: 'attached' });
      assert.ok(await finished.evaluate(el => el.inert));
      if (method === 'close') await dismiss.click();
      if (method === 'escape') await page.keyboard.press('Escape');
      if (method === 'backdrop') await page.mouse.click(10, 10);
      await dismiss.waitFor({ state: 'hidden' });
      await frame.locator('body[data-picker-open]').waitFor({ state: 'detached' });
      assert.ok(await finished.evaluate(el => el.isConnected && !el.inert));
      await frame.locator('.guide-rest[data-state="ended"]').waitFor();
    }
    if (engine.name() === 'webkit') {
      await cap.click();
      await page.getByRole('button', {name: /Willkommen im Tafelraum/}).click();
      await frame.getByRole('heading', {name: 'Willkommen im Tafelraum'}).waitFor();
      await frame.locator('.guide-card [aria-label="Zurück zur Tafel"]').click();
    } else await back.click();
    await page.locator('.lesson-dialog iframe').waitFor({ state: 'detached' });
    await page.getByRole('heading', { name: teacherTitle, exact: true }).waitFor();
    assert.equal(page.url(), originalUrl);
    assert.deepEqual(newWindows, []);
    assert.deepEqual(errors, []);
  } catch (error) {
    await screen('failure');
    console.error(engine.name(), errors);
    throw error;
  } finally {
    await browser.close();
  }
}
await Promise.all([chromium, webkit].map((engine) => withTeacher(engine, verify)));
