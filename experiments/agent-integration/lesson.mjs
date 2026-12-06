import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join, posix, resolve, sep} from 'node:path';
import {promisify} from 'node:util';

const exec = promisify(execFile);
const priorTitle = 'Satzmuster für begründete Entscheidungen';
const currentTitle = 'Zwei Wege zur Bücherei';

export async function connectLessons({origin, archive, workspace}) {
  const response = await fetch(origin + '/api/agent-kit', {headers: {'X-Tafelraum-Agent': '1'}});
  if (!response.ok) throw Error('Das Agentenpaket der Vorschau fehlt.');
  const kit = await response.json();
  const status = await teaching('status');
  if (status.archiveRoot !== archive) throw Error('Unerwartetes Archiv.');
  const prior = await teaching('create', '--series', 'series-start', '--title', priorTitle, '--date', '2026-11-30');
  const current = await teaching('create', '--series', 'series-start', '--title', currentTitle, '--date', '2026-12-06');
  const previousID = prior.lesson.id;
  const targetID = current.lesson.id;

  const priorSource = join(workspace, 'satzmuster');
  await mkdir(priorSource, {recursive: true});
  await writeFile(join(priorSource, 'manifest.json'), JSON.stringify({
    format: 'tafelraum-interactive-html', schemaVersion: 1, id: 'satzmuster', title: priorTitle, entry: 'index.html',
  }));
  await writeFile(join(priorSource, 'index.html'), '<!doctype html><html lang="de"><meta charset="utf-8"><title>Satzmuster</title><p>Zuerst eine Beobachtung nennen. Dann mit „weil“ begründen.</p></html>');
  const priorImport = await teaching('install-html', '--lesson', previousID, '--source-dir', priorSource, '--mode', 'digital');
  if (!priorImport.persisted) throw Error('Das frühere Material ist nicht bestätigt.');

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
    if (open && active.ready && active.lessonId === 'lesson-start') {
      ({context: active} = await teaching('open', '--lesson', targetID));
    }
    const resolved = await teaching('resolve', '--lesson', active.lessonId);
    return {ready: active.ready && active.lessonId === targetID, title: resolved.lesson.title, id: active.lessonId};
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
    return {archive: 'synthetic-archive', active, canvasSessions: available.length, earlier: await previousMaterial()};
  }

  async function beginWork(signal) {
    signal?.throwIfAborted();
    const active = await context();
    if (!active.ready) throw Error('Öffne die Versuchsstunde und sende den Auftrag erneut.');
    const lesson = active.id;
    const sessions = (await canvas('sessions')).filter(session => session.lessonId === lesson);
    if (sessions.length !== 1) throw Error('Die Versuchsstunde braucht genau eine Lehreransicht.');
    const session = sessions[0].id;
    const workId = randomUUID();
    const work = (action) => teaching('work-' + action, '--lesson', lesson, '--work-id', workId);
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

  async function place({revision, external, authored, phase, signal, progress = () => {}}) {
    signal?.throwIfAborted();
    const order = phase ?? await beginWork(signal);
    const {lesson, session, workId, work} = order;
    try {
      const earlier = await previousMaterial();
      progress('Frühere Stunde gelesen: ' + earlier.lesson);
      const before = await canvas('inspect', session);
      const sources = external ?? authored ?? await prepareWorksheet(kit.root, workspace, earlier.reference, revision);
      const validations = await Promise.all(sources.map(source => run('check-interactive-material.mjs', '--source-dir', source, '--require-print')));
      const installed = [];
      for (const [index, source] of sources.entries()) {
        const validation = validations[index];
        signal?.throwIfAborted();
        const result = await teaching('install-html', '--lesson', lesson, '--source-dir', source, '--mode', 'worksheet', '--work-id', workId);
        const material = result.materials.find(item => item.kind === 'interactive' && item.path.endsWith('/' + validation.id));
        if (!result.persisted || !material) throw Error('Archivspeicherung nicht bestätigt.');
        installed.push({path: material.path, validation});
      }

      const evidence = {lesson, earlier, installed, persisted: true};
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
        x: external ? 1115 : revision ? 570 : 25, y: 120,
      }];
      const originalLabel = before.state.objects.find(item => item.type === 'text' && item.text === 'Wegwahl · Erstfassung');
      if (revision && originalLabel) {
        operations.push({type: 'text', key: 'revised-heading', text: 'Wegwahl · Mit Satzhilfe', fontSize: 28, x: 570, y: 65});
      } else if (!external && !revision) {
        operations.push({type: 'text', key: 'heading', text: 'Wegwahl · Erstfassung', fontSize: 28, x: 25, y: 65});
      }
      const command = join(workspace, workId + '.json');
      await writeFile(command, JSON.stringify({
        type: 'apply', expectedRevision: before.state.revision, operations,
        ...(external || revision ? {} : {viewport: {scrollX: 48, scrollY: 28, zoom: 0.62}}),
      }));
      await canvas('validate', null, '--file', command);
      progress('Arbeitsblatt und Lösung geprüft und archiviert.');
      signal?.throwIfAborted();
      let applied;
      try {
        applied = await canvas('apply', session, '--file', command, '--request-id', workId);
      } catch (error) {
        const job = await canvas('job', session, '--request-id', workId).catch(() => undefined);
        if (!job?.result?.persisted) throw error;
        applied = job.result;
      }
      if (!applied.persisted) throw Error('Canvas-Speicherung nicht bestätigt.');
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
      throw error;
    } finally {
      await order.close();
    }
  }

  return {kit, context, previousMaterial, authoringContext, beginWork, place};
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
