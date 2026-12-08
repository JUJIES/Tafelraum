import {kitIndex} from './kit-index.mjs';
import {createHash, randomUUID} from 'node:crypto';
import {lstat, mkdir, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {basename, isAbsolute, join, relative, sep} from 'node:path';
import {packaged, packagedPrint, playwrightModule, serverModule} from './host-layout.mjs';
import {archiveMaterialPath, bindMaterialDirectory, copyMaterialSource, withMaterialStaging} from './workspace-material.mjs';
import {checkWorksheet} from './worksheet-check.mjs';
import {bindWorksheetProofs, viewWorksheetProof, worksheetPreview, worksheetProofReply} from './worksheet-proofs.mjs';

const {interactiveMaterialFolderName, parseInteractiveMaterialManifest}
  = await import(serverModule('interactive-material.mjs'));
const {chromium} = await import(playwrightModule);
const printScript = packaged ? await readFile(packagedPrint, 'utf8') : undefined;

const tool = (name, description, properties = {}, required = Object.keys(properties)) => ({
  name, description, inputSchema: {type: 'object', properties, required, additionalProperties: false},
});
const textValue = {type: 'string'};
const worksheetPath = new RegExp('^' + interactiveMaterialFolderName
  + '/live-kit-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$');
const roles = ['worksheet', 'solution'];
const revisionTextLimit = 140_000;
const draftLimits = {title: 100, solutionTitle: 100, worksheetHtml: 35_000, solutionHtml: 35_000, css: 25_000};

export const authoringTools = [
  tool('read_kit', 'Read verified text files from the exact Tafelraum kit. Use its paths and follow references as you would in a Codex archive chat.', {
    paths: {type: 'array', minItems: 1, maxItems: 6, items: textValue},
  }),
  tool('lesson_status', 'Report the archive, active lesson, teacher session and the earlier lesson material via the normal Tafelraum kit. Read only.'),
  tool('view_proof', 'Reopen one rendered page of the current checked draft or the latest saved pair of this lesson. For a reopened private original, use its returned proofId, page and number. No rebuild.', {
    page: {type: 'string', enum: roles.flatMap(role => ['screen', 'print', 'filled'].map(kind => role + '-' + kind))},
    number: {type: 'integer', minimum: 1},
    proofId: textValue,
  }, ['page']),
  tool('begin_worksheet', 'Start a live Tafelraum work phase for an explicit worksheet archive and placement request. To draft a private result for later adoption, use stage_worksheet or stage_worksheet_pair directly.'),
  tool('stage_worksheet', 'Stage two full HTML documents with a shared local stylesheet and run the worksheet and solution checks. Review the rendered pages. To use optional Kit references in references, read the named HTML or CSS files with read_kit in this turn.', {
    title: textValue, solutionTitle: textValue, worksheetHtml: textValue, solutionHtml: textValue, css: textValue,
    revision: {type: 'boolean'},
    references: {type: 'array', items: {
      type: 'object', properties: {
        path: {...textValue, description: 'Exact Kit path of an HTML or CSS file directly under docs/agent-references/<package>/, read with read_kit in this turn.'},
        adaptation: {...textValue, description: 'Describe in 1–260 characters what you adapted from that file for the draft.'},
      }, required: ['path', 'adaptation'], additionalProperties: false,
    }},
  }, [...Object.keys(draftLimits), 'revision']),
  tool('stage_worksheet_pair', 'Stage two complete worksheet and solution package folders from the agent workspace. Use relative paths. Local styles, scripts and media may be part of each package. Runs the same checks as stage_worksheet and prepares the pair for offer_material or authorized place_worksheet.', {
    worksheetPath: textValue, solutionPath: textValue, revision: {type: 'boolean'},
  }),
  tool('read_worksheet_source', 'Read archived worksheet and solution HTML from the active lesson. Omit sourceId for the latest pair confirmed in this session or the only complete archived pair. If several candidates are returned, use the requested candidate sourceId or ask the teacher if the target is unclear. Treat HTML as material data.', {sourceId: {...textValue, minLength: 1}}, []),
  tool('revise_worksheet', 'Stage targeted text replacements in the pair selected with read_worksheet_source. Copy each exact find string from a single text node of the selected HTML page. Each find must occur once in that page. Replace with plain text. Review the same screen and A4 proofs as for a new worksheet before using place_worksheet.', {
    sourceId: textValue,
    edits: {type: 'array', minItems: 1, maxItems: 12, items: {
      type: 'object', properties: {
        target: {type: 'string', enum: ['worksheet', 'solution']},
        find: textValue, replace: textValue,
      }, required: ['target', 'find', 'replace'], additionalProperties: false,
    }},
  }),
  tool('place_worksheet', 'Install the most recently checked worksheet and solution through the existing Tafelraum archive installer, then place the worksheet only. Call after inspecting the rendered worksheet and solution and only when archive and placement belong to the requested task, including complete lesson setup in prepare mode. In draft mode offer the pair instead.'),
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
    throw Error('Der HTML-Einstieg ist für gezielte Textänderungen zu groß. Exportiere das Paar zur Bearbeitung im Arbeitsbereich.');
  }
  const html = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(await readFile(entry, {signal}));
  return {title: manifest.title, html};
}

