import assert from 'node:assert/strict';
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appPackage = new URL('../prototypes/surface-shell-a-b/package.json', import.meta.url);

export function planBrowserChecks(scripts) {
  // Keep the npm suite authoritative. Every entry belongs to exactly one runner.
  const seen = new Set();
  const suite = scripts['test:browser'].split('&&').map(command => {
    const script = command.trim().match(/^npm run (test:[a-z0-9:-]+)$/)?.[1];
    assert.ok(script && Object.hasOwn(scripts, script), `Unrecognised browser suite command: ${command}`);
    assert.ok(!seen.has(script), `Duplicate browser suite entry: ${script}. List it once in test:browser in prototypes/surface-shell-a-b/package.json.`);
    seen.add(script);
    return script;
  });
  // Retain the established macOS rendering environment for pixel and input checks.
  const macosScripts = ['test:canvas-formatting-browser', 'test:room-input-browser'];
  for (const script of macosScripts) {
    assert.ok(suite.includes(script), `Missing macOS browser check: ${script}`);
  }
  const macos = suite.filter(script => macosScripts.includes(script));
  const linux = suite.filter(script => !macosScripts.includes(script));
  const groups = [
    { name: 'archive', start: 0 },
    { name: 'html-and-hardening', start: linux.indexOf('test:html-state-browser') },
    { name: 'startup', start: linux.indexOf('test:developer-start') },
    { name: 'agent-and-ui', start: linux.indexOf('test:agent-onboarding') },
  ];
  const include = groups.map(({ name, start }, index) => {
    const end = groups[index + 1]?.start ?? linux.length;
    assert.ok(start >= 0 && end > start, `Missing or out-of-order browser suite boundary for ${name}`);
    return { name, scripts: linux.slice(start, end).join(' ') };
  });
  return { linux: include, macos };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { scripts } = JSON.parse(readFileSync(appPackage, 'utf8'));
  const { linux, macos } = planBrowserChecks(scripts);
  console.log({ linux, macos });
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `matrix=${JSON.stringify({ include: linux })}\nmacos-scripts=${macos.join(' ')}\n`);
  }
}
