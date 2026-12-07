import assert from 'node:assert/strict';
import {previewConnection} from './preview-connection.mjs';
import {readFile, readdir} from 'node:fs/promises';
import {basename, join} from 'node:path';
import {resolveTeachingLesson, teachingCatalog} from '../../prototypes/surface-shell-a-b/teaching-agent-protocol.mjs';

let connection = {};
let conversationId;
const record = process.argv[2];
const followUpTitle = 'Datenwerkstatt · Messwerte begründen';
const starter = 'Ich denke, dass …, weil …';
const keepTogether = 'Messort und Temperatur gehören zusammen';
let address;
let model;
let step = 'Vorbereitung';

const recordedJson = async name => JSON.parse(await readFile(join(record, name), 'utf8'));
const turnFiles = async () => (await readdir(record)).filter(name => /^turn-\d+\.json$/.test(name));

async function request(route, {data, allowMissing = false} = {}) {
  const url = new URL(route, address);
  assert.equal(url.origin, address.origin, 'Vorschau- oder Archivroute liegt außerhalb der lokalen Vorschau.');
  let response;
  try {
    response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(route === 'turn' ? 365_000 : 15_000),
      ...(data ? {method: 'POST', headers: {...connection, 'Content-Type': 'application/json', Origin: address.origin},
        body: JSON.stringify(data)} : {headers: {'X-Tafelraum-Agent': '1'}}),
    });
  } catch (error) {
    throw Error('Verbindung zur Vorschau bei ' + route + ' fehlgeschlagen: ' + error.message, {cause: error});
  }
  if (allowMissing && response.status === 404) return null;
  if (!response.ok) {
    const failure = await response.text();
    throw Error('Vorschau oder Archiv meldet HTTP ' + response.status + ' bei ' + route + ': ' + failure.slice(0, 600));
  }
  return response;
}

async function json(route, options) {
  const response = await request(route, options);
  return response ? response.json() : null;
}

function readArchive() {
  return json('/api/archive');
}

function lessonRoute(id, resource) {
  return '/api/archive/lessons/' + encodeURIComponent(id) + '/' + resource;
}

const materials = async id => (await json(lessonRoute(id, 'materials'))).materials;
const board = (id, allowMissing = false) => json(lessonRoute(id, 'board'), {allowMissing});
const visible = snapshot => (snapshot?.elements ?? []).filter(element => !element.isDeleted);
const paths = listing => listing.map(item => item.path);

async function lessonChat() {
  const active = await json('lesson', {data: {}});
  assert.equal(active.ready, true, 'Genau eine bereite Lehreransicht im synthetischen Archiv ist erforderlich.');
  const state = await json('state?conversationId=' + encodeURIComponent(conversationId));
  assert.equal(state.conversationId, conversationId);
  assert.ok(Array.isArray(state.messages), 'Die Vorschau meldet kein Gespräch.');
  return {...active, messages: state.messages, revision: state.revision};
}

async function submit(lessonId, test, question, recall) {
  const before = new Set(await turnFiles());
  const chat = await lessonChat();
  assert.equal(chat.id, lessonId, 'Vor dem Senden ist eine andere Stunde aktiv.');
  const clientTurnId = crypto.randomUUID();
  const result = await json('turn', {data: {lessonId, test, text: question, conversationId, clientTurnId,
    ...(recall ? {recall, revision: chat.revision} : {})}});
  const added = (await turnFiles()).filter(name => !before.has(name));
  assert.equal(added.length, 1, 'Protokoll: Nach dem Auftrag muss genau ein neues Turn-Protokoll vorliegen.');
  const turn = await recordedJson(added[0]);
  assert.equal(turn.model, model, 'Protokoll: Das Turn-Modell weicht von der bestätigten Sitzung ab.');
  assert.ok(Array.isArray(turn.toolCalls), 'Protokoll: Werkzeugspur fehlt.');
  assert.equal(turn.conversationId, conversationId);
  assert.equal(result.conversationId, conversationId);
  assert.equal(result.turnId, clientTurnId);
  const saved = await json('state?conversationId=' + encodeURIComponent(conversationId));
  assert.equal(saved.messages.at(-1)?.turnId, clientTurnId);
  assert.equal(saved.messages.at(-1)?.question, question, 'Stundenchat: Der Auftrag fehlt im Startgespräch.');
  return turn;
}

