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
    document.addEventListener('drop', () => record('drop.release'), true);
    document.addEventListener('dragstart', () => record('pick.hold'), true);
    AudioBufferSourceNode.prototype.start = function (...args) {
      const t = this.context.currentTime;
      const elapsed = () => (this.context.currentTime - t) * 1000;
      clock = elapsed;
      const result = start.apply(this, args);
      let origin, last;
      function observe() {
        if (clock !== elapsed || elapsed() > 9000) return;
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
        if (cue?.contains('open')) {
          if (Number(getComputedStyle(find('.guide-pointer')).opacity) > 0.05) record('open.approach');
          if (find('button[data-chat-archive][data-guide-icon]')) record('open.button');
          if (find('.guide-pointer.tap')) record('open.tap');
          if (find('.lesson-material-panel[data-state=open]')) record('open.expand');
        }
        if (cue?.contains('panel')) {
          if (matches('[data-material-path="Morgen.png"]')) record('panel.morning');
          if (matches('[data-material-path="Nacht.png"]')) record('panel.night');
        }
        if (cue?.contains('compare') && matches('.workspace')) record('compare.canvas');
        if (cue?.contains('pick') && find('.guide-pointer.tap')) record('pick.press');
        if (cue?.contains('drag')) {
          const x = box('.guide-pointer').x;
          origin ??= x;
          if (origin - x > 2) record('drag.move');
          if (origin - x > 40 && last !== x) marks['drag.arrive'] = Math.round(elapsed());
          last = x;
        }
        if (cue?.contains('placed') && find('.lesson-material-used[data-guide-icon]')) record('placed.check');
        requestAnimationFrame(observe);
      }
      requestAnimationFrame(observe);
      return result;
    };
  });
}
export async function checkSync(frame, engine) {
  const marks = await frame.locator('.pil').evaluate(() => window.lessonMarks);
  console.log(engine.name(), marks);
  for (const [cue, entries] of Object.entries(timing)) {
    for (const [key, expected] of Object.entries(entries)) {
      const id = cue + '.' + key;
      assert.ok(
        Math.abs(marks[id] - expected) < 350,
        id + ' at ' + marks[id] + ' ms, expected near ' + expected,
      );
    }
  }
}
