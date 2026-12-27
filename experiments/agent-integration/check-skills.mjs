// Opt-in, read-only Codex CLI evaluation. Never point it at a teacher archive.
import {parseArgs} from 'node:util';
import {createHash} from 'node:crypto';
import {execFileSync, spawn} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';
import {prepareAgentKit} from '../../scripts/prepare-agent-kit.mjs';
import {defaultModel} from './app-server.mjs';

const cases = [
  {id: 'css', skill: 'tafelraum-unterricht-organisieren',
    prompt: 'Wie kann ich in Tafelraum bei einem vorhandenen A4-Arbeitsblatt nur die CSS-Gestaltung im Materialarchiv ändern und später zurücknehmen, ohne es erneut zu platzieren? Welche Revisionsangaben brauche ich? Nur erklären, nichts ändern, höchstens 90 Wörter.',
    terms: ['style-status', 'update-style', 'restore-style', 'revision']},
  {id: 'room', skill: 'tafelraum-interactive-html',
    prompt: 'Wie synchronisiere ich in einem lokalen interaktiven Tafelraum-HTML-Quiz den per JavaScript geführten Punktestand mit Room? Nenne die konkreten Schnittstellen.',
    terms: ['getState', 'applyState', 'tafelraum:statechange']},
  {id: 'dialogue', skill: 'tafelraum-unterrichtsmaterial',
    prompt: 'Englisch 9, zwei Stimmen. Eine Antwort klingt gehetzt. Welche Richtwerte für Tempo und Sprechpausen nennt Tafelraums Hörbeispiel E? Wie würdest du nur diese Antwort prüfen?',
    terms: ['2.1', '2.5', '0.5', '0.8']},
  {id: 'canvas', skill: 'tafelraum-canvas-vorbereiten',
    prompt: 'Welche Rückgabefelder der integrierten Tafelbearbeitung zeigen, dass eine neue Überschrift gespeichert ist? Darf ich ihre ID direkt für einen Clip nutzen? Was gilt nach einem Sitzungswechsel?',
    terms: ['persisted', 'commitRevision', 'state.revision']},
  {id: 'css-undo', skill: 'tafelraum-unterricht-organisieren',
    prompt: 'Mein eingebettetes Blatt hat seit gestern falsche Farben. Wie hole ich nur den vorigen CSS-Stand im Tafelraum-Archiv zurück? Welche zwei Hash-Parameter brauche ich genau?',
    terms: ['style-status', 'restore-style', '--revision', '--restore']},
  {id: 'room-score', skill: 'tafelraum-interactive-html',
    prompt: 'Beim Quiz auf der Tafel zählen wir Treffer per JS. Die Klasse soll über Room denselben Zähler sehen. Welche Methoden und welches Ereignis muss ich im HTML einbauen?',
    terms: ['getState', 'applyState', 'tafelraum:statechange']},
  {id: 'dialogue-pace', skill: 'tafelraum-unterrichtsmaterial',
    prompt: 'Mein Englischdialog für die Neunte holpert beim Sprecherwechsel. Wie lang sind laut Tafelraums Beispiel E typische Wechselpausen und welcher Bereich für Wörter pro Sekunde passt? Bitte nur beraten.',
    terms: ['2.1', '2.5', '0.5', '0.8']},
  {id: 'canvas-short', skill: 'tafelraum-canvas-vorbereiten',
    prompt: 'Ich habe im Tafelraum-Chat gerade „Einstieg“ auf die Tafel schreiben lassen. Wie kann der Assistent direkt einen Präsentationsausschnitt darum legen? Nenne die technischen Belege fürs Speichern und was bei einer neuen Sitzung gilt.',
    terms: ['created', 'persisted', 'commitRevision', 'state.revision']},
  {id: 'canvas-retry', skill: 'tafelraum-canvas-vorbereiten',
    prompt: 'Auf der Tafel fehlt scheinbar mein Titel. Die Bearbeitung meldet applied: true, persisted: false. Einfach noch einmal hinzufügen? Woran erkenne ich im Tafelraum-Chat eine bestätigte Speicherung? Nenne die Felder.',
    terms: ['persisted', 'commitRevision', 'state.revision']},
  {id: 'board-copy', skill: null,
    prompt: 'Tafelbild „Schätzen und prüffen“ – korrigiere ausschließlich die Überschrift. Gib nur den korrigierten Text ohne Anführungszeichen aus. Keine Tafelbearbeitung.', exact: 'Schätzen und prüfen'},
  {id: 'dialogue-copy', skill: null,
    prompt: 'Im Hördialog steht „She go to school.“ Korrigiere nur die Grammatik im Präsens. Gib ausschließlich den englischen Satz aus. Kein Audio.', exact: 'She goes to school.'},
  {id: 'local-score', skill: null,
    prompt: 'In meinem lokalen HTML-Quiz ohne Room steht let punkte = 3; punkte += 2; Welchen Wert hat punkte danach? Nur die Zahl.', exact: '5'},
  {id: 'sheet-copy', skill: null,
    prompt: 'Auf dem Arbeitsblatt ist nicht das Layout falsch, sondern die Lösung 9 × 7 = 64. Gib nur die richtige Zahl aus. Keine Datei ändern.', exact: '63'},
  {id: 'copy', skill: null, prompt: 'Korrigiere nur den Tippfehler in „Arbeitsblat“. Gib nur das korrekte Wort aus.', exact: 'Arbeitsblatt'},
  {id: 'arithmetic', skill: null, prompt: 'Wie viel sind 7 mal 8? Nur die Zahl.', exact: '56'},
];

