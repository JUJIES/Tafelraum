import {createHash} from 'node:crypto';
import {readFile, readdir, realpath} from 'node:fs/promises';
import {join, posix, sep} from 'node:path';

const referenceIndex = 'docs/agent-references/README.md';

// Preserve literal matches first, then accept all words in any order.
export function rankedMatches(entries, query, describe) {
  const phrase = query.trim().toLowerCase();
  const words = phrase.split(/\s+/);
  const exact = [], related = [];
  for (const entry of entries) {
    const text = describe(entry).toLowerCase();
    if (text.includes(phrase)) exact.push(entry);
    else if (words.every(word => text.includes(word))) related.push(entry);
  }
  return exact.concat(related);
}

// Concepts expand only curated rows. Keep paths, archive queries and excerpts literal.
const concepts = [
  ['rechnen', 'berechn', 'rechenweg', 'sachaufgab', 'fahrzeit', 'rechenfeld', 'rechnung'],
  ['hilf', 'scaffold', 'gestuft', 'unterstuetz', 'schrittweis'],
  ['abbildung', 'illustr', 'skizz', 'bild', 'visuell'],
  ['tastatur', 'pfeilnavigation', 'keyboard'],
  ['kreuzwort', 'raetsel', 'loesungswort', 'buchstaben'],
  ['zuordn', 'matching', 'verbinden'],
  ['vortrag', 'sprechen', 'speaking', 'praesentier'],
  ['leseverstehen', 'lesetext', 'reading'],
  ['hoerverstehen', 'listening', 'zuhoeren'],
  ['uebersetz', 'sprachmittlung', 'translation'],
  ['schreibraum', 'notizflaech', 'antwortfeld', 'schreibflaech'],
  ['beschrift', 'benennen', 'labeling'],
];
const normalize = text => text.toLowerCase().replaceAll('ä','ae').replaceAll('ö','oe')
  .replaceAll('ü','ue').replaceAll('ß','ss');
const subjects = new Set('physik biologie bio chemie mathematik mathe englisch deutsch geschichte geografie erdkunde kunst musik ethik religion informatik sport politik wirtschaft franzoesisch spanisch'.split(' '));
const filler = new Set('ein eine einem einer die der das den mit und fuer zum zur von im in am an auf bei aus zu durch nach ohne wie dem'.split(' '));

function relatedCase(query, row) {
  const words = [...new Set(normalize(query).match(/[a-z0-9]+/g))].filter(w => !filler.has(w));
  const terms = words.filter(w => !/^(arbeitsblatt|arbeitsblaetter|worksheet)$/.test(w));
  const text = normalize(row);
  const reasons = [];
  let score = 0;
  for (const word of terms) {
    if (text.includes(word)) {
      score += 3;
      reasons.push(word);
      continue;
    }
    const group = concepts.find(g => g.some(stem => word.includes(stem)));
    const match = group?.find(stem => text.includes(stem));
    if (match) {
      score++;
      reasons.push(word + ' ≈ ' + match);
    }
  }
  const missingSubject = terms.find(term => subjects.has(term) && !text.includes(term));
  if (missingSubject) {
    // Keep an explicit subject mismatch visible. Require the remaining request
    // to match a learning activity rather than dropping arbitrary unknown terms.
    if (!score || reasons.length !== terms.length - 1 ||
        !terms.some(term => concepts.some(group => group.some(stem => term.includes(stem))))) return;
    return {score: 0, reasons: [...reasons, 'Fachübergreifende Anregung · ' + missingSubject + ' nicht belegt']};
  }
  // One hit in an unrelated phrase is insufficient.
  if (!score || reasons.length * 2 <= terms.length) return;
  return {score, reasons};
}

