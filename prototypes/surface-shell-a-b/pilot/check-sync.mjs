// Browser probe for the integrated lesson check. Observe rendered targets and
// dispatched events on the actual audio clock, independent of the guide timers.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const timing = JSON.parse(readFileSync(new URL('./tutorials/materials/timing.json', import.meta.url)));

export async function watchSync(page) {
  await page.addInitScript(() => {
    // Silence only the hardware output. Keep the lesson clock, mute control
    // and effects upstream of this test-only gain in each preview frame.
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (destination, ...ports) {
      if (destination !== this.context.destination) return connect.call(this, destination, ...ports);
      const silent = this.context.createGain();
      silent.gain.value = 0;
      connect.call(this, silent, ...ports);
      connect.call(silent, destination);
      window.lessonOutputMuted = silent.gain.value === 0;
      return destination;
    };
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
      if (document.querySelector('.pil.lesson') && target.closest('[data-series-id="series-heat"]'))
        record('lesson.expand');
      if (document.querySelector('.pil.lesson') && target.closest('[data-lesson-id="lesson-water"]'))
        record('lesson.select');
    }, true);
    document.addEventListener('drop', () => record('drop.release'), true);
    document.addEventListener('dragstart', () => record('pick.hold'), true);
    AudioBufferSourceNode.prototype.start = function (...args) {
      // Short UI effects share the output but never start a new narration clock.
      if (this.buffer?.duration < 0.5) return start.apply(this, args);
      const t = this.context.currentTime;
      const elapsed = () => (this.context.currentTime - t) * 1000;
      clock = elapsed;
      const result = start.apply(this, args);
      const limit = Math.max(9, this.buffer?.duration ?? 0) * 1000;
      let origin, last, pressed = false;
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
        if (cue?.contains('create')) {
          const typed = find('[data-ui="chat-composer"] textarea')?.value;
          if (typed) record('create.typing');
          if (typed?.endsWith('.')) record('create.finished');
          if (box('[data-ui="assistant"][data-open="true"] [data-ui="chat-close"]')?.width > 0) record('create.open');
        }
        if (cue?.contains('organize') && matches('#archive-navigation[aria-hidden="false"]')) record('organize.archive');
        if (cue?.contains('teach') && matches('[data-ui="workspace"]')) record('teach.canvas');
        if (cue?.contains('create') && box('button[aria-controls="lesson-chat-panel"][data-guide-icon] > svg')?.width > 0) record('create.assistant');
        if (cue?.contains('archive')) {
          if (matches('[data-class-id="class-8b"]')) record('archive.eighth');
        }
        const step = find('.pil')?.classList[1];
        const beat = find('.pil')?.dataset.beat;
        if (['play', 'solution', 'result'].includes(step)) {
          const down = !!find('.guide-pointer.tap');
          if (pressed && !down) record(step + '.next');
          pressed = down;
        }
        if (step === 'assistant' && /^chat(Question|Request|Answer|Exercise|Arrange)$/.test(beat)) {
          record('assistant.' + beat.slice(4).toLowerCase());
        }
        if (step === 'settings' && beat) {
          if (beat === 'account' && !box('[aria-describedby~="chat-account-status"]')?.width) return requestAnimationFrame(observe);
          if (['film', 'worksheet'].includes(beat) && find('.settings-popover')) return requestAnimationFrame(observe);
          if (beat === 'assistant' && !box('[data-ui="assistant"][data-open="true"] [data-ui="model-trigger"]')?.width) return requestAnimationFrame(observe);
          if (['modelList', 'models'].includes(beat) && !box('[data-ui="model-list"]')?.width) return requestAnimationFrame(observe);
          if (beat === 'modelEffort' && !matches('[data-ui="model-effort"]')) return requestAnimationFrame(observe);
          record('settings.' + beat);
        }
        if (step === 'bye') {
          if (find('[data-guide-control=exit][data-guide-icon]')) record('bye.exit');
        }
        if (step === 'organize') {
          const rows = {
            classes: 'button[aria-controls="class-picker-popover"]',
            subject: '[data-subject-id="subject-start"]',
            series: '[data-series-id="series-start"]',
            lesson: '[data-lesson-id="lesson-start"]',
          };
          if (beat in rows && matches(rows[beat])) record(step + '.' + beat);
        }
        if (cue?.contains('recap')) {
          if (matches('#archive-navigation[aria-hidden="false"]')) record('recap.archive');
          if (matches('[data-ui="materials"][data-state="open"]')) record('recap.panel');
          if (matches('[data-ui="workspace"]')) record('recap.canvas');
          if (find('[data-ui="toolbar-items"] [data-tool][data-guide-icon]')) record('recap.toolbar');
        }
        if (step === 'formats' || step === 'canvas') {
          if (find('button[aria-controls="lesson-chat-panel"][data-guide-icon]')) record('formats.assistant');
          const spot = find('.guide-spot');
          if (['image', 'film', 'worksheet'].includes(beat) && Number(getComputedStyle(spot).opacity) > 0.1 &&
              spot.getBoundingClientRect().width > 0) record(step + '.' + beat);
        }
        if (step === 'library' && matches('[data-material-path="interaktiv/glasbogen"]')) record('library.worksheet');
        if (cue?.contains('worksheet')) {
          if (find('.guide-pointer.tap')) record('worksheet.drag');
          if (find('[data-material-path="interaktiv/glasbogen"] [data-ui="material-used"][data-guide-icon]')) record('worksheet.used');
        }
        if (cue?.contains('room') && find('[data-ui="room-start"][data-guide-icon]'))
          record('room.room');
        if (step === 'view' && find('.live-clip-tool[aria-pressed="true"]')) record('view.clip');
        if (step === 'view' && find('.pil[data-beat="number"] .guide-pointer') && find('.clip-number')) record('view.number');
        if (cue?.contains('view') && box('.welcome-room iframe')?.width > 0) record('view.projection');
        if (step === 'keySheet' && find('.guide-pointer .material-lift')) record('keySheet.drag');
        if (step === 'answers' && (beat === 'ice' || beat === 'water')) {
          const image = find('.welcome-room iframe');
          if (image?.contentWindow) record('answers.' + beat);
        }
        if (step === 'student' && find('.welcome-room[data-enlarged="false"]')) record('student.back');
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
