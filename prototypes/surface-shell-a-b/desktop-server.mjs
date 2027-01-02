import {desktopPerformance} from './desktop-performance.mjs';
import {validCatalogShape} from './catalog-hierarchy.mjs';
import {archiveBackupGate} from './archive-backup-gate.mjs';
import {createAgentKitMiddleware} from './agent-kit-server.mjs';
import {createCanvasAgentBroker,createTeachingAgentBroker} from './canvas-agent-server.mjs';
import {createDesktopAiServices, nativeAiSession} from './ai-settings-extension.mjs';
import { createHmac, randomBytes } from "node:crypto";
import { decodeBuildPath, sendBuildAsset } from "./build-assets.mjs";
import { access, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createServer, Server } from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createArchiveMiddleware, ensureLessonMaterialBases } from "./archive-server.mjs";
import { createMobileCaptureReceiver } from "./mobile-capture-receiver.mjs";
import { createDocumentImageProcessor } from "./document-image-server.mjs";

const archiveFormat = "tafelraum-unterrichtsarchiv";

function option(name, fallback = null) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

function requireOption(name) {
  const value = option(name);
  if (!value) throw new Error(`Startoption fehlt: ${name}`);
  return path.resolve(value);
}

async function exists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function initializeEmptyArchive(archiveRoot, now = new Date()) {
  const archivePath = path.join(archiveRoot, "archive.json");
  if (await exists(archivePath)) return false;
  await mkdir(archiveRoot, { recursive: true });
  const timestamp = now.toISOString();
  const document = {
    format: archiveFormat,
    schemaVersion: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
    classes: [{ id: "class-start", label: "Meine Klasse" }],
    catalog: ensureLessonMaterialBases({
      version: 1,
      subjects: [{ id: "subject-start", classId: "class-start", label: "Mein Fach" }],
      series: [{ id: "series-start", classId: "class-start", subjectId: "subject-start", label: "Meine Reihe", archiveRole: "navigation" }],
      lessons: [{
        id: "lesson-start",
        classId: "class-start",
        subjectId: "subject-start",
        seriesId: "series-start",
        title: "Erster Unterricht",
        metadata: { scheduledFor: null },
        seed: { prompt: "", showTransportImage: false },
      }],
      hiddenLessonIds: [],
      trash: [],
      subjectOrderByClassId: { "class-start": ["subject-start"] },
      seriesOrderBySubjectId: { "subject-start": ["series-start"] },
      lessonOrderBySeriesId: { "series-start": ["lesson-start"] },
    }),
    pendingClassAssignment: [],
    migrationState: { source: "fresh-desktop-installation", completedAt: timestamp },
  };
  const temporaryPath = `${archivePath}.tmp-${process.pid}`;
  await writeFile(temporaryPath, `${JSON.stringify(document, null, 2)}\n`, { flag: "wx" });
  await import("node:fs/promises").then(({ rename }) => rename(temporaryPath, archivePath));
  return true;
}

function json(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(`${JSON.stringify(value)}\n`);
}

function localRequestOnly(request, response) {
  const hostname = (request.headers.host ?? "").split(":")[0];
  if (["127.0.0.1", "localhost"].includes(hostname) && request.headers["sec-fetch-site"] !== "cross-site") return true;
  json(response, 403, { error: "Zugriff nicht erlaubt." });
  return false;
}