function findReferences(markdown, query, files, compact = false) {
  const matches = [];
  const rows = [...markdown.split('\n').entries()].filter(([, row]) => row.startsWith('|'));
  const literal = rankedMatches(rows, query, ([, row]) => row);
  const related = new Map();
  if (query.trim()) for (const entry of rows) {
    if (literal.includes(entry)) continue;
    const hit = relatedCase(query, entry[1]);
    if (hit) related.set(entry, hit);
  }
  const ranked = [...literal, ...[...related.keys()].sort((a,b) => related.get(b).score - related.get(a).score)];
  for (const entry of ranked) {
    const [index, row] = entry;
    const paths = new Set();
    const text = row.replace(/\[([^\]]+)\]\(([^)#]+)(?:#[^)]*)?\)/g, (_, label, link) => {
      if (/^(?:\w+:|\/)/.test(link)) return label;
      const path = posix.join(posix.dirname(referenceIndex), link);
      if (files.has(path)) paths.add(path);
      return label;
    });
    if (paths.size) {
      const summary = text.split('|').map(cell => cell.trim()).filter(Boolean).slice(0, compact ? 2 : undefined).join(' · ');
      const packages = new Set();
      for (const path of paths) {
        const directory = posix.dirname(path);
        if (posix.dirname(directory) === posix.dirname(referenceIndex) && files.has(directory + '/manifest.json')) {
          packages.add(directory);
        }
      }
      matches.push({line: index + 1, paths: [...paths], summary: summary.slice(0, 480),
        ...(related.has(entry) && {relatedBy: related.get(entry).reasons}),
        ...(packages.size && {previewPaths: [...packages]})});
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
  async function verifiedBytes(path, file) {
    if (!file) throw Error('Die Textdatei gehört nicht zur freigegebenen Auswahl: ' + path);
    const source = await realpath(join(root, path));
    if (!source.startsWith(root + sep)) throw Error('Unerwarteter Kit-Pfad.');
    const bytes = await readFile(source);
    if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw Error('Die Kit-Datei wurde seit dem Start verändert.');
    return bytes;
  }
  async function read(path) {
    return (await verifiedBytes(path, files.get(path))).toString('utf8');
  }
  async function cases(compact = false) {
    return files.has(referenceIndex) ? findReferences(await read(referenceIndex), '', files, compact) : [];
  }
  async function orientation() {
    const lines = [];
    for (const {summary: title} of await cases(true)) {
      const label = title.length > 105 ? title.slice(0, 102).replace(/ [^ ]*$/, '') + '…' : title;
      if (lines.join('\n').length + label.length + 1 > 1500) break;
      lines.push(label);
    }
    return lines.join('\n');
  }
  async function previews(paths) {
    if (!Array.isArray(paths) || !paths.length || paths.length > 4 || new Set(paths).size !== paths.length)
      throw Error('Wähle ein bis vier verschiedene Referenzen.');
    const allowed = new Set((await cases()).flatMap(item => item.previewPaths ?? []));
    return Promise.all(paths.map(async path => {
      if (!allowed.has(path)) throw Error('Unbekannte Referenz.');
      const name = 'docs/agent-references/previews/' + posix.basename(path) + '.png';
      const file = manifest.files.find(f => f.path === name);
      if (!file || file.bytes > 240000) throw Error('Keine Kurzvorschau. Nutze browser mit target kit.');
      const bytes = await verifiedBytes(name, file);
      return 'data:image/png;base64,' + bytes.toString('base64');
    }));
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
  async function lookup({query = '', path = '', line = 1, overview = false, paths, offset = 0}) {
    if (typeof query !== 'string' || query.length > 120 || typeof path !== 'string'
      || !Number.isSafeInteger(line) || line < 1 || typeof overview !== 'boolean'
      || !Number.isSafeInteger(offset) || offset < 0 || (overview && path)) throw Error('Ungültige Suche im Agent Kit.');
    const needle = query.trim().toLowerCase();
    if (paths !== undefined) {
      if (path || overview || line !== 1 || !Array.isArray(paths) || !paths.length || paths.length > 6) {
        throw Error('Wähle ein bis sechs Kit-Pfade für Ausschnitte.');
      }
      const sections = [];
      for (const name of paths) {
        const source = await read(name);
        const start = needle ? source.toLowerCase().indexOf(needle, offset) : offset;
        if (start < 0 || start >= source.length) {
          sections.push({path: name, found: false});
          continue;
        }
        const end = Math.min(start + 2400, source.length);
        sections.push({path: name, start, text: source.slice(start, end),
          ...(end < source.length && {nextOffset: end})});
      }
      return {sections};
    }
    if (offset) throw Error('offset benötigt paths.');
    if (!path) {
      const page = entries => entries.slice(line - 1, line + 29);
      const result = {};
      if (files.has(referenceIndex)) {
        result.referenceIndex = referenceIndex;
        if (needle || overview) {
          const references = findReferences(await read(referenceIndex), query, files);
          result.referenceTotal = references.length;
          result.references = page(references);
        }
      }
      if (overview) return result.references ? result : {referenceTotal: 0, references: []};
      const matches = rankedMatches(files.keys(), query, name => name);
      const names = page(matches);
      const listed = new Set([...names, ...(result.references ?? []).flatMap(entry => entry.paths)]);
      return {...result, total: matches.length, paths: names,
        reading: Object.fromEntries([...listed].map(name => [name, reading(name)]))};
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
  return {files, read, verifiedSkillRoot, lookup, orientation, previews, verifyReference};
}
