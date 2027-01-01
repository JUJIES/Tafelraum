import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFile, stat, writeFile} from 'node:fs/promises';
import {mediaTypes} from './listen-audio.mjs';
import {basename, dirname, extname, join, posix, relative} from 'node:path';
import {isDeepStrictEqual, promisify} from 'node:util';
import {readPdf, htmlSource, htmlSearchText, pdfSearchText} from './document-read.mjs';
import {worksheetPaths, archiveMaterialPath, bindMaterialDirectory, copyMaterialSource, effectRecorder, materialVersion, materialWriteProof, snapshotPackage, withMaterialSnapshot, withMaterialStaging} from './workspace-material.mjs';
import {kitRoot,packaged,serverModule} from './host-layout.mjs';

const {normalizeScheduledFor, teachingAgentPrefix, teachingAgentProtocol} = await import(serverModule('teaching-agent-protocol.mjs'));
const {resolveLessonMaterialBasis} = await import(serverModule('archive-material-paths.mjs'));
const {isSelectionOnly, readCanvasAgentCommand, canvasObjectFields, readClipFrames} = await import(serverModule('canvas-agent-protocol.mjs'));
const exec = promisify(execFile);
const untrackedMutation = effectRecorder();

function materialProof(lesson, result) {
  const material = materialWriteProof(result, lesson);
  if (material) return {path: material.path, title: material.title};
}

export const archiveOptions = {
  find: ['query', 'class', 'subject', 'series'], resolve: ['lesson', 'class', 'subject', 'series'],
  materials: ['lesson'], open: ['lesson', 'from-lesson'], create: ['title', 'date', 'series', 'class', 'subject'],
  rename: ['lesson', 'path', 'name', 'previous-name'], link: ['lesson', 'link', 'title'],
  'style-status': ['lesson', 'path', 'name'],
  'update-style': ['lesson', 'path', 'name', 'revision', 'css'],
  'restore-style': ['lesson', 'path', 'name', 'revision', 'restore'],
  'request-delete': ['lesson', 'path'], order: ['lesson', 'order'], refresh: [],
};

export function archiveArguments(action, options) {
  if (!Object.hasOwn(archiveOptions, action) || !options || typeof options !== 'object' || Array.isArray(options)) {
    throw Error('Unbekannter Archivauftrag.');
  }
  const args = [];
  for (const [key, value] of Object.entries(options)) {
    if (!archiveOptions[action].includes(key)) throw Error('Unbekannte Archivoption: ' + key);
    if (key === 'order' || key === 'css') continue;
    if (typeof value !== 'string' || value.length > 2000 || value.startsWith('--')) throw Error('Ungültige Archivoption: ' + key);
    args.push('--' + key, value);
  }
  if (action === 'create') normalizeScheduledFor(options.date);
  return args;
}

export async function connectLessons({origin, archive, workspace, navigation = true, seed, synthetic = false}) {
  const response = await fetch(origin + '/api/agent-kit', {headers: {'X-Tafelraum-Agent': '1'}});
  if (!response.ok) throw Error('Das Agentenpaket der Vorschau fehlt.');
  const kit = await response.json();
  const checkArchive = await bindMaterialDirectory(archive);
  const options = {kit, origin, archive, workspace, navigation, synthetic, checkArchive};
  const {teaching, archiveCommand, readMaterial} = lessonCommands(options);
  const status = await teaching('status');
  if (status.archiveRoot !== archive) throw Error('Unerwartetes Archiv.');
  const fixture = synthetic ? await (await import('./qa-lessons.mjs')).createLessonFixture({
    teaching, workspace, navigation, seed, archiveCommand, readMaterial,
  }) : undefined;

  // Pin a request once, including legacy callers with exactly one view.
  // Never publish the binding to the model or mutate the shared chat runtime.
  function commands(binding) {
    const {teaching, ...commands} = lessonCommands({...options, fixture}, binding);
    return commands;
  }
  async function forTeacher(selected) {
    return commands({id: await resolveTeacher(origin, selected), explicit: selected !== undefined});
  }
  return {...commands(), forTeacher};
}

async function resolveTeacher(origin, selected) {
  const response = await fetch(origin + teachingAgentPrefix + '/sessions', {
    headers: {'X-Tafelraum-Agent': '1'}, redirect: 'error', signal: AbortSignal.timeout(5000),
  }).catch(() => undefined);
  if (!response?.ok) throw Error('Keine Lehreransicht verbunden. Öffne die Stunde erneut.');
  const {sessions} = await response.json();
  const available = sessions.filter(view => view.protocol === teachingAgentProtocol);
  if (selected !== undefined && !available.some(view => view.id === selected)) {
    throw Error('Diese Lehreransicht ist nicht mehr verbunden. Öffne die Stunde erneut.');
  }
  if (!available.length) throw Error('Keine Lehreransicht verbunden. Öffne die Stunde erneut.');
  if (selected === undefined && available.length !== 1) {
    throw Error('Mehrere Lehreransichten verbunden. Starte die Übernahme im gewünschten Fenster erneut.');
  }
  return selected ?? available[0].id;
}

