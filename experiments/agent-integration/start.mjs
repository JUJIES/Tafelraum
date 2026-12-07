import {openLabTeacher} from './canvas-browser.mjs';
import {checkSandbox} from './sandbox-check.mjs';
import {createServer, request} from 'node:http';
import {randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, readFile, realpath, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {basename, isAbsolute, join, resolve} from 'node:path';
import {connectLessons} from './lesson.mjs';
import {replyAsFixture} from './model-fixture.mjs';
import {createLessonChatHost, lessonChatPrefix as prefix} from './chat-host.mjs';
import {previewProfile} from './preview-profile.mjs';
import {desktopPorts, kitRoot, root, serverModule, vendor, webRoot} from './host-layout.mjs';

const {createDesktopServer} = await import(serverModule('desktop-server.mjs'));
const args = process.argv.slice(2);
const option = name => args.includes(name) ? args[args.indexOf(name) + 1] ?? '' : undefined;
const desktopProfile = option('--desktop-profile');
const desktop = desktopProfile !== undefined;
const id = 'app.jujies.tafelraum.qa.lessonchat';
const parentPid = Number(option('--parent-pid'));
if (desktop !== Boolean(desktopPorts) || (desktop && (!isAbsolute(desktopProfile) || basename(resolve(desktopProfile, '..')) !== id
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
const authoring = navigation || process.argv.includes('--authoring-fixture');
const labMode = navigation && process.argv.includes('--lab');
const profileMode = live ? 'chatgpt-plan' : navigation ? 'studio-fixture' : authoring ? 'authoring-fixture' : 'fixture';
const port = Number(desktop ? option('--port') : process.env.TAFELRAUM_EXPERIMENT_PORT ?? (live ? 18764 : 18746));
if (desktop && (port !== (live ? desktopPorts.live : desktopPorts.fixture) || labMode || process.argv.includes('--resume'))) throw Error('Ungültiger Desktop-Testmodus.');
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Ungültiger Vorschauport.');
const previewOrigin = 'http://127.0.0.1:' + port;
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
const teacherHtml = (await readFile(join(webRoot, 'index.html'), 'utf8')).replace('</head>',
  '<meta name="tafelraum-lesson-chat" content="' + (live ? 'chatgpt' : 'fixture') + '">\n'
  + (labMode ? '<meta name="tafelraum-lesson-chat-lab">\n' : '') + '</head>');
if (navigation) await checkSandbox({binary, kit: lessons.kit});
const lab = labMode ? await openLabTeacher(teacherOrigin) : undefined;
const chat = await createLessonChatHost({
  previewOrigin, archive, home, workspace, binary, lessons, live, navigation, authoring, record,
  lab, external, initialLesson: !navigation && !launch.seed,
});
teacher.on('archiveSourcesRemoved', chat.sourcesRemoved);
const server = createServer(async (req, res) => {
  const json = (status, data) => {
    res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
    res.end(JSON.stringify(data));
  };
  if (req.headers.host !== new URL(previewOrigin).host) return json(403, {error: 'Ungültiger lokaler Host.'});
  try {
    if (!req.url.startsWith('/') || req.url.startsWith('//')) return json(400, {error: 'Ungültige Adresse.'});
    const url = new URL(req.url, previewOrigin);
    if (live && url.pathname === '/auth/callback' && req.method === 'GET') {
      if (!chat.acceptLogin(url.searchParams)) return json(400, {error: 'Die Anmeldeanfrage ist abgelaufen oder ungültig.'});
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
    return await chat.handle(req, res, url);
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
  if (!live) await chat.startFixture(previewOrigin + fixturePath);
} catch (error) {
  server.close();
  teacher.close();
  throw error;
}
await launch.remember();
await writeFile(join(record, 'preview.json'), JSON.stringify({
  previewUrl, teacherUrl, teacherOrigin, archive, mode: profileMode, appVersion: lessons.kit.appVersion, kitRevision: lessons.kit.revision,
}, null, 2));
let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  process.stdin.pause();
  server.close();
  teacher.close();
  try {
    await chat.close();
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
