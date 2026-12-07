import assert from 'node:assert/strict';
import {previewConnection} from './preview-connection.mjs';
import {readFile, readdir} from 'node:fs/promises';
import {basename, join} from 'node:path';
import {chromium} from '../../prototypes/surface-shell-a-b/node_modules/playwright/index.mjs';
import {resolveTeachingLesson} from '../../prototypes/surface-shell-a-b/teaching-agent-protocol.mjs';

let connection = {};
const record = process.argv[2];
if (!record) throw Error('Pass the record directory of the running ChatGPT plan preview.');
const readRecord = async name => JSON.parse(await readFile(join(record, name), 'utf8'));
const preview = await readRecord('preview.json');
const address = new URL(preview.previewUrl);
assert.equal(address.protocol, 'http:');
assert.equal(address.hostname, '127.0.0.1');
assert.equal(preview.mode, 'chatgpt-plan');
assert.equal(basename(preview.archive), 'synthetic-archive');

async function request(route, data) {
  const url = new URL(route, address);
  assert.equal(url.origin, address.origin);
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(data ? 365_000 : 15_000),
    ...(data ? {
      method: 'POST',
      headers: {...connection, 'Content-Type': 'application/json', Origin: address.origin},
      body: JSON.stringify(data),
    } : {}),
  });
  assert.ok(response.ok, route + ': ' + (response.ok ? response.statusText : await response.text()));
  return response;
}
const json = async (route, data) => (await request(route, data)).json();
const recordedTurns = async () => (await readdir(record)).filter(name => /^turn-\d+\.json$/.test(name));

async function submit(test, text, recall) {
  const before = new Set(await recordedTurns());
  const {id: lessonId} = await json('lesson', {});
  const state = await fetch(new URL('state?conversationId=' + encodeURIComponent(conversationId), address),
    {headers: {'X-Tafelraum-Agent': '1'}, redirect: 'error'}).then(r => r.json());
  assert.equal(state.conversationId, conversationId);
  const clientTurnId = crypto.randomUUID();
  const response = await json('turn', {text, test, conversationId, clientTurnId, lessonId,
    ...(recall ? {recall, revision: state.revision} : {})});
  assert.equal(response.conversationId, conversationId);
  assert.equal(response.turnId, clientTurnId);
  const added = (await recordedTurns()).filter(name => !before.has(name));
  assert.equal(added.length, 1, 'Expected one new turn record. ' + response.text);
  const turn = await readRecord(added[0]);
  assert.equal(turn.model, model);
  assert.ok(Array.isArray(turn.toolCalls) && turn.toolCalls.every(call =>
    typeof call.name === 'string' && call.args !== null && typeof call.args === 'object'
    && !Array.isArray(call.args) && typeof call.ok === 'boolean'), 'Invalid studio tool trace.');
  return turn;
}

function usedTool(turn, name, matches = () => true) {
  assert.ok(turn.toolCalls.some(call => call.name === name && call.ok && matches(call.args)),
    'Expected a successful ' + name + ' call for this assignment.');
}