async function serveStatic(webRoot, request, response, teacherMarker, session) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    json(response, 405, { error: "Methode nicht erlaubt." });
    return;
  }
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const requestedPath = decodeBuildPath(url.pathname);
  if (requestedPath === null) {
    json(response, 400, { error: "Ungültiger Pfad." });
    return;
  }
  const relativePath = requestedPath === "/" ? "index.html" : requestedPath.replace(/^\/+/, "");
  let filePath = path.resolve(webRoot, relativePath);
  if (path.relative(webRoot, filePath).startsWith("..")) {
    json(response, 403, { error: "Zugriff nicht erlaubt." });
    return;
  }
  // The practice bootstrap is only valid on the disposable child origin.
  if (path.relative(webRoot, filePath).replaceAll(path.sep, '/').toLowerCase() === 'pilot/index.html') {
    json(response, 404, { error: "Datei nicht gefunden." });
    return;
  }
  let fileStat = await stat(filePath).catch(() => null);
  if (!fileStat?.isFile()) {
    filePath = path.join(webRoot, "index.html");
    fileStat = await stat(filePath).catch(() => null);
  }
  if (!fileStat?.isFile()) {
    json(response, 404, { error: "Datei nicht gefunden." });
    return;
  }
  if (relativePath !== 'index.html' || path.basename(filePath) !== 'index.html') teacherMarker = '';
  if (session && path.extname(filePath) === '.html') teacherMarker += '<meta name="tafelraum-session" content="'+session+'">';
  if (teacherMarker) {
    const html = (await readFile(filePath, 'utf8')).replace('</head>', teacherMarker + '\n</head>');
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": Buffer.byteLength(html),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(request.method === "HEAD" ? undefined : html);
    return;
  }
  return sendBuildAsset(request, response, filePath, { size: fileStat.size });
}

