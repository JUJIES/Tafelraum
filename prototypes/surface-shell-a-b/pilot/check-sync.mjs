// Browser probe for the integrated lesson check. Observe rendered targets and
// dispatched events on the actual audio clock, independent of the guide timers.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const timing = JSON.parse(readFileSync(new URL('./tutorials/materials/timing.json', import.meta.url)));

export async function watchSync(page) {
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    const marks = (window.lessonMarks = {});
    let clock;
    function record(key) {
      if (clock && !(key in marks)) marks[key] = Math.round(clock());
    }
    document.addEventListener('click', ({ target }) => {
      if (document.querySelector('.pil.archive')) {
        if (target.closest('button[aria-controls="class-picker-popover"]')) record('archive.menu');
        if (target.closest('[data-subject-id="subject-physics"]')) record('archive.expand');
        if (target.closest('[data-class-id="class-8b"]')) record('archive.select');
      }
      if (document.querySelector('.pil.lesson') && target.closest('[data-series-id="series-motion"]'))
        record('lesson.expand');
      if (document.querySelector('.pil.lesson') && target.closest('[data-lesson-id="lesson-speed"]'))
        record('lesson.select');
    }, true);
    document.addEventListener('drop', () => record('drop.release'), true);
    document.addEventListener('dragstart', () => record('pick.hold'), true);
    AudioBufferSourceNode.prototype.start = function (...args) {
      const t = this.context.currentTime;
      const elapsed = () => (this.context.currentTime - t) * 1000;
      clock = elapsed;
      const result = start.apply(this, args);
      const limit = Math.max(9, this.buffer?.duration ?? 0) * 1000;
      let origin, last, pressed = false, clickIndex = 0;
      function observe() {
        if (clock !== elapsed || elapsed() > limit) return;
        const cue = document.querySelector('.pil')?.classList;
        const find = (selector) => document.querySelector(selector);
        const box = (selector) => find(selector)?.getBoundingClientRect();
        const matches = (selector) => {
          const spot = box('.guide-spot'),
            target = box(selector);
          return (
            spot &&
            target &&
            Math.abs(spot.y - target.y) < 1 &&
            Math.abs(spot.width - target.width) < 1 &&
            Number(getComputedStyle(find('.guide-spot')).opacity) > 0.1
          );
        };
        if (cue?.contains('goal') && find('.pil[data-tutorial="welcome"]')) {
          if (box('[data-ui="assistant"][data-open="true"] [data-ui="chat-close"]')?.width > 0) record('goal.open');
          if (matches('#archive-navigation[aria-hidden="false"]')) record('goal.archive');
          if (matches('[data-ui="workspace"]')) record('goal.canvas');
          if (box('button[aria-controls="lesson-chat-panel"][data-guide-icon] > svg')?.width > 0) record('goal.assistant');
        }
        if (cue?.contains('archive')) {
          if (matches('[data-class-id="class-start"][aria-current="true"]')) record('archive.current');
          if (matches('[data-class-id="class-8b"]')) record('archive.eighth');
          if (matches('[data-subject-id="subject-physics"]')) record('archive.subject');
        }
        if (cue?.contains('solution') || cue?.contains('result')) {
          const down = !!find('.guide-pointer.tap');
          if (pressed && !down) {
            const ids = cue.contains('solution')
              ? ['solution.given', 'solution.formula']
              : ['result.insert', 'result.calculate', 'result.compare'];
            record(ids[clickIndex++]);
          }
          pressed = down;
        }
        if (cue?.contains('presentation') && find('.pil[data-beat="presentation"]')) record('presentation.focus');
        if (cue?.contains('recap')) {
          if (matches('#archive-navigation[aria-hidden="false"]')) record('recap.archive');
          if (matches('[data-ui="materials"][data-state="open"]')) record('recap.panel');
          if (matches('[data-ui="workspace"]')) record('recap.canvas');
          if (matches('[data-ui="toolbar"]')) record('recap.toolbar');
        }
        if (cue?.contains('formats')) {
          if (find('button[aria-controls="lesson-chat-panel"][data-guide-icon]')) record('formats.assistant');
          const spot = find('.guide-spot');
          const beat = find('.pil').dataset.beat;
          if (beat && beat !== 'assistant' && Number(getComputedStyle(spot).opacity) > 0.1 &&
              spot.getBoundingClientRect().width > 0) record('formats.' + beat);
        }
        if (cue?.contains('worksheet')) {
          if (matches('[data-material-path="uebung.pdf"]')) record('worksheet.worksheet');
          if (find('.guide-pointer.tap')) record('worksheet.drag');
        }
        if (cue?.contains('room') && find('[data-ui="room-start"][data-guide-icon]'))
          record('room.room');
        if (cue?.contains('view') && box('.welcome-room img')?.width > 0) record('view.projection');
        if (cue?.contains('open')) {
          if (Number(getComputedStyle(find('.guide-pointer')).opacity) > 0.05) record('open.approach');
          if (find('button[data-chat-archive][data-guide-icon]')) record('open.button');
          if (find('.guide-pointer.tap')) record('open.tap');
          if (find('[data-ui="materials"][data-state=open]')) record('open.expand');
        }
        if (cue?.contains('panel')) {
          if (matches('[data-material-path="Morgen.png"]')) record('panel.morning');
          if (matches('[data-material-path="Nacht.png"]')) record('panel.night');
        }
        if (cue?.contains('compare') && matches('[data-ui="workspace"]')) record('compare.canvas');
        if (cue?.contains('pick') && find('.guide-pointer.tap')) record('pick.press');
        if (cue?.contains('drag')) {
          const x = box('.guide-pointer').x;
          origin ??= x;
          if (origin - x > 2) record('drag.move');
          if (origin - x > 40 && last !== x) marks['drag.arrive'] = Math.round(elapsed());
          last = x;
        }
        if (cue?.contains('placed') && find('[data-ui="material-used"][data-guide-icon]')) record('placed.check');
        requestAnimationFrame(observe);
      }
      requestAnimationFrame(observe);
      return result;
    };
  });
}
export async function checkSync(frame, engine, expectedTiming = timing) {
  const marks = await frame.locator('.pil').evaluate(() => window.lessonMarks);
  console.log(engine.name(), marks);
  for (const [cue, entries] of Object.entries(expectedTiming)) {
    for (const [key, expected] of Object.entries(entries)) {
      const id = cue + '.' + key;
      assert.ok(
        Math.abs(marks[id] - expected) < 350,
        id + ' at ' + marks[id] + ' ms, expected near ' + expected,
      );
    }
  }
}
