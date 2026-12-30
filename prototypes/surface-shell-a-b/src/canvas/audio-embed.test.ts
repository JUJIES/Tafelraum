import assert from "node:assert/strict";
import test from "node:test";
import {
  audioPlayerHeight,
  fitAudioPlayerFrame,
  audioPlayerWidth,
  getAudioPlayerViewportScale,
} from "./audio-embed.ts";

test("keeps the persisted audio placeholder geometry stable", () => {
  assert.equal(audioPlayerWidth, 460);
  assert.equal(audioPlayerHeight, 88);
});

test("scales the complete audio surface uniformly from its fixed geometry", () => {
  assert.equal(getAudioPlayerViewportScale(460, 88), 1);
  assert.equal(getAudioPlayerViewportScale(230, 44), 0.5);
  assert.equal(getAudioPlayerViewportScale(23, 4.4), 0.05);
  assert.ok(Math.abs(getAudioPlayerViewportScale(4.6, 0.88) - 0.01) < Number.EPSILON);
  assert.equal(getAudioPlayerViewportScale(920, 176), 2);
  assert.equal(getAudioPlayerViewportScale(920, 88), 1);
});

test("does not let the audio surface outgrow its frame below ten percent", () => {
  assert.ok(getAudioPlayerViewportScale(23, 4.4) < 0.1);
  assert.ok(getAudioPlayerViewportScale(0, 0) > 0);
});

test("removes excess height or width without changing the displayed audio size", () => {
  const frame = {x: 40, y: 80, width: 379, height: 113, angle: 0};
  const fixed = fitAudioPlayerFrame(frame)!;
  assert.equal(fixed.width, 379);
  assert.ok(Math.abs(fixed.height - 379 * 88 / 460) < 1e-6);
  assert.equal(fixed.x, 40);
  assert.equal(fixed.y, 80);
  assert.equal(fitAudioPlayerFrame({...frame, ...fixed}), null);
  assert.deepEqual(fitAudioPlayerFrame({...frame, width: 700, height: 88}), {x: 40, y: 80, width: 460, height: 88});
});

test("keeps a rotated player's visible corner in place when trimming the frame", () => {
  const fixed = fitAudioPlayerFrame({x: 0, y: 0, width: 460, height: 128, angle: Math.PI / 2})!;
  assert.ok(Math.abs(fixed.x - 20) < 1e-6);
  assert.ok(Math.abs(fixed.y - 20) < 1e-6);
});
