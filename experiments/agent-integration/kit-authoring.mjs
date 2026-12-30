import {kitIndex, fullKitText, kitReadLimit} from './kit-index.mjs';
import {createHash, randomUUID} from 'node:crypto';
import {lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {basename, dirname, isAbsolute, join, relative, sep} from 'node:path';
import {packaged, packagedPrint, chatChromium, serverModule} from './host-layout.mjs';
import {archivedWorksheetPath, worksheetPaths, archiveMaterialPath, bindMaterialDirectory, copyMaterialSource, withMaterialStaging} from './workspace-material.mjs';
import {checkWorksheet} from './worksheet-check.mjs';
import {bindWorksheetProofs, verifyWorksheetProofs, proofFields, viewWorksheetProof, worksheetPreview, worksheetProofReply} from './worksheet-proofs.mjs';

const {parseInteractiveMaterialManifest}
  = await import(serverModule('interactive-material.mjs'));
const printScript = packaged ? await readFile(packagedPrint, 'utf8') : undefined;

const tool = (name, description, properties = {}, required = Object.keys(properties)) => ({
  name, description,
  inputSchema: {type: 'object', properties, required, additionalProperties: false},
});
const textValue = {type: 'string'};
const roles = ['worksheet', 'solution'];
const revisionTextLimit = 140_000;
const withoutSolution = {type: 'boolean', description: 'Default false. Set true for an explicitly requested worksheet without a solution. Omit all solution fields then.'};
const draftLimits = {title: 100, solutionTitle: 100, worksheetHtml: 35_000, solutionHtml: 35_000, css: 25_000};

const testAnswers = {
  type: 'array', minItems: 1, maxItems: 24,
  description: 'Optional synthetic worksheet answers for the filled screen proof. Use unique text field IDs. Never use student data. Rechecks restored worksheets.',
  items: {type: 'object', additionalProperties: false, required: ['id','value'],
    properties: {id: {type: 'string', minLength: 1, maxLength: 100}, value: {type: 'string', minLength: 1, maxLength: 1000}}},
};

const printHint = ' A4 portrait: @page{size:A4;margin:10mm 13mm}. Keep content below 277 mm in 184 mm width. Use auto height and avoid double margins in print.';

export const authoringTools = [
  tool('read_kit', `Read 1–6 verified MD, HTML, CSS or JSON files, up to ${kitReadLimit} bytes total. Split large groups. Use search_kit for script excerpts or sections of large files.`, {
    paths: {type: 'array', minItems: 1, maxItems: 6, items: textValue},
  }),
  tool('lesson_status', 'Check the current teacher view and session count when the live context is uncertain. Read only.'),
  tool('view_proof', 'Return a verified image for a missing detail. Choose one page (number defaults to 1) and up to 3 additional views in reading order, or crop one page. Pass proofId for reopened originals.', {
    ...proofFields,
    additional: {type:'array', minItems:1, maxItems:3, items:{type:'object', additionalProperties:false, required:['page'],
      properties:{page:proofFields.page, number:proofFields.number}}},
    crop: {type:'object', additionalProperties:false, required:['x','y','width','height'],
      properties:Object.fromEntries(['x','y','width','height'].map(key => [key, {type:'integer', minimum:['x','y'].includes(key) ? 0 : 1, maximum:8192}]))},
  }, ['page']),
  tool('stage_worksheet', 'Prefer for new text-only worksheets. Include a solution by default. For a single worksheet set withoutSolution=true. Supply complete HTML documents linking style.css, one data-tafelraum-page section per A4 page, shared CSS. Manifests are automatic. Restage only to fix a concrete problem. Use unique field IDs for testAnswers. Inspect returned proofs before handoff.' + printHint, {
    withoutSolution, title: textValue, solutionTitle: textValue, worksheetHtml: textValue, solutionHtml: textValue, css: textValue,
    testAnswers,
    references: {type: 'array', items: {
      type: 'object', properties: {
        path: {...textValue, description: 'Exact Kit path of an HTML or CSS file directly under docs/agent-references/<package>/.'},
        adaptation: {...textValue, description: 'Describe in 1–260 characters what you adapted from that file for the draft.'},
      }, required: ['path', 'adaptation'], additionalProperties: false,
    }},
  }, ['title', 'worksheetHtml', 'css']),
  tool('stage_worksheet_pair', 'For local assets or existing packages. Pass relative workspace folders for worksheet and solution by default (only worksheetPath when withoutSolution=true), each with manifest.json (id matches folder), entry and all its assets. A4 requires print.layout="shared-pages", print.entry equal to entry and data-tafelraum-page per page. Unchanged worksheets reuse verified proofs. Restage after edits. Inspect returned proofs before handoff.' + printHint, {
    withoutSolution, worksheetPath: textValue, solutionPath: textValue, testAnswers,
  }, ['worksheetPath']),
  tool('read_worksheet_source', 'Read archived HTML as data for revise_worksheet in the active lesson. For local edits export_material per package. Defaults to the latest confirmed or sole worksheet. If ambiguous choose sourceId or ask the teacher.', {sourceId: {...textValue, minLength: 1}}, []),
  tool('revise_worksheet', 'Only for archived worksheets after read_worksheet_source. Check targeted replacements in the selected version. Match once in editable body text. Optional element selects the direct parent tag (e.g. h1). Replacement is plain text. Returns screen and A4 proofs for the new version.', {
    sourceId: textValue,
    edits: {type: 'array', minItems: 1, maxItems: 12, items: {
      type: 'object', properties: {
        target: {type: 'string', enum: ['worksheet', 'solution']},
        find: textValue, replace: textValue, element: {...textValue, pattern: '^[a-z][a-z0-9-]*$'},
      }, required: ['target', 'find', 'replace'], additionalProperties: false,
    }},
  }),
  tool('archive_worksheet', 'Archive a checked worksheet and any solution as new materials, leaving the canvas unchanged. Returns the save receipt with target lesson ID and material paths. For CSS-only changes or rollback on existing worksheets see archive_request.'),
  tool('place_worksheet', 'Archive the current checked worksheet and any solution and place only the worksheet at the confirmed target. Requires an explicit archive and placement task and the same checked versions. Omit replaceElementId for a separate placement. To update a placementReplaceable object in place, pass its replaceElementId and current expectedRevision. Earlier files stay archived.', {
    replaceElementId: {...textValue, minLength: 1}, expectedRevision: {...textValue, minLength: 1},
  }, []),
];

function worksheetManifest(id, title) {
  return {
    format: 'tafelraum-interactive-html', schemaVersion: 1, id, title, entry: 'index.html',
    defaultViewport: {width: 794, height: 1123},
    print: {entry: 'index.html', page: 'A4', orientation: 'portrait', mode: 'template', layout: 'shared-pages'},
  };
}

function validateDraftText(draft) {
  for (const [key, limit] of Object.entries(draftLimits)) {
    if (draft.withoutSolution === true && key.startsWith('solution')) {
      if (draft[key] !== undefined) throw Error('Ein Einzelblatt darf keine Lösungsfelder enthalten.');
      continue;
    }
    if (typeof draft[key] !== 'string' || !draft[key].trim() || draft[key].length > limit) {
      throw Error('Fehlender oder zu langer Entwurf: ' + key);
    }
  }
}

async function readManifest(directory, signal) {
  const path = join(directory, 'manifest.json');
  const raw = JSON.parse(await readFile(path, {encoding: 'utf8', signal}));
  return {raw, manifest: parseInteractiveMaterialManifest(raw, basename(directory))};
}

async function readArchivedPackage(directory, signal) {
  const {manifest} = await readManifest(directory, signal);
  const entry = join(directory, manifest.entry);
  if ((await lstat(entry)).size > revisionTextLimit) {
    throw Error('Der HTML-Einstieg ist für gezielte Textänderungen zu groß. Exportiere die Quellen zur Bearbeitung im Arbeitsbereich.');
  }
  const html = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(await readFile(entry, {signal}));
  return {title: manifest.title, html};
}

function isWithin(parent, child) {
  const local = relative(parent, child);
  return !isAbsolute(local) && local !== '..' && !local.startsWith('..' + sep);
}

async function prepareRevision(browser, {draft}, edits) {
  if (!Array.isArray(edits) || edits.length < 1 || edits.length > 12) throw Error('Gib ein bis zwölf gezielte Textänderungen an.');
  const changes = {worksheet: [], solution: []};
  for (const edit of edits) {
    const {target, find, replace, element} = edit ?? {};
    if (!Object.hasOwn(changes, target) || typeof find !== 'string' || typeof replace !== 'string'
        || !find.trim() || find.length > 2000 || replace.length > 2000 || /[<>]/.test(find) || find === replace) {
      throw Error('Erwartet werden eine Seite, ein kurzer HTML-Textausschnitt und ein Ersatz als Klartext.');
    }
    if (element !== undefined && (typeof element !== 'string' || !/^[a-z][a-z0-9-]*$/.test(element))) {
      throw Error('Gib als element den direkten HTML-Tag in Kleinbuchstaben an, etwa h1.');
    }
    const html = draft[target + 'Html'];
    if (!html) throw Error('Dieses Arbeitsblatt hat keine separate Lösung.');
    const starts = [];
    for (let start = html.indexOf(find); start !== -1; start = html.indexOf(find, start + 1)) {
      starts.push(start);
    }
    if (!starts.length) throw Error('Der Text muss genau einmal vorkommen. Kein Treffer in ' + target + '. Prüfe die HTML-Schreibweise.');
    changes[target].push({starts, length: find.length, replace, element});
  }
  await selectEditableText(browser, draft, changes);
  const revised = {...draft};
  for (const [target, ranges] of Object.entries(changes)) {
    if (!ranges.length) continue;
    const key = target + 'Html';
    const html = draft[key];
    let updated = html;
    let boundary = html.length;
    for (const {start, end, replace} of ranges.sort((a, b) => b.start - a.start)) {
      if (end > boundary) throw Error('Die Textänderungen dürfen sich nicht überschneiden.');
      boundary = start;
      const escaped = replace.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      updated = updated.slice(0, start) + escaped + updated.slice(end);
    }
    if (updated === html) throw Error('Die Ersetzungen müssen den Text der gewählten Seite ändern.');
    revised[key] = updated;
  }
  return revised;
}

async function selectEditableText(browser, draft, changes) {
  const page = await browser.newPage();
  try {
    await page.route('**/*', route => route.abort());
    for (const [target, ranges] of Object.entries(changes)) {
      if (!ranges.length) continue;
      const matches = await page.evaluate(({html, marker, ranges}) => {
        const parser = new DOMParser();
        const original = parser.parseFromString(html, 'text/html').body.textContent;
        const token = new RegExp(marker + '([se])([0-9]+)-', 'g');
        return ranges.map(({starts, length, element}) => {
          // Parse once per edit, including overlapping raw matches. The two
          // markers must survive in one editable text node without changing
          // the decoded content (e.g. by splitting a character reference).
          const boundaries = starts.flatMap(start => [[start, 's', start], [start + length, 'e', start]]);
          let cursor = 0;
          let marked = '';
          for (const [offset, kind, start] of boundaries.sort((a, b) => a[0] - b[0])) {
            marked += html.slice(cursor, offset) + marker + kind + start + '-';
            cursor = offset;
          }
          const doc = parser.parseFromString(marked + html.slice(cursor), 'text/html');
          if (doc.body.textContent.replace(token, '') !== original) return [];
          const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
          const found = [];
          while (walker.nextNode()) {
            const node = walker.currentNode;
            const tag = node.parentElement.localName;
            if ((element && tag !== element) || node.parentElement.closest('script, style, textarea, template, noscript, svg, math, [hidden]')) continue;
            const opened = new Set();
            for (const [, kind, start] of node.data.matchAll(token)) {
              if (kind === 's') opened.add(start);
              else if (opened.has(start)) found.push({start: Number(start), tag});
            }
          }
          return found;
        });
      }, {html: draft[target + 'Html'], marker: 'tafelraum-text-' + randomUUID(), ranges});
      for (const [index, starts] of matches.entries()) {
        if (!starts.length) throw Error('Jede Änderung muss innerhalb eines Textknotens im Seiteninhalt liegen. Kein bearbeitbarer Treffer in ' + target + '.');
        if (starts.length > 1) {
          const tags = [...new Set(starts.map(hit => hit.tag))].join(', ').slice(0, 100);
          throw Error('Der Text muss genau einmal vorkommen. ' + starts.length + ' Treffer in ' + target
            + ' (' + tags + '). Grenze mit element oder mehr Kontext ein oder bearbeite die exportierten Pakete.');
        }
        const range = ranges[index];
        range.start = starts[0].start;
        range.end = range.start + range.length;
      }
    }
  } finally {
    await page.close();
  }
}

export async function createKitAuthoring({kit, workspace, sourceWorkspace, lessons, worksheetHistory = new Map(), navigation = false, trackMaterial, allowPrivateDraft = false}) {
  const root = await realpath(kit.root);
  const index = await kitIndex(kit);
  // The host supplies the staging root for this access generation.
  const checkStaging = workspace && await bindMaterialDirectory(workspace);
  const checkSource = sourceWorkspace && await bindMaterialDirectory(sourceWorkspace);
  const loaded = new Set();
  const reopened = new Map();
  let selected;
  let current;
  let result;
  let checking = false;
  let saving = false;

  async function readKit(paths) {
    if (!Array.isArray(paths) || paths.length < 1 || paths.length > 6) throw Error('Wähle ein bis sechs Kit-Dateien.');
    const sizes = paths.map(path => {
      const file = index.files.get(path);
      if (!file) throw Error('Die Textdatei gehört nicht zur freigegebenen Auswahl: ' + path);
      if (!fullKitText(path) || file.bytes > kitReadLimit) throw Error('Verwende search_kit mit path und line für Ausschnitte aus ' + path);
      return file.bytes;
    });
    const total = sizes.reduce((sum, size) => sum + size, 0);
    if (total > kitReadLimit) throw Error(`Zusammen ${total} Bytes, maximal ${kitReadLimit}. Einzeln lesbar: ` +
      paths.map((path, i) => `${path} (${sizes[i]} Bytes)`).join(', '));
    const sections = [];
    for (const path of paths) {
      const text = await index.read(path);

      sections.push('--- ' + path + ' ---\n' + text);
    }
    for (const path of paths) loaded.add(path);
    return [{type: 'inputText', text: sections.join('\n\n')}];
  }

  async function worksheetContext() {
    if (!navigation) throw Error('Gezielte Textrevisionen gehören zur Navigationsvorschau.');
    const active = await lessons.context();
    if (!active.ready || ('targetId' in lessons && lessons.targetId !== active.id)) throw Error('Öffne zuerst die Zielstunde.');
    const {lessonId, basis, materials} = await lessons.archiveCommand('materials', {lesson: active.id});
    if (lessonId !== active.id || basis?.scope !== 'lesson') throw Error('Die Zielstunde hat keine bestätigte eigene Materialbasis.');
    const packages = new Map(materials.filter(item => item.kind === 'interactive').map(item => [item.path, item]));
    const candidates = [...packages.values()].filter(item => archivedWorksheetPath.test(item.path) && worksheetPaths(item.path).every(path => packages.has(path)));
    return {lessonId, basis, candidates, history: worksheetHistory.get(lessonId)};
  }

  async function loadPair(context, sourceId, signal, use = entry => entry) {
    const {lessonId, basis, candidates, history} = context;
    if (!candidates.some(item => item.path === sourceId)) {
      throw Error('Das gewählte Arbeitsblatt ist im Archiv der aktiven Stunde nicht mehr vollständig vorhanden.');
    }
    const {archiveRoot, lesson} = await lessons.archiveCommand('resolve', {lesson: lessonId});
    if (lesson?.id !== lessonId || typeof archiveRoot !== 'string' || !isAbsolute(archiveRoot)) {
      throw Error('Das Archiv konnte für die Zielstunde nicht bestätigt werden.');
    }
    await checkStaging();
    return withMaterialStaging('tafelraum-worksheet-revision-', async staging => {
      const paths = worksheetPaths(sourceId);
      const packages = [];
      const versions = [];
      for (const path of paths) {
        const version = await copyMaterialSource({sourceRoot: archiveRoot, sourcePath: archiveMaterialPath(basis.archivePath, path),
          destinationRoot: staging, packageFolder: true, signal, timeout: 30_000});
        await trackMaterial?.(lessonId, path, version);
        packages.push(await readArchivedPackage(join(staging, basename(path)), signal));
        versions.push(version);
      }
      const [worksheet, solution] = packages;
      const draft = {title: worksheet.title, worksheetHtml: worksheet.html,
        ...(solution && {solutionTitle: solution.title, solutionHtml: solution.html})};
      const fingerprint = createHash('sha256').update(JSON.stringify([archiveRoot, basis.archivePath, versions])).digest('hex');
      const references = history?.installed[0]?.path === sourceId ? history.references : [];
      return use({draft: {...draft, references}, fingerprint, sourceId, lessonId}, staging, paths.map(path => basename(path)));
    }, workspace);
  }

  async function verifySource(source, signal, use) {
    const context = await worksheetContext();
    if (context.lessonId !== source.lessonId) throw Error('Die Zielstunde wurde gewechselt. Lies das zuletzt bestätigte Arbeitsblatt erneut.');
    return loadPair(context, source.sourceId, signal, (entry, ...snapshots) => {
      if (entry.fingerprint !== source.fingerprint) throw Error('Die archivierte Quelle wurde geändert. Lies das Arbeitsblatt erneut.');
      return use?.(entry, ...snapshots);
    });
  }

  async function draftReferences(items) {
    if (items === undefined) return [];
    if (!Array.isArray(items) || items.some(item => (
      !index.files.has(item?.path) || !/^docs\/agent-references\/[^/]+\/[^/]+\.(?:html|css)$/.test(item.path)
      || typeof item.adaptation !== 'string' || !item.adaptation.trim() || item.adaptation.length > 260
    ))) throw Error('Nenne in references nur HTML- oder CSS-Dateien aus der freigegebenen Kit-Sammlung. Beschreibe je Datei mit 1–260 Zeichen, was du übernommen hast.');
    await Promise.all(items.map(item => index.read(item.path)));
    return structuredClone(items);
  }

  async function writeInlinePair(sources, args) {
    const entries = [[args.title, args.worksheetHtml], [args.solutionTitle, args.solutionHtml]];
    for (const [index, path] of sources.entries()) {
      const [title, html] = entries[index];
      await mkdir(path, {mode: 0o700});
      await writeFile(join(path, 'manifest.json'), JSON.stringify(worksheetManifest(basename(path), title), null, 2));
      await writeFile(join(path, 'index.html'), html);
      await writeFile(join(path, 'style.css'), args.css);
    }
    return {title: args.title};
  }

  async function copyPair(sources, sourceRoot, paths, signal, update = () => {}) {
    return withMaterialStaging('tafelraum-worksheet-copy-', async staging => {
      let title;
      const inputVersions = [];
      for (const [index, sourcePath] of paths.entries()) {
        const role = roles[index];
        try {
          // A per-role directory allows equal basenames from different parents.
          const version = await copyMaterialSource({sourceRoot, sourcePath, destinationRoot: staging, outer: role,
            packageFolder: true, signal, timeout: 30_000});
          inputVersions.push(version);
          const copied = join(staging, role, basename(sourcePath));
          const {raw, manifest} = await readManifest(copied, signal);
          await update(copied, index, manifest);
          const destination = sources[index];
          await writeFile(join(copied, 'manifest.json'), JSON.stringify({...raw, id: basename(destination)}, null, 2));
          await rename(copied, destination);
          if (index === 0) title = manifest.title;
        } catch (error) {
          signal?.throwIfAborted();
          throw Error((index === 0 ? 'Arbeitsblatt: ' : 'Lösung: ') + error.message, {cause: error});
        }
      }
      return {title, inputVersions};
    }, workspace);
  }

  async function sourceVersions(sources, signal, sourceRoot) {
    const check = sourceRoot ? checkSource : checkStaging;
    await check();
    const versions = [];
    for (const path of sources) {
      versions.push(await copyMaterialSource({sourceRoot: sourceRoot ?? dirname(path), sourcePath: sourceRoot ? path : basename(path),
        destinationRoot: '', packageFolder: true, signal, timeout: 30_000}));
    }
    await check();
    return versions;
  }

  async function confirmVersions(sources, versions, signal) {
    const observed = await sourceVersions(sources, signal);
    if (observed.some((version, index) => version !== versions[index])) {
      throw Error('Der geprüfte Arbeitsblattstand wurde geändert. Prüfe das Arbeitsblatt erneut.');
    }
  }

  async function restorePair(paths, lessonId, signal) {
    const original = reopened.get(paths[0]);
    if (!original || original.solutionPath !== paths[1]) return;
    await checkStaging();
    const directory = await mkdtemp(join(workspace, 'worksheet-original-'));
    try {
      const sources = paths.map(path => join(directory, basename(path)));
      const versions = [];
      for (const [index, path] of paths.entries()) {
        const version = await copyMaterialSource({sourceRoot: sourceWorkspace, sourcePath: path,
          destinationRoot: directory, packageFolder: true, signal, timeout: 30_000});
        if (version !== original.versions[index]) return;
        versions.push(version);
      }
      await checkSource();
      const proofs = await original.restore(directory, signal);
      if (!proofs) return;
      const {manifest} = await readManifest(sources[0], signal);
      await checkStaging();
      signal?.throwIfAborted();
      current = {sources, assets: directory, versions, proofs, title: manifest.title, references: [],
        lessonId};
      return [{type: 'inputText', text: 'Geprüftes Original bereit. Quellen und alle Renderbelege unverändert. '
        + 'Beleg-ID ' + proofs.id + '. Ansichten mit view_proof. Die native Druckabnahme in Tafelraum steht aus.'}];
    } finally {
      if (current?.assets !== directory) await checkStaging().then(() => rm(directory, {recursive: true, force: true}));
    }
  }

  async function checkPair({previous, input, single = false, testAnswers, references = [], source, lessonId = source?.lessonId, prepare}, signal) {
    const stem = (single ? 'live-kit-single-' : 'live-kit-') + randomUUID();
    const sources = worksheetPaths(stem).map(name => join(workspace, name));
    const assets = join(workspace, stem + '-proof');
    await checkStaging();
    signal?.throwIfAborted();
    // Only the pending pair of this authoring turn can supply evidence.
    // Package input versions come from the protected copy before IDs change.
    const target = lessons.targetId;
    if (previous?.lessonId !== lessonId || previous?.target !== target) previous = undefined;
    const key = createHash('sha256').update(JSON.stringify({input, testAnswers, source})).digest('hex');
    let unchanged = previous?.key === key;
    if (unchanged && input.paths) {
      const observed = await sourceVersions(input.paths, signal, sourceWorkspace);
      unchanged = observed.every((version, i) => version === previous.inputVersions[i]);
    }
    if (unchanged) {
      await verifyWorksheetProofs(previous.proofs, signal);
      await checkStaging();
      signal?.throwIfAborted();
      current = {...previous, references};
      return [{type:'inputText', text:'Unverändert geprüft. Beleg-ID ' + current.proofs.id +
        '. Vorige Ansichten gelten weiter. Details mit view_proof. Die native Druckabnahme in Tafelraum steht aus.'}];
    }
    try {
      let prepared, versions;
      await mkdir(assets, {mode: 0o700});
      const chromium = await chatChromium();
      const browser = await chromium.launch({chromiumSandbox: true});
      const closeBrowser = () => { void browser.close().catch(() => {}); };
      signal?.addEventListener('abort', closeBrowser, {once: true});
      let proofs;
      try {
        signal?.throwIfAborted();
        prepared = await prepare(sources, browser);
        versions = await sourceVersions(sources, signal);
        const reports = [];
        for (const [index, path] of sources.entries()) {
          reports.push(await checkWorksheet({browser, printScript, root, nodeBinary: kit.nodeBinary,
            path, assets, role: roles[index], testAnswers: index === 0 ? testAnswers : undefined, signal}));
        }
        await checkStaging();
        proofs = await bindWorksheetProofs({workspace, assets, sources, versions, reports, signal});
      } finally {
        signal?.removeEventListener('abort', closeBrowser);
        await browser.close();
      }
      const previews = new Map();
      const reply = await worksheetProofReply(proofs, signal, previews, previous?.previews);
      await checkStaging();
      signal?.throwIfAborted();
      current = {...prepared, sources, assets, versions, proofs, references, source, lessonId, target, key, previews};
      reply[0].text += '\nDie native Druckabnahme in Tafelraum steht aus.';
      return reply;
    } catch (error) {
      await checkStaging().then(() => Promise.allSettled([...sources, assets].map(path => rm(path, {recursive: true, force: true})))).catch(() => {});
      throw error;
    }
  }

  async function newDraft(run) {
    if (checking || saving) throw Error('Ein Arbeitsblattvorgang läuft bereits.');
    const previous = current?.saved ? undefined : current;
    current = undefined;
    checking = true;
    try {
      return await run(previous);
    } finally {
      checking = false;
    }
  }

  // Private drafts do not need an open lesson. Standalone authoring
  // binds the visible lesson without starting a live write transaction.
  async function draftLesson(signal) {
    if (allowPrivateDraft) return;
    const active = await lessons.context({signal});
    if (!active.ready || !active.id || ('targetId' in lessons && lessons.targetId !== active.id)) {
      throw Error('Öffne zuerst die Zielstunde.');
    }
    return active.id;
  }

  return {
    rememberWorksheetCopy(copy, artifact, restore) {
      if (artifact.kind === 'worksheet' && artifact.proofs && artifact.files?.length === worksheetPaths(copy.worksheetPath).length) {
        reopened.set(copy.worksheetPath, {solutionPath: copy.solutionPath,
          versions: artifact.files.map(file => file.version), restore});
      }
    },
    // The host supplies the approval separately from untrusted tool arguments.
    async call(name, args, signal, progress = () => {}, approval) {
      signal?.throwIfAborted();
      switch (name) {
        case 'read_kit':
          return await readKit(args.paths);
        case 'lesson_status':
          return [{type: 'inputText', text: JSON.stringify(await lessons.authoringContext())}];
        case 'view_proof': {
          const active = await lessons.context();
          const lesson = active.id;
          const privateDraft = allowPrivateDraft && current && !current.saved
            && (!current.lessonId || current.lessonId === lesson);
          if (!privateDraft && (!active.ready || ('targetId' in lessons && lessons.targetId !== lesson))) throw Error('Stunde gewechselt.');
          const proof = privateDraft || current?.lessonId === lesson ? current : worksheetHistory.get(lesson);
          if (!proof?.proofs) throw Error('Kein passendes Prüfbild dieser Stunde vorhanden.');
          await checkStaging();
          return viewWorksheetProof(proof.proofs, args, signal);
        }
        case 'stage_worksheet':
          return newDraft(async previous => {
            const lessonId = await draftLesson(signal);
            validateDraftText(args);
            return checkPair({previous, lessonId, single: args.withoutSolution === true, input: Object.keys(draftLimits).map(key => args[key]),
              testAnswers: args.testAnswers, references: await draftReferences(args.references),
              prepare: sources => writeInlinePair(sources, args)}, signal);
          });
        case 'stage_worksheet_pair':
          return newDraft(async previous => {
            const lessonId = await draftLesson(signal);
            if (!checkSource || isWithin(sourceWorkspace, workspace) || isWithin(workspace, sourceWorkspace)) {
              throw Error('Paketkopien benötigen getrennte Arbeits- und Materialbereiche.');
            }
            if (args.worksheetPath === args.solutionPath) throw Error('Wähle getrennte Paketordner für Arbeitsblatt und Lösung.');
            if (args.withoutSolution === true && args.solutionPath !== undefined) throw Error('Ein Einzelblatt darf keinen Lösungsordner enthalten.');
            const paths = args.withoutSolution === true ? [args.worksheetPath] : [args.worksheetPath, args.solutionPath];
            if (paths.some(path => typeof path !== 'string' || /[\\:\0]/.test(path)
                || path.split('/').some(part => !part || part === '.' || part === '..'))) {
              throw Error('Verwende relative Paketunterordner im Arbeitsbereich.');
            }
            await checkSource();
            if (args.testAnswers === undefined) {
              const restored = await restorePair(paths, lessonId, signal);
              if (restored) return restored;
            }
            return checkPair({previous, lessonId, single: paths.length === 1, input: {paths}, testAnswers: args.testAnswers, prepare: async sources => {
              const prepared = await copyPair(sources, sourceWorkspace, paths, signal);
              await checkSource();
              return prepared;
            }}, signal);
          });
        case 'read_worksheet_source': {
          selected = undefined;
          if (args.sourceId !== undefined && (typeof args.sourceId !== 'string' || !archivedWorksheetPath.test(args.sourceId))) {
            throw Error('Verwende die sourceId eines Arbeitsblatts oder Arbeitsblattpaars aus der aktiven Stunde.');
          }
          const context = await worksheetContext();
          const {lessonId, candidates, history} = context;
          const latest = history?.installed[0]?.path;
          const sourceId = args.sourceId ?? latest ?? (candidates.length === 1 ? candidates[0].path : undefined);
          // Never silently redirect a revision when the last confirmed pair disappears.
          const missingLatest = args.sourceId === undefined && latest && !candidates.some(item => item.path === latest);
          if (!sourceId || missingLatest) {
            if (!candidates.length) throw Error('In der aktiven Stunde gibt es kein vollständiges live-kit-Arbeitsblatt.');
            const choices = {
              lessonId,
              ...(missingLatest && {
                missingSourceId: latest,
                message: 'Das letzte Arbeitsblatt ist nicht mehr vollständig. Wähle eine andere sourceId nur bei eindeutigem Auftrag.',
              }),
              candidates: candidates.map(item => ({
                sourceId: item.path, title: item.displayName ?? item.name, modifiedAt: item.modifiedAt,
              })),
            };
            return [{type: 'inputText', text: JSON.stringify(choices)}];
          }
          const {draft, fingerprint} = await loadPair(context, sourceId, signal);
          selected = {lessonId, sourceId, fingerprint, materialPath: archiveMaterialPath(context.basis.archivePath, sourceId)};
          return [{type: 'inputText', text: JSON.stringify({
            lessonId, sourceId,
            worksheet: {path: sourceId, title: draft.title, html: draft.worksheetHtml},
            ...(draft.solutionHtml && {solution: {path: sourceId + '-loesung', title: draft.solutionTitle, html: draft.solutionHtml}}),
          })}];
        }
        case 'revise_worksheet':
          return newDraft(async previous => {
            const source = selected;
            if (!source || args.sourceId !== source.sourceId) throw Error('Lies zuerst das zuletzt bestätigte oder ausdrücklich gewählte Arbeitsblatt.');
            return verifySource(source, signal, async (entry, staging, paths) => {
              return checkPair({previous, single: paths.length === 1, input: args.edits, references: entry.draft.references, source,
                prepare: async (sources, browser) => {
                  const revised = await prepareRevision(browser, entry, args.edits);
                  return copyPair(sources, staging, paths, signal, async (directory, index, manifest) => {
                    const key = roles[index] + 'Html';
                    if (revised[key] !== entry.draft[key]) await writeFile(join(directory, manifest.entry), revised[key]);
                  });
                }}, signal);
            });
          });
        case 'archive_worksheet':
        case 'place_worksheet': {
          const archiveOnly = name === 'archive_worksheet';
          if (archiveOnly && Object.keys(args).length) throw Error('Archivieren benötigt keine Platzierungsangaben.');
          if (saving || checking) throw Error('Ein Arbeitsblattvorgang läuft bereits.');
          if (!current || current.saved) throw Error('Es liegt kein geprüfter Entwurf vor.');
          const {replaceElementId, expectedRevision} = args;
          if (replaceElementId !== undefined && (typeof replaceElementId !== 'string' || !replaceElementId || !expectedRevision)
              || expectedRevision !== undefined && (typeof expectedRevision !== 'string' || !expectedRevision)) {
            throw Error('Zum Ersetzen werden replaceElementId und die aktuelle expectedRevision benötigt.');
          }
          const draft = current;
          saving = true;
          try {
            const active = await lessons.context({signal});
            if (!active.ready || !active.id || (draft.lessonId && active.id !== draft.lessonId)
              || (approval && active.id !== approval.expectedLesson)) {
              throw Error('Die Zielstunde wurde gewechselt.');
            }
            try {
              await confirmVersions(draft.sources, draft.versions, signal);
            } catch (error) {
              if (!signal?.aborted) current = undefined;
              throw error;
            }
            if (draft.source) await verifySource(draft.source, signal);
            result = await lessons.place({archiveOnly, authored: draft.sources, versions: draft.versions,
              expectedLesson: active.id, expectedSession: approval?.expectedSession, verify: approval?.verify,
              revision: Boolean(draft.source), replaceElementId, expectedRevision: approval?.expectedRevision ?? expectedRevision,
              sourceMaterialPath: draft.source?.materialPath, signal, progress});
            draft.saved = true;
            selected = undefined;
            if (navigation) worksheetHistory.set(active.id, {
              assets: draft.assets, proofs: draft.proofs, references: draft.references,
              installed: result.installed.map((item, index) => ({...item, materialVersion: draft.versions[index]})),
            });
            return [{type: 'inputText', text: JSON.stringify({
              persisted: result.persisted, worksheet: result.installed[0].path,
              ...(archiveOnly && {lesson: active.id, solution: result.installed[1]?.path, canvasChanged: false}),
              elementId: result.replaced?.worksheet ?? result.created?.worksheet?.[0],
              revision: result.existing ? result.revision : result.commitRevision,
              ...(result.replaced?.worksheet ? {replaced: true} : {}),
              ...(result.existing ? {existing: true} : {}), statusNote: result.statusNote,
            })}];
          } finally {
            saving = false;
          }
        }
        default:
          throw Error('Unbekanntes Werkzeug.');
      }
    },
    hasWorksheetDraft() {
      return !!current && !current.saved;
    },
    async worksheetOffer() {
      const draft = current;
      if (!draft || draft.saved || saving) return;
      await checkStaging();
      if (current !== draft || saving) return;
      return {
        files: draft.sources.map((path, index) => ({root: dirname(path), path: basename(path),
          packageFolder: true, version: draft.versions[index]})),
        preview: worksheetPreview(draft.proofs), proofs: draft.proofs,
      };
    },
    evidence() {
      return {filesRead: [...loaded], ...(current ? {references: current.references, proof: current.assets, title: current.title,
        ...(current.sources.length === 1 && {withoutSolution: true})} : {}), applied: result};
    },
  };
}