function tool(turn, name, matches = () => true) {
  const calls = turn.toolCalls.filter(item => item.name === name);
  assert.ok(calls.some(item => item.ok === true && matches(item.args)),
    'Werkzeugspur: ' + name + (calls.length ? ' wurde nicht für das erwartete Ziel bestätigt.' : ' wurde nicht aufgerufen.'));
}

function archiveAction(turn, action) {
  tool(turn, 'archive_request', args => args.action === action);
}

async function packageSnapshot(id, material) {
  const info = await json(lessonRoute(id, 'materials/interactive/' + encodeURIComponent(material.id)));
  const files = Object.fromEntries(await Promise.all(info.files.map(async ({path, url}) => [
    path, Buffer.from(await (await request(url)).arrayBuffer()),
  ])));
  assert.ok(Object.hasOwn(files, info.entry), 'Archiv: Die Einstiegseite des Pakets fehlt.');
  return {info, files, html: files[info.entry].toString('utf8')};
}

function confirmedPair(turn, id, listing, previousPaths = []) {
  assert.equal(turn.applied?.persisted, true, 'Protokoll: Die Speicherung von Blatt und Lösung fehlt.');
  assert.equal(turn.applied.lesson, id, 'Protokoll: Das Material wurde einer anderen Stunde zugeordnet.');
  const added = listing.filter(item => !previousPaths.includes(item.path));
  const worksheet = added.find(item => /^interaktiv\/live-kit-[a-f0-9-]+$/.test(item.path));
  assert.ok(worksheet, 'Archiv: Neues Arbeitsblatt fehlt.');
  const solution = added.find(item => item.path === worksheet.path + '-loesung');
  assert.ok(solution && added.length === 2, 'Archiv: Erwartet wurden genau das neue Arbeitsblatt und seine Musterlösung.');
  assert.deepEqual(new Set(turn.applied.installed.map(item => item.path)), new Set(paths(added)),
    'Archiv: Bestätigter Auftrag und Materialliste stimmen nicht überein.');
  return {worksheet, solution};
}

function worksheetFrame(before, after, id, worksheet) {
  const previous = visible(before);
  const items = visible(after);
  const added = items.filter(item => !previous.some(old => old.id === item.id));
  assert.equal(added.length, 1, 'Canvas: Nur das Arbeitsblatt soll als neues Element erscheinen.');
  assert.equal(added[0].customData?.interactiveHtmlId, worksheet.id, 'Canvas: Das neue Element zeigt ein anderes Material.');
  assert.equal(added[0].customData?.sourceLessonId, id, 'Canvas: Das Arbeitsblatt verweist auf eine andere Stunde.');
  assert.deepEqual(items.filter(item => item.id !== added[0].id), previous, 'Canvas: Bestehende Elemente wurden verändert.');
  return added[0];
}

function checkRevision(before, after) {
  const taskTwo = [...before.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/giu)]
    .find(heading => /^Aufgabe\s+2\b/iu.test(heading[2].replace(/<[^>]+>/gu, '').replace(/&nbsp;/giu, ' ').trim()));
  assert.ok(taskTwo, 'Inhalt: Aufgabe 2 hat keine erkennbare Überschrift.');
  assert.ok(!before.includes(starter), 'Inhalt: Der Satzanfang stand bereits in der Erstfassung.');
  const offset = after.indexOf(starter);
  assert.ok(offset > taskTwo.index + taskTwo[0].length, 'Inhalt: Die Satzhilfe fehlt in Aufgabe 2.');
  assert.equal(after.indexOf(starter, offset + starter.length), -1, 'Inhalt: Der Satzanfang kommt mehrfach vor.');
  const left = after.slice(0, offset);
  const right = after.slice(offset + starter.length);
  assert.ok([left + right, left.trimEnd() + right, left + right.trimStart()].includes(before),
    'Inhalt: Das archivierte Arbeitsblatt enthält weitere Änderungen.');
}

