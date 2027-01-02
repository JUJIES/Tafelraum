import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
import {npmSupplement, cargoSupplement} from './supplemental.mjs';

const target = 'aarch64-apple-darwin';
const digest = data => createHash('sha256').update(data).digest('hex');
const readJSON = async file => JSON.parse(await readFile(file, 'utf8'));
const filename = /^(?:licen[sc]es?|notice[s]?|copying|copyright|unlicense|third[-_ ]?party(?:[-_ ]?(?:notices?|licen[sc]es?))?)(?:[._-]|$)/i;

async function originals(directory, prefix = '') {
  const documents = [];
  for (const entry of await readdir(path.join(directory, prefix), {withFileTypes:true})) {
    const file = prefix + entry.name;
    if (entry.isDirectory() && entry.name !== 'node_modules' && !entry.name.startsWith('.')) {
      documents.push(...await originals(directory, file + '/'));
    } else if (entry.isFile() && filename.test(entry.name) && !/\.(?:[cm]?js|ts|map|rs)$/i.test(entry.name)) {
      const text = await readFile(path.join(directory, file), 'utf8');
      assert(text.trim() && !text.includes('\0') && !text.includes('\uFFFD'), 'Invalid notice ' + file);
      documents.push({file, text});
    }
  }
  return documents.sort((a,b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
}

// A standalone NOTICE or a nested component licence cannot replace the package grant.
const hasGrant = documents => documents.some(({file}) => /^(?:licen[sc]e|copying|unlicense)(?:[._-]|$)/i.test(file));

async function optionalPackage(directory) {
  try { return await readJSON(path.join(directory, 'package.json')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function collectNpm(app, resources, add) {
  const lock = await readJSON(path.join(app, 'package-lock.json'));
  const chat = path.join(resources, 'experiments/agent-integration/runtime/node_modules');
  for (const location of Object.keys(lock.packages).sort()) {
    if (!location) continue;
    const pinned = lock.packages[location];
    const name = pinned.name ?? location.split('node_modules/').at(-1);
    const directory = path.join(app, location);
    const pkg = await optionalPackage(directory);
    if (!pkg && pinned.optional) continue;
    assert(pkg && pkg.version === pinned.version && pkg.name === name, 'Missing or changed npm package ' + location);
    const id = name + '@' + pkg.version;
    const license = pkg.license ?? pinned.license ?? (['fuzzy@0.1.3', 'khroma@2.1.0'].includes(id) ? 'MIT' : null);
    if (pinned.license) assert.equal(license, pinned.license, id);
    const row = {ecosystem:'npm', name, version:pkg.version, license, location, development:pinned.dev === true};
    const documents = await originals(directory);
    if (!hasGrant(documents)) {
      const supplement = await npmSupplement(app, directory, pkg);
      assert(supplement.length, 'Review missing licence or notice for npm ' + id);
      documents.push(...supplement);
    }
    if (location === 'node_modules/' + name) {
      const staged = path.join(chat, name);
      const bundled = await optionalPackage(staged);
      if (bundled) {
        assert(bundled.version === pkg.version && bundled.name === name, 'Changed chat package ' + name);
        assert.deepEqual(await originals(staged), documents, 'Changed chat notices ' + name);
        row.chatRuntime = true;
      }
    }
    if (license?.includes('MPL-2.0')) {
      if (id === 'dompurify@3.5.1') row.source = 'https://github.com/cure53/DOMPurify/tree/3.5.1';
      else if (['lightningcss@1.33.0','lightningcss-darwin-arm64@1.33.0'].includes(id))
        row.source = 'https://github.com/parcel-bundler/lightningcss/tree/1d680fa14e9a089c92dc0929f869d6757ae91c30';
      else throw Error('Review MPL source for ' + id);
    }
    add(row, documents);
  }
}

// Track both roles for libraries used by the app and by a build script.
// Procedural macros and everything below a build edge execute on the host.
function cargoRoles({packages, resolve}) {
  const nodes = new Map(resolve.nodes.map(node => [node.id, node.deps]));
  const macros = new Set(packages.filter(pkg => pkg.targets.some(t => t.kind.includes('proc-macro'))).map(pkg => pkg.id));
  const roles = new Map();
  function visit(id, role) {
    if (!roles.has(id)) roles.set(id, new Set());
    if (roles.get(id).has(role)) return;
    roles.get(id).add(role);
    for (const dep of nodes.get(id)) {
      for (const {kind} of dep.dep_kinds) {
        if (kind === 'dev') continue;
        visit(dep.pkg, kind === 'build' || macros.has(dep.pkg) ? 'build' : role);
      }
    }
  }
  visit(resolve.root, 'runtime');
  return roles;
}

async function cargoMetadata(app) {
  const {stdout} = await promisify(execFile)('cargo', [
    'metadata', '--locked', '--format-version', '1', '--filter-platform', target, '--features', 'tauri/custom-protocol',
  ], {cwd:path.join(app,'src-tauri'), maxBuffer:32 * 1024 * 1024});
  return JSON.parse(stdout);
}

async function collectCargo(app, metadata, destination, add) {
  const roles = cargoRoles(metadata);
  const lock = await readFile(path.join(app,'src-tauri/Cargo.lock'), 'utf8');
  for (const pkg of metadata.packages) {
    if (!roles.has(pkg.id) || pkg.id === metadata.resolve.root) continue;
    const {name, version, license} = pkg;
    // This first-party crate is shared with the backup lab. Only accept its
    // checked-in manifest and the same project licence as the desktop app.
    if (pkg.source === null && name === 'archive-container') {
      const directory = path.join(app, 'src-tauri/src/archive-container');
      assert.equal(pkg.manifest_path, path.join(directory, 'Cargo.toml'));
      const projectLicense = path.resolve(app, '../../LICENSE');
      assert.equal(path.resolve(directory, pkg.license_file), projectLicense);
      add({ecosystem:'cargo', name, version, license:'GPL-3.0-or-later', roles:[...roles.get(pkg.id)].sort()},
        [{file:'LICENSE', text:await readFile(projectLicense, 'utf8')}]);
      continue;
    }
    assert.equal(pkg.source, 'registry+https://github.com/rust-lang/crates.io-index', 'Review non-registry crate ' + name);
    const directory = path.dirname(pkg.manifest_path);
    const documents = await originals(directory);
    if (!hasGrant(documents) || name === 'siphasher') {
      const supplement = await cargoSupplement(pkg, metadata.packages);
      assert(supplement.length, 'Review missing licence or notice for cargo ' + name);
      documents.push(...supplement);
    }
    const row = {ecosystem:'cargo', name, version, license, roles:[...roles.get(pkg.id)].sort()};
    if (license?.includes('MPL-2.0')) {
      const artifact = name + '-' + version + '.crate';
      const registry = path.dirname(directory);
      const bytes = await readFile(path.resolve(registry, '../../cache', path.basename(registry), artifact));
      row.sha256 = digest(bytes);
      const entry = lock.split('[[package]]').find(block => block.trimStart().startsWith(
        'name = "' + name + '"\nversion = "' + version + '"\nsource = "' + pkg.source + '"\n'));
      assert(entry?.includes('checksum = "' + row.sha256 + '"'), 'MPL archive differs from Cargo.lock: ' + artifact);
      row.source = 'sources/' + artifact;
      await writeFile(path.join(destination, row.source), bytes, {flag:'wx'});
    }
    add(row, documents);
  }
}

export async function collectMacNotices(app, resources, metadata) {
  const destination = path.join(resources, 'runtime/licenses/dependencies');
  await mkdir(destination);
  await mkdir(path.join(destination,'sources'));
  const packages = [];
  const sections = ['Tafelraum macOS ARM64 — dependency notices\nIncludes build tools and transitive dependencies. Source paths are relative to this file.\n'];
  function add(row, documents) {
    const label = row.ecosystem + ' ' + row.name + '@' + row.version;
    assert(row.license && documents.length, 'Review missing licence or notice for ' + label);
    sections.push('\n===== ' + label + ' (' + row.license + ') =====\n');
    if (row.source) sections.push('Source: ' + row.source + '\n');
    row.documents = documents.map(({file,text}) => {
      sections.push('\n--- ' + file + ' ---\n' + text + '\n');
      return {file, sha256:digest(text)};
    });
    packages.push(row);
  }
  await collectNpm(app, resources, add);
  await collectCargo(app, metadata ?? await cargoMetadata(app), destination, add);
  const notices = sections.join('');
  const inventory = {schemaVersion:1, target, noticesSha256:digest(notices), packages};
  await writeFile(path.join(destination,'NOTICES.txt'), notices, {flag:'wx'});
  await writeFile(path.join(destination,'inventory.json'), JSON.stringify(inventory,null,2) + '\n', {flag:'wx'});
  return {target, packages:packages.length, noticesSha256:inventory.noticesSha256};
}