function lessonCommands({kit, origin, archive, workspace, navigation, synthetic, checkArchive, fixture}, binding) {
  async function runWithSignal(signal, script, ...args) {
    signal?.throwIfAborted();
    const {stdout} = await exec(kit.nodeBinary, [join(kit.root, 'scripts', script), ...args], {
      signal, timeout: 45_000, maxBuffer: 8 * 1024 * 1024, env: {PATH: '/usr/bin:/bin'},
    });
    return JSON.parse(stdout);
  }

  async function teachingWithSignal(signal, ...args) {
    // The CLI also supports standalone archive writes, where UI refresh is
    // optional. Chat must still have its own view at dispatch.
    if (binding && ['create', 'link', 'import', 'install-html', 'rename', 'order', 'update-style', 'restore-style'].includes(args[0])) {
      signal?.throwIfAborted();
      await resolveTeacher(origin, binding.id);
    }
    const argv = [...args, '--url', origin, '--archive-root', archive, ...(binding ? ['--session', binding.id] : [])];
    if (['context', 'resolve', 'find', 'materials'].includes(args[0])) {
      // Reuse the shipped read command in process. No cached lesson, permission or session data.
      signal?.throwIfAborted();
      const {parseTeachingArguments,runTeachingCommand} = await import(packaged
        ? new URL('scripts/tafelraum-unterricht.mjs',kitRoot) : '../../scripts/tafelraum-unterricht.mjs');
      const {action,options} = parseTeachingArguments(argv);
      const deadline = AbortSignal.timeout(45000);
      const result = await runTeachingCommand(action, options, undefined, signal ? AbortSignal.any([signal,deadline]) : deadline);
      const data = JSON.stringify(result);
      if (Buffer.byteLength(data)>8*1024*1024) throw Error('Archivantwort zu groß.');
      return JSON.parse(data);
    }
    return runWithSignal(signal, 'tafelraum-unterricht.mjs', ...argv);
  }

  function teaching(...args) {
    return teachingWithSignal(undefined, ...args);
  }

  function canvasWithSignal(signal, action, session, ...args) {
    return runWithSignal(signal, 'tafelraum-canvas-agent.mjs', action, '--url', origin, ...(session ? ['--session', session] : []), ...args);
  }

  function canvas(...args) {
    return canvasWithSignal(undefined, ...args);
  }

  async function context({open = false, navigationOnly = false, signal, includeCanvas = false} = {}) {
    let {context: active} = await teachingWithSignal(signal, 'context');
    if (fixture && !navigation && open && active.ready && active.lessonId === 'lesson-start') {
      ({context: active} = await teachingWithSignal(signal, 'open', '--lesson', fixture.seed.targetID));
    }
    if (navigationOnly) return {ready: active.ready, id: active.lessonId};
    if (!active.ready || !active.lessonId) return {ready: false};
    const {lessons: matches} = await teachingWithSignal(signal, 'find', '--lesson', active.lessonId);
    const visible = matches.find(lesson => lesson.id === active.lessonId);
    if (!visible) return {ready: false};
    const {title, className, subjectName, seriesName, classId, subjectId, seriesId} = visible;
    return {ready: active.ready, title, id: active.lessonId, ...(includeCanvas && {canvasSessionId: active.canvasSessionId}),
      ...(navigation ? {className, subjectName, seriesName, classId, subjectId, seriesId} : {})};
  }

  async function authoringContext() {
    const status = await teaching('status');
    if (status.archiveRoot !== archive) throw Error('Unerwartetes Archiv.');
    const active = await context();
    const available = active.ready ? (await canvas('sessions')).filter(session => session.lessonId === active.id) : [];
    return {archive: synthetic ? 'synthetic-archive' : 'unterrichtsarchiv', active, canvasSessions: available.length, ...(fixture?.previousMaterial && {earlier: await fixture.previousMaterial()})};
  }

  async function beginWork(signal, scope = 'canvas', expectedLesson, expectedSession) {
    signal?.throwIfAborted();
    const active = await context({signal, includeCanvas: true});
    if (!active.ready) throw Error('Öffne eine Stunde und sende den Auftrag erneut.');
    if (expectedLesson && active.id !== expectedLesson) throw Error('Die bestätigte Zielstunde ist nicht mehr geöffnet.');
    const lesson = active.id;
    const session = scope === 'archive' ? undefined : await resolveCanvas(active, signal);
    if (expectedSession && expectedSession !== session) throw Error('Die bestätigte Lehreransicht des Arbeitsblatts wurde gewechselt.');
    const workId = randomUUID();
    const work = (action) => teachingWithSignal(action === 'cancel' ? undefined : signal, 'work-' + action, '--lesson', lesson, '--work-id', workId, ...(action === 'start' && scope === 'archive' ? ['--work-scope', scope] : []));
    signal?.throwIfAborted();
    try {
      await work('start');
    } catch (error) {
      if (signal?.aborted) await work('cancel').catch(() => {});
      throw error;
    }
    const heartbeat = setInterval(() => { void work('heartbeat').catch(() => {}); }, 12_000);
    let closed = false;
    return {lesson, session, workId, work, async close(cancel = false) {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      if (cancel) await work('cancel').catch(() => {});
    }};
  }

  async function place({revision, external, authored, versions, phase, signal, archiveOnly = false, position, replaceElementId, sourceMaterialPath, expectedRevision, expectedLesson, expectedSession, verify, beforeWrite, progress = () => {}}, stagingRoot, mutation = untrackedMutation) {
    signal?.throwIfAborted();
    if (replaceElementId !== undefined && (!replaceElementId || !expectedRevision || archiveOnly)) {
      throw Error('Zum Ersetzen werden ein Canvasziel und die aktuelle Canvasrevision benötigt.');
    }
    const order = phase ?? await beginWork(signal, archiveOnly ? 'archive' : 'canvas', expectedLesson, expectedSession);
    const {lesson, session, workId, work} = order;
    const installed = [];
    let newImports = 0;
    async function checkArchivedVersion(path, version) {
      const {sourceRoot, sourcePath, material} = await locateMaterial(lesson, path, signal);
      if (material.kind !== 'interactive' || !sourcePath ||
        await copyMaterialSource({sourceRoot, sourcePath, destinationRoot: '', packageFolder: true,
          signal, timeout: 30_000}) !== version) {
        throw Error('Das bereits gespeicherte Material wurde geändert.');
      }
    }
    function checkCanvas(state) {
      if (expectedRevision !== undefined && state.revision !== expectedRevision) {
        throw Error('Der bestätigte Canvasstand des Arbeitsblatts wurde geändert.');
      }
      if (!replaceElementId) return;
      const target = state.objects.find(item => item.id === replaceElementId);
      if (!target?.placementReplaceable || (sourceMaterialPath && target.materialPath !== sourceMaterialPath)) {
        throw Error('Die gewählte Platzierung kann nicht ersetzt werden oder gehört zu einer anderen Arbeitsblattquelle.');
      }
    }
    async function checkPlacement() {
      await verify?.();
      if (archiveOnly) {
        if ((await context({signal})).id !== lesson) throw Error('Die Zielstunde wurde gewechselt.');
        return;
      }
      const currentSession = await canvasSession(lesson);
      if (currentSession !== session) throw Error('Die bestätigte Lehreransicht des Arbeitsblatts wurde gewechselt.');
      if (expectedRevision !== undefined) {
        const {state} = await canvas('inspect', session);
        checkCanvas(state);
      }
      signal?.throwIfAborted();
    }
    try {
      await checkPlacement();
      const earlier = await fixture?.previousMaterial?.();
      if (earlier) progress('Frühere Stunde gelesen: ' + earlier.lesson);
      await withMaterialStaging('tafelraum-worksheet-placement-', async staging => {
        let sources;
        if (authored) {
          if (!authored.length || authored.length !== worksheetPaths(authored[0]).length || versions?.length !== authored.length) {
            throw Error('Für die Übergabe werden geprüfte Versionen von Blatt und Lösung benötigt.');
          }
          sources = [];
          for (const [index, source] of authored.entries()) {
            const name = basename(source);
            const version = await copyMaterialSource({sourceRoot: dirname(source), sourcePath: name,
              destinationRoot: staging, packageFolder: true, signal, timeout: 30_000});
            if (version !== versions[index]) throw Error('Der geprüfte Materialstand wurde geändert.');
            sources.push(join(staging, name));
          }
        } else if (external) {
          sources = [];
          for (const directory of external) {
            sources.push(await snapshotPackage({workspace, directory: relative(workspace, directory), staging, signal}));
          }
        }
        if (!sources) {
          if (!earlier) throw Error('Für die Übergabe fehlt das geprüfte Arbeitsblattpaar.');
          sources = await fixture.prepareWorksheet(kit.root, staging, earlier.reference, revision);
        }
        const validations = [];
        for (const source of sources) {
          validations.push(await runWithSignal(signal, 'check-interactive-material.mjs', '--source-dir', source, '--require-print'));
        }
        if (validations.length !== (authored?.length ?? 2) || validations[0].id === validations[1]?.id) {
          throw Error('Arbeitsblatt und Lösung benötigen zwei verschiedene Paket-IDs.');
        }
        const existing = new Set();
        if (authored) {
          const stored = await archiveCommand('materials', {lesson}, signal);
          for (const [index, validation] of validations.entries()) {
            const path = 'interaktiv/' + validation.id;
            const matching = stored.materials.filter(item => item.path === path || item.id === validation.id);
            if (!matching.length) continue;
            if (matching.length !== 1 || matching[0].path !== path || matching[0].id !== validation.id) {
              throw Error('Die Paket-ID ist im bestätigten Ziel nicht eindeutig.');
            }
            await checkArchivedVersion(path, versions[index]);
            existing.add(path);
          }
        }
        for (const [index, source] of sources.entries()) {
          const validation = validations[index];
          await checkPlacement();
          const kind = index === 0 ? 'worksheet' : 'solution';
          const path = 'interaktiv/' + validation.id;
          const effect = {kind, lessonId: lesson, path, title: validation.title};
          if (existing.has(path)) {
            await mutation.confirmObserved(effect, path, signal, {materialVersion: versions[index]});
            installed.push({path, validation});
            continue;
          }
          if (beforeWrite) {
            await beforeWrite();
            await checkPlacement();
          }
          const result = await mutation(effect, path, signal, async () => {
            await checkPlacement();
            return teachingWithSignal(signal, 'install-html', '--lesson', lesson, '--source-dir', source, '--mode', 'worksheet', '--work-id', workId);
          }, result => {
            const proof = materialProof(lesson, result);
            if (proof?.path === path) return {...proof, ...(authored ? {materialVersion: versions[index]} : {})};
          });
          const material = materialProof(lesson, result);
          if (material?.path !== path) throw Error('Archivspeicherung nicht bestätigt.');
          newImports++;
          installed.push({path, validation});
        }
      }, stagingRoot);

      async function verifyArchivedPair() {
        await verify?.();
        if (authored) {
          for (const [index, item] of installed.entries()) await checkArchivedVersion(item.path, versions[index]);
        }
      }
      await verifyArchivedPair();
      const evidence = {lesson, earlier, installed, persisted: true, ...(archiveOnly ? {archiveOnly} : {})};
      if (archiveOnly) {
        if (!newImports) {
          await work('cancel').catch(() => {});
          return evidence;
        }
        const completed = await work('finish');
        if (!completed.persisted) throw Error('Archivabschluss nicht bestätigt.');
        return evidence;
      }
      const before = await canvas('inspect', session);
      checkCanvas(before.state);
      const {basis} = await teaching('materials', '--lesson', lesson);
      const fullMaterialPath = posix.join(basis.archivePath, installed[0].path);
      const placed = before.state.objects.find(item => item.materialPath === fullMaterialPath && (!replaceElementId || item.id === replaceElementId));
      if (placed) {
        if (before.state.persistence.state !== 'saved' || before.state.persistence.pending) {
          throw Error('Das Arbeitsblatt liegt bereits auf dem Canvas. Prüfe den ausstehenden Speicherstand.');
        }
        await work('cancel').catch(() => {});
        return {...evidence, created: {worksheet: [placed.id]}, revision: before.state.revision, existing: true};
      }
      const layout = !replaceElementId && fixture?.layout?.(before.state.objects, {external, revision});
      const operations = [{
        type: 'material', key: 'worksheet', path: installed[0].path,
        ...(replaceElementId ? {replaceElementId} : {
          x: position?.x ?? layout?.x ?? Math.max(25, ...before.state.objects.map(item => item.x + item.width + 70)),
          y: position?.y ?? 120,
        }),
      }];
      if (layout?.heading) operations.push(layout.heading);
      progress(installed.length === 1 ? 'Arbeitsblatt geprüft und archiviert.' : 'Arbeitsblatt und Lösung geprüft und archiviert.');
      const applied = await editCanvas(lesson, {
        type: 'apply', expectedRevision: before.state.revision, operations,
        ...(layout?.viewport && {viewport: layout.viewport}),
      }, signal, workId, session, stagingRoot, mutation, installed[0].path, verifyArchivedPair);
      const placement = {...evidence, created: applied.created, replaced: applied.replaced,
        commitRevision: applied.commitRevision === applied.state?.revision ? applied.commitRevision : undefined};
      try {
        const completed = await work('finish');
        if (!completed.persisted) throw Error('Arbeitsphase nicht bestätigt.');
        const after = await canvas('inspect', session);
        const commitRevision = placement.commitRevision === after.state.revision ? placement.commitRevision : undefined;
        return {...placement, revision: after.state.revision, commitRevision};
      } catch {
        return {...placement, statusNote: 'Canvas gespeichert. Abschlussanzeige nicht bestätigt.'};
      }
    } catch (error) {
      await order.close(true);
      if (installed.length) throw Error('Bereits archiviert in ' + lesson + ': ' + installed.map(item => item.path).join(', ') + '. ' + error.message);
      throw error;
    } finally {
      await order.close();
    }
  }

  async function archiveCommand(action, options = {}, signal, stagingRoot) {
    const args = archiveArguments(action, options);
    signal?.throwIfAborted();
    await checkArchive();
    if (action !== 'order' && action !== 'update-style') return await teachingWithSignal(signal, action, ...args);
    const style = action === 'update-style';
    if (style && (typeof options.css !== 'string' || !options.css.trim())) throw Error('Stylesheet fehlt.');
    return withMaterialStaging('tafelraum-archive-', async folder => {
      const command = join(folder, style ? 'style.css' : 'order.json');
      await writeFile(command, style ? options.css : JSON.stringify(options.order), {flag: 'wx', mode: 0o600, signal});
      return await teachingWithSignal(signal, action, ...args, '--file', command);
    }, stagingRoot);
  }

  async function locateMaterial(lesson, path, signal) {
    signal?.throwIfAborted();
    const listing = await archiveCommand('materials', {lesson}, signal);
    signal?.throwIfAborted();
    if (listing.lesson.id !== lesson) throw Error('Verwende die bestätigte Stunden-ID.');
    const material = listing.materials.find(entry => entry.path === path);
    if (!material) throw Error('Nutze einen Materialpfad aus der bestätigten Liste der Zielstunde.');
    const source = {lesson: listing.lesson.title, lessonId: listing.lesson.id, path: material.path, title: material.displayName ?? material.name};
    await checkArchive();
    const binding = {source, material, lesson: listing.lesson, basis: listing.basis};
    if (material.kind === 'link') return binding;
    const sourcePath = archiveMaterialPath(listing.basis.archivePath, material.path);
    return {...binding, location: join(archive, sourcePath), sourceRoot: archive, sourcePath};
  }

  async function copyMaterial(from, path, target, signal, confirm, stagingRoot, mutation = untrackedMutation) {
    const {source, material, sourceRoot, sourcePath, lesson, basis} = await locateMaterial(from, path, signal);
    const resolved = await archiveCommand('resolve', {lesson: target}, signal);
    if (resolved.lesson.id !== target || target === source.lessonId) throw Error('Wähle die konkrete andere Zielstunde.');

    // Approval describes the snapshot held by this operation. The fresh
    // listing only checks access and membership, never supplies copy bytes.
    async function install(snapshot, version) {
      await confirm?.(source, version);
      const current = await locateMaterial(from, path, signal);
      if (!isDeepStrictEqual(lesson, current.lesson) || !isDeepStrictEqual(basis, current.basis)
          || current.material.kind !== material.kind) {
        throw Error('Die bestätigte Materialquelle wurde gewechselt.');
      }
      const active = await context({signal});
      signal?.throwIfAborted();
      if (!active.ready || active.id !== target) throw Error('Die Zielstunde wurde gewechselt.');
      return mutation({kind: 'copy', lessonId: target, title: source.title}, [from, path], signal, async () => {
        if ((await context({signal})).id !== target) throw Error('Die Zielstunde wurde gewechselt.');
        if (material.kind === 'link') {
          return await archiveCommand('link', {lesson: target, link: material.url, title: source.title}, signal, stagingRoot);
        }
        if (material.kind === 'interactive') {
          return await teachingWithSignal(signal, 'install-html', '--lesson', target, '--source-dir', snapshot, '--mode', material.print ? 'worksheet' : 'digital');
        }
        return await teachingWithSignal(signal, 'import', '--lesson', target, '--file', snapshot);
      }, result => materialProof(target, result));
    }

    if (material.kind === 'link') return await install(undefined, await materialVersion(null, null, material, true));
    return withMaterialSnapshot({sourceRoot, sourcePath, packageFolder: material.kind === 'interactive', signal, stagingRoot}, install);
  }

  async function readInventory(lesson, signal) {
    await checkArchive();
    const response = await fetch(origin + '/api/archive/lessons/' + encodeURIComponent(lesson.id) + '/materials?readOnly=1',
      {headers: {'X-Tafelraum-Agent': '1'}, redirect: 'error', signal});
    if (!response.ok) throw Error('Materialbestand nicht erreichbar.');
    const {lessonId, basis, materials} = await response.json();
    if (lessonId !== lesson.id || basis.archivePath !== resolveLessonMaterialBasis(lesson).archivePath) {
      throw Error('Die Materialquelle wurde gewechselt.');
    }
    await checkArchive();
    return {lessonId, basis, materials};
  }

  async function searchInventory(lesson, signal, stagingRoot) {
    const {basis, materials} = await readInventory(lesson, signal);
    return materials.map(material => {
      const {path, kind, mimeType} = material;
      const pdf = mimeType === 'application/pdf';
      const read = kind === 'interactive' || pdf ? async () => {
        await checkArchive();
        const sourcePath = archiveMaterialPath(basis.archivePath, path);
        const result = await readDocument({material, sourcePath, sourceRoot: archive}, signal, {stagingRoot, search: true});
        return result.text;
      } : undefined;
      return {path, title: material.displayName ?? material.name, kind, pdf, read};
    });
  }

  async function readMaterial(lesson, path, signal, page, options) {
    const binding = await locateMaterial(lesson, path, signal);
    return readDocument(binding, signal, {...options, page, search: false});
  }

  async function readDocument({source, material, sourceRoot, sourcePath}, signal, {page, stagingRoot, offset, visual = true, search}) {
    if (material.kind === 'link') return {source, text: material.url, materialVersion: await materialVersion(null, null, material, true)};
    if (material.kind === 'interactive') {
      archiveMaterialPath(sourcePath, material.entry);
      return withMaterialSnapshot({sourceRoot, sourcePath, packageFolder: true, signal, stagingRoot}, async (folder, version) => {
        const file = join(folder, material.entry);
        if ((await stat(file)).size > 200_000) throw Error('Die HTML-Vorschau überschreitet das Größenlimit.');
        const html = await readFile(file, {encoding: 'utf8', signal});
        if (search) return {source, materialVersion: version, text: htmlSearchText(html)};
        const text = htmlSource(html);
        return {source, materialVersion: version, view: "HTML preview only. Scripts and styles omitted. Use export_material for all files.", text: text.slice(0, 30_000), truncated: text.length > 30_000};
      });
    }
    if (material.mimeType === 'application/pdf') {
      return withMaterialSnapshot({sourceRoot, sourcePath, signal, stagingRoot, timeout: 30_000}, async (file, version) =>
        ({source, materialVersion: version, ...(search ? {text: await pdfSearchText(file, signal)} : await readPdf(file, {page, offset, visual, signal}))}));
    }
    if (/^image\/(?:png|jpeg|webp)$/.test(material.mimeType)) {
      return withMaterialSnapshot({sourceRoot, sourcePath, maxBytes: 2 * 1024 * 1024, signal, stagingRoot}, async (file, version) =>
        ({source, materialVersion: version, imageUrl: 'data:' + material.mimeType + ';base64,' + (await readFile(file, {signal})).toString('base64')}));
    }
    throw Error('Dieses Material kann auf dem Canvas verwendet werden. Die direkte Inhaltsansicht unterstützt HTML, PDF-Text, PNG, JPEG und WebP.');
  }

  async function importContextFile(lesson, file, signal, stagingRoot, mutation = untrackedMutation) {
    const extension = {'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'audio/wav': '.wav'}[file.type]
      ?? (mediaTypes.get(extname(file.name).toLowerCase()) === file.type ? extname(file.name).toLowerCase() : undefined);
    if (!extension) throw Error('Für die Materialübernahme wird ein Bild, Audio, MP4 oder ein PDF benötigt.');
    return withMaterialStaging('tafelraum-context-material-', async folder => {
      const safeName = file.name.replace(/\.[^.]+$/, '').replace(/[^\p{Letter}\p{Number} ._-]/gu, '_').slice(0, 100).trim();
      const path = join(folder, (safeName || 'Kontextdatei') + extension);
      await writeFile(path, Buffer.from(file.data, 'base64'), {flag: 'wx', mode: 0o600, signal});
      return importMaterialFile(lesson, path, {signal, key: file.id, title: file.name}, mutation);
    }, stagingRoot);
  }

  async function importMaterialFile(lesson, path, {signal, key, title = basename(path), verify, beforeWrite}, mutation = untrackedMutation) {
    await verify?.();
    const phase = await beginWork(signal, 'archive', lesson);
    try {
      const result = await mutation({kind: 'import', lessonId: lesson, title}, key ?? path, signal, async () => {
        await beforeWrite?.();
        await verify?.();
        if ((await context({signal})).id !== lesson) throw Error('Die Zielstunde wurde gewechselt.');
        return teachingWithSignal(signal, 'import', '--lesson', lesson, '--file', path, '--work-id', phase.workId);
      }, result => materialProof(lesson, result));
      const completed = await phase.work('finish');
      if (!result.verified || !completed.persisted) throw Error('Die Archivierung konnte nicht bestätigt werden. Prüfe den Bestand.');
      return result;
    } catch (error) {
      await phase.close(true);
      throw error;
    } finally {
      await phase.close();
    }
  }

  async function resolveCanvas(active, signal) {
    // Session metadata is volatile. Re-read it locally at every binding check.
    if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) throw Error('Unerwartete Tafelverbindung.');
    const deadline = AbortSignal.timeout(5000);
    const response = await fetch(origin + '/api/canvas-agent/sessions', {
      headers: {'X-Tafelraum-Agent':'1'}, redirect:'error', signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
    if (!response.ok) throw Error('Tafelverbindung nicht verfügbar.');
    const sessions = (await response.json()).sessions.filter(view => view.lessonId === active.id);
    // New clients report their canvas through the authenticated teaching connection.
    // A missing binding while reconnecting must never select another window.
    if (binding?.explicit || active.canvasSessionId) {
      const match = sessions.find(view => view.id === active.canvasSessionId);
      if (!match) throw Error('Die Verbindung zur Tafel fehlt. Warte kurz und versuche es erneut.');
      return match.id;
    }
    if (sessions.length !== 1) throw Error('Für die Zielstunde ist genau eine Lehreransicht erforderlich.');
    return sessions[0].id;
  }

  async function canvasSession(lesson) {
    const active = await context({includeCanvas: true});
    if (!active.ready || active.id !== lesson) throw Error('Öffne zuerst die ausdrücklich gewählte Zielstunde.');
    return resolveCanvas(active);
  }

  // Only called with a resolved catalogue entry after the studio source check.
  async function inspectSavedCanvas(lesson, signal) {
    await checkArchive();
    signal.throwIfAborted();
    const {savedLessonScene} = await import(serverModule('archive-server.mjs'));
    const scene = await savedLessonScene(archive, lesson).catch(() => {
      // File errors and parser diagnostics can contain absolute paths or raw scene text.
      throw Error('Gespeicherte Tafel nicht lesbar. Prüfe den Stand in der Quellstunde.');
    });
    await checkArchive();
    signal.throwIfAborted();
    if (!scene) throw Error('Für diese Stunde ist keine Tafel gespeichert.');
    const {snapshot, revision} = scene;
    if (!Array.isArray(snapshot?.elements)) throw Error('Ungültiger Tafelstand.');
    const objects = snapshot.elements.filter(e => e && !e.isDeleted && e.customData?.role !== 'rich-text-rendition-v1')
      .map(e => {
        const item = canvasObjectFields(e);
        // Saved scenes have not gone through the editor's element restoration.
        if (typeof item.id !== 'string' || typeof item.type !== 'string'
            || ![item.x, item.y, item.width, item.height].every(Number.isFinite)
            || (item.groupIds != null && (!Array.isArray(item.groupIds) || item.groupIds.some(id => typeof id !== 'string')))
            || Object.entries(item).some(([key, value]) => key !== 'groupIds' && value != null && typeof value === 'object')) {
          throw Error('Ungültiges Tafelobjekt.');
        }
        return item;
      });
    const ids = new Set(objects.map(item => item.id));
    const clips = readClipFrames(snapshot.clips).filter(clip => clip.kind !== 'material' || ids.has(clip.elementId));
    return {revision, objects, clips};
  }

  async function inspectCanvas(lesson) {
    return await canvas('inspect', await canvasSession(lesson));
  }

  async function editCanvas(lesson, command, signal, requestId = randomUUID(), expectedSession, stagingRoot, mutation = untrackedMutation, placementPath, verifyPlacement) {
    signal?.throwIfAborted();
    if (!['apply', 'clip', 'undo'].includes(command?.type)) throw Error('Erwartet wird ein Canvas-Auftrag für Elemente, einen Clip oder eine bestätigte Rücknahme.');
    const session = await canvasSession(lesson);
    if ((expectedSession && session !== expectedSession) || (command.type === 'undo' && !expectedSession)) {
      throw Error('Die gebundene Lehreransicht steht nicht zur Verfügung.');
    }
    return withMaterialStaging('tafelraum-canvas-command-', async directory => {
      const file = join(directory, 'command.json');
      await writeFile(file, JSON.stringify(command));
      // Preflight in the host, using the same parser as the kit and broker.
      // The apply CLI independently validates the staged file before dispatch.
      readCanvasAgentCommand(command);
      signal?.throwIfAborted();
      const kind = placementPath ? 'placement' : {clip: 'clip', undo: 'canvasUndo', apply: 'canvas'}[command.type];
      const selection = isSelectionOnly(command);
      const confirmed = result => selection
        ? result?.ok === true && result.applied === true && result.selectionOnly === true && result.persisted === false
        : result?.ok === true && result.applied === true && result.persisted === true;
      const record = selection ? untrackedMutation : mutation;
      await verifyPlacement?.();
      const identity = placementPath && !command.operations[0].replaceElementId ? placementPath : command;
      const result = await record({kind, lessonId: lesson, path: placementPath}, [command.expectedRevision, identity], signal, async () => {
        await verifyPlacement?.();
        if (await canvasSession(lesson) !== session) throw Error('Die Lehreransicht wurde gewechselt.');
        let result;
        try {
          result = await canvasWithSignal(signal, 'apply', session, '--file', file, '--request-id', requestId);
        } catch (error) {
          signal?.throwIfAborted();
          const job = await canvas('job', session, '--request-id', requestId).catch(() => undefined);
          if (!confirmed(job?.result)) throw Error('Canvas-Auftrag ' + requestId + ' in Sitzung ' + session + ': ' + (job?.result?.error || error.stdout?.trim() || error.message));
          result = job.result;
        }
        if (!confirmed(result)) throw Error(selection ? 'Tafelraum hat die Auswahl nicht bestätigt.' : 'Tafelraum hat die Canvas-Speicherung nicht bestätigt.');
        return result;
      }, result => {
        const revision = result.commitRevision ?? result.state?.revision;
        if (!revision) return undefined;
        const undo = result.undo;
        return {revision, ...(command.type !== 'undo' && undo?.id && undo.revision === revision
          ? {undo: {id: undo.id, revision, session}} : {})};
      });
      const {undo, ...publicResult} = result;
      return publicResult;
    }, stagingRoot);
  }

  async function installDigitalPackage({lesson, directory, signal, verify, beforeWrite}, mutation = untrackedMutation) {
    signal?.throwIfAborted();
    if ((await context()).id !== lesson) throw Error('Die aktive Stunde hat gewechselt.');
    const phase = await beginWork(signal, 'archive', lesson);
    try {
      const path = 'interaktiv/' + basename(directory);
      const result = await mutation({kind: 'import', lessonId: lesson, path}, path, signal, async () => {
        await beforeWrite?.();
        await verify?.();
        const active = await context({signal});
        if (!active.ready || active.id !== lesson) throw Error('Die Zielstunde wurde gewechselt.');
        return teachingWithSignal(signal, 'install-html', '--lesson', lesson, '--source-dir', directory, '--mode', 'digital', '--work-id', phase.workId);
      }, result => materialProof(lesson, result));
      const done = await phase.work('finish');
      if (!done.persisted) throw Error('Material verarbeitet, Abschluss der Arbeitsphase nicht bestätigt. Prüfe den Bestand.');
      return result;
    } catch (error) {
      await phase.close(true);
      throw error;
    } finally {
      await phase.close();
    }
  }

  const lessons = {kit, seed: fixture?.seed, context, previousMaterial: fixture?.previousMaterial, authoringContext, beginWork, place,
    archiveCommand, readMaterial, readInventory, searchInventory, copyMaterial, inspectCanvas, inspectSavedCanvas, editCanvas, locateMaterial, importContextFile, importMaterialFile, installDigitalPackage};
  return {teaching, ...lessons, withWorkspace(stagingRoot, {recordEffect} = {}) {
    const mutation = effectRecorder(recordEffect);
    return {...lessons, stagingRoot,
      searchInventory: (lesson, signal) => searchInventory(lesson, signal, stagingRoot),
      locateMaterial: async (lesson, path, signal) =>
        ({...await locateMaterial(lesson, path, signal), stagingRoot}),
      readMaterial: (lesson, path, signal, page, options) => readMaterial(lesson, path, signal, page, {...options, stagingRoot}),
      copyMaterial: (from, path, target, signal, confirm) => copyMaterial(from, path, target, signal, confirm, stagingRoot, mutation),
      archiveCommand: (action, options, signal) => archiveCommand(action, options, signal, stagingRoot),
      place: options => place(options, stagingRoot, mutation),
      importMaterialFile: (lesson, path, options) => importMaterialFile(lesson, path, options, mutation),
      importContextFile: (lesson, file, signal) => importContextFile(lesson, file, signal, stagingRoot, mutation),
      installDigitalPackage: request => installDigitalPackage(request, mutation),
      editCanvas: (lesson, command, signal, requestId, session) =>
        editCanvas(lesson, command, signal, requestId, session, stagingRoot, mutation),
    };
  }};
}