export async function createDesktopServer({ archiveRoot, archiveId, dataRoot = path.dirname(archiveRoot), webRoot, port = 0, lessonSession, nativeSession, sentenceRequest = fetch, captureConfigPath = path.join(dataRoot, 'mobile-capture.json'), documentImageConfigPath = path.join(dataRoot, 'document-image.json'), documentImageSpawnWorker }) {
  const diagnostics = desktopPerformance(path.join(path.dirname(archiveRoot), 'performance'), webRoot);
  const resolvedWebRoot = path.resolve(webRoot);
  const agentKit = createAgentKitMiddleware({kitRoot:path.join(resolvedWebRoot,"..","agent-kit")});
  await access(path.join(resolvedWebRoot, "index.html"));
  let session;
  if (archiveId === 'recovery') {
    // Serve only the packaged rescue UI. No catalogue, agents or capture receiver.
    const marker = 'recovery.' + randomBytes(24).toString('hex');
    const rescue = createServer((request,response)=>{
      if (!localRequestOnly(request,response)) return;
      if (/^\/(api|__material)\//.test(request.url)) return response.writeHead(503).end();
      void serveStatic(resolvedWebRoot, request, response, "", marker).catch(()=>response.destroy());
    });
    await new Promise((resolve,reject)=>rescue.once('error',reject).listen(port,'127.0.0.1',resolve));
    return rescue;
  }
  if (archiveId) {
    if (!/^(main|[a-f0-9]{64})$/.test(archiveId)) throw Error('Invalid archive id');
    const doc=JSON.parse(await readFile(path.join(archiveRoot,'archive.json'),'utf8'));
    if(doc.format!==archiveFormat || doc.schemaVersion!==1 || !Array.isArray(doc.classes) || !validCatalogShape(doc.catalog)) throw Error('Invalid archive');
    session = archiveId + '.' + randomBytes(24).toString('hex');
  } else await initializeEmptyArchive(archiveRoot);
  const {gateway,companion} = createDesktopAiServices({
    nativeSession, sentenceRequest, configPath:path.join(dataRoot,'sentence-check.json'),
  });
  const canvasAgent = createCanvasAgentBroker();
  const teachingAgent = createTeachingAgentBroker();
  // Sandboxed HTML has an opaque origin. WebKit labels its relative asset
  // requests cross-site; grant only a scoped, unguessable read-only package URL.
  const materialSecret = randomBytes(32);
  let capture;
  const documentImage = createDocumentImageProcessor({ configPath: documentImageConfigPath, spawnWorker: documentImageSpawnWorker });
  const lessonChatModule = new URL('../experiments/agent-integration/personal-preview.mjs', import.meta.url);
  // Only teacher Mac builds stage this service.
  const lessonChat = await exists(lessonChatModule)
    ? await (await import(lessonChatModule)).createPersonalLessonChat(path.resolve(archiveRoot),
      () => `http://127.0.0.1:${server.address().port}`, nativeSession?.approval, nativeSession ? canvasAgent.capture : undefined)
    : undefined;
  const practiceModule = new URL('./pilot/practice-server.mjs', import.meta.url);
  const lessons = await exists(path.join(resolvedWebRoot, 'pilot/index.html')) && await exists(practiceModule)
    ? await import(practiceModule)
    : undefined;
  const practice = lessons?.desktopPractice(resolvedWebRoot);
  const archive = createArchiveMiddleware(path.resolve(archiveRoot), {
    directSentenceGateway: gateway, sentenceGateway: companion,
    onSourcesRemoved: (ids, path) => server.emit('archiveSourcesRemoved', ids, path),
  });
  const backups = archiveBackupGate(archive,lessonSession);
  const materialToken = (lesson, material) => createHmac("sha256", materialSecret).update(`${lesson}/${material}`).digest("hex");
  class DesktopServer extends Server {
    close(callback) {
      // Long polls can outlive the native shutdown window. Wake them before
      // HTTP waits for active requests, without aborting archive writes.
      // A turn holds its HTTP response until the host interrupts it. Handle
      // cleanup failures immediately, even while other writes are draining.
      if (lessonChat) this.lessonChatShutdown ??= lessonChat.close().then(() => 0, () => {
        console.error("Der Unterrichtsassistent konnte nicht vollständig beendet werden.");
        return 1;
      });
      canvasAgent.close();
      teachingAgent.close();
      if (!practice) return super.close(callback);
      // Drain parent requests (including releases) before removing the run.
      return super.close((error) => {
        this.practiceShutdown ??= practice.close().then(() => 0, () => {
          console.error("Die Übungsumgebung konnte nicht vollständig beendet werden.");
          return 1;
        });
        void this.practiceShutdown.then(() => callback?.(error));
      });
    }
  }
  const server = new DesktopServer((request, response) => {
    // Node closes idle connections at the start of close(), while responses
    // completing during shutdown can still leave a keep-alive socket behind.
    response.once("finish", () => {
      if (!server.listening) server.closeIdleConnections();
    });
    const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
    const pathname = requestUrl.pathname;
    if (pathname==='/api/archive/backup-lock') return backups.lock(request,response);
    // The process key is delivered only over the desktop child's stdout pipe.
    // Prove possession on the upload socket before Rust releases any file bytes.
    if (lessonSession && request.method==='HEAD' && pathname==='/api/archive/packages/service') {
      const nonce=request.headers['x-tafelraum-challenge'];
      if (typeof nonce!=='string' || !/^[0-9a-f]{64}$/.test(nonce)) return response.writeHead(400).end();
      const proof=createHmac('sha256',lessonSession).update(nonce).digest('hex');
      return response.writeHead(204,{'Cache-Control':'no-store','X-Tafelraum-Proof':proof}).end();
    }

    // Sandboxed package assets have an opaque origin. Only this read-only
    // capability is reachable here, never the authenticated chat handler.
    if (lessonChat && pathname.startsWith('/__chat_material/')) {
      void lessonChat.serveMaterial(request, response, requestUrl);
      return;
    }
    const capability = /^\/__material\/([a-f0-9]{64})\/([^/]+)\/([^/]+)\/(.+)$/.exec(pathname);
    if (capability) {
      const [, token, lesson, material, resource] = capability;
      const hostname = (request.headers.host ?? "").split(":")[0];
      if (request.method !== "GET" || !["127.0.0.1", "localhost"].includes(hostname)
        || token !== materialToken(lesson, material)) {
        json(response, 403, { error: "Zugriff nicht erlaubt." });
        return;
      }
      // Explicit package source for CSP: WebKit does not consistently match
      // 'self' inside an opaque sandbox. This never grants the archive API.
      request.interactiveAssetSource = `http://${request.headers.host}/__material/${token}/${lesson}/${material}/`;
      request.url = `/api/archive/lessons/${lesson}/materials/interactive/${material}/${resource}${requestUrl.search}`;
      archive(request, response, () => json(response, 404, { error: "Material nicht gefunden." }));
      return;
    }
    if (!localRequestOnly(request, response)) return;
    // Reject stale webviews even on A -> B -> A. Native and CLI clients do not use browser headers.
    if (session && pathname === '/api/archive/status') response.setHeader('X-Tafelraum-Session',session);
    if (session && pathname === '/api/canvas-agent/sessions') response.setHeader('X-Tafelraum-Session',session);
    const generation = request.headers['x-tafelraum-session'];
    const media = requestUrl.searchParams.get('trSession');
    const mediaRequest = /^\/api\/archive\/lessons\/[^/]+\/materials\/(file$|interactive\/)/.test(pathname);
    if (session && mediaRequest && ['GET','HEAD'].includes(request.method)) {
      if (media !== null ? media !== session.split('.')[1] : generation !== session && !request.headers['x-tafelraum-agent']) {
        return json(response,409,{error:'Archiv gewechselt. Bitte neu laden.'});
      }
      requestUrl.searchParams.delete('trSession');
      request.url=pathname+requestUrl.search;
    }
    const browserWrite = !['GET','HEAD'].includes(request.method) &&
      (request.headers.origin || request.headers.referer || request.headers['sec-fetch-site']);
    if (session && pathname.startsWith('/api/') && generation !== session && (generation || browserWrite)) {
      return json(response,409,{error:'Archiv gewechselt. Bitte neu laden.'});
    }
    if(pathname==="/api/agent-kit"){void agentKit(request,response,()=>json(response,404,{error:"Agentenpaket nicht verfügbar."}));return;}
    if (pathname === '/api/desktop/performance') {
      void diagnostics.handle(request, response, json);
      return;
    }
    diagnostics.observe(pathname, request.method, response);
    const practiceHost = practice && request.headers.host === `127.0.0.1:${request.socket.localPort}`;
    if (lessons?.lessonRoutes.has(pathname)) {
      const origin = `http://${request.headers.host}`;
      if (!practiceHost || request.method !== 'POST' || request.headers.origin !== origin ||
          (request.headers['sec-fetch-site'] && request.headers['sec-fetch-site'] !== 'same-origin')) {
        json(response, 403, { error: 'Zugriff nicht erlaubt.' });
        return;
      }
      response.setHeader('Cache-Control', 'no-store');
      void practice.handle(requestUrl, origin, response).catch(() => {
        if (!response.headersSent) json(response, 500, { error: 'Übung nicht verfügbar.' });
      });
      return;
    }
    if (lessonChat?.matches(requestUrl)) {
      void lessonChat.handle(request, response, requestUrl);
      return;
    }
    if (pathname.startsWith('/api/teaching-agent/')) { void teachingAgent.middleware(request,response,()=>json(response,404,{error:'Unbekannter Organisationspfad.'})); return; }
    if (pathname.startsWith('/api/canvas-agent/')) { void canvasAgent.middleware(request,response,()=>json(response,404,{error:'Unbekannter Agentpfad.'})); return; }
    if (pathname.startsWith('/api/document-image/')) {
      void documentImage.middleware(request, response, () => json(response,404,{error:'Unbekannter Bildpfad.'}));
      return;
    }
    if (pathname.startsWith('/api/mobile-capture/')) {
      void capture.middleware(request,response,() => json(response,404,{error:'Unbekannter Empfangspfad.'}));
      return;
    }
    const materialEntry = /^\/api\/archive\/lessons\/([^/]+)\/materials\/interactive\/([^/]+)\/(.+)$/.exec(pathname);
    if (materialEntry && request.method === "GET") {
      const [, lesson, material, resource] = materialEntry;
      response.writeHead(302, {
        Location: `/__material/${materialToken(lesson, material)}/${lesson}/${material}/${resource}${requestUrl.search}`,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      });
      response.end();
      return;
    }
    const nextAfterArchive = () => {
      if (pathname === "/api/desktop/health" && request.method === "GET") {
        json(response, 200, { ready: true, archiveFormat });
        return;
      }
      if (pathname.startsWith("/api/")) {
        json(response, 404, { error: "Unbekannter API-Pfad." });
        return;
      }
      const marker = diagnostics.marker + (lessonChat?.entryMarker ?? '') +
        (practiceHost ? '<meta name="tafelraum-practice" content="desktop">' : '');
      void serveStatic(resolvedWebRoot, request, response, marker, session).catch((error) => {
        if (!response.headersSent) json(response, 500, { error: error instanceof Error ? error.message : "Dateifehler." });
        else response.destroy(error instanceof Error ? error : undefined);
      });
    };
    if (pathname.startsWith('/api/archive')) {
      void backups.run(request,response,nextAfterArchive).catch(()=>response.destroy());
    } else nextAfterArchive();
  });
  capture = createMobileCaptureReceiver({configPath:captureConfigPath,getArchiveUrl:() => `http://127.0.0.1:${server.address().port}`});
  server.once('close',() => void capture.close());
  server.once('close', diagnostics.close);
  server.once('close',() => documentImage.close());
  if (lessonChat) server.on('archiveSourcesRemoved', lessonChat.sourcesRemoved);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return server;
}

async function finishShutdown(server) {
  process.exit((await server.lessonChatShutdown) || (await server.practiceShutdown) || 0);
}

export function stopWhenParentExits(server, parentPid, intervalMs = 1_000) {
  if (!Number.isInteger(parentPid) || parentPid <= 1) throw new Error("Ungültige Elternprozess-ID.");
  const timer = setInterval(() => {
    try {
      process.kill(parentPid, 0);
    } catch (error) {
      if (error?.code !== "ESRCH") return;
      clearInterval(timer);
      server.close(() => void finishShutdown(server));
    }
  }, intervalMs);
  timer.unref();
  server.once("close", () => clearInterval(timer));
}

async function main() {
  if (option('--initialize-archive')) return initializeEmptyArchive(option('--initialize-archive'));
  const webRoot = requireOption("--web-root");
  const archiveRoot = requireOption("--archive-root");
  const requestedPort = Number(option("--port", "0"));
  if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65535) throw new Error("Ungültiger Port.");
  const parentPid = Number(option("--parent-pid", "0"));
  if (!Number.isInteger(parentPid) || parentPid <= 1) throw new Error("Ungültige Elternprozess-ID.");
  const nativeSession = await nativeAiSession({parentPid, port:requestedPort, channel:option('--native-ai-channel')});
  const lessonSession=option('--lesson-session')==='pipe' ? randomBytes(32).toString('hex') : undefined;
  const server = await createDesktopServer({ archiveRoot, archiveId: option("--archive-id"), dataRoot: option("--data-root",path.dirname(archiveRoot)), webRoot, port: requestedPort, lessonSession, nativeSession, ...(option('--capture-config') ? {captureConfigPath:path.resolve(option('--capture-config'))} : {}) });
  server.once('close', () => nativeSession?.approval.close());
  stopWhenParentExits(server, parentPid);
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Lokaler Server konnte nicht gestartet werden.");
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping=true;
    server.close(() => void finishShutdown(server));
    // Includes the native backup lease and outstanding long-poll connections.
    // Keep the event loop alive for asynchronous companion shutdown handlers.
    server.closeAllConnections();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  // The host may restart the service immediately after READY.
  process.stdout.write(`TAFELRAUM_READY ${address.port}${lessonSession ? " "+lessonSession : ""}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exit(1);
  });
}
