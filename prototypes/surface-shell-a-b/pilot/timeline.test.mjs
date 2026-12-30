import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Narrator } from './voice.ts';
import { createTimeline } from './timeline.ts';

test('present waits for reading and motion even after a short clip, then applies the cue pause', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const start = Date.now();
  const finished = Promise.resolve();
  const timeline = createTimeline({
    signal: new AbortController().signal,
    player: { finished: () => finished, elapsed: () => Date.now() - start },
    lines: { first: 'Eins', second: 'Zwei', third: 'Drei' },
    pauseAfterMs: { first: 0, second: 450 },
    chapterOf: () => 0,
    from: 0,
    mark() {},
    setStep() {},
    play() {},
  });
  async function duration(cue, motion) {
    const before = Date.now();
    let done = false;
    const run = timeline.present(cue, motion).then(() => { done = true; });
    while (!done) {
      assert.ok(Date.now() - before < 5000, 'cue failed to advance');
      t.mock.timers.tick(2);
      await new Promise((resolve) => setImmediate(resolve));
    }
    await run;
    return Date.now() - before;
  }
  assert.equal(await duration('first', () => timeline.at(3200)), 3200);
  assert.equal(await duration('second'), 3450);
  assert.equal(await duration('third'), 3900);
});

test('demonstrated releases play one cue, strokes and aborted actions stay quiet', () => {
  const events = [];
  const controller = new AbortController();
  const timeline = createTimeline({
    signal: controller.signal,
    pointer: { classList: { remove() {} } },
    player: { effect: (...args) => events.push(args) },
  });
  timeline.release();
  timeline.release('click', 0.75);
  timeline.release('drop');
  timeline.release(null);
  controller.abort();
  assert.throws(() => timeline.release(), { name: 'AbortError' });
  assert.deepEqual(events, [['click', 1], ['click', 0.75], ['drop', 1]]);
});

test('muted chapter entry counts a pause once across captions, reading and motion', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  t.mock.method(performance, 'now', () => Date.now());
  const lines = { first: 'Eins. Zwei.' };
  const captions = [];
  const player = new Narrator(lines, { './audio/first.mp3': 'local' }, true);
  const timeline = createTimeline({
    signal: new AbortController().signal,
    player,
    lines,
    sentenceStarts: { first: [640] },
    setSentence: text => captions.push([text, Date.now() - start]),
    chapterOf: () => 0,
    from: 0,
    mark() {},
    setStep() {},
    play: name => player.play(name, () => {}),
  });
  const start = Date.now();
  let arrival;
  const run = timeline.present('first', async () => {
    await timeline.at(960);
    arrival = Date.now() - start;
  });
  async function advance(ms) {
    for (let i = 0; i < ms; i += 4) {
      t.mock.timers.tick(4);
      await new Promise(resolve => setImmediate(resolve));
    }
  }
  await advance(240);
  player.pause(true);
  await advance(1200);
  assert.equal(arrival, undefined);
  assert.deepEqual(captions, [['Eins.', 0]]);
  player.pause(false);
  await advance(4000);
  await run;
  assert.deepEqual(captions, [['Eins.', 0], ['Zwei.', 1840]]);
  assert.equal(arrival, 2160);
});