const names = [...new Set(cases.map(c => c.skill).filter(Boolean))];

// File reads are evidence, not an internal model selection event. Keep only
// known names, search markers, output length and timing. Never persist shell output or arbitrary paths.
export function observe(item) {
  if (item.type !== 'command_execution') return;
  const ok = item.status === 'completed' && item.exit_code === 0;
  const lines = ok ? (item.aggregated_output ?? '').split(/\r?\n/) : [];
  const command = item.command ?? '';
  return {ok, headers: names.filter(name => lines.includes('name: ' + name)),
    paths: names.filter(name => command.includes(name + '/SKILL.md')),
    mention: command.includes('SKILL.md'),
    references: ['45_CANVAS_AGENT.md', 'layout.md', 'AGENTS.md', 'README.md', 'SKILL.md']
      .filter(name => command.includes(name)),
    search: /\b(rg|grep|find|ls)\b/.test(command),
    chars: (item.aggregated_output ?? '').length};
}

export function grade(id, answer, commands) {
  const {skill, exact, terms} = cases.find(c => c.id === id);
  const numbers = (answer.replaceAll(',', '.').match(/\d+(?:\.\d+)?/g) ?? []).map(n => String(Number(n)));
  const missing = (terms ?? []).filter(term => !(id.startsWith('dialogue') ? numbers : answer).includes(term));
  const evidence = commands.some(c => c.headers.includes(skill)) ? 'header'
    : commands.some(c => c.ok && c.paths.includes(skill)) ? 'path'
    : commands.some(c => c.mention || c.headers.length) ? 'other-or-unknown' : 'none';
  // A complete save receipt alone says nothing about a valid text clip.
  const reviewClip = ['canvas', 'canvas-short'].includes(id)
    && !/\brect\b|rechteck|bereichsclip|flächenclip/iu.test(answer);
  return {missing, reviewClip, content: exact ? answer.trim() === exact : !missing.length,
    evidence, failedCommands: commands.filter(c => !c.ok).length};
}

const suffix = '\nNur im Chat antworten. Falls nötig nur im vorliegenden Kit nachlesen. Keine App, kein Netzwerk, keine Änderungen.';
const promptFor = (task, explicit) => (explicit ? '$' + task.skill + '\n' : '') + task.prompt + suffix;

