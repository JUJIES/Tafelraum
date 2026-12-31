import assert from 'node:assert/strict';

// Only official public artifacts point to a published commit. Development
// bundles can include uncommitted changes or commits outside this repository.
export function macSourceNote({channel, sourceCommit}) {
  if (channel !== 'public') return '';
  assert.equal(typeof sourceCommit, 'string');
  assert.match(sourceCommit, /^[a-f0-9]{40}$/, 'Missing published Mac source commit');
  const repo = 'https://github.com/JUJIES/Tafelraum';
  return [
    '', 'Source code / Quellcode',
    repo + '/archive/' + sourceCommit + '.zip',
    repo + '/tree/' + sourceCommit,
    'Build instructions / Bauanleitung',
    repo + '/blob/' + sourceCommit + '/docs/DEVELOPMENT_MAC.md', '',
  ].join('\n');
}
