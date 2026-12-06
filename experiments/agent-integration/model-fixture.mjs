// Fixed local test double for the Responses wire protocol. No inference.
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

export async function replyAsFixture(request, response, {authoring = false} = {}) {
  const body = await readJson(request, 13 * 1024 * 1024);
  const input = JSON.stringify(body.input ?? []);
  const user = body.input?.findLast(item => item.role === 'user' && JSON.stringify(item).includes('Auftrag:'));
  const prompt = user?.content?.findLast(item => item.text?.includes('Auftrag:'))?.text.split('\nAuftrag: ').at(-1) ?? '';
  const id = randomUUID();
  if (prompt === 'Prüfe die laufende Markdown-Antwort.') return streamExample(response, id);
  if (authoring && prompt === 'Speichere die angehängte Kontextdatei für diese Stunde.') {
    const received = user.content.map(item => /Kontextdatei .*? \(([a-f0-9]{64})\)/.exec(item.text ?? '')?.[1]).find(Boolean);
    const called = body.input.slice(body.input.lastIndexOf(user) + 1).some(item => item.type === 'function_call_output');
    const item = received && !called
      ? {type: 'function_call', call_id: id, name: 'lesson_context', arguments: JSON.stringify({action: 'save', id: received})}
      : {type: 'message', id, role: 'assistant', content: [{type: 'output_text', text: 'Kontextauftrag abgeschlossen.'}]};
    return reply(response, id, item);
  }
  const item = authoring ? authoringTurn(body, user, id) : basicTurn(body, user, prompt, id, input);
  reply(response, id, item);
}

function reply(response, id, item) {
  response.writeHead(200, {'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store'});
  for (const event of [
    {type: 'response.created', response: {id}},
    {type: 'response.output_item.done', item},
    {type: 'response.completed', response: {id, usage: {input_tokens: 0, output_tokens: 0, total_tokens: 0}}},
  ]) {
    response.write('data: ' + JSON.stringify(event) + '\n\n');
  }
  response.end();
}

async function streamExample(response, id) {
  const itemId = 'msg_' + id;
  const message = {type: 'message', id: itemId, role: 'assistant', content: []};
  const coordinates = {item_id: itemId, output_index: 0, content_index: 0};
  const chunks = ['## Laufender Vergleich\n\n', '| Blatt | Zweck |\n| --- | --- |\n| A | Üben |\n\n', '![Pixel](https://example.invalid/a.png)\n\n<script>alert(1)</script>'];
  response.writeHead(200, {'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store'});
  const event = data => response.write('data: ' + JSON.stringify(data) + '\n\n');
  event({type: 'response.created', response: {id}});
  event({type: 'response.output_item.added', output_index: 0, item: message});
  event({type: 'response.content_part.added', ...coordinates, part: {type: 'output_text', text: ''}});
  for (const delta of chunks) {
    if (response.destroyed) return;
    event({type: 'response.output_text.delta', ...coordinates, delta});
    await delay(1100);
  }
  if (response.destroyed) return;
  const text = chunks.join('');
  event({type: 'response.output_text.done', ...coordinates, text});
  event({type: 'response.output_item.done', output_index: 0, item: {...message, content: [{type: 'output_text', text}]}});
  event({type: 'response.completed', response: {id, usage: {input_tokens: 0, output_tokens: 0, total_tokens: 0}}});
  response.end();
}

function basicTurn(body, user, prompt, id, input) {
  const alreadyCalled = body.input?.slice(body.input.lastIndexOf(user) + 1)
    .some(item => item.type === 'function_call_output');
  const revision = /satzanfang|satzhilfe|überarbeite|ändere/i.test(prompt);
  const recognised = revision || /arbeitsblatt/i.test(prompt);
  const item = !alreadyCalled && recognised ? {
    type: 'function_call', call_id: id, name: 'prepare_worksheet',
    arguments: JSON.stringify({revision}),
  } : {
    type: 'message', id, role: 'assistant',
    content: [{type: 'output_text', text: alreadyCalled
      ? 'Der gespeicherte Stand ist im Lehrer-Canvas sichtbar. Die Lösung liegt im Materialarchiv.'
      : 'Für diese Vorschau kannst du das Arbeitsblatt anlegen oder einen Satzanfang für die Begründung ergänzen.'}],
  };
  const requiredSkills = [
    '# Unterricht organisieren',
    '# Unterricht und Materialien entwickeln',
    '# Local Tafelraum HTML',
    '# Tafelraum-Canvas vorbereiten',
  ];
  if (!requiredSkills.every(heading => input.includes(heading))) {
    throw Error('Kanonische Skilltexte fehlen im App-Server-Turn.');
  }
  if (recognised && !input.includes('Zuerst eine Beobachtung nennen')) {
    throw Error('Vorwissen aus dem synthetischen Material fehlt.');
  }
  return item;
}