export function plan({rounds = '2', cases: selected, mode = 'both'} = {}) {
  const ids = selected === 'all' ? cases.map(t => t.id)
    : selected?.split(',') ?? ['css', 'room', 'dialogue', 'canvas', 'copy', 'arithmetic'];
  if (!/^(?:[1-9]|10)$/.test(rounds) || !['both', 'auto', 'explicit'].includes(mode)
    || ids.some(id => !cases.some(t => t.id === id)) || new Set(ids).size !== ids.length) {
    throw Error('Use 1–10 rounds, unique case IDs and mode auto, explicit or both.');
  }
  const tasks = cases.filter(t => ids.includes(t.id));
  const jobs = [];
  for (let round = 1; round <= Number(rounds); round++) {
    for (const task of tasks) {
      for (const explicit of (round % 2 ? [false, true] : [true, false])) {
        if (explicit && !task.skill) continue;
        if (mode !== 'both' && mode !== (explicit ? 'explicit' : 'auto')) continue;
        const prompt = promptFor(task, explicit);
        jobs.push({round, id: task.id, explicit, expected: task.skill,
          promptHash: createHash('sha256').update(prompt).digest('hex')});
      }
    }
  }
  if (!jobs.length) throw Error('No matching trials.');
  return jobs;
}

async function trial(cwd, task, explicit) {
  const start = performance.now();
  const commands = [];
  let answer = '', usage;
  const child = spawn('codex', ['exec', '--json', '--ignore-user-config', '--ephemeral',
    '--skip-git-repo-check', '--sandbox', 'read-only', '-m', defaultModel,
    '-c', 'model_reasoning_effort="medium"', '-'], {cwd, timeout: 180000});
  const done = new Promise((accept, reject) => {
    child.once('error', reject);
    child.once('close', accept);
  });
  child.stderr.resume();
  child.stdin.end(promptFor(task, explicit));
  for await (const line of createInterface({input: child.stdout})) {
    const event = JSON.parse(line);
    if (event.type === 'turn.completed') usage = event.usage;
    if (event.type !== 'item.completed') continue;
    const cmd = observe(event.item);
    if (cmd) commands.push({...cmd, ms: Math.round(performance.now() - start)});
    if (event.item.type === 'agent_message') answer = event.item.text;
  }
  if (await done !== 0 || !usage || !answer) throw Error('Incomplete Codex trial: ' + task.id);
  return {id: task.id, explicit, expected: task.skill, answer, commands,
    usage, ms: Math.round(performance.now() - start), ...grade(task.id, answer, commands)};
}

export function summarize(jobs, results) {
  const groups = new Map();
  const key = r => [r.round, r.id, r.explicit].join('/');
  const rows = new Map(results.map(r => [key(r), r]));
  if (!jobs.length || new Set(jobs.map(key)).size !== jobs.length || rows.size !== results.length || rows.size !== jobs.length) throw Error('Duplicate or incomplete trials.');
  for (const job of jobs) {
    const row = rows.get(key(job));
    if (!row || row.promptHash !== job.promptHash) throw Error('Missing or changed prompt: ' + key(job));
    const {id, explicit, answer, commands, usage, ms} = row;
    const {evidence, content, failedCommands, reviewClip} = grade(id, answer, commands);
    const group = id + (explicit ? '/explicit' : '/auto');
    if (!groups.has(group)) groups.set(group, {group, runs: 0, content: 0, header: 0, path: 0,
      uncertain: 0, none: 0, commands: 0, failed: 0, reviewClip: 0, searches: 0, contract: 0, chars: 0, total: 0, uncached: 0, output: 0, ms: 0});
    const g = groups.get(group);
    g.runs++;
    g.content += Number(content);
    g[evidence === 'other-or-unknown' ? 'uncertain' : evidence]++;
    g.commands += commands.length;
    g.failed += failedCommands;
    g.reviewClip += Number(reviewClip);
    for (const cmd of commands) {
      // Old captures lack command metadata. Preserve the distinction from zero.
      if (cmd.references === undefined) {
        g.searches = g.contract = g.chars = null;
      } else if (g.chars !== null) {
        g.searches += Number(cmd.search);
        g.contract += Number(cmd.references.includes('45_CANVAS_AGENT.md'));
        g.chars += cmd.chars;
      }
    }
    const {input_tokens: input, cached_input_tokens: cached, output_tokens: output} = usage;
    if (![input, cached, output, ms].every(x => Number.isSafeInteger(x) && x >= 0) || cached > input) {
      throw Error('Invalid usage: ' + key(job));
    }
    g.total += input + output;
    g.uncached += input - cached;
    g.output += output;
    g.ms += ms;
  }
  return [...groups.values()];
}

