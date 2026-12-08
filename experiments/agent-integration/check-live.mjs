import assert from 'node:assert/strict';
import {previewConnection} from './preview-connection.mjs';
import {readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';

let connection = {};
const record = process.argv[2];
if (!record) throw Error('Pass the record directory of the running authoring preview.');
const preview = JSON.parse(await readFile(join(record, 'preview.json'), 'utf8'));
const address = new URL(preview.previewUrl);
assert.equal(address.hostname, '127.0.0.1');
assert.ok(['chatgpt-plan', 'authoring-fixture'].includes(preview.mode));
const live = preview.mode === 'chatgpt-plan';

async function call(action, data) {
  const response = await fetch(new URL(action, address), data ? {
    method: 'POST',
    headers: {...connection, 'Content-Type': 'application/json', Origin: address.origin},
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(365_000),
  } : {});
  const payload = await response.json();
  assert.ok(response.ok, payload.error ?? response.statusText);
  return payload;
}

if (live) {
  const plan = JSON.parse(await readFile(join(record, 'plan-proof.json'), 'utf8'));
  const session = await call('session');
  assert.equal(plan.terminalEvent, 'response.completed');
  assert.equal(plan.markerMatched, true);
  assert.equal(session.phase, 'connected');
  assert.equal(session.model, plan.model);
}
const {headers, conversationId} = await previewConnection(address, {fixture: !live});
connection = headers;
const lesson = await call('lesson', {});
assert.equal(lesson.ready, true, 'Keep one teacher view open for the synthetic lesson.');

await call('turn', {
  conversationId, clientTurnId: crypto.randomUUID(), lessonId: lesson.id,
  text: 'Bereite für die geöffnete synthetische Stunde in Klasse 6 ein hybrides A4-Arbeitsblatt „Wege zur Stadtbücherei“ mit separater Musterlösung vor. Lernziel: Angaben vergleichen und eine Empfehlung mit Belegen begründen. Weg A ist 790 m lang und hat drei Straßenquerungen. Weg B ist 1010 m lang und hat eine Querung. Aufgabe 1 lässt Länge und Querungen vergleichen. Aufgabe 2 fragt nach dem Weg mit weniger Querungen und einer Begründung mit „weil“ und beiden Zahlen. Beziehe die Entscheidung aus der früheren Stunde ein. Entwickle ein ausgearbeitetes, ruhiges Layout mit übersichtlicher Datengrundlage, gut erkennbaren Arbeitsschritten und genügend Platz für jeweils mehrere Sätze. Nutze tatsächlich die vier mitgelieferten Unterrichtsskills, den Ablauf für hybride Arbeitsblätter und selbst gewählte konkrete Musterpakete aus dem Kit. Prüfe Bildschirm und Druck, archiviere Blatt und Lösung und platziere nur das Blatt auf dem Canvas.',
});

const files = (await readdir(record)).filter(name => /^turn-\d+\.json$/.test(name))
  .sort((left, right) => parseInt(left.slice(5)) - parseInt(right.slice(5)));
assert.ok(files.length, 'The agent must produce a turn record.');
const turn = JSON.parse(await readFile(join(record, files.at(-1)), 'utf8'));
assert.equal(turn.applied?.persisted, true, turn.text);
const {filesRead, references, proof} = turn.authoring;
for (const path of ['README.md', 'AGENTS.md', 'docs/agent-references/README.md', 'docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md',
  ...['tafelraum-unterricht-organisieren', 'tafelraum-unterrichtsmaterial', 'tafelraum-interactive-html',
    'tafelraum-canvas-vorbereiten'].map(name => '.agents/skills/' + name + '/SKILL.md')]) {
  assert.ok(filesRead.includes(path), 'Canonical file not read: ' + path);
}
assert.ok(references.length && references.every(reference => filesRead.includes(reference.path) && reference.adaptation));
const proofs = await readdir(proof);
assert.equal(proofs.some(name => name.endsWith('.pdf')), false);
for (const suffix of ['-screen.png', '-print.png']) {
  assert.ok(proofs.some(name => name.endsWith('-loesung' + suffix)));
  assert.ok(proofs.some(name => name.endsWith(suffix) && !name.endsWith('-loesung' + suffix)));
}

const archive = new URL('/api/archive/lessons/' + lesson.id + '/', address);
const fetchArchive = async route => {
  const response = await fetch(new URL(route, archive));
  assert.ok(response.ok, 'Could not load persisted archive route ' + route);
  return response;
};
const materials = (await (await fetchArchive('materials')).json()).materials.map(item => item.path)
  .filter(path => /^interaktiv\/live-kit-[a-f0-9-]+(?:-loesung)?$/.test(path));
assert.equal(materials.length, 2, 'The worksheet and corresponding solution must be archived.');
const board = await (await fetchArchive('board')).json();
const frames = board.elements.filter(item => !item.isDeleted && item.customData?.interactiveHtmlId?.startsWith('live-kit-'));
assert.equal(frames.length, 1, 'Only the worksheet should be on the canvas.');
const html = await (await fetchArchive('materials/interactive/' + frames[0].customData.interactiveHtmlId + '/index.html')).text();
assert.match(html, /790/);
assert.match(html, /1[.\s]?010/);
assert.match(html, /weil/i);
console.log(JSON.stringify({referenceFiles: references, savedWorksheet: materials[0], savedSolution: materials[1], proof}, null, 2));