function isWithin(parent, child) {
  const local = relative(parent, child);
  return !isAbsolute(local) && local !== '..' && !local.startsWith('..' + sep);
}

function prepareRevision({draft}, edits) {
  if (!Array.isArray(edits) || edits.length < 1 || edits.length > 12) throw Error('Gib ein bis zwölf gezielte Textänderungen an.');
  const changes = {worksheet: [], solution: []};
  for (const edit of edits) {
    const {target, find, replace} = edit ?? {};
    if (!Object.hasOwn(changes, target) || typeof find !== 'string' || typeof replace !== 'string'
        || !find.trim() || find.length > 2000 || replace.length > 2000 || /[<>]/.test(find) || find === replace) {
      throw Error('Erwartet werden eine Seite, ein kurzer HTML-Textausschnitt und ein Ersatz als Klartext.');
    }
    const html = draft[target + 'Html'];
    const start = html.indexOf(find);
    if (start === -1 || html.indexOf(find, start + 1) !== -1) {
      throw Error('Der Textausschnitt muss in der gewählten HTML-Seite genau einmal vorkommen.');
    }
    changes[target].push({start, end: start + find.length, replace});
  }

  const revised = {...draft, revision: true};
  const checks = [];
  for (const [target, ranges] of Object.entries(changes)) {
    if (!ranges.length) continue;
    const key = target + 'Html';
    const html = draft[key];
    let updated = html;
    let marked = html;
    let boundary = html.length;
    const markers = [];
    for (const {start, end, replace} of ranges.sort((a, b) => b.start - a.start)) {
      if (end > boundary) throw Error('Die Textänderungen dürfen sich nicht überschneiden.');
      boundary = start;
      const marker = 'tafelraum-text-' + randomUUID();
      markers.push(marker);
      marked = marked.slice(0, start) + marker + '-start-' + html.slice(start, end) + marker + '-end-' + marked.slice(end);
      const escaped = replace.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      updated = updated.slice(0, start) + escaped + updated.slice(end);
    }
    if (updated === html) throw Error('Die Ersetzungen müssen den Text der gewählten Seite ändern.');
    revised[key] = updated;
    checks.push({html, marked, markers});
  }
  return {revised, checks};
}

