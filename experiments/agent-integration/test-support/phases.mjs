import assert from 'node:assert/strict';

// Node reports a failed subtest without rejecting t.test(). A dependent
// step must never run with missing or partially initialized state.
export function testPhases(t) {
  return async function phase(name, timeout, run) {
    let completed = false, result;
    await t.test(name, {timeout}, async step => {
      result = await run();
      completed = !step.signal.aborted;
    });
    assert.ok(completed, 'Incomplete prerequisite: ' + name);
    return result;
  };
}
