import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {checkDistribution} from './check-distribution.mjs';

const app = 'prototypes/surface-shell-a-b';
const profile = {schemaVersion:1, profile:'public', officialUpdates:false, embeddedApps:[], remoteCanvas:false};

async function fixture(t) {
  const repository = await mkdtemp(path.join(tmpdir(), 'tafelraum-public-source-'));
  t.after(() => rm(repository, {recursive:true, force:true}));
  const git = (...args) => execFileSync('git', args, {cwd:repository, stdio:'pipe'});
  const write = async (file, contents) => {
    const target = path.join(repository, file);
    await mkdir(path.dirname(target), {recursive:true});
    await writeFile(target, typeof contents === 'string' ? contents : JSON.stringify(contents));
  };
  await write(app + '/distribution.json', profile);
  await write(app + '/public/licenses/tafelraum/provenance.json', {assets:[]});
  for (const file of [
    'distribution/desktop-channels.json', 'src-tauri/tauri.conf.json',
    'src-tauri/tauri.public-release.conf.json', 'src-tauri/tauri.windows.conf.json',
  ]) {
    const target = path.join(repository, app, file);
    await mkdir(path.dirname(target), {recursive:true});
    await cp(new URL('../' + app + '/' + file, import.meta.url), target);
  }
  return {repository, git, write};
}

test('the common distribution permits shared AI code without rewriting source', async t => {
  const f = await fixture(t);
  const module = app + '/personal-ai-key.mjs';
  const contents = 'export const sharedAiFixture = true;\n';
  f.git('init', '-q');
  await f.write(module, contents);
  f.git('add', '--', module);
  assert.deepEqual(await checkDistribution(f.repository), {
    profile:'public', remoteCanvas:false, officialUpdates:false,
  });
  assert.equal(await readFile(path.join(f.repository, module), 'utf8'), contents);
});

test('the common distribution rejects private registration and asset provenance', async t => {
  const f = await fixture(t);
  await f.write(app + '/distribution.json', {...profile, embeddedApps:[{id:'lerndeck'}]});
  await assert.rejects(checkDistribution(f.repository), /Unsafe public distribution profile/);
  await f.write(app + '/distribution.json', {...profile, remoteCanvas:true});
  await assert.rejects(checkDistribution(f.repository), /Unsafe public distribution profile/);
  await f.write(app + '/distribution.json', profile);
  await f.write(app + '/public/licenses/tafelraum/provenance.json', {
    assets:[{source:app + '/lerndeck-private/lerndeck.svg'}],
  });
  await assert.rejects(checkDistribution(f.repository), /Private Lerndeck entry/);
});

test('the common distribution rejects private components even outside the Git index', async t => {
  const f = await fixture(t);
  for (const [component, child] of [
    ['services/live-canvas', 'package.json'],
    ['scripts/deploy-mobile-capture.mjs'],
    ['scripts/lerndeck-private', 'prepare.mjs'],
    [app + '/lerndeck-private', 'vite.config.mjs'],
    [app + '/public/apps/lerndeck.svg'],
    [app + '/vite.live.config.ts'],
    [app + '/scripts/publish-update.sh'],
  ]) {
    await f.write(child ? component + '/' + child : component, 'fixture');
    await assert.rejects(checkDistribution(f.repository),
      error => error.message.includes('Personal component present in public source: ' + component));
    await rm(path.join(f.repository, component), {recursive:true});
  }
});

test('the source guard rejects tracked private files even when ignored', async t => {
  const f = await fixture(t);
  f.git('init', '-q');
  await f.write('.gitignore', '*.pem\nlocal-data/\n');
  await f.write('local-data/private.json', '{}');
  await checkDistribution(f.repository);

  for (const [file, reason] of [
    ['test/embedded-app.json', /Private or generated path/],
    ['synthetic.pem', /Private or generated path/],
    ['local-data/private.json', /Private or generated path/],
    ['docs/design/mockups/old.png', /Unapproved historical image/],
    ['docs/unterricht/beispiele/private.md', /Private lesson example/],
  ]) {
    await f.write(file, 'synthetic file');
    f.git('add', '-f', '--', file);
    await assert.rejects(checkDistribution(f.repository), reason);
    f.git('rm', '-f', '--', file);
  }
});

test('the source guard reports personal home paths without echoing the matched data', async t => {
  const f = await fixture(t);
  f.git('init', '-q');
  const file = 'docs/example.md';
  for (const home of [
    ['', 'Users', 'fixture name', 'file.pdf'].join('/'),
    ['', 'home', 'fixture name', 'file.pdf'].join('/'),
    ['C:', 'Users', 'fixture name', 'file.pdf'].join('\\'),
    'file:///' + ['C:', 'Users', 'fixture name', 'file.pdf'].join('/'),
  ]) {
    await f.write(file, home);
    f.git('add', '--', file);
    await assert.rejects(checkDistribution(f.repository), error => {
      assert.match(error.message, /Machine-specific user path in public source: docs\/example\.md/);
      assert.ok(!error.message.includes(home));
      return true;
    });
  }
});

test('the source guard rejects tracked symbolic links', {skip:process.platform === 'win32'}, async t => {
  const f = await fixture(t);
  f.git('init', '-q');
  await symlink('missing', path.join(f.repository, 'source-link'));
  f.git('add', '--', 'source-link');
  await assert.rejects(checkDistribution(f.repository), /Non-regular or redirected file/);
});