async function run() {
  assert.ok(record, 'Aufruf: node experiments/agent-integration/check-natural.mjs RECORD');
  const preview = await recordedJson('preview.json');
  assert.equal(preview.mode, 'chatgpt-plan', 'Für diesen Abnahmetest ist eine integrierte ChatGPT-Plan-Vorschau erforderlich.');
  assert.equal(basename(preview.archive), 'synthetic-archive', 'Das Vorschauprotokoll nennt kein synthetisches Archiv.');
  address = new URL(preview.previewUrl);
  assert.ok(address.protocol === 'http:' && address.hostname === '127.0.0.1' && address.port
    && address.pathname === '/_agent-experiment/' && !address.username && !address.password,
  'Die Vorschauadresse muss auf den lokalen Versuch zeigen.');
  const session = await json('session');
  assert.ok(session.phase === 'connected' && !session.busy && session.model, 'Die Vorschau braucht eine freie, verbundene Testsitzung.');
  const plan = await recordedJson('plan-proof.json');
  assert.ok(plan.terminalEvent === 'response.completed' && plan.markerMatched && plan.model === session.model,
    'Der Modellnachweis passt nicht zur verbundenen Vorschau.');
  model = session.model;
  ({headers: connection, conversationId} = await previewConnection(address));
  assert.equal((await json('/api/archive/status')).archiveRoot, preview.archive, 'Die Vorschau nutzt ein anderes Archiv.');

  const initial = await lessonChat();
  assert.equal(initial.messages.length, 0, 'Der Ausgangsstundenchat muss leer sein.');
  const catalogue = await readArchive();
  const initialLesson = resolveTeachingLesson(catalogue, {lesson: initial.id});
  const notes = resolveTeachingLesson(catalogue, {lesson: 'Datenwerkstatt · Messnotizen'});
  assert.equal(initialLesson.seriesId, notes.seriesId, 'Öffne zum Start eine synthetische Stunde in der Reihe der Datenwerkstatt.');
  const initialLessons = teachingCatalog(catalogue).lessons;
  const lessonIds = initialLessons.map(item => item.id);
  assert.ok(!initialLessons.some(item => item.title === followUpTitle),
    'Die Anschlussstunde existiert bereits. Verwende ein frisches Versuchsarchiv.');
  const protocol = (await materials(notes.id)).find(item => (item.displayName ?? item.name) === 'Messprotokoll vom Schulhof');
  assert.ok(protocol, 'Das synthetische Messprotokoll fehlt.');
  const [initialMaterials, initialBoard, source] = await Promise.all([
    materials(initial.id), board(initial.id, true), packageSnapshot(notes.id, protocol),
  ]);
  const temperatures = [...source.html.matchAll(/\b(\d+)\s*°C/gu)].map(match => match[1]);
  assert.equal(temperatures.length, 3, 'Das synthetische Messprotokoll muss drei Temperaturen enthalten.');

  step = 'Kontext aus dem Messprotokoll';
  const context = await submit(initial.id, 'context',
    'Was wurde laut Schulhof-Messprotokoll wo gemessen? Für unsere Reihe gilt: ' + keepTogether + '.');
  assert.equal(context.conversationId, conversationId);
  tool(context, 'read_material', args => args.lesson === notes.id && args.path === protocol.path);
  assert.ok(context.sources?.some(source => source.lessonId === notes.id && source.path === protocol.path),
    'Quellen: Das Messprotokoll wird im Stundenchat nicht belegt.');
  for (const value of temperatures) {
    assert.match(context.text, new RegExp('\\b' + value + '\\b'), 'Inhalt: Ein Messwert fehlt in der Antwort.');
  }
  assert.deepEqual(await materials(initial.id), initialMaterials, 'Archiv: Die Kontextfrage hat Materialien verändert.');
  assert.deepEqual(await board(initial.id, true), initialBoard, 'Canvas: Die Kontextfrage hat den Canvas verändert.');

  step = 'Anschlussstunde anlegen';
  const creation = await submit(initial.id, 'archive', 'Leg in unserer Reihe „' + followUpTitle + '“ als Anschlussstunde an und öffne sie.');
  archiveAction(creation, 'create');
  archiveAction(creation, 'open');
  const updatedCatalogue = await readArchive();
  const followUp = resolveTeachingLesson(updatedCatalogue, {lesson: followUpTitle});
  assert.equal(followUp.seriesId, initialLesson.seriesId, 'Archiv: Die Anschlussstunde liegt in einer anderen Reihe.');
  assert.deepEqual(teachingCatalog(updatedCatalogue).lessons.map(item => item.id).filter(id => !lessonIds.includes(id)), [followUp.id],
    'Archiv: Die Anlage muss genau eine neue Stunde ergeben.');
  const opened = await lessonChat();
  assert.equal(opened.id, followUp.id, 'Stundenchat: Die neue Stunde wurde nicht geöffnet.');
  assert.deepEqual(opened.messages.map(message => message.turnId), [context.turnId, creation.turnId]);
  const [emptyMaterials, emptyBoard] = await Promise.all([materials(followUp.id), board(followUp.id, true)]);
  assert.deepEqual(emptyMaterials, [], 'Archiv: Die neue Stunde soll vor dem Arbeitsblatt leer sein.');
  assert.deepEqual(visible(emptyBoard), [], 'Canvas: Die neue Stunde soll vor dem Arbeitsblatt leer sein.');

  step = 'Arbeitsblatt aus dem ausgewählten Gesprächsbeitrag';
  const authored = await submit(followUp.id, 'worksheet',
    'Mach aus den vorhin besprochenen Messwerten ein A4-Blatt mit „Aufgabe 1“ und „Aufgabe 2“. In Aufgabe 2 sollen die Kinder begründen. Speichere Blatt und Lösung und leg nur das Blatt auf den Canvas.', [0]);
  assert.equal(authored.conversationId, context.conversationId);
  const beforeSort = await materials(followUp.id);
  const original = confirmedPair(authored, followUp.id, beforeSort);
  const withWorksheet = await board(followUp.id);
  const firstFrame = worksheetFrame(emptyBoard, withWorksheet, followUp.id, original.worksheet);
  const [originalSheet, originalSolution] = await Promise.all([
    packageSnapshot(followUp.id, original.worksheet), packageSnapshot(followUp.id, original.solution),
  ]);
  assert.equal(originalSheet.info.print?.page, 'A4', 'Archiv: Das Arbeitsblatt hat keinen A4-Druckvertrag.');
  for (const value of temperatures) {
    assert.match(originalSheet.html, new RegExp('\\b' + value + '\\b'), 'Inhalt: Ein Messwert wurde nicht ins Arbeitsblatt übernommen.');
  }

  step = 'Arbeitsblatt als Clip 1';
  const clipped = await submit(followUp.id, 'archive', 'Mach das Arbeitsblatt zu Clip 1.');
  tool(clipped, 'edit_canvas', args => args.lesson === followUp.id && JSON.parse(args.commandJson).type === 'clip');
  const withClip = await board(followUp.id);
  assert.ok(withClip.clips?.some(clip => clip.number === 1 && clip.kind === 'material' && clip.elementId === firstFrame.id),
    'Canvas: Clip 1 verweist nicht auf das Arbeitsblatt.');
  assert.deepEqual(visible(withClip), visible(withWorksheet), 'Canvas: Die Clip-Zuweisung hat Elemente verändert.');

  step = 'Materialien im Archiv umsortieren';
  const first = beforeSort[0].path === original.worksheet.path ? 'die Musterlösung' : 'das Arbeitsblatt';
  const reordered = await submit(followUp.id, 'archive', 'Setz ' + first + ' im Materialarchiv ganz nach oben.');
  archiveAction(reordered, 'order');
  const sorted = await materials(followUp.id);
  assert.deepEqual(paths(sorted), paths(beforeSort).reverse(), 'Archiv: Die gespeicherte Materialreihenfolge wurde nicht umgedreht.');
  assert.deepEqual(await board(followUp.id), withClip, 'Canvas: Die Archivsortierung hat den Canvas verändert.');

  step = 'Nur Aufgabe 2 revidieren';
  const revised = await submit(followUp.id, 'revision',
    'Ergänze nur in Aufgabe 2 „' + starter + '“. Speichere eine zweite Fassung und leg sie neben die erste.');
  tool(revised, 'revise_worksheet', args => args.sourceId === original.worksheet.path);
  const finalMaterials = await materials(followUp.id);
  const second = confirmedPair(revised, followUp.id, finalMaterials, paths(sorted));
  const finalBoard = await board(followUp.id);
  const secondFrame = worksheetFrame(withClip, finalBoard, followUp.id, second.worksheet);
  assert.ok((secondFrame.x >= firstFrame.x + firstFrame.width || firstFrame.x >= secondFrame.x + secondFrame.width)
    && secondFrame.y < firstFrame.y + firstFrame.height && firstFrame.y < secondFrame.y + secondFrame.height,
  'Canvas: Die beiden Fassungen stehen nicht nebeneinander.');
  assert.deepEqual(finalBoard.clips, withClip.clips, 'Canvas: Die Revision hat den bestehenden Clip verändert.');
  const [firstAgain, solutionAgain, revisedSheet, revisedSolution] = await Promise.all([
    packageSnapshot(followUp.id, original.worksheet), packageSnapshot(followUp.id, original.solution),
    packageSnapshot(followUp.id, second.worksheet), packageSnapshot(followUp.id, second.solution),
  ]);
  assert.deepEqual(firstAgain, originalSheet, 'Archiv: Dateien der ersten Arbeitsblattfassung wurden verändert.');
  assert.deepEqual(solutionAgain, originalSolution, 'Archiv: Dateien der ursprünglichen Lösung wurden verändert.');
  assert.equal(revisedSolution.html, originalSolution.html, 'Inhalt: Die Lösung wurde bei der Revision verändert.');
  checkRevision(originalSheet.html, revisedSheet.html);
  assert.deepEqual(paths(finalMaterials).filter(path => paths(sorted).includes(path)), paths(sorted),
    'Archiv: Die Revision hat die Reihenfolge der bestehenden Materialien verändert.');

  step = 'Tafel neu ordnen und Clip aktualisieren';
  const rearranged = await submit(followUp.id, 'archive',
    'Tausche die Plätze der beiden Arbeitsblätter. Zeig in Clip 1 jetzt beide Blätter zusammen.');
  tool(rearranged, 'edit_canvas', args => JSON.parse(args.commandJson).type === 'apply');
  tool(rearranged, 'edit_canvas', args => JSON.parse(args.commandJson).type === 'clip');
  const updated = await board(followUp.id);
  const items = visible(updated);
  assert.deepEqual(new Set(items.map(item => item.id)), new Set(visible(finalBoard).map(item => item.id)),
    'Canvas: Vorhandene Objekte wurden ersetzt oder dupliziert.');
  const [a, b] = [firstFrame, secondFrame].map(frame => items.find(item => item.id === frame.id));
  assert.ok((firstFrame.x < secondFrame.x) ? b.x + b.width <= a.x : a.x + a.width <= b.x,
    'Canvas: Die Arbeitsblätter haben ihre Plätze nicht getauscht.');
  const clip = updated.clips.find(item => item.number === 1);
  assert.ok(clip && [a, b].every(item => clip.x <= item.x && clip.y <= item.y &&
    clip.x + clip.width >= item.x + item.width && clip.y + clip.height >= item.y + item.height),
    'Canvas: Der aktualisierte Clip umfasst nicht beide Blätter.');

  console.log(JSON.stringify({model, initialLesson: initial.id, followUp: followUp.id, source: protocol.path,
    clip: 1, materialOrder: paths(sorted), original: original.worksheet.path, revised: second.worksheet.path}, null, 2));
}

try {
  await run();
} catch (error) {
  console.error(step + ' — ' + error.message);
  process.exitCode = 1;
}