function authoringTurn(body, user, id) {
  const turn = body.input.slice(body.input.lastIndexOf(user) + 1);
  const completed = turn.filter(item => item.type === 'function_call_output').length;
  const reference = 'docs/agent-references/transport-language-bridge-2/pages.html';
  const actions = [
    ['read_kit', {paths: ['README.md', 'AGENTS.md',
      ...['tafelraum-unterricht-organisieren', 'tafelraum-unterrichtsmaterial', 'tafelraum-interactive-html',
        'tafelraum-canvas-vorbereiten'].map(name => '.agents/skills/' + name + '/SKILL.md'),
    ]}],
    ['read_kit', {paths: ['docs/agent-references/README.md', 'docs/agent-references/LAYOUT.md',
      'docs/unterricht/00_ARBEITSWEISE_UNTERRICHT.md', reference, reference.replace('.html', '.css'),
    ]}],
    ['lesson_status', {}],
    ['begin_worksheet', {}],
    ['stage_worksheet', authoredDraft(reference)],
    ['place_worksheet', {}],
  ];
  if (completed > 0) {
    const output = JSON.stringify(turn.filter(item => item.type === 'function_call_output').at(-1).output);
    if (output.includes('Werkzeug fehlgeschlagen:')) {
      return {type: 'message', id, role: 'assistant', content: [{type: 'output_text', text: 'Die Testvorbereitung ist fehlgeschlagen.'}]};
    }
  }
  if (completed < actions.length) {
    const [name, args] = actions[completed];
    return {type: 'function_call', call_id: id, name, arguments: JSON.stringify(args)};
  }
  return {type: 'message', id, role: 'assistant', content: [{type: 'output_text', text: 'Referenztest archiviert und platziert.'}]};
}

function authoredDraft(path) {
  const title = 'Wege zur Stadtbücherei';
  const solutionTitle = title + ' – Musterlösung';
  const sheet = (name, first, second) => `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${name}</title>
<link rel="stylesheet" href="style.css"></head><body><main data-tafelraum-page>
<header><p>Deutsch · Begründete Entscheidungen</p><h1>${name}</h1></header>
<section class="facts"><p>Weg A: 790 m, 3 Querungen.</p><p>Weg B: 1010 m, 1 Querung.</p></section>
<section><h2>1. Beobachtung festhalten</h2><p>Vergleiche Länge und Querungen.</p>${first}</section>
<section><h2>2. Entscheidung begründen</h2><p>Empfiehl den Weg mit weniger Querungen und begründe mit „weil“.</p>${second}</section>
</main></body></html>`;
  return {
    title, solutionTitle, revision: false,
    references: [{path, adaptation: 'Zwei nummerierte Arbeitsschritte mit einer jeweils eigenen Schreibfläche.'}],
    worksheetHtml: sheet(title, '<textarea id="observation" name="observation" aria-label="Beobachtung"></textarea>', '<textarea id="reason" name="reason" aria-label="Begründung"></textarea>'),
    solutionHtml: sheet(solutionTitle, '<p class="answer">Weg A ist 220 m kürzer. Weg B hat zwei Querungen weniger.</p>', '<p class="answer">Ich empfehle Weg B, weil er eine Querung hat und Weg A drei.</p>'),
    css: `*{box-sizing:border-box}body{margin:0;color:#17333d;background:#fff;font:12pt/1.45 system-ui,sans-serif}
main{width:210mm;min-height:297mm;padding:15mm}header{border-bottom:2px solid #185c68;padding:0 0 4mm}
h1{font-size:24pt;margin:0}header p{margin:0;color:#185c68}h2{font-size:15pt;margin:0;color:#185c68}
.facts{display:grid;grid-template-columns:1fr 1fr;gap:4mm}.facts p{padding:3mm;border:1px solid #537d86}
section{margin-top:5mm}textarea,.answer{display:block;width:100%;height:44mm;margin:0;padding:4mm;border:1px solid #567880;background:white;color:#17333d;font:inherit;resize:none}
@page{size:A4 portrait;margin:15mm}@media print{main{width:180mm;min-height:0;padding:0}textarea{height:44mm!important}}`,
  };
}

export async function readJson(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw Error('Anfrage zu groß.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
