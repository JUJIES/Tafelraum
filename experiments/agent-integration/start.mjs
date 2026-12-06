import {openLabTeacher} from './canvas-browser.mjs';
import {checkSandbox} from './sandbox-check.mjs';
import {createServer, request} from 'node:http';
import {randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createDesktopServer} from '../../prototypes/surface-shell-a-b/desktop-server.mjs';
import {verifyBuiltAgentKit} from '../../scripts/prepare-agent-kit.mjs';
import {connectLessons} from './lesson.mjs';
import {connectAppServer} from './app-server.mjs';
import {readJson, replyAsFixture} from './model-fixture.mjs';
import {createChatgptSession} from './chatgpt-session.mjs';
import {startLog} from './run-log.mjs';
import {createLessonChats} from './lesson-chats.mjs';
import {bindLesson, withStudioTools} from './studio.mjs';
import {createKitAuthoring} from './kit-authoring.mjs';

const root = await realpath(fileURLToPath(new URL('../..', import.meta.url)));
const runtimeRoot = join(root, 'local-data/agent-experiment');
const app = join(root, 'prototypes/surface-shell-a-b');
const output = join(root, 'output/agent-experiment');
const binary = join(runtimeRoot, 'runtime/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex');
const live = process.argv.includes('--chatgpt');
const navigation = live || process.argv.includes('--studio-fixture');
const worksheetHistory = new Map();
const chats = createLessonChats();
let chatVersion = 0;
function resetContext() {
  worksheetHistory.clear();
  chats.clear();
  chatVersion++;
}
const authoring = navigation || process.argv.includes('--authoring-fixture');
const clientName = 'Tafelraum';
const port = Number(process.env.TAFELRAUM_EXPERIMENT_PORT ?? (live ? 18764 : 18746));
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Ungültiger Vorschauport.');
const previewOrigin = 'http://127.0.0.1:' + port;
const prefix = '/_agent-experiment/';
const fixturePath = prefix + randomUUID();
await mkdir(runtimeRoot, {recursive: true, mode: 0o700});
await mkdir(output, {recursive: true, mode: 0o700});
const profile = await mkdtemp(join(runtimeRoot, 'profile-'));
const record = join(output, profile.split('/').at(-1));
const home = join(profile, 'codex');
const workspace = join(profile, 'workspace');
const archive = join(profile, 'synthetic-archive');
await Promise.all([home, workspace, record].map(path => mkdir(path, {mode: 0o700})));
const external = ['extern-wege', 'extern-wege-loesung'].map(id => join(workspace, id));
for (const directory of external) {
  await mkdir(directory, {mode: 0o700});
  for (const file of ['manifest.json', 'index.html']) {
    const source = new URL('fixtures/' + directory.split('/').at(-1) + '/' + file, import.meta.url);
    await writeFile(join(directory, file), await readFile(source), {flag: 'wx'});
  }
}
const previewUrl = previewOrigin + prefix;
await verifyBuiltAgentKit(root, join(app, 'agent-kit'));

