import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {connectLessons} from './lesson.mjs';

const record = process.argv[2];
if (!record) throw Error('Pass the record directory of the running ChatGPT preview.');
const preview = JSON.parse(await readFile(join(record, 'preview.json'), 'utf8'));
const plan = JSON.parse(await readFile(join(record, 'plan-proof.json'), 'utf8'));
const address = new URL(preview.previewUrl);
assert.equal(address.hostname, '127.0.0.1');
assert.equal(preview.mode, 'chatgpt-plan');
assert.equal(plan.terminalEvent, 'response.completed');
assert.equal(plan.markerMatched, true);

async function call(action, data) {
  const response = await fetch(new URL(action, address), data ? {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: address.origin},
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(135_000),
  } : {});
  const payload = await response.json();
  assert.ok(response.ok, payload.error ?? response.statusText);
  return payload;
}

const session = await call('session');
assert.equal(session.phase, 'connected');
assert.equal(session.model, plan.model);
const lesson = await call('lesson', {});
assert.equal(lesson.ready, true, 'Keep one teacher view open for the synthetic lesson.');

const first = await call('turn', {
  text: 'Welche frühere synthetische Stunde gehört zu diesem Auftrag und welches Satzmuster steht in ihrem Material? Antworte kurz. Erstelle oder platziere nichts.',
});
assert.match(first.text, /Satzmuster für begründete Entscheidungen/i);
assert.match(first.text, /weil/i);
console.log('Live-Kontext aus dem früheren Archivmaterial bestätigt.');

const stem = 'Wege zur Stadtbücherei';
const initial = 'Erstelle, archiviere und platziere ein Arbeitsblatt „' + stem + '“ mit Lösung. Weg A ist 790 m lang und hat drei Querungen. Weg B ist 1010 m lang und hat eine Querung. Aufgabe 1 vergleicht Länge und Querungen. Aufgabe 2 empfiehlt den Weg mit weniger Querungen und begründet mit „weil“ und beiden Querungszahlen. Lege nur das Arbeitsblatt auf den Canvas.';
const revised = 'Überarbeite Aufgabe 2 des gerade angelegten Arbeitsblatts als zusätzliche Version „' + stem + ' mit Satzhilfe“. Lass Wegdaten und Aufgabe 1 gleich. Ergänze den Satzanfang „Ich empfehle Weg …, weil …“, passe die Lösung an und platziere die neue Fassung. Verwende revision=true.';
if (process.argv.includes('--draft-handoff')) {
  // A local handoff can finish a genuine model test started before a renderer fix.
  const lessons = await connectLessons({
    origin: preview.teacherOrigin, archive: preview.archive, workspace: join(dirname(preview.archive), 'workspace'),
  });
  const fields = ['title', 'sourceText', 'firstPrompt', 'secondPrompt', 'firstAnswer', 'secondAnswer'];
  for (const [revision, text] of [[false, initial], [true, revised]]) {
    const turn = await call('turn', {
      text: text + ' Gib für die lokale Übernahme ausschließlich ein JSON-Objekt mit sechs Textfeldern aus: '
        + fields.join(', ') + '. Rufe kein Werkzeug auf. Das Archivieren und Platzieren übernimmt im nächsten Schritt der Host.',
    });
    const json = turn.text.match(/\{[\s\S]*\}/)?.[0];
    assert.ok(json, 'The live model returned no worksheet JSON.');
    const draft = JSON.parse(json);
    for (const name of fields) {
      assert.ok(typeof draft[name] === 'string' && draft[name].trim() && draft[name].length <= (name === 'title' ? 100 : 600), name);
    }
    const evidence = await lessons.place({revision, draft});
    assert.equal(evidence.persisted, true);
  }
  console.log('Die Live-Entwürfe wurden über die lokale Übergabe importiert.');
} else {
  assert.match((await call('turn', {text: initial})).text, /geprüft und archiviert/);
  assert.match((await call('turn', {text: revised})).text, /geprüft und archiviert/);
}

const archive = new URL('/api/archive/lessons/' + lesson.id + '/', address);
const fetchArchive = async route => {
  const response = await fetch(new URL(route, archive));
  assert.ok(response.ok, 'Could not load persisted archive route ' + route);
  return response;
};
const materials = (await (await fetchArchive('materials')).json()).materials.map(item => item.path)
  .filter(path => /^interaktiv\/live-wege-[a-f0-9-]+(?:-loesung)?$/.test(path));
assert.equal(materials.length, 4, 'Two worksheet/solution pairs must be archived.');
const board = await (await fetchArchive('board')).json();
const frames = board.elements.filter(item => !item.isDeleted && item.customData?.interactiveHtmlId?.startsWith('live-wege-'));
assert.equal(frames.length, 2, 'The saved board must contain both worksheets only.');
const readWorksheet = async id => (await fetchArchive('materials/interactive/' + id + '/index.html')).text();
const html = await Promise.all(frames.map(item => readWorksheet(item.customData.interactiveHtmlId)));
for (const sheet of html) {
  assert.match(sheet, /790/);
  assert.match(sheet, /1[.\s]?010/);
  assert.match(sheet, /weil/i);
}
assert.equal(html.filter(sheet => /Ich empfehle Weg/.test(sheet)).length, 1, 'Only the revision should contain the new sentence starter.');
console.log('ChatGPT-Abo, Live-Erstellung, gezielte Revision und bestätigter Archiv- und Canvasstand geprüft.');