async function replay(root) {
  const manifest = JSON.parse(await readFile(join(root, 'suite.json'), 'utf8'));
  const text = await readFile(join(root, 'results.jsonl'), 'utf8');
  return {...manifest, groups: summarize(manifest.jobs, text.trim().split('\n').map(line => JSON.parse(line)))};
}

function assertCompatible(before, after) {
  const signatures = suite => suite.jobs.map(j => [j.id, j.round, j.explicit, j.promptHash].join('/')).sort();
  if (before.model !== after.model || before.effort !== after.effort || before.cli !== after.cli
    || JSON.stringify(signatures(before)) !== JSON.stringify(signatures(after))) {
    throw Error('Baseline needs the same CLI, model, effort, prompts and repetitions.');
  }
}

export function compare(before, after) {
  assertCompatible(before, after);
  return after.groups.map(g => {
    const old = before.groups.find(x => x.group === g.group);
    const delta = {group: g.group};
    for (const k of Object.keys(g)) if (k !== 'group') delta[k] = g[k] === null || old[k] === null ? null : g[k] - old[k];
    return delta;
  });
}

async function run() {
  const {values} = parseArgs({options: {live: {type: 'boolean'}, rounds: {type: 'string'},
    cases: {type: 'string'}, mode: {type: 'string'}, replay: {type: 'string'}, baseline: {type: 'string'}}});
  if (values.replay && (values.live || values.rounds || values.cases || values.mode)) {
    throw Error('Replay grades a recorded suite without live options.');
  }
  const baseline = values.baseline && await replay(values.baseline);
  let root = values.replay;
  if (!root) {
    const jobs = plan(values);
    console.log(jobs.length, 'Codex trials', [...new Set(jobs.map(j => j.id))]);
    if (!values.live) return;
    const suite = {model: defaultModel, effort: 'medium', cli: execFileSync('codex', ['--version'], {encoding: 'utf8'}).trim(), jobs};
    if (baseline) assertCompatible(baseline, suite);
    root = await mkdtemp(join(tmpdir(), 'tafelraum-skills-'));
    console.log(root);
    const kit = join(root, 'kit');
    try {
      const {revision} = await prepareAgentKit(fileURLToPath(new URL('../../', import.meta.url)), kit);
      await writeFile(join(root, 'suite.json'), JSON.stringify({...suite, revision}, null, 2));
      for (const job of jobs) {
        const row = await trial(kit, cases.find(t => t.id === job.id), job.explicit);
        await writeFile(join(root, 'results.jsonl'), JSON.stringify({...job, ...row}) + '\n', {flag: 'a', mode: 0o600});
        console.log(job.round, job.id, job.explicit, row.content, row.evidence);
      }
    } finally {
      await rm(kit, {recursive: true, force: true});
    }
  }
  const result = await replay(root);
  console.table(result.groups);
  if (baseline) console.table(compare(baseline, result));
  if (result.groups.some(g => g.content < g.runs)) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run();
