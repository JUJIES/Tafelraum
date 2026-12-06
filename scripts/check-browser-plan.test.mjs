import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { planBrowserChecks } from './check-browser-plan.mjs';

const { scripts } = JSON.parse(readFileSync(
  new URL('../prototypes/surface-shell-a-b/package.json', import.meta.url), 'utf8',
));

test('the browser plan schedules each configured command exactly once', () => {
  const { linux, macos } = planBrowserChecks(scripts);
  assert.deepEqual(macos, ['test:canvas-formatting-browser', 'test:room-input-browser']);
  const planned = [...linux.flatMap(group => group.scripts.split(' ')), ...macos];
  assert.equal(planned.length, new Set(planned).size);
  const plannedCommands = planned.map(script => `npm run ${script}`).sort();
  assert.deepEqual(plannedCommands, scripts['test:browser'].split('&&').map(command => command.trim()).sort());
});

test('a duplicate Linux or macOS entry fails before planning the jobs', () => {
  for (const script of ['test:html-state-browser', 'test:room-input-browser']) {
    assert.throws(() => planBrowserChecks({
      ...scripts, 'test:browser': `${scripts['test:browser']} &&  npm run ${script}`,
    }), { message: `Duplicate browser suite entry: ${script}. List it once in test:browser in prototypes/surface-shell-a-b/package.json.` });
  }
});
