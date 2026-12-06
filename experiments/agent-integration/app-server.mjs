import {spawn} from 'node:child_process';
import {EventEmitter, once} from 'node:events';
import {createInterface} from 'node:readline';
import {join} from 'node:path';
import {readFile, writeFile} from 'node:fs/promises';
import {authoringTools} from './kit-authoring.mjs';

const toolName = 'prepare_worksheet';

const skills = [
  'tafelraum-unterricht-organisieren', 'tafelraum-unterrichtsmaterial',
  'tafelraum-interactive-html', 'tafelraum-canvas-vorbereiten',
];

export async function connectAppServer({binary, home, workspace, kit, modelEndpoint, chatgpt, authoring = Boolean(chatgpt)}) {
  const instructions = (await Promise.all([
    join(kit.root, 'README.md'), ...skills.map(name => join(kit.root, '.agents/skills', name, 'SKILL.md')),
  ].map(file => readFile(file, 'utf8')))).join('\n\n');
  await writeFile(join(home, 'config.toml'), [
    'default_permissions = "tafelraum_fixture"',
    '[permissions.tafelraum_fixture.filesystem]',
    JSON.stringify(workspace) + ' = "read"',
    JSON.stringify(kit.root) + ' = "read"',
    '[permissions.tafelraum_fixture.network]',
    'enabled = false',
  ].join('\n') + '\n', {mode: 0o600});
  const provider = chatgpt ? 'openai_chatgpt_plan' : 'tafelraum_fixture';
  const config = (key, value) => ['-c', 'model_providers.' + provider + '.' + key + '=' + JSON.stringify(value)];
  const child = spawn(binary, [
    'app-server', '--listen', 'stdio://',
    '-c', 'model_provider=' + JSON.stringify(provider),
    ...config('name', chatgpt ? 'ChatGPT plan' : 'Tafelraum Fixture'),
    ...config('base_url', chatgpt ? 'https://api.openai.com/v1' : modelEndpoint),
    ...config('wire_api', 'responses'),
    ...config('request_max_retries', 0),
    ...config('stream_max_retries', 0),
    ...(chatgpt ? [
      ...config('env_key', 'ACCESS_TOKEN'),
      ...config('requires_openai_auth', false),
      ...config('supports_websockets', false),
    ] : []),
    '-c', 'features.shell_tool=false',
    '-c', 'features.multi_agent=false',
    '-c', 'web_search="disabled"',
  ], {
    cwd: workspace,
    env: {
      HOME: home, CODEX_HOME: home, PATH: '/usr/bin:/bin', TMPDIR: workspace,
      ...(chatgpt ? {ACCESS_TOKEN: chatgpt.accessToken} : {}),
    },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const pending = new Map();
  const events = new EventEmitter();
  let stopped = false;
  let nextId = 0;
  let activeTurn;

  function send(value) {
    child.stdin.write(JSON.stringify(value) + '\n');
  }

  function request(method, params) {
    const id = ++nextId;
    if (stopped) return Promise.reject(Error('Codex App Server wurde beendet.'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error('Keine Antwort von Codex App Server.'));
      }, 20_000);
      pending.set(id, value => {
        clearTimeout(timer);
        if ('result' in value) resolve(value.result);
        else reject(Error(value.error?.message ?? 'Codex App Server wurde beendet.'));
      });
      send({id, method, params});
    });
  }

  function stop() {
    stopped = true;
    for (const complete of pending.values()) complete({});
    pending.clear();
    events.emit('closed');
  }

  child.on('error', stop);
  child.stdin.on('error', stop);
  child.once('close', stop);
  createInterface({input: child.stdout}).on('line', line => {
    let value;
    try {
      value = JSON.parse(line);
    } catch {
      child.kill();
      return;
    }
    if (!value.method) {
      pending.get(value.id)?.(value);
      pending.delete(value.id);
    } else if (value.id === undefined) {
      events.emit('rpc:' + value.method, value.params);
    } else if (value.method === 'item/tool/call' && activeTurn) {
      void activeTurn(value);
    } else {
      send({id: value.id, error: {code: -32601, message: 'Unavailable in the experiment'}});
    }
  });

  try {
    await request('initialize', {
      clientInfo: {name: chatgpt?.clientName ?? 'tafelraum_experiment', title: 'Tafelraum Experiment', version: '0.1.126'},
      capabilities: {experimentalApi: true},
    });
    send({method: 'initialized'});
    const {thread} = await request('thread/start', {
      cwd: workspace, model: chatgpt?.model ?? 'gpt-6.1-sol', ephemeral: true, permissions: 'tafelraum_fixture', approvalPolicy: 'never',
      dynamicTools: authoring ? authoringTools : [{
        name: toolName,
        description: 'Validate, archive and place the synthetic library worksheet, or create its additive revision.',
        inputSchema: {type: 'object', properties: {revision: {type: 'boolean'}}, required: ['revision'], additionalProperties: false},
      }],
    });
    return {turn, async close() {
      if (stopped) return;
      const closed = once(child, 'close');
      child.stdin.end();
      const terminate = setTimeout(() => child.kill('SIGKILL'), 2500);
      await closed;
      clearTimeout(terminate);
    }};

    async function turn({text, context, place, author, progress}) {
      if (activeTurn) throw Error('Ein Auftrag läuft bereits.');
      let applied;
      let toolWork = Promise.resolve();
      let toolUsed = false;
      let reply = '';
      let failure;
      let turnId;
      const cancellation = new AbortController();
      let done;
      const finish = new Promise((resolve) => { done = resolve; });
      const timer = setTimeout(() => {
        cancellation.abort();
        done({status: 'timeout'});
      }, authoring ? 360_000 : 120_000);
      const onClosed = () => {
        cancellation.abort();
        done({status: 'closed'});
      };
      const onItem = ({threadId, turnId: itemTurn, item}) => {
        if (threadId === thread.id && itemTurn === turnId && item.type === 'agentMessage') reply = item.text;
      };
      const onCompleted = ({threadId, turn}) => {
        if (threadId === thread.id && turn.id === turnId) done(turn);
      };
      events.on('closed', onClosed);
      events.on('rpc:item/completed', onItem);
      events.on('rpc:turn/completed', onCompleted);
      activeTurn = ({id, params}) => {
        if (cancellation.signal.aborted || !turnId || params.threadId !== thread.id || params.turnId !== turnId
          || (!authoring && (toolUsed || params.tool !== toolName || typeof params.arguments?.revision !== 'boolean'))) {
          send({id, error: {code: -32602, message: 'Tool call outside the active experiment turn'}});
          return;
        }
        toolUsed = true;
        toolWork = toolWork.then(async () => {
          try {
            cancellation.signal.throwIfAborted();
            let contentItems;
            if (authoring) {
              contentItems = await author.call(params.tool, params.arguments, cancellation.signal, progress);
            } else {
              applied = await place(params.arguments.revision, cancellation.signal);
              contentItems = [{type: 'inputText', text: 'Archiv und Canvas bestätigt. Frühere Stunde: ' + applied.earlier.lesson}];
            }
            failure = undefined;
            if (!stopped) send({id, result: {success: true, contentItems}});
          } catch (error) {
            failure = error;
            if (!stopped) send({id, result: {success: false, contentItems: [
              {type: 'inputText', text: ('Werkzeug fehlgeschlagen: ' + (error.stderr ?? error.message)).slice(0, 900)},
            ]}});
          }
        });
      };
      try {
        const started = await request('turn/start', {
          threadId: thread.id,
          cwd: workspace,
          input: [
            {type: 'text', text: authoring ? [
              'Arbeite wie im Tafelraum-Archivchat. Verwende das mitgelieferte Agent Kit über die begrenzten Werkzeuge.',
              'Lies README.md, AGENTS.md und die zuständigen Skills mit read_kit (bis sechs Dateien gleichzeitig). lesson_status übernimmt den prüfenden Verbindungsstart über die Kit-CLIs.',
              'Bei Arbeitsblatt und Lösung: öffne Unterrichtsworkflow, Layoutindex und selbst gewählte konkrete HTML/CSS-Muster. Stelle das vollständige Layout, den Fachinhalt und die passende Lösung eigenständig her.',
              'Bei beauftragtem Erstellen, Archivieren und Platzieren: begin_worksheet nach Zielbestätigung. stage_worksheet erwartet originale vollständige HTML-Seiten und ein gemeinsames lokales style.css, verlinkt in beiden HTML-Seiten. Benutze feste A4-Seiten mit data-tafelraum-page und native, beschriftete Textfelder. Die Lösung übernimmt die Layoutstruktur.',
              'Prüfe die vom Werkzeug zurückgegebenen Bildschirm- und Druckbilder. Verbessere bei Problemen den Entwurf und prüfe erneut. place_worksheet archiviert und platziert den letzten erfolgreich geprüften Entwurf. Die Lösung bleibt im Archiv.',
              'Gib bei den Referenzen benutzte Dateien und die konkret übertragene Gestaltungsidee an. Triff fachliche Entscheidungen aus den synthetischen Daten des Auftrags. Verzichte auf Pflichtgrafiken, wenn die Lernhandlung keine braucht.',
            ].join('\n') : 'Tafelraum Agent Kit: \n' + instructions},
            {type: 'text', text: 'Tafelraum-Kontext: ' + JSON.stringify(context) + '\nAuftrag: ' + text},
          ],
        });
        turnId = started.turn.id;
        const completed = await finish;
        if (completed.status === 'timeout') {
          // A fresh start is required after timing out. Never admit a new turn
          // while an older provider or tool operation might still be running.
          child.kill();
        }
        await toolWork;
        const evidence = authoring ? author.evidence() : undefined;
        applied ??= evidence?.applied;
        if (applied && completed.status !== 'completed') {
          return {text: 'Canvas gespeichert. Der Agentenlauf endete vor der Antwort.', applied};
        }
        if (failure) throw failure;
        if (completed.status !== 'completed') {
          const info = completed.error?.codexErrorInfo;
          const label = typeof info === 'string' && /^[a-zA-Z0-9_]{1,60}$/.test(info) ? ' (' + info + ')' : '';
          throw Error('Agentenauftrag ' + completed.status + label + '.');
        }
        if (chatgpt && !reply && !applied) throw Error('Der Live-Turn hat keine lesbare Antwort geliefert.');
        return {text: reply || 'Codex hat den Auftrag beendet.', applied, ...(evidence ? {authoring: evidence} : {}), ...(chatgpt ? {model: chatgpt.model, turnId} : {})};
      } catch (error) {
        cancellation.abort();
        if (!turnId) child.kill();
        await toolWork;
        throw error;
      } finally {
        clearTimeout(timer);
        events.off('closed', onClosed);
        events.off('rpc:item/completed', onItem);
        events.off('rpc:turn/completed', onCompleted);
        activeTurn = undefined;
        await author?.close();
      }
    }
  } catch (error) {
    child.kill();
    throw error;
  }
}
