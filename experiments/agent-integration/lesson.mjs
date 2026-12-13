import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {mediaTypes} from './listen-audio.mjs';
import {basename, dirname, extname, join, posix, relative} from 'node:path';
import {isDeepStrictEqual, promisify} from 'node:util';
import {readPdf} from './document-read.mjs';
import {archiveMaterialPath, bindMaterialDirectory, copyMaterialSource, effectRecorder, materialVersion, materialWriteProof, snapshotPackage, withMaterialSnapshot, withMaterialStaging} from './workspace-material.mjs';
import {serverModule} from './host-layout.mjs';

const {isSelectionOnly} = await import(serverModule('canvas-agent-protocol.mjs'));
const exec = promisify(execFile);
const untrackedMutation = effectRecorder();

function materialProof(lesson, result) {
  const material = materialWriteProof(result, lesson);
  if (material) return {path: material.path, title: material.title};
}
const priorTitle = 'Satzmuster für begründete Entscheidungen';
const currentTitle = 'Zwei Wege zur Bücherei';

export async function connectLessons({origin, archive, workspace, navigation = false, seed, synthetic = true}) {
  const response = await fetch(origin + '/api/agent-kit', {headers: {'X-Tafelraum-Agent': '1'}});
  if (!response.ok) throw Error('Das Agentenpaket der Vorschau fehlt.');
  const kit = await response.json();
  const status = await teaching('status');
  if (status.archiveRoot !== archive) throw Error('Unerwartetes Archiv.');
  const checkArchive = await bindMaterialDirectory(archive);
  let {previousID, targetID} = seed ?? {};
  if (synthetic && !seed) {
    const prior = await teaching('create', '--series', 'series-start', '--title', priorTitle, '--date', '2026-11-30');
    const current = await teaching('create', '--series', 'series-start', '--title', currentTitle, '--date', '2026-12-06');
    previousID = prior.lesson.id;
    targetID = current.lesson.id;

    const priorSource = join(workspace, 'satzmuster');
    await mkdir(priorSource, {recursive: true});
    await writeFile(join(priorSource, 'manifest.json'), JSON.stringify({
      format: 'tafelraum-interactive-html', schemaVersion: 1, id: 'satzmuster', title: priorTitle, entry: 'index.html',
    }));
    await writeFile(join(priorSource, 'index.html'), '<!doctype html><html lang="de"><meta charset="utf-8"><title>Satzmuster</title><p>Zuerst eine Beobachtung nennen. Dann mit „weil“ begründen.</p></html>');
    const priorImport = await teaching('install-html', '--lesson', previousID, '--source-dir', priorSource, '--mode', 'digital');
    if (!priorImport.persisted) throw Error('Das frühere Material ist nicht bestätigt.');
    if (navigation) {
      // Real archive items in separate lessons. The chat receives no seed contents.
      for (const sample of [
        {lesson: 'Datenwerkstatt · Messnotizen', id: 'messprotokoll', title: 'Messprotokoll vom Schulhof', body: 'Auf dem Pausenhof wurde je eine Minute lang gemessen: Schattenplatz 18 °C, unter dem Vordach 21 °C, besonnter Asphalt 29 °C. Merksatz: Messwert, Einheit und Messort gehören zusammen.'},
        {lesson: 'Datenwerkstatt · Aus Messwerten lernen', id: 'auswertungskarte', title: 'Karte für die gemeinsame Auswertung', body: 'Ordnet zuerst die Beobachtungen. Erklärt anschließend eine Auffälligkeit anhand von zwei Messwerten.'},
      ]) {
        const created = await teaching('create', '--series', 'series-start', '--title', sample.lesson);
        const folder = join(workspace, sample.id);
        await mkdir(folder);
        await writeFile(join(folder, 'manifest.json'), JSON.stringify({format: 'tafelraum-interactive-html', schemaVersion: 1, id: sample.id, title: sample.title, entry: 'index.html'}));
        await writeFile(join(folder, 'index.html'), '<!doctype html><html lang="de"><meta charset="utf-8"><title>' + sample.title + '</title><h1>' + sample.title + '</h1><p>' + sample.body + '</p></html>');
        await teaching('install-html', '--lesson', created.lesson.id, '--source-dir', folder, '--mode', 'digital');
      }
    }
  }

  async function runWithSignal(signal, script, ...args) {
    signal?.throwIfAborted();
    const {stdout} = await exec(kit.nodeBinary, [join(kit.root, 'scripts', script), ...args], {
      signal, timeout: 45_000, maxBuffer: 8 * 1024 * 1024, env: {PATH: '/usr/bin:/bin'},
    });
    return JSON.parse(stdout);
  }

  function teachingWithSignal(signal, ...args) {
    return runWithSignal(signal, 'tafelraum-unterricht.mjs', ...args, '--url', origin, '--archive-root', archive);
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

  async function context({open = false, navigationOnly = false, signal} = {}) {
    let {context: active} = await teachingWithSignal(signal, 'context');
    if (!navigation && open && active.ready && active.lessonId === 'lesson-start') {
      ({context: active} = await teachingWithSignal(signal, 'open', '--lesson', targetID));
    }
    if (navigationOnly) return {ready: active.ready, id: active.lessonId};
    if (!active.ready || !active.lessonId) return {ready: false};
    const {lessons: matches} = await teachingWithSignal(signal, 'find', '--lesson', active.lessonId);
    const visible = matches.find(lesson => lesson.id === active.lessonId);
    if (!visible) return {ready: false};
    const {title, className, subjectName, seriesName, classId, subjectId, seriesId} = visible;
    return {ready: active.ready, title, id: active.lessonId,
      ...(navigation ? {className, subjectName, seriesName, classId, subjectId, seriesId} : {})};
  }

  async function previousMaterial() {
    const listing = await archiveCommand('materials', {lesson: previousID});
    const material = listing.materials.find(item => item.kind === 'interactive' && item.path.endsWith('/satzmuster'));
    if (!material) throw Error('Früheres Material fehlt.');
    const {source, text} = await readMaterial(previousID, material.path);
    const reference = /<p>([^<]+)<\/p>/.exec(text)?.[1];
    if (!reference) throw Error('Satzmuster fehlt.');
    return {lesson: source.lesson, material: source.path, reference};
  }

  async function authoringContext() {
    const status = await teaching('status');
    if (status.archiveRoot !== archive) throw Error('Unerwartetes Archiv.');
    const active = await context();
    const available = active.ready ? (await canvas('sessions')).filter(session => session.lessonId === active.id) : [];
    return {archive: synthetic ? 'synthetic-archive' : 'unterrichtsarchiv', active, canvasSessions: available.length, ...(!navigation ? {earlier: await previousMaterial()} : {})};
  }

  async function beginWork(signal, scope = 'canvas', expectedLesson, expectedSession) {
    signal?.throwIfAborted();
    const active = await context({signal});
    if (!active.ready) throw Error('Öffne eine Stunde und sende den Auftrag erneut.');
    if (expectedLesson && active.id !== expectedLesson) throw Error('Die bestätigte Zielstunde ist nicht mehr geöffnet.');
    const lesson = active.id;
    const sessions = (await canvasWithSignal(signal, 'sessions')).filter(session => session.lessonId === lesson);
    if (sessions.length !== 1) throw Error('Die Stunde braucht genau eine aktive Lehreransicht.');
    const session = sessions[0].id;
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

  async function place({revision, external, authored, versions, phase, signal, archiveOnly = false, position, replaceElementId, sourceMaterialPath, expectedRevision, expectedLesson, verify, beforeWrite, progress = () => {}}, stagingRoot, mutation = untrackedMutation) {
    signal?.throwIfAborted();
    if (replaceElementId !== undefined && (!replaceElementId || !expectedRevision || archiveOnly)) {
      throw Error('Zum Ersetzen werden ein Canvasziel und die aktuelle Canvasrevision benötigt.');
    }
    const order = phase ?? await beginWork(signal, archiveOnly ? 'archive' : 'canvas', expectedLesson);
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
      const earlier = navigation ? undefined : await previousMaterial();
      if (earlier) progress('Frühere Stunde gelesen: ' + earlier.lesson);
      await withMaterialStaging('tafelraum-worksheet-placement-', async staging => {
        let sources;
        if (authored) {
          if (authored.length !== 2 || versions?.length !== authored.length) {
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
        sources ??= await prepareWorksheet(kit.root, staging, earlier.reference, revision);
        const validations = [];
        for (const source of sources) {
          validations.push(await runWithSignal(signal, 'check-interactive-material.mjs', '--source-dir', source, '--require-print'));
        }
        if (validations.length !== 2 || validations[0].id === validations[1].id) {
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
      const evidence = {lesson, earlier, installed, persisted: true};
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
      const operations = [{
        type: 'material', key: 'worksheet', path: installed[0].path,
        ...(replaceElementId ? {replaceElementId} : {
          x: position?.x ?? (navigation ? Math.max(25, ...before.state.objects.map(item => item.x + item.width + 70)) : external ? 1115 : revision ? 570 : 25),
          y: position?.y ?? 120,
        }),
      }];
      const originalLabel = before.state.objects.find(item => item.type === 'text' && item.text === 'Wegwahl · Erstfassung');
      if (!replaceElementId && !navigation && revision && originalLabel) {
        operations.push({type: 'text', key: 'revised-heading', text: 'Wegwahl · Mit Satzhilfe', fontSize: 28, x: 570, y: 65});
      } else if (!replaceElementId && !navigation && !external && !revision) {
        operations.push({type: 'text', key: 'heading', text: 'Wegwahl · Erstfassung', fontSize: 28, x: 25, y: 65});
      }
      progress('Arbeitsblatt und Lösung geprüft und archiviert.');
      const applied = await editCanvas(lesson, {
        type: 'apply', expectedRevision: before.state.revision, operations,
        ...(replaceElementId || navigation || external || revision ? {} : {viewport: {scrollX: 48, scrollY: 28, zoom: 0.62}}),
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

  const archiveOptions = {
    find: ['query', 'class', 'subject', 'series'], resolve: ['lesson', 'class', 'subject', 'series'],
    materials: ['lesson'], open: ['lesson', 'from-lesson'], create: ['title', 'date', 'series', 'class', 'subject'],
    rename: ['lesson', 'path', 'name', 'previous-name'], link: ['lesson', 'link', 'title'],
    order: ['lesson', 'order'], refresh: [],
  };

  async function archiveCommand(action, options = {}, signal, stagingRoot) {
    if (!Object.hasOwn(archiveOptions, action) || !options || typeof options !== 'object' || Array.isArray(options)) {
      throw Error('Unbekannter Archivauftrag.');
    }
    const args = [];
    for (const [key, value] of Object.entries(options)) {
      if (!archiveOptions[action].includes(key)) throw Error('Unbekannte Archivoption: ' + key);
      if (key === 'order') continue;
      if (typeof value !== 'string' || value.length > 2000 || value.startsWith('--')) throw Error('Ungültige Archivoption: ' + key);
      args.push('--' + key, value);
    }
    signal?.throwIfAborted();
    await checkArchive();
    if (action !== 'order') return await teachingWithSignal(signal, action, ...args);
    return withMaterialStaging('tafelraum-archive-order-', async folder => {
      const command = join(folder, 'order.json');
      await writeFile(command, JSON.stringify(options.order), {flag: 'wx', mode: 0o600, signal});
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

  async function readMaterial(lesson, path, signal, page, {stagingRoot, offset, visual = true} = {}) {
    const {source, material, sourceRoot, sourcePath} = await locateMaterial(lesson, path, signal);
    if (material.kind === 'link') return {source, text: material.url, materialVersion: await materialVersion(null, null, material, true)};
    if (material.kind === 'interactive') {
      archiveMaterialPath(sourcePath, material.entry);
      return withMaterialSnapshot({sourceRoot, sourcePath, packageFolder: true, signal, stagingRoot}, async (folder, version) => {
        const file = join(folder, material.entry);
        if ((await stat(file)).size > 200_000) throw Error('Die HTML-Vorschau überschreitet das Größenlimit.');
        const text = (await readFile(file, {encoding: 'utf8', signal})).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
        return {source, materialVersion: version, view: "HTML preview only. Scripts and styles omitted. Use export_material for all files.", text: text.slice(0, 30_000), truncated: text.length > 30_000};
      });
    }
    if (material.mimeType === 'application/pdf') {
      return withMaterialSnapshot({sourceRoot, sourcePath, signal, stagingRoot, timeout: 30_000}, async (file, version) =>
        ({source, materialVersion: version, ...await readPdf(file, {page, offset, visual, signal})}));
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

  async function canvasSession(lesson) {
    const active = await context();
    if (!active.ready || active.id !== lesson) throw Error('Öffne zuerst die ausdrücklich gewählte Zielstunde.');
    const sessions = (await canvas('sessions')).filter(session => session.lessonId === lesson);
    if (sessions.length !== 1) throw Error('Für die Zielstunde ist genau eine Lehreransicht erforderlich.');
    return sessions[0].id;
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
      await canvasWithSignal(signal, 'validate', null, '--file', file);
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
      const path = 'interaktiv/' + posix.basename(directory);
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

  const lessons = {kit, seed: {previousID, targetID}, context, previousMaterial, authoringContext, beginWork, place,
    archiveCommand, readMaterial, copyMaterial, inspectCanvas, editCanvas, locateMaterial, importContextFile, importMaterialFile, installDigitalPackage};
  return {...lessons, withWorkspace(stagingRoot, {recordEffect} = {}) {
    const mutation = effectRecorder(recordEffect);
    return {...lessons, stagingRoot,
      locateMaterial: async (lesson, path, signal) =>
        ({...await locateMaterial(lesson, path, signal), stagingRoot}),
      readMaterial: (lesson, path, signal, page, options) => readMaterial(lesson, path, signal, page, {...options, stagingRoot}),
      copyMaterial: (from, path, target, signal, confirm) => copyMaterial(from, path, target, signal, confirm, stagingRoot, mutation),
      archiveCommand: (action, options, signal) => archiveCommand(action, options, signal, stagingRoot),
      place: options => place(options, stagingRoot, mutation),
      importContextFile: (lesson, file, signal) => importContextFile(lesson, file, signal, stagingRoot, mutation),
      installDigitalPackage: request => installDigitalPackage(request, mutation),
      editCanvas: (lesson, command, signal, requestId, session) =>
        editCanvas(lesson, command, signal, requestId, session, stagingRoot, mutation),
    };
  }};
}

async function prepareWorksheet(kitRoot, workspace, reference, revision) {
  const template = join(kitRoot, 'docs/agent-examples/starter-worksheet');
  const baseManifest = JSON.parse(await readFile(join(template, 'manifest.json'), 'utf8'));
  const baseHtml = await readFile(join(template, 'index.html'), 'utf8');
  const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const heading = 'Zwei Wege zur Bücherei';
  const suffix = revision ? ' · Satzhilfe' : '';
  const secondPrompt = escape(revision
    ? 'Entscheide dich für den Weg mit weniger Querungen. Begründe mit „weil“ und nenne beide Zahlen. Satzanfang: Ich wähle Weg …, weil …'
    : 'Welcher Weg hat weniger Querungen? Empfiehl diesen Weg. Verwende „weil“ und nenne beide Zahlen.');
  const firstPrompt = escape('Vergleiche die Länge der Wege und die Anzahl der Querungen.');
  const sourceText = 'Weg A: 600 m, 2 Straßenquerungen. Weg B: 800 m, 1 Straßenquerung.';
  const firstAnswer = escape('Weg A ist mit 600 m kürzer als Weg B mit 800 m. Weg A hat zwei Querungen, Weg B eine.');
  const secondAnswer = escape('Ich wähle Weg B, weil er nur eine Straßenquerung hat und Weg A zwei hat.');
  const source = '<p>' + escape(sourceText) + '</p>';
  const introduction = source + (sourceText.includes(reference) ? '' : '<p>' + escape(reference) + '</p>');
  const worksheet = '<h1>' + escape(heading) + '</h1>' + introduction
    + '<label for="observation"><b>1.</b> ' + firstPrompt + '</label><textarea id="observation" name="observation"></textarea>'
    + '<label for="reason"><b>2.</b> ' + secondPrompt + '</label><textarea id="reason" name="reason"></textarea>';
  const solution = '<h1>' + escape(heading) + ' · Lösung</h1>' + introduction
    + '<p class="task"><b>1.</b> ' + firstPrompt + '</p>'
    + '<p class="answer">' + firstAnswer + '</p>'
    + '<p class="task"><b>2.</b> ' + secondPrompt + '</p>'
    + '<p class="answer">' + secondAnswer + '</p>';
  const stem = revision ? 'integriert-wege-v2' : 'integriert-wege-v1';
  const packages = [];
  for (const [id, title, content] of [
    [stem, heading + suffix, worksheet],
    [stem + '-loesung', heading + ' · Lösung' + suffix, solution],
  ]) {
    const dir = join(workspace, id);
    await mkdir(dir, {recursive: true});
    await writeFile(join(dir, 'manifest.json'), JSON.stringify({...baseManifest, id, title}));
    await writeFile(join(dir, 'index.html'), baseHtml
      .replace('<title>Arbeitsblatt – technische Vorlage</title>', () => '<title>' + escape(title) + '</title>')
      .replace('</style>', `label,.task{margin:5mm 0 0}
textarea,.answer{min-height:40mm;height:40mm}
.answer{margin:0;padding:1rem;border:1px solid #65747b}
@media print{textarea{height:40mm!important;min-height:40mm!important;max-height:40mm!important}}
</style>`)
      .replace(/<main[^>]*>.*<\/main>/s, () => '<main class="page" data-tafelraum-page>' + content + '</main>'));
    packages.push(dir);
  }
  return packages;
}
