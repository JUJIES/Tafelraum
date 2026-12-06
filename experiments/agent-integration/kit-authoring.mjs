import {execFile} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {mkdir, readFile, realpath, writeFile} from 'node:fs/promises';
import {join, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {chromium} from '../../prototypes/surface-shell-a-b/node_modules/playwright/index.mjs';
import {printHost} from '../../scripts/worksheet-print-browser-host.mjs';

const exec = promisify(execFile);
const tool = (name, description, properties = {}) => ({
  name, description, inputSchema: {type: 'object', properties, required: Object.keys(properties), additionalProperties: false},
});
const textValue = {type: 'string'};

export const authoringTools = [
  tool('read_kit', 'Read verified text files from the exact Tafelraum kit. Use its paths and follow references as you would in a Codex archive chat.', {
    paths: {type: 'array', minItems: 1, maxItems: 6, items: textValue},
  }),
  tool('lesson_status', 'Report the archive, active lesson, teacher session and the earlier lesson material via the normal Tafelraum kit. Read only.'),
  tool('begin_worksheet', 'Start the normal Tafelraum work phase before preparing a requested worksheet for archive and canvas.'),
  tool('stage_worksheet', 'Save the full original authored HTML and CSS of the worksheet and matching solution. Run the existing Tafelraum checker and A4 printing. Returns the rendered pages for review, without changing the archive.', {
    title: textValue, solutionTitle: textValue, worksheetHtml: textValue, solutionHtml: textValue, css: textValue,
    revision: {type: 'boolean'},
    references: {type: 'array', minItems: 1, maxItems: 4, items: {
      type: 'object', properties: {path: textValue, adaptation: textValue}, required: ['path', 'adaptation'], additionalProperties: false,
    }},
  }),
  tool('place_worksheet', 'Install the most recently checked worksheet and solution through the existing Tafelraum archive installer, then place the worksheet only. Call after inspecting the rendered worksheet and solution and only if the user requested archive and placement.'),
];

export async function createKitAuthoring({kit, workspace, lessons}) {
  const root = await realpath(kit.root);
  const manifest = JSON.parse(await readFile(join(root, 'agent-kit.json'), 'utf8'));
  if (manifest.revision !== kit.revision) throw Error('Das Agent Kit passt nicht zur geöffneten Vorschau.');
  const inventory = new Map(manifest.files.map(file => [file.path, file]));
  const loaded = new Set();
  let current;
  let phase;
  let result;

  async function readKit(paths) {
    if (!Array.isArray(paths) || paths.length < 1 || paths.length > 6) throw Error('Wähle ein bis sechs Kit-Dateien.');
    let size = 0;
    const sections = [];
    for (const path of paths) {
      const file = inventory.get(path);
      if (!file || !/\.(?:md|html|css|json)$/i.test(path)) throw Error('Die Textdatei gehört nicht zur freigegebenen Auswahl: ' + path);
      size += file.bytes;
      if (size > 70_000) throw Error('Wähle kleinere Dateigruppen.');
      const source = await realpath(join(root, path));
      if (!source.startsWith(root + sep)) throw Error('Unerwarteter Kit-Pfad.');
      const bytes = await readFile(source);
      if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw Error('Die Kit-Datei wurde seit dem Start verändert.');
      loaded.add(path);
      sections.push('--- ' + path + ' ---\n' + bytes.toString('utf8'));
    }
    return [{type: 'inputText', text: sections.join('\n\n')}];
  }

  async function stage(args) {
    if (typeof args.revision !== 'boolean') throw Error('Die Arbeitsblattfassung ist nicht angegeben.');
    for (const [key, limit] of Object.entries({title: 100, solutionTitle: 100, worksheetHtml: 35_000, solutionHtml: 35_000, css: 25_000})) {
      if (typeof args[key] !== 'string' || !args[key].trim() || args[key].length > limit) throw Error('Fehlender oder zu langer Entwurf: ' + key);
    }
    const references = args.references;
    if (!Array.isArray(references) || references.length === 0 || references.length > 4 || references.some(item => (
      !loaded.has(item?.path) || !/^docs\/agent-references\/[^/]+\/(?:[^/]+\.(?:html|css))$/.test(item.path)
      || typeof item.adaptation !== 'string' || !item.adaptation.trim() || item.adaptation.length > 260
    ))) throw Error('Nenne mindestens eine tatsächlich geöffnete Paketdatei und beschreibe, was du für den Entwurf übernommen hast.');
    if (/<\s*(?:script|iframe|object|embed)\b|\son[a-z]+\s*=/i.test(args.worksheetHtml + args.solutionHtml)) {
      throw Error('Für diese Vorlage sind die nativen HTML-Felder der Tafelraum-Formularbrücke vorgesehen.');
    }

    const stem = 'live-kit-' + randomUUID();
    const assets = join(workspace, stem + '-proof');
    await mkdir(assets);
    const sources = [];
    const images = [];
    const browser = await chromium.launch();
    try {
      const printer = await printHost(browser);
      for (const [id, title, html] of [
        [stem, args.title, args.worksheetHtml], [stem + '-loesung', args.solutionTitle, args.solutionHtml],
      ]) {
        const path = join(workspace, id);
        await mkdir(path);
        const info = {
          format: 'tafelraum-interactive-html', schemaVersion: 1, id, title, entry: 'index.html',
          defaultViewport: {width: 794, height: 1123},
          print: {entry: 'index.html', page: 'A4', orientation: 'portrait', mode: 'template', layout: 'shared-pages'},
        };
        await Promise.all([
          writeFile(join(path, 'manifest.json'), JSON.stringify(info, null, 2)),
          writeFile(join(path, 'index.html'), html),
          writeFile(join(path, 'style.css'), args.css),
        ]);
        const checker = join(root, 'scripts/check-interactive-material.mjs');
        const env = {PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin'};
        await exec(kit.nodeBinary, [checker, '--source-dir', path, '--require-print'], {env, timeout: 15_000});
        const pdf = join(assets, id + '.pdf');
        await printer.mount(path, info);
        await printer.render(pdf);
        await exec(kit.nodeBinary, [checker, '--source-dir', path, '--require-print', '--print-pdf', pdf, '--pages', '1'], {env, timeout: 15_000});
        const print = join(assets, id + '-print');
        await exec('pdftoppm', ['-r', '90', '-singlefile', '-png', pdf, print], {env, timeout: 12_000});
        const screen = await browser.newPage({viewport: {width: 794, height: 1123}, javaScriptEnabled: false});
        await screen.route(/^https?:/, route => route.abort());
        await screen.goto(pathToFileURL(join(path, 'index.html')).href);
        if (sources.length === 0 && await screen.locator('textarea,input:not([type=hidden])').count() < 2) {
          throw Error('Das Arbeitsblatt braucht die zwei vorgesehenen, digital ausfüllbaren Antwortbereiche.');
        }
        const screenFile = join(assets, id + '-screen.png');
        await screen.screenshot({path: screenFile});
        await screen.close();
        for (const file of [screenFile, print + '.png']) {
          images.push({type: 'inputImage', imageUrl: 'data:image/png;base64,' + (await readFile(file)).toString('base64')});
        }
        sources.push(path);
      }
    } finally {
      await browser.close();
    }
    current = {sources, assets, references, revision: args.revision};
    return [{type: 'inputText', text: 'Beide Pakete haben den Kit-Checker und den A4-Druckcheck bestanden. Bilder in Reihenfolge: Arbeitsblatt Bildschirm und Druck, Lösung Bildschirm und Druck. Prüfe Lesefluss, Felder und die Lösung. Bei Bedarf neu entwerfen. Anschließend den bestätigten Entwurf archivieren und platzieren.'}, ...images];
  }

  return {
    async call(name, args, signal, progress) {
      switch (name) {
        case 'read_kit':
          return await readKit(args.paths);
        case 'lesson_status':
          return [{type: 'inputText', text: JSON.stringify(await lessons.authoringContext())}];
        case 'begin_worksheet':
          if (phase) throw Error('Eine Arbeitsphase ist bereits geöffnet.');
          current = undefined;
          phase = await lessons.beginWork(signal);
          progress('Arbeitsphase für die bestätigte Stunde gestartet.');
          return [{type: 'inputText', text: 'Die Tafelraum-Arbeitsphase ist offen.'}];
        case 'stage_worksheet':
          if (!phase) throw Error('Starte zuerst die Tafelraum-Arbeitsphase.');
          current = undefined;
          return await stage(args);
        case 'place_worksheet':
          if (!phase || !current) throw Error('Es liegt kein geprüfter Entwurf in der Arbeitsphase vor.');
          result = await lessons.place({authored: current.sources, phase, revision: current.revision, signal, progress});
          phase = undefined;
          return [{type: 'inputText', text: 'Archiv und Canvas bestätigt. Arbeitsblatt: ' + result.installed[0].path}];
        default:
          throw Error('Unbekanntes Werkzeug.');
      }
    },
    evidence() {
      return {filesRead: [...loaded], ...(current ? {references: current.references, proof: current.assets} : {}), applied: result};
    },
    async close() {
      if (phase) await phase.close(true);
      phase = undefined;
    },
  };
}
