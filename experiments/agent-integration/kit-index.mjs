import {createHash} from 'node:crypto';
import {readFile, readdir, realpath} from 'node:fs/promises';
import {join, posix, sep} from 'node:path';

const referenceIndex = 'docs/agent-references/README.md';

function findReferences(markdown, needle, files) {
  const matches = [];
  for (const [index, row] of markdown.split('\n').entries()) {
    if (!row.startsWith('|') || !row.toLowerCase().includes(needle)) continue;
    const paths = new Set();
    const text = row.replace(/\[([^\]]+)\]\(([^)#]+)(?:#[^)]*)?\)/g, (_, label, link) => {
      if (/^(?:\w+:|\/)/.test(link)) return label;
      const path = posix.join(posix.dirname(referenceIndex), link);
      if (files.has(path)) paths.add(path);
      return label;
    });
    if (paths.size) {
      const summary = text.split('|').map(cell => cell.trim()).filter(Boolean).join(' · ');
      matches.push({line: index + 1, paths: [...paths], summary: summary.slice(0, 480)});
    }
  }
  return matches;
}

export const kitReadLimit = 70_000;
export const fullKitText = path => /\.(?:md|html|css|json)$/i.test(path);

export async function kitIndex(kit) {
  const root = await realpath(kit.root);
  const manifest = JSON.parse(await readFile(join(root, 'agent-kit.json'), 'utf8'));
  if (manifest.revision !== kit.revision) throw Error('Das Agent Kit passt nicht zur geöffneten Vorschau.');
  const files = new Map(manifest.files.filter(file => /\.(md|html|css|json|mjs)$/i.test(file.path))
    .map(file => [file.path, file]));
  async function read(path) {
    const file = files.get(path);
    if (!file) throw Error('Die Textdatei gehört nicht zur freigegebenen Auswahl: ' + path);
    const source = await realpath(join(root, path));
    if (!source.startsWith(root + sep)) throw Error('Unerwarteter Kit-Pfad.');
    const bytes = await readFile(source);
    if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw Error('Die Kit-Datei wurde seit dem Start verändert.');
    return bytes.toString('utf8');
  }
  async function verifiedSkillRoot() {
    const prefix = '.agents/skills';
    const expected = new Set(manifest.files.map(file => file.path).filter(path => path.startsWith(prefix + '/')));
    if (!expected.size) return undefined; // Minimal synthetic kits have no skills.
    async function verifyDirectory(path) {
      const absolute = join(root, path);
      if (await realpath(absolute) !== absolute) throw Error('Unerwarteter Skill-Ordner im Agent Kit.');
      for (const entry of await readdir(absolute, {withFileTypes: true})) {
        const name = path + '/' + entry.name;
        if (entry.isDirectory() && [...expected].some(file => file.startsWith(name + '/'))) {
          await verifyDirectory(name);
        } else if (entry.isFile() && expected.delete(name)) {
          await read(name);
        } else {
          throw Error('Unerwartete Skill-Datei im Agent Kit.');
        }
      }
    }
    await verifyDirectory(prefix);
    if (expected.size) throw Error('Das Skill-Verzeichnis des Agent Kits ist unvollständig.');
    return join(root, prefix);
  }
  function reading(path) {
    const {bytes} = files.get(path);
    return {bytes, tool: fullKitText(path) && bytes <= kitReadLimit ? 'read_kit' : 'search_kit'};
  }
  async function lookup({query = '', path = '', line = 1}) {
    if (typeof query !== 'string' || query.length > 120 || typeof path !== 'string'
      || !Number.isSafeInteger(line) || line < 1) throw Error('Ungültige Suche im Agent Kit.');
    const needle = query.trim().toLowerCase();
    if (!path) {
      const matches = [...files.keys()].filter(key => key.toLowerCase().includes(needle));
      const result = {total: matches.length, paths: matches.slice(line - 1, line + 29)};
      result.reading = Object.fromEntries(result.paths.map(name => [name, reading(name)]));
      if (files.has(referenceIndex)) {
        result.referenceIndex = referenceIndex;
        if (needle) {
          const references = findReferences(await read(referenceIndex), needle, files);
          result.referenceTotal = references.length;
          result.references = references.slice(line - 1, line + 29);
          for (const reference of result.references) {
            for (const name of reference.paths) result.reading[name] ??= reading(name);
          }
        }
      }
      return result;
    }
    const lines = (await read(path)).split('\n');
    const excerpts = [];
    for (let i = line - 1; i < lines.length && excerpts.length < 32; i++) {
      const index = lines[i].toLowerCase().indexOf(needle);
      if (index >= 0) excerpts.push([i + 1, lines[i].slice(Math.max(0, index - 80), index + 240)]);
    }
    return {path, ...reading(path), lines: lines.length, excerpts};
  }
  // Validate the protected copy, including binary assets, before opening it.
  async function verifyReference(directory, staged, inventory) {
    const prefix = directory + '/';
    const expected = new Map(manifest.files.filter(file => file.path.startsWith(prefix))
      .map(file => [file.path.slice(prefix.length), file.sha256]));
    if (expected.size !== inventory.length || !expected.has('manifest.json')) throw Error('Unvollständige Kit-Referenz.');
    for (const {path} of inventory) {
      const bytes = await readFile(join(staged, path));
      if (createHash('sha256').update(bytes).digest('hex') !== expected.get(path)) {
        throw Error('Die Kit-Referenz wurde seit dem Start verändert.');
      }
    }
  }
  return {files, read, verifiedSkillRoot, lookup, verifyReference};
}
