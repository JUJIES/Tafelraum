import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {lstat, readdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {archiveTar} from './archive-tar.mjs';

const webText = /\.(?:[cm]?js|css|html?|json|map|svg|webmanifest|xml)$/i;
// Shared UI strings can mention Lerndeck. Reject the provider origins and
// shipped assets that enable the private integration.
const privateReference = /lerndeck\.jujies\.app|live-canvas\.jujies\.app|apps\/lerndeck\.svg/i;
const privateRegistration = /[{,]\s*(?:id|"id"|'id')\s*:\s*["']lerndeck["']/;
const privatePath = /(?:^|\/)(?:embedded-app\.json$|apps\/lerndeck\.svg|licenses\/lerndeck(?:\/|$))/i;

async function verifyWebAssets(names, readAsset) {
  assert.ok(names.includes('index.html'), 'Missing built desktop web entry point');
  assert.equal(new Set(names).size, names.length, 'Duplicate desktop web asset');
  for (const name of names) {
    // Match exact archive members without globbing or extracting a download.
    assert.ok(!/[\\*?\[\]\x00-\x1f]/.test(name) &&
      name.split('/').every(part => part && part !== '.' && part !== '..'), 'Invalid desktop web asset path');
    assert.doesNotMatch(name, privatePath, 'Private asset in shared desktop web build: ' + name);
    if (webText.test(name)) {
      const source = await readAsset(name);
      assert.ok(!privateReference.test(source) && !privateRegistration.test(source),
        'Private registration, service or asset reference in shared desktop web build: ' + name);
    }
  }
}

export async function verifyDesktopWebDirectory(directory) {
  assert.ok((await lstat(directory)).isDirectory(), 'Expected a desktop web directory');
  const files = [];
  async function collect(parent, prefix = '') {
    for (const entry of await readdir(parent, {withFileTypes:true})) {
      const name = prefix + entry.name;
      assert.doesNotMatch(name, privatePath, 'Private asset in shared desktop web build: ' + name);
      if (entry.isDirectory()) await collect(path.join(parent, entry.name), name + '/');
      else {
        assert.ok(entry.isFile(), 'Unexpected desktop web asset type: ' + name);
        files.push(name);
      }
    }
  }
  await collect(directory);
  // New desktop builds have two Vite entries. Keep historical ZIP checks independent.
  assert.ok(files.includes('room.html'), 'Missing built desktop Room entry point: room.html');
  return verifyWebAssets(files, name => readFile(path.join(directory, name), 'utf8'));
}

export async function verifyDesktopWebZip(zip, {bundleName, profile}) {
  const windows = process.platform === 'win32';
  const inspect = args => execFileSync(windows ? archiveTar : 'unzip', args, {
    encoding:'utf8', maxBuffer:64 * 1024 * 1024,
  });
  const entries = inspect(windows ? ['-tf', zip] : ['-Z1', zip])
    .split(/\r?\n/).map(raw => ({raw, name:raw.replace(/^\.\//, '')}));
  const resourcePath = /^([^/]+\.app)\/Contents\/Resources\/desktop-resources\//;
  const resourceEntries = entries.filter(entry => resourcePath.test(entry.name));
  const bundles = new Set(resourceEntries.map(entry => entry.name.match(resourcePath)[1]));
  assert.equal(bundles.size, 1, 'Expected one packaged desktop resource directory');
  const [foundBundle] = bundles;
  // Old Public ZIPs can omit bundleName and still use the earlier app name.
  const allowed = bundleName ? [bundleName] : ['Tafelraum Public.app', 'Tafelraum.app'];
  assert.ok(allowed.includes(foundBundle), 'Unexpected packaged desktop resource directory');

  const readMember = member => inspect(windows ? ['-xOf', zip, member] : ['-p', zip, member]);
  const resources = resourceEntries.map(entry => ({raw:entry.raw, name:entry.name.replace(resourcePath, '')}));
  const distributions = resources.filter(entry => entry.name === 'server/distribution.json');
  assert.equal(distributions.length, 1, 'Expected one packaged desktop distribution profile');
  const embedded = JSON.parse(readMember(distributions[0].raw));
  assert.equal(embedded.profile, profile, 'Packaged distribution profile differs from download manifest');
  // Historical MDM packages carried their personal feature set in the web build.
  if (embedded.profile === 'personal') return;

  for (const entry of entries) assert.doesNotMatch(entry.name,privatePath,'Private asset in desktop ZIP');
  const assets = resources.filter(entry => entry.name.startsWith('web/') && !entry.name.endsWith('/'))
    .map(entry => ({raw:entry.raw, name:entry.name.slice(4)}));
  const members = new Map(assets.map(entry => [entry.name,entry.raw]));
  return verifyWebAssets(assets.map(entry => entry.name), name => readMember(members.get(name)));
}