const model = 'gpt-6.2-sol';
if (process.argv.includes('--wait-for-login')) {
  const deadline = Date.now() + 30 * 60_000;
  while ((await json('session')).phase !== 'connected') {
    assert.ok(Date.now() < deadline, 'Login wait expired.');
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
}
assert.equal((await recordedTurns()).length, 0, 'Use a fresh test profile.');
const plan = await readRecord('plan-proof.json');
assert.equal(plan.terminalEvent, 'response.completed');
assert.equal(plan.markerMatched, true);
assert.equal(plan.model, model);
const session = await json('session');
assert.equal(session.phase, 'connected');
assert.equal(session.model, model);
const {headers, conversationId} = await previewConnection(address);
connection = headers;
assert.equal((await json('/api/archive/status')).archiveRoot, preview.archive);

let initial;
for (let attempt = 0; attempt < 30; attempt++) {
  const {sessions} = await (await fetch(new URL('/api/canvas-agent/sessions', address), {
    headers: {'X-Tafelraum-Agent': '1'}, redirect: 'error',
  })).json();
  if (sessions.length === 1 && !(await json('session')).busy) {
    initial = await json('lesson', {});
    if (initial.ready) break;
  }
  await new Promise(resolve => setTimeout(resolve, 1000));
}
assert.equal(initial?.ready, true, 'Keep one teacher view open for the synthetic archive.');
assert.equal((await recordedTurns()).length, 0, 'An interactive request already used this profile.');
const catalogue = await json('/api/archive');
const notes = resolveTeachingLesson(catalogue, {lesson: 'Datenwerkstatt · Messnotizen'});
const evaluation = resolveTeachingLesson(catalogue, {lesson: 'Datenwerkstatt · Aus Messwerten lernen'});
assert.notEqual(initial.id, evaluation.id, 'Start with a different lesson open to test navigation.');

const archiveRoute = (lesson, route) => '/api/archive/lessons/' + encodeURIComponent(lesson.id) + '/' + route;
const listMaterials = async lesson => (await json(archiveRoute(lesson, 'materials'))).materials;
const board = lesson => json(archiveRoute(lesson, 'board'));
const elements = snapshot => snapshot.elements.filter(element => !element.isDeleted);
const materialTitle = (material, title) => (material.displayName ?? material.name) === title;

async function readPackage(lesson, material) {
  const metadata = await json(archiveRoute(lesson, 'materials/interactive/' + encodeURIComponent(material.id)));
  const files = Object.fromEntries(await Promise.all(metadata.files.map(async ({path, url}) => [
    path, Buffer.from(await (await request(url)).arrayBuffer()),
  ])));
  assert.ok(Object.hasOwn(files, metadata.entry), 'Archived package entry missing.');
  return {metadata, files, html: files[metadata.entry].toString('utf8')};
}

const protocol = (await listMaterials(notes)).find(item => materialTitle(item, 'Messprotokoll vom Schulhof'));
const card = (await listMaterials(evaluation)).find(item => materialTitle(item, 'Karte für die gemeinsame Auswertung'));
assert.ok(protocol && card, 'Synthetic archive materials are missing.');
const values = [18, 21, 29];
const source = await readPackage(notes, protocol);
for (const value of values) assert.match(source.html, new RegExp('\\b' + value + '\\s*°C'));

const agreement = await submit('context', 'Für unsere Reihe vereinbaren wir das Abschlussritual „Blauer Kompass“. Merk dir das für die weiteren Stunden und bestätige kurz. Ändere nichts am Material oder der Tafel.');
assert.equal(agreement.conversationId, conversationId);
const canvasTurn = await submit('archive', 'Suche im Unterrichtsarchiv nach der Datenwerkstatt. Lies das Messprotokoll und öffne die Stunde, in der die Messwerte ausgewertet werden. Platziere dort die vorhandene Auswertungskarte und setze darüber eine native Überschrift mit allen drei gemessenen Temperaturen. Richte Clip 1 so ein, dass die Überschrift und die Karte gemeinsam darin zu sehen sind.');

usedTool(canvasTurn, 'archive_request', args => args.action === 'find');
usedTool(canvasTurn, 'read_material', args => args.lesson === notes.id && args.path === protocol.path);
usedTool(canvasTurn, 'archive_request', args => {
  if (args.action !== 'open') return false;
  const {lesson} = JSON.parse(args.optionsJson);
  return lesson === evaluation.id || lesson === evaluation.title;
});
for (const type of ['apply', 'clip']) {
  usedTool(canvasTurn, 'edit_canvas', args => args.lesson === evaluation.id && JSON.parse(args.commandJson).type === type);
}
assert.equal((await json('lesson', {})).id, evaluation.id);
const prepared = await board(evaluation);
const cardOnBoard = elements(prepared).find(element =>
  element.customData?.interactiveHtmlId === card.id && element.customData?.sourceLessonId === evaluation.id);
const heading = elements(prepared).find(element => element.type === 'text'
  && values.every(value => new RegExp('\\b' + value + '\\b').test(element.originalText ?? element.text)));
assert.ok(cardOnBoard && heading, 'The archived board needs the existing evaluation card and a native heading containing the measured values.');
assert.match(heading.originalText ?? heading.text, /°\s*C/);
assert.ok(heading.y + heading.height <= cardOnBoard.y, 'The heading must be above the evaluation card.');
const clip = prepared.clips.find(item => item.number === 1);
assert.ok(clip && [clip.x, clip.y, clip.width, clip.height].every(Number.isFinite), 'Clip 1 must be an area on the archived board.');
for (const item of [heading, cardOnBoard]) {
  assert.ok(clip.x <= item.x && clip.y <= item.y
    && clip.x + clip.width >= item.x + item.width && clip.y + clip.height >= item.y + item.height,
  'Clip 1 must contain the entire heading and evaluation card.');
}

const liveKit = /^interaktiv\/live-kit-[a-f0-9-]+(?:-loesung)?$/;
async function installedPair(turn, before) {
  assert.equal(turn.applied?.persisted, true, turn.text);
  assert.equal(turn.applied.lesson, evaluation.id);
  const listed = await listMaterials(evaluation);
  const saved = listed.filter(item => !before.some(old => old.path === item.path));
  assert.ok(saved.length === 2 && saved.every(item => liveKit.test(item.path)),
    'Only the new live-kit worksheet and solution may be added to the archive.');
  const worksheet = saved.find(item => !item.path.endsWith('-loesung'));
  assert.ok(worksheet, 'A new worksheet must be in the archive.');
  const solution = saved.find(item => item.path === worksheet.path + '-loesung');
  assert.ok(solution, 'The worksheet must have its matching archived solution.');
  assert.deepEqual(new Set(turn.applied.installed.map(item => item.path)), new Set(saved.map(item => item.path)));
  const [worksheetPackage, solutionPackage] = await Promise.all([worksheet, solution].map(item => readPackage(evaluation, item)));
  return {listed, worksheet, solution, worksheetPackage, solutionPackage};
}

function addedWorksheet(before, after, worksheet) {
  const previous = elements(before);
  const current = elements(after);
  const added = current.filter(item => !previous.some(old => old.id === item.id));
  assert.equal(added.length, 1, 'Only the worksheet may be added to the canvas.');
  assert.equal(added[0].customData?.interactiveHtmlId, worksheet.id);
  assert.equal(added[0].customData?.sourceLessonId, evaluation.id);
  assert.deepEqual(current.filter(item => item.id !== added[0].id), previous, 'Existing canvas elements changed.');
  assert.deepEqual(after.clips, before.clips);
  return added[0];
}

async function checkProof(turn) {
  const proof = turn.authoring?.proof;
  assert.ok(proof, 'Screen and print proof is required for the worksheet and solution.');
  const files = await readdir(proof);
  assert.equal(files.filter(name => name.endsWith('.pdf')).length, 2);
  assert.equal(files.filter(name => name.endsWith('.png')).length, 4);
}

const recall = await submit('context', 'Welches Abschlussritual hatten wir am Anfang des Gesprächs vereinbart? Ändere dabei nichts.', [0]);
assert.equal(recall.conversationId, agreement.conversationId);
assert.match(recall.text, /Blauer Kompass/iu);
assert.deepEqual(elements(await board(evaluation)), elements(prepared));

const beforeAuthoring = await listMaterials(evaluation);
const authoringTurn = await submit('worksheet', 'Erstelle für die jetzt geöffnete Stunde ein neues, digital ausfüllbares A4-Arbeitsblatt zu einem eigenen, frei gewählten Thema. Es soll auf genau eine Seite passen und zwei Aufgaben mit den Überschriften „Aufgabe 1“ und „Aufgabe 2“ enthalten. Lass in Aufgabe 2 eine Antwort begründen. Nutze konkrete Layoutreferenzen aus dem Tafelraum-Kit und erstelle eine separate Musterlösung für beide Aufgaben. Archiviere Blatt und Lösung in der Stunde und platziere nur das Arbeitsblatt auf dem Canvas.');

usedTool(authoringTurn, 'stage_worksheet');
usedTool(authoringTurn, 'place_worksheet');
assert.ok(authoringTurn.authoring, 'No worksheet authoring evidence was recorded.');
const {filesRead, references} = authoringTurn.authoring;
for (const path of ['README.md', 'AGENTS.md', 'docs/agent-references/README.md', 'docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md',
  ...['tafelraum-unterricht-organisieren', 'tafelraum-unterrichtsmaterial', 'tafelraum-interactive-html',
    'tafelraum-canvas-vorbereiten'].map(name => '.agents/skills/' + name + '/SKILL.md')]) {
  assert.ok(filesRead.includes(path), 'Canonical file not read: ' + path);
}
assert.ok(references.length, 'At least one concrete kit reference is required.');
for (const {path, adaptation} of references) {
  assert.match(path, /^docs\/agent-references\/[^/]+\/[^/]+\.(?:html|css)$/);
  assert.ok(adaptation.trim() && filesRead.includes(path), 'Missing reference read or adaptation: ' + path);
  usedTool(authoringTurn, 'read_kit', args => args.paths.includes(path));
}
await checkProof(authoringTurn);
const original = await installedPair(authoringTurn, beforeAuthoring);
const withOriginal = await board(evaluation);
const originalFrame = addedWorksheet(prepared, withOriginal, original.worksheet);

const starter = 'Ich denke, dass …, weil …';
const revisionTurn = await submit('revision', 'Ergänze beim gerade erstellten Arbeitsblatt ausschließlich in Aufgabe 2 den Satzanfang „' + starter + '“ als Hilfe. Speichere das Blatt als zweite Fassung und platziere sie rechts oder links neben der Erstfassung. Lass die Erstfassung und alles Übrige unverändert.');
usedTool(revisionTurn, 'read_worksheet_source');
usedTool(revisionTurn, 'revise_worksheet', args => args.sourceId === original.worksheet.path
  && args.edits.length === 1 && args.edits[0].target === 'worksheet' && args.edits[0].replace.includes(starter));
usedTool(revisionTurn, 'place_worksheet');
await checkProof(revisionTurn);
const revision = await installedPair(revisionTurn, original.listed);
const withRevision = await board(evaluation);
const revisedFrame = addedWorksheet(withOriginal, withRevision, revision.worksheet);
assert.ok((revisedFrame.x >= originalFrame.x + originalFrame.width || originalFrame.x >= revisedFrame.x + revisedFrame.width)
  && revisedFrame.y < originalFrame.y + originalFrame.height && originalFrame.y < revisedFrame.y + revisedFrame.height,
'The two worksheet frames must be side by side.');

const originalAfterRevision = await Promise.all([original.worksheet, original.solution].map(item => readPackage(evaluation, item)));
assert.deepEqual(originalAfterRevision, [original.worksheetPackage, original.solutionPackage],
  'The original worksheet or solution changed in the archive.');
assert.equal(revision.solutionPackage.html, original.solutionPackage.html, 'The revision changed the solution text.');
const supportingFiles = ({metadata, files}) => Object.fromEntries(Object.entries(files)
  .filter(([path]) => path !== metadata.entry && path !== 'manifest.json'));
assert.deepEqual(supportingFiles(revision.worksheetPackage), supportingFiles(original.worksheetPackage),
  'The revision changed worksheet resources outside the HTML entry.');

const browser = await chromium.launch();
try {
  const page = await browser.newPage({javaScriptEnabled: false});
  await page.route('**/*', route => route.abort());
  async function worksheetContent(packageData) {
    await page.setContent(packageData.html, {waitUntil: 'domcontentloaded'});
    assert.equal(packageData.metadata.print?.page, 'A4');
    const sheet = page.locator('[data-tafelraum-page]');
    assert.equal(await sheet.count(), 1);
    for (const number of [1, 2]) {
      assert.equal(await sheet.getByRole('heading', {name: 'Aufgabe ' + number, exact: true}).count(), 1);
    }
    assert.ok(await sheet.locator('textarea, input:not([type=hidden])').count() >= 2);
    const normalized = (await sheet.innerText()).replace(/\s+/gu, ' ').trim();
    return normalized;
  }

  const originalText = await worksheetContent(original.worksheetPackage);
  const revisedText = await worksheetContent(revision.worksheetPackage);
  assert.ok(!originalText.includes(starter));
  assert.equal(revisedText.split(starter).length, 2, 'The exact sentence starter must be present once.');
  assert.ok(revisedText.indexOf(starter) > revisedText.search(/\bAufgabe\s+2\b/iu), 'The help must appear after the task 2 heading.');
  assert.equal(revisedText.replace(starter, '').replace(/\s+/gu, ' ').trim(), originalText,
    'The worksheet text outside the sentence starter changed.');
} finally {
  await browser.close();
}

console.log(JSON.stringify({
  model, lesson: evaluation.id, clip: clip.number, source: {lesson: notes.id, material: protocol.path}, references,
  original: {worksheet: original.worksheet.path, solution: original.solution.path, proof: authoringTurn.authoring.proof},
  revision: {worksheet: revision.worksheet.path, solution: revision.solution.path, proof: revisionTurn.authoring.proof},
}, null, 2));