const teacher = await createDesktopServer({
  archiveRoot: archive, webRoot: join(app, 'dist'),
  sentenceRequest: () => { throw Error('Externe Dienste sind für diese Vorschau deaktiviert.'); },
});
const teacherOrigin = 'http://127.0.0.1:' + teacher.address().port;
const lessons = await connectLessons({origin: teacherOrigin, archive, workspace, navigation});
if (navigation) await checkSandbox({binary, kit: lessons.kit});
const lab = navigation && process.argv.includes('--lab') ? await openLabTeacher(teacherOrigin) : undefined;
const assets = new Map(await Promise.all([
  ['', 'preview.html', 'text/html'],
  ['preview.css', 'preview.css', 'text/css'],
  ['preview.js', 'preview.js', 'text/javascript'],
].map(async ([route, name, mime]) => [
  prefix + route, {text: (await readFile(new URL(name, import.meta.url), 'utf8'))
    .replace(/<iframe title="Tafelraum-Lehreransicht".*?<\/iframe>/, frame => lab
      ? '<p>Isolierter Browsertest · Die Lehreransicht läuft im Testbrowser.</p>' : frame)
    .replace('data-mode="fixture"', 'data-mode="' + (live ? 'live' : 'fixture') + '"')
    .replace('Synthetisches Archiv · Testmodell', live ? 'Synthetisches Archiv · ChatGPT-Abo' : 'Synthetisches Archiv · Testmodell'), mime},
])));
let agent;
let busy = false;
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
  const {createRemoteJWKSet, jwtVerify} = await import(new URL(
    '../../local-data/agent-experiment/runtime/node_modules/jose/dist/webapi/index.js', import.meta.url,
  ));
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
      resetContext();
      agent = connection;
    },
  });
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
      res.writeHead(303, {Location: previewUrl, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'});
      return res.end();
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
    const asset = assets.get(req.url);
    if (req.method === 'GET' && asset) {
      res.writeHead(200, {
        'Content-Type': asset.mime + '; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'",
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(asset.text);
    }
    const action = req.url.slice(prefix.length);
    if (session && req.method === 'GET' && action === 'session') {
      if (!busy && agent?.stopped && session.status().phase === 'connected') {
        await agent.close();
        agent = undefined;
        resetContext();
        await session.disconnect();
      }
      return json(200, {...session.status(), busy, chatVersion});
    }
    if (req.method !== 'POST' || !['lesson', 'turn', 'external-check', 'login', 'logout'].includes(action)) return json(404, {error: 'Seite nicht gefunden.'});
    if (req.headers.origin !== previewOrigin || req.headers['content-type'] !== 'application/json') {
      return json(403, {error: 'Diese Aktion ist nur aus der lokalen Vorschau möglich.'});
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
        resetContext();
        return json(200, await session.disconnect());
      } catch (error) {
        return json(409, {error: error.message});
      } finally {
        busy = false;
      }
    }
    if (action === 'lesson') {
      if (busy) return json(409, {error: 'Ein Auftrag läuft bereits.'});
      try {
        const active = await lessons.context({open: true});
        return json(200, {...active, messages: chats.messages(active.id), chatVersion});
      } catch {
        return json(200, {ready: false});
      }
    }
    if (live && action === 'external-check') return json(404, {error: 'Diese Gegenprobe gehört zur Offline-Vorschau.'});
    if (busy || !agent) return json(409, {error: 'Ein Auftrag läuft bereits oder der Agent startet.'});
    busy = true;
    try {
      const {text, lessonId, test} = await readJson(req, 12 * 1024);
      if (typeof text !== 'string' || !text.trim() || text.length > 2000) return json(400, {error: 'Gib einen Auftrag mit bis zu 2000 Zeichen ein.'});
      const active = await lessons.context();
      if (lessonId && active.id !== lessonId) return json(409, {error: 'Die Stunde wurde gewechselt. Prüfe das Ziel und sende erneut.'});
      if (!active.ready) return json(409, {error: 'Öffne die Versuchsstunde erneut und sende den Auftrag noch einmal.'});
      const progress = [];
      const reportProgress = text => progress.push(text);
      const target = navigation ? bindLesson(lessons, active.id) : lessons;
      const provider = authoring ? await createKitAuthoring({kit: lessons.kit, workspace, lessons: target, worksheetHistory, navigation}) : undefined;
      const author = navigation ? withStudioTools(provider, target, chats, agent?.workspace, lab?.page) : provider;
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
        : await agent.turn({text, log, history: chats.messages(active.id), context: {active, earlier}, author, progress: reportProgress,
          place: (revision, signal) => lessons.place({
          revision, signal, progress: reportProgress,
        })});
      } finally {
        await log.finish(author, result, target.targetId ?? active.id).catch(() => progress.push('Laufprotokoll konnte nicht gespeichert werden.'));
      }
      const messages = [...progress, result.text, result.applied?.statusNote];
      const destination = result.applied?.lesson ?? target.targetId ?? active.id;
      const sources = [...(author?.sources?.values() ?? [])];
      chats.append(destination, text, [result.text, result.applied?.statusNote].filter(Boolean).join('\n'), sources);
      chatVersion++;
      try {
        await writeFile(join(record, 'turn-' + ++run + '.json'), JSON.stringify({...result, progress, destination, sources, toolCalls: author?.toolCalls.map(call => ['browser', 'import_package'].includes(call.name) ? {...call, args: {}} : call)}, null, 2));
      } catch {
        messages.push('Prüfprotokoll konnte nicht geschrieben werden.');
      }
      return json(200, {text: messages.filter(Boolean).join('\n'), destination, chatVersion});
    } finally {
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
await writeFile(join(record, 'preview.json'), JSON.stringify({
  previewUrl, teacherOrigin, archive, mode: live ? 'chatgpt-plan' : authoring ? 'authoring-fixture' : 'fixture', appVersion: lessons.kit.appVersion, kitRevision: lessons.kit.revision,
}, null, 2));
console.log(JSON.stringify({previewUrl, teacherOrigin, record, pid: process.pid}));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (closing) return;
    closing = true;
    server.close();
    teacher.close();
    await agent?.close();
    await session?.close();
    await lab?.close();
    server.closeAllConnections();
    teacher.closeAllConnections();
  });
}
