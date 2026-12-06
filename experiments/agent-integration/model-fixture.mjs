// Fixed local test double for the Responses wire protocol. No inference.
import {randomUUID} from 'node:crypto';

export async function replyAsFixture(request, response) {
  const body = await readJson(request, 2 * 1024 * 1024);
  const input = JSON.stringify(body.input ?? []);
  const user = body.input?.findLast(item => item.role === 'user' && JSON.stringify(item).includes('Auftrag:'));
  const prompt = user?.content?.findLast(item => item.text?.includes('Auftrag:'))?.text.split('\nAuftrag: ').at(-1) ?? '';
  const alreadyCalled = body.input?.slice(body.input.lastIndexOf(user) + 1)
    .some(item => item.type === 'function_call_output');
  const revision = /satzanfang|satzhilfe|überarbeite|ändere/i.test(prompt);
  const recognised = revision || /arbeitsblatt/i.test(prompt);
  const id = randomUUID();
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
