// Synthetic lesson and placement example for the offline development harness.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const priorTitle = 'Satzmuster für begründete Entscheidungen';
const currentTitle = 'Zwei Wege zur Bücherei';

export async function seedLessons({teaching, workspace, navigation}) {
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
  return {previousID, targetID};
}

export async function previousMaterial(previousID, archiveCommand, readMaterial) {
  const listing = await archiveCommand('materials', {lesson: previousID});
  const material = listing.materials.find(item => item.kind === 'interactive' && item.path.endsWith('/satzmuster'));
  if (!material) throw Error('Früheres Material fehlt.');
  const {source, text} = await readMaterial(previousID, material.path);
  const reference = /<p>([^<]+)<\/p>/.exec(text)?.[1];
  if (!reference) throw Error('Satzmuster fehlt.');
  return {lesson: source.lesson, material: source.path, reference};
}

export async function prepareWorksheet(kitRoot, workspace, reference, revision) {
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

const skills = [
  'tafelraum-unterricht-organisieren', 'tafelraum-unterrichtsmaterial',
  'tafelraum-interactive-html', 'tafelraum-canvas-vorbereiten',
];

export async function basicWorksheet(kit) {
  const paths = ['README.md', ...skills.map(name => join('.agents', 'skills', name, 'SKILL.md'))];
  const instructions = await Promise.all(paths.map(file => readFile(join(kit.root, file), 'utf8')));
  const tool = {
    name: 'prepare_worksheet',
    description: 'Validate, archive and place the synthetic library worksheet, or create its additive revision.',
    inputSchema: {type: 'object', properties: {revision: {type: 'boolean'}}, required: ['revision'], additionalProperties: false},
  };
  return {
    tools: [tool],
    instructions: ['Tafelraum Agent Kit:', ...instructions].join('\n'),
    accepts: params => params.tool === tool.name && typeof params.arguments?.revision === 'boolean',
    async call(place, args, signal) {
      const applied = await place(args.revision, signal);
      return {applied, contentItems: [{type: 'inputText', text: 'Archiv und Canvas bestätigt. Frühere Stunde: ' + applied.earlier.lesson}]};
    },
  };
}
