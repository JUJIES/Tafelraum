// Reviewed upstream evidence for archives lacking their own complete text.
// Keep exceptions local to the package and fail on unreviewed changes.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import path from 'node:path';

const originals = {
  'intl_pluralrules-MIT.txt': ['zbraniecki/pluralrules/d0715d5b7cca72e228d6e6c4de154bd30dfdd06a/intl_pluralrules/LICENSE-MIT', '23f18e03dc49df91622fe2a76176497404e46ced8a715d9d2b67a7446571cca3'],
  'fluent-langneg-MIT.txt': ['projectfluent/fluent-langneg-rs/7fdc590466ea63ca2367ac10fb1b881fe561f1a8/LICENSE-MIT', '016fcc02048817d628b04b140c54db290fd9d29a5e8a55b77871194e810716ac'],
  'cookie-factory-MIT.txt': ['rust-bakery/cookie-factory/d36b805dbd7dd65f2df947235c5bcc573afe2c76/LICENSES/MIT.txt', 'd09216dc1ea5f273997667935a8d6514d80f00b89fb6954ecc3a43e0a6e360de'],
  'age-MIT.txt': ['str4d/rage/be76859e15521b697a69a22db6dd6253027a9fc0/LICENSE-MIT', 'fe56c030c2d8c3404a37fe711cebb27ebea13d0aacf7e3524db4198335ad8cd1'],
  'radix-MIT.txt': ['radix-ui/primitives/3c5e05fab070dfa68212230e85baf0879269c57d/LICENSE', '0e80a2d229d2fd4fc7e8636142ec5d0ff0bc031f14c15b682e2ac01dfd5b5138'],
  'react-remove-scroll-bar-MIT.txt': ['theKashey/react-remove-scroll-bar/7301c160fda44cb8cf2b9fdfde61efad35736196/LICENSE', 'a79aae0c0f21990d9d963bb3c5a79cdcea9a46f8523ba55c58d7fe776b6ebc84'],
  'objc2-LICENSE.md': ['madsmtm/objc2/8852b424193ca41602281b3d7540d7c8ed51e49a/LICENSE.md', '7f976f7e9cb2d87df7230606feb932c3f21ac0e664045a775b600046ff850c54'],
  'alloc-stdlib-BSD.txt': ['dropbox/rust-alloc-no-stdlib/0a81fd6928ea3b33c8cd484aa4575d50ffb98012/LICENSE', 'c0c56f26d9c051cac4d200c34c84e7ae9aaa853e01a982a1df08b09931e518ae'],
};

async function upstream(file) {
  const [url, digest] = originals[file];
  const text = await readFile(new URL(file, import.meta.url), 'utf8');
  assert.equal(createHash('sha256').update(text).digest('hex'), digest, file);
  return {file: 'https://raw.githubusercontent.com/' + url, text};
}

async function fromPackage(directory, file) {
  return {file, text: await readFile(path.join(directory, file), 'utf8')};
}

export async function npmSupplement(app, directory, pkg) {
  const id = pkg.name + '@' + pkg.version;
  if (pkg.name.startsWith('@radix-ui/') && pkg.license === 'MIT' &&
      pkg.repository?.url?.endsWith('/radix-ui/primitives.git')) return [await upstream('radix-MIT.txt')];
  if (id === 'react-remove-scroll-bar@2.3.8') return [await upstream('react-remove-scroll-bar-MIT.txt')];
  if (['fastdom@1.0.12', 'strictdom@1.0.1', 'splaytree@3.2.3'].includes(id)) {
    const file = pkg.name === 'splaytree' ? 'Readme.md' : 'README.md';
    const {text} = await fromPackage(directory, file);
    const start = text.indexOf('## License');
    assert(start >= 0 && text.slice(start).includes('Permission is hereby granted'), id);
    return [{file: file + '#license', text: text.slice(start)}];
  }
  if (id === '@fluentui/svg-icons@1.1.348') return [await fromPackage(app, 'public/licenses/fluent-system-icons/LICENSE')];
  if (['@rrweb/types','@rrweb/utils','rrweb','rrdom','rrweb-snapshot'].includes(pkg.name) && pkg.version === '2.2.0')
    return [await fromPackage(app, 'public/licenses/rrweb-2.2.0-MIT.txt')];
  const parent = {
    '@napi-rs/canvas-darwin-arm64': '@napi-rs/canvas',
    '@rolldown/binding-darwin-arm64': 'rolldown',
    '@tauri-apps/cli-darwin-arm64': '@tauri-apps/cli',
  }[pkg.name];
  if (!parent) return [];
  const base = 'node_modules/' + parent + '/';
  assert.equal(JSON.parse((await fromPackage(app, base + 'package.json')).text).version, pkg.version, id);
  const files = parent === '@tauri-apps/cli' ? ['LICENSE-MIT', 'LICENSE-APACHE-2.0'] : ['LICENSE'];
  return Promise.all(files.map(file => fromPackage(app, base + file)));
}

export async function cargoSupplement(pkg, packages) {
  const id = pkg.name + '@' + pkg.version;
  const backupGrants = {
    'age@0.13.0': 'age-MIT.txt',
    'age-core@0.13.0': 'age-MIT.txt',
    'cookie-factory@0.3.3': 'cookie-factory-MIT.txt',
    'fluent-langneg@0.13.1': 'fluent-langneg-MIT.txt',
    'intl_pluralrules@7.0.2': 'intl_pluralrules-MIT.txt',
  };
  if (backupGrants[id] && pkg.license?.includes('MIT')) return [await upstream(backupGrants[id])];
  if (id === 'io_tee@0.1.1' && pkg.license === 'MIT OR Apache-2.0')
    return [await terms('tauri', 'LICENSE-APACHE-2.0', 'Apache License')];
  if (id === 'alloc-stdlib@0.3.0') return [await upstream('alloc-stdlib-BSD.txt')];
  // These crates refer to standard terms without including the full grant.
  // Keep the upstream attribution and supply the terms separately.
  async function terms(provider, file, start) {
    const source = packages.find(p => p.name === provider);
    const doc = await fromPackage(path.dirname(source.manifest_path), file);
    const index = doc.text.indexOf(start);
    assert(index >= 0, provider + '/' + file);
    return {file: 'Standard terms from ' + provider + '@' + source.version + '/' + file, text: doc.text.slice(index)};
  }
  if (id === 'selectors@0.41.0') return [await terms('cssparser', 'LICENSE', 'Mozilla Public License Version 2.0')];
  if (id === 'tauri-plugin@2.8.1') {
    const tauri = packages.find(p => p.name === 'tauri');
    return Promise.all(['LICENSE-MIT', 'LICENSE-APACHE-2.0'].map(async file => ({
      ...await fromPackage(path.dirname(tauri.manifest_path), file), file: 'tauri@' + tauri.version + '/' + file,
    })));
  }
  if (id === 'siphasher@1.0.3' || (pkg.repository === 'https://github.com/madsmtm/objc2' && pkg.license.includes('MIT'))) {
    const grant = await terms('tauri', 'LICENSE-MIT', 'Permission is hereby granted');
    if (pkg.name === 'siphasher') return [grant];
    return [await upstream('objc2-LICENSE.md'), {
      file: 'Crate attribution', text: (pkg.authors.join(', ') || 'objc2 contributors') + '\n' + pkg.repository,
    }, grant];
  }
  return [];
}
