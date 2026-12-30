import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

// Use a fixed test label. Never print the observed host state or request data.
export function createPoll({attempts, intervalMs}) {
  return async function until(label, read) {
    const start = performance.now();
    for (let i = 0; i < attempts; i++) {
      const value = await read();
      if (value) return value;
      if (i + 1 < attempts) await delay(intervalMs);
    }
    const elapsed = Math.round(performance.now() - start);
    assert.fail(`Still waiting for ${label} after ${attempts} checks (${elapsed} ms elapsed, ${intervalMs} ms interval)`);
  };
}
