import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile} from 'node:fs/promises';
import {join, posix, resolve, sep} from 'node:path';
import {promisify} from 'node:util';

const exec = promisify(execFile);
const priorTitle = 'Satzmuster für begründete Entscheidungen';
const currentTitle = 'Zwei Wege zur Bücherei';

export async function connectLessons({origin, archive, workspace, navigation = false, seed}) {
  const response = await fetch(origin + '/api/agent-kit', {headers: {'X-Tafelraum-Agent': '1'}});
  if (!response.ok) throw Error('Das Agentenpaket der Vorschau fehlt.');
  const kit = await response.json();
  const status = await teaching('status');
  if (status.archiveRoot !== archive) throw Error('Unerwartetes Archiv.');
  let {previousID, targetID} = seed ?? {};
  if (!seed) {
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

  async function run(script, ...args) {
    const {stdout} = await exec(kit.nodeBinary, [join(kit.root, 'scripts', script), ...args], {
      cwd: workspace, timeout: 45_000, maxBuffer: 8 * 1024 * 1024, env: {PATH: '/usr/bin:/bin'},
    });
    return JSON.parse(stdout);
  }

  function teaching(...args) {
    return run('tafelraum-unterricht.mjs', ...args, '--url', origin, '--archive-root', archive);
  }

  function canvas(action, session, ...args) {
    return run('tafelraum-canvas-agent.mjs', action, ...args, '--url', origin, ...(session ? ['--session', session] : []));
  }

  async function context({open = false} = {}) {
    let {context: active} = await teaching('context');
    if (!navigation && open && active.ready && active.lessonId === 'lesson-start') {
      ({context: active} = await teaching('open', '--lesson', targetID));
    }
    const resolved = await teaching('resolve', '--lesson', active.lessonId);
    const {title, className, subjectName, seriesName, classId, subjectId, seriesId} = resolved.lesson;
    return {ready: active.ready, title, id: active.lessonId,
      ...(navigation ? {className, subjectName, seriesName, classId, subjectId, seriesId} : {})};
  }

  async function previousMaterial() {
    const {lessons} = await teaching('find', '--series', 'series-start', '--query', priorTitle);
    if (lessons.length !== 1 || lessons[0].id !== previousID) throw Error('Frühere synthetische Stunde nicht eindeutig.');
    const {materials, basis} = await teaching('materials', '--lesson', previousID);
    const material = materials.find(item => item.kind === 'interactive' && item.path.endsWith('/satzmuster'));
    if (!material) throw Error('Früheres Material fehlt.');
    const file = resolve(archive, basis.archivePath, material.path, 'index.html');
    if (!file.startsWith(archive + sep)) throw Error('Unerwarteter Archivpfad.');
    const reference = /<p>([^<]+)<\/p>/.exec(await readFile(file, 'utf8'))?.[1];
    if (!reference) throw Error('Satzmuster fehlt.');
    return {lesson: lessons[0].title, material: material.path, reference};
  }

  async function authoringContext() {
    const status = await teaching('status');
    if (status.archiveRoot !== archive) throw Error('Unerwartetes Archiv.');
    const active = await context();
    const available = (await canvas('sessions')).filter(session => session.lessonId === active.id);
    return {archive: 'synthetic-archive', active, canvasSessions: available.length, ...(!navigation ? {earlier: await previousMaterial()} : {})};
  }

  async function beginWork(signal, scope = 'canvas', expectedLesson) {
    signal?.throwIfAborted();
    const active = await context();
    if (!active.ready) throw Error('Öffne die Versuchsstunde und sende den Auftrag erneut.');
    if (expectedLesson && active.id !== expectedLesson) throw Error('Die bestätigte Zielstunde ist nicht mehr geöffnet.');
    const lesson = active.id;
    const sessions = (await canvas('sessions')).filter(session => session.lessonId === lesson);
    if (sessions.length !== 1) throw Error('Die Versuchsstunde braucht genau eine Lehreransicht.');
    const session = sessions[0].id;
    const workId = randomUUID();
    const work = (action) => teaching('work-' + action, '--lesson', lesson, '--work-id', workId, ...(action === 'start' && scope === 'archive' ? ['--work-scope', scope] : []));
    signal?.throwIfAborted();
    await work('start');
    const heartbeat = setInterval(() => { void work('heartbeat').catch(() => {}); }, 12_000);
    let closed = false;
    return {lesson, session, workId, work, async close(cancel = false) {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      if (cancel) await work('cancel').catch(() => {});
    }};
  }

  async function place({revision, external, authored, phase, signal, archiveOnly = false, position, progress = () => {}}) {
    signal?.throwIfAborted();
    const order = phase ?? await beginWork(signal, archiveOnly ? 'archive' : 'canvas');
    const {lesson, session, workId, work} = order;
    const installed = [];
    try {
      const active = await context();
      if (!active.ready || active.id !== lesson) throw Error('Die Zielstunde wurde gewechselt. Prüfe den Auftrag erneut.');
      const earlier = navigation ? undefined : await previousMaterial();
      if (earlier) progress('Frühere Stunde gelesen: ' + earlier.lesson);
      const sources = external ?? authored ?? await prepareWorksheet(kit.root, workspace, earlier.reference, revision);
      const validations = await Promise.all(sources.map(source => run('check-interactive-material.mjs', '--source-dir', source, '--require-print')));
      for (const [index, source] of sources.entries()) {
        const validation = validations[index];
        signal?.throwIfAborted();
        const result = await teaching('install-html', '--lesson', lesson, '--source-dir', source, '--mode', 'worksheet', '--work-id', workId);
        const material = result.materials.find(item => item.kind === 'interactive' && item.path.endsWith('/' + validation.id));
        if (!result.persisted || !material) throw Error('Archivspeicherung nicht bestätigt.');
        installed.push({path: material.path, validation});
      }

      const evidence = {lesson, earlier, installed, persisted: true};
      if (archiveOnly) {
        const completed = await work('finish');
        if (!completed.persisted) throw Error('Archivabschluss nicht bestätigt.');
        return evidence;
      }
      const before = await canvas('inspect', session);
      const {basis} = await teaching('materials', '--lesson', lesson);
      const fullMaterialPath = posix.join(basis.archivePath, installed[0].path);
      const placed = before.state.objects.find(item => item.materialPath === fullMaterialPath);
      if (placed) {
        if (before.state.persistence.state !== 'saved' || before.state.persistence.pending) {
          throw Error('Das Arbeitsblatt liegt bereits auf dem Canvas. Prüfe den ausstehenden Speicherstand.');
        }
        await work('cancel').catch(() => {});
        return {...evidence, created: {worksheet: [placed.id]}, revision: before.state.revision, existing: true};
      }
      const operations = [{
        type: 'material', key: 'worksheet', path: installed[0].path,
        x: position?.x ?? (navigation ? Math.max(25, ...before.state.objects.map(item => item.x + item.width + 70)) : external ? 1115 : revision ? 570 : 25),
        y: position?.y ?? 120,
      }];
      const originalLabel = before.state.objects.find(item => item.type === 'text' && item.text === 'Wegwahl · Erstfassung');
      if (!navigation && revision && originalLabel) {
        operations.push({type: 'text', key: 'revised-heading', text: 'Wegwahl · Mit Satzhilfe', fontSize: 28, x: 570, y: 65});
      } else if (!navigation && !external && !revision) {
        operations.push({type: 'text', key: 'heading', text: 'Wegwahl · Erstfassung', fontSize: 28, x: 25, y: 65});
      }
      progress('Arbeitsblatt und Lösung geprüft und archiviert.');
      const applied = await editCanvas(lesson, {
        type: 'apply', expectedRevision: before.state.revision, operations,
        ...(navigation || external || revision ? {} : {viewport: {scrollX: 48, scrollY: 28, zoom: 0.62}}),
      }, signal, workId, session);
      try {
        const completed = await work('finish');
        if (!completed.persisted) throw Error('Arbeitsphase nicht bestätigt.');
        const after = await canvas('inspect', session);
        return {...evidence, created: applied.created, revision: after.state.revision};
      } catch {
        return {...evidence, created: applied.created, statusNote: 'Canvas gespeichert. Abschlussanzeige nicht bestätigt.'};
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
    materials: ['lesson'], open: ['lesson'], create: ['title', 'date', 'series', 'class', 'subject'],
    rename: ['lesson', 'path', 'name', 'previous-name'], link: ['lesson', 'link', 'title'],
    order: ['lesson', 'order'], refresh: [],
  };

  async function archiveCommand(action, options = {}) {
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
    if (action !== 'order') return await teaching(action, ...args);
    const folder = await mkdtemp(join(workspace, 'archive-order-'));
    try {
      const command = join(folder, 'order.json');
      await writeFile(command, JSON.stringify(options.order));
      return await teaching(action, ...args, '--file', command);
    } finally {
      await rm(folder, {recursive: true, force: true});
    }
  }

  async function locateMaterial(lesson, path, signal) {
    signal?.throwIfAborted();
    const listing = await archiveCommand('materials', {lesson});
    const material = listing.materials.find(entry => entry.path === path);
    if (!material) throw Error('Nutze einen Materialpfad aus der bestätigten Liste der Zielstunde.');
    const source = {lesson: listing.lesson.title, lessonId: listing.lesson.id, path: material.path, title: material.displayName ?? material.name};
    if (material.kind === 'link') return {source, material};
    const directory = await realpath(join(archive, listing.basis.archivePath));
    if (!directory.startsWith((await realpath(archive)) + sep)) throw Error('Materialbasis liegt außerhalb des Versuchsarchivs.');
    const location = resolve(directory, material.path);
    if (!location.startsWith(directory + sep) || await realpath(location) !== location) throw Error('Unerwarteter Materialpfad.');
    return {source, material, location};
  }

  async function copyMaterial(from, path, target, signal) {
    const {source, material, location} = await locateMaterial(from, path, signal);
    const {lesson} = await archiveCommand('resolve', {lesson: target});
    if (lesson.id === source.lessonId) throw Error('Das Material gehört bereits zur Zielstunde.');
    signal?.throwIfAborted();
    if (material.kind === 'interactive') {
      return await teaching('install-html', '--lesson', lesson.id, '--source-dir', location, '--mode', material.print ? 'worksheet' : 'digital');
    }
    if (material.kind === 'link') return await archiveCommand('link', {lesson: lesson.id, link: material.url, title: source.title});
    return await teaching('import', '--lesson', lesson.id, '--file', location);
  }

  async function readMaterial(lesson, path, signal, page = 1) {
    const {source, material, location} = await locateMaterial(lesson, path, signal);
    if (material.kind === 'link') return {source, text: material.url};
    const file = material.kind === 'interactive' ? resolve(location, material.entry) : location;
    if (file !== location && (!file.startsWith(location + sep) || await realpath(file) !== file)) throw Error('Ungültiger Paketeinstieg.');
    const metadata = await stat(file);
    if (!metadata.isFile()) throw Error('Material ist keine Datei.');
    if (material.kind === 'interactive') {
      if (metadata.size > 200_000) throw Error('Die HTML-Einstiegsseite überschreitet das Leselimit.');
      const text = (await readFile(file, 'utf8')).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
      return {source, view: "HTML preview only. Scripts and styles omitted. Use export_material for all files.", text: text.slice(0, 30_000), truncated: text.length > 30_000};
    }
    if (material.mimeType === 'application/pdf') {
      if (metadata.size > 20 * 1024 * 1024) throw Error('Die PDF überschreitet das Leselimit.');
      const {stdout} = await exec('pdftotext', ['-f', '1', '-l', '8', '-layout', file, '-'], {signal, timeout: 10_000});
      if (!Number.isSafeInteger(page) || page < 1 || page > 500) throw Error('Ungültige PDF-Seite.');
      const {stdout: png} = await exec('pdftoppm', ['-f', String(page), '-l', String(page), '-scale-to', '1400', '-singlefile', '-png', file],
        {signal, timeout: 12_000, encoding: 'buffer', maxBuffer: 8 * 1024 * 1024});
      if (!png.length) throw Error('Diese PDF-Seite konnte nicht gerendert werden.');
      return {source, text: stdout.slice(0, 30_000), textPageLimit: 8, page, truncated: stdout.length > 30_000,
        imageUrl: 'data:image/png;base64,' + png.toString('base64')};
    }
    if (/^image\/(?:png|jpeg|webp)$/.test(material.mimeType) && metadata.size <= 2 * 1024 * 1024) {
      return {source, imageUrl: 'data:' + material.mimeType + ';base64,' + (await readFile(file)).toString('base64')};
    }
    throw Error('Dieses Material kann auf dem Canvas verwendet werden. Die direkte Inhaltsansicht unterstützt HTML, PDF-Text, PNG, JPEG und WebP.');
  }

  async function importContextFile(lesson, file, signal) {
    const extension = {'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp'}[file.type];
    if (!extension) throw Error('Für die Materialübernahme wird ein Bild oder PDF benötigt.');
    const phase = await beginWork(signal, 'archive', lesson);
    let folder;
    try {
      folder = await mkdtemp(join(workspace, 'context-material-'));
      const safeName = file.name.replace(/\.[^.]+$/, '').replace(/[^\p{Letter}\p{Number} ._-]/gu, '_').slice(0, 100).trim();
      const path = join(folder, (safeName || 'Kontextdatei') + extension);
      await writeFile(path, Buffer.from(file.data, 'base64'), {flag: 'wx', mode: 0o600});
      signal.throwIfAborted();
      if ((await context()).id !== lesson) throw Error('Die Zielstunde wurde gewechselt.');
      const result = await teaching('import', '--lesson', lesson, '--file', path, '--work-id', phase.workId);
      const completed = await phase.work('finish');
      if (!result.verified || !completed.persisted) throw Error('Die Archivierung konnte nicht bestätigt werden. Prüfe den Bestand.');
      return result;
    } catch (error) {
      await phase.close(true);
      throw error;
    } finally {
      await phase.close();
      if (folder) await rm(folder, {recursive: true, force: true});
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

  async function editCanvas(lesson, command, signal, requestId = randomUUID(), expectedSession) {
    signal?.throwIfAborted();
    if (!['apply', 'clip'].includes(command?.type)) throw Error('Erwartet wird ein Canvas-Auftrag für Elemente oder einen Clip.');
    const session = await canvasSession(lesson);
    if (expectedSession && session !== expectedSession) throw Error('Die Lehreransicht wurde gewechselt.');
    const directory = await mkdtemp(join(workspace, 'canvas-'));
    try {
      const file = join(directory, 'command.json');
      await writeFile(file, JSON.stringify(command));
      await canvas('validate', null, '--file', file);
      signal?.throwIfAborted();
      let result;
      try {
        result = await canvas('apply', session, '--file', file, '--request-id', requestId);
      } catch (error) {
        const job = await canvas('job', session, '--request-id', requestId).catch(() => undefined);
        if (!job?.result?.persisted) throw Error('Canvas-Auftrag ' + requestId + ' in Sitzung ' + session + ': ' + (job?.result?.error || error.stdout?.trim() || error.message));
        result = job.result;
      }
      if (!result.persisted) throw Error('Tafelraum hat die Canvas-Speicherung nicht bestätigt.');
      return result;
    } finally {
      await rm(directory, {recursive: true, force: true});
    }
  }

  return {kit, seed: {previousID, targetID}, context, previousMaterial, authoringContext, beginWork, place,
    archiveCommand, readMaterial, copyMaterial, inspectCanvas, editCanvas, locateMaterial, importContextFile,
    async installDigitalPackage({lesson, directory, signal}) {
      signal.throwIfAborted();
      if ((await context()).id !== lesson) throw Error('Die aktive Stunde hat gewechselt.');
      const phase = await beginWork(signal, 'archive', lesson);
      try {
        signal.throwIfAborted();
        const result = await teaching('install-html', '--lesson', lesson, '--source-dir', directory, '--mode', 'digital', '--work-id', phase.workId);
        const done = await phase.work('finish');
        if (!done.persisted) throw Error('Material verarbeitet, Abschluss der Arbeitsphase nicht bestätigt. Prüfe den Bestand.');
        return result;
      } catch (error) {
        await phase.close(true);
        throw error;
      } finally {
        await phase.close();
      }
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
