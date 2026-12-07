import {openLabTeacher} from './canvas-browser.mjs';
import {checkSandbox} from './sandbox-check.mjs';
import {createServer, request} from 'node:http';
import {randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {basename, isAbsolute, join, resolve} from 'node:path';
import {connectLessons} from './lesson.mjs';
import {connectAppServer} from './app-server.mjs';
import {readJson, replyAsFixture} from './model-fixture.mjs';
import {createChatgptSession} from './chatgpt-session.mjs';
import {startLog} from './run-log.mjs';
import {createLessonChats} from './lesson-chats.mjs';
import {bindLesson, withStudioTools} from './studio.mjs';
import {createKitAuthoring} from './kit-authoring.mjs';
import {openLessonFiles, attachment, attachmentInput} from './lesson-files.mjs';
import {previewProfile} from './preview-profile.mjs';
import {createLiveTurn} from './live-turn.mjs';
import {installedReferences, resolveReference} from './lesson-references.mjs';

import {desktopPorts, kitRoot, packaged, root, serverModule, vendor, webRoot} from './host-layout.mjs';

const {createDesktopServer} = await import(serverModule('desktop-server.mjs'));
const args = process.argv.slice(2);
const option = name => args.includes(name) ? args[args.indexOf(name) + 1] ?? '' : undefined;
const desktopProfile = option('--desktop-profile');
const desktop = desktopProfile !== undefined;
const id = 'app.jujies.tafelraum.qa.lessonchat';
const parentPid = Number(option('--parent-pid'));
if (desktop !== packaged || (desktop && (!isAbsolute(desktopProfile) || basename(resolve(desktopProfile, '..')) !== id
    || basename(desktopProfile) !== 'experiment' || !Number.isInteger(parentPid) || parentPid <= 1))) {
  throw Error('Der Stundenchat benötigt sein isoliertes Desktop-Profil.');
}
const profileParent = desktop ? resolve(desktopProfile, '..') : undefined;
if (profileParent && await realpath(profileParent) !== profileParent) throw Error('Der Desktop-Profilordner darf kein Link sein.');
const runtimeRoot = desktopProfile ?? join(root, 'local-data/agent-experiment');
if (desktop) {
  await mkdir(runtimeRoot, {recursive: true, mode: 0o700});
  if (await realpath(runtimeRoot) !== runtimeRoot) throw Error('Der Desktop-Profilordner darf kein Link sein.');
}
const output = desktop ? join(runtimeRoot, 'run-records') : join(root, 'output/agent-experiment');
const binary = await realpath(vendor('node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex'));
const live = process.argv.includes('--chatgpt');
const navigation = live || process.argv.includes('--studio-fixture');
const worksheetHistory = new Map();
let chatVersion = 0;
const authoring = navigation || process.argv.includes('--authoring-fixture');
const labMode = navigation && process.argv.includes('--lab');
const profileMode = live ? 'chatgpt-plan' : navigation ? 'studio-fixture' : authoring ? 'authoring-fixture' : 'fixture';
const clientName = 'Tafelraum';
const port = Number(desktop ? option('--port') : process.env.TAFELRAUM_EXPERIMENT_PORT ?? (live ? 18764 : 18746));
if (desktop && (port !== (live ? desktopPorts.live : desktopPorts.fixture) || labMode || process.argv.includes('--resume'))) throw Error('Ungültiger Desktop-Testmodus.');
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Ungültiger Vorschauport.');
const previewOrigin = 'http://127.0.0.1:' + port;
const prefix = '/_agent-experiment/';
const fixturePath = prefix + randomUUID();
if (desktop) {
  const {verifyAgentKit} = await import(serverModule('agent-kit-contract.mjs'));
  const {manifestSha256} = await verifyAgentKit(fileURLToPath(kitRoot));
  if ((await readFile(serverModule('agent-kit.sha256'), 'utf8')).trim() !== manifestSha256) throw Error('Das Agent Kit gehört zu einem anderen Build.');
} else {
  const {verifyBuiltAgentKit} = await import('../../scripts/prepare-agent-kit.mjs');
  await verifyBuiltAgentKit(root, fileURLToPath(kitRoot));
}
const resumeIndex = process.argv.indexOf('--resume');
// The two native modes keep their existing separate archive profiles. The
// original port remains their on-disk lookup key, outside the WebView origin.
const profileKey = desktop ? 49323 : port;
const launch = await previewProfile(runtimeRoot, resumeIndex === -1 ? undefined : process.argv[resumeIndex + 1] ?? '', profileMode, profileKey, process.argv.includes('--fresh'));
const {profile} = launch;
const home = join(profile, 'codex');
const workspace = join(profile, 'workspace');
const archive = join(profile, 'synthetic-archive');
await mkdir(output, {recursive: true, mode: 0o700});
const record = await mkdtemp(join(output, basename(profile) + '-run-'));
await Promise.all([home, workspace].map(path => mkdir(path, {mode: 0o700, recursive: true})));
const external = ['extern-wege', 'extern-wege-loesung'].map(id => join(workspace, id));
if (!launch.seed) for (const directory of external) {
  await mkdir(directory, {mode: 0o700});
  for (const file of ['manifest.json', 'index.html']) {
    const source = new URL('fixtures/' + basename(directory) + '/' + file, import.meta.url);
    await writeFile(join(directory, file), await readFile(source), {flag: 'wx'});
  }
}
const previewUrl = previewOrigin + prefix;
const teacherUrl = previewOrigin + (labMode ? prefix : '/');

const teacher = await createDesktopServer({
  archiveRoot: archive, webRoot,
  sentenceRequest: () => { throw Error('Externe Dienste sind für diese Vorschau deaktiviert.'); },
});
const teacherOrigin = 'http://127.0.0.1:' + teacher.address().port;
const lessons = await connectLessons({origin: teacherOrigin, archive, workspace, navigation, seed: launch.seed});
if (!launch.seed) await launch.saveSeed(lessons.seed);
const files = await openLessonFiles(archive);
const chats = await createLessonChats(files);
const teacherHtml = (await readFile(join(webRoot, 'index.html'), 'utf8')).replace('</head>',
  '<meta name="tafelraum-lesson-chat" content="' + (live ? 'chatgpt' : 'fixture') + '">\n'
  + (labMode ? '<meta name="tafelraum-lesson-chat-lab">\n' : '') + '</head>');
if (navigation) await checkSandbox({binary, kit: lessons.kit});
const lab = labMode ? await openLabTeacher(teacherOrigin) : undefined;
let agent;
let busy = false;
let needsInitialLesson = !navigation && !launch.seed;
let liveTurn;
let closing = false;
let run = 0;
// Keep generated code outside the checkout and away from host-owned
// proof, staging, session and archive paths. Rotate it on reconnect.
async function connectAgent(options) {
  const scratch = navigation ? await realpath(await mkdtemp(join(tmpdir(), 'tafelraum-lab-'))) : workspace;
  const cleanup = async () => {
    if (navigation) await rm(scratch, {recursive: true, force: true});
  };
  try {
    const connection = await connectAppServer({binary, home, workspace: scratch, kit: lessons.kit, authoring, navigation, ...options});
    const close = connection.close;
    connection.close = async () => { await close(); await cleanup(); };
    return connection;
  } catch (error) {
    await cleanup();
    throw error;
  }
}
let session;
if (live) {
  const {createRemoteJWKSet, jwtVerify} = await import(vendor('node_modules/jose/dist/webapi/index.js'));
  const jwks = createRemoteJWKSet(new URL('https://auth.openai.com/.well-known/jwks.json'));
  const hostId = 'urn:uuid:' + randomUUID();
  await writeFile(join(profile, 'oauth-host.json'), JSON.stringify({hostId}), {mode: 0o600});
  session = createChatgptSession({
    origin: previewOrigin,
    hostId,
    requestedModel: 'gpt-6.2-sol',
    clientName,
    verifyIdToken: async (token, audience) => (await jwtVerify(token, jwks, {
      issuer: 'https://auth.openai.com', audience, algorithms: ['RS256'], requiredClaims: ['exp', 'sub', 'nonce'],
    })).payload,
    onProbe: proof => writeFile(join(record, 'plan-proof.json'), JSON.stringify(proof, null, 2), {mode: 0o600}),
    connect: async grant => {
      if (closing) throw Error('Die Vorschau wird beendet.');
      const connection = await connectAgent({chatgpt: {...grant, clientName}});
      if (closing) {
        await connection.close();
        throw Error('Die Vorschau wird beendet.');
      }
      worksheetHistory.clear();
      agent = connection;
    },
  });
}
async function connectionStatus() {
  if (session && !busy && agent?.stopped && session.status().phase === 'connected') {
    const stoppedAgent = agent;
    agent = undefined;
    worksheetHistory.clear();
    await stoppedAgent.close();
    await session.disconnect();
  }
  return session?.status() ?? {phase: agent && !agent.stopped ? 'connected' : 'disconnected'};
}

const server = createServer(async (req, res) => {
  const json = (status, data) => {
    res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
    res.end(JSON.stringify(data));
  };
  if (req.headers.host !== new URL(previewOrigin).host) return json(403, {error: 'Ungültiger lokaler Host.'});
  try {
    if (!req.url.startsWith('/') || req.url.startsWith('//')) return json(400, {error: 'Ungültige Adresse.'});
    const url = new URL(req.url, previewOrigin);
    if (session && url.pathname === '/auth/callback' && req.method === 'GET') {
      if (!session.accept(url.searchParams)) return json(400, {error: 'Die Anmeldeanfrage ist abgelaufen oder ungültig.'});
      if (desktop) {
        res.writeHead(200, {'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'});
        return res.end('Die Anmeldung wird geprüft. Kehre zum Tafelraum Stundenchat-Test zurück.');
      }
      res.writeHead(303, {Location: teacherUrl + '?agent-settings=1', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'});
      return res.end();
    }
    if (!labMode && req.method === 'GET' && url.pathname === prefix) {
      res.writeHead(303, {Location: teacherUrl, 'Cache-Control': 'no-store'});
      return res.end();
    }
    if (req.method === 'GET' && ((!labMode && ['/', '/index.html'].includes(url.pathname)) || (labMode && url.pathname === prefix))) {
      res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
      return res.end(teacherHtml);
    }
    if (!req.url.startsWith(prefix)) {
      // Keep Tafelraum and nested materials same-origin, including their CSP.
      const upstream = request(teacherOrigin + req.url, {
        method: req.method, headers: req.headers,
      }, incoming => {
        res.writeHead(incoming.statusCode, incoming.headers);
        incoming.pipe(res);
      });
      upstream.on('error', () => { if (!res.headersSent) json(502, {error: 'Lehreransicht nicht erreichbar.'}); });
      res.on('close', () => upstream.destroy());
      req.pipe(upstream);
      return;
    }
    if (!live && req.method === 'POST' && req.url === fixturePath + '/responses' && !req.headers.origin) {
      return await replyAsFixture(req, res, {authoring});
    }
    const action = url.pathname.slice(prefix.length);
    if (session && req.method === 'GET' && action === 'session') {
      return json(200, {...await connectionStatus(), busy, chatVersion});
    }
    if (req.method === 'GET' && action === 'state' && req.headers['x-tafelraum-agent'] === '1') {
      const lessonId = url.searchParams.get('lesson') ?? '';
      if (lessonId.length > 200) return json(400, {error: 'Ungültige Stunde.'});
      const status = await connectionStatus();
      const fresh = url.searchParams.get('version') !== String(chatVersion);
      return json(200, {lessonId, status, busy, chatVersion, bootstrap: needsInitialLesson, running: liveTurn?.snapshot(),
        ...(fresh && status.phase === 'connected' && lessonId ? {messages: chats.messages(lessonId), context: await files.listContext(lessonId)} : {})});
    }
    if (req.method !== 'POST' || !['lesson', 'turn', 'external-check', 'login', 'logout', 'interrupt', 'answer', 'reference', 'context-read', 'context-remove'].includes(action)) return json(404, {error: 'Seite nicht gefunden.'});
    if (req.headers.origin !== previewOrigin || req.headers['content-type'] !== 'application/json') {
      return json(403, {error: 'Diese Aktion ist nur aus der lokalen Vorschau möglich.'});
    }
    if (action === 'interrupt' || action === 'answer') {
      const value = await readJson(req, 12 * 1024);
      if (!liveTurn || value.turnId !== liveTurn.id) return json(409, {error: 'Dieser Auftrag ist bereits beendet.'});
      if (action === 'interrupt') liveTurn.stop();
      else if (!liveTurn.answer(value.requestId, value.value)) return json(409, {error: 'Diese Rückfrage ist bereits beantwortet.'});
      return json(200, {ok: true});
    }
    if (['reference', 'context-read', 'context-remove'].includes(action)) {
      if (!agent || agent.stopped || (session && session.status().phase !== 'connected')) return json(403, {error: 'Verbinde zuerst den Stundenchat.'});
      const value = await readJson(req, 12 * 1024);
      try {
        if (action === 'reference') return json(200, await resolveReference(lessons, value));
        const {lesson} = await lessons.archiveCommand('resolve', {lesson: value.lessonId});
        if (action === 'context-read') return json(200, await files.readContext(lesson.id, value.id));
        if (busy) return json(409, {error: 'Ein Auftrag läuft bereits.'});
        await files.removeContext(lesson.id, value.id);
        agent.forgetLesson(lesson.id);
        chatVersion++;
        return json(200, {ok: true});
      } catch (error) { return json(404, {error: error.message}); }
    }
    if (action === 'login' || action === 'logout') {
      if (!session) return json(404, {error: 'Die Testvorschau hat keinen ChatGPT-Login.'});
      if (busy) return json(409, {error: 'Ein Auftrag läuft bereits.'});
      try {
        if (action === 'login') return json(200, {authorizationUrl: session.begin()});
        if (session.status().phase === 'verifying') return json(409, {error: 'Die Anmeldung wird geprüft.'});
        busy = true;
        await agent?.close();
        agent = undefined;
        worksheetHistory.clear();
        return json(200, await session.disconnect());
      } catch (error) {
        return json(409, {error: error.message});
      } finally {
        busy = false;
      }
    }
    if (action === 'lesson') {
      try {
        const active = await lessons.context({open: !busy && needsInitialLesson});
        if (active.ready && active.id !== 'lesson-start') needsInitialLesson = false;
        return json(200, {...active, messages: chats.messages(active.id), chatVersion});
      } catch {
        return json(200, {ready: false});
      }
    }
    if (live && action === 'external-check') return json(404, {error: 'Diese Gegenprobe gehört zur Offline-Vorschau.'});
    if (busy || !agent) return json(409, {error: 'Ein Auftrag läuft bereits oder der Agent startet.'});
    busy = true;
    try {
      const {text, lessonId, test, attachments = [], saved = [], keep = false, clientTurnId} = await readJson(req, 12 * 1024 * 1024);
      if (typeof text !== 'string' || !text.trim() || text.length > 2000) return json(400, {error: 'Gib einen Auftrag mit bis zu 2000 Zeichen ein.'});
      const active = await lessons.context();
      if (lessonId && active.id !== lessonId) return json(409, {error: 'Die Stunde wurde gewechselt. Prüfe das Ziel und sende erneut.'});
      if (!active.ready) return json(409, {error: 'Öffne die Versuchsstunde erneut und sende den Auftrag noch einmal.'});
      if (!Array.isArray(attachments) || !Array.isArray(saved) || attachments.length + saved.length > 4) {
        return json(400, {error: 'Wähle bis zu vier Kontextdateien pro Nachricht.'});
      }
      let attached, inputs;
      try {
        const inputFiles = [...attachments.map(attachment), ...await Promise.all(saved.map(id => files.readContext(active.id, id)))];
        attached = [...new Map(inputFiles.map(file => [file.id, file])).values()];
        if (attached.reduce((size, file) => size + file.size, 0) > 8 * 1024 * 1024) throw Error('Die Anhänge dürfen zusammen höchstens 8 MB belegen.');
        inputs = (await Promise.all(attached.map(attachmentInput))).flat();
        if (keep === true) {
          for (const file of attached) await files.saveContext(active.id, file);
          chatVersion++;
        }
      } catch (error) { return json(400, {error: error.message}); }
      liveTurn = createLiveTurn(active.id, text, attached.map(file => file.name),
        typeof clientTurnId === 'string' && /^[a-f0-9-]{36}$/i.test(clientTurnId) ? clientTurnId : undefined);
      const progress = [];
      const reportProgress = text => { progress.push(text); liveTurn.report(text); };
      const target = navigation ? bindLesson(lessons, active.id) : lessons;
      const provider = authoring ? await createKitAuthoring({kit: lessons.kit, workspace, lessons: target, worksheetHistory, navigation}) : undefined;
      const author = navigation ? withStudioTools(provider, target, chats, agent?.workspace, lab?.page, {files, attached, liveTurn}) : provider;
      const earlier = navigation ? undefined : await lessons.previousMaterial();
      const log = startLog(record, {model: session?.status().model ?? 'fixture', lessonId: active.id,
        test: ['archive', 'worksheet', 'revision', 'context'].includes(test) ? test : 'interactive'});
      let result;
      try {
        result = action === 'external-check'
        ? {text: 'Externe Gegenprobe archiviert und platziert.', applied: await lessons.place({
          external,
          progress: text => progress.push(text),
        })}
        : await agent.turn({text, log, liveTurn, attachments: inputs, history: chats.messages(active.id), context: {active, earlier}, author, progress: reportProgress,
          place: (revision, signal) => lessons.place({
          revision, signal, progress: reportProgress,
        })});
      } finally {
        await log.finish(author, result, target.targetId ?? active.id).catch(() => progress.push('Laufprotokoll konnte nicht gespeichert werden.'));
      }
      const messages = [...progress, result.text, result.applied?.statusNote];
      const destination = result.applied?.lesson ?? target.targetId ?? active.id;
      const sources = [...(author?.sources?.values() ?? [])];
      const references = [...(author?.references ?? []), ...await installedReferences(lessons, result.applied)];
      const unique = [...new Map(references.map(reference => [
        JSON.stringify([reference.kind, reference.lessonId, reference.path ?? reference.clipId]), reference,
      ])).values()];
      const exchange = {question: text, answer: [result.text, result.applied?.statusNote].filter(Boolean).join('\n'),
        attachments: attached.map(file => file.name), sources, references: unique, progress, interrupted: Boolean(result.interrupted)};
      // A manual switch leaves targetId alone. An explicit, confirmed agent
      // open preserves the studio workflow and files the turn at its destination.
      await chats.append(destination, exchange);
      try {
        await writeFile(join(record, 'turn-' + ++run + '.json'), JSON.stringify({...result, progress, destination, sources, toolCalls: author?.toolCalls.map(call => ['browser', 'import_package'].includes(call.name) ? {...call, args: {}} : call)}, null, 2));
      } catch {
        messages.push('Prüfprotokoll konnte nicht geschrieben werden.');
      }
      return json(200, {text: messages.filter(Boolean).join('\n'), destination, chatVersion: chatVersion + 1, interrupted: result.interrupted});
    } finally {
      liveTurn = undefined;
      chatVersion++;
      busy = false;
    }
  } catch (error) {
    console.error(error.message.slice(0, 1000));
    if (!res.headersSent) json(500, {error: live
      ? 'Der Live-Auftrag konnte nicht bestätigt werden. ' + error.message.slice(0, 200)
      : 'Der Auftrag konnte nicht bestätigt werden. Prüfe den Canvas vor einem erneuten Versuch.'});
    else res.end();
  }
});
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, '127.0.0.1', resolve);
});
try {
  if (!live) agent = await connectAgent({modelEndpoint: previewOrigin + fixturePath});
} catch (error) {
  server.close();
  teacher.close();
  throw error;
}
await launch.remember();
await writeFile(join(record, 'preview.json'), JSON.stringify({
  previewUrl, teacherUrl, teacherOrigin, archive, mode: profileMode, appVersion: lessons.kit.appVersion, kitRevision: lessons.kit.revision,
}, null, 2));
async function stop() {
  if (closing) return;
  closing = true;
  process.stdin.pause();
  server.close();
  teacher.close();
  liveTurn?.stop();
  try {
    await agent?.close();
    await session?.close();
    await lab?.close();
  } finally {
    server.closeAllConnections();
    teacher.closeAllConnections();
    await launch.release();
  }
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void stop());
if (desktop) {
  process.stdin.once('end', () => void stop());
  process.stdin.resume();
  const monitor = setInterval(() => {
    try { process.kill(parentPid, 0); }
    catch (error) { if (error.code === 'ESRCH') void stop(); }
  }, 1000);
  monitor.unref();
  server.once('close', () => clearInterval(monitor));
  process.stdout.write(`TAFELRAUM_READY ${port}\n`);
} else {
  console.log(JSON.stringify({previewUrl, teacherUrl, teacherOrigin, record, profile: basename(profile), pid: process.pid}));
}