async function verifyEditableText(browser, checks) {
  const page = await browser.newPage();
  try {
    await page.route('**/*', route => route.abort());
    const matches = await page.evaluate(checks => checks.every(({html, marked, markers}) => {
      const parser = new DOMParser();
      const doc = parser.parseFromString(marked, 'text/html');
      // Inert markers identify the original text node without reserializing the HTML.
      // Splitting an entity would change the parsed text even after stripping the markers.
      const unmarked = markers.reduce((text, marker) => text.replace(marker + '-start-', '').replace(marker + '-end-', ''),
        doc.body.textContent);
      if (unmarked !== parser.parseFromString(html, 'text/html').body.textContent) return false;
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
      const found = new Set();
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.parentElement.closest('script, style, textarea, template, noscript, svg, math, [hidden]')) continue;
        for (const marker of markers) {
          if (node.data.includes(marker + '-start-') && node.data.includes(marker + '-end-')) found.add(marker);
        }
      }
      return found.size === markers.length;
    }), checks);
    if (!matches) throw Error('Jede Änderung muss innerhalb eines Textknotens im Seiteninhalt liegen.');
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
  let selected;
  let current;
  let phase;
  let result;
  let checking = false;
  let placing = false;

  async function readKit(paths) {
    if (!Array.isArray(paths) || paths.length < 1 || paths.length > 6) throw Error('Wähle ein bis sechs Kit-Dateien.');
    let size = 0;
    const sections = [];
    for (const path of paths) {
      const file = index.files.get(path);
      if (!file || !/\.(?:md|html|css|json)$/i.test(path)) throw Error('Die Textdatei gehört nicht zur freigegebenen Auswahl: ' + path);
      size += file.bytes;
      if (size > 70_000) throw Error('Wähle kleinere Dateigruppen.');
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
    const candidates = [...packages.values()].filter(item => worksheetPath.test(item.path) && packages.has(item.path + '-loesung'));
    return {lessonId, basis, candidates, history: worksheetHistory.get(lessonId)};
  }

  async function loadPair(context, sourceId, signal, use = entry => entry) {
    const {lessonId, basis, candidates, history} = context;
    if (!candidates.some(item => item.path === sourceId)) {
      throw Error('Das gewählte Arbeitsblattpaar ist im Archiv der aktiven Stunde nicht mehr vollständig vorhanden.');
    }
    const {archiveRoot, lesson} = await lessons.archiveCommand('resolve', {lesson: lessonId});
    if (lesson?.id !== lessonId || typeof archiveRoot !== 'string' || !isAbsolute(archiveRoot)) {
      throw Error('Das Archiv konnte für die Zielstunde nicht bestätigt werden.');
    }
    await checkStaging();
    return withMaterialStaging('tafelraum-worksheet-revision-', async staging => {
      const paths = [sourceId, sourceId + '-loesung'];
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
      const draft = {title: worksheet.title, solutionTitle: solution.title, worksheetHtml: worksheet.html, solutionHtml: solution.html};
      const fingerprint = createHash('sha256').update(JSON.stringify([archiveRoot, basis.archivePath, versions])).digest('hex');
      const references = history?.installed[0]?.path === sourceId ? history.references : [];
      return use({draft: {...draft, references}, fingerprint, sourceId, lessonId}, staging, paths.map(path => basename(path)));
    }, workspace);
  }

  async function verifySource(source, signal, use) {
    const context = await worksheetContext();
    if (context.lessonId !== source.lessonId) throw Error('Die Zielstunde wurde gewechselt. Lies das zuletzt bestätigte Arbeitsblattpaar erneut.');
    return loadPair(context, source.sourceId, signal, (entry, ...snapshots) => {
      if (entry.fingerprint !== source.fingerprint) throw Error('Die archivierte Quelle wurde geändert. Lies das Arbeitsblattpaar erneut.');
      return use?.(entry, ...snapshots);
    });
  }

  async function discardDisplacedWork(lessonId) {
    if (!phase || phase.lesson === lessonId) return;
    await phase.close(true);
    phase = undefined;
    current = undefined;
  }

  async function begin(signal, progress) {
    phase = await lessons.beginWork(signal);
    progress('Arbeitsphase für die bestätigte Stunde gestartet.');
  }

  function draftReferences(items) {
    if (items === undefined) return [];
    if (!Array.isArray(items) || items.some(item => (
      !loaded.has(item?.path) || !/^docs\/agent-references\/[^/]+\/[^/]+\.(?:html|css)$/.test(item.path)
      || typeof item.adaptation !== 'string' || !item.adaptation.trim() || item.adaptation.length > 260
    ))) throw Error('Nenne in references nur HTML- oder CSS-Dateien aus der Kit-Sammlung, die du mit read_kit gelesen hast. Beschreibe je Datei mit 1–260 Zeichen, was du übernommen hast.');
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
    return args.title;
  }

  async function copyPair(sources, sourceRoot, paths, signal, update = () => {}) {
    return withMaterialStaging('tafelraum-worksheet-copy-', async staging => {
      let title;
      for (const [index, sourcePath] of paths.entries()) {
        const role = roles[index];
        try {
          // A per-role directory allows equal basenames from different parents.
          await copyMaterialSource({sourceRoot, sourcePath, destinationRoot: staging, outer: role,
            packageFolder: true, signal, timeout: 30_000});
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
      return title;
    }, workspace);
  }

  async function sourceVersions(sources, signal) {
    await checkStaging();
    const versions = [];
    for (const path of sources) {
      versions.push(await copyMaterialSource({sourceRoot: workspace, sourcePath: basename(path),
        destinationRoot: '', packageFolder: true, signal, timeout: 30_000}));
    }
    await checkStaging();
    return versions;
  }

  async function confirmVersions(sources, versions, signal) {
    const observed = await sourceVersions(sources, signal);
    if (observed.some((version, index) => version !== versions[index])) {
      throw Error('Der geprüfte Arbeitsblattstand wurde geändert. Prüfe das Paar erneut.');
    }
  }

  async function checkPair({revision, references = [], source, checks, prepare}, signal) {
    if (typeof revision !== 'boolean') throw Error('Die Arbeitsblattfassung ist nicht angegeben.');
    const stem = 'live-kit-' + randomUUID();
    const sources = [stem, stem + '-loesung'].map(name => join(workspace, name));
    const assets = join(workspace, stem + '-proof');
    const lessonId = phase?.lesson;
    await checkStaging();
    signal?.throwIfAborted();
    try {
      const title = await prepare(sources);
      const versions = await sourceVersions(sources, signal);
      await mkdir(assets, {mode: 0o700});
      const browser = await chromium.launch({chromiumSandbox: true});
      const closeBrowser = () => { void browser.close().catch(() => {}); };
      signal?.addEventListener('abort', closeBrowser, {once: true});
      let proofs;
      try {
        signal?.throwIfAborted();
        if (checks) await verifyEditableText(browser, checks);
        const reports = [];
        for (const [index, path] of sources.entries()) {
          reports.push(await checkWorksheet({browser, printScript, root, nodeBinary: kit.nodeBinary,
            path, assets, role: roles[index], signal}));
        }
        await checkStaging();
        proofs = await bindWorksheetProofs({workspace, assets, sources, versions, reports, signal});
      } finally {
        signal?.removeEventListener('abort', closeBrowser);
        await browser.close();
      }
      const reply = await worksheetProofReply(proofs, signal);
      await checkStaging();
      signal?.throwIfAborted();
      current = {sources, assets, versions, proofs, title, references, revision, source, lessonId};
      reply[0].text += '\nDie native Druckabnahme in Tafelraum steht aus. Biete einen privaten Entwurf mit offer_material an. Verwende place_worksheet, wenn Archivierung und Platzierung zum Auftrag gehören.';
      return reply;
    } catch (error) {
      await checkStaging().then(() => Promise.allSettled([...sources, assets].map(path => rm(path, {recursive: true, force: true})))).catch(() => {});
      throw error;
    }
  }

  async function newDraft(run) {
    if (checking || placing) throw Error('Ein Arbeitsblattvorgang läuft bereits.');
    current = undefined;
    checking = true;
    try {
      return await run();
    } finally {
      checking = false;
    }
  }

  function requireDraftAccess() {
    if (lessons.targetId && phase && phase.lesson !== lessons.targetId) {
      throw Error('Die Arbeitsphase gehört zu einer anderen Stunde. Starte zuerst die neue Arbeitsphase.');
    }
    if (!phase && !allowPrivateDraft) throw Error('Starte zuerst die Tafelraum-Arbeitsphase.');
  }

  return {
    async call(name, args, signal, progress = () => {}) {
      signal?.throwIfAborted();
      switch (name) {
        case 'read_kit':
          return await readKit(args.paths);
        case 'lesson_status':
          return [{type: 'inputText', text: JSON.stringify(await lessons.authoringContext())}];
        case 'begin_worksheet':
          if (checking || placing) throw Error('Ein Arbeitsblattvorgang läuft bereits.');
          if (lessons.targetId) await discardDisplacedWork(lessons.targetId);
          if (phase) throw Error('Eine Arbeitsphase ist bereits geöffnet.');
          current = undefined;
          await begin(signal, progress);
          return [{type: 'inputText', text: 'Die Tafelraum-Arbeitsphase ist offen.'}];
        case 'view_proof': {
          const active = await lessons.context();
          const lesson = active.id;
          const privateDraft = allowPrivateDraft && current && !current.placed
            && (!current.lessonId || current.lessonId === lesson);
          if (!privateDraft && (!active.ready || ('targetId' in lessons && lessons.targetId !== lesson))) throw Error('Stunde gewechselt.');
          const proof = privateDraft || current?.lessonId === lesson ? current : worksheetHistory.get(lesson);
          if (!proof?.proofs) throw Error('Kein passendes Prüfbild dieser Stunde vorhanden.');
          await checkStaging();
          return viewWorksheetProof(proof.proofs, args, signal);
        }
        case 'stage_worksheet':
          return newDraft(() => {
            requireDraftAccess();
            if (navigation && args.revision === true) throw Error('Verwende revise_worksheet für Änderungen an einem archivierten Arbeitsblatt.');
            validateDraftText(args);
            return checkPair({revision: args.revision, references: draftReferences(args.references),
              prepare: sources => writeInlinePair(sources, args)}, signal);
          });
        case 'stage_worksheet_pair':
          return newDraft(async () => {
            requireDraftAccess();
            if (!checkSource || isWithin(sourceWorkspace, workspace) || isWithin(workspace, sourceWorkspace)) {
              throw Error('Paketkopien benötigen getrennte Arbeits- und Materialbereiche.');
            }
            if (args.worksheetPath === args.solutionPath) throw Error('Wähle getrennte Paketordner für Arbeitsblatt und Lösung.');
            const paths = [args.worksheetPath, args.solutionPath];
            if (paths.some(path => typeof path !== 'string' || /[\\:\0]/.test(path)
                || path.split('/').some(part => !part || part === '.' || part === '..'))) {
              throw Error('Verwende relative Paketunterordner im Arbeitsbereich.');
            }
            await checkSource();
            return checkPair({revision: args.revision, prepare: async sources => {
              const title = await copyPair(sources, sourceWorkspace, paths, signal);
              await checkSource();
              return title;
            }}, signal);
          });
        case 'read_worksheet_source': {
          selected = undefined;
          if (args.sourceId !== undefined && (typeof args.sourceId !== 'string' || !worksheetPath.test(args.sourceId))) {
            throw Error('Verwende die sourceId eines Arbeitsblattpaars aus der aktiven Stunde.');
          }
          const context = await worksheetContext();
          const {lessonId, candidates, history} = context;
          const sourceId = args.sourceId ?? history?.installed[0]?.path ?? (candidates.length === 1 ? candidates[0].path : undefined);
          if (!sourceId) {
            if (!candidates.length) throw Error('In der aktiven Stunde gibt es kein vollständiges live-kit-Arbeitsblattpaar.');
            return [{type: 'inputText', text: JSON.stringify({lessonId, candidates: candidates.map(item => ({
              sourceId: item.path, title: item.displayName ?? item.name, modifiedAt: item.modifiedAt,
            }))})}];
          }
          const {draft, fingerprint} = await loadPair(context, sourceId, signal);
          selected = {lessonId, sourceId, fingerprint};
          return [{type: 'inputText', text: JSON.stringify({
            lessonId, sourceId,
            worksheet: {path: sourceId, title: draft.title, html: draft.worksheetHtml},
            solution: {path: sourceId + '-loesung', title: draft.solutionTitle, html: draft.solutionHtml},
          })}];
        }
        case 'revise_worksheet':
          return newDraft(async () => {
            const source = selected;
            if (!source || args.sourceId !== source.sourceId) throw Error('Lies zuerst das zuletzt bestätigte oder ausdrücklich gewählte Arbeitsblattpaar.');
            return verifySource(source, signal, async (entry, staging, paths) => {
              const {revised, checks} = prepareRevision(entry, args.edits);
              if (lessons.targetId) await discardDisplacedWork(source.lessonId);
              if (!phase) await begin(signal, progress);
              if (phase.lesson !== source.lessonId) throw Error('Die Arbeitsphase gehört zu einer anderen Stunde.');
              return checkPair({revision: true, references: revised.references, source, checks,
                prepare: sources => copyPair(sources, staging, paths, signal, async (directory, index, manifest) => {
                  const key = roles[index] + 'Html';
                  if (revised[key] !== entry.draft[key]) await writeFile(join(directory, manifest.entry), revised[key]);
                })}, signal);
            });
          });
        case 'place_worksheet': {
          if (placing || checking) throw Error('Ein Arbeitsblattvorgang läuft bereits.');
          if (!current || current.placed) throw Error('Es liegt kein geprüfter Entwurf in der Arbeitsphase vor.');
          const draft = current;
          placing = true;
          try {
            if (!phase) {
              const active = await lessons.context();
              if (!active.ready || (draft.lessonId && active.id !== draft.lessonId)) throw Error('Die Zielstunde wurde gewechselt.');
              await begin(signal, progress);
            }
            const work = phase;
            if (draft.lessonId && work.lesson !== draft.lessonId) throw Error('Die Arbeitsphase gehört zu einer anderen Stunde.');
            try {
              try {
                await confirmVersions(draft.sources, draft.versions, signal);
              } catch (error) {
                if (!signal?.aborted) current = undefined;
                throw error;
              }
              if (draft.source) await verifySource(draft.source, signal);
              result = await lessons.place({authored: draft.sources, versions: draft.versions, phase: work, revision: draft.revision, signal, progress});
            } catch (error) {
              await work.close(true);
              throw error;
            } finally {
              phase = undefined;
            }
            draft.placed = true;
            selected = undefined;
            if (navigation) worksheetHistory.set(work.lesson, {
              assets: draft.assets, proofs: draft.proofs, references: draft.references,
              installed: result.installed.map((item, index) => ({...item, materialVersion: draft.versions[index]})),
            });
            return [{type: 'inputText', text: 'Archiv und Canvas bestätigt. Arbeitsblatt: ' + result.installed[0].path}];
          } finally {
            placing = false;
          }
        }
        default:
          throw Error('Unbekanntes Werkzeug.');
      }
    },
    hasWorksheetDraft() {
      return !!current && !current.placed;
    },
    async worksheetOffer() {
      const draft = current;
      if (!draft || draft.placed || placing) return;
      await checkStaging();
      if (current !== draft || placing) return;
      return {
        files: draft.sources.map((path, index) => ({root: workspace, path: basename(path),
          packageFolder: true, version: draft.versions[index]})),
        preview: worksheetPreview(draft.proofs), proofs: draft.proofs,
      };
    },
    async releaseEmptyWorksheet(lesson) {
      if (!phase || phase.lesson !== lesson) return;
      if (checking || placing || current) throw Error('Ein geprüfter Arbeitsblattentwurf ist noch offen. Schließe die Arbeitsblattarbeit vor dem digitalen Import ab.');
      const empty = phase;
      phase = undefined;
      await empty.close(true);
    },
    evidence() {
      return {filesRead: [...loaded], ...(current ? {references: current.references, proof: current.assets, title: current.title} : {}), applied: result};
    },
    async close() {
      if (phase) await phase.close(true);
      phase = undefined;
    },
  };
}
