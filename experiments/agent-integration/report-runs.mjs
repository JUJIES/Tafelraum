import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const record = process.argv[2];
if (!record) throw Error('Gib den Profilordner der Vorschau an.');
const lines = await readFile(join(record, 'runs.jsonl'), 'utf8');
console.table(lines.trim().split('\n').filter(Boolean).map(line => {
  const {test, model, durationMs, tools, tokens, nativeItems, outcome} = JSON.parse(line);
  const usage = model === 'fixture' ? null : tokens;
  const slowest = tools.reduce((a, b) => !a || b.durationMs > a.durationMs ? b : a, null);
  return {
    Test: test, Modell: model, Status: outcome, Sekunden: durationMs / 1000,
    Tafelraum: tools.length, Shell: nativeItems?.filter(i => i.type === 'commandExecution').length ?? '–',
    Browseraktionen: tools.reduce((n, t) => n + (t.browser?.actions.length ?? 0), 0), Fehler: tools.filter(t => !t.ok).length,
    Wiederholt: tools.filter(t => t.repeated).length,
    KiB: Math.round(tools.reduce((n, t) => n + (t.responseBytes ?? 0), 0) / 1024),
    Eingabe: usage?.inputTokens ?? '–', davonCache: usage?.cachedInputTokens ?? '–',
    Ausgabe: usage?.outputTokens ?? '–',
    Langsamstes: slowest ? slowest.name + ' ' + slowest.durationMs + ' ms' : '–',
  };
}));
