// The kit build checks bytes without launching a browser or relying on local fonts.
// Only a successful refresh records which renderer and inputs produced each PNG.
import {lstat, mkdir, readFile, realpath, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {digest} from '../prototypes/surface-shell-a-b/agent-kit-contract.mjs';

function missing(error) {
  if (error.code !== 'ENOENT') throw error;
}

async function readOptional(file) {
  const stat = await lstat(file).catch(missing);
  if (!stat) return;
  if (!stat.isFile() || stat.nlink !== 1) throw Error('Unsafe preview file ' + file);
  return readFile(file);
}

async function writeOutput(file, bytes) {
  await mkdir(path.dirname(file),{recursive:true});
  await writeFile(file,bytes);
}

export async function syncPreviews(repository, {renderer, receipt, entries, force=false, check=false, chrome=false}) {
  const root = await realpath(repository);
  const local = async name => {
    const file = path.resolve(root, name);
    if (!file.startsWith(root + path.sep)) throw Error('Unsafe preview path ' + name);
    // Reject links even if a nested output directory has not been created yet.
    let parent = path.dirname(file);
    while (parent !== root) {
      const stat = await lstat(parent).catch(missing);
      if (stat && !stat.isDirectory()) throw Error('Unsafe preview directory ' + name);
      parent = path.dirname(parent);
    }
    return file;
  };
  const record = await local(receipt);
  const bytes = await readOptional(record);
  const previous = bytes ? JSON.parse(bytes) : {};
  const next = {renderer:digest(await readFile(new URL(renderer))), images:{}};
  const pending = [], writes = new Map();
  for (const {path:name,sources,render} of entries) {
    const hashes = [];
    for (const source of [...sources].sort()) {
      const file = path.resolve(root, source);
      if (!file.startsWith(root + path.sep) || await realpath(file) !== file)
        throw Error('Unsafe preview source ' + source);
      hashes.push([source,digest(await readFile(file))]);
    }
    const input = digest(JSON.stringify(hashes));
    const file = await local(name);
    const png = await readOptional(file);
    const output = png && digest(png);
    const prior = previous.images?.[name];
    next.images[name] = {input,output};
    if (force || next.renderer !== previous.renderer || !output || input !== prior?.input || output !== prior?.output)
      pending.push({name,render});
  }
  const serialize = () => JSON.stringify(next, null, 2)+'\n';
  if (check && (pending.length || serialize() !== bytes?.toString()))
    throw Error('Stale previews in ' + receipt + ' ' + pending.map(p=>p.name).join(', ') +
      '. Run node scripts/reference-previews.mjs');
  if (pending.length) {
    const {chromium} = createRequire(new URL('../prototypes/surface-shell-a-b/package.json', import.meta.url))('playwright');
    const browser = await chromium.launch(chrome ? {channel:'chrome'} : {});
    try {
      for (const {name,render} of pending) {
        const image = await render(browser);
        if (!image.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) || image.length > 240000)
          throw Error('Invalid or oversized preview ' + name);
        const item = next.images[name];
        const output = digest(image);
        if (item.output !== output) writes.set(name,image);
        item.output = output;
      }
    } finally { await browser.close(); }
    for (const [name,image] of writes) await writeOutput(path.join(root,name),image);
  }
  if (!check && serialize() !== bytes?.toString()) await writeOutput(record,serialize());
  return {count:entries.length, updated:pending.map(p=>p.name), changed:[...writes.keys()]};
}
